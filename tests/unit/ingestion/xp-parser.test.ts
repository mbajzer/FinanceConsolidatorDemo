import { describe, expect, it } from 'vitest';
import { ParsedStatementSchema, reconcileTotals } from '../../../src/application/ingestion/index.js';
import { createDefaultParserRegistry } from '../../../src/infrastructure/parsers/index.js';
import { XpPortfolioSpreadsheetParser } from '../../../src/infrastructure/parsers/xp/XpPortfolioSpreadsheetParser.js';
import { daycovalStatement } from '../../fixtures/daycoval.js';
import { xpSpreadsheet } from '../../fixtures/xp-spreadsheet.js';

const parser = new XpPortfolioSpreadsheetParser();
const parse = (doc = xpSpreadsheet()) => ParsedStatementSchema.parse(parser.parse(doc));
const find = (name: string) => parse().positions.find((p) => p.name === name);

describe('XpPortfolioSpreadsheetParser — detecção', () => {
  it('reconhece a planilha "Sua carteira" e só planilhas', () => {
    expect(parser.detect(xpSpreadsheet()).confidence).toBeGreaterThanOrEqual(0.8);
    expect(parser.detect(daycovalStatement()).confidence).toBe(0);
    expect(createDefaultParserRegistry().resolve(xpSpreadsheet()).key).toBe('xp.carteira.xlsx');
  });
});

describe('XpPortfolioSpreadsheetParser — parsing', () => {
  it('lê o resumo, separa caixa das posições e reconcilia com o "Total investido"', () => {
    const parsed = parse();
    expect(parsed.referenceDate).toBe('2026-09-30');
    expect(parsed.account).toEqual({ ref: '******567' });
    expect(parsed.reportedTotal).toBe('25100');
    expect(parsed.cashBalance).toBe('900');
    expect(parsed.positions).toHaveLength(8); // previdência, fundo, 2 ações, CDB, 2 Tesouro, proventos
    expect(parsed.warnings).toEqual([]);
    expect(reconcileTotals(parsed)).toEqual([]);
  });

  it('não carrega o nome do cliente nem do assessor', () => {
    expect(JSON.stringify(parse())).not.toMatch(/Fulano|Assessor Exemplo|A00000/);
  });

  it('previdência: custo = aplicado; líquido não estimado (depende do regime de IR)', () => {
    const p = find('Previdência Exemplo FIRF');
    expect(p).toMatchObject({ assetType: 'PENSION', sourceCategory: 'Pós-Fixado', costBasis: '2500', grossValue: '3000' });
    expect(p?.netValue).toBeUndefined();
  });

  it('fundos: colunas pelo nome do cabeçalho, IR estimado = saldo − líquido', () => {
    expect(find('Fundo Macro Exemplo FIC FIM')).toMatchObject({
      assetType: 'FUND', sourceCategory: 'Multimercados', costBasis: '4000', grossValue: '5000', netValue: '4850', taxEstimate: '150',
    });
  });

  it('ações: custo = preço médio × quantidade; "Indefinido" deixa o custo em aberto', () => {
    expect(find('PETR4')).toMatchObject({ ticker: 'PETR4', assetType: 'STOCK', quantity: '100', unitPrice: '30', costBasis: '2000', grossValue: '3000' });
    expect(find('ABCD3')?.costBasis).toBeUndefined();
  });

  it('renda fixa: taxa, datas, isenção pelo papel, IR + IOF', () => {
    expect(find('CDB BANCO EXEMPLO - JAN/2028')).toMatchObject({
      sourceCategory: 'CDB',
      quantity: '3',
      costBasis: '2500',
      grossValue: '3000',
      taxEstimate: '90',
      netValue: '2910',
      pricing: { method: 'MTM' },
      fixedIncome: {
        issuer: 'BANCO EXEMPLO', indexer: 'CDI', rateType: 'PCT_OF_INDEX', rate: '105',
        issueDate: '2025-01-10', maturityDate: '2028-01-10', taxExempt: false,
      },
    });
  });

  it('tesouro: indexador pelo código do título', () => {
    expect(find('LFT mar/2029')).toMatchObject({
      assetType: 'TREASURY', liquidityDays: 1, quantity: '0.35',
      fixedIncome: { issuer: 'Tesouro Nacional', indexer: 'SELIC', rateType: 'PCT_OF_INDEX', maturityDate: '2029-03-01' },
    });
    expect(find('NTNB PRINC ago/2040')?.fixedIncome).toMatchObject({ indexer: 'IPCA', rateType: 'INDEX_PLUS_SPREAD' });
  });

  it('proventos provisionados viram um recebível em caixa, sem confundir com a seção Ações', () => {
    const parsed = parse();
    expect(parsed.positions.filter((p) => p.assetType === 'STOCK')).toHaveLength(2);
    expect(parsed.positions.at(-1)).toMatchObject({
      name: 'Proventos provisionados (XP)', assetType: 'CASH', grossValue: '100', netValue: '94', taxEstimate: '6',
    });
    expect(parsed.notes).toEqual(expect.arrayContaining([expect.stringMatching(/2 provento/)]));
  });

  it('quantidade bloqueada vira premissa informativa, sem bloquear a importação', () => {
    const parsed = parse(); // NTN-B: 2,5 em carteira, 2 disponíveis
    expect(parsed.warnings).toEqual([]);
    expect(parsed.notes).toEqual(expect.arrayContaining([expect.stringMatching(/NTNB PRINC ago\/2040: só 2 de 2.5 disponíveis/)]));
  });

  it('reconciliação por seção aponta o bloco que perdeu linhas', () => {
    const parsed = parse(xpSpreadsheet({ fundsTotal: 'R$ 7.000,00' }));
    expect(parsed.warnings).toEqual(
      expect.arrayContaining([expect.stringMatching(/Seção Fundos de Investimentos: capturado 5000.00 ≠ informado 7000.00/)]),
    );
  });
});

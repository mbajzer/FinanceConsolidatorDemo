import { describe, expect, it } from 'vitest';
import { ParsedStatementSchema, reconcileTotals } from '../../../src/application/ingestion/index.js';
import { InterConsolidatedReportParser, fixGlyphs } from '../../../src/infrastructure/parsers/inter/InterConsolidatedReportParser.js';
import { createDefaultParserRegistry } from '../../../src/infrastructure/parsers/index.js';
import { interPfReport } from '../../fixtures/inter-pf.js';
import { interPjStatement } from '../../fixtures/inter-pj.js';

const parser = new InterConsolidatedReportParser();
const parse = (doc = interPfReport()) => ParsedStatementSchema.parse(parser.parse(doc));
const find = (name: string) => parse().positions.find((p) => p.name === name);

describe('fixGlyphs', () => {
  it('restaura parênteses, sinal de menos e ligadura "fi" perdidos pela fonte', () => {
    expect(fixGlyphs('LCA X \u000010/03/2027\u0000')).toBe('LCA X (10/03/2027)');
    expect(fixGlyphs('IVVB11  \u00000,44  11,90')).toBe('IVVB11  -0,44  11,90');
    expect(fixGlyphs('Ganhos \u0000nanceiros')).toBe('Ganhos financeiros');
  });
});

describe('InterConsolidatedReportParser', () => {
  it('distingue o relatório PF do extrato de RF PJ e exige a marca do Inter', () => {
    const registry = createDefaultParserRegistry();
    expect(registry.resolve(interPfReport()).key).toBe('inter.relatorio-consolidado');
    expect(registry.resolve(interPjStatement()).key).toBe('inter.renda-fixa.posicao');
    expect(parser.detect(interPfReport({ withoutBrand: true })).confidence).toBe(0);
  });

  it('lê todas as seções, reconcilia sub-totais e total, e registra os proventos como transações', () => {
    const parsed = parse();
    expect(parsed.referenceDate).toBe('2026-09-30');
    expect(parsed.kind).toBe('MIXED');
    expect(parsed.reportedTotal).toBe('6000');
    expect(parsed.positions).toHaveLength(7);
    expect(parsed.warnings).toEqual([]);
    expect(reconcileTotals(parsed)).toEqual([]);
    expect(parsed.transactions).toEqual([
      expect.objectContaining({ type: 'DIVIDEND', tradeDate: '2026-09-24', ticker: 'BEXM39', quantity: '10', netAmount: '5' }),
      expect.objectContaining({ type: 'INCOME', tradeDate: '2026-09-15', ticker: 'ABCD11', quantity: '20', netAmount: '10' }),
    ]);
  });

  it('renda fixa: vencimento entre parênteses, indexador pelo nome, isenção pela coluna', () => {
    expect(find('LCA EXEMPLO LIQUIDEZ CDI (10/03/2027)')).toMatchObject({
      sourceCategory: 'Pós-fixado', grossValue: '1010', netValue: '1010',
      fixedIncome: { indexer: 'CDI', rateType: 'PCT_OF_INDEX', maturityDate: '2027-03-10', taxExempt: true },
    });
    expect(find('LCI LIQUIDEZ 6 MESES')?.fixedIncome?.indexer).toBeUndefined(); // sem CDI no nome: não chuta
  });

  it('tipo pela seção e ticker; "11" em Renda Variável vira ETF como premissa', () => {
    expect(find('IVVB11')).toMatchObject({ assetType: 'ETF', pricing: { method: 'MTM' } });
    expect(find('ABCD3')?.assetType).toBe('STOCK');
    expect(find('REAL FUNDO FIA')?.assetType).toBe('FUND');
    expect(find('REAL FUNDO FIA')?.pricing).toBeUndefined();
    expect(find('BEXM39')).toMatchObject({ assetType: 'BDR', exposureCurrency: 'USD' });
    expect(find('ABCD11')?.assetType).toBe('FII');
    expect(parse().notes).toEqual(expect.arrayContaining([expect.stringMatching(/tratado como ETF: IVVB11/)]));
  });

  it('acusa divergência entre movimentações e a coluna Eventos', () => {
    const parsed = parse(interPfReport({ events: '20,00' }));
    expect(parsed.warnings).toEqual([expect.stringMatching(/Σ proventos das movimentações \(15.00\) ≠ coluna Eventos \(20.00\)/)]);
  });
});

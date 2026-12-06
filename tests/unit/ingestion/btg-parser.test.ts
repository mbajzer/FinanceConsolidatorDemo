import { describe, expect, it } from 'vitest';
import { ParsedStatementSchema, reconcileTotals } from '../../../src/application/ingestion/index.js';
import { BtgVisao360Parser } from '../../../src/infrastructure/parsers/btg/BtgVisao360Parser.js';
import { createDefaultParserRegistry } from '../../../src/infrastructure/parsers/index.js';
import { btgStatement } from '../../fixtures/btg.js';
import { daycovalStatement } from '../../fixtures/daycoval.js';

const parser = new BtgVisao360Parser();
const parse = (doc = btgStatement()) => ParsedStatementSchema.parse(parser.parse(doc));
const find = (fragment: string) => parse().positions.find((p) => p.name.includes(fragment));

describe('BtgVisao360Parser', () => {
  it('é escolhido pelo registry e não reconhece outros layouts', () => {
    expect(createDefaultParserRegistry().resolve(btgStatement()).key).toBe('btg.visao-360');
    expect(parser.detect(daycovalStatement()).confidence).toBe(0);
  });

  it('separa caixa das posições e reconcilia cada mercado e o patrimônio', () => {
    const parsed = parse();
    expect(parsed.referenceDate).toBe('2026-09-30');
    expect(parsed.account).toEqual({ ref: '******123' });
    expect(parsed.cashBalance).toBe('100'); // 60 (BRL) + 40 (conta internacional)
    expect(parsed.reportedTotal).toBe('10500'); // patrimônio 10.600 − caixa
    expect(parsed.positions).toHaveLength(9);
    expect(parsed.warnings).toEqual([]);
    expect(reconcileTotals(parsed)).toEqual([]);
  });

  it('renda fixa em 3 linhas: junta a taxa dividida entre produto e emissor', () => {
    expect(find('LCA BANCO EXEMPLO')).toMatchObject({
      name: 'LCA BANCO EXEMPLO S A · IPCA + 7% · venc. 20/01/2027',
      sourceCategory: 'LCA',
      grossValue: '1000',
      fixedIncome: { issuer: 'BANCO EXEMPLO S A', indexer: 'IPCA', rateType: 'INDEX_PLUS_SPREAD', rate: '7', maturityDate: '2027-01-20', taxExempt: true },
    });
  });

  it('debênture prefixada com taxa na linha de valores; isenção fica para a revisão', () => {
    const deb = find('EMPRESA BETA');
    expect(deb?.fixedIncome).toMatchObject({ indexer: 'PRE', rateType: 'FIXED', rate: '15', maturityDate: '2035-12-15' });
    expect(deb?.fixedIncome?.taxExempt).toBeUndefined();
    expect(parse().notes).toEqual(expect.arrayContaining([expect.stringMatching(/2 debênture/)]));
  });

  it('internacional: nome reconstruído de várias linhas, ISIN/ticker, exposição em USD', () => {
    expect(find('FUNDO GLOBAL')).toMatchObject({
      name: 'FUNDO GLOBAL EXEMPLO "A" (USD) ACC', isin: 'LU0000000001', assetType: 'FUND',
      currency: 'BRL', exposureCurrency: 'USD', quantity: '10', costBasis: '900', grossValue: '1000',
    });
    expect(find('OUTRO FUNDO')).toMatchObject({ name: 'OUTRO FUNDO HIGH YIELD ACC', isin: 'LU0000000002' });
    expect(find('Exemplo ETF')).toMatchObject({ ticker: 'EXM', assetType: 'ETF', exposureCurrency: 'USD', costBasis: '800' });
    expect(parse().notes).toEqual(expect.arrayContaining([expect.stringMatching(/29\/09\/2026 \(R\$ 5,00\/USD\)/)]));
  });

  it('fundos: liquidez D+N e cota exata derivada do saldo', () => {
    expect(find('FUNDO MM')).toMatchObject({ liquidityDays: 30, quantity: '1000', unitPrice: '2', grossValue: '2000' });
  });

  it('renda variável: tipo pela subseção', () => {
    expect(find('ABCD11')).toMatchObject({ assetType: 'FII', quantity: '10', grossValue: '1000' });
    expect(find('EFGH3')).toMatchObject({ assetType: 'STOCK', ticker: 'EFGH3' });
  });

  it('alerta instituição de fora do grupo (Open Finance) — risco de contagem dupla', () => {
    const parsed = parse(btgStatement({ extraInstitution: 'Banco Qualquer' }));
    expect(parsed.warnings).toEqual(expect.arrayContaining([expect.stringMatching(/"Banco Qualquer".*contar em dobro/)]));
  });

  it('reconciliação por mercado aponta o mercado divergente', () => {
    const parsed = parse(btgStatement({ rfTotal: '3.500,00' }));
    expect(parsed.warnings).toEqual([expect.stringMatching(/Mercado Renda Fixa: capturado 3000.00 ≠ informado 3500.00/)]);
  });
});

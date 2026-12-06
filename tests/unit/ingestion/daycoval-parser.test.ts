import { describe, expect, it } from 'vitest';
import { ParsedStatementSchema, reconcileTotals } from '../../../src/application/ingestion/index.js';
import { DaycovalConsolidatedParser } from '../../../src/infrastructure/parsers/daycoval/DaycovalConsolidatedParser.js';
import { createDefaultParserRegistry } from '../../../src/infrastructure/parsers/index.js';
import { daycovalStatement } from '../../fixtures/daycoval.js';
import { interPjStatement } from '../../fixtures/inter-pj.js';

const parser = new DaycovalConsolidatedParser();
const parse = (doc = daycovalStatement()) => ParsedStatementSchema.parse(parser.parse(doc));
const byName = (fragment: string) => parse().positions.find((p) => p.name.includes(fragment));

describe('DaycovalConsolidatedParser — detecção', () => {
  it('reconhece o extrato consolidado e o registry escolhe o parser certo entre os dois de RF', () => {
    expect(parser.detect(daycovalStatement()).confidence).toBeGreaterThanOrEqual(0.9);
    expect(parser.detect(interPjStatement()).confidence).toBe(0);
    const registry = createDefaultParserRegistry();
    expect(registry.resolve(daycovalStatement()).key).toBe('daycoval.extrato-consolidado');
    expect(registry.resolve(interPjStatement()).key).toBe('inter.renda-fixa.posicao');
  });
});

describe('DaycovalConsolidatedParser — parsing', () => {
  it('lê todas as posições e reconcilia por papel, por classe e pelo líquido total', () => {
    const parsed = parse();
    expect(parsed.referenceDate).toBe('2026-09-30');
    expect(parsed.positions).toHaveLength(8); // 3 CDB + CRA + CRI + DEB + LCA + fundo
    expect(parsed.reportedTotal).toBe('37740'); // classe 35.240 + fundos 2.500
    expect(parsed.warnings).toEqual([]);
    expect(reconcileTotals(parsed)).toEqual([]);
  });

  it('nunca expõe o CPF/CNPJ: usa só para inferir PF/PJ', () => {
    expect(parse().account).toEqual({ holderType: 'PF' });
    expect(parse(daycovalStatement({ holderDoc: '11.222.333/0001-81' })).account).toEqual({ holderType: 'PJ' });
    expect(JSON.stringify(parse())).not.toMatch(/111\.?444\.?777|FULANO|RUA EXEMPLO/);
  });

  it('taxa com ponto decimal: "110.00" é 110% do CDI (não 11000)', () => {
    expect(byName('110% CDI')).toMatchObject({
      name: 'CDB BANCO EXEMPLO S/A · 110% CDI · venc. 01/02/2027',
      liquidityDays: 0, // liquidez após 02/02/2024, já passada
      costBasis: '10000',
      grossValue: '12000',
      taxEstimate: '350',
      netValue: '11650',
      pricing: { method: 'CURVE' },
      fixedIncome: { issuer: 'BANCO EXEMPLO S/A', indexer: 'CDI', rateType: 'PCT_OF_INDEX', rate: '110', graceDate: '2024-02-02', taxExempt: false },
    });
  });

  it('Pré é taxa fixa; carência = vencimento não tem liquidez diária', () => {
    const pre = byName('Pré 14,5%');
    expect(pre?.fixedIncome).toMatchObject({ indexer: 'PRE', rateType: 'FIXED', rate: '14.5' });
    expect(pre?.fixedIncome?.graceDate).toBeUndefined();
    expect(pre?.liquidityDays).toBeUndefined();
  });

  it('"Pós" com taxa baixa vira IPCA + spread e é registrado como premissa (não bloqueia)', () => {
    const parsed = parse();
    expect(parsed.positions.find((p) => p.name.startsWith('CDB BANCO TERCEIRO'))?.fixedIncome).toMatchObject({
      indexer: 'IPCA',
      rateType: 'INDEX_PLUS_SPREAD',
      rate: '8.5',
    });
    expect(parsed.notes).toHaveLength(1);
    expect(parsed.notes[0]).toMatch(/IPCA \+ spread em 3 título/); // CDB, CRA e DEB
  });

  it('"Pós" com taxa na faixa ambígua gera aviso em vez de chute', () => {
    const parsed = parse(
      daycovalStatement({
        extraPage1Rows: ['BANCO EXEMPLO S/A  CDB  Pós  30.00  01/02/2024  02/02/2024  01/02/2027  1.000,00  1.100,00  0,00  20,00  1.080,00'],
      }),
    );
    expect(parsed.warnings.some((w) => w.includes('é ambíguo'))).toBe(true);
    // A linha extra também quebra a reconciliação do papel e do líquido.
    expect(parsed.warnings.some((w) => w.startsWith('TOTAL PAPEL CDB'))).toBe(true);
  });

  it('marcação a mercado: guarda o valor MTM e anexa a curva da linha "**"', () => {
    expect(byName('CRI EMPRESA BETA')).toMatchObject({
      grossValue: '2050',
      pricing: { method: 'MTM', curveGrossValue: '2100', curveNetValue: '2100' },
      fixedIncome: { taxExempt: true },
    });
    // CRA sem linha "**": só MTM.
    expect(byName('CRA EMPRESA ALFA')?.pricing).toEqual({ method: 'MTM' });
  });

  it('emitente quebrado acima e abaixo da linha é reconstruído; DEB com IR zero e ganho é isenta', () => {
    expect(byName('DEB ')).toMatchObject({
      name: 'DEB INDUSTRIA GAMA DO VALE S · IPCA + 9% · venc. 15/08/2027',
      fixedIncome: { issuer: 'INDUSTRIA GAMA DO VALE S', taxExempt: true },
      pricing: { method: 'MTM', curveGrossValue: '1035' },
    });
  });

  it('fundo: colunas na ordem real, validada pela aritmética', () => {
    expect(byName('FUNDO EXEMPLO')).toMatchObject({
      assetType: 'FUND',
      quantity: '1000',
      unitPrice: '2.5',
      costBasis: '1000',
      grossValue: '2500',
      taxEstimate: '225',
      netValue: '2275',
    });
    // A conta do cotista aparece na linha de origem: deve sair mascarada.
    expect(byName('FUNDO EXEMPLO')?.source?.line).toContain('******223');
    expect(JSON.stringify(parse())).not.toContain('0001112223');
  });

  it('acusa divergência com o "Total da Carteira (Líquido)"', () => {
    const parsed = parse(daycovalStatement({ netTotal: '40.000,00' }));
    expect(parsed.warnings).toEqual([expect.stringMatching(/Total da Carteira/)]);
  });
});

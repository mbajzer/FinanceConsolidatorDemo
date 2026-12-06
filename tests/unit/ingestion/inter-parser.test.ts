import { describe, expect, it } from 'vitest';
import { ParsedStatementSchema, reconcileTotals } from '../../../src/application/ingestion/index.js';
import { InterFixedIncomePositionParser } from '../../../src/infrastructure/parsers/inter/InterFixedIncomePositionParser.js';
import { interPjStatement } from '../../fixtures/inter-pj.js';
import { exampleStatement } from '../../fixtures/example-broker.js';

const parser = new InterFixedIncomePositionParser();
const parse = (doc = interPjStatement()) => ParsedStatementSchema.parse(parser.parse(doc));

describe('InterFixedIncomePositionParser — detecção', () => {
  it('reconhece o extrato de RF do Inter', () => {
    expect(parser.detect(interPjStatement()).confidence).toBeGreaterThanOrEqual(0.85);
  });

  it('não reconhece extrato de RF de outro banco nem outros layouts', () => {
    const otherBank = {
      format: 'text',
      origin: 'pdf',
      pages: [{ number: 1, lines: ['EXTRATO DE POSIÇÃO DE RENDA FIXA', 'BANCO QUALQUER S/A'] }],
    } as const;
    expect(parser.detect(otherBank).confidence).toBe(0);
    expect(parser.detect(exampleStatement()).confidence).toBe(0);
  });
});

describe('InterFixedIncomePositionParser — parsing', () => {
  it('lê cabeçalho, conta mascarada, titular PJ e soma os totais de todos os produtos', () => {
    const parsed = parse();
    expect(parsed.institution.name).toBe('Banco Inter');
    expect(parsed.account).toEqual({ ref: '******766', holderType: 'PJ' });
    expect(parsed.referenceDate).toBe('2026-09-30');
    expect(parsed.reportedTotal).toBe('21600'); // 15.300 + 6.300
    expect(parsed.positions).toHaveLength(3);
    expect(reconcileTotals(parsed)).toEqual([]);
  });

  it('cada nota vira um título com termos próprios', () => {
    const [first, second] = parse().positions;
    expect(first).toMatchObject({
      externalRef: '100000001',
      name: 'CDB LIQUIDEZ DIARIA PJ · 100% do CDI · venc. 01/06/2028',
      assetType: 'FIXED_INCOME',
      sourceCategory: 'CDB LIQUIDEZ DIARIA PJ',
      liquidityDays: 0,
      costBasis: '10000',
      grossValue: '10200',
      taxEstimate: '45',
      netValue: '10155',
      fixedIncome: {
        issuer: 'Banco Inter',
        indexer: 'CDI',
        rateType: 'PCT_OF_INDEX',
        rate: '100',
        issueDate: '2026-06-01',
        maturityDate: '2028-06-01',
        taxExempt: false,
      },
      source: { page: 1 },
    });
    expect(second?.fixedIncome).toMatchObject({ rate: '102', rateType: 'PCT_OF_INDEX' });
  });

  it('LCA em outra página: isenta, IPCA + spread, sem liquidez diária', () => {
    const lca = parse().positions[2];
    expect(lca).toMatchObject({ sourceCategory: 'LCA PJ', fixedIncome: { taxExempt: true, indexer: 'IPCA', rateType: 'INDEX_PLUS_SPREAD', rate: '6.5' } });
    expect(lca?.liquidityDays).toBeUndefined();
  });

  it('resgate parcial: custo remanescente pró-rata e aviso para revisão', () => {
    const parsed = parse();
    // 8.000 × (1 − 2.100 / 8.400) = 6.000
    expect(parsed.positions[2]?.costBasis).toBe('6000');
    expect(parsed.warnings).toEqual([expect.stringMatching(/Nota 100000003: houve resgate parcial/)]);
  });

  it('linha de nota fora do layout gera aviso em vez de sumir', () => {
    const parsed = parse(interPjStatement({ firstNoteLine: '100000001  01/06/2026  coluna-quebrada  R$ 10.000,00' }));
    expect(parsed.positions).toHaveLength(2);
    expect(parsed.warnings.some((w) => w.includes('linha de nota não reconhecida'))).toBe(true);
    // E a reconciliação acusa o valor faltante.
    expect(reconcileTotals(parsed)[0]).toMatch(/difere do total/);
  });

  it('acusa inconsistência aritmética (coluna deslocada)', () => {
    const parsed = parse(
      interPjStatement({
        firstNoteLine:
          '100000001  01/06/2026  01/06/2028  R$ 10.000,00  CDB  100% do CDI  R$ 200,00  R$ 0,00  R$ 0,00  R$ 10.200,00  R$ 45,00  R$ 10.200,00  22,5%',
      }),
    );
    expect(parsed.warnings.some((w) => w.includes('bruto − IR/IOF ≠ líquido'))).toBe(true);
  });
});

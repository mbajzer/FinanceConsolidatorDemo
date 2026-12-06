import { describe, expect, it } from 'vitest';
import { ParsedStatementSchema, ParserNotFoundError, ParserRegistry } from '../../../src/application/ingestion/index.js';
import { GenericLayoutParser } from '../../../src/infrastructure/parsers/generic/GenericLayoutParser.js';
import { exampleLayout, exampleStatement } from '../../fixtures/example-broker.js';

const parser = new GenericLayoutParser(exampleLayout);

describe('GenericLayoutParser', () => {
  it('detecta o layout pela assinatura do documento', () => {
    expect(parser.detect(exampleStatement()).confidence).toBe(1);
    const other = { format: 'text', origin: 'pdf', pages: [{ number: 1, lines: ['BANCO QUALQUER'] }] } as const;
    expect(parser.detect(other).confidence).toBe(0);
  });

  it('extrai cabeçalho, seções e posições em formato canônico', () => {
    const parsed = ParsedStatementSchema.parse(parser.parse(exampleStatement()));

    expect(parsed.referenceDate).toBe('2026-09-30');
    expect(parsed.account).toEqual({ ref: '******456', holderType: 'PF' });
    expect(parsed.reportedTotal).toBe('61634.56');
    expect(parsed.warnings).toEqual([]);
    expect(parsed.positions).toHaveLength(5);

    const [cdb, lca, petr] = parsed.positions;
    expect(cdb).toMatchObject({
      name: 'CDB BANCO ALFA',
      assetType: 'FIXED_INCOME',
      sourceCategory: 'Renda Fixa',
      costBasis: '10000',
      grossValue: '12500',
      taxEstimate: '300',
      netValue: '12200',
      fixedIncome: { issuer: 'BANCO ALFA', indexer: 'CDI', rate: '110', issueDate: '2024-04-17', maturityDate: '2027-04-19' },
    });
    expect(lca?.fixedIncome).toMatchObject({ indexer: 'IPCA', rate: '6.5' });
    expect(petr).toMatchObject({ ticker: 'PETR4', assetType: 'STOCK', quantity: '100', unitPrice: '38', grossValue: '3800' });
    expect(parsed.positions[4]).toMatchObject({ ticker: 'HGLG11', assetType: 'FII', sourceCategory: 'FII' });
  });
});

describe('ParserRegistry', () => {
  it('resolve pelo parser de maior confiança', () => {
    const registry = new ParserRegistry([parser]);
    expect(registry.resolve(exampleStatement()).key).toBe('example.posicao');
  });

  it('falha de forma explícita quando ninguém reconhece o documento', () => {
    const registry = new ParserRegistry([parser]);
    const unknown = { format: 'text', origin: 'pdf', pages: [{ number: 1, lines: ['???'] }] } as const;
    expect(() => registry.resolve(unknown)).toThrow(ParserNotFoundError);
  });

  it('rejeita chaves duplicadas', () => {
    expect(() => new ParserRegistry([parser, new GenericLayoutParser(exampleLayout)])).toThrow(/duplicado/);
  });
});

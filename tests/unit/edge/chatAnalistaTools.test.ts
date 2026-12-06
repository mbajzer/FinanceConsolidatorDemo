import { describe, expect, it } from 'vitest';
import {
  POSITIONS_LIMIT, TOOLS, TOOL_STATUS, ToolInputError, parseAllocationInput, parsePositionsInput, rateLabel,
  selectPositions, type PositionRow,
} from '../../../supabase/functions/chat-analista/tools.js';

const position = (over: Partial<PositionRow>): PositionRow => ({
  name: 'Ativo', ticker: null, asset_type: 'FIXED_INCOME', holder_types: ['PF'], quantity: 1, cost_basis: 100,
  gross_value: 100, net_value: 95, weight_pct: 1, issuer: null, indexer: null, rate_type: null, rate: null,
  maturity_date: null, tax_exempt: false, liquidity_days: 0, asset_class_code: 'RF_BANCARIA',
  asset_class_name: 'CDB / LCI / LCA', strategy_name: null, rf_indexer_name: null, liquidity_name: null,
  geography_name: null, currency_name: null, ...over,
});

describe('chat-analista tool definitions', () => {
  it('has a status message for every tool and object schemas without extra properties', () => {
    for (const tool of TOOLS) {
      expect(TOOL_STATUS[tool.name]).toBeTruthy();
      expect(tool.input_schema).toMatchObject({ type: 'object', additionalProperties: false });
    }
  });
});

describe('chat-analista tool input validation', () => {
  it('defaults the allocation scope to the consolidated portfolio', () => {
    expect(parseAllocationInput({ dimensao: 'RF_INDEXER' })).toEqual({ dimensao: 'RF_INDEXER', escopo: 'TOTAL' });
    expect(parseAllocationInput({ dimensao: 'ASSET_CLASS', escopo: 'PJ' }).escopo).toBe('PJ');
  });

  it.each([
    ['missing dimension', {}],
    ['unknown dimension', { dimensao: 'SETOR' }],
    ['unknown scope', { dimensao: 'ASSET_CLASS', escopo: 'PF,PJ' }],
    ['non-object input', 'ASSET_CLASS'],
  ])('rejects allocation input with %s', (_label, input) => {
    expect(() => parseAllocationInput(input)).toThrow(ToolInputError);
  });

  it('accepts an empty position search with the default limit', () => {
    expect(parsePositionsInput({})).toMatchObject({ texto: null, classe: null, titular: null, limite: POSITIONS_LIMIT.default });
  });

  it.each([
    ['limit above the maximum', { limite: POSITIONS_LIMIT.max + 1 }],
    ['fractional limit', { limite: 2.5 }],
    ['class that is not a code', { classe: "TESOURO' or 1=1" }],
    ['malformed maturity date', { vencimento_ate: '31/12/2030' }],
    ['unknown asset type', { tipo: 'NFT' }],
    ['text too long', { texto: 'x'.repeat(81) }],
  ])('rejects position search with %s', (_label, input) => {
    expect(() => parsePositionsInput(input)).toThrow(ToolInputError);
  });
});

describe('chat-analista position selection', () => {
  const rows = [
    position({ name: 'Tesouro IPCA+ 2035', asset_type: 'TREASURY', gross_value: 5000, maturity_date: '2035-05-15' }),
    position({ name: 'CDB Banco X', gross_value: 8000, maturity_date: '2027-01-10', holder_types: ['PJ'] }),
    position({ name: 'Ação Petrobras', ticker: 'PETR4', asset_type: 'STOCK', gross_value: 3000 }),
  ];

  it('sorts by value, cuts at the limit and reports the total of everything that matched', () => {
    const result = selectPositions(rows, parsePositionsInput({ limite: 2 }));
    expect(result.posicoes.map((p) => p.nome)).toEqual(['CDB Banco X', 'Tesouro IPCA+ 2035']);
    expect(result).toMatchObject({ total_posicoes: 3, valor_bruto_total: 16000, posicoes_omitidas: 1 });
  });

  it('matches text in name or ticker ignoring case and accents', () => {
    expect(selectPositions(rows, parsePositionsInput({ texto: 'acao' })).posicoes[0]?.ticker).toBe('PETR4');
    expect(selectPositions(rows, parsePositionsInput({ texto: 'petr' })).total_posicoes).toBe(1);
  });

  it('filters by holder and by maturity, leaving out positions without maturity', () => {
    expect(selectPositions(rows, parsePositionsInput({ titular: 'PJ' })).posicoes.map((p) => p.nome)).toEqual(['CDB Banco X']);
    expect(selectPositions(rows, parsePositionsInput({ vencimento_ate: '2030-12-31' })).posicoes.map((p) => p.nome))
      .toEqual(['CDB Banco X']);
  });

  it('describes the fixed-income rate by its type', () => {
    expect(rateLabel({ rate: 110, rate_type: 'PCT_OF_INDEX', indexer: 'CDI' })).toBe('110% CDI');
    expect(rateLabel({ rate: 6.2, rate_type: 'INDEX_PLUS_SPREAD', indexer: 'IPCA' })).toBe('IPCA + 6.2%');
    expect(rateLabel({ rate: null, rate_type: null, indexer: null })).toBeNull();
  });
});

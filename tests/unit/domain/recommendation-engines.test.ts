import { describe, expect, it } from 'vitest';
import type { AssetType } from '../../../src/domain/asset/index.js';
import type { AssetBuckets } from '../../../src/domain/classification/index.js';
import { TargetAllocation } from '../../../src/domain/goal/index.js';
import type { ConsolidatedPosition } from '../../../src/domain/portfolio/index.js';
import {
  LockedAssetPolicy, MultiDimensionalAllocator, NoLossPolicy, type RebalancePlan,
} from '../../../src/domain/recommendation/index.js';
import { BRL, Money, Percentage } from '../../../src/domain/shared/index.js';
import { bucket, snapshot } from '../../helpers/builders.js';

const POS = bucket('RF_INDEXER', 'POS_FIXADO');
const INFL = bucket('RF_INDEXER', 'INFLACAO');
const PRE = bucket('RF_INDEXER', 'PREFIXADO');
const FORA = bucket('RF_INDEXER', 'FORA_RF');
const LIQ = bucket('STRATEGY', 'LIQUIDEZ');
const PROT = bucket('STRATEGY', 'PROTECAO');
const CRESC = bucket('STRATEGY', 'CRESCIMENTO');

function pos(
  id: string, gross: string, buckets: AssetBuckets,
  o: { type?: AssetType; net?: string; cost?: string; liquidityDays?: number; ticker?: string } = {},
): ConsolidatedPosition {
  return {
    asset: {
      id, name: id, type: o.type ?? 'FIXED_INCOME', currency: BRL,
      ...(o.ticker ? { ticker: o.ticker } : {}),
      ...(o.liquidityDays !== undefined ? { liquidityDays: o.liquidityDays } : {}),
    },
    buckets, holderTypes: ['PF'], accountIds: ['a'],
    grossValue: Money.of(gross), netValue: Money.of(o.net ?? gross),
    ...(o.cost ? { costBasis: Money.of(o.cost) } : {}),
  };
}

const target = (dimension: 'RF_INDEXER' | 'STRATEGY', entries: [typeof POS, number][], band = 5) =>
  TargetAllocation.create(dimension, entries.map(([b, t]) => ({ bucket: b, target: Percentage.of(t) })), Percentage.of(band));

const constraints = (min = 100) => ({ minOrderAmount: Money.of(min), valuationBasis: 'GROSS' as const });
const engine = new MultiDimensionalAllocator();

// Carteira-base (100 mil): CDB pós/liquidez 60, NTN-B inflação/proteção 20, ações 20.
const base = () => [
  pos('CDB', '60000', { RF_INDEXER: POS, STRATEGY: LIQ }, { liquidityDays: 0 }),
  pos('NTNB', '20000', { RF_INDEXER: INFL, STRATEGY: PROT }, { type: 'TREASURY', liquidityDays: 1 }),
  pos('PETR4', '20000', { RF_INDEXER: FORA, STRATEGY: CRESC }, { type: 'STOCK', ticker: 'PETR4', cost: '15000' }),
];
const targets = () => [
  target('RF_INDEXER', [[POS, 40], [INFL, 30], [FORA, 30]]),
  target('STRATEGY', [[LIQ, 40], [PROT, 30], [CRESC, 30]]),
];
const amountByCell = (orders: readonly { cell: { label: string }; amount: Money; side: string }[]) =>
  Object.fromEntries(orders.map((o) => [o.cell.label, `${o.side} ${o.amount.amount.toFixed(2)}`]));

describe('NewInvestmentEngine (aporte) em duas dimensões', () => {
  it('distribui só com compras, zerando os desvios de ambas as dimensões quando possível', () => {
    // Pós-aporte 150 mil: alvos Pós 60 / Inflação 45 / Fora 45 → déficits 0 / 25 / 25.
    const plan = engine.allocate({ portfolio: snapshot(base()), targets: targets(), constraints: constraints(), contribution: Money.of(50000) });
    expect(amountByCell(plan.orders)).toEqual({
      'INFLACAO · PROTECAO': 'BUY 25000.00',
      'FORA_RF · CRESCIMENTO': 'BUY 25000.00',
    });
    expect(plan.unallocated.isZero()).toBe(true);
    expect(plan.orders.every((o) => o.side === 'BUY')).toBe(true);
    for (const list of Object.values(plan.gapsAfter)) {
      for (const g of list ?? []) expect(g.gapValue.amount.abs().lt(1)).toBe(true);
    }
    // Compra aponta os ativos que já existem na célula como veículo.
    expect(plan.orders[0]?.buyCandidates?.map((c) => c.name)).toEqual(['NTNB']);
    expect(plan.orders[0]?.rationale).toContain('INFLACAO: 20,0% → alvo 30,0%');
  });

  it('aporte insuficiente: vai para o que está mais longe do alvo e a soma fecha no centavo', () => {
    const plan = engine.allocate({ portfolio: snapshot(base()), targets: targets(), constraints: constraints(), contribution: Money.of(1234.56) });
    const total = Money.sum(plan.orders.map((o) => o.amount));
    expect(total.amount.toFixed(2)).toBe('1234.56');
    expect(plan.orders.some((o) => o.cell.label === 'POS_FIXADO · LIQUIDEZ')).toBe(false);
  });

  it('ordem mínima: não gera ordens abaixo do mínimo', () => {
    const plan = engine.allocate({ portfolio: snapshot(base()), targets: targets(), constraints: constraints(1000), contribution: Money.of(1500) });
    expect(plan.orders.every((o) => o.amount.amount.gte(1000))).toBe(true);
    expect(Money.sum(plan.orders.map((o) => o.amount)).amount.toFixed(2)).toBe('1500.00');
  });

  it('alvo sem ativo na carteira vira compra em célula virtual, com aviso', () => {
    const t = [target('RF_INDEXER', [[POS, 40], [INFL, 20], [PRE, 10], [FORA, 30]]), target('STRATEGY', [[LIQ, 40], [PROT, 30], [CRESC, 30]])];
    const plan = engine.allocate({ portfolio: snapshot(base()), targets: t, constraints: constraints(), contribution: Money.of(20000) });
    const virtual = plan.orders.find((o) => o.cell.virtual);
    expect(virtual?.cell.label).toBe('PREFIXADO');
    expect(virtual?.amount.isPositive()).toBe(true);
    expect(plan.warnings).toEqual(expect.arrayContaining([expect.stringMatching(/Sem ativo na carteira em "PREFIXADO"/)]));
  });

  it('ativo sem classificação numa dimensão com alvo fica fora do cálculo, com aviso', () => {
    const positions = [...base(), pos('KDIF11', '5000', { STRATEGY: CRESC }, { type: 'OTHER', ticker: 'KDIF11' })];
    const plan = engine.allocate({ portfolio: snapshot(positions), targets: targets(), constraints: constraints(), contribution: Money.of(10000) });
    expect(plan.warnings[0]).toMatch(/1 ativo\(s\) sem classificação em RF_INDEXER\/STRATEGY.*KDIF11/);
  });
});

describe('ReallocationEngine (rebalanceamento)', () => {
  const policies = [new LockedAssetPolicy(new Set(['PENSION', 'CRYPTO']), ['FMP', 'FGTS']), new NoLossPolicy()];
  const propose = (positions: ConsolidatedPosition[], mode: 'BAND_ONLY' | 'FULL' = 'BAND_ONLY', t = targets()): RebalancePlan =>
    engine.propose({ portfolio: snapshot(positions), targets: t, constraints: constraints(), sellPolicies: policies, mode });

  it('dentro das bandas: nada a fazer', () => {
    const balanced = [
      pos('CDB', '41000', { RF_INDEXER: POS, STRATEGY: LIQ }),
      pos('NTNB', '29000', { RF_INDEXER: INFL, STRATEGY: PROT }, { type: 'TREASURY' }),
      pos('PETR4', '30000', { RF_INDEXER: FORA, STRATEGY: CRESC }, { type: 'STOCK' }),
    ];
    const plan = propose(balanced);
    expect(plan).toMatchObject({ withinBands: true, orders: [] });
  });

  it('vende o excesso e compra o que falta, autofinanciado', () => {
    // CDB 60% (alvo 40) → vender 20 mil; comprar 10 mil em inflação/proteção e 10 mil em ações.
    const plan = propose(base());
    expect(amountByCell(plan.orders)).toEqual({
      'POS_FIXADO · LIQUIDEZ': 'SELL 20000.00',
      'INFLACAO · PROTECAO': 'BUY 10000.00',
      'FORA_RF · CRESCIMENTO': 'BUY 10000.00',
    });
    expect(plan.netCashFlow.isZero()).toBe(true);
    expect(plan.orders[0]?.sells).toEqual([expect.objectContaining({ name: 'CDB', amount: Money.of('20000.00') })]);
  });

  it('respeita travas e não vende com prejuízo (o vendável limita o rebalanceamento)', () => {
    const positions = [
      pos('PREV', '50000', { RF_INDEXER: POS, STRATEGY: LIQ }, { type: 'PENSION' }),
      pos('FMP FGTS', '10000', { RF_INDEXER: POS, STRATEGY: LIQ }, { type: 'FUND' }),
      pos('CDB', '5000', { RF_INDEXER: POS, STRATEGY: LIQ }, { cost: '6000' }), // prejuízo
      pos('NTNB', '20000', { RF_INDEXER: INFL, STRATEGY: PROT }, { type: 'TREASURY' }),
      pos('PETR4', '15000', { RF_INDEXER: FORA, STRATEGY: CRESC }, { type: 'STOCK' }),
    ];
    const plan = propose(positions);
    expect(plan.orders).toEqual([]); // tudo o que está acima do alvo está travado
    expect(plan.blocked.map((b) => [b.name, b.reason])).toEqual([
      ['PREV', 'tipo PENSION travado para venda'],
      ['FMP FGTS', 'nome contém "FMP" (travado para venda)'],
      ['CDB', 'prejuízo não realizado de R$ 1000.00'],
    ]);
  });

  it('prioriza vender o que gera menos IR e tem mais liquidez; estima o IR', () => {
    const positions = [
      pos('CDB_IR', '30000', { RF_INDEXER: POS, STRATEGY: LIQ }, { net: '29400', liquidityDays: 0 }), // provisão 2%
      pos('LCA', '30000', { RF_INDEXER: POS, STRATEGY: LIQ }, { liquidityDays: 0 }),
      pos('NTNB', '20000', { RF_INDEXER: INFL, STRATEGY: PROT }, { type: 'TREASURY' }),
      pos('PETR4', '20000', { RF_INDEXER: FORA, STRATEGY: CRESC }, { type: 'STOCK' }),
    ];
    // LCA isenta vem primeiro.
    const withExempt = positions.map((p) => (p.asset.id === 'LCA'
      ? { ...p, asset: { ...p.asset, fixedIncome: { taxExempt: true, fgcCovered: true } } } : p));
    const plan = propose(withExempt);
    const sells = plan.orders.find((o) => o.side === 'SELL')?.sells ?? [];
    expect(sells.map((s) => [s.name, s.amount.amount.toFixed(2), s.estimatedTax?.amount.toFixed(2)])).toEqual([
      ['LCA', '20000.00', '0.00'],
    ]);
  });

  it('isenção de ações: vendas de ações ≤ R$ 20 mil no plano não pagam IR', () => {
    const positions = [
      pos('CDB', '20000', { RF_INDEXER: POS, STRATEGY: LIQ }),
      pos('NTNB', '20000', { RF_INDEXER: INFL, STRATEGY: PROT }, { type: 'TREASURY' }),
      pos('PETR4', '60000', { RF_INDEXER: FORA, STRATEGY: CRESC }, { type: 'STOCK', ticker: 'PETR4', cost: '30000' }),
    ];
    const plan = propose(positions);
    const petr = plan.orders.flatMap((o) => o.sells ?? []).find((s) => s.name === 'PETR4');
    expect(petr?.amount.amount.toFixed(2)).toBe('30000.00');
    // 30 mil > 20 mil: tributado a 15% sobre a parcela de ganho (50% do valor) = 2.250
    expect(petr?.estimatedTax?.amount.toFixed(2)).toBe('2250.00');

    const small = propose(positions.map((p) => (p.asset.id === 'PETR4' ? { ...p, grossValue: Money.of(45000), netValue: Money.of(45000) } : p)));
    const petrSmall = small.orders.flatMap((o) => o.sells ?? []).find((s) => s.name === 'PETR4');
    expect(petrSmall?.amount.amount.lte(20000)).toBe(true);
    expect(petrSmall?.estimatedTax?.isZero()).toBe(true);
    expect(petrSmall?.taxBasis).toMatch(/isento/);
  });

  it('modo FULL mexe mesmo dentro da banda', () => {
    const near = [
      pos('CDB', '43000', { RF_INDEXER: POS, STRATEGY: LIQ }),
      pos('NTNB', '27000', { RF_INDEXER: INFL, STRATEGY: PROT }, { type: 'TREASURY' }),
      pos('PETR4', '30000', { RF_INDEXER: FORA, STRATEGY: CRESC }, { type: 'STOCK' }),
    ];
    expect(propose(near, 'BAND_ONLY').orders).toEqual([]);
    expect(amountByCell(propose(near, 'FULL').orders)).toEqual({ 'POS_FIXADO · LIQUIDEZ': 'SELL 3000.00', 'INFLACAO · PROTECAO': 'BUY 3000.00' });
  });
});

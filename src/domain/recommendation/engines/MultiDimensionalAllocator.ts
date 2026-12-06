import type { AllocationDimension, BucketRef } from '../../classification/index.js';
import type { TargetAllocation } from '../../goal/index.js';
import { type ConsolidatedPosition, positionValue } from '../../portfolio/index.js';
import { type Decimal, DomainError, HUNDRED, Money, dec } from '../../shared/index.js';
import type { NewInvestmentEngine, NewInvestmentInput } from '../NewInvestmentEngine.js';
import type { ReallocationEngine, ReallocationInput } from '../ReallocationEngine.js';
import type { RecommendationInput } from '../RecommendationInput.js';
import { type AllocationGap, computeGapsFromValues } from '../model/AllocationGap.js';
import type {
  BlockedPosition, BuyCandidate, CellRef, ContributionPlan, OrderSuggestion, RebalancePlan, SellAllocation,
} from '../model/Plans.js';
import { STOCK_MONTHLY_EXEMPTION, estimateSaleTaxRate } from '../policies/saleTax.js';
import { solveBoxedLeastSquares } from '../optimizer/boxedLeastSquares.js';

interface Cell {
  readonly ref: CellRef;
  readonly positions: readonly ConsolidatedPosition[];
  readonly value: Money;
}

interface Context {
  readonly input: RecommendationInput;
  readonly dims: readonly AllocationDimension[];
  readonly cells: readonly Cell[];
  /** Valor atual por bucket em cada dimensão (de TODAS as posições classificadas nela). */
  readonly bucketValues: ReadonlyMap<AllocationDimension, ReadonlyMap<string, { bucket: BucketRef; value: Money }>>;
  readonly total: Money;
  readonly value: (p: ConsolidatedPosition) => Money;
  readonly warnings: string[];
}

/** Movimentos abaixo disto (R$) são ruído numérico do otimizador, não ordens. */
const DUST = 1;
/** Prioridade de venda quando o IR não é estimável: entre "sem IR" e "IR alto". */
const UNKNOWN_TAX_RATIO = dec('0.075');
const LISTED_TYPES = new Set(['STOCK', 'FII', 'ETF', 'BDR']);

/**
 * Motores de aporte e de rebalanceamento sobre alvos em VÁRIAS dimensões ao mesmo tempo.
 *
 * As posições são agrupadas em células (combinação de buckets das dimensões com alvo). O
 * otimizador escolhe quanto movimentar em cada célula minimizando Σ (peso − alvo)² de todas
 * as dimensões; depois as ordens de venda são distribuídas entre as posições da célula
 * priorizando menor IR e maior liquidez, e as de compra listam os ativos já existentes.
 */
export class MultiDimensionalAllocator implements NewInvestmentEngine, ReallocationEngine {
  allocate(input: NewInvestmentInput): ContributionPlan {
    if (!input.contribution.isPositive()) throw new DomainError('INVALID_CONTRIBUTION', 'O aporte deve ser positivo');
    const ctx = buildContext(input);
    const after = ctx.total.plus(input.contribution);
    const s = input.contribution.ratioTo(after).toNumber();

    const amounts = ctx.cells.length === 0
      ? []
      : this.solve(ctx, after, ctx.cells.map(() => 0), ctx.cells.map(() => s), s, input.contribution);
    const orders: OrderSuggestion[] = [];
    ctx.cells.forEach((cell, i) => {
      const amount = amounts[i];
      if (amount?.isPositive()) orders.push(buyOrder(ctx, cell, amount));
    });
    if (ctx.cells.length === 0) ctx.warnings.push('Nenhuma posição classificada nas dimensões com alvo: aporte não distribuído');

    const allocated = Money.sum(orders.map((o) => o.amount), after.currency);
    return {
      dimensions: ctx.dims,
      asOfDate: input.portfolio.asOfDate,
      total: after,
      contribution: input.contribution,
      unallocated: input.contribution.minus(allocated),
      gapsBefore: gaps(ctx, ctx.total, new Map()),
      gapsAfter: gaps(ctx, after, cellDeltas(ctx, amounts)),
      orders: orders.sort((a, b) => b.amount.compare(a.amount)),
      blocked: [],
      warnings: ctx.warnings,
    };
  }

  propose(input: ReallocationInput): RebalancePlan {
    const ctx = buildContext(input);
    const zero = Money.zero(ctx.total.currency);
    const gapsBefore = gaps(ctx, ctx.total, new Map());

    // Travas e prejuízo: o que é bloqueado não entra no vendável de nenhuma célula.
    const blocked = new Map<string, BlockedPosition>();
    for (const p of input.portfolio.positions) {
      for (const policy of input.sellPolicies) {
        const decision = policy.evaluate(p);
        if (decision.kind === 'BLOCK') {
          blocked.set(p.asset.id, { assetId: p.asset.id, name: p.asset.ticker ?? p.asset.name, value: ctx.value(p), reason: decision.reason });
          break;
        }
      }
    }

    const outOfBand = Object.values(gapsBefore).some((list) => list?.some((g) => g.status !== 'WITHIN'));
    const base = {
      dimensions: ctx.dims,
      asOfDate: input.portfolio.asOfDate,
      total: ctx.total,
      mode: input.mode,
      gapsBefore,
      blocked: [...blocked.values()],
      warnings: ctx.warnings,
    } as const;
    if (input.mode === 'BAND_ONLY' && !outOfBand) {
      return { ...base, withinBands: true, gapsAfter: gapsBefore, orders: [], netCashFlow: zero, estimatedTax: zero };
    }

    // Em BAND_ONLY só vende células com algum bucket acima do alvo (não mexe no que está ok).
    const overBuckets = new Set(
      Object.values(gapsBefore).flatMap((list) => (list ?? []).filter((g) => g.gapValue.isNegative()).map((g) => g.bucket.id)),
    );
    const sellable = ctx.cells.map((c) => Money.sum(c.positions.filter((p) => !blocked.has(p.asset.id)).map(ctx.value), zero.currency));
    const totalSellable = Money.sum(sellable, zero.currency);
    const T = ctx.total;
    const lower = ctx.cells.map((c, i) => {
      const canSell = input.mode === 'FULL' || Object.values(c.ref.buckets).some((b) => b && overBuckets.has(b.id));
      return canSell && !c.ref.virtual ? -(sellable[i] as Money).ratioTo(T).toNumber() : 0;
    });
    const upper = ctx.cells.map(() => totalSellable.ratioTo(T).toNumber());
    const amounts = this.solve(ctx, T, lower, upper, 0, zero);

    const raw: OrderSuggestion[] = [];
    ctx.cells.forEach((cell, i) => {
      const amount = amounts[i] as Money;
      if (amount.isPositive()) raw.push(buyOrder(ctx, cell, amount));
      else if (amount.isNegative()) raw.push(sellOrder(ctx, cell, amount.times(-1), blocked, input.portfolio.asOfDate));
    });
    const stockIds = new Set(input.portfolio.positions.filter((p) => p.asset.type === 'STOCK').map((p) => p.asset.id));
    const orders = applyStockExemption(raw, stockIds);

    const sells = orders.filter((o) => o.side === 'SELL');
    const buys = orders.filter((o) => o.side === 'BUY');
    const estimatedTax = Money.sum(sells.flatMap((o) => o.sells ?? []).map((s) => s.estimatedTax ?? zero), zero.currency);
    return {
      ...base,
      withinBands: !outOfBand,
      gapsAfter: gaps(ctx, T, cellDeltas(ctx, amounts)),
      orders: [...sells.sort((a, b) => b.amount.compare(a.amount)), ...buys.sort((a, b) => b.amount.compare(a.amount))],
      netCashFlow: Money.sum(sells.map((o) => o.amount), zero.currency).minus(Money.sum(buys.map((o) => o.amount), zero.currency)),
      estimatedTax,
    };
  }

  /**
   * Otimiza (em frações do patrimônio de referência `T`) e converte para Money em centavos,
   * descartando ordens abaixo do mínimo e fechando a soma exata em `target`.
   */
  private solve(ctx: Context, T: Money, lower0: number[], upper0: number[], s: number, target: Money): Money[] {
    const rows = buildRows(ctx, T);
    const lower = [...lower0];
    const upper = [...upper0];
    const min = ctx.input.constraints.minOrderAmount;
    let y: number[] = [];
    // Ordens abaixo do mínimo: zera a menor e reotimiza (o valor migra para outras células).
    for (let round = 0; round <= ctx.cells.length; round++) {
      y = solveBoxedLeastSquares({ rows, lower, upper, sum: s });
      const small = y
        .map((v, i) => ({ i, abs: Math.abs(v) * T.amount.toNumber() }))
        .filter(({ i, abs }) => abs > 0 && abs < Math.max(min.amount.toNumber(), DUST) && !(lower[i] === 0 && upper[i] === 0));
      if (small.length === 0) break;
      const { i } = small.reduce((a, b) => (b.abs < a.abs ? b : a));
      const [lo, up] = [lower[i] as number, upper[i] as number];
      lower[i] = 0;
      upper[i] = 0;
      const feasible = sumOf(lower) <= s + 1e-12 && s - 1e-12 <= sumOf(upper);
      if (!feasible) {
        lower[i] = lo;
        upper[i] = up;
        break;
      }
    }
    // Resíduo numérico do otimizador (< R$ 1) vira zero antes de fechar a soma em centavos.
    const amounts = y.map((v) => {
      const m = T.times(dec(v.toFixed(12))).toCents();
      return m.amount.abs().lt(DUST) ? Money.zero(T.currency) : m;
    });
    // Ajuste de arredondamento: a soma das ordens fecha exatamente no aporte (ou em zero).
    const residual = target.minus(Money.sum(amounts, T.currency));
    if (!residual.isZero() && amounts.length > 0) {
      const largest = amounts.reduce((best, a, i) => (a.amount.abs().gt((amounts[best] as Money).amount.abs()) ? i : best), 0);
      amounts[largest] = (amounts[largest] as Money).plus(residual);
    }
    return amounts;
  }
}

// ───────────────────────── montagem ─────────────────────────

function buildContext(input: RecommendationInput): Context {
  if (input.targets.length === 0) throw new DomainError('NO_TARGETS', 'Defina ao menos um alvo de alocação');
  const dims = input.targets.map((t) => t.dimension);
  if (new Set(dims).size !== dims.length) throw new DomainError('DUPLICATE_DIMENSION', 'Um alvo por dimensão');

  const basis = input.constraints.valuationBasis;
  const value = (p: ConsolidatedPosition) => positionValue(p, basis);
  const currency = input.portfolio.baseCurrency;
  const total = Money.sum(input.portfolio.positions.map(value), currency);
  const warnings: string[] = [];

  const bucketValues = new Map<AllocationDimension, Map<string, { bucket: BucketRef; value: Money }>>();
  for (const d of dims) {
    const byBucket = new Map<string, { bucket: BucketRef; value: Money }>();
    for (const p of input.portfolio.positions) {
      const b = p.buckets[d];
      if (!b) continue;
      const current = byBucket.get(b.id);
      byBucket.set(b.id, { bucket: b, value: (current?.value ?? Money.zero(currency)).plus(value(p)) });
    }
    bucketValues.set(d, byBucket);
  }

  type Group = { buckets: Partial<Record<AllocationDimension, BucketRef>>; positions: ConsolidatedPosition[] };
  const groups = new Map<string, Group>();
  const unassigned: ConsolidatedPosition[] = [];
  for (const p of input.portfolio.positions) {
    const bs = dims.map((d) => p.buckets[d]);
    if (bs.some((b) => !b)) {
      unassigned.push(p);
      continue;
    }
    const key = bs.map((b) => (b as BucketRef).id).join('|');
    const group: Group = groups.get(key) ?? { buckets: Object.fromEntries(dims.map((d, i) => [d, bs[i]])), positions: [] };
    group.positions.push(p);
    groups.set(key, group);
  }
  const cells: Cell[] = [...groups.entries()].map(([key, g]) => ({
    ref: { key, label: dims.map((d) => g.buckets[d]?.name).join(' · '), buckets: g.buckets, virtual: false },
    positions: g.positions,
    value: Money.sum(g.positions.map(value), currency),
  }));

  // Alvo positivo sem nenhum ativo na carteira: célula virtual (compra sem veículo definido).
  for (const t of input.targets) {
    for (const e of t.entries) {
      if (e.target.points.isZero() || cells.some((c) => c.ref.buckets[t.dimension]?.id === e.bucket.id)) continue;
      cells.push({
        ref: { key: `virtual:${t.dimension}:${e.bucket.code}`, label: e.bucket.name, buckets: { [t.dimension]: e.bucket }, virtual: true },
        positions: [],
        value: Money.zero(currency),
      });
    }
  }

  if (unassigned.length > 0) {
    const v = Money.sum(unassigned.map(value), currency);
    const names = unassigned.slice(0, 6).map((p) => p.asset.ticker ?? p.asset.name).join(', ');
    warnings.push(`${unassigned.length} ativo(s) sem classificação em ${dims.join('/')} ficam fora do cálculo (R$ ${v.toCents().amount.toFixed(2)}): ${names}`);
  }
  return { input, dims, cells, bucketValues, total, value, warnings };
}

/** Uma linha por (dimensão, bucket): desvio atual normalizado e células que o afetam. */
function buildRows(ctx: Context, T: Money) {
  const rows: { offset: number; weight: number; vars: number[] }[] = [];
  for (const target of ctx.input.targets) {
    const d = target.dimension;
    const values = ctx.bucketValues.get(d) as ReadonlyMap<string, { bucket: BucketRef; value: Money }>;
    const bucketIds = new Set([...target.entries.map((e) => e.bucket.id), ...values.keys()]);
    for (const id of bucketIds) {
      const current = values.get(id)?.value ?? Money.zero(T.currency);
      const offset = current.ratioTo(T).minus(target.targetFor(id).dividedBy(HUNDRED)).toNumber();
      const vars = ctx.cells.flatMap((c, i) => (c.ref.buckets[d]?.id === id ? [i] : []));
      rows.push({ offset, weight: 1, vars });
    }
  }
  return rows;
}

function cellDeltas(ctx: Context, amounts: readonly Money[]): Map<string, Money> {
  const deltas = new Map<string, Money>();
  ctx.cells.forEach((c, i) => {
    const a = amounts[i];
    if (!a) return;
    for (const b of Object.values(c.ref.buckets)) if (b) deltas.set(b.id, (deltas.get(b.id) ?? Money.zero(a.currency)).plus(a));
  });
  return deltas;
}

function gaps(ctx: Context, total: Money, deltas: ReadonlyMap<string, Money>): Partial<Record<AllocationDimension, AllocationGap[]>> {
  return Object.fromEntries(
    ctx.input.targets.map((t: TargetAllocation) => {
      const values = [...(ctx.bucketValues.get(t.dimension) ?? new Map()).values()].map((v) => ({
        bucket: v.bucket,
        value: v.value.plus(deltas.get(v.bucket.id) ?? Money.zero(total.currency)),
      }));
      for (const e of t.entries) {
        const delta = deltas.get(e.bucket.id);
        if (delta && !values.some((v) => v.bucket.id === e.bucket.id)) values.push({ bucket: e.bucket, value: delta });
      }
      return [t.dimension, computeGapsFromValues(t, values, total)];
    }),
  );
}

// ───────────────────────── ordens ─────────────────────────

const pct = (d: Decimal) => `${d.toFixed(1).replace('.', ',')}%`;

/** Pesos ATUAIS (antes das ordens) de cada bucket da célula versus o alvo. */
function rationale(ctx: Context, cell: Cell): string {
  const total = ctx.total;
  return ctx.input.targets
    .map((t) => {
      const b = cell.ref.buckets[t.dimension];
      if (!b) return undefined;
      const current = ctx.bucketValues.get(t.dimension)?.get(b.id)?.value ?? Money.zero(total.currency);
      return `${b.name}: ${pct(current.ratioTo(total).times(HUNDRED))} → alvo ${pct(t.targetFor(b.id))}`;
    })
    .filter(Boolean)
    .join(' | ');
}

function liquidityDays(p: ConsolidatedPosition): number | undefined {
  if (p.asset.type === 'CASH') return 0;
  if (p.asset.liquidityDays !== undefined) return p.asset.liquidityDays;
  if (LISTED_TYPES.has(p.asset.type) || /^[A-Z]{4}\d{1,2}$/.test(p.asset.ticker ?? '')) return 2;
  return undefined;
}

function buyOrder(ctx: Context, cell: Cell, amount: Money): OrderSuggestion {
  const buyCandidates: BuyCandidate[] = [...cell.positions]
    .sort((a, b) => ctx.value(b).compare(ctx.value(a)))
    .slice(0, 5)
    .map((p) => {
      const days = liquidityDays(p);
      return { assetId: p.asset.id, name: p.asset.ticker ?? p.asset.name, currentValue: ctx.value(p), ...(days !== undefined ? { liquidityDays: days } : {}) };
    });
  if (cell.ref.virtual) ctx.warnings.push(`Sem ativo na carteira em "${cell.ref.label}": escolha um ativo para a compra`);
  return { side: 'BUY', cell: cell.ref, amount, rationale: rationale(ctx, cell), buyCandidates };
}

function sellOrder(ctx: Context, cell: Cell, amount: Money, blocked: ReadonlyMap<string, BlockedPosition>, asOfDate: string): OrderSuggestion {
  const candidates = cell.positions
    .filter((p) => !blocked.has(p.asset.id))
    .map((p) => ({ p, tax: estimateSaleTaxRate(p, asOfDate), days: liquidityDays(p) }))
    // Menor IR primeiro; depois maior liquidez; depois a maior posição.
    .sort((a, b) =>
      (a.tax.ratio ?? UNKNOWN_TAX_RATIO).comparedTo(b.tax.ratio ?? UNKNOWN_TAX_RATIO)
      || (a.days ?? 9999) - (b.days ?? 9999)
      || ctx.value(b.p).compare(ctx.value(a.p)));

  const sells: SellAllocation[] = [];
  let remaining = amount;
  for (const { p, tax, days } of candidates) {
    if (!remaining.isPositive()) break;
    const take = remaining.min(ctx.value(p)).toCents();
    if (!take.isPositive()) continue;
    const notes: string[] = [];
    if (days === undefined) {
      notes.push(p.asset.fixedIncome?.maturityDate
        ? `sem liquidez diária: venda antecipada a mercado (vence em ${p.asset.fixedIncome.maturityDate})`
        : 'prazo de resgate desconhecido');
    } else if (days > 30) notes.push(`resgate em D+${days}`);
    if (take.equals(ctx.value(p).toCents())) notes.push('venda total da posição');
    sells.push({
      assetId: p.asset.id,
      name: p.asset.ticker ?? p.asset.name,
      amount: take,
      ...(tax.ratio !== undefined ? { estimatedTax: take.times(tax.ratio).toCents() } : {}),
      taxBasis: tax.basis,
      notes,
    });
    remaining = remaining.minus(take);
  }
  return { side: 'SELL', cell: cell.ref, amount, rationale: rationale(ctx, cell), sells };
}

/**
 * Vendas de ações (não ETF/FII/BDR) que somam até R$ 20 mil no plano ficam isentas de IR.
 * Considera só as vendas deste plano: outras vendas de ações no mesmo mês consomem o limite.
 */
function applyStockExemption(orders: readonly OrderSuggestion[], stockIds: ReadonlySet<string>): OrderSuggestion[] {
  const stockSales = orders.flatMap((o) => o.sells ?? []).filter((s) => stockIds.has(s.assetId));
  const total = Money.sum(stockSales.map((s) => s.amount));
  if (stockSales.length === 0 || total.amount.gt(STOCK_MONTHLY_EXEMPTION)) return [...orders];
  return orders.map((o) => (!o.sells ? o : {
    ...o,
    sells: o.sells.map((s) => (!stockIds.has(s.assetId) ? s : {
      ...s,
      estimatedTax: Money.zero(s.amount.currency),
      taxBasis: 'isento: vendas de ações ≤ R$ 20 mil no mês (se não houver outras vendas no mês)',
    })),
  }));
}

const sumOf = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

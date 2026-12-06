/**
 * Núcleo da Edge Function `simular`: recebe o JSON de `get_simulation_input` (posições da
 * carteira + objetivo ativo, já filtrados pelo RLS do usuário), monta as entidades de domínio
 * e roda o MESMO motor do CLI. Sem I/O: é empacotado (esbuild) e chamado pelo index.ts do Deno.
 */
import { ASSET_TYPES, type Asset, type AssetType } from '../../domain/asset/index.js';
import { type AllocationDimension, ALLOCATION_DIMENSIONS, type AssetBuckets, type BucketRef } from '../../domain/classification/index.js';
import { TargetAllocation, type TargetEntry } from '../../domain/goal/index.js';
import { type ConsolidatedPosition, HOLDER_TYPES, type HolderType, type PortfolioSnapshot } from '../../domain/portfolio/index.js';
import {
  type AllocationGap, type ContributionPlan, MultiDimensionalAllocator, type OrderSuggestion, type RebalancePlan, sellPoliciesFor,
} from '../../domain/recommendation/index.js';
import { BRL, type Decimal, Money, Percentage, dec } from '../../domain/shared/index.js';

// ───────────────────────── contrato de entrada (JSON do banco) ─────────────────────────

/** Valores numéricos chegam como texto (o SQL faz ::text) para não perder precisão em float. */
export interface HoldingJson {
  readonly asset_id: string;
  readonly holder_type: string;
  readonly as_of_date: string;
  readonly name: string;
  readonly ticker: string | null;
  readonly asset_type: string;
  readonly quantity: string | null;
  readonly cost_basis: string | null;
  readonly gross_value: string;
  readonly net_value: string;
  readonly liquidity_days: number | null;
  readonly issue_date: string | null;
  readonly maturity_date: string | null;
  readonly tax_exempt: boolean | null;
  readonly buckets: Partial<Record<string, { readonly id: string; readonly code: string; readonly name: string }>>;
}

export interface GoalJson {
  readonly id: string;
  readonly name: string;
  readonly rebalance_band_pct: string;
  readonly min_order_amount: string;
  readonly constraints: { readonly lockedAssetTypes?: string[]; readonly lockedNamePatterns?: string[]; readonly allowLossSales?: boolean };
}

export interface TargetJson {
  readonly dimension: string;
  readonly bucket_id: string;
  readonly bucket_code: string;
  readonly bucket_name: string;
  readonly target_pct: string;
  readonly min_pct: string | null;
  readonly max_pct: string | null;
}

export interface SimulationInput {
  readonly holdings: readonly HoldingJson[];
  readonly goal: GoalJson | null;
  readonly targets: readonly TargetJson[];
}

export interface SimulationRequest {
  readonly holderType: string;
  /** CONTRIBUTION = aporte (só compras); REBALANCE = realocação autofinanciada. */
  readonly kind: 'CONTRIBUTION' | 'REBALANCE';
  /** Valor do aporte (obrigatório em CONTRIBUTION), ex.: "50000" ou 50000. */
  readonly amount?: string | number;
  /** REBALANCE: BAND_ONLY (default) ou FULL. */
  readonly mode?: 'BAND_ONLY' | 'FULL';
  /** Base de valoração: GROSS (default, valor de mercado) ou NET (líquido de IR/IOF). */
  readonly basis?: 'GROSS' | 'NET';
}

export class SimulationError extends Error {
  constructor(
    readonly code: 'INVALID_REQUEST' | 'GOAL_NOT_DEFINED' | 'EMPTY_PORTFOLIO' | 'INVALID_GOAL',
    message: string,
  ) {
    super(message);
    this.name = 'SimulationError';
  }
}

// ───────────────────────── contrato de saída (JSON para o frontend) ─────────────────────────

export interface SimulationResult {
  readonly kind: 'CONTRIBUTION' | 'REBALANCE';
  readonly holderType: HolderType;
  readonly goalName: string;
  readonly asOfDate: string;
  readonly basis: 'GROSS' | 'NET';
  /** Patrimônio considerado (pós-aporte no CONTRIBUTION). */
  readonly total: string;
  readonly contribution?: string;
  readonly unallocated?: string;
  readonly mode?: 'BAND_ONLY' | 'FULL';
  readonly withinBands?: boolean;
  readonly totalSold?: string;
  readonly totalBought: string;
  readonly netCashFlow?: string;
  readonly estimatedTax?: string;
  readonly orders: readonly OrderJson[];
  readonly allocation: readonly { readonly dimension: AllocationDimension; readonly buckets: readonly AllocationRowJson[] }[];
  readonly blocked: readonly { readonly assetId: string; readonly name: string; readonly value: string; readonly reason: string }[];
  readonly warnings: readonly string[];
}

export interface OrderJson {
  readonly side: 'BUY' | 'SELL';
  readonly amount: string;
  readonly label: string;
  readonly virtual: boolean;
  readonly buckets: Partial<Record<AllocationDimension, { readonly code: string; readonly name: string }>>;
  readonly rationale: string;
  readonly buyCandidates: readonly { readonly assetId: string; readonly name: string; readonly currentValue: string; readonly liquidityDays: number | null }[];
  readonly sells: readonly {
    readonly assetId: string; readonly name: string; readonly amount: string;
    readonly estimatedTax: string | null; readonly taxBasis: string; readonly notes: readonly string[];
  }[];
}

export interface AllocationRowJson {
  readonly code: string;
  readonly name: string;
  readonly currentValue: string;
  readonly afterValue: string;
  readonly currentPct: string;
  readonly afterPct: string;
  readonly targetPct: string;
  readonly bandMin: string;
  readonly bandMax: string;
  readonly status: 'UNDER' | 'WITHIN' | 'OVER';
}

// ───────────────────────── simulação ─────────────────────────

const engine = new MultiDimensionalAllocator();

export function simulate(input: SimulationInput, request: SimulationRequest): SimulationResult {
  const holderType = String(request.holderType ?? '').toUpperCase() as HolderType;
  if (!HOLDER_TYPES.includes(holderType)) throw new SimulationError('INVALID_REQUEST', 'holderType deve ser PF ou PJ');
  if (request.kind !== 'CONTRIBUTION' && request.kind !== 'REBALANCE') throw new SimulationError('INVALID_REQUEST', 'kind deve ser CONTRIBUTION ou REBALANCE');
  const basis = request.basis === 'NET' ? 'NET' : 'GROSS';
  if (!input.goal || input.targets.length === 0) {
    throw new SimulationError('GOAL_NOT_DEFINED', `A carteira ${holderType} não tem objetivo definido. Defina os alvos na tela de Objetivos.`);
  }
  const holdings = input.holdings.filter((h) => h.holder_type === holderType);
  if (holdings.length === 0) throw new SimulationError('EMPTY_PORTFOLIO', `A carteira ${holderType} não tem posições importadas.`);

  const goal = input.goal;
  const band = Percentage.of(goal.rebalance_band_pct);
  const targets = buildTargets(input.targets, band);
  const portfolio = buildSnapshot(holdings);
  const constraints = { minOrderAmount: Money.of(goal.min_order_amount), valuationBasis: basis } as const;
  const base = { holderType, goalName: goal.name, asOfDate: portfolio.asOfDate, basis } as const;

  if (request.kind === 'CONTRIBUTION') {
    const amount = parseAmount(request.amount);
    const plan = engine.allocate({ portfolio, targets, constraints, contribution: Money.of(amount) });
    return {
      kind: 'CONTRIBUTION', ...base, ...common(plan),
      contribution: cents(plan.contribution), unallocated: cents(plan.unallocated),
    };
  }
  const mode = request.mode === 'FULL' ? 'FULL' : 'BAND_ONLY';
  const plan = engine.propose({
    portfolio, targets, constraints, mode,
    sellPolicies: sellPoliciesFor({
      locks: {
        assetTypes: (goal.constraints.lockedAssetTypes ?? []).filter((t): t is AssetType => (ASSET_TYPES as readonly string[]).includes(t)),
        namePatterns: goal.constraints.lockedNamePatterns ?? [],
      },
      allowLossSales: goal.constraints.allowLossSales ?? false,
    }),
  });
  const sold = Money.sum(plan.orders.filter((o) => o.side === 'SELL').map((o) => o.amount));
  return {
    kind: 'REBALANCE', ...base, ...common(plan),
    mode, withinBands: plan.withinBands, totalSold: cents(sold),
    netCashFlow: cents(plan.netCashFlow), estimatedTax: cents(plan.estimatedTax),
  };
}

function common(plan: ContributionPlan | RebalancePlan) {
  return {
    total: cents(plan.total),
    totalBought: cents(Money.sum(plan.orders.filter((o) => o.side === 'BUY').map((o) => o.amount))),
    orders: plan.orders.map(toOrderJson),
    allocation: (Object.entries(plan.gapsBefore) as [AllocationDimension, readonly AllocationGap[]][]).map(([dimension, before]) => {
      const after = new Map((plan.gapsAfter[dimension] ?? []).map((g) => [g.bucket.id, g]));
      return {
        dimension,
        buckets: before.map((g) => {
          const a = after.get(g.bucket.id) ?? g;
          return {
            code: g.bucket.code, name: g.bucket.name,
            currentValue: cents(g.currentValue), afterValue: cents(a.currentValue),
            currentPct: pct(g.currentPct), afterPct: pct(a.currentPct), targetPct: pct(g.targetPct),
            bandMin: pct(g.band.min), bandMax: pct(g.band.max), status: g.status,
          };
        }),
      };
    }),
    blocked: plan.blocked.map((b) => ({ assetId: b.assetId, name: b.name, value: cents(b.value), reason: b.reason })),
    warnings: plan.warnings,
  };
}

function toOrderJson(o: OrderSuggestion): OrderJson {
  return {
    side: o.side,
    amount: cents(o.amount),
    label: o.cell.label,
    virtual: o.cell.virtual,
    buckets: Object.fromEntries(Object.entries(o.cell.buckets).map(([d, b]) => [d, { code: b.code, name: b.name }])),
    rationale: o.rationale,
    buyCandidates: (o.buyCandidates ?? []).map((c) => ({
      assetId: c.assetId, name: c.name, currentValue: cents(c.currentValue), liquidityDays: c.liquidityDays ?? null,
    })),
    sells: (o.sells ?? []).map((s) => ({
      assetId: s.assetId, name: s.name, amount: cents(s.amount),
      estimatedTax: s.estimatedTax ? cents(s.estimatedTax) : null, taxBasis: s.taxBasis, notes: s.notes,
    })),
  };
}

// ───────────────────────── montagem do domínio ─────────────────────────

function buildTargets(rows: readonly TargetJson[], band: Percentage): TargetAllocation[] {
  const byDim = new Map<AllocationDimension, TargetEntry[]>();
  for (const r of rows) {
    const dimension = r.dimension as AllocationDimension;
    if (!ALLOCATION_DIMENSIONS.includes(dimension)) throw new SimulationError('INVALID_GOAL', `Dimensão desconhecida no objetivo: ${r.dimension}`);
    const list = byDim.get(dimension) ?? [];
    list.push({
      bucket: { id: r.bucket_id, dimension, code: r.bucket_code, name: r.bucket_name },
      target: Percentage.of(r.target_pct),
      ...(r.min_pct !== null ? { min: Percentage.of(r.min_pct) } : {}),
      ...(r.max_pct !== null ? { max: Percentage.of(r.max_pct) } : {}),
    });
    byDim.set(dimension, list);
  }
  try {
    return [...byDim.entries()].map(([d, entries]) => TargetAllocation.create(d, entries, band));
  } catch (err) {
    throw new SimulationError('INVALID_GOAL', err instanceof Error ? err.message : String(err));
  }
}

function buildSnapshot(holdings: readonly HoldingJson[]): PortfolioSnapshot {
  const positions: ConsolidatedPosition[] = holdings.map((h) => {
    const type = h.asset_type as AssetType;
    const hasFixedIncome = type === 'FIXED_INCOME' || type === 'TREASURY' || h.maturity_date !== null || h.issue_date !== null || h.tax_exempt !== null;
    const asset: Asset = {
      id: h.asset_id,
      type,
      name: h.name,
      currency: BRL,
      ...(h.ticker ? { ticker: h.ticker } : {}),
      ...(h.liquidity_days !== null ? { liquidityDays: h.liquidity_days } : {}),
      ...(hasFixedIncome
        ? {
            fixedIncome: {
              fgcCovered: false,
              ...(h.issue_date ? { issueDate: h.issue_date } : {}),
              ...(h.maturity_date ? { maturityDate: h.maturity_date } : {}),
              ...(h.tax_exempt !== null ? { taxExempt: h.tax_exempt } : {}),
            },
          }
        : {}),
    };
    const buckets: AssetBuckets = Object.fromEntries(
      Object.entries(h.buckets ?? {})
        .filter(([d, b]) => b && ALLOCATION_DIMENSIONS.includes(d as AllocationDimension))
        .map(([d, b]) => [d, { id: b!.id, code: b!.code, name: b!.name, dimension: d as AllocationDimension } satisfies BucketRef]),
    );
    return {
      asset,
      buckets,
      holderTypes: [h.holder_type as HolderType],
      accountIds: [],
      ...(h.quantity !== null ? { quantity: dec(h.quantity) } : {}),
      ...(h.cost_basis !== null ? { costBasis: Money.of(h.cost_basis) } : {}),
      grossValue: Money.of(h.gross_value),
      netValue: Money.of(h.net_value),
    };
  });
  const asOfDate = holdings.reduce((max, h) => (h.as_of_date > max ? h.as_of_date : max), '0000-00-00');
  const cash = Money.sum(positions.filter((p) => p.asset.type === 'CASH').map((p) => p.grossValue));
  return { userId: '', asOfDate, baseCurrency: BRL, positions, cash };
}

function parseAmount(raw: string | number | undefined): string {
  if (raw === undefined || raw === null || raw === '') throw new SimulationError('INVALID_REQUEST', 'Informe o valor do aporte (amount)');
  const text = String(raw).trim();
  // Aceita "50000", "50000.5" e também o formato brasileiro "50.000,50".
  const normalized = /,/.test(text) ? text.replace(/\./g, '').replace(',', '.') : text;
  if (!/^\d+(\.\d+)?$/.test(normalized) || Number(normalized) <= 0) {
    throw new SimulationError('INVALID_REQUEST', `Valor de aporte inválido: "${text}"`);
  }
  return normalized;
}

const cents = (m: Money) => m.toCents().amount.toFixed(2);
const pct = (d: Decimal) => d.toDecimalPlaces(4).toString();

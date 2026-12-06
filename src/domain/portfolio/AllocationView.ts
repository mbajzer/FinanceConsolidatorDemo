import type { AllocationDimension, BucketRef } from '../classification/index.js';
import { type Decimal, HUNDRED, Money, ZERO } from '../shared/index.js';
import { type PortfolioSnapshot, type ValuationBasis, positionValue } from './PortfolioSnapshot.js';

export interface AllocationSlice {
  readonly bucket: BucketRef;
  readonly value: Money;
  /** Peso em pontos percentuais (0–100) sobre o total da visão. */
  readonly weightPct: Decimal;
  readonly assetIds: readonly string[];
}

/** Visão analítica da carteira em uma dimensão (por classe, estratégia, geografia...). */
export interface AllocationView {
  readonly dimension: AllocationDimension;
  readonly basis: ValuationBasis;
  readonly total: Money;
  readonly slices: readonly AllocationSlice[];
  /** Valor de posições sem bucket nesta dimensão — sinaliza cadastro incompleto. */
  readonly unclassified: Money;
  readonly unclassifiedAssetIds: readonly string[];
}

export interface AllocationViewOptions {
  readonly basis?: ValuationBasis;
}

export function buildAllocationView(
  snapshot: PortfolioSnapshot,
  dimension: AllocationDimension,
  options: AllocationViewOptions = {},
): AllocationView {
  const basis = options.basis ?? 'GROSS';
  const zero = Money.zero(snapshot.baseCurrency);
  const groups = new Map<string, { bucket: BucketRef; value: Money; assetIds: string[] }>();
  let unclassified = zero;
  const unclassifiedAssetIds: string[] = [];

  for (const position of snapshot.positions) {
    const value = positionValue(position, basis);
    const bucket = position.buckets[dimension];
    if (!bucket) {
      unclassified = unclassified.plus(value);
      unclassifiedAssetIds.push(position.asset.id);
      continue;
    }
    const group = groups.get(bucket.id) ?? { bucket, value: zero, assetIds: [] };
    group.value = group.value.plus(value);
    group.assetIds.push(position.asset.id);
    groups.set(bucket.id, group);
  }

  // O caixa já está em positions (ativos CASH): o total é sempre a carteira inteira.
  const classified = Money.sum([...groups.values()].map((g) => g.value), snapshot.baseCurrency);
  const total = classified.plus(unclassified);

  const slices = [...groups.values()]
    .map((g) => ({
      bucket: g.bucket,
      value: g.value,
      weightPct: total.isZero() ? ZERO : g.value.ratioTo(total).times(HUNDRED),
      assetIds: g.assetIds,
    }))
    .sort((a, b) => b.value.compare(a.value));

  return { dimension, basis, total, slices, unclassified, unclassifiedAssetIds };
}

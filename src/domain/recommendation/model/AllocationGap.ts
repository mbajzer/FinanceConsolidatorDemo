import type { BucketRef } from '../../classification/index.js';
import type { Band, TargetAllocation } from '../../goal/index.js';
import type { AllocationView } from '../../portfolio/index.js';
import { type Decimal, HUNDRED, Money, ZERO } from '../../shared/index.js';

export type GapStatus = 'UNDER' | 'WITHIN' | 'OVER';

/** Distância de um bucket ao alvo — insumo comum aos dois motores. */
export interface AllocationGap {
  readonly bucket: BucketRef;
  readonly currentValue: Money;
  readonly currentPct: Decimal;
  readonly targetPct: Decimal;
  readonly band: Band;
  readonly targetValue: Money;
  /** targetValue − currentValue: positivo = falta comprar; negativo = excesso. */
  readonly gapValue: Money;
  readonly status: GapStatus;
}

/**
 * Cruza a visão atual com o alvo. Inclui buckets do alvo ainda sem posição (current = 0)
 * e buckets com posição fora do alvo (target = 0 → OVER).
 *
 * @param baseTotal total de referência; default = view.total. O motor de aportes passa
 *                  (total + aporte) para medir os gaps contra a carteira pós-aporte.
 */
export function computeGaps(view: AllocationView, target: TargetAllocation, baseTotal: Money = view.total): AllocationGap[] {
  return computeGapsFromValues(
    target,
    view.slices.map((s) => ({ bucket: s.bucket, value: s.value })),
    baseTotal,
  );
}

/** Mesma conta a partir de valores por bucket (usado para projetar a carteira pós-ordens). */
export function computeGapsFromValues(
  target: TargetAllocation,
  values: readonly { readonly bucket: BucketRef; readonly value: Money }[],
  baseTotal: Money,
): AllocationGap[] {
  const currency = baseTotal.currency;
  const current = new Map(values.map((v) => [v.bucket.id, v.value]));
  const buckets = new Map<string, BucketRef>();
  for (const e of target.entries) buckets.set(e.bucket.id, e.bucket);
  for (const v of values) buckets.set(v.bucket.id, v.bucket);

  return [...buckets.values()].map((bucket) => {
    const currentValue = current.get(bucket.id) ?? Money.zero(currency);
    const currentPct = baseTotal.isZero() ? ZERO : currentValue.ratioTo(baseTotal).times(HUNDRED);
    const targetPct = target.targetFor(bucket.id);
    const band = target.bandFor(bucket.id);
    const targetValue = baseTotal.times(targetPct.dividedBy(HUNDRED));
    const status: GapStatus = currentPct.lt(band.min) ? 'UNDER' : currentPct.gt(band.max) ? 'OVER' : 'WITHIN';
    return { bucket, currentValue, currentPct, targetPct, band, targetValue, gapValue: targetValue.minus(currentValue), status };
  });
}

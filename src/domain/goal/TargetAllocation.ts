import type { AllocationDimension, BucketRef } from '../classification/index.js';
import { type Decimal, DomainError, HUNDRED, Percentage, ZERO, dec, sum } from '../shared/index.js';

export interface TargetEntry {
  readonly bucket: BucketRef;
  readonly target: Percentage;
  /** Banda individual; se ausente, usa target ± defaultBand. */
  readonly min?: Percentage;
  readonly max?: Percentage;
}

export interface Band {
  readonly min: Decimal; // pontos percentuais
  readonly max: Decimal;
}

/** Tolerância de arredondamento aceita na soma dos alvos (p.p.). */
const SUM_TOLERANCE = dec('0.01');

/**
 * Alocação-alvo de UMA dimensão. Invariantes:
 *  - todos os buckets pertencem à mesma dimensão, sem repetição;
 *  - Σ target = 100%;
 *  - min ≤ target ≤ max.
 * O banco reforça as mesmas regras (constraint trigger em goal_target_allocations).
 */
export class TargetAllocation {
  private readonly byBucketId: ReadonlyMap<string, TargetEntry>;

  private constructor(
    readonly dimension: AllocationDimension,
    readonly entries: readonly TargetEntry[],
    /** Tolerância padrão em p.p. antes de considerar o bucket fora do alvo. */
    readonly defaultBand: Percentage,
  ) {
    this.byBucketId = new Map(entries.map((e) => [e.bucket.id, e]));
  }

  static create(
    dimension: AllocationDimension,
    entries: readonly TargetEntry[],
    defaultBand: Percentage = Percentage.of(5),
  ): TargetAllocation {
    if (entries.length === 0) {
      throw new DomainError('EMPTY_TARGET', `Target de ${dimension} sem buckets`);
    }
    const seen = new Set<string>();
    for (const e of entries) {
      if (e.bucket.dimension !== dimension) {
        throw new DomainError(
          'DIMENSION_MISMATCH',
          `Bucket ${e.bucket.code} é de ${e.bucket.dimension}, esperado ${dimension}`,
        );
      }
      if (seen.has(e.bucket.id)) {
        throw new DomainError('DUPLICATE_BUCKET', `Bucket ${e.bucket.code} repetido no target`);
      }
      seen.add(e.bucket.id);
      if (e.min && e.min.points.gt(e.target.points)) {
        throw new DomainError('INVALID_BAND', `min > target em ${e.bucket.code}`);
      }
      if (e.max && e.max.points.lt(e.target.points)) {
        throw new DomainError('INVALID_BAND', `max < target em ${e.bucket.code}`);
      }
    }
    const total = sum(entries.map((e) => e.target.points));
    if (total.minus(HUNDRED).abs().gt(SUM_TOLERANCE)) {
      throw new DomainError(
        'TARGET_SUM_NOT_100',
        `Alvos de ${dimension} somam ${total.toFixed(4)}%, esperado 100%`,
      );
    }
    return new TargetAllocation(dimension, entries, defaultBand);
  }

  entryFor(bucketId: string): TargetEntry | undefined {
    return this.byBucketId.get(bucketId);
  }

  /** Alvo em p.p.; bucket fora do target tem alvo 0 (deve ser zerado). */
  targetFor(bucketId: string): Decimal {
    return this.byBucketId.get(bucketId)?.target.points ?? ZERO;
  }

  bandFor(bucketId: string): Band {
    const entry = this.byBucketId.get(bucketId);
    const target = entry?.target.points ?? ZERO;
    const band = this.defaultBand.points;
    return {
      min: entry?.min?.points ?? maxOf(ZERO, target.minus(band)),
      max: entry?.max?.points ?? minOf(HUNDRED, target.plus(band)),
    };
  }
}

const maxOf = (a: Decimal, b: Decimal): Decimal => (a.gte(b) ? a : b);
const minOf = (a: Decimal, b: Decimal): Decimal => (a.lte(b) ? a : b);

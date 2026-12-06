import type { Asset } from '../asset/index.js';
import type { AssetBuckets } from '../classification/index.js';
import type { Decimal, Money } from '../shared/index.js';

export const POSITION_SOURCES = ['REPORTED', 'COMPUTED'] as const;
export type PositionSource = (typeof POSITION_SOURCES)[number];

export const HOLDER_TYPES = ['PF', 'PJ'] as const;
export type HolderType = (typeof HOLDER_TYPES)[number];

/** Foto de um ativo em uma conta numa data (espelha a tabela `positions`). */
export interface Position {
  readonly accountId: string;
  readonly assetId: string;
  readonly asOfDate: string; // ISO
  readonly source: PositionSource;
  /** Ausente quando a fonte só informa saldo. */
  readonly quantity?: Decimal;
  readonly avgCost?: Money;
  readonly costBasis?: Money;
  readonly marketPrice?: Money;
  readonly grossValue: Money;
  /** IR + IOF provisionados. */
  readonly taxEstimate: Money;
  readonly netValue: Money;
}

/**
 * Posição pronta para análise: já agregada entre contas (PF + PJ), convertida para a
 * moeda base e com os buckets de classificação resolvidos.
 */
export interface ConsolidatedPosition {
  readonly asset: Asset;
  readonly buckets: AssetBuckets;
  readonly holderTypes: readonly HolderType[];
  readonly accountIds: readonly string[];
  /** Ausente se alguma conta não informou quantidade (não dá para somar). */
  readonly quantity?: Decimal;
  readonly costBasis?: Money;
  readonly grossValue: Money; // moeda base
  readonly netValue: Money; // moeda base
}

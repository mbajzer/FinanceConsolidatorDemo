/**
 * Dimensões de análise. RF_INDEXER segmenta a renda fixa pelo fator de risco (pós/pré/inflação),
 * independentemente do instrumento (que é a ASSET_CLASS).
 */
export const ALLOCATION_DIMENSIONS = ['ASSET_CLASS', 'STRATEGY', 'RF_INDEXER', 'GEOGRAPHY', 'LIQUIDITY', 'CURRENCY'] as const;
export type AllocationDimension = (typeof ALLOCATION_DIMENSIONS)[number];

/** Um "balde" de alocação em uma dimensão (ex.: ASSET_CLASS/FII, STRATEGY/RENDA_PASSIVA). */
export interface BucketRef {
  readonly id: string;
  readonly dimension: AllocationDimension;
  readonly code: string;
  readonly name: string;
  readonly parentId?: string;
}

/** Classificação resolvida de um ativo (padrão do sistema + overrides do usuário já aplicados). */
export type AssetBuckets = Partial<Record<AllocationDimension, BucketRef>>;

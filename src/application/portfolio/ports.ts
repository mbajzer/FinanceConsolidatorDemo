import type { Asset } from '../../domain/asset/index.js';
import type { AllocationDimension, BucketRef } from '../../domain/classification/index.js';
import type { HolderType } from '../../domain/portfolio/index.js';
import type { NormalizedStatement } from './NormalizedStatement.js';

export interface CommitSummary {
  readonly accountId: string;
  readonly assetsCreated: number;
  readonly assetsReused: number;
  readonly positionsWritten: number;
  /** Posições da mesma conta/data que existiam e foram substituídas (reimportação). */
  readonly positionsReplaced: number;
  readonly transactionsInserted: number;
  /** Transações já gravadas antes (mesma dedupe key) — ignoradas. */
  readonly transactionsSkipped: number;
}

/**
 * Grava um extrato normalizado de forma ATÔMICA: instituição, conta, ativos (com
 * classificação padrão), a foto de posições da conta na data, transações e o status
 * COMMITTED da importação. Tudo ou nada.
 */
export interface PortfolioWriteRepository {
  commit(statement: NormalizedStatement): Promise<CommitSummary>;
}

/** Uma posição atual (última foto da conta) com o ativo e a classificação já resolvida. */
export interface HoldingRow {
  readonly accountId: string;
  readonly accountLabel: string;
  readonly holderType: HolderType;
  readonly institution: string;
  readonly asOfDate: string;
  readonly asset: Asset;
  /** Override do usuário > padrão do sistema, por dimensão (inclui LIQUIDITY só se houver override). */
  readonly buckets: Partial<Record<AllocationDimension, BucketRef>>;
  readonly quantity?: string;
  readonly costBasis?: string;
  readonly grossValue: string;
  readonly taxEstimate: string;
  readonly netValue: string;
  readonly currency: string;
}

export interface PortfolioReadRepository {
  currentHoldings(userId: string): Promise<HoldingRow[]>;
  /** Buckets visíveis ao usuário (do sistema + próprios), para resolver a liquidez dinâmica. */
  buckets(userId: string, dimension: AllocationDimension): Promise<BucketRef[]>;
}

import type { AllocationDimension } from '../../domain/classification/index.js';
import type { Goal, SellLocks } from '../../domain/goal/index.js';
import type { HolderType } from '../../domain/portfolio/index.js';

export interface TargetDefinition {
  readonly dimension: AllocationDimension;
  readonly bucketCode: string;
  /** Pontos percentuais (0–100), como string decimal. */
  readonly targetPct: string;
  readonly minPct?: string;
  readonly maxPct?: string;
}

/** Objetivo como o usuário o define (CSV/frontend), antes de virar entidade de domínio. */
export interface GoalDefinition {
  readonly holderType: HolderType;
  readonly name: string;
  readonly bandPct: string;
  readonly minOrderAmount: string;
  readonly locks: SellLocks;
  readonly allowLossSales: boolean;
  readonly targets: readonly TargetDefinition[];
}

export interface GoalRepository {
  activeGoal(userId: string, holderType: HolderType): Promise<Goal | undefined>;
  /** Substitui o objetivo ativo da carteira (o anterior fica inativo, como histórico). */
  saveGoal(userId: string, definition: GoalDefinition): Promise<Goal>;
}

import type { Goal } from '../../domain/goal/index.js';
import type { HolderType, PortfolioSnapshot, ValuationBasis } from '../../domain/portfolio/index.js';
import {
  type ContributionPlan, type NewInvestmentEngine, type ReallocationEngine, type RebalancePlan, sellPoliciesFor,
} from '../../domain/recommendation/index.js';
import type { Money } from '../../domain/shared/index.js';
import type { ConsolidatePortfolioUseCase } from '../portfolio/ConsolidatePortfolioUseCase.js';
import type { GoalRepository } from './ports.js';

export class GoalNotDefinedError extends Error {
  constructor(readonly holderType: HolderType) {
    super(`Carteira ${holderType} sem objetivo definido. Gere o modelo com: npm run objetivo -- --gerar ${holderType}`);
    this.name = 'GoalNotDefinedError';
  }
}

export interface RecommendationOptions {
  readonly basis?: ValuationBasis;
}

/**
 * Orquestra os motores: carrega a carteira (PF ou PJ, separadas), o objetivo ativo dela e
 * traduz as travas do objetivo em políticas de venda. Não calcula nada por conta própria.
 */
export class RecommendationService {
  constructor(
    private readonly consolidate: ConsolidatePortfolioUseCase,
    private readonly goals: GoalRepository,
    private readonly engine: NewInvestmentEngine & ReallocationEngine,
  ) {}

  async contribution(userId: string, holderType: HolderType, amount: Money, options: RecommendationOptions = {}): Promise<{ plan: ContributionPlan; goal: Goal; warnings: readonly string[] }> {
    const { goal, portfolio, warnings } = await this.load(userId, holderType, options);
    const plan = this.engine.allocate({
      portfolio,
      targets: [...goal.targets.values()],
      constraints: { minOrderAmount: goal.minOrderAmount, valuationBasis: options.basis ?? 'GROSS' },
      contribution: amount,
    });
    return { plan, goal, warnings };
  }

  async rebalance(userId: string, holderType: HolderType, mode: 'BAND_ONLY' | 'FULL', options: RecommendationOptions = {}): Promise<{ plan: RebalancePlan; goal: Goal; warnings: readonly string[] }> {
    const { goal, portfolio, warnings } = await this.load(userId, holderType, options);
    const plan = this.engine.propose({
      portfolio,
      targets: [...goal.targets.values()],
      constraints: { minOrderAmount: goal.minOrderAmount, valuationBasis: options.basis ?? 'GROSS' },
      sellPolicies: sellPoliciesFor(goal),
      mode,
    });
    return { plan, goal, warnings };
  }

  private async load(userId: string, holderType: HolderType, options: RecommendationOptions): Promise<{ goal: Goal; portfolio: PortfolioSnapshot; warnings: readonly string[] }> {
    const goal = await this.goals.activeGoal(userId, holderType);
    if (!goal || goal.targets.size === 0) throw new GoalNotDefinedError(holderType);
    const { snapshot, warnings } = await this.consolidate.execute(userId, { holderType, basis: options.basis ?? 'GROSS' });
    if (snapshot.positions.length === 0) throw new Error(`Carteira ${holderType} sem posições importadas`);
    return { goal, portfolio: snapshot, warnings };
  }
}

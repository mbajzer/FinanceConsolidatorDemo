import type { TargetAllocation } from '../goal/index.js';
import type { PortfolioSnapshot, ValuationBasis } from '../portfolio/index.js';
import type { Money } from '../shared/index.js';

export interface AllocationConstraints {
  /** Ordens abaixo disso são descartadas (o valor fica em caixa ou vai para outra célula). */
  readonly minOrderAmount: Money;
  readonly valuationBasis: ValuationBasis;
}

/**
 * Entrada comum aos dois motores: a FOTO de uma carteira (já consolidada e classificada) +
 * os ALVOS de uma ou mais dimensões. Os motores são funções puras sobre esses dados — não
 * conhecem banco, corretora ou parser.
 */
export interface RecommendationInput {
  readonly portfolio: PortfolioSnapshot;
  /** Um alvo por dimensão (ex.: RF_INDEXER e STRATEGY), otimizados em conjunto. */
  readonly targets: readonly TargetAllocation[];
  readonly constraints: AllocationConstraints;
}

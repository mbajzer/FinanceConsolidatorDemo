import type { Money } from '../shared/index.js';
import type { ContributionPlan } from './model/index.js';
import type { RecommendationInput } from './RecommendationInput.js';

export interface NewInvestmentInput extends RecommendationInput {
  /** Capital novo a distribuir — somente ordens de COMPRA, nenhum evento tributário. */
  readonly contribution: Money;
}

/**
 * Motor 2 — Novos aportes. Distribui o aporte só com compras, minimizando o desvio somado de
 * todas as dimensões com alvo na carteira pós-aporte (com uma dimensão = water-filling).
 */
export interface NewInvestmentEngine {
  allocate(input: NewInvestmentInput): ContributionPlan;
}

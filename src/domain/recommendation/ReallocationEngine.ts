import type { RebalancePlan } from './model/index.js';
import type { SellPolicy } from './policies/SellPolicy.js';
import type { RecommendationInput } from './RecommendationInput.js';

export interface ReallocationInput extends RecommendationInput {
  /** Regras que bloqueiam vendas (travas do objetivo, prejuízo...). */
  readonly sellPolicies: readonly SellPolicy[];
  /**
   * BAND_ONLY (default): só age se algum bucket estiver fora da banda, e só vende células com
   * bucket acima do alvo — evita giro (custos e impostos). FULL: leva tudo o mais perto possível do alvo.
   */
  readonly mode: 'BAND_ONLY' | 'FULL';
}

/**
 * Motor 1 — Realocação (rebalanceamento autofinanciado: Σ vendas = Σ compras).
 * Vende o que está acima do alvo, compra o que está abaixo, respeitando travas e preferindo
 * vender o que gera menos IR e tem maior liquidez.
 */
export interface ReallocationEngine {
  propose(input: ReallocationInput): RebalancePlan;
}

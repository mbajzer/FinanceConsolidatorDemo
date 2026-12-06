import type { AssetType } from '../asset/index.js';
import type { AllocationDimension } from '../classification/index.js';
import type { HolderType } from '../portfolio/index.js';
import type { Money, Percentage } from '../shared/index.js';
import type { TargetAllocation } from './TargetAllocation.js';

export interface LiquidityRule {
  /** Valor mínimo que precisa estar resgatável em até `horizonDays`. */
  readonly minAmount?: Money;
  readonly horizonDays: number;
}

/** Ativos que o rebalanceamento nunca vende (o aporte ainda pode comprá-los). */
export interface SellLocks {
  readonly assetTypes: readonly AssetType[];
  /** Trechos de nome (sem acento/caixa), ex.: "FMP", "FGTS". */
  readonly namePatterns: readonly string[];
}

/** Objetivo financeiro de UMA carteira (PF ou PJ — geridas separadamente). */
export interface Goal {
  readonly id: string;
  readonly userId: string;
  readonly holderType: HolderType;
  readonly name: string;
  readonly targetAmount?: Money;
  readonly targetDate?: string;
  readonly riskProfile?: string;
  readonly liquidity: LiquidityRule;
  /** Tolerância padrão (p.p.) antes de um bucket ser considerado fora do alvo. */
  readonly rebalanceBand: Percentage;
  readonly minOrderAmount: Money;
  readonly locks: SellLocks;
  /** Vender posição com prejuízo é permitido? (default: não) */
  readonly allowLossSales: boolean;
  /** Um TargetAllocation por dimensão com alvo (ex.: RF_INDEXER e STRATEGY). */
  readonly targets: ReadonlyMap<AllocationDimension, TargetAllocation>;
}

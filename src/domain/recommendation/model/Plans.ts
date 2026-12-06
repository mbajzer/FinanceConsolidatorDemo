import type { AllocationDimension, BucketRef } from '../../classification/index.js';
import type { Money } from '../../shared/index.js';
import type { AllocationGap } from './AllocationGap.js';

export type OrderSide = 'BUY' | 'SELL';

/**
 * Célula = combinação de buckets nas dimensões com alvo (ex.: Inflação × Proteção). É a
 * unidade em que os motores movimentam dinheiro: uma compra afeta todas as dimensões ao mesmo
 * tempo. Célula "virtual" = combinação exigida pelo alvo mas sem nenhum ativo na carteira.
 */
export interface CellRef {
  readonly key: string;
  readonly label: string;
  readonly buckets: Partial<Record<AllocationDimension, BucketRef>>;
  readonly virtual: boolean;
}

/** Ativo já na carteira que serve de veículo para a compra numa célula. */
export interface BuyCandidate {
  readonly assetId: string;
  readonly name: string;
  readonly currentValue: Money;
  readonly liquidityDays?: number;
}

/** Quanto vender de cada posição para cobrir a venda da célula (ordem de prioridade). */
export interface SellAllocation {
  readonly assetId: string;
  readonly name: string;
  readonly amount: Money;
  /** IR/IOF estimado sobre o valor vendido; ausente quando não estimável (custo desconhecido). */
  readonly estimatedTax?: Money;
  readonly taxBasis: string;
  readonly notes: readonly string[];
}

export interface OrderSuggestion {
  readonly side: OrderSide;
  readonly cell: CellRef;
  readonly amount: Money;
  /** Explicação legível dos desvios que motivam a ordem. */
  readonly rationale: string;
  readonly buyCandidates?: readonly BuyCandidate[];
  readonly sells?: readonly SellAllocation[];
}

/** Posição que uma política impediu de vender (trava, prejuízo...). */
export interface BlockedPosition {
  readonly assetId: string;
  readonly name: string;
  readonly value: Money;
  readonly reason: string;
}

interface PlanBase {
  readonly dimensions: readonly AllocationDimension[];
  readonly asOfDate: string;
  /** Patrimônio considerado (pós-aporte, no motor de aportes). */
  readonly total: Money;
  readonly gapsBefore: Readonly<Partial<Record<AllocationDimension, readonly AllocationGap[]>>>;
  /** Alocação projetada após executar as ordens. */
  readonly gapsAfter: Readonly<Partial<Record<AllocationDimension, readonly AllocationGap[]>>>;
  readonly orders: readonly OrderSuggestion[];
  readonly blocked: readonly BlockedPosition[];
  readonly warnings: readonly string[];
}

export interface RebalancePlan extends PlanBase {
  readonly mode: 'BAND_ONLY' | 'FULL';
  /** Nenhum bucket fora da banda: nada a fazer no modo BAND_ONLY. */
  readonly withinBands: boolean;
  /** Σ vendas − Σ compras (≈ 0: o rebalanceamento se autofinancia). */
  readonly netCashFlow: Money;
  /** IR/IOF estimado das vendas (onde estimável). */
  readonly estimatedTax: Money;
}

export interface ContributionPlan extends PlanBase {
  readonly contribution: Money;
  /** Sobra que não virou ordem (ex.: abaixo da ordem mínima) — fica em caixa. */
  readonly unallocated: Money;
}

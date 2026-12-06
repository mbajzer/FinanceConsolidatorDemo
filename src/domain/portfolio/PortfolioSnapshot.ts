import type { Currency, Money } from '../shared/index.js';
import type { ConsolidatedPosition } from './Position.js';

/** Base de valoração dos pesos: valor de mercado (bruto) ou de resgate (líquido de IR/IOF). */
export type ValuationBasis = 'GROSS' | 'NET';

export interface PortfolioSnapshot {
  readonly userId: string;
  readonly asOfDate: string;
  readonly baseCurrency: Currency;
  readonly positions: readonly ConsolidatedPosition[];
  /**
   * Caixa disponível (saldo em conta + proventos a receber), na moeda base. É um RESUMO:
   * o caixa também está em `positions` como ativos CASH (bucket CAIXA), para que o
   * target allocation possa incluir uma reserva em caixa. Não somar os dois.
   */
  readonly cash: Money;
}

export const positionValue = (p: ConsolidatedPosition, basis: ValuationBasis): Money =>
  basis === 'GROSS' ? p.grossValue : p.netValue;

import type { Decimal, Money } from '../shared/index.js';

export const TRANSACTION_TYPES = [
  'BUY', 'SELL', 'DIVIDEND', 'JCP', 'INCOME', 'AMORTIZATION', 'MATURITY',
  'TRANSFER_IN', 'TRANSFER_OUT', 'FEE', 'TAX', 'SPLIT', 'BONUS',
] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

export interface Transaction {
  readonly id: string;
  readonly accountId: string;
  readonly assetId?: string;
  readonly type: TransactionType;
  readonly tradeDate: string; // ISO
  readonly settlementDate?: string;
  readonly quantity?: Decimal;
  readonly unitPrice?: Money;
  readonly grossAmount: Money;
  readonly fees: Money;
  readonly taxes: Money;
  readonly netAmount: Money;
}

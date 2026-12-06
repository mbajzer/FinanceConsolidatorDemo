import type { Asset } from '../../domain/asset/index.js';
import type { Classification } from '../../domain/classification/index.js';
import type { HolderType } from '../../domain/portfolio/index.js';
import type { TransactionType } from '../../domain/transaction/index.js';

/**
 * Extrato pronto para gravar: ativos identificados e classificados, posições agregadas por
 * ativo e transações com chave de deduplicação. Valores como string decimal.
 */
export interface NormalizedAsset {
  readonly identityKey: string;
  readonly asset: Omit<Asset, 'id'>;
  /** Classificação padrão nas dimensões estáveis (sem LIQUIDITY, que é dinâmica). */
  readonly classification: Classification;
}

export interface NormalizedPosition {
  readonly identityKey: string;
  readonly quantity?: string;
  readonly avgCost?: string;
  readonly costBasis?: string;
  readonly marketPrice?: string;
  readonly grossValue: string;
  readonly taxEstimate: string;
  readonly netValue: string;
  readonly currency: string;
  readonly pricingMethod?: 'MTM' | 'CURVE';
  readonly curveGrossValue?: string;
  readonly curveNetValue?: string;
}

export interface NormalizedTransaction {
  readonly identityKey?: string;
  readonly type: TransactionType;
  readonly tradeDate: string;
  readonly settlementDate?: string;
  readonly quantity?: string;
  readonly unitPrice?: string;
  readonly grossAmount: string;
  readonly fees: string;
  readonly taxes: string;
  readonly netAmount: string;
  readonly currency: string;
  readonly dedupeKey: string;
}

export interface NormalizedStatement {
  readonly importId: string;
  readonly userId: string;
  readonly institution: { readonly name: string; readonly cnpj?: string };
  readonly account: { readonly holderType: HolderType; readonly ref?: string; readonly label: string };
  readonly asOfDate: string;
  readonly assets: readonly NormalizedAsset[];
  readonly positions: readonly NormalizedPosition[];
  readonly transactions: readonly NormalizedTransaction[];
  /** Decisões tomadas na normalização (agregações, premissas de titular...). */
  readonly notes: readonly string[];
}

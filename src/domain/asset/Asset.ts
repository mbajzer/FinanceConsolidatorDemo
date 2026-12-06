import type { Currency } from '../shared/index.js';

export const ASSET_TYPES = [
  'STOCK', 'FII', 'ETF', 'BDR', 'TREASURY', 'FIXED_INCOME',
  'FUND', 'PENSION', 'CRYPTO', 'CASH', 'OTHER',
] as const;
export type AssetType = (typeof ASSET_TYPES)[number];

export const FI_INDEXERS = ['CDI', 'SELIC', 'IPCA', 'IGPM', 'PRE'] as const;
export type FixedIncomeIndexer = (typeof FI_INDEXERS)[number];

/** Como ler `rate`: % do índice (110% CDI), índice + spread (IPCA + 6,5%) ou taxa fixa (pré 15,5%). */
export const FI_RATE_TYPES = ['PCT_OF_INDEX', 'INDEX_PLUS_SPREAD', 'FIXED'] as const;
export type FixedIncomeRateType = (typeof FI_RATE_TYPES)[number];

/** Termos de um título de renda fixa (CDB, LCI/LCA, debênture, Tesouro). */
/** Termos de um título de renda fixa. Campos ausentes = o extrato não informou. */
export interface FixedIncomeTerms {
  /** Papel: CDB, LCA, LCI, CRA, CRI, DEB, LFT, NTN-B... */
  readonly paper?: string;
  readonly issuer?: string;
  readonly indexer?: FixedIncomeIndexer;
  readonly rateType?: FixedIncomeRateType;
  /** 110 (=110% CDI), 6.5 (=IPCA+6,5%), 15.5 (=pré 15,5% a.a.) */
  readonly rate?: string;
  readonly issueDate?: string; // ISO yyyy-mm-dd
  readonly maturityDate?: string;
  readonly graceDate?: string;
  /** undefined = desconhecido (ex.: debênture sem informação de ser incentivada). */
  readonly taxExempt?: boolean;
  readonly fgcCovered: boolean;
}

export interface Asset {
  readonly id: string;
  /** Chave natural (ISIN:…, TICKER:…, FUND:…): a mesma em qualquer banco/ambiente. */
  readonly identityKey?: string;
  readonly type: AssetType;
  readonly name: string;
  readonly currency: Currency;
  readonly ticker?: string;
  readonly isin?: string;
  readonly cnpj?: string;
  /** Prazo de liquidação em dias (D+N). Ausente = só no vencimento. */
  readonly liquidityDays?: number;
  readonly riskLevel?: 1 | 2 | 3 | 4 | 5;
  readonly fixedIncome?: FixedIncomeTerms;
  /** Moeda de exposição econômica, quando difere de `currency` (fundo global em BRL, BDR...). */
  readonly exposureCurrency?: Currency;
  /** Rótulo de categoria da instituição de origem ("Multimercados", "Renda Variável Global"). */
  readonly sourceCategory?: string;
}

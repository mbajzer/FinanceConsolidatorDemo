import { z } from 'zod';
import { ASSET_TYPES, FI_INDEXERS, FI_RATE_TYPES } from '../../domain/asset/index.js';
import { HOLDER_TYPES } from '../../domain/portfolio/index.js';
import { TRANSACTION_TYPES } from '../../domain/transaction/index.js';

/**
 * Contrato canônico de saída de TODO parser. Valores numéricos vêm como string decimal
 * com ponto ("12345.67") — sem float — e datas em ISO (yyyy-mm-dd).
 * O Normalizer (próxima etapa) resolve ativos/taxonomia a partir daqui.
 */
const decimalString = z.string().regex(/^-?\d+(\.\d+)?$/, 'decimal com ponto, sem milhar');
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'data ISO yyyy-mm-dd');

export const RawFixedIncomeSchema = z.object({
  issuer: z.string().optional(),
  indexer: z.enum(FI_INDEXERS).optional(),
  rateType: z.enum(FI_RATE_TYPES).optional(),
  rate: decimalString.optional(),
  issueDate: isoDate.optional(),
  maturityDate: isoDate.optional(),
  graceDate: isoDate.optional(),
  /** LCI/LCA/debênture incentivada: isento de IR para PF. */
  taxExempt: z.boolean().optional(),
});

export const RawPositionSchema = z.object({
  name: z.string().min(1),
  /** Identificador do instrumento na instituição (nº da nota, código do título) — chave de deduplicação. */
  externalRef: z.string().optional(),
  ticker: z.string().optional(),
  isin: z.string().optional(),
  cnpj: z.string().optional(),
  assetType: z.enum(ASSET_TYPES).optional(),
  /** Rótulo da própria corretora ("Pós-Fixado", "Renda Variável Global") — insumo da classificação. */
  sourceCategory: z.string().optional(),
  /** Prazo de resgate (D+N), quando o extrato informa (ex.: "Liquidez Diária" = 0). */
  liquidityDays: z.number().int().min(0).optional(),
  /** Moeda em que os VALORES estão expressos. */
  currency: z.string().length(3).default('BRL'),
  /**
   * Moeda de EXPOSIÇÃO econômica, quando difere de `currency` (ex.: fundo global cotado em
   * dólar, mas reportado em BRL). Alimenta as visões por moeda/geografia.
   */
  exposureCurrency: z.string().length(3).optional(),
  quantity: decimalString.optional(),
  unitPrice: decimalString.optional(),
  costBasis: decimalString.optional(),
  grossValue: decimalString,
  taxEstimate: decimalString.optional(),
  netValue: decimalString.optional(),
  fixedIncome: RawFixedIncomeSchema.optional(),
  /**
   * Critério de precificação de grossValue. MTM = marcação a mercado (valor de venda hoje);
   * CURVE = taxa contratada levada até o vencimento. Quando o extrato traz os dois, o valor
   * na curva fica aqui como referência.
   */
  pricing: z
    .object({
      method: z.enum(['MTM', 'CURVE']),
      curveGrossValue: decimalString.optional(),
      curveNetValue: decimalString.optional(),
    })
    .optional(),
  /** Linha/célula de origem, para a tela de revisão e auditoria. */
  source: z.object({ page: z.number().int().optional(), line: z.string().optional() }).optional(),
});

export const RawTransactionSchema = z.object({
  type: z.enum(TRANSACTION_TYPES),
  tradeDate: isoDate,
  settlementDate: isoDate.optional(),
  name: z.string().min(1),
  ticker: z.string().optional(),
  quantity: decimalString.optional(),
  unitPrice: decimalString.optional(),
  grossAmount: decimalString,
  fees: decimalString.default('0'),
  taxes: decimalString.default('0'),
  netAmount: decimalString,
  currency: z.string().length(3).default('BRL'),
  source: z.object({ page: z.number().int().optional(), line: z.string().optional() }).optional(),
});

export const ParsedStatementSchema = z.object({
  parser: z.object({ key: z.string(), version: z.string() }),
  institution: z.object({ name: z.string(), cnpj: z.string().optional() }),
  account: z.object({
    ref: z.string().optional(),
    holderType: z.enum(HOLDER_TYPES).optional(),
  }),
  kind: z.enum(['POSITION', 'TRANSACTIONS', 'MIXED']),
  referenceDate: isoDate.optional(),
  /** Total informado pelo extrato, para reconciliar com Σ positions. */
  reportedTotal: decimalString.optional(),
  /** Saldo em conta não investido (vai para PortfolioSnapshot.cash, não vira posição). */
  cashBalance: decimalString.optional(),
  positions: z.array(RawPositionSchema),
  transactions: z.array(RawTransactionSchema),
  /** Problemas que exigem revisão humana antes de gravar (bloqueiam a importação automática). */
  warnings: z.array(z.string()),
  /** Premissas/inferências do parser, exibidas na revisão mas sem bloquear. */
  notes: z.array(z.string()).default([]),
});

export type RawFixedIncome = z.infer<typeof RawFixedIncomeSchema>;
export type RawPosition = z.infer<typeof RawPositionSchema>;
export type RawTransaction = z.infer<typeof RawTransactionSchema>;
export type ParsedStatement = z.infer<typeof ParsedStatementSchema>;

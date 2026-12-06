import { createHash } from 'node:crypto';
import type { Asset } from '../../domain/asset/index.js';
import { STATIC_DIMENSIONS, classifyAsset } from '../../domain/classification/index.js';
import type { HolderType } from '../../domain/portfolio/index.js';
import { type Decimal, currency, dec } from '../../domain/shared/index.js';
import type { ParsedStatement, RawPosition } from '../ingestion/index.js';
import { assetIdentityKey, derivePaper } from './assetIdentity.js';
import type { NormalizedAsset, NormalizedPosition, NormalizedStatement, NormalizedTransaction } from './NormalizedStatement.js';

const FGC_PAPERS = new Set(['CDB', 'RDB', 'LCA', 'LCI', 'LC', 'LH', 'LIG']);
const CASH_NAME = 'Saldo em conta';

export interface NormalizeOptions {
  readonly importId: string;
  readonly userId: string;
  /** Override do titular (revisão/CLI). Prevalece sobre o que o parser inferiu. */
  readonly holderType?: HolderType;
}

export class NormalizationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NormalizationError';
  }
}

/**
 * ParsedStatement → NormalizedStatement (função pura). Identifica e classifica os ativos,
 * agrega linhas do mesmo ativo, transforma o saldo em conta em posição de caixa e gera as
 * chaves de deduplicação das transações.
 */
export function normalizeStatement(parsed: ParsedStatement, options: NormalizeOptions): NormalizedStatement {
  if (!parsed.referenceDate) throw new NormalizationError('Extrato sem data de referência: não é possível gravar a foto da carteira');
  const notes: string[] = [];
  const institution = parsed.institution.name;
  const holderType = options.holderType ?? parsed.account.holderType ?? 'PF';
  if (!options.holderType && !parsed.account.holderType) notes.push('Titular não informado no extrato: assumido PF');

  const assets = new Map<string, NormalizedAsset>();
  const positions = new Map<string, MutablePosition>();
  const addPosition = (raw: RawPosition) => {
    const asset = toAsset(raw);
    const identityKey = assetIdentityKey(asset, institution, raw.externalRef);
    if (!assets.has(identityKey)) {
      const classification = classifyAsset({ ...asset, id: identityKey });
      const staticOnly = Object.fromEntries(STATIC_DIMENSIONS.flatMap((d) => (classification[d] ? [[d, classification[d]]] : [])));
      assets.set(identityKey, { identityKey, asset, classification: staticOnly });
    }
    const existing = positions.get(identityKey);
    if (existing) {
      existing.merge(raw);
      existing.lines++;
    } else positions.set(identityKey, new MutablePosition(identityKey, raw));
  };

  parsed.positions.forEach(addPosition);
  if (parsed.cashBalance && !dec(parsed.cashBalance).isZero()) {
    addPosition({ name: CASH_NAME, assetType: 'CASH', currency: 'BRL', grossValue: parsed.cashBalance, netValue: parsed.cashBalance });
  }
  for (const p of positions.values()) {
    if (p.lines > 1) notes.push(`${p.lines} linhas do mesmo ativo agregadas (${p.identityKey})`);
  }

  // Transações: ativo pelo ticker (já identificado nas posições do mesmo extrato).
  const occurrences = new Map<string, number>();
  const transactions: NormalizedTransaction[] = parsed.transactions.map((t) => {
    const key = t.ticker ? `TICKER:${t.ticker.toUpperCase()}` : undefined;
    const identityKey = key && assets.has(key) ? key : undefined;
    if (t.ticker && !identityKey) notes.push(`Transação de ${t.ticker} sem posição correspondente: gravada sem ativo`);
    const base = [t.type, t.tradeDate, t.ticker ?? t.name, t.quantity ?? '', t.netAmount].join('|');
    // Eventos idênticos no mesmo dia são legítimos (ex.: duas parcelas de JCP): numera a ocorrência.
    const n = (occurrences.get(base) ?? 0) + 1;
    occurrences.set(base, n);
    return {
      ...(identityKey ? { identityKey } : {}),
      type: t.type,
      tradeDate: t.tradeDate,
      ...(t.settlementDate ? { settlementDate: t.settlementDate } : {}),
      ...(t.quantity ? { quantity: t.quantity } : {}),
      ...(t.unitPrice ? { unitPrice: t.unitPrice } : {}),
      grossAmount: t.grossAmount,
      fees: t.fees,
      taxes: t.taxes,
      netAmount: t.netAmount,
      currency: t.currency,
      dedupeKey: createHash('sha256').update(`${base}|${n}`).digest('hex').slice(0, 32),
    };
  });

  const ref = parsed.account.ref;
  return {
    importId: options.importId,
    userId: options.userId,
    institution: { name: institution, ...(parsed.institution.cnpj ? { cnpj: parsed.institution.cnpj } : {}) },
    account: { holderType, ...(ref ? { ref } : {}), label: [institution, holderType, ref].filter(Boolean).join(' ') },
    asOfDate: parsed.referenceDate,
    assets: [...assets.values()],
    positions: [...positions.values()].map((p) => p.toNormalized()),
    transactions,
    notes,
  };
}

function toAsset(raw: RawPosition): Omit<Asset, 'id'> {
  const type = raw.assetType ?? 'OTHER';
  const fi = raw.fixedIncome;
  const isFixedIncome = type === 'FIXED_INCOME' || type === 'TREASURY';
  const paper = type === 'TREASURY' ? undefined : derivePaper(raw.sourceCategory, raw.name);
  return {
    type,
    name: raw.name,
    currency: currency(raw.currency),
    ...(raw.ticker ? { ticker: raw.ticker.toUpperCase() } : {}),
    ...(raw.isin ? { isin: raw.isin } : {}),
    ...(raw.cnpj ? { cnpj: raw.cnpj.replace(/\D/g, '') } : {}),
    ...(raw.liquidityDays !== undefined ? { liquidityDays: raw.liquidityDays } : {}),
    ...(raw.exposureCurrency ? { exposureCurrency: currency(raw.exposureCurrency) } : {}),
    ...(raw.sourceCategory ? { sourceCategory: raw.sourceCategory } : {}),
    ...(isFixedIncome
      ? {
          fixedIncome: {
            ...(paper ? { paper } : {}),
            ...(fi?.issuer ? { issuer: fi.issuer } : {}),
            ...(fi?.indexer ? { indexer: fi.indexer } : {}),
            ...(fi?.rateType ? { rateType: fi.rateType } : {}),
            ...(fi?.rate ? { rate: fi.rate } : {}),
            ...(fi?.issueDate ? { issueDate: fi.issueDate } : {}),
            ...(fi?.maturityDate ? { maturityDate: fi.maturityDate } : {}),
            ...(fi?.graceDate ? { graceDate: fi.graceDate } : {}),
            ...(fi?.taxExempt !== undefined ? { taxExempt: fi.taxExempt } : {}),
            fgcCovered: paper !== undefined && FGC_PAPERS.has(paper),
          },
        }
      : {}),
  };
}

/** Acumula linhas do mesmo ativo; custo/curva só se TODAS as linhas tiverem o dado. */
class MutablePosition {
  lines = 1;
  private quantity: Decimal | undefined;
  private costBasis: Decimal | undefined;
  private gross: Decimal;
  private tax: Decimal;
  private net: Decimal;
  private curveGross: Decimal | undefined;
  private curveNet: Decimal | undefined;
  private readonly unitPrice: string | undefined;
  private readonly pricingMethod: 'MTM' | 'CURVE' | undefined;
  private readonly currency: string;

  constructor(
    readonly identityKey: string,
    raw: RawPosition,
  ) {
    this.quantity = opt(raw.quantity);
    this.costBasis = opt(raw.costBasis);
    this.gross = dec(raw.grossValue);
    this.tax = dec(raw.taxEstimate ?? '0');
    this.net = raw.netValue !== undefined ? dec(raw.netValue) : this.gross.minus(this.tax);
    this.curveGross = opt(raw.pricing?.curveGrossValue);
    this.curveNet = opt(raw.pricing?.curveNetValue);
    this.unitPrice = raw.unitPrice;
    this.pricingMethod = raw.pricing?.method;
    this.currency = raw.currency;
  }

  merge(raw: RawPosition): void {
    // Só soma quantidade se todas as linhas a informarem.
    this.quantity = this.quantity && raw.quantity ? this.quantity.plus(raw.quantity) : undefined;
    this.costBasis = this.costBasis && raw.costBasis ? this.costBasis.plus(raw.costBasis) : undefined;
    this.gross = this.gross.plus(raw.grossValue);
    const tax = dec(raw.taxEstimate ?? '0');
    this.tax = this.tax.plus(tax);
    this.net = this.net.plus(raw.netValue ?? dec(raw.grossValue).minus(tax));
    this.curveGross = this.curveGross && raw.pricing?.curveGrossValue ? this.curveGross.plus(raw.pricing.curveGrossValue) : undefined;
    this.curveNet = this.curveNet && raw.pricing?.curveNetValue ? this.curveNet.plus(raw.pricing.curveNetValue) : undefined;
  }

  toNormalized(): NormalizedPosition {
    const avgCost = this.costBasis && this.quantity?.gt(0) ? this.costBasis.dividedBy(this.quantity).toDecimalPlaces(10) : undefined;
    return {
      identityKey: this.identityKey,
      ...(this.quantity ? { quantity: this.quantity.toString() } : {}),
      ...(avgCost ? { avgCost: avgCost.toString() } : {}),
      ...(this.costBasis ? { costBasis: this.costBasis.toDecimalPlaces(2).toString() } : {}),
      ...(this.unitPrice && this.lines === 1 ? { marketPrice: this.unitPrice } : {}),
      grossValue: this.gross.toDecimalPlaces(2).toString(),
      taxEstimate: this.tax.toDecimalPlaces(2).toString(),
      netValue: this.net.toDecimalPlaces(2).toString(),
      currency: this.currency,
      ...(this.pricingMethod ? { pricingMethod: this.pricingMethod } : {}),
      ...(this.curveGross ? { curveGrossValue: this.curveGross.toDecimalPlaces(2).toString() } : {}),
      ...(this.curveNet ? { curveNetValue: this.curveNet.toDecimalPlaces(2).toString() } : {}),
    };
  }
}

const opt = (v: string | undefined): Decimal | undefined => (v === undefined ? undefined : dec(v));

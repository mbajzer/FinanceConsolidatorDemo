import type { Asset } from '../../domain/asset/index.js';
import { type AllocationDimension, STATIC_DIMENSIONS } from '../../domain/classification/index.js';
import type { Money } from '../../domain/shared/index.js';
import type { ClassificationService } from './ClassificationService.js';
import type { ConsolidatePortfolioUseCase } from './ConsolidatePortfolioUseCase.js';
import type { FundRegistry } from './FundRegistry.js';

export type PendingKind = 'PRAZO_RESGATE' | 'CLASSIFICACAO' | 'ISENCAO_IR';
export type Confidence = 'ALTA' | 'MEDIA' | 'BAIXA';

export interface PendingItem {
  readonly assetId: string;
  /** Chave natural do ativo: permite reaplicar a decisão em outro banco (local → Supabase). */
  readonly assetKey?: string;
  readonly assetLabel: string;
  readonly grossValue: Money;
  readonly kind: PendingKind;
  /** Para CLASSIFICACAO. */
  readonly dimension?: AllocationDimension;
  readonly suggestion?: string;
  readonly confidence?: Confidence;
  readonly source?: string;
}

/** Decisão do usuário: dias (PRAZO_RESGATE), código do bucket (CLASSIFICACAO) ou S/N (ISENCAO_IR). */
export interface PendingDecision {
  /** Id do ativo OU chave natural (`assetKey`); a chave tem prioridade. */
  readonly assetId?: string;
  readonly assetKey?: string;
  readonly kind: PendingKind;
  readonly dimension?: AllocationDimension;
  readonly value: string;
}

/** Fatos do ativo (não opinião do usuário): valem para qualquer carteira que o contenha. */
export interface AssetFactsRepository {
  findAssetIdByKey(identityKey: string): Promise<string | undefined>;
  setLiquidityDays(assetId: string, days: number | null): Promise<void>;
  setTaxExempt(assetId: string, exempt: boolean | null): Promise<void>;
}

/**
 * Características públicas de ativos que as regras genéricas não deduzem. Sugestões de
 * confiança MÉDIA: o usuário confirma na revisão.
 */
const KNOWN_TICKERS: Record<string, { readonly classification: Partial<Record<AllocationDimension, string>>; readonly note: string }> = {
  LFTS11: { classification: { ASSET_CLASS: 'TESOURO', STRATEGY: 'LIQUIDEZ' }, note: 'ETF de Tesouro Selic (LFT)' },
  KDIF11: {
    classification: { ASSET_CLASS: 'CREDITO_PRIVADO', STRATEGY: 'RENDA_PASSIVA', RF_INDEXER: 'INFLACAO' },
    note: 'FI-Infra de debêntures incentivadas (majoritariamente IPCA+)',
  },
};

/**
 * Lista o que impede a carteira de estar 100% classificada e aplica as decisões do usuário.
 * Sugestões vêm de fontes explícitas (cadastro CVM, características públicas, regras de nome)
 * sempre com confiança e fonte — nunca são aplicadas sem revisão.
 */
export class PendingItemsService {
  constructor(
    private readonly consolidate: ConsolidatePortfolioUseCase,
    private readonly classification: ClassificationService,
    private readonly facts: AssetFactsRepository,
    private readonly funds: FundRegistry,
  ) {}

  async list(userId: string): Promise<PendingItem[]> {
    const { snapshot } = await this.consolidate.execute(userId);
    const items: PendingItem[] = [];
    for (const p of snapshot.positions) {
      const base = {
        assetId: p.asset.id,
        ...(p.asset.identityKey ? { assetKey: p.asset.identityKey } : {}),
        assetLabel: p.asset.ticker ?? p.asset.name,
        grossValue: p.grossValue,
      };
      if (!p.buckets.LIQUIDITY) items.push({ ...base, kind: 'PRAZO_RESGATE', ...this.suggestRedemption(p.asset) });
      for (const dimension of STATIC_DIMENSIONS) {
        if (!p.buckets[dimension]) items.push({ ...base, kind: 'CLASSIFICACAO', dimension, ...suggestClassification(p.asset, dimension) });
      }
      if (p.asset.fixedIncome && p.asset.fixedIncome.taxExempt === undefined) items.push({ ...base, kind: 'ISENCAO_IR' });
    }
    return items.sort((a, b) => b.grossValue.compare(a.grossValue));
  }

  async apply(userId: string, decisions: readonly PendingDecision[]): Promise<{ applied: number; errors: string[] }> {
    const errors: string[] = [];
    let applied = 0;
    for (const decision of decisions) {
      const ref = decision.assetKey ?? decision.assetId ?? '?';
      try {
        const assetId = decision.assetKey ? await this.facts.findAssetIdByKey(decision.assetKey) : decision.assetId;
        if (!assetId) throw new Error('ativo não encontrado neste banco');
        const d = { ...decision, assetId };
        switch (d.kind) {
          case 'PRAZO_RESGATE': {
            const days = Number(d.value.replace(/^D\+/i, ''));
            if (!Number.isInteger(days) || days < 0) throw new Error(`prazo "${d.value}" inválido (use dias inteiros, ex.: 30 ou D+30)`);
            await this.facts.setLiquidityDays(d.assetId, days);
            break;
          }
          case 'ISENCAO_IR': {
            const v = d.value.trim().toUpperCase();
            if (!['S', 'N', 'SIM', 'NAO', 'NÃO'].includes(v)) throw new Error(`isenção "${d.value}" inválida (use S ou N)`);
            await this.facts.setTaxExempt(d.assetId, v.startsWith('S'));
            break;
          }
          case 'CLASSIFICACAO':
            if (!d.dimension) throw new Error('dimensão ausente');
            await this.classification.overrideById(userId, d.assetId, d.dimension, d.value.trim());
            break;
        }
        applied++;
      } catch (err) {
        const dim = decision.dimension ? `/${decision.dimension}` : '';
        errors.push(`${ref} ${decision.kind}${dim}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return { applied, errors };
  }

  private suggestRedemption(asset: Asset): Pick<PendingItem, 'suggestion' | 'confidence' | 'source'> {
    if (asset.type !== 'FUND' && asset.type !== 'PENSION') return {};
    const exact = asset.cnpj ? this.funds.byCnpj(asset.cnpj) : undefined;
    if (exact?.redemptionDays !== undefined) {
      return { suggestion: String(exact.redemptionDays), confidence: 'ALTA', source: `CVM por CNPJ (${exact.referenceDate ?? 's/d'})` };
    }
    const match = this.funds.bestMatchByName(asset.name);
    if (match?.fund.redemptionDays === undefined) return {};
    return {
      suggestion: String(match.fund.redemptionDays),
      confidence: match.confidence,
      source: `CVM por nome: "${match.fund.name}" (cobertura ${Math.round(match.coverage * 100)}%, ${match.fund.referenceDate ?? 's/d'})`,
    };
  }
}

function suggestClassification(asset: Asset, dimension: AllocationDimension): Pick<PendingItem, 'suggestion' | 'confidence' | 'source'> {
  const known = asset.ticker ? KNOWN_TICKERS[asset.ticker.toUpperCase()] : undefined;
  const fromKnown = known?.classification[dimension];
  if (known && fromKnown) return { suggestion: fromKnown, confidence: 'MEDIA', source: `característica pública: ${known.note}` };
  if (dimension === 'RF_INDEXER' && (asset.type === 'PENSION' || asset.type === 'FUND')) {
    const n = `${asset.name} ${asset.sourceCategory ?? ''}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
    if (/\bFIRF\b|\bRF\b|RENDA FIXA/.test(n)) {
      return {
        suggestion: 'MULTI_INDEXADOR',
        confidence: 'MEDIA',
        source: 'fundo/plano de renda fixa sem indexador único no nome (costuma combinar pós, pré e inflação) — confira a lâmina',
      };
    }
  }
  if (dimension === 'STRATEGY' && asset.type === 'PENSION') {
    const n = asset.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
    if (/\bFIRF\b|\bRF\b|RENDA FIXA/.test(n)) return { suggestion: 'RENDA_PASSIVA', confidence: 'MEDIA', source: 'previdência de renda fixa (pelo nome)' };
    if (/\bFIM\b|MULTI|\bFIA\b|ACOES/.test(n)) return { suggestion: 'CRESCIMENTO', confidence: 'MEDIA', source: 'previdência multimercado/ações (pelo nome)' };
  }
  return {};
}

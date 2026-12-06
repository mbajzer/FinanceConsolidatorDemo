import { type AllocationDimension, ALLOCATION_DIMENSIONS } from '../../domain/classification/index.js';
import { type AllocationView, type ConsolidatedPosition, type HolderType, type PortfolioSnapshot, buildAllocationView } from '../../domain/portfolio/index.js';
import { HUNDRED, Money, ZERO } from '../../domain/shared/index.js';
import type { ConsolidatePortfolioUseCase } from './ConsolidatePortfolioUseCase.js';
import type { PendingItem, PendingItemsService } from './PendingItemsService.js';

export const UNCLASSIFIED_CODE = '__NAO_CLASSIFICADO__';
const UNCLASSIFIED_NAMES: Record<AllocationDimension, string> = {
  ASSET_CLASS: 'Não classificado',
  STRATEGY: 'Não classificado',
  RF_INDEXER: 'Indexador não identificado',
  GEOGRAPHY: 'Não classificado',
  LIQUIDITY: 'Prazo não informado',
  CURRENCY: 'Não informado',
};

/** Modelo de leitura do frontend: valores como string decimal, nomes já resolvidos. */
export interface PublishedPortfolio {
  readonly summary: {
    readonly asOfDate: string;
    readonly totalGross: string;
    readonly totalNet: string;
    readonly cash: string;
    readonly positionsCount: number;
    readonly accountsCount: number;
    readonly pendingCount: number;
    readonly warnings: readonly string[];
  };
  readonly accounts: readonly {
    readonly accountId: string; readonly label: string; readonly institution: string; readonly holderType: 'PF' | 'PJ';
    readonly asOfDate: string; readonly grossValue: string; readonly lagDays: number;
  }[];
  readonly positions: readonly PublishedPosition[];
  readonly allocations: readonly {
    /** TOTAL = PF + PJ; PF/PJ = cada carteira separada. */
    readonly scope: AllocationScope;
    readonly dimension: AllocationDimension; readonly bucketCode: string; readonly bucketName: string;
    readonly grossValue: string; readonly netValue: string; readonly weightPctGross: string; readonly weightPctNet: string;
    readonly assetsCount: number; readonly sortOrder: number;
  }[];
  readonly pending: readonly PendingItem[];
  /** Posições por carteira (ativo × PF/PJ): entrada dos motores de recomendação. */
  readonly holdings: readonly PublishedHolding[];
}

export type AllocationScope = 'TOTAL' | HolderType;

export interface PublishedHolding {
  readonly holderType: HolderType;
  readonly assetId: string;
  readonly asOfDate: string;
  readonly name: string;
  readonly ticker?: string;
  readonly assetType: string;
  readonly quantity?: string;
  readonly costBasis?: string;
  readonly grossValue: string;
  readonly netValue: string;
  readonly liquidityDays?: number;
  readonly issueDate?: string;
  readonly maturityDate?: string;
  readonly taxExempt?: boolean;
  readonly buckets: Partial<Record<AllocationDimension, { readonly id: string; readonly code: string; readonly name: string }>>;
}

export interface PublishedPosition {
  readonly assetId: string;
  readonly name: string;
  readonly ticker?: string;
  readonly assetType: string;
  readonly accounts: readonly string[];
  readonly holderTypes: readonly string[];
  readonly quantity?: string;
  readonly costBasis?: string;
  readonly grossValue: string;
  readonly netValue: string;
  readonly weightPct: string;
  readonly issuer?: string;
  readonly indexer?: string;
  readonly rateType?: string;
  readonly rate?: string;
  readonly maturityDate?: string;
  readonly taxExempt?: boolean;
  readonly liquidityDays?: number;
  readonly buckets: Partial<Record<AllocationDimension, { readonly code: string; readonly name: string }>>;
}

export interface PortfolioReadModelRepository {
  /** Substitui atomicamente todo o read model do usuário. */
  publish(userId: string, model: PublishedPortfolio): Promise<void>;
}

/**
 * Publica a carteira consolidada para o frontend (CQRS): as regras ficam em TypeScript e o
 * frontend lê tabelas prontas. Chamado após importar, classificar ou resolver pendências.
 */
export class PublishPortfolioUseCase {
  constructor(
    private readonly consolidate: ConsolidatePortfolioUseCase,
    private readonly pending: PendingItemsService,
    private readonly readModel: PortfolioReadModelRepository,
  ) {}

  async execute(userId: string): Promise<PublishedPortfolio> {
    const result = await this.consolidate.execute(userId, { basis: 'GROSS' });
    const { snapshot } = result;
    const pending = await this.pending.list(userId);
    const total = Money.sum(snapshot.positions.map((p) => p.grossValue));
    const totalNet = Money.sum(snapshot.positions.map((p) => p.netValue));
    const labels = new Map(result.accounts.map((a) => [a.accountId, a.label]));

    const allocations = allocationsOf('TOTAL', snapshot, result.views);
    // Cada carteira (PF/PJ) separada: alocações próprias e posições para os motores.
    const holdings: PublishedHolding[] = [];
    for (const holderType of [...new Set(result.accounts.map((a) => a.holderType))]) {
      const own = await this.consolidate.execute(userId, { basis: 'GROSS', holderType });
      allocations.push(...allocationsOf(holderType, own.snapshot, own.views));
      holdings.push(...own.snapshot.positions.map((p) => toHolding(holderType, own.snapshot.asOfDate, p)));
    }

    const model: PublishedPortfolio = {
      summary: {
        asOfDate: snapshot.asOfDate,
        totalGross: total.toCents().amount.toString(),
        totalNet: totalNet.toCents().amount.toString(),
        cash: snapshot.cash.toCents().amount.toString(),
        positionsCount: snapshot.positions.length,
        accountsCount: result.accounts.length,
        pendingCount: pending.length,
        warnings: result.warnings,
      },
      accounts: result.accounts.map((a) => ({
        accountId: a.accountId, label: a.label, institution: a.institution, holderType: a.holderType,
        asOfDate: a.asOfDate, grossValue: a.grossValue.toCents().amount.toString(), lagDays: a.lagDays,
      })),
      positions: snapshot.positions
        .map((p): PublishedPosition => {
          const fi = p.asset.fixedIncome;
          return {
            assetId: p.asset.id,
            name: p.asset.name,
            ...(p.asset.ticker ? { ticker: p.asset.ticker } : {}),
            assetType: p.asset.type,
            accounts: p.accountIds.map((id) => labels.get(id) ?? id),
            holderTypes: p.holderTypes,
            ...(p.quantity ? { quantity: p.quantity.toString() } : {}),
            ...(p.costBasis ? { costBasis: p.costBasis.toCents().amount.toString() } : {}),
            grossValue: p.grossValue.toCents().amount.toString(),
            netValue: p.netValue.toCents().amount.toString(),
            weightPct: (total.isZero() ? ZERO : p.grossValue.ratioTo(total).times(HUNDRED)).toDecimalPlaces(4).toString(),
            ...(fi?.issuer ? { issuer: fi.issuer } : {}),
            ...(fi?.indexer ? { indexer: fi.indexer } : {}),
            ...(fi?.rateType ? { rateType: fi.rateType } : {}),
            ...(fi?.rate ? { rate: fi.rate } : {}),
            ...(fi?.maturityDate ? { maturityDate: fi.maturityDate } : {}),
            ...(fi?.taxExempt !== undefined ? { taxExempt: fi.taxExempt } : {}),
            ...(p.asset.liquidityDays !== undefined ? { liquidityDays: p.asset.liquidityDays } : {}),
            buckets: Object.fromEntries(
              Object.entries(p.buckets).map(([d, b]) => [d, { code: b.code, name: b.name }]),
            ),
          };
        })
        .sort((a, b) => Number(b.grossValue) - Number(a.grossValue)),
      allocations,
      pending,
      holdings,
    };
    await this.readModel.publish(userId, model);
    return model;
  }
}

function allocationsOf(
  scope: AllocationScope,
  snapshot: PortfolioSnapshot,
  views: Readonly<Record<AllocationDimension, AllocationView>>,
): PublishedPortfolio['allocations'][number][] {
  return ALLOCATION_DIMENSIONS.flatMap((dimension) =>
    allocationRows(scope, dimension, views[dimension], buildAllocationView(snapshot, dimension, { basis: 'NET' })),
  );
}

function toHolding(holderType: HolderType, asOfDate: string, p: ConsolidatedPosition): PublishedHolding {
  const fi = p.asset.fixedIncome;
  return {
    holderType,
    assetId: p.asset.id,
    asOfDate,
    name: p.asset.name,
    ...(p.asset.ticker ? { ticker: p.asset.ticker } : {}),
    assetType: p.asset.type,
    ...(p.quantity ? { quantity: p.quantity.toString() } : {}),
    ...(p.costBasis ? { costBasis: p.costBasis.toCents().amount.toString() } : {}),
    grossValue: p.grossValue.toCents().amount.toString(),
    netValue: p.netValue.toCents().amount.toString(),
    ...(p.asset.liquidityDays !== undefined ? { liquidityDays: p.asset.liquidityDays } : {}),
    ...(fi?.issueDate ? { issueDate: fi.issueDate } : {}),
    ...(fi?.maturityDate ? { maturityDate: fi.maturityDate } : {}),
    ...(fi?.taxExempt !== undefined ? { taxExempt: fi.taxExempt } : {}),
    buckets: Object.fromEntries(Object.entries(p.buckets).map(([d, b]) => [d, { id: b.id, code: b.code, name: b.name }])),
  };
}

function allocationRows(scope: AllocationScope, dimension: AllocationDimension, gross: AllocationView, net: AllocationView): PublishedPortfolio['allocations'][number][] {
  const netByBucket = new Map(net.slices.map((s) => [s.bucket.id, s]));
  const pct = (v: Money, t: Money) => (t.isZero() ? ZERO : v.ratioTo(t).times(HUNDRED)).toDecimalPlaces(4).toString();
  const rows: PublishedPortfolio['allocations'][number][] = gross.slices.map((s, i) => {
    const n = netByBucket.get(s.bucket.id);
    const netValue = n?.value ?? Money.zero();
    return {
      scope, dimension, bucketCode: s.bucket.code, bucketName: s.bucket.name,
      grossValue: s.value.toCents().amount.toString(), netValue: netValue.toCents().amount.toString(),
      weightPctGross: pct(s.value, gross.total), weightPctNet: pct(netValue, net.total),
      assetsCount: s.assetIds.length, sortOrder: i,
    };
  });
  if (gross.unclassifiedAssetIds.length > 0) {
    rows.push({
      scope, dimension, bucketCode: UNCLASSIFIED_CODE, bucketName: UNCLASSIFIED_NAMES[dimension],
      grossValue: gross.unclassified.toCents().amount.toString(), netValue: net.unclassified.toCents().amount.toString(),
      weightPctGross: pct(gross.unclassified, gross.total), weightPctNet: pct(net.unclassified, net.total),
      assetsCount: gross.unclassifiedAssetIds.length, sortOrder: rows.length,
    });
  }
  return rows;
}

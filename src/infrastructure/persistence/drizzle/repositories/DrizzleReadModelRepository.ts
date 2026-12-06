import { eq } from 'drizzle-orm';
import type { PortfolioReadModelRepository, PublishedPortfolio } from '../../../../application/portfolio/index.js';
import type { FixedIncomeIndexer, FixedIncomeRateType } from '../../../../domain/asset/index.js';
import type { AssetType } from '../../../../domain/asset/index.js';
import type { Db } from '../client.js';
import {
  portfolioAccounts, portfolioAllocations, portfolioHoldings, portfolioPending, portfolioPositions, portfolioSummary,
} from '../schema/index.js';

export class DrizzleReadModelRepository implements PortfolioReadModelRepository {
  constructor(private readonly db: Db) {}

  async publish(userId: string, m: PublishedPortfolio): Promise<void> {
    await this.db.transaction(async (tx) => {
      for (const table of [portfolioPending, portfolioHoldings, portfolioAllocations, portfolioPositions, portfolioAccounts, portfolioSummary]) {
        await tx.delete(table).where(eq(table.userId, userId));
      }
      await tx.insert(portfolioSummary).values({ userId, ...m.summary, warnings: [...m.summary.warnings], publishedAt: new Date() });
      if (m.accounts.length) await tx.insert(portfolioAccounts).values(m.accounts.map((a) => ({ userId, ...a })));
      if (m.positions.length) {
        await tx.insert(portfolioPositions).values(
          m.positions.map((p) => ({
            userId,
            assetId: p.assetId,
            name: p.name,
            ticker: p.ticker ?? null,
            assetType: p.assetType as AssetType,
            accounts: p.accounts,
            holderTypes: p.holderTypes,
            quantity: p.quantity ?? null,
            costBasis: p.costBasis ?? null,
            grossValue: p.grossValue,
            netValue: p.netValue,
            weightPct: p.weightPct,
            issuer: p.issuer ?? null,
            indexer: (p.indexer as FixedIncomeIndexer | undefined) ?? null,
            rateType: (p.rateType as FixedIncomeRateType | undefined) ?? null,
            rate: p.rate ?? null,
            maturityDate: p.maturityDate ?? null,
            taxExempt: p.taxExempt ?? null,
            liquidityDays: p.liquidityDays ?? null,
            assetClassCode: p.buckets.ASSET_CLASS?.code ?? null,
            assetClassName: p.buckets.ASSET_CLASS?.name ?? null,
            strategyCode: p.buckets.STRATEGY?.code ?? null,
            strategyName: p.buckets.STRATEGY?.name ?? null,
            rfIndexerCode: p.buckets.RF_INDEXER?.code ?? null,
            rfIndexerName: p.buckets.RF_INDEXER?.name ?? null,
            geographyCode: p.buckets.GEOGRAPHY?.code ?? null,
            geographyName: p.buckets.GEOGRAPHY?.name ?? null,
            liquidityCode: p.buckets.LIQUIDITY?.code ?? null,
            liquidityName: p.buckets.LIQUIDITY?.name ?? null,
            currencyCode: p.buckets.CURRENCY?.code ?? null,
            currencyName: p.buckets.CURRENCY?.name ?? null,
          })),
        );
      }
      if (m.allocations.length) await tx.insert(portfolioAllocations).values(m.allocations.map((a) => ({ userId, ...a })));
      if (m.holdings.length) {
        await tx.insert(portfolioHoldings).values(
          m.holdings.map((h) => ({
            userId,
            holderType: h.holderType,
            assetId: h.assetId,
            asOfDate: h.asOfDate,
            name: h.name,
            ticker: h.ticker ?? null,
            assetType: h.assetType as AssetType,
            quantity: h.quantity ?? null,
            costBasis: h.costBasis ?? null,
            grossValue: h.grossValue,
            netValue: h.netValue,
            liquidityDays: h.liquidityDays ?? null,
            issueDate: h.issueDate ?? null,
            maturityDate: h.maturityDate ?? null,
            taxExempt: h.taxExempt ?? null,
            buckets: h.buckets,
          })),
        );
      }
      if (m.pending.length) {
        await tx.insert(portfolioPending).values(
          m.pending.map((p) => ({
            userId,
            assetId: p.assetId,
            assetLabel: p.assetLabel,
            grossValue: p.grossValue.toCents().amount.toString(),
            kind: p.kind,
            dimension: p.dimension ?? null,
            suggestion: p.suggestion ?? null,
            confidence: p.confidence ?? null,
            source: p.source ?? null,
          })),
        );
      }
    });
  }
}

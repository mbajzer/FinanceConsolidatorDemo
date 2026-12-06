import type { Asset, AssetType } from '../../src/domain/asset/index.js';
import type { AllocationDimension, AssetBuckets, BucketRef } from '../../src/domain/classification/index.js';
import type { ConsolidatedPosition, PortfolioSnapshot } from '../../src/domain/portfolio/index.js';
import { BRL, Money, dec } from '../../src/domain/shared/index.js';

export const bucket = (dimension: AllocationDimension, code: string): BucketRef => ({
  id: `${dimension}:${code}`,
  dimension,
  code,
  name: code,
});

export function position(
  id: string,
  value: string,
  buckets: AssetBuckets,
  type: AssetType = 'OTHER',
): ConsolidatedPosition {
  const asset: Asset = { id, type, name: id, currency: BRL };
  return {
    asset,
    buckets,
    holderTypes: ['PF'],
    accountIds: ['acc-1'],
    quantity: dec(1),
    grossValue: Money.of(value),
    netValue: Money.of(value),
  };
}

export const snapshot = (positions: ConsolidatedPosition[], cash = '0'): PortfolioSnapshot => ({
  userId: 'user-1',
  asOfDate: '2026-10-12',
  baseCurrency: BRL,
  positions,
  cash: Money.of(cash),
});

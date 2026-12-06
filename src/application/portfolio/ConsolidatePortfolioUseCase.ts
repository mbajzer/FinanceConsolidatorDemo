import { type AllocationDimension, ALLOCATION_DIMENSIONS, type AssetBuckets, classifyLiquidity } from '../../domain/classification/index.js';
import {
  type AllocationView, type ConsolidatedPosition, type HolderType, type PortfolioSnapshot,
  type ValuationBasis, buildAllocationView,
} from '../../domain/portfolio/index.js';
import { BRL, type Decimal, Money, dec } from '../../domain/shared/index.js';
import type { HoldingRow, PortfolioReadRepository } from './ports.js';

export interface AccountSnapshotInfo {
  readonly accountId: string;
  readonly label: string;
  readonly institution: string;
  readonly holderType: HolderType;
  readonly asOfDate: string;
  readonly grossValue: Money;
  /** Dias de defasagem em relação à foto mais recente da carteira. */
  readonly lagDays: number;
}

export interface ConsolidatedPortfolio {
  readonly snapshot: PortfolioSnapshot;
  readonly views: Readonly<Record<AllocationDimension, AllocationView>>;
  readonly accounts: readonly AccountSnapshotInfo[];
  readonly warnings: readonly string[];
}

export interface ConsolidateOptions {
  readonly basis?: ValuationBasis;
  /** Restringe a uma carteira (PF ou PJ). Sem filtro: consolida todas. */
  readonly holderType?: HolderType;
  /** Defasagem (dias) acima da qual uma conta é sinalizada como desatualizada. */
  readonly staleAfterDays?: number;
}

/**
 * Carteira consolidada: agrega as posições atuais de todas as contas (PF + PJ) por ativo,
 * resolve a classificação (override do usuário > padrão; liquidez calculada na data) e
 * monta as visões analíticas de cada dimensão.
 */
export class ConsolidatePortfolioUseCase {
  constructor(private readonly portfolio: PortfolioReadRepository) {}

  async execute(userId: string, options: ConsolidateOptions = {}): Promise<ConsolidatedPortfolio> {
    const all = await this.portfolio.currentHoldings(userId);
    const holdings = options.holderType ? all.filter((h) => h.holderType === options.holderType) : all;
    const warnings: string[] = [];
    const foreign = holdings.filter((h) => h.currency !== 'BRL');
    if (foreign.length > 0) {
      // Nenhuma fonte atual reporta em outra moeda; quando houver, entra a conversão por FxProvider.
      throw new Error(`Posições em moeda estrangeira ainda não suportadas: ${foreign.map((h) => h.asset.name).join(', ')}`);
    }

    const asOfDate = holdings.reduce((max, h) => (h.asOfDate > max ? h.asOfDate : max), '0000-00-00');
    const liquidityBuckets = new Map((await this.portfolio.buckets(userId, 'LIQUIDITY')).map((b) => [b.code, b]));
    const positions = aggregateByAsset(holdings, (row) => {
      if (row.buckets.LIQUIDITY) return row.buckets; // override do usuário
      const code = classifyLiquidity(row.asset, asOfDate);
      const bucket = code ? liquidityBuckets.get(code) : undefined;
      return bucket ? { ...row.buckets, LIQUIDITY: bucket } : row.buckets;
    });

    const accounts = summarizeAccounts(holdings, asOfDate);
    const staleAfter = options.staleAfterDays ?? 7;
    for (const a of accounts) {
      if (a.lagDays > staleAfter) {
        warnings.push(`${a.label}: posição de ${a.asOfDate}, ${a.lagDays} dias mais antiga que a carteira (${asOfDate})`);
      }
    }

    const cash = Money.sum(positions.filter((p) => p.asset.type === 'CASH').map((p) => p.grossValue), BRL);
    const snapshot: PortfolioSnapshot = { userId, asOfDate, baseCurrency: BRL, positions, cash };
    const basis = options.basis ?? 'GROSS';
    const views = Object.fromEntries(
      ALLOCATION_DIMENSIONS.map((d) => [d, buildAllocationView(snapshot, d, { basis })]),
    ) as Record<AllocationDimension, AllocationView>;
    return { snapshot, views, accounts, warnings };
  }
}

function aggregateByAsset(holdings: readonly HoldingRow[], resolveBuckets: (row: HoldingRow) => AssetBuckets): ConsolidatedPosition[] {
  const byAsset = new Map<string, { rows: HoldingRow[] }>();
  for (const row of holdings) {
    const group = byAsset.get(row.asset.id) ?? { rows: [] };
    group.rows.push(row);
    byAsset.set(row.asset.id, group);
  }
  return [...byAsset.values()].map(({ rows }) => {
    const first = rows[0] as HoldingRow;
    const sumOf = (pick: (r: HoldingRow) => string | undefined): Decimal | undefined =>
      rows.every((r) => pick(r) !== undefined) ? rows.reduce((acc, r) => acc.plus(pick(r) as string), dec(0)) : undefined;
    const quantity = sumOf((r) => r.quantity);
    const cost = sumOf((r) => r.costBasis);
    return {
      asset: first.asset,
      buckets: resolveBuckets(first),
      holderTypes: [...new Set(rows.map((r) => r.holderType))],
      accountIds: rows.map((r) => r.accountId),
      ...(quantity ? { quantity } : {}),
      ...(cost ? { costBasis: Money.of(cost) } : {}),
      grossValue: Money.of(sumOf((r) => r.grossValue) as Decimal),
      netValue: Money.of(sumOf((r) => r.netValue) as Decimal),
    };
  });
}

function summarizeAccounts(holdings: readonly HoldingRow[], newest: string): AccountSnapshotInfo[] {
  const byAccount = new Map<string, AccountSnapshotInfo>();
  for (const h of holdings) {
    const prev = byAccount.get(h.accountId);
    byAccount.set(h.accountId, {
      accountId: h.accountId,
      label: h.accountLabel,
      institution: h.institution,
      holderType: h.holderType,
      asOfDate: h.asOfDate,
      grossValue: (prev?.grossValue ?? Money.zero()).plus(Money.of(h.grossValue)),
      lagDays: Math.round((Date.parse(newest) - Date.parse(h.asOfDate)) / 86_400_000),
    });
  }
  return [...byAccount.values()].sort((a, b) => b.grossValue.compare(a.grossValue));
}

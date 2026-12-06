import { and, eq, ilike, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import type {
  AssetFactsRepository, ClassificationRepository, CommitSummary, HoldingRow, NormalizedAsset, NormalizedStatement, PortfolioReadRepository,
  PortfolioWriteRepository,
} from '../../../../application/portfolio/index.js';
import type { Asset, AssetType } from '../../../../domain/asset/index.js';
import type { AllocationDimension, BucketRef } from '../../../../domain/classification/index.js';
import { currency } from '../../../../domain/shared/index.js';
import type { Db } from '../client.js';
import {
  accounts, allocationBuckets, assetClassifications, assetFixedIncome, assets, currentPositions,
  institutions, positions, statementImports, transactions,
} from '../schema/index.js';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

interface AssetMetadata {
  readonly sourceCategory?: string;
  readonly exposureCurrency?: string;
  readonly paper?: string;
}

export class DrizzlePortfolioRepository
  implements PortfolioWriteRepository, PortfolioReadRepository, ClassificationRepository, AssetFactsRepository {
  constructor(private readonly db: Db) {}

  // ───────────────────────── Escrita ─────────────────────────

  async commit(st: NormalizedStatement): Promise<CommitSummary> {
    return this.db.transaction(async (tx) => {
      const institutionId = await upsertInstitution(tx, st.institution.name, st.institution.cnpj);
      const accountId = await findOrCreateAccount(tx, st, institutionId);
      const systemBuckets = await tx
        .select({ id: allocationBuckets.id, dimension: allocationBuckets.dimension, code: allocationBuckets.code })
        .from(allocationBuckets)
        .where(isNull(allocationBuckets.userId));
      const bucketId = new Map(systemBuckets.map((b) => [`${b.dimension}:${b.code}`, b.id]));

      let assetsCreated = 0;
      const assetIds = new Map<string, string>();
      for (const na of st.assets) {
        const existing = await findAsset(tx, na);
        const id = existing ?? (await insertAsset(tx, na));
        if (!existing) assetsCreated++;
        else await refreshAsset(tx, id, na);
        assetIds.set(na.identityKey, id);
        // Classificação padrão (user_id null). Não sobrescreve: só preenche dimensões ainda vazias.
        const rows = Object.entries(na.classification).flatMap(([dimension, code]) => {
          const bucket = bucketId.get(`${dimension}:${code}`);
          return bucket ? [{ assetId: id, bucketId: bucket, dimension: dimension as AllocationDimension, userId: null }] : [];
        });
        if (rows.length > 0) await tx.insert(assetClassifications).values(rows).onConflictDoNothing();
      }

      // A foto da conta na data é substituída por inteiro (reimportação corrige, não duplica).
      const replaced = await tx
        .delete(positions)
        .where(and(eq(positions.accountId, accountId), eq(positions.asOfDate, st.asOfDate), eq(positions.source, 'REPORTED')))
        .returning({ id: positions.id });
      if (st.positions.length > 0) {
        await tx.insert(positions).values(
          st.positions.map((p) => ({
            userId: st.userId,
            accountId,
            assetId: assetIds.get(p.identityKey) as string,
            asOfDate: st.asOfDate,
            source: 'REPORTED' as const,
            importId: st.importId,
            quantity: p.quantity ?? null,
            avgCost: p.avgCost ?? null,
            costBasis: p.costBasis ?? null,
            marketPrice: p.marketPrice ?? null,
            grossValue: p.grossValue,
            taxEstimate: p.taxEstimate,
            netValue: p.netValue,
            currency: p.currency,
            pricingMethod: p.pricingMethod ?? null,
            curveGrossValue: p.curveGrossValue ?? null,
            curveNetValue: p.curveNetValue ?? null,
          })),
        );
      }

      const inserted = st.transactions.length === 0 ? [] : await tx
        .insert(transactions)
        .values(
          st.transactions.map((t) => ({
            userId: st.userId,
            accountId,
            assetId: t.identityKey ? (assetIds.get(t.identityKey) ?? null) : null,
            importId: st.importId,
            type: t.type,
            tradeDate: t.tradeDate,
            settlementDate: t.settlementDate ?? null,
            quantity: t.quantity ?? null,
            unitPrice: t.unitPrice ?? null,
            grossAmount: t.grossAmount,
            fees: t.fees,
            taxes: t.taxes,
            netAmount: t.netAmount,
            currency: t.currency,
            dedupeKey: t.dedupeKey,
          })),
        )
        .onConflictDoNothing()
        .returning({ id: transactions.id });

      await tx.update(statementImports).set({ status: 'COMMITTED', accountId }).where(eq(statementImports.id, st.importId));

      return {
        accountId,
        assetsCreated,
        assetsReused: st.assets.length - assetsCreated,
        positionsWritten: st.positions.length,
        positionsReplaced: replaced.length,
        transactionsInserted: inserted.length,
        transactionsSkipped: st.transactions.length - inserted.length,
      };
    });
  }

  // ───────────────────────── Leitura ─────────────────────────

  async currentHoldings(userId: string): Promise<HoldingRow[]> {
    const rows = await this.db
      .select({
        p: {
          asOfDate: currentPositions.asOfDate,
          quantity: currentPositions.quantity,
          costBasis: currentPositions.costBasis,
          grossValue: currentPositions.grossValue,
          taxEstimate: currentPositions.taxEstimate,
          netValue: currentPositions.netValue,
          currency: currentPositions.currency,
        },
        a: accounts,
        i: institutions,
        s: assets,
        f: assetFixedIncome,
      })
      .from(currentPositions)
      .innerJoin(accounts, eq(accounts.id, currentPositions.accountId))
      .innerJoin(institutions, eq(institutions.id, accounts.institutionId))
      .innerJoin(assets, eq(assets.id, currentPositions.assetId))
      .leftJoin(assetFixedIncome, eq(assetFixedIncome.assetId, assets.id))
      .where(eq(currentPositions.userId, userId));
    if (rows.length === 0) return [];

    const classifications = await this.db
      .select({ c: assetClassifications, b: allocationBuckets })
      .from(assetClassifications)
      .innerJoin(allocationBuckets, eq(allocationBuckets.id, assetClassifications.bucketId))
      .where(and(
        inArray(assetClassifications.assetId, [...new Set(rows.map((r) => r.s.id))]),
        or(isNull(assetClassifications.userId), eq(assetClassifications.userId, userId)),
      ));
    // Override do usuário (user_id preenchido) prevalece sobre o padrão do sistema.
    const bucketsByAsset = new Map<string, Partial<Record<AllocationDimension, BucketRef & { own: boolean }>>>();
    for (const { c, b } of classifications) {
      const current = bucketsByAsset.get(c.assetId) ?? {};
      const own = c.userId !== null;
      if (!current[c.dimension] || (own && !current[c.dimension]?.own)) current[c.dimension] = { ...toBucket(b), own };
      bucketsByAsset.set(c.assetId, current);
    }

    return rows.map(({ p, a, i, s, f }) => ({
      accountId: a.id,
      accountLabel: a.label,
      holderType: a.holderType,
      institution: i.name,
      asOfDate: p.asOfDate,
      asset: toAsset(s, f),
      buckets: Object.fromEntries(
        Object.entries(bucketsByAsset.get(s.id) ?? {}).map(([d, { own: _own, ...bucket }]) => [d, bucket]),
      ),
      ...(p.quantity !== null ? { quantity: p.quantity } : {}),
      ...(p.costBasis !== null ? { costBasis: p.costBasis } : {}),
      grossValue: p.grossValue,
      taxEstimate: p.taxEstimate,
      netValue: p.netValue,
      currency: p.currency,
    }));
  }

  async buckets(userId: string, dimension: AllocationDimension): Promise<BucketRef[]> {
    const rows = await this.db
      .select()
      .from(allocationBuckets)
      .where(and(eq(allocationBuckets.dimension, dimension), or(isNull(allocationBuckets.userId), eq(allocationBuckets.userId, userId))));
    // Bucket do usuário com o mesmo código substitui o do sistema.
    const byCode = new Map<string, (typeof rows)[number]>();
    for (const r of rows.sort((x, y) => Number(x.userId !== null) - Number(y.userId !== null))) byCode.set(r.code, r);
    return [...byCode.values()].sort((x, y) => x.sortOrder - y.sortOrder).map(toBucket);
  }

  // ───────────────────────── Classificação ─────────────────────────

  async allAssets(): Promise<Asset[]> {
    const rows = await this.db.select({ s: assets, f: assetFixedIncome }).from(assets).leftJoin(assetFixedIncome, eq(assetFixedIncome.assetId, assets.id));
    return rows.map(({ s, f }) => toAsset(s, f));
  }

  async replaceDefaultClassifications(assetId: string, entries: readonly { dimension: AllocationDimension; bucketCode: string }[]): Promise<void> {
    await this.db.transaction(async (tx) => {
      const system = await tx.select().from(allocationBuckets).where(isNull(allocationBuckets.userId));
      const byKey = new Map(system.map((b) => [`${b.dimension}:${b.code}`, b.id]));
      await tx.delete(assetClassifications).where(and(eq(assetClassifications.assetId, assetId), isNull(assetClassifications.userId)));
      const rows = entries.flatMap((e) => {
        const bucketId = byKey.get(`${e.dimension}:${e.bucketCode}`);
        return bucketId ? [{ assetId, bucketId, dimension: e.dimension, userId: null }] : [];
      });
      if (rows.length > 0) await tx.insert(assetClassifications).values(rows);
    });
  }

  async findHeldAssets(userId: string, query: string): Promise<Asset[]> {
    const q = query.trim();
    const rows = await this.db
      .selectDistinct({ s: assets, f: assetFixedIncome })
      .from(currentPositions)
      .innerJoin(assets, eq(assets.id, currentPositions.assetId))
      .leftJoin(assetFixedIncome, eq(assetFixedIncome.assetId, assets.id))
      .where(and(
        eq(currentPositions.userId, userId),
        or(sql`upper(${assets.ticker}) = ${q.toUpperCase()}`, ilike(assets.name, `%${q.replace(/[\\%_]/g, '\\$&')}%`)),
      ));
    return rows.map(({ s, f }) => toAsset(s, f));
  }

  // ───────────────────────── Fatos do ativo ─────────────────────────

  async findAssetIdByKey(identityKey: string): Promise<string | undefined> {
    const [row] = await this.db.select({ id: assets.id }).from(assets).where(eq(assets.identityKey, identityKey));
    return row?.id;
  }

  async setLiquidityDays(assetId: string, days: number | null): Promise<void> {
    await this.db.update(assets).set({ liquidityDays: days }).where(eq(assets.id, assetId));
  }

  async setTaxExempt(assetId: string, exempt: boolean | null): Promise<void> {
    const updated = await this.db
      .update(assetFixedIncome)
      .set({ taxExempt: exempt })
      .where(eq(assetFixedIncome.assetId, assetId))
      .returning({ id: assetFixedIncome.assetId });
    if (updated.length === 0) throw new Error('ativo não é de renda fixa');
  }

  async setUserClassification(userId: string, assetId: string, dimension: AllocationDimension, bucket: BucketRef | null): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.delete(assetClassifications).where(and(
        eq(assetClassifications.assetId, assetId),
        eq(assetClassifications.dimension, dimension),
        eq(assetClassifications.userId, userId),
      ));
      if (bucket) await tx.insert(assetClassifications).values({ assetId, bucketId: bucket.id, dimension, userId });
    });
  }
}

// ───────────────────────── helpers ─────────────────────────

async function upsertInstitution(tx: Tx, name: string, cnpj?: string): Promise<string> {
  const kind = /cripto|crypto|exchange|bitcoin/i.test(name) ? 'EXCHANGE' : /banco|bank/i.test(name) ? 'BANK' : 'BROKER';
  await tx.insert(institutions).values({ name, kind, cnpj: cnpj ?? null }).onConflictDoNothing();
  const [row] = await tx.select({ id: institutions.id }).from(institutions).where(eq(institutions.name, name));
  return (row as { id: string }).id;
}

async function findOrCreateAccount(tx: Tx, st: NormalizedStatement, institutionId: string): Promise<string> {
  const ref = st.account.ref ?? null;
  const [existing] = await tx
    .select({ id: accounts.id })
    .from(accounts)
    .where(and(
      eq(accounts.userId, st.userId),
      eq(accounts.institutionId, institutionId),
      eq(accounts.holderType, st.account.holderType),
      ref === null ? isNull(accounts.accountRef) : eq(accounts.accountRef, ref),
    ));
  if (existing) return existing.id;
  const [created] = await tx
    .insert(accounts)
    .values({ userId: st.userId, institutionId, holderType: st.account.holderType, label: st.account.label, accountRef: ref })
    .returning({ id: accounts.id });
  return (created as { id: string }).id;
}

/** Identidade > ISIN > ticker: um ativo criado antes com outra chave (ex.: só ticker) é reaproveitado. */
async function findAsset(tx: Tx, na: NormalizedAsset): Promise<string | undefined> {
  const [byKey] = await tx.select({ id: assets.id }).from(assets).where(eq(assets.identityKey, na.identityKey));
  if (byKey) return byKey.id;
  if (na.asset.isin) {
    const [byIsin] = await tx.select({ id: assets.id }).from(assets).where(eq(assets.isin, na.asset.isin));
    if (byIsin) return byIsin.id;
  }
  if (na.asset.ticker && na.asset.type !== 'FIXED_INCOME') {
    const [byTicker] = await tx
      .select({ id: assets.id })
      .from(assets)
      .where(and(eq(assets.ticker, na.asset.ticker), ne(assets.assetType, 'FIXED_INCOME')));
    if (byTicker) return byTicker.id;
  }
  return undefined;
}

async function insertAsset(tx: Tx, na: NormalizedAsset): Promise<string> {
  const a = na.asset;
  const metadata: AssetMetadata = {
    ...(a.sourceCategory ? { sourceCategory: a.sourceCategory } : {}),
    ...(a.exposureCurrency ? { exposureCurrency: a.exposureCurrency } : {}),
    ...(a.fixedIncome?.paper ? { paper: a.fixedIncome.paper } : {}),
  };
  const [row] = await tx
    .insert(assets)
    .values({
      identityKey: na.identityKey,
      assetType: a.type,
      name: a.name,
      currency: a.currency,
      ticker: a.ticker ?? null,
      isin: a.isin ?? null,
      cnpj: a.cnpj ?? null,
      liquidityDays: a.liquidityDays ?? null,
      metadata,
    })
    .returning({ id: assets.id });
  const id = (row as { id: string }).id;
  const fi = a.fixedIncome;
  if (fi) {
    await tx.insert(assetFixedIncome).values({
      assetId: id,
      issuer: fi.issuer ?? null,
      indexer: fi.indexer ?? null,
      rateType: fi.rateType ?? null,
      rate: fi.rate ?? null,
      issueDate: fi.issueDate ?? null,
      maturityDate: fi.maturityDate ?? null,
      graceDate: fi.graceDate ?? null,
      taxExempt: fi.taxExempt ?? null,
      fgcCovered: fi.fgcCovered,
    });
  }
  return id;
}

/**
 * Ativo já cadastrado visto de novo num extrato: completa o que ainda é desconhecido, sem
 * sobrescrever fatos já registrados (nem decisões do usuário, como isenção ou prazo).
 * Renda fixa tem identidade por instituição, então a categoria do extrato também é atualizada
 * (ex.: "Pós-fixado" do relatório do Inter, evidência do indexador).
 */
async function refreshAsset(tx: Tx, id: string, na: NormalizedAsset): Promise<void> {
  const a = na.asset;
  const fi = a.fixedIncome;
  const isFixedIncome = a.type === 'FIXED_INCOME' || a.type === 'TREASURY';
  const metadataPatch: AssetMetadata = isFixedIncome
    ? { ...(a.sourceCategory ? { sourceCategory: a.sourceCategory } : {}), ...(fi?.paper ? { paper: fi.paper } : {}) }
    : {};
  await tx
    .update(assets)
    .set({
      liquidityDays: sql`coalesce(${assets.liquidityDays}, ${a.liquidityDays ?? null}::integer)`,
      metadata: sql`${assets.metadata} || ${JSON.stringify(metadataPatch)}::jsonb`,
    })
    .where(eq(assets.id, id));
  if (!fi) return;
  const [current] = await tx.select({ id: assetFixedIncome.assetId }).from(assetFixedIncome).where(eq(assetFixedIncome.assetId, id));
  if (!current) {
    await tx.insert(assetFixedIncome).values({
      assetId: id, issuer: fi.issuer ?? null, indexer: fi.indexer ?? null, rateType: fi.rateType ?? null, rate: fi.rate ?? null,
      issueDate: fi.issueDate ?? null, maturityDate: fi.maturityDate ?? null, graceDate: fi.graceDate ?? null,
      taxExempt: fi.taxExempt ?? null, fgcCovered: fi.fgcCovered,
    });
    return;
  }
  await tx
    .update(assetFixedIncome)
    .set({
      issuer: sql`coalesce(${assetFixedIncome.issuer}, ${fi.issuer ?? null})`,
      indexer: sql`coalesce(${assetFixedIncome.indexer}, ${fi.indexer ?? null}::fi_indexer)`,
      rateType: sql`coalesce(${assetFixedIncome.rateType}, ${fi.rateType ?? null}::fi_rate_type)`,
      rate: sql`coalesce(${assetFixedIncome.rate}, ${fi.rate ?? null}::numeric)`,
      issueDate: sql`coalesce(${assetFixedIncome.issueDate}, ${fi.issueDate ?? null}::date)`,
      maturityDate: sql`coalesce(${assetFixedIncome.maturityDate}, ${fi.maturityDate ?? null}::date)`,
      graceDate: sql`coalesce(${assetFixedIncome.graceDate}, ${fi.graceDate ?? null}::date)`,
      taxExempt: sql`coalesce(${assetFixedIncome.taxExempt}, ${fi.taxExempt ?? null}::boolean)`,
    })
    .where(eq(assetFixedIncome.assetId, id));
}

function toAsset(s: typeof assets.$inferSelect, f: typeof assetFixedIncome.$inferSelect | null): Asset {
  const meta = (s.metadata ?? {}) as AssetMetadata;
  return {
    id: s.id,
    identityKey: s.identityKey,
    type: s.assetType as AssetType,
    name: s.name,
    currency: currency(s.currency),
    ...(s.ticker ? { ticker: s.ticker } : {}),
    ...(s.isin ? { isin: s.isin } : {}),
    ...(s.cnpj ? { cnpj: s.cnpj } : {}),
    ...(s.liquidityDays !== null ? { liquidityDays: s.liquidityDays } : {}),
    ...(meta.exposureCurrency ? { exposureCurrency: currency(meta.exposureCurrency) } : {}),
    ...(meta.sourceCategory ? { sourceCategory: meta.sourceCategory } : {}),
    ...(f
      ? {
          fixedIncome: {
            ...(meta.paper ? { paper: meta.paper } : {}),
            ...(f.issuer ? { issuer: f.issuer } : {}),
            ...(f.indexer ? { indexer: f.indexer } : {}),
            ...(f.rateType ? { rateType: f.rateType } : {}),
            ...(f.rate ? { rate: f.rate } : {}),
            ...(f.issueDate ? { issueDate: f.issueDate } : {}),
            ...(f.maturityDate ? { maturityDate: f.maturityDate } : {}),
            ...(f.graceDate ? { graceDate: f.graceDate } : {}),
            ...(f.taxExempt !== null ? { taxExempt: f.taxExempt } : {}),
            fgcCovered: f.fgcCovered,
          },
        }
      : {}),
  };
}

function toBucket(b: typeof allocationBuckets.$inferSelect): BucketRef {
  return {
    id: b.id,
    dimension: b.dimension,
    code: b.code,
    name: b.name,
    ...(b.parentId ? { parentId: b.parentId } : {}),
  };
}

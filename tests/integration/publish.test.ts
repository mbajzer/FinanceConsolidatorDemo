import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ParsedStatementSchema, toSourceFile } from '../../src/application/ingestion/index.js';
import type { FundRegistry } from '../../src/application/portfolio/index.js';
import {
  ClassificationService, CommitImportUseCase, ConsolidatePortfolioUseCase, PendingItemsService, PublishPortfolioUseCase,
  UNCLASSIFIED_CODE,
} from '../../src/application/portfolio/index.js';
import { dec, sum } from '../../src/domain/shared/index.js';
import { BtgVisao360Parser } from '../../src/infrastructure/parsers/btg/BtgVisao360Parser.js';
import { DaycovalConsolidatedParser } from '../../src/infrastructure/parsers/daycoval/DaycovalConsolidatedParser.js';
import { type DbHandle, createDb } from '../../src/infrastructure/persistence/drizzle/client.js';
import { ensureLocalUser } from '../../src/infrastructure/persistence/drizzle/localUser.js';
import { DrizzlePortfolioRepository } from '../../src/infrastructure/persistence/drizzle/repositories/DrizzlePortfolioRepository.js';
import { DrizzleReadModelRepository } from '../../src/infrastructure/persistence/drizzle/repositories/DrizzleReadModelRepository.js';
import { DrizzleStatementImportRepository } from '../../src/infrastructure/persistence/drizzle/repositories/DrizzleStatementImportRepository.js';
import {
  portfolioAllocations, portfolioHoldings, portfolioPending, portfolioPositions, portfolioSummary,
} from '../../src/infrastructure/persistence/drizzle/schema/index.js';
import { btgStatement } from '../fixtures/btg.js';
import { daycovalStatement } from '../fixtures/daycoval.js';

/** Cadastro de fundos falso: o FMP da fixture tem D+5 com confiança ALTA. */
const funds: FundRegistry = {
  byCnpj: () => undefined,
  bestMatchByName: (name) =>
    /FMP/.test(name)
      ? { fund: { cnpj: '1', name: 'FUNDO EXEMPLO FMP', redemptionDays: 5 }, coverage: 1, similarity: 1, confidence: 'ALTA' }
      : undefined,
};

let handle: DbHandle;
let userId: string;
let publish: PublishPortfolioUseCase;
let pending: PendingItemsService;

beforeEach(async () => {
  handle = createDb({ pgliteDir: 'memory://' });
  await handle.migrate();
  userId = await ensureLocalUser(handle.db);
  const imports = new DrizzleStatementImportRepository(handle.db);
  const portfolio = new DrizzlePortfolioRepository(handle.db);
  const commit = new CommitImportUseCase(imports, portfolio);
  const consolidate = new ConsolidatePortfolioUseCase(portfolio);
  const classification = new ClassificationService(portfolio);
  pending = new PendingItemsService(consolidate, classification, portfolio, funds);
  publish = new PublishPortfolioUseCase(consolidate, pending, new DrizzleReadModelRepository(handle.db));

  for (const [i, parsed] of [new DaycovalConsolidatedParser().parse(daycovalStatement()), new BtgVisao360Parser().parse(btgStatement())].entries()) {
    const record = await imports.create({ userId, file: toSourceFile(`f${i}.pdf`, new TextEncoder().encode(String(i))) });
    await imports.markParsed(record.id, { parsed: ParsedStatementSchema.parse(parsed), status: 'PARSED' });
    expect((await commit.execute({ userId, importId: record.id })).outcome).toBe('COMMITTED');
  }
}, 60_000);

afterEach(async () => {
  await handle?.close();
});

describe('read model publicado para o frontend', () => {
  it('resumo, posições e alocações fecham com o total; não classificados viram linha própria', async () => {
    const model = await publish.execute(userId);
    // Daycoval 37.740 + BTG 10.500 + caixa BTG 100 = 48.340
    expect(model.summary).toMatchObject({ totalGross: '48340', cash: '100', accountsCount: 2 });

    const [summary] = await handle.db.select().from(portfolioSummary).where(eq(portfolioSummary.userId, userId));
    expect(summary?.totalGross).toBe('48340.00');
    const positions = await handle.db.select().from(portfolioPositions).where(eq(portfolioPositions.userId, userId));
    expect(positions).toHaveLength(summary?.positionsCount as number);
    expect(sum(positions.map((p) => dec(p.weightPct))).toDecimalPlaces(2).toString()).toBe('100');

    const allocations = await handle.db.select().from(portfolioAllocations).where(eq(portfolioAllocations.userId, userId));
    for (const dimension of ['ASSET_CLASS', 'STRATEGY', 'RF_INDEXER', 'GEOGRAPHY', 'LIQUIDITY', 'CURRENCY'] as const) {
      const rows = allocations.filter((a) => a.dimension === dimension && a.scope === 'TOTAL');
      expect(sum(rows.map((r) => dec(r.grossValue))).toString(), dimension).toBe('48340');
      // Daycoval e BTG são PF: o escopo PF fecha no mesmo total (não há PJ nesta carteira).
      const pf = allocations.filter((a) => a.dimension === dimension && a.scope === 'PF');
      expect(sum(pf.map((r) => dec(r.grossValue))).toString(), `${dimension}/PF`).toBe('48340');
    }
    const holdings = await handle.db.select().from(portfolioHoldings).where(eq(portfolioHoldings.userId, userId));
    expect(holdings).toHaveLength(positions.length);
    expect(holdings.every((h) => h.holderType === 'PF')).toBe(true);
    const cdb = holdings.find((h) => h.name.startsWith('CDB BANCO EXEMPLO S/A · 110%'));
    expect(cdb).toMatchObject({ grossValue: '12000.00', netValue: '11650.00', costBasis: '10000.00', maturityDate: '2027-02-01' });
    expect((cdb?.buckets as Record<string, { code: string; id: string }>).RF_INDEXER).toMatchObject({ code: 'POS_FIXADO', id: expect.any(String) });
    const liquidityUnclassified = allocations.find((a) => a.dimension === 'LIQUIDITY' && a.bucketCode === UNCLASSIFIED_CODE && a.scope === 'TOTAL');
    expect(liquidityUnclassified?.bucketName).toBe('Prazo não informado');
  });

  it('pendências: sugestão com fonte/confiança; aplicar decisões reduz a lista e republica', async () => {
    const before = await publish.execute(userId);
    const fmp = before.pending.find((p) => p.assetLabel === 'FUNDO EXEMPLO FMP' && p.kind === 'PRAZO_RESGATE');
    expect(fmp).toMatchObject({ suggestion: '5', confidence: 'ALTA' });
    const debentures = before.pending.filter((p) => p.kind === 'ISENCAO_IR');
    expect(debentures).toHaveLength(2); // BTG não informa a isenção

    const result = await pending.apply(userId, [
      { assetId: fmp!.assetId, kind: 'PRAZO_RESGATE', value: 'D+5' },
      // Pela chave natural (portável entre bancos), como no CSV.
      ...debentures.map((d) => ({ assetKey: d.assetKey as string, kind: 'ISENCAO_IR' as const, value: 'S' })),
      { assetId: fmp!.assetId, kind: 'CLASSIFICACAO', dimension: 'ASSET_CLASS', value: 'XYZ' },
    ]);
    expect(result.applied).toBe(3);
    expect(result.errors).toEqual([expect.stringMatching(/Bucket "XYZ" não existe/)]);

    const after = await publish.execute(userId);
    expect(after.summary.pendingCount).toBe(before.summary.pendingCount - 3);
    const fmpRow = after.positions.find((p) => p.name === 'FUNDO EXEMPLO FMP');
    expect(fmpRow).toMatchObject({ liquidityDays: 5, buckets: { LIQUIDITY: { code: 'D2_D30' } } });
    expect(after.positions.filter((p) => p.name.startsWith('DEB')).every((p) => p.taxExempt === true)).toBe(true);
    const stored = await handle.db.select().from(portfolioPending).where(eq(portfolioPending.userId, userId));
    expect(stored).toHaveLength(after.summary.pendingCount);
  });

  it('taxonomia sincronizada inclui o bucket multi-indexador da renda fixa', async () => {
    const { allocationBuckets } = await import('../../src/infrastructure/persistence/drizzle/schema/index.js');
    const rows = await handle.db.select().from(allocationBuckets).where(eq(allocationBuckets.dimension, 'RF_INDEXER'));
    expect(rows.map((r) => r.code).sort()).toEqual(['FORA_RF', 'INFLACAO', 'MULTI_INDEXADOR', 'POS_FIXADO', 'PREFIXADO']);
  });

  it('valida decisões inválidas sem aplicar', async () => {
    const { pending: items } = await publish.execute(userId);
    const fund = items.find((p) => p.kind === 'PRAZO_RESGATE')!;
    const result = await pending.apply(userId, [
      { assetId: fund.assetId, kind: 'PRAZO_RESGATE', value: 'trinta' },
      { assetId: fund.assetId, kind: 'ISENCAO_IR', value: 'talvez' },
    ]);
    expect(result).toEqual({ applied: 0, errors: [expect.stringMatching(/prazo "trinta" inválido/), expect.stringMatching(/isenção "talvez" inválida/)] });
  });
});

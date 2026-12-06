import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ParsedStatementSchema, type ParsedStatement, toSourceFile } from '../../src/application/ingestion/index.js';
import {
  ClassificationService, CommitImportUseCase, ConsolidatePortfolioUseCase, PendingItemsService, PublishPortfolioUseCase,
} from '../../src/application/portfolio/index.js';
import { RecommendationService } from '../../src/application/recommendation/index.js';
import { MultiDimensionalAllocator } from '../../src/domain/recommendation/index.js';
import { Money } from '../../src/domain/shared/index.js';
import { parseCsv } from '../../src/infrastructure/extraction/CsvExtractor.js';
import { BtgVisao360Parser } from '../../src/infrastructure/parsers/btg/BtgVisao360Parser.js';
import { InterFixedIncomePositionParser } from '../../src/infrastructure/parsers/inter/InterFixedIncomePositionParser.js';
import { type DbHandle, createDb } from '../../src/infrastructure/persistence/drizzle/client.js';
import { ensureLocalUser } from '../../src/infrastructure/persistence/drizzle/localUser.js';
import { DrizzleGoalRepository } from '../../src/infrastructure/persistence/drizzle/repositories/DrizzleGoalRepository.js';
import { DrizzlePortfolioRepository } from '../../src/infrastructure/persistence/drizzle/repositories/DrizzlePortfolioRepository.js';
import { DrizzleReadModelRepository } from '../../src/infrastructure/persistence/drizzle/repositories/DrizzleReadModelRepository.js';
import { DrizzleStatementImportRepository } from '../../src/infrastructure/persistence/drizzle/repositories/DrizzleStatementImportRepository.js';
import { allocationBuckets, goalTargetAllocations, goals, portfolioHoldings } from '../../src/infrastructure/persistence/drizzle/schema/index.js';
import { type SimulationInput, SimulationError, simulate } from '../../src/interfaces/edge/simulate.js';
import { parseGoalCsv, renderGoalCsv } from '../../src/interfaces/cli/goalCsv.js';
import { btgStatement } from '../fixtures/btg.js';
import { interPjStatement } from '../fixtures/inter-pj.js';

let handle: DbHandle;
let userId: string;
let service: RecommendationService;
let goalsRepo: DrizzleGoalRepository;

beforeEach(async () => {
  handle = createDb({ pgliteDir: 'memory://' });
  await handle.migrate();
  userId = await ensureLocalUser(handle.db);
  const imports = new DrizzleStatementImportRepository(handle.db);
  const portfolio = new DrizzlePortfolioRepository(handle.db);
  const consolidate = new ConsolidatePortfolioUseCase(portfolio);
  const classification = new ClassificationService(portfolio);
  goalsRepo = new DrizzleGoalRepository(handle.db);
  service = new RecommendationService(consolidate, goalsRepo, new MultiDimensionalAllocator());
  const statements: ParsedStatement[] = [
    new BtgVisao360Parser().parse(btgStatement()),
    { ...new InterFixedIncomePositionParser().parse(interPjStatement()), warnings: [] },
  ];
  for (const [i, parsed] of statements.entries()) {
    const record = await imports.create({ userId, file: toSourceFile(`f${i}.pdf`, new TextEncoder().encode(String(i))) });
    await imports.markParsed(record.id, { parsed: ParsedStatementSchema.parse(parsed), status: 'PARSED' });
    await new CommitImportUseCase(imports, portfolio).execute({ userId, importId: record.id });
  }
  await classification.refreshDefaults();
  const noFunds = { byCnpj: () => undefined, bestMatchByName: () => undefined };
  const pending = new PendingItemsService(consolidate, classification, portfolio, noFunds);
  await new PublishPortfolioUseCase(consolidate, pending, new DrizzleReadModelRepository(handle.db)).execute(userId);

  const csv = renderGoalCsv({
    holderType: 'PF', name: 'Paridade', bandPct: '5', minOrderAmount: '100', allowLossSales: false,
    lockedTypes: ['PENSION'], lockedNames: ['FMP'],
    rows: [
      ['RF_INDEXER', 'POS_FIXADO', '10'], ['RF_INDEXER', 'PREFIXADO', '10'], ['RF_INDEXER', 'INFLACAO', '30'], ['RF_INDEXER', 'FORA_RF', '50'],
      ['STRATEGY', 'LIQUIDEZ', '10'], ['STRATEGY', 'RENDA_PASSIVA', '20'], ['STRATEGY', 'CRESCIMENTO', '40'], ['STRATEGY', 'PROTECAO', '30'],
    ].map(([dimension, code, t]) => ({ dimension: dimension as 'RF_INDEXER', code: code as string, name: code as string, currentPct: '0', targetPct: t as string })),
  });
  await goalsRepo.saveGoal(userId, parseGoalCsv(parseCsv(csv.replace(/^﻿/, ''), ';')));
}, 60_000);

afterEach(async () => {
  await handle?.close();
});

/** Mesmo formato que a função SQL get_simulation_input devolve (numéricos como texto). */
async function simulationInput(holder: 'PF' | 'PJ'): Promise<SimulationInput> {
  const holdings = await handle.db.select().from(portfolioHoldings).where(and(eq(portfolioHoldings.userId, userId), eq(portfolioHoldings.holderType, holder)));
  const [goal] = await handle.db.select().from(goals).where(and(eq(goals.userId, userId), eq(goals.holderType, holder), eq(goals.isActive, true)));
  const targets = goal
    ? await handle.db.select({ t: goalTargetAllocations, b: allocationBuckets }).from(goalTargetAllocations)
      .innerJoin(allocationBuckets, eq(allocationBuckets.id, goalTargetAllocations.bucketId)).where(eq(goalTargetAllocations.goalId, goal.id))
    : [];
  return {
    holdings: holdings.map((h) => ({
      asset_id: h.assetId, holder_type: h.holderType, as_of_date: h.asOfDate, name: h.name, ticker: h.ticker,
      asset_type: h.assetType, quantity: h.quantity, cost_basis: h.costBasis, gross_value: h.grossValue, net_value: h.netValue,
      liquidity_days: h.liquidityDays, issue_date: h.issueDate, maturity_date: h.maturityDate, tax_exempt: h.taxExempt,
      buckets: h.buckets as SimulationInput['holdings'][number]['buckets'],
    })),
    goal: goal
      ? { id: goal.id, name: goal.name, rebalance_band_pct: goal.rebalanceBandPct, min_order_amount: goal.minOrderAmount, constraints: goal.constraints as never }
      : null,
    targets: targets.map(({ t, b }) => ({
      dimension: t.dimension, bucket_id: b.id, bucket_code: b.code, bucket_name: b.name, target_pct: t.targetPct, min_pct: t.minPct, max_pct: t.maxPct,
    })),
  };
}

describe('simulate (núcleo da Edge Function)', () => {
  it('aporte: mesmo plano do CLI a partir do read model', async () => {
    const edge = simulate(await simulationInput('PF'), { holderType: 'PF', kind: 'CONTRIBUTION', amount: '5.000,00' });
    const { plan } = await service.contribution(userId, 'PF', Money.of(5000));
    expect(edge.orders.map((o) => [o.side, o.label, o.amount])).toEqual(plan.orders.map((o) => [o.side, o.cell.label, o.amount.amount.toFixed(2)]));
    expect(edge).toMatchObject({ kind: 'CONTRIBUTION', holderType: 'PF', goalName: 'Paridade', contribution: '5000.00', totalBought: '5000.00' });
    expect(edge.allocation.map((a) => a.dimension).sort()).toEqual(['RF_INDEXER', 'STRATEGY']);
  });

  it('rebalanceamento: mesmo plano do CLI, com vendas detalhadas e IR', async () => {
    const edge = simulate(await simulationInput('PF'), { holderType: 'PF', kind: 'REBALANCE', mode: 'FULL' });
    const { plan } = await service.rebalance(userId, 'PF', 'FULL');
    expect(edge.orders.map((o) => [o.side, o.label, o.amount])).toEqual(plan.orders.map((o) => [o.side, o.cell.label, o.amount.amount.toFixed(2)]));
    expect(edge.estimatedTax).toBe(plan.estimatedTax.amount.toFixed(2));
    expect(edge.orders.filter((o) => o.side === 'SELL').every((o) => o.sells.length > 0)).toBe(true);
    expect(Math.abs(Number(edge.netCashFlow))).toBeLessThanOrEqual(1);
  });

  it('erros tratáveis: objetivo ausente, carteira vazia, pedido inválido', async () => {
    await expect(simulationInput('PJ').then((i) => simulate(i, { holderType: 'PJ', kind: 'CONTRIBUTION', amount: 1000 })))
      .rejects.toMatchObject({ code: 'GOAL_NOT_DEFINED' });
    const pf = await simulationInput('PF');
    expect(() => simulate({ ...pf, holdings: [] }, { holderType: 'PF', kind: 'REBALANCE' })).toThrow(SimulationError);
    expect(() => simulate(pf, { holderType: 'XX', kind: 'REBALANCE' })).toThrow(/PF ou PJ/);
    expect(() => simulate(pf, { holderType: 'PF', kind: 'CONTRIBUTION', amount: '-10' })).toThrow(/inválido/);
    expect(() => simulate(pf, { holderType: 'PF', kind: 'CONTRIBUTION' })).toThrow(/Informe o valor/);
  });
});

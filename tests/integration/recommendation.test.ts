import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ParsedStatementSchema, type ParsedStatement, toSourceFile } from '../../src/application/ingestion/index.js';
import { ClassificationService, CommitImportUseCase, ConsolidatePortfolioUseCase } from '../../src/application/portfolio/index.js';
import { GoalNotDefinedError, RecommendationService } from '../../src/application/recommendation/index.js';
import { MultiDimensionalAllocator } from '../../src/domain/recommendation/index.js';
import { Money } from '../../src/domain/shared/index.js';
import { parseCsv } from '../../src/infrastructure/extraction/CsvExtractor.js';
import { BtgVisao360Parser } from '../../src/infrastructure/parsers/btg/BtgVisao360Parser.js';
import { InterFixedIncomePositionParser } from '../../src/infrastructure/parsers/inter/InterFixedIncomePositionParser.js';
import { type DbHandle, createDb } from '../../src/infrastructure/persistence/drizzle/client.js';
import { ensureLocalUser } from '../../src/infrastructure/persistence/drizzle/localUser.js';
import { DrizzleGoalRepository } from '../../src/infrastructure/persistence/drizzle/repositories/DrizzleGoalRepository.js';
import { DrizzlePortfolioRepository } from '../../src/infrastructure/persistence/drizzle/repositories/DrizzlePortfolioRepository.js';
import { DrizzleStatementImportRepository } from '../../src/infrastructure/persistence/drizzle/repositories/DrizzleStatementImportRepository.js';
import { parseGoalCsv, renderGoalCsv } from '../../src/interfaces/cli/goalCsv.js';
import { btgStatement } from '../fixtures/btg.js';
import { interPjStatement } from '../fixtures/inter-pj.js';

let handle: DbHandle;
let userId: string;
let goals: DrizzleGoalRepository;
let service: RecommendationService;

beforeEach(async () => {
  handle = createDb({ pgliteDir: 'memory://' });
  await handle.migrate();
  userId = await ensureLocalUser(handle.db);
  const imports = new DrizzleStatementImportRepository(handle.db);
  const portfolio = new DrizzlePortfolioRepository(handle.db);
  const commit = new CommitImportUseCase(imports, portfolio);
  const consolidate = new ConsolidatePortfolioUseCase(portfolio);
  goals = new DrizzleGoalRepository(handle.db);
  service = new RecommendationService(consolidate, goals, new MultiDimensionalAllocator());

  // PF: BTG (10.500 em posições + 100 de caixa). PJ: Inter PJ (21.600).
  const statements: ParsedStatement[] = [
    new BtgVisao360Parser().parse(btgStatement()),
    { ...new InterFixedIncomePositionParser().parse(interPjStatement()), warnings: [] },
  ];
  for (const [i, parsed] of statements.entries()) {
    const record = await imports.create({ userId, file: toSourceFile(`f${i}.pdf`, new TextEncoder().encode(String(i))) });
    await imports.markParsed(record.id, { parsed: ParsedStatementSchema.parse(parsed), status: 'PARSED' });
    await commit.execute({ userId, importId: record.id });
  }
  await new ClassificationService(portfolio).refreshDefaults();
}, 60_000);

afterEach(async () => {
  await handle?.close();
});

/** Objetivo PF via o mesmo CSV que o usuário edita (render → parse). */
function pfGoalCsv(targets: Record<string, string>) {
  const csv = renderGoalCsv({
    holderType: 'PF', name: 'Teste', bandPct: '5', minOrderAmount: '100', allowLossSales: false,
    lockedTypes: ['PENSION', 'CRYPTO'], lockedNames: ['FMP', 'FGTS'],
    rows: Object.entries(targets).map(([key, t]) => {
      const [dimension, code] = key.split(':') as ['RF_INDEXER' | 'STRATEGY', string];
      return { dimension, code, name: code, currentPct: '0', targetPct: t };
    }),
  });
  return parseGoalCsv(parseCsv(csv.replace(/^﻿/, ''), ';'));
}

const PF_TARGETS = {
  'RF_INDEXER:POS_FIXADO': '10', 'RF_INDEXER:PREFIXADO': '10', 'RF_INDEXER:INFLACAO': '30', 'RF_INDEXER:FORA_RF': '50',
  'STRATEGY:LIQUIDEZ': '10', 'STRATEGY:RENDA_PASSIVA': '20', 'STRATEGY:CRESCIMENTO': '40', 'STRATEGY:PROTECAO': '30',
};

describe('objetivo por carteira', () => {
  it('CSV → banco → domínio: alvos, banda, ordem mínima e travas', async () => {
    const goal = await goals.saveGoal(userId, pfGoalCsv(PF_TARGETS));
    expect(goal).toMatchObject({ holderType: 'PF', allowLossSales: false, locks: { assetTypes: ['PENSION', 'CRYPTO'], namePatterns: ['FMP', 'FGTS'] } });
    expect(goal.minOrderAmount.amount.toString()).toBe('100');
    expect([...goal.targets.keys()].sort()).toEqual(['RF_INDEXER', 'STRATEGY']);
    expect(goal.targets.get('RF_INDEXER')?.bandFor(goal.targets.get('RF_INDEXER')!.entries[0]!.bucket.id).max.toString()).toBe('15');
  });

  it('rejeita dimensão que não soma 100% com mensagem clara (nada é gravado)', async () => {
    await expect(goals.saveGoal(userId, pfGoalCsv({ ...PF_TARGETS, 'STRATEGY:PROTECAO': '20' }))).rejects.toThrow(/STRATEGY somam 90.0000%/);
    expect(await goals.activeGoal(userId, 'PF')).toBeUndefined();
  });

  it('salvar de novo substitui o objetivo ativo (o anterior fica como histórico)', async () => {
    await goals.saveGoal(userId, pfGoalCsv(PF_TARGETS));
    const updated = await goals.saveGoal(userId, pfGoalCsv({ ...PF_TARGETS, 'STRATEGY:PROTECAO': '20', 'STRATEGY:CRESCIMENTO': '50' }));
    expect(updated.targets.get('STRATEGY')?.entries.find((e) => e.bucket.code === 'CRESCIMENTO')?.target.points.toString()).toBe('50');
  });
});

describe('motores sobre a carteira gravada', () => {
  it('sem objetivo: erro orientando a criar', async () => {
    await expect(service.contribution(userId, 'PF', Money.of(1000))).rejects.toBeInstanceOf(GoalNotDefinedError);
  });

  it('aporte: só compras, soma exata, e só com ativos da carteira PF (PJ separada)', async () => {
    await goals.saveGoal(userId, pfGoalCsv(PF_TARGETS));
    const { plan } = await service.contribution(userId, 'PF', Money.of(5000));
    expect(plan.orders.every((o) => o.side === 'BUY')).toBe(true);
    expect(Money.sum(plan.orders.map((o) => o.amount)).amount.toFixed(2)).toBe('5000.00');
    expect(plan.total.amount.toString()).toBe('15600'); // 10.600 PF + 5.000 (PJ fora)
    const candidates = plan.orders.flatMap((o) => o.buyCandidates ?? []).map((c) => c.name);
    expect(candidates.some((n) => /CDB LIQUIDEZ DIARIA PJ/.test(n))).toBe(false);
  });

  it('rebalanceamento: autofinanciado e com IR estimado nas vendas', async () => {
    await goals.saveGoal(userId, pfGoalCsv(PF_TARGETS));
    const { plan } = await service.rebalance(userId, 'PF', 'FULL');
    expect(plan.orders.length).toBeGreaterThan(0);
    expect(plan.netCashFlow.amount.abs().lte(1)).toBe(true);
    for (const o of plan.orders.filter((x) => x.side === 'SELL')) {
      expect(Money.sum((o.sells ?? []).map((s) => s.amount)).amount.toFixed(2)).toBe(o.amount.amount.toFixed(2));
    }
  });

  it('carteira PJ exige objetivo próprio', async () => {
    await goals.saveGoal(userId, pfGoalCsv(PF_TARGETS));
    await expect(service.rebalance(userId, 'PJ', 'BAND_ONLY')).rejects.toThrow(/Carteira PJ sem objetivo/);
  });
});

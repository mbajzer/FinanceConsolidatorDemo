import { and, eq, isNull, or } from 'drizzle-orm';
import type { GoalDefinition, GoalRepository } from '../../../../application/recommendation/index.js';
import type { AssetType } from '../../../../domain/asset/index.js';
import type { AllocationDimension, BucketRef } from '../../../../domain/classification/index.js';
import { type Goal, TargetAllocation, type TargetEntry } from '../../../../domain/goal/index.js';
import type { HolderType } from '../../../../domain/portfolio/index.js';
import { DomainError, Money, Percentage } from '../../../../domain/shared/index.js';
import type { Db } from '../client.js';
import { allocationBuckets, goalTargetAllocations, goals } from '../schema/index.js';

interface StoredConstraints {
  readonly lockedAssetTypes?: readonly AssetType[];
  readonly lockedNamePatterns?: readonly string[];
  readonly allowLossSales?: boolean;
}

export class DrizzleGoalRepository implements GoalRepository {
  constructor(private readonly db: Db) {}

  async activeGoal(userId: string, holderType: HolderType): Promise<Goal | undefined> {
    const [g] = await this.db
      .select()
      .from(goals)
      .where(and(eq(goals.userId, userId), eq(goals.holderType, holderType), eq(goals.isActive, true)));
    if (!g) return undefined;
    const rows = await this.db
      .select({ t: goalTargetAllocations, b: allocationBuckets })
      .from(goalTargetAllocations)
      .innerJoin(allocationBuckets, eq(allocationBuckets.id, goalTargetAllocations.bucketId))
      .where(eq(goalTargetAllocations.goalId, g.id));

    const band = Percentage.of(g.rebalanceBandPct);
    const byDim = new Map<AllocationDimension, TargetEntry[]>();
    for (const { t, b } of rows) {
      const list = byDim.get(t.dimension) ?? [];
      list.push({
        bucket: toBucket(b),
        target: Percentage.of(t.targetPct),
        ...(t.minPct !== null ? { min: Percentage.of(t.minPct) } : {}),
        ...(t.maxPct !== null ? { max: Percentage.of(t.maxPct) } : {}),
      });
      byDim.set(t.dimension, list);
    }
    const c = (g.constraints ?? {}) as StoredConstraints;
    return {
      id: g.id,
      userId: g.userId,
      holderType: g.holderType,
      name: g.name,
      ...(g.targetAmount ? { targetAmount: Money.of(g.targetAmount) } : {}),
      ...(g.targetDate ? { targetDate: g.targetDate } : {}),
      liquidity: { horizonDays: g.liquidityHorizonDays, ...(g.minLiquidityAmount ? { minAmount: Money.of(g.minLiquidityAmount) } : {}) },
      rebalanceBand: band,
      minOrderAmount: Money.of(g.minOrderAmount),
      locks: { assetTypes: c.lockedAssetTypes ?? [], namePatterns: c.lockedNamePatterns ?? [] },
      allowLossSales: c.allowLossSales ?? false,
      targets: new Map([...byDim.entries()].map(([d, entries]) => [d, TargetAllocation.create(d, entries, band)])),
    };
  }

  async saveGoal(userId: string, def: GoalDefinition): Promise<Goal> {
    const dims = [...new Set(def.targets.map((t) => t.dimension))];
    const buckets = await this.db
      .select()
      .from(allocationBuckets)
      .where(or(isNull(allocationBuckets.userId), eq(allocationBuckets.userId, userId)));
    const bucketFor = (dimension: AllocationDimension, code: string): BucketRef => {
      const candidates = buckets.filter((b) => b.dimension === dimension && b.code.toUpperCase() === code.toUpperCase());
      const own = candidates.find((b) => b.userId !== null) ?? candidates[0];
      if (!own) {
        const options = buckets.filter((b) => b.dimension === dimension).map((b) => b.code).join(', ');
        throw new DomainError('UNKNOWN_BUCKET', `Bucket "${code}" não existe em ${dimension}. Opções: ${options}`);
      }
      return toBucket(own);
    };

    // Valida no domínio ANTES de gravar: mensagens claras (soma ≠ 100, banda inválida...).
    const band = Percentage.of(def.bandPct);
    for (const d of dims) {
      TargetAllocation.create(
        d,
        def.targets.filter((t) => t.dimension === d).map((t) => ({
          bucket: bucketFor(d, t.bucketCode),
          target: Percentage.of(t.targetPct),
          ...(t.minPct ? { min: Percentage.of(t.minPct) } : {}),
          ...(t.maxPct ? { max: Percentage.of(t.maxPct) } : {}),
        })),
        band,
      );
    }

    const constraints: StoredConstraints = {
      lockedAssetTypes: [...def.locks.assetTypes],
      lockedNamePatterns: [...def.locks.namePatterns],
      allowLossSales: def.allowLossSales,
    };
    await this.db.transaction(async (tx) => {
      await tx
        .update(goals)
        .set({ isActive: false })
        .where(and(eq(goals.userId, userId), eq(goals.holderType, def.holderType), eq(goals.isActive, true)));
      const [goal] = await tx
        .insert(goals)
        .values({
          userId,
          holderType: def.holderType,
          name: def.name,
          rebalanceBandPct: def.bandPct,
          minOrderAmount: def.minOrderAmount,
          constraints,
        })
        .returning({ id: goals.id });
      const goalId = (goal as { id: string }).id;
      // Linhas com alvo 0 também são gravadas: "este bucket deve ser zerado" é um alvo.
      if (def.targets.length > 0) {
        await tx.insert(goalTargetAllocations).values(
          def.targets.map((t) => ({
            goalId,
            dimension: t.dimension,
            bucketId: bucketFor(t.dimension, t.bucketCode).id,
            targetPct: t.targetPct,
            minPct: t.minPct ?? null,
            maxPct: t.maxPct ?? null,
          })),
        );
      }
    });
    return (await this.activeGoal(userId, def.holderType)) as Goal;
  }
}

function toBucket(b: typeof allocationBuckets.$inferSelect): BucketRef {
  return { id: b.id, dimension: b.dimension, code: b.code, name: b.name, ...(b.parentId ? { parentId: b.parentId } : {}) };
}

import { and, eq, isNull } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type DbHandle, createDb } from '../../src/infrastructure/persistence/drizzle/client.js';
import { allocationBuckets, goalTargetAllocations, goals, users } from '../../src/infrastructure/persistence/drizzle/schema/index.js';

let handle: DbHandle;
let goalId: string;
const bucketIds: Record<string, string> = {};

beforeAll(async () => {
  handle = createDb({ pgliteDir: 'memory://' });
  await handle.migrate();
  const { db } = handle;
  const [user] = await db.insert(users).values({ name: 'Teste' }).returning();
  const [goal] = await db.insert(goals).values({ userId: user!.id, name: 'Independência financeira' }).returning();
  goalId = goal!.id;
  const seeded = await db.select().from(allocationBuckets).where(isNull(allocationBuckets.userId));
  for (const b of seeded) bucketIds[`${b.dimension}:${b.code}`] = b.id;
}, 60_000);

afterAll(async () => {
  await handle?.close();
});

const target = (code: string, targetPct: string, dimension: 'ASSET_CLASS' | 'STRATEGY' = 'ASSET_CLASS') => ({
  goalId,
  dimension,
  bucketId: bucketIds[`${dimension}:${code}`]!,
  targetPct,
});

describe('schema / migrations', () => {
  it('semeia a taxonomia padrão do sistema', () => {
    expect(bucketIds['ASSET_CLASS:TESOURO']).toBeDefined();
    expect(bucketIds['STRATEGY:RENDA_PASSIVA']).toBeDefined();
    expect(bucketIds['GEOGRAPHY:GLOBAL']).toBeDefined();
  });

  it('aceita target allocation que soma 100% (validado no COMMIT)', async () => {
    await handle.db.transaction(async (tx) => {
      await tx.insert(goalTargetAllocations).values(target('RF_BANCARIA', '50'));
      // Neste ponto a soma é 50% — permitido, pois o trigger é DEFERRED.
      await tx.insert(goalTargetAllocations).values([target('ACOES_BR', '30'), target('FII', '20')]);
    });
    const rows = await handle.db
      .select()
      .from(goalTargetAllocations)
      .where(and(eq(goalTargetAllocations.goalId, goalId), eq(goalTargetAllocations.dimension, 'ASSET_CLASS')));
    expect(rows).toHaveLength(3);
  });

  it('rejeita no COMMIT uma dimensão que não soma 100%', async () => {
    await expect(
      handle.db.transaction(async (tx) => {
        await tx.insert(goalTargetAllocations).values([target('LIQUIDEZ', '40', 'STRATEGY'), target('CRESCIMENTO', '40', 'STRATEGY')]);
      }),
    ).rejects.toThrow();
  });

  it('rejeita bucket de dimensão diferente da linha (FK composta)', async () => {
    await expect(
      handle.db.insert(goalTargetAllocations).values({
        goalId,
        dimension: 'STRATEGY',
        bucketId: bucketIds['ASSET_CLASS:CRIPTO']!,
        targetPct: '100',
      }),
    ).rejects.toThrow();
  });

  it('permite só um objetivo ativo por usuário (MVP)', async () => {
    const [goal] = await handle.db.select().from(goals).where(eq(goals.id, goalId));
    await expect(handle.db.insert(goals).values({ userId: goal!.userId, name: 'Outro' })).rejects.toThrow();
  });
});

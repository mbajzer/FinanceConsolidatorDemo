import { sql } from 'drizzle-orm';
import { SYSTEM_TAXONOMY } from '../../../domain/classification/index.js';
import type { Db } from './client.js';
import { allocationBuckets } from './schema/index.js';

/**
 * Sincroniza os buckets padrão (user_id nulo) com a taxonomia definida em código: insere os
 * novos e atualiza nome/ordem dos existentes. Idempotente; nunca remove (pode haver
 * classificações e alvos apontando para buckets antigos).
 *
 * Roda FORA da transação das migrations: um valor novo de enum (ex.: RF_INDEXER) não pode ser
 * usado na mesma transação em que foi criado.
 */
export async function syncSystemTaxonomy(db: Db): Promise<void> {
  await db
    .insert(allocationBuckets)
    .values(SYSTEM_TAXONOMY.map((b) => ({ userId: null, dimension: b.dimension, code: b.code, name: b.name, sortOrder: b.sortOrder })))
    .onConflictDoUpdate({
      target: [allocationBuckets.userId, allocationBuckets.dimension, allocationBuckets.code],
      set: { name: sql`excluded.name`, sortOrder: sql`excluded.sort_order` },
    });
}

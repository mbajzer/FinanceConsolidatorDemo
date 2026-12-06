import { mkdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import { drizzle as drizzlePostgres } from 'drizzle-orm/postgres-js';
import { migrate as migratePostgres } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import * as schema from './schema/index.js';
import { syncSystemTaxonomy } from './systemTaxonomy.js';

export const MIGRATIONS_FOLDER = 'db/migrations';
const DEFAULT_PGLITE_DIR = 'data/pglite';

/** Tipo comum aos drivers (PGlite e postgres-js): repositórios não dependem do driver. */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

export interface DbHandle {
  readonly db: Db;
  migrate(): Promise<void>;
  close(): Promise<void>;
}

export interface DbOptions {
  /** postgres://... (Supabase/Postgres). Ausente = PGlite embarcado. */
  readonly url?: string | undefined;
  /** Diretório do PGlite; 'memory://' para bancos efêmeros (testes). */
  readonly pgliteDir?: string;
}

/**
 * Sem DATABASE_URL usa PGlite (Postgres em WASM, zero setup e gratuito). Com URL usa
 * postgres-js — o mesmo schema e as mesmas migrations rodam no Supabase.
 */
export function createDb(options: DbOptions = {}): DbHandle {
  if (options.url) {
    const client = postgres(options.url, { max: 5 });
    const db = drizzlePostgres(client, { schema });
    return {
      db,
      migrate: async () => {
        await migratePostgres(db, { migrationsFolder: MIGRATIONS_FOLDER });
        await syncSystemTaxonomy(db);
      },
      close: () => client.end(),
    };
  }

  const dir = options.pgliteDir ?? DEFAULT_PGLITE_DIR;
  if (!dir.startsWith('memory://')) mkdirSync(dir, { recursive: true });
  const client = new PGlite(dir);
  const db = drizzlePglite(client, { schema });
  return {
    db,
    migrate: async () => {
      await migratePglite(db, { migrationsFolder: MIGRATIONS_FOLDER });
      await syncSystemTaxonomy(db);
    },
    close: () => client.close(),
  };
}

export function createDbFromEnv(): DbHandle {
  try {
    process.loadEnvFile();
  } catch {
    // .env é opcional
  }
  return createDb({ url: process.env.DATABASE_URL || undefined });
}

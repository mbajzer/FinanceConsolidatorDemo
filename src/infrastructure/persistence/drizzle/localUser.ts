import { asc, eq } from 'drizzle-orm';
import type { Db } from './client.js';
import { users } from './schema/index.js';

/**
 * Usuário dono da carteira para as CLIs (MVP de usuário único).
 *  - ANALISTAFIN_USER_ID definido: usa esse usuário (precisa existir).
 *  - Senão: o primeiro usuário cadastrado.
 *  - Banco vazio: no PGlite local cria um; no Supabase o usuário nasce do cadastro no app
 *    (Supabase Auth → trigger cria public.users), então orienta a criar a conta primeiro.
 */
export async function ensureLocalUser(db: Db, name = process.env.ANALISTAFIN_USER_NAME ?? 'Usuário local'): Promise<string> {
  const configured = process.env.ANALISTAFIN_USER_ID;
  if (configured) {
    const [row] = await db.select({ id: users.id }).from(users).where(eq(users.id, configured));
    if (!row) throw new Error(`ANALISTAFIN_USER_ID=${configured} não existe em public.users`);
    return row.id;
  }
  const [existing] = await db.select({ id: users.id }).from(users).orderBy(asc(users.createdAt)).limit(1);
  if (existing) return existing.id;
  try {
    const [created] = await db.insert(users).values({ name }).returning({ id: users.id });
    return (created as { id: string }).id;
  } catch (err) {
    if (/users_id_auth_users_fk|null value in column "id"/.test(String((err as Error)?.message ?? err) + String((err as { cause?: Error })?.cause?.message ?? ''))) {
      throw new Error('Nenhum usuário no Supabase: crie sua conta no app (ou em Authentication > Users) antes de importar.');
    }
    throw err;
  }
}

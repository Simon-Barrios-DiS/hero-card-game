import { sql } from 'drizzle-orm';
import type { Database } from '../db';
import type { Context } from 'hono';
import type { AppEnv } from '../types';
import { intVar } from '../env';
import { ApiError } from './errors';

type Queryable = Pick<Database, 'execute'>;

function bcryptCost(c: Context<AppEnv>): number {
  return Math.min(14, Math.max(10, intVar(c.env.AUTH_BCRYPT_COST, 12)));
}

function firstRow<T>(result: unknown): T | undefined {
  return (result as { rows?: T[] }).rows?.[0];
}

/**
 * bcrypt en Postgres (pgcrypto). Sale del CPU del Worker: el plan gratuito de
 * Cloudflare solo permite 10 ms por petición y un KDF decente no cabe ahí.
 */
export async function hashPassword(
  c: Context<AppEnv>,
  db: Queryable,
  password: string,
): Promise<string> {
  const result = await db.execute(sql`
    select crypt(${password}, gen_salt('bf', ${bcryptCost(c)})) as hash
  `);
  const row = firstRow<{ hash: string | null }>(result);
  if (!row?.hash) {
    throw new ApiError(500, 'hash_failed', 'No se pudo proteger la contraseña.');
  }
  return row.hash;
}

export async function verifyPassword(
  db: Queryable,
  password: string,
  storedHash: string,
): Promise<boolean> {
  const result = await db.execute(sql`
    select crypt(${password}, ${storedHash}) = ${storedHash} as ok
  `);
  return firstRow<{ ok: boolean }>(result)?.ok === true;
}

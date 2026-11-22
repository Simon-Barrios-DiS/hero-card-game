import { sql } from 'drizzle-orm';
import type { Database } from '../db';
import { ApiError } from './errors';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
}

/**
 * Ventana fija atómica en Postgres. Sirve para frenar fuerza bruta y abuso de
 * endpoints sensibles sin depender de bindings adicionales.
 */
export async function consumeRateLimit(
  db: Database,
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<RateLimitResult> {
  const cutoff = new Date(Date.now() - windowSeconds * 1000);
  const result = await db.execute(sql`
    insert into rate_limits (key, window_start, count)
    values (${key}, now(), 1)
    on conflict (key) do update set
      count = case
        when rate_limits.window_start < ${cutoff} then 1
        else rate_limits.count + 1
      end,
      window_start = case
        when rate_limits.window_start < ${cutoff} then now()
        else rate_limits.window_start
      end
    returning count
  `);

  const rows = (result as unknown as { rows?: { count: number | string }[] }).rows ?? [];
  const count = Number(rows[0]?.count ?? 1);
  return { allowed: count <= limit, remaining: Math.max(0, limit - count) };
}

export async function enforceRateLimit(
  db: Database,
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<void> {
  const result = await consumeRateLimit(db, key, limit, windowSeconds);
  if (!result.allowed) {
    throw new ApiError(
      429,
      'rate_limited',
      'Demasiados intentos. Espera un momento e inténtalo de nuevo.',
    );
  }
}

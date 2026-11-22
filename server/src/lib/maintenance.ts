import { lt } from 'drizzle-orm';
import type { Database } from '../db';
import { rateLimits, sessions } from '../db/schema';

/** Borra sesiones caducadas y ventanas de rate limit antiguas. */
export async function runMaintenance(db: Database): Promise<void> {
  const now = new Date();
  const rateCutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  await Promise.all([
    db.delete(sessions).where(lt(sessions.expiresAt, now)),
    db.delete(rateLimits).where(lt(rateLimits.windowStart, rateCutoff)),
  ]);
}

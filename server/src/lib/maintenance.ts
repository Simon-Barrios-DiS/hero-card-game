import { and, isNull, lt } from 'drizzle-orm';
import type { Database } from '../db';
import { authTokens, emailOutbox, rateLimits, sessions, users } from '../db/schema';

/** Borra cuentas beta inactivas, sesiones/códigos y ventanas antiguas. */
export async function runMaintenance(db: Database): Promise<void> {
  const now = new Date();
  const accountCutoff = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const rateCutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const outboxCutoff = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
  await Promise.all([
    // Solo se purgan cuentas beta sin correo verificado. Una cuenta con
    // email verificado es permanente aunque esté inactiva.
    // El cascade borra sesiones, colección, mazos, partidas y ledger.
    db
      .delete(users)
      .where(
        and(
          lt(users.lastSeenAt, accountCutoff),
          isNull(users.emailVerifiedAt),
        ),
      ),
    db.delete(sessions).where(lt(sessions.expiresAt, now)),
    db.delete(authTokens).where(lt(authTokens.expiresAt, now)),
    db.delete(rateLimits).where(lt(rateLimits.windowStart, rateCutoff)),
    db.delete(emailOutbox).where(lt(emailOutbox.createdAt, outboxCutoff)),
  ]);
}

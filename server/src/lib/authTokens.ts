import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import type { Database } from '../db';
import { authTokens } from '../db/schema';
import { codeMatches, generateEmailCode, hashEmailCode } from './emailCodes';

export type AuthTokenType = 'verify_email' | 'reset_password' | 'change_email';

const TTL_MINUTES: Record<AuthTokenType, number> = {
  verify_email: 15,
  reset_password: 30,
  change_email: 30,
};

const MAX_ATTEMPTS = 5;

export async function createAuthToken(
  db: Database,
  options: {
    userId: string;
    type: AuthTokenType;
    pepper: string;
    metadata?: Record<string, unknown>;
  },
): Promise<string> {
  const code = generateEmailCode();
  const tokenHash = await hashEmailCode(code, options.pepper);

  await db
    .update(authTokens)
    .set({ usedAt: new Date() })
    .where(
      and(
        eq(authTokens.userId, options.userId),
        eq(authTokens.type, options.type),
        isNull(authTokens.usedAt),
      ),
    );

  await db.insert(authTokens).values({
    userId: options.userId,
    type: options.type,
    tokenHash,
    expiresAt: new Date(
      Date.now() + TTL_MINUTES[options.type] * 60 * 1000,
    ),
    metadata: options.metadata ?? {},
  });

  return code;
}

export type ConsumeTokenResult =
  | { ok: true; metadata: Record<string, unknown> }
  | { ok: false; reason: 'missing' | 'attempts' | 'invalid' };

export async function consumeAuthToken(
  db: Database,
  options: {
    userId: string;
    type: AuthTokenType;
    code: string;
    pepper: string;
  },
): Promise<ConsumeTokenResult> {
  const rows = await db
    .select()
    .from(authTokens)
    .where(
      and(
        eq(authTokens.userId, options.userId),
        eq(authTokens.type, options.type),
        isNull(authTokens.usedAt),
        gt(authTokens.expiresAt, new Date()),
      ),
    )
    .orderBy(desc(authTokens.createdAt))
    .limit(1);

  const token = rows[0];
  if (!token) return { ok: false, reason: 'missing' };
  if (token.attempts >= MAX_ATTEMPTS) return { ok: false, reason: 'attempts' };

  const candidate = await hashEmailCode(options.code, options.pepper);
  if (!codeMatches(candidate, token.tokenHash)) {
    await db
      .update(authTokens)
      .set({ attempts: sql`${authTokens.attempts} + 1` })
      .where(eq(authTokens.id, token.id));
    return { ok: false, reason: 'invalid' };
  }

  const consumed = await db
    .update(authTokens)
    .set({ usedAt: new Date() })
    .where(and(eq(authTokens.id, token.id), isNull(authTokens.usedAt)))
    .returning({ id: authTokens.id });

  if (!consumed[0]) return { ok: false, reason: 'invalid' };

  return { ok: true, metadata: token.metadata };
}

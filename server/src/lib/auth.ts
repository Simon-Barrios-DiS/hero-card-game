import { and, asc, eq, gt, lt } from 'drizzle-orm';
import type { Context, MiddlewareHandler } from 'hono';
import type { Database } from '../db';
import { deckCards, decks, sessions, userHeroes, users } from '../db/schema';
import { intVar } from '../env';
import type { AppEnv, UserSnapshot } from '../types';
import { randomToken, sha256Hex } from './crypto';
import { unauthorized } from './errors';

export interface IssuedSession {
  token: string;
  expiresAt: Date;
}

export async function issueSession(
  c: Context<AppEnv>,
  userId: string,
): Promise<IssuedSession> {
  const db = c.get('db');
  const ttlDays = intVar(c.env.SESSION_TTL_DAYS, 30);
  const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);
  const token = randomToken(32);
  const tokenHash = await sha256Hex(token);

  await db.insert(sessions).values({
    userId,
    tokenHash,
    expiresAt,
    userAgent: c.req.header('user-agent')?.slice(0, 300) ?? null,
    ipHash: await clientIpHash(c),
  });

  // Limpieza oportunista de sesiones caducadas; no bloquea la respuesta.
  try {
    c.executionCtx.waitUntil(
      db
        .delete(sessions)
        .where(and(eq(sessions.userId, userId), lt(sessions.expiresAt, new Date())))
        .then(() => undefined)
        .catch(() => undefined),
    );
  } catch {
    // Fuera de Workers no hay executionCtx.
  }

  return { token, expiresAt };
}

export async function clientIpHash(c: Context<AppEnv>): Promise<string> {
  const forwarded = c.req.header('x-forwarded-for')?.split(',')[0]?.trim();
  const ip = c.req.header('cf-connecting-ip') ?? forwarded ?? 'unknown';
  return sha256Hex(`ip:${ip}`);
}

export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const header = c.req.header('Authorization') ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match?.[1]) throw unauthorized();

  const tokenHash = await sha256Hex(match[1].trim());
  const db = c.get('db');

  const rows = await db
    .select({ session: sessions, user: users })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(
      and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, new Date())),
    )
    .limit(1);

  const row = rows[0];
  if (!row) throw unauthorized();

  c.set('user', row.user);
  c.set('sessionId', row.session.id);
  c.set('tokenHash', tokenHash);

  try {
    const now = new Date();
    const work: Promise<unknown>[] = [
      db
        .update(sessions)
        .set({ lastUsedAt: now })
        .where(eq(sessions.id, row.session.id)),
    ];

    // Mantener viva la cuenta beta con actividad, sin escribir en cada request.
    if (now.getTime() - row.user.lastSeenAt.getTime() > 60 * 60 * 1000) {
      work.push(
        db
          .update(users)
          .set({ lastSeenAt: now })
          .where(eq(users.id, row.user.id)),
      );
    }

    c.executionCtx.waitUntil(
      Promise.all(work)
        .then(() => undefined)
        .catch(() => undefined),
    );
  } catch {
    // Fuera de Workers (tests) no hay executionCtx.
  }

  await next();
};

export async function buildSnapshot(
  db: Database,
  userId: string,
): Promise<UserSnapshot | null> {
  const rows = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  const user = rows[0];
  if (!user) return null;

  const [owned, deck] = await Promise.all([
    db
      .select({ heroId: userHeroes.heroId })
      .from(userHeroes)
      .where(eq(userHeroes.userId, userId)),
    db
      .select({ heroId: deckCards.heroId, position: deckCards.position })
      .from(deckCards)
      .innerJoin(decks, eq(decks.id, deckCards.deckId))
      .where(eq(decks.userId, userId))
      .orderBy(asc(deckCards.position)),
  ]);

  return {
    id: user.id,
    username: user.username,
    email: user.email,
    emailVerified: Boolean(user.emailVerifiedAt),
    tokens: user.tokens,
    ownsAllCards: user.ownsAllCards,
    tutorial: {
      singleBought: user.tutorialSingle,
      fiveBought: user.tutorialFive,
      completed: user.tutorialSingle && user.tutorialFive,
    },
    record: {
      wins: user.recordWins,
      losses: user.recordLosses,
      draws: user.recordDraws,
      matches: user.recordMatches,
    },
    ownedHeroIds: owned.map((row) => row.heroId).sort((a, b) => a - b),
    deckIds: deck.map((row) => row.heroId),
    lastSeenAt: user.lastSeenAt.toISOString(),
    createdAt: user.createdAt.toISOString(),
  };
}

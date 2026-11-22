import { eq, inArray } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import type { Database } from '../db';
import { deckCards, decks, heroes, tokenLedger, userHeroes, users } from '../db/schema';
import { buildSnapshot, clientIpHash, issueSession, requireAuth } from '../lib/auth';
import { verifyLegacyPassword } from '../lib/crypto';
import { MAX_TOKENS, STARTING_TOKENS } from '../lib/economy';
import { hashPassword, verifyPassword } from '../lib/passwords';
import { conflict, ApiError } from '../lib/errors';
import { enforceRateLimit } from '../lib/rateLimit';
import { readJson } from '../lib/validation';
import { ok } from '../lib/errors';
import type { AppEnv, UserSnapshot } from '../types';
import { sessions } from '../db/schema';

const auth = new Hono<AppEnv>();

const USERNAME_PATTERN = /^[a-zA-Z0-9_]{3,16}$/;

const credentialsSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, 'El usuario debe tener al menos 3 caracteres.')
    .max(16, 'El usuario no puede superar 16 caracteres.')
    .regex(
      USERNAME_PATTERN,
      'El usuario debe tener 3-16 letras, números o guiones bajos.',
    ),
  password: z
    .string()
    .min(6, 'La contraseña debe tener al menos 6 caracteres.')
    .max(72, 'La contraseña no puede superar 72 caracteres.'),
});

const idList = z
  .array(z.number().int().positive())
  .max(5000, 'Demasiadas cartas.');

const importSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3)
    .max(16)
    .regex(USERNAME_PATTERN, 'El usuario debe tener 3-16 letras, números o guiones bajos.'),
  password: z.string().min(6).max(72),
  local: z.object({
    passwordSalt: z.string().min(1).max(200),
    passwordHash: z.string().min(8).max(200),
    tokens: z.number().int().min(0).max(MAX_TOKENS),
    ownsAllCards: z.boolean(),
    ownedHeroIds: idList,
    deckIds: idList.max(100),
    starterPlan: idList.max(100).optional(),
    tutorial: z
      .object({
        singleBought: z.boolean(),
        fiveBought: z.boolean(),
      })
      .optional(),
    record: z
      .object({
        wins: z.number().int().min(0).max(1_000_000),
        losses: z.number().int().min(0).max(1_000_000),
        draws: z.number().int().min(0).max(1_000_000),
        matches: z.number().int().min(0).max(1_000_000),
      })
      .optional(),
    createdAt: z.number().int().min(0).optional(),
  }),
});

function normalizeUsername(username: string): string {
  return username.trim().toLowerCase();
}

function authPayload(user: UserSnapshot, token: string, expiresAt: Date) {
  return { user, token, expiresAt: expiresAt.toISOString() };
}

async function snapshotOrThrow(db: Database, userId: string): Promise<UserSnapshot> {
  const snapshot = await buildSnapshot(db, userId);
  if (!snapshot) throw new ApiError(500, 'user_missing', 'No se pudo cargar la cuenta.');
  return snapshot;
}

auth.post('/register', async (c) => {
  const db = c.get('db');
  const ipHash = await clientIpHash(c);
  await enforceRateLimit(db, `register:${ipHash}`, 5, 60 * 60);

  const body = await readJson(c, credentialsSchema);
  const usernameKey = normalizeUsername(body.username);

  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.usernameKey, usernameKey))
    .limit(1);
  if (existing[0]) throw conflict('Ese usuario ya existe.', 'username_taken');

  const passwordHash = await hashPassword(c, db, body.password);

  const inserted = await db
    .insert(users)
    .values({
      username: body.username.trim(),
      usernameKey,
      passwordHash,
      tokens: STARTING_TOKENS,
    })
    .returning();

  const user = inserted[0];
  if (!user) throw new ApiError(500, 'user_create_failed', 'No se pudo crear la cuenta.');

  const session = await issueSession(c, user.id);
  const snapshot = await snapshotOrThrow(db, user.id);
  return ok(c, authPayload(snapshot, session.token, session.expiresAt), 201);
});

auth.post('/login', async (c) => {
  const db = c.get('db');
  const ipHash = await clientIpHash(c);
  await enforceRateLimit(db, `login:${ipHash}`, 20, 60);

  const body = await readJson(c, credentialsSchema);
  const usernameKey = normalizeUsername(body.username);
  await enforceRateLimit(db, `login-user:${usernameKey}`, 10, 15 * 60);

  const rows = await db
    .select()
    .from(users)
    .where(eq(users.usernameKey, usernameKey))
    .limit(1);
  const user = rows[0];

  const valid = user
    ? await verifyPassword(db, body.password, user.passwordHash)
    : false;
  if (!user || !valid) {
    throw new ApiError(401, 'invalid_credentials', 'Usuario o contraseña incorrectos.');
  }

  const session = await issueSession(c, user.id);
  const snapshot = await snapshotOrThrow(db, user.id);
  return ok(c, authPayload(snapshot, session.token, session.expiresAt));
});

auth.post('/logout', requireAuth, async (c) => {
  const db = c.get('db');
  await db.delete(sessions).where(eq(sessions.id, c.get('sessionId')));
  return ok(c, { loggedOut: true });
});

auth.post('/logout-all', requireAuth, async (c) => {
  const db = c.get('db');
  await db.delete(sessions).where(eq(sessions.userId, c.get('user').id));
  return ok(c, { loggedOut: true });
});

/**
 * Migración de una cuenta local de AsyncStorage. Verifica el hash FNV-1a del
 * cliente y crea la cuenta remota con PBKDF2, importando la colección.
 */
auth.post('/import-local', async (c) => {
  const db = c.get('db');
  const ipHash = await clientIpHash(c);
  await enforceRateLimit(db, `import:${ipHash}`, 5, 60 * 60);

  const body = await readJson(c, importSchema);
  const { local } = body;
  const usernameKey = normalizeUsername(body.username);

  if (!verifyLegacyPassword(body.password, local.passwordSalt, local.passwordHash)) {
    throw new ApiError(401, 'invalid_credentials', 'Usuario o contraseña incorrectos.');
  }

  const taken = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.usernameKey, usernameKey))
    .limit(1);
  if (taken[0]) throw conflict('Ese usuario ya existe.', 'username_taken');

  const allHeroIds = Array.from(
    new Set([...local.ownedHeroIds, ...local.deckIds, ...(local.starterPlan ?? [])]),
  );

  const existingHeroes = allHeroIds.length
    ? await db
        .select({ id: heroes.id })
        .from(heroes)
        .where(inArray(heroes.id, allHeroIds))
    : [];
  const validIds = new Set(existingHeroes.map((row) => Number(row.id)));

  if (local.ownedHeroIds.length > 0 && validIds.size === 0) {
    throw new ApiError(
      503,
      'catalog_not_seeded',
      'El catálogo del servidor todavía no está inicializado.',
    );
  }

  const ownedHeroIds = Array.from(new Set(local.ownedHeroIds)).filter((id) =>
    validIds.has(id),
  );
  const deckIds = Array.from(new Set(local.deckIds))
    .filter((id) => validIds.has(id) && (local.ownsAllCards || ownedHeroIds.includes(id)))
    .slice(0, 30);
  const starterPlan = Array.from(new Set(local.starterPlan ?? []))
    .filter((id) => validIds.has(id))
    .slice(0, 30);

  const passwordHash = await hashPassword(c, db, body.password);

  const userId = await db.transaction(async (tx) => {
    const inserted = await tx
      .insert(users)
      .values({
        username: body.username.trim(),
        usernameKey,
        passwordHash,
        tokens: Math.min(MAX_TOKENS, Math.max(0, Math.floor(local.tokens))),
        ownsAllCards: local.ownsAllCards,
        starterPlan,
        tutorialSingle: local.tutorial?.singleBought ?? false,
        tutorialFive: local.tutorial?.fiveBought ?? false,
        recordWins: local.record?.wins ?? 0,
        recordLosses: local.record?.losses ?? 0,
        recordDraws: local.record?.draws ?? 0,
        recordMatches: local.record?.matches ?? 0,
        createdAt: local.createdAt ? new Date(local.createdAt) : new Date(),
      })
      .returning({ id: users.id });

    const user = inserted[0];
    if (!user) throw new ApiError(500, 'user_create_failed', 'No se pudo crear la cuenta.');

    if (ownedHeroIds.length > 0) {
      for (let index = 0; index < ownedHeroIds.length; index += 500) {
        await tx.insert(userHeroes).values(
          ownedHeroIds.slice(index, index + 500).map((heroId) => ({
            userId: user.id,
            heroId,
            source: 'migration',
          })),
        );
      }
    }

    if (deckIds.length > 0) {
      const deck = await tx
        .insert(decks)
        .values({ userId: user.id })
        .returning({ id: decks.id });
      const deckId = deck[0]?.id;
      if (deckId) {
        await tx.insert(deckCards).values(
          deckIds.map((heroId, position) => ({ deckId, heroId, position })),
        );
      }
    }

    const balance = Math.min(MAX_TOKENS, Math.max(0, Math.floor(local.tokens)));
    if (balance > 0) {
      await tx.insert(tokenLedger).values({
        userId: user.id,
        delta: balance,
        reason: 'migration',
        balanceAfter: balance,
      });
    }

    return user.id;
  });

  const session = await issueSession(c, userId);
  const snapshot = await snapshotOrThrow(db, userId);
  return ok(c, authPayload(snapshot, session.token, session.expiresAt), 201);
});

export default auth;

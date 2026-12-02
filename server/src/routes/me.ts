import { and, asc, desc, eq, inArray, ne } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { applyBalanceOverride } from '../../../src/data/balanceOverrides';
import {
  deckCards,
  decks,
  heroes,
  matches,
  tokenLedger,
  userHeroes,
  users,
} from '../db/schema';
import { buildSnapshot, requireAuth } from '../lib/auth';
import { consumeAuthToken } from '../lib/authTokens';
import { validateDeck } from '../lib/economy';
import { normalizeEmail, requirePepper } from '../lib/emailCodes';
import { sendEmailCode } from '../lib/emailFlows';
import { ApiError, badRequest, conflict, notFound, ok } from '../lib/errors';
import { enforceRateLimit } from '../lib/rateLimit';
import { readJson } from '../lib/validation';
import type { AppEnv } from '../types';

const me = new Hono<AppEnv>();

me.get('/', requireAuth, async (c) => {
  const snapshot = await buildSnapshot(c.get('db'), c.get('user').id);
  if (!snapshot) throw notFound('Cuenta no encontrada.');
  return ok(c, snapshot);
});

me.get('/collection', requireAuth, async (c) => {
  const db = c.get('db');
  const userId = c.get('user').id;
  const [owned, deck] = await Promise.all([
    db
      .select({ heroId: userHeroes.heroId })
      .from(userHeroes)
      .where(eq(userHeroes.userId, userId)),
    db
      .select({ heroId: deckCards.heroId })
      .from(deckCards)
      .innerJoin(decks, eq(decks.id, deckCards.deckId))
      .where(eq(decks.userId, userId))
      .orderBy(asc(deckCards.position)),
  ]);

  return ok(c, {
    ownsAllCards: c.get('user').ownsAllCards,
    ownedHeroIds: owned.map((row) => row.heroId).sort((a, b) => a - b),
    deckIds: deck.map((row) => row.heroId),
  });
});

const deckSchema = z.object({
  heroIds: z
    .array(z.number().int().positive())
    .max(30, 'El mazo no puede tener más de 30 cartas.'),
});

me.put('/deck', requireAuth, async (c) => {
  const db = c.get('db');
  const user = c.get('user');
  const body = await readJson(c, deckSchema);
  const heroIds = Array.from(new Set(body.heroIds));

  const [catalog, owned] = await Promise.all([
    heroIds.length
      ? db
          .select({
            id: heroes.id,
            name: heroes.name,
            stats: heroes.stats,
          })
          .from(heroes)
          .where(inArray(heroes.id, heroIds))
          .then((rows) => rows.map((row) => applyBalanceOverride(row)))
      : Promise.resolve([]),
    db
      .select({ heroId: userHeroes.heroId })
      .from(userHeroes)
      .where(eq(userHeroes.userId, user.id)),
  ]);

  if (catalog.length !== heroIds.length) {
    throw badRequest('Algún héroe del mazo no existe.', 'unknown_hero');
  }

  const error = validateDeck(
    heroIds,
    new Map(catalog.map((hero) => [hero.id, hero])),
    new Set(owned.map((row) => row.heroId)),
    user.ownsAllCards,
  );
  if (error) throw badRequest(error, 'invalid_deck');

  await db.transaction(async (tx) => {
    const existing = await tx
      .select({ id: decks.id })
      .from(decks)
      .where(eq(decks.userId, user.id))
      .limit(1);

    let deckId = existing[0]?.id;
    if (deckId) {
      await tx.update(decks).set({ updatedAt: new Date() }).where(eq(decks.id, deckId));
      await tx.delete(deckCards).where(eq(deckCards.deckId, deckId));
    } else {
      const created = await tx
        .insert(decks)
        .values({ userId: user.id })
        .returning({ id: decks.id });
      deckId = created[0]?.id;
    }

    if (!deckId) throw badRequest('No se pudo guardar el mazo.');

    if (heroIds.length > 0) {
      await tx
        .insert(deckCards)
        .values(heroIds.map((heroId, position) => ({ deckId, heroId, position })));
    }
  });

  const snapshot = await buildSnapshot(db, user.id);
  if (!snapshot) throw notFound('Cuenta no encontrada.');
  return ok(c, snapshot);
});

const emailSchema = z.object({
  email: z
    .string()
    .trim()
    .max(254, 'El correo es demasiado largo.')
    .email('El correo no es válido.')
    .transform(normalizeEmail),
});

const codeSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'El código debe tener 6 dígitos.'),
});

me.post('/email', requireAuth, async (c) => {
  const db = c.get('db');
  const user = c.get('user');
  const body = await readJson(c, emailSchema);
  await enforceRateLimit(db, `email-change:${user.id}`, 3, 15 * 60);

  if (user.email === body.email && user.emailVerifiedAt) {
    return ok(c, { sent: false, delivery: 'same_email' });
  }

  const taken = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.emailKey, body.email), ne(users.id, user.id)))
    .limit(1);
  if (taken[0]) throw conflict('Ese correo ya está en uso.', 'email_taken');

  const delivery = await sendEmailCode(c, db, {
    userId: user.id,
    to: body.email,
    kind: 'change_email',
    metadata: { newEmail: body.email },
  });

  return ok(c, { sent: delivery !== 'failed', delivery });
});

me.post('/email/verify', requireAuth, async (c) => {
  const db = c.get('db');
  const user = c.get('user');
  const body = await readJson(c, codeSchema);

  const result = await consumeAuthToken(db, {
    userId: user.id,
    type: 'change_email',
    code: body.code,
    pepper: requirePepper(c.env.AUTH_CODE_PEPPER),
  });
  if (!result.ok) {
    throw new ApiError(400, 'invalid_code', 'Código incorrecto o caducado.');
  }

  const newEmail =
    typeof result.metadata.newEmail === 'string'
      ? normalizeEmail(result.metadata.newEmail)
      : '';
  if (!newEmail) {
    throw new ApiError(400, 'invalid_code', 'Código incorrecto o caducado.');
  }

  const taken = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.emailKey, newEmail), ne(users.id, user.id)))
    .limit(1);
  if (taken[0]) throw conflict('Ese correo ya está en uso.', 'email_taken');

  await db
    .update(users)
    .set({
      email: newEmail,
      emailKey: newEmail,
      emailVerifiedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(users.id, user.id));

  const snapshot = await buildSnapshot(db, user.id);
  if (!snapshot) throw notFound('Cuenta no encontrada.');
  return ok(c, snapshot);
});

me.get('/matches', requireAuth, async (c) => {
  const db = c.get('db');
  const limit = Math.min(100, Math.max(1, Number(c.req.query('limit') ?? 30) || 30));
  const rows = await db
    .select({
      id: matches.id,
      mode: matches.mode,
      result: matches.result,
      combatsWon: matches.combatsWon,
      combatsLost: matches.combatsLost,
      tokensAwarded: matches.tokensAwarded,
      createdAt: matches.createdAt,
    })
    .from(matches)
    .where(eq(matches.userId, c.get('user').id))
    .orderBy(desc(matches.createdAt))
    .limit(limit);

  return ok(c, {
    matches: rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
  });
});

me.get('/ledger', requireAuth, async (c) => {
  const db = c.get('db');
  const limit = Math.min(100, Math.max(1, Number(c.req.query('limit') ?? 50) || 50));
  const rows = await db
    .select({
      id: tokenLedger.id,
      delta: tokenLedger.delta,
      reason: tokenLedger.reason,
      refId: tokenLedger.refId,
      balanceAfter: tokenLedger.balanceAfter,
      createdAt: tokenLedger.createdAt,
    })
    .from(tokenLedger)
    .where(eq(tokenLedger.userId, c.get('user').id))
    .orderBy(desc(tokenLedger.createdAt))
    .limit(limit);

  return ok(c, {
    entries: rows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
    })),
  });
});

export default me;

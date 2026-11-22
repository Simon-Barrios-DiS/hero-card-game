import { asc, desc, eq, inArray } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { deckCards, decks, heroes, matches, tokenLedger, userHeroes } from '../db/schema';
import { buildSnapshot, requireAuth } from '../lib/auth';
import { validateDeck } from '../lib/economy';
import { badRequest, notFound, ok } from '../lib/errors';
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

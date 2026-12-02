import { and, eq, inArray } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { applyBalanceOverride } from '../../../src/data/balanceOverrides';
import type { Database } from '../db';
import {
  heroes,
  packOpenings,
  tokenLedger,
  userHeroes,
  users,
  type StoredPackCard,
} from '../db/schema';
import type { HeroRow } from '../lib/heroes';
import { requireAuth } from '../lib/auth';
import {
  CARDS_PER_PACK,
  PACK_OFFERS,
  createSecureRng,
  createStarterPlan,
  drawPacks,
  findOffer,
  nextTutorialState,
} from '../lib/economy';
import { ApiError, badRequest, notFound, ok } from '../lib/errors';
import { heroRowToApi } from '../lib/heroes';
import { readJson } from '../lib/validation';
import type { AppEnv } from '../types';

const shop = new Hono<AppEnv>();

const purchaseSchema = z.object({
  offerId: z.enum(['pack1', 'pack3', 'pack5', 'pack10']),
  idempotencyKey: z
    .string()
    .min(8)
    .max(120)
    .regex(/^[a-zA-Z0-9:_-]+$/, 'Clave de idempotencia inválida.'),
});

shop.get('/shop/offers', (c) =>
  ok(c, {
    cardsPerPack: CARDS_PER_PACK,
    offers: PACK_OFFERS,
  }),
);

type Queryable = Pick<Database, 'select'>;

async function loadHeroMap(db: Queryable, ids: readonly number[]) {
  if (ids.length === 0) return new Map<number, HeroRow>();
  const rows = await db.select().from(heroes).where(inArray(heroes.id, [...ids]));
  return new Map(rows.map((row) => [row.id, row]));
}

function serializeOpening(
  opening: typeof packOpenings.$inferSelect,
  heroRows: Map<number, HeroRow>,
) {
  const cards = opening.cards.map((card: StoredPackCard) => {
    const hero = heroRows.get(card.heroId);
    if (!hero) {
      throw new ApiError(
        500,
        'catalog_missing_card',
        'Una carta de la compra ya no está en el catálogo.',
      );
    }
    return {
      hero: heroRowToApi(hero),
      duplicate: card.duplicate,
      refund: card.refund,
    };
  });

  return {
    openingId: opening.id,
    offerId: opening.offerId,
    packs: opening.packs,
    price: opening.price,
    cards,
    newCount: opening.newCount,
    duplicateCount: opening.duplicateCount,
    refund: opening.refund,
    spent: opening.price,
    createdAt: opening.createdAt.toISOString(),
  };
}

shop.post('/shop/purchase', requireAuth, async (c) => {
  const db = c.get('db');
  const authUser = c.get('user');
  const body = await readJson(c, purchaseSchema);
  const offer = findOffer(body.offerId);
  if (!offer) throw badRequest('Ese sobre no existe.', 'offer_not_found');

  const outcome = await db.transaction(async (tx) => {
    const locked = await tx
      .select()
      .from(users)
      .where(eq(users.id, authUser.id))
      .for('update')
      .limit(1);
    const user = locked[0];
    if (!user) throw notFound('Cuenta no encontrada.');

    const replay = await tx
      .select()
      .from(packOpenings)
      .where(
        and(
          eq(packOpenings.userId, user.id),
          eq(packOpenings.idempotencyKey, body.idempotencyKey),
        ),
      )
      .limit(1);

    if (replay[0]) {
      const map = await loadHeroMap(
        tx,
        replay[0].cards.map((card) => card.heroId),
      );
      return {
        response: serializeOpening(replay[0], map),
        tokens: user.tokens,
        tutorial: {
          singleBought: user.tutorialSingle,
          fiveBought: user.tutorialFive,
          completed: user.tutorialSingle && user.tutorialFive,
        },
        replayed: true,
      };
    }

    if (user.tokens < offer.price) {
      throw new ApiError(
        402,
        'insufficient_tokens',
        'No tienes tokens suficientes para esa compra.',
      );
    }

    const tutorialCompleted = user.tutorialSingle && user.tutorialFive;
    if (!tutorialCompleted) {
      if (offer.packs !== 1 && offer.packs !== 5) {
        throw badRequest(
          'Completa el tutorial: compra 1 sobre y el pack de 5.',
          'tutorial_locked',
        );
      }
      if (offer.packs === 1 && user.tutorialSingle) {
        throw badRequest(
          'Ya compraste el sobre del tutorial. Ahora toca el pack de 5.',
          'tutorial_step',
        );
      }
      if (offer.packs === 5 && user.tutorialFive) {
        throw badRequest(
          'Ya compraste el pack de 5. Ahora toca el sobre.',
          'tutorial_step',
        );
      }
    }

    const catalog = (await tx.select().from(heroes)).map((row) =>
      applyBalanceOverride(row),
    );
    if (catalog.length < CARDS_PER_PACK) {
      throw new ApiError(
        503,
        'catalog_not_seeded',
        'El catálogo del servidor todavía no está inicializado.',
      );
    }

    const ownedRows = await tx
      .select({ heroId: userHeroes.heroId })
      .from(userHeroes)
      .where(eq(userHeroes.userId, user.id));
    const ownedIds = ownedRows.map((row) => row.heroId);

    const starterPlan =
      !user.ownsAllCards && ownedIds.length === 0 && user.starterPlan.length === 0
        ? createStarterPlan(catalog, createSecureRng())
        : user.starterPlan;

    const draw = drawPacks({
      catalog,
      packs: offer.packs,
      ownedHeroIds: ownedIds,
      ownsAllCards: user.ownsAllCards,
      starterPlan,
      rng: createSecureRng(),
    });

    const tutorial = nextTutorialState(
      user.tutorialSingle,
      user.tutorialFive,
      offer.packs,
    );
    const tokens = user.tokens - offer.price + draw.refund;

    const updated = await tx
      .update(users)
      .set({
        tokens,
        starterPlan: draw.starterPlan,
        tutorialSingle: tutorial.singleBought,
        tutorialFive: tutorial.fiveBought,
        updatedAt: new Date(),
      })
      .where(eq(users.id, user.id))
      .returning({ tokens: users.tokens });

    const newHeroIds = draw.cards
      .filter((card) => !card.duplicate)
      .map((card) => card.hero.id);

    if (newHeroIds.length > 0) {
      await tx
        .insert(userHeroes)
        .values(
          newHeroIds.map((heroId) => ({
            userId: user.id,
            heroId,
            source: 'pack',
          })),
        )
        .onConflictDoNothing();
    }

    const storedCards: StoredPackCard[] = draw.cards.map((card) => ({
      heroId: card.hero.id,
      duplicate: card.duplicate,
      refund: card.refund,
    }));

    const inserted = await tx
      .insert(packOpenings)
      .values({
        userId: user.id,
        offerId: offer.id,
        packs: offer.packs,
        price: offer.price,
        refund: draw.refund,
        newCount: draw.newCount,
        duplicateCount: draw.duplicateCount,
        cards: storedCards,
        idempotencyKey: body.idempotencyKey,
      })
      .returning();

    const opening = inserted[0];
    if (!opening) {
      throw new ApiError(500, 'opening_failed', 'No se pudo registrar la compra.');
    }

    const balance = updated[0]?.tokens ?? tokens;
    const net = draw.refund - offer.price;
    if (net !== 0) {
      await tx.insert(tokenLedger).values({
        userId: user.id,
        delta: net,
        reason: 'pack_purchase',
        refId: opening.id,
        balanceAfter: balance,
      });
    }

    return {
      response: serializeOpening(opening, new Map(catalog.map((row) => [row.id, row]))),
      tokens: balance,
      tutorial,
      replayed: false,
    };
  });

  return ok(c, {
    ...outcome.response,
    tokens: outcome.tokens,
    tutorial: outcome.tutorial,
    replayed: outcome.replayed,
  });
});

export default shop;

import { and, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { matches, tokenLedger, users } from '../db/schema';
import { requireAuth } from '../lib/auth';
import { MATCH_TARGETS, TOKENS_PER_COMBAT_WIN } from '../lib/economy';
import { badRequest, notFound, ok } from '../lib/errors';
import { enforceRateLimit } from '../lib/rateLimit';
import { readJson } from '../lib/validation';
import type { AppEnv } from '../types';

const matchRoutes = new Hono<AppEnv>();

const matchSchema = z.object({
  mode: z.enum(['classic', 'quick']),
  result: z.enum(['win', 'loss', 'draw']),
  combatsWon: z.number().int().min(0).max(10),
  combatsLost: z.number().int().min(0).max(10).optional(),
  clientMatchId: z
    .string()
    .min(8)
    .max(120)
    .regex(/^[a-zA-Z0-9:_-]+$/, 'Identificador de partida inválido.'),
});

matchRoutes.post('/matches', requireAuth, async (c) => {
  const db = c.get('db');
  const authUser = c.get('user');
  await enforceRateLimit(db, `matches:${authUser.id}`, 120, 60 * 60);

  const body = await readJson(c, matchSchema);
  const target = MATCH_TARGETS[body.mode];
  const combatsWon = Math.floor(body.combatsWon);
  const combatsLost = Math.floor(body.combatsLost ?? 0);

  if (combatsWon > target || combatsLost > target) {
    throw badRequest('Marcador de partida imposible.', 'invalid_score');
  }
  if (body.result === 'win' && combatsWon !== target) {
    throw badRequest('Una victoria debe alcanzar el objetivo de combates.', 'invalid_score');
  }
  if ((body.result === 'loss' || body.result === 'draw') && combatsWon >= target) {
    throw badRequest('Marcador de partida incoherente.', 'invalid_score');
  }

  const tokensAwarded = combatsWon * TOKENS_PER_COMBAT_WIN;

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
      .from(matches)
      .where(
        and(
          eq(matches.userId, user.id),
          eq(matches.clientMatchId, body.clientMatchId),
        ),
      )
      .limit(1);

    if (replay[0]) {
      return {
        matchId: replay[0].id,
        tokens: user.tokens,
        tokensAwarded: replay[0].tokensAwarded,
        replayed: true,
        record: {
          wins: user.recordWins,
          losses: user.recordLosses,
          draws: user.recordDraws,
          matches: user.recordMatches,
        },
      };
    }

    const tokens = user.tokens + tokensAwarded;
    const updated = await tx
      .update(users)
      .set({
        tokens,
        recordWins: user.recordWins + (body.result === 'win' ? 1 : 0),
        recordLosses: user.recordLosses + (body.result === 'loss' ? 1 : 0),
        recordDraws: user.recordDraws + (body.result === 'draw' ? 1 : 0),
        recordMatches: user.recordMatches + 1,
        updatedAt: new Date(),
      })
      .where(eq(users.id, user.id))
      .returning();

    const refreshed = updated[0];
    if (!refreshed) throw notFound('Cuenta no encontrada.');

    const inserted = await tx
      .insert(matches)
      .values({
        userId: user.id,
        mode: body.mode,
        result: body.result,
        combatsWon,
        combatsLost,
        tokensAwarded,
        clientMatchId: body.clientMatchId,
      })
      .returning({ id: matches.id });

    const match = inserted[0];
    if (!match) throw badRequest('No se pudo registrar la partida.');

    if (tokensAwarded > 0) {
      await tx.insert(tokenLedger).values({
        userId: user.id,
        delta: tokensAwarded,
        reason: 'match_reward',
        refId: match.id,
        balanceAfter: refreshed.tokens,
      });
    }

    return {
      matchId: match.id,
      tokens: refreshed.tokens,
      tokensAwarded,
      replayed: false,
      record: {
        wins: refreshed.recordWins,
        losses: refreshed.recordLosses,
        draws: refreshed.recordDraws,
        matches: refreshed.recordMatches,
      },
    };
  });

  return ok(c, outcome, 201);
});

export default matchRoutes;

import { eq, inArray } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import type { Database } from '../db';
import {
  deckCards,
  decks,
  heroes,
  sessions,
  tokenLedger,
  userHeroes,
  users,
} from '../db/schema';
import { buildSnapshot, clientIpHash, issueSession, requireAuth } from '../lib/auth';
import { consumeAuthToken } from '../lib/authTokens';
import { randomToken, verifyLegacyPassword } from '../lib/crypto';
import { exchangeDiscordCode } from '../lib/discord';
import { MAX_TOKENS, STARTING_TOKENS } from '../lib/economy';
import { sendEmailCode } from '../lib/emailFlows';
import { normalizeEmail, requirePepper } from '../lib/emailCodes';
import { verifyGoogleIdToken, type GoogleIdentity } from '../lib/google';
import { ApiError, conflict, ok } from '../lib/errors';
import { hashPassword, verifyPassword } from '../lib/passwords';
import { enforceRateLimit } from '../lib/rateLimit';
import { readJson } from '../lib/validation';
import type { AppEnv, UserSnapshot } from '../types';

const auth = new Hono<AppEnv>();

const USERNAME_PATTERN = /^[a-zA-Z0-9_]{3,16}$/;

const usernameField = z
  .string()
  .trim()
  .min(3, 'El usuario debe tener al menos 3 caracteres.')
  .max(16, 'El usuario no puede superar 16 caracteres.')
  .regex(
    USERNAME_PATTERN,
    'El usuario debe tener 3-16 letras, números o guiones bajos.',
  );

const passwordField = z
  .string()
  .min(6, 'La contraseña debe tener al menos 6 caracteres.')
  .max(72, 'La contraseña no puede superar 72 caracteres.');

const emailField = z
  .string()
  .trim()
  .max(254, 'El correo es demasiado largo.')
  .email('El correo no es válido.')
  .transform(normalizeEmail);

const codeField = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'El código debe tener 6 dígitos.');

const registerSchema = z.object({
  username: usernameField,
  password: passwordField,
  email: emailField.optional(),
});

const loginSchema = z
  .object({
    identifier: z.string().trim().min(1).max(254).optional(),
    username: z.string().trim().min(1).max(254).optional(),
    password: passwordField,
  })
  .refine((value) => Boolean(value.identifier ?? value.username), {
    message: 'Falta el usuario o correo.',
    path: ['identifier'],
  });

const verifyCodeSchema = z.object({ code: codeField });

const googleSchema = z.object({
  idToken: z.string().min(20).max(5000),
});

const discordSchema = z.object({
  code: z.string().min(1).max(500),
  redirectUri: z.string().url().max(500),
});

const forgotSchema = z.object({ email: emailField });

const resetSchema = z.object({
  email: emailField,
  code: codeField,
  password: passwordField,
});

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
    ownedHeroIds: z.array(z.number().int().positive()).max(5000),
    deckIds: z.array(z.number().int().positive()).max(100),
    starterPlan: z.array(z.number().int().positive()).max(100).optional(),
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
    createdAt: z.number().int().min(0).max(Date.now()).optional(),
  }),
});

function normalizeUsername(username: string): string {
  return username.trim().toLowerCase();
}

type Queryable = Pick<Database, 'select'>;

interface OAuthIdentity {
  name?: string;
  email: string;
}

function oauthUsernameBase(identity: OAuthIdentity): string {
  const raw = (identity.name ?? identity.email.split('@')[0] ?? 'player')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '');
  const base = (raw.length >= 3 ? raw : `hero_${raw || 'player'}`).slice(0, 16);
  return base.length >= 3 ? base : 'hero_player';
}

async function uniqueUsername(
  db: Queryable,
  identity: OAuthIdentity,
): Promise<string> {
  const base = oauthUsernameBase(identity);

  for (let attempt = 0; attempt < 20; attempt += 1) {
    const candidate =
      attempt === 0
        ? base
        : `${base.slice(0, 16 - String(attempt).length - 1)}_${attempt}`;
    const rows = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.usernameKey, candidate))
      .limit(1);
    if (!rows[0]) return candidate;
  }

  const suffix =
    randomToken(4).replace(/[^a-z0-9]/gi, '').toLowerCase().slice(0, 4) || 'x1';
  return `${base.slice(0, Math.max(3, 16 - suffix.length - 1))}_${suffix}`;
}

function authPayload(
  user: UserSnapshot,
  token: string,
  expiresAt: Date,
  extra: Record<string, unknown> = {},
) {
  return { user, token, expiresAt: expiresAt.toISOString(), ...extra };
}

async function snapshotOrThrow(db: Database, userId: string): Promise<UserSnapshot> {
  const snapshot = await buildSnapshot(db, userId);
  if (!snapshot) throw new ApiError(500, 'user_missing', 'No se pudo cargar la cuenta.');
  return snapshot;
}

function invalidCode(reason: 'missing' | 'attempts' | 'invalid'): ApiError {
  if (reason === 'attempts') {
    return new ApiError(
      429,
      'too_many_attempts',
      'Demasiados intentos. Pide un código nuevo.',
    );
  }
  return new ApiError(400, 'invalid_code', 'Código incorrecto o caducado.');
}

auth.post('/register', async (c) => {
  const db = c.get('db');
  const ipHash = await clientIpHash(c);
  await enforceRateLimit(db, `register:${ipHash}`, 5, 60 * 60);

  const body = await readJson(c, registerSchema);
  const usernameKey = normalizeUsername(body.username);
  const emailKey = body.email ?? null;

  const [byName, byEmail] = await Promise.all([
    db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.usernameKey, usernameKey))
      .limit(1),
    emailKey
      ? db
          .select({ id: users.id })
          .from(users)
          .where(eq(users.emailKey, emailKey))
          .limit(1)
      : Promise.resolve([]),
  ]);
  if (byName[0]) throw conflict('Ese usuario ya existe.', 'username_taken');
  if (byEmail[0]) throw conflict('Ese correo ya está en uso.', 'email_taken');

  const passwordHash = await hashPassword(c, db, body.password);

  const inserted = await db
    .insert(users)
    .values({
      username: body.username.trim(),
      usernameKey,
      email: body.email ?? null,
      emailKey,
      passwordHash,
      tokens: STARTING_TOKENS,
    })
    .returning();

  const user = inserted[0];
  if (!user) throw new ApiError(500, 'user_create_failed', 'No se pudo crear la cuenta.');

  const session = await issueSession(c, user.id);

  let emailDelivery: 'sent' | 'stored' | 'failed' | 'skipped' = 'skipped';
  if (body.email) {
    try {
      emailDelivery = await sendEmailCode(c, db, {
        userId: user.id,
        to: body.email,
        kind: 'verify_email',
      });
    } catch (error) {
      emailDelivery = 'failed';
      console.error('No se pudo preparar el correo de verificación', error);
    }
  }

  const snapshot = await snapshotOrThrow(db, user.id);
  return ok(
    c,
    authPayload(snapshot, session.token, session.expiresAt, { emailDelivery }),
    201,
  );
});

auth.post('/google', async (c) => {
  const db = c.get('db');
  const clientId = c.env.GOOGLE_CLIENT_ID?.trim();
  if (!clientId) {
    throw new ApiError(
      503,
      'google_not_configured',
      'El acceso con Google todavía no está configurado.',
    );
  }

  const ipHash = await clientIpHash(c);
  await enforceRateLimit(db, `google:${ipHash}`, 20, 60);

  const body = await readJson(c, googleSchema);
  const identity = await verifyGoogleIdToken(body.idToken, clientId);

  const user = await db.transaction(async (tx) => {
    const bySub = await tx
      .select()
      .from(users)
      .where(eq(users.googleSub, identity.sub))
      .limit(1);

    if (bySub[0]) {
      const updated = await tx
        .update(users)
        .set({
          lastSeenAt: new Date(),
          emailVerifiedAt: bySub[0].emailVerifiedAt ?? new Date(),
          updatedAt: new Date(),
        })
        .where(eq(users.id, bySub[0].id))
        .returning();
      return updated[0]!;
    }

    // Si ya existe una cuenta con ese correo (por ejemplo, una cuenta antigua
    // con email verificado), se vincula en vez de duplicarla.
    const byEmail = await tx
      .select()
      .from(users)
      .where(eq(users.emailKey, identity.email))
      .limit(1);

    if (byEmail[0]) {
      if (byEmail[0].googleSub && byEmail[0].googleSub !== identity.sub) {
        throw conflict(
          'Ese correo ya está vinculado a otra cuenta de Google.',
          'email_taken',
        );
      }
      const updated = await tx
        .update(users)
        .set({
          googleSub: identity.sub,
          emailVerifiedAt: byEmail[0].emailVerifiedAt ?? new Date(),
          lastSeenAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(users.id, byEmail[0].id))
        .returning();
      return updated[0]!;
    }

    const username = await uniqueUsername(tx, identity);
    const inserted = await tx
      .insert(users)
      .values({
        username,
        usernameKey: username.toLowerCase(),
        email: identity.email,
        emailKey: identity.email,
        emailVerifiedAt: new Date(),
        googleSub: identity.sub,
        // Hash Centinela: esta cuenta no tiene contraseña local.
        passwordHash: `google_oauth_${randomToken(24)}`,
        tokens: STARTING_TOKENS,
        lastSeenAt: new Date(),
      })
      .returning();

    const created = inserted[0];
    if (!created) {
      throw new ApiError(500, 'user_create_failed', 'No se pudo crear la cuenta.');
    }
    return created;
  });

  const session = await issueSession(c, user.id);
  const snapshot = await snapshotOrThrow(db, user.id);
  return ok(c, authPayload(snapshot, session.token, session.expiresAt));
});

auth.post('/discord', async (c) => {
  const db = c.get('db');
  const clientId = c.env.DISCORD_CLIENT_ID?.trim();
  const clientSecret = c.env.DISCORD_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    throw new ApiError(
      503,
      'discord_not_configured',
      'El acceso con Discord todavía no está configurado.',
    );
  }

  const ipHash = await clientIpHash(c);
  await enforceRateLimit(db, `discord:${ipHash}`, 20, 60);

  const body = await readJson(c, discordSchema);
  const appUrl = (c.env.PUBLIC_APP_URL ?? 'https://hero-card-game.pages.dev').replace(
    /\/+$/,
    '',
  );
  const allowedRedirects = [
    `${appUrl}/auth/discord`,
    'http://localhost:8081/auth/discord',
  ];
  if (!allowedRedirects.includes(body.redirectUri)) {
    throw new ApiError(
      400,
      'invalid_redirect',
      'La URL de retorno de Discord no está permitida.',
    );
  }

  const profile = await exchangeDiscordCode({
    code: body.code,
    redirectUri: body.redirectUri,
    clientId,
    clientSecret,
  });

  if (!profile.verified) {
    throw new ApiError(
      401,
      'discord_email_unverified',
      'Verifica tu correo en Discord antes de entrar.',
    );
  }

  const user = await db.transaction(async (tx) => {
    const byDiscord = await tx
      .select()
      .from(users)
      .where(eq(users.discordId, profile.id))
      .limit(1);

    if (byDiscord[0]) {
      const updated = await tx
        .update(users)
        .set({
          lastSeenAt: new Date(),
          emailVerifiedAt: byDiscord[0].emailVerifiedAt ?? new Date(),
          updatedAt: new Date(),
        })
        .where(eq(users.id, byDiscord[0].id))
        .returning();
      return updated[0]!;
    }

    const byEmail = await tx
      .select()
      .from(users)
      .where(eq(users.emailKey, profile.email))
      .limit(1);

    if (byEmail[0]) {
      if (byEmail[0].discordId && byEmail[0].discordId !== profile.id) {
        throw conflict(
          'Ese correo ya está vinculado a otra cuenta de Discord.',
          'email_taken',
        );
      }
      const updated = await tx
        .update(users)
        .set({
          discordId: profile.id,
          emailVerifiedAt: byEmail[0].emailVerifiedAt ?? new Date(),
          lastSeenAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(users.id, byEmail[0].id))
        .returning();
      return updated[0]!;
    }

    const username = await uniqueUsername(tx, {
      name: profile.globalName ?? profile.username,
      email: profile.email,
    });
    const inserted = await tx
      .insert(users)
      .values({
        username,
        usernameKey: username.toLowerCase(),
        email: profile.email,
        emailKey: profile.email,
        emailVerifiedAt: new Date(),
        discordId: profile.id,
        // Hash Centinela: esta cuenta no tiene contraseña local.
        passwordHash: `discord_oauth_${randomToken(24)}`,
        tokens: STARTING_TOKENS,
        lastSeenAt: new Date(),
      })
      .returning();

    const created = inserted[0];
    if (!created) {
      throw new ApiError(500, 'user_create_failed', 'No se pudo crear la cuenta.');
    }
    return created;
  });

  const session = await issueSession(c, user.id);
  const snapshot = await snapshotOrThrow(db, user.id);
  return ok(c, authPayload(snapshot, session.token, session.expiresAt));
});

auth.post('/login', async (c) => {
  const db = c.get('db');
  const ipHash = await clientIpHash(c);
  await enforceRateLimit(db, `login:${ipHash}`, 20, 60);

  const body = await readJson(c, loginSchema);
  const identifier = (body.identifier ?? body.username ?? '').trim();
  const isEmail = identifier.includes('@');
  const key = isEmail ? normalizeEmail(identifier) : normalizeUsername(identifier);

  await enforceRateLimit(
    db,
    `login-${isEmail ? 'email' : 'user'}:${key}`,
    10,
    15 * 60,
  );

  const rows = await db
    .select()
    .from(users)
    .where(isEmail ? eq(users.emailKey, key) : eq(users.usernameKey, key))
    .limit(1);
  const user = rows[0];

  const valid = user
    ? await verifyPassword(db, body.password, user.passwordHash)
    : false;
  if (!user || !valid) {
    throw new ApiError(401, 'invalid_credentials', 'Usuario o contraseña incorrectos.');
  }

  const session = await issueSession(c, user.id);
  await db
    .update(users)
    .set({ lastSeenAt: new Date() })
    .where(eq(users.id, user.id));
  const snapshot = await snapshotOrThrow(db, user.id);
  return ok(c, authPayload(snapshot, session.token, session.expiresAt));
});

auth.post('/email/verify', requireAuth, async (c) => {
  const db = c.get('db');
  const authUser = c.get('user');
  const body = await readJson(c, verifyCodeSchema);

  if (authUser.emailVerifiedAt) {
    return ok(c, await snapshotOrThrow(db, authUser.id));
  }
  if (!authUser.email) {
    throw new ApiError(400, 'email_missing', 'La cuenta no tiene un correo pendiente.');
  }

  const result = await consumeAuthToken(db, {
    userId: authUser.id,
    type: 'verify_email',
    code: body.code,
    pepper: requirePepper(c.env.AUTH_CODE_PEPPER),
  });
  if (!result.ok) throw invalidCode(result.reason);

  await db
    .update(users)
    .set({ emailVerifiedAt: new Date(), updatedAt: new Date() })
    .where(eq(users.id, authUser.id));

  return ok(c, await snapshotOrThrow(db, authUser.id));
});

auth.post('/email/resend', requireAuth, async (c) => {
  const db = c.get('db');
  const authUser = c.get('user');
  await enforceRateLimit(db, `email-resend:${authUser.id}`, 3, 15 * 60);

  if (!authUser.email) {
    throw new ApiError(400, 'email_missing', 'La cuenta no tiene un correo configurado.');
  }
  if (authUser.emailVerifiedAt) {
    return ok(c, { sent: false, delivery: 'already_verified' });
  }

  const delivery = await sendEmailCode(c, db, {
    userId: authUser.id,
    to: authUser.email,
    kind: 'verify_email',
  });

  return ok(c, { sent: delivery !== 'failed', delivery });
});

auth.post('/password/forgot', async (c) => {
  const db = c.get('db');
  const ipHash = await clientIpHash(c);
  const body = await readJson(c, forgotSchema);
  requirePepper(c.env.AUTH_CODE_PEPPER);

  await enforceRateLimit(db, `forgot:${ipHash}`, 10, 15 * 60);
  await enforceRateLimit(db, `forgot-email:${body.email}`, 3, 15 * 60);

  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.emailKey, body.email))
    .limit(1);
  const user = rows[0];

  if (user) {
    try {
      const delivery = await sendEmailCode(c, db, {
        userId: user.id,
        to: body.email,
        kind: 'reset_password',
      });
      if (delivery === 'failed') {
        console.error(`No se pudo enviar el correo de reset a ${body.email}`);
      }
    } catch (error) {
      console.error('Error preparando el correo de reset', error);
    }
  }

  // Respuesta uniforme para no revelar si el correo existe.
  return ok(c, { sent: true });
});

auth.post('/password/reset', async (c) => {
  const db = c.get('db');
  const ipHash = await clientIpHash(c);
  const body = await readJson(c, resetSchema);

  await enforceRateLimit(db, `reset:${ipHash}`, 10, 15 * 60);

  const rows = await db
    .select()
    .from(users)
    .where(eq(users.emailKey, body.email))
    .limit(1);
  const user = rows[0];
  if (!user) throw invalidCode('invalid');

  const result = await consumeAuthToken(db, {
    userId: user.id,
    type: 'reset_password',
    code: body.code,
    pepper: requirePepper(c.env.AUTH_CODE_PEPPER),
  });
  if (!result.ok) throw invalidCode(result.reason);

  const passwordHash = await hashPassword(c, db, body.password);

  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({ passwordHash, updatedAt: new Date() })
      .where(eq(users.id, user.id));
    await tx.delete(sessions).where(eq(sessions.userId, user.id));
  });

  return ok(c, { reset: true });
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
 * cliente y crea la cuenta remota con bcrypt, importando la colección.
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

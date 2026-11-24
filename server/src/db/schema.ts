import { sql } from 'drizzle-orm';
import {
  bigserial,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/** Cualidades que puntúan en la carta (POD queda fuera por ahora). */
export interface HeroStatsJson {
  intelligence: number;
  strength: number;
  speed: number;
  durability: number;
  power: number;
  combat: number;
}

export interface HeroAppearanceJson {
  gender: string;
  race: string;
  height: string;
  weight: string;
  eyeColor: string;
  hairColor: string;
}

export interface StoredPackCard {
  heroId: number;
  duplicate: boolean;
  refund: number;
}

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    username: text('username').notNull(),
    /** Nombre normalizado (minúsculas) para búsquedas e índice único. */
    usernameKey: text('username_key').notNull(),
    /** Correo principal y su versión normalizada para login único. */
    email: text('email'),
    emailKey: text('email_key'),
    emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
    /** Identificador estable de Google (sub). Null si no usa Google. */
    googleSub: text('google_sub'),
    /** Identificador estable de Discord. Null si no usa Discord. */
    discordId: text('discord_id'),
    /** Hash bcrypt generado en Postgres con pgcrypto: $2a$12$... */
    passwordHash: text('password_hash').notNull(),
    tokens: integer('tokens').notNull().default(50),
    ownsAllCards: boolean('owns_all_cards').notNull().default(false),
    /** Plan de cartas del set inicial; se consume en las primeras compras. */
    starterPlan: integer('starter_plan')
      .array()
      .notNull()
      .default(sql`'{}'::integer[]`),
    tutorialSingle: boolean('tutorial_single').notNull().default(false),
    tutorialFive: boolean('tutorial_five').notNull().default(false),
    recordWins: integer('record_wins').notNull().default(0),
    recordLosses: integer('record_losses').notNull().default(0),
    recordDraws: integer('record_draws').notNull().default(0),
    recordMatches: integer('record_matches').notNull().default(0),
    /** Última actividad autenticada; base de la purga de cuentas beta. */
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('users_username_key_idx').on(table.usernameKey),
    uniqueIndex('users_email_key_idx').on(table.emailKey),
    uniqueIndex('users_google_sub_idx').on(table.googleSub),
    uniqueIndex('users_discord_id_idx').on(table.discordId),
    index('users_last_seen_at_idx').on(table.lastSeenAt),
  ],
);

export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** Solo guardamos el SHA-256 del token; el valor real vive en el cliente. */
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    userAgent: text('user_agent'),
    ipHash: text('ip_hash'),
  },
  (table) => [
    uniqueIndex('sessions_token_hash_idx').on(table.tokenHash),
    index('sessions_user_id_idx').on(table.userId),
    index('sessions_expires_at_idx').on(table.expiresAt),
  ],
);

export const heroes = pgTable(
  'heroes',
  {
    id: integer('id').primaryKey(),
    name: text('name').notNull(),
    fullName: text('full_name').notNull().default(''),
    publisher: text('publisher').notNull(),
    alignment: text('alignment').notNull(),
    imageUrl: text('image_url').notNull(),
    stats: jsonb('stats').$type<HeroStatsJson>().notNull(),
    firstAppearance: text('first_appearance').notNull().default(''),
    aliases: text('aliases')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    occupation: text('occupation').notNull().default(''),
    base: text('base').notNull().default(''),
    groupAffiliation: text('group_affiliation').notNull().default(''),
    appearance: jsonb('appearance').$type<HeroAppearanceJson>().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index('heroes_name_idx').on(table.name)],
);

export const userHeroes = pgTable(
  'user_heroes',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    heroId: integer('hero_id')
      .notNull()
      .references(() => heroes.id, { onDelete: 'cascade' }),
    source: text('source').notNull().default('pack'),
    acquiredAt: timestamp('acquired_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.heroId] }),
    index('user_heroes_user_id_idx').on(table.userId),
  ],
);

export const decks = pgTable(
  'decks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [uniqueIndex('decks_user_id_idx').on(table.userId)],
);

export const deckCards = pgTable(
  'deck_cards',
  {
    deckId: uuid('deck_id')
      .notNull()
      .references(() => decks.id, { onDelete: 'cascade' }),
    heroId: integer('hero_id')
      .notNull()
      .references(() => heroes.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.deckId, table.heroId] }),
    index('deck_cards_deck_id_idx').on(table.deckId),
  ],
);

export const packOpenings = pgTable(
  'pack_openings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    offerId: text('offer_id').notNull(),
    packs: integer('packs').notNull(),
    price: integer('price').notNull(),
    refund: integer('refund').notNull().default(0),
    newCount: integer('new_count').notNull().default(0),
    duplicateCount: integer('duplicate_count').notNull().default(0),
    cards: jsonb('cards').$type<StoredPackCard[]>().notNull(),
    /** UUID del cliente: repetir la petición no vuelve a cobrar ni a sortear. */
    idempotencyKey: text('idempotency_key').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('pack_openings_user_idempotency_idx').on(
      table.userId,
      table.idempotencyKey,
    ),
    index('pack_openings_user_created_idx').on(table.userId, table.createdAt),
  ],
);

export const matches = pgTable(
  'matches',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    mode: text('mode').notNull(),
    result: text('result').notNull(),
    combatsWon: integer('combats_won').notNull(),
    combatsLost: integer('combats_lost').notNull(),
    tokensAwarded: integer('tokens_awarded').notNull(),
    clientMatchId: text('client_match_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('matches_user_client_id_idx').on(
      table.userId,
      table.clientMatchId,
    ),
    index('matches_user_created_idx').on(table.userId, table.createdAt),
  ],
);

export const tokenLedger = pgTable(
  'token_ledger',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** Positivo = ingreso, negativo = gasto. */
    delta: integer('delta').notNull(),
    reason: text('reason').notNull(),
    /** id de la compra/partida que originó el movimiento. */
    refId: text('ref_id'),
    balanceAfter: integer('balance_after').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index('token_ledger_user_created_idx').on(table.userId, table.createdAt)],
);

export const rateLimits = pgTable(
  'rate_limits',
  {
    key: text('key').primaryKey(),
    windowStart: timestamp('window_start', { withTimezone: true })
      .notNull()
      .defaultNow(),
    count: integer('count').notNull().default(0),
  },
  (table) => [index('rate_limits_window_start_idx').on(table.windowStart)],
);

export const authTokens = pgTable(
  'auth_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** verify_email | reset_password | change_email */
    type: text('type').notNull(),
    /** HMAC-SHA256 del código; el código real solo viaja por correo. */
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    attempts: integer('attempts').notNull().default(0),
    /** Datos del flujo, por ejemplo { newEmail } en change_email. */
    metadata: jsonb('metadata')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('auth_tokens_user_type_idx').on(table.userId, table.type),
    index('auth_tokens_expires_at_idx').on(table.expiresAt),
  ],
);

export const emailOutbox = pgTable(
  'email_outbox',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    toEmail: text('to_email').notNull(),
    subject: text('subject').notNull(),
    html: text('html').notNull(),
    text: text('text').notNull(),
    /** outbox | resend */
    provider: text('provider').notNull().default('outbox'),
    /** pending | stored | sent | failed */
    status: text('status').notNull().default('pending'),
    error: text('error'),
    metadata: jsonb('metadata')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    sentAt: timestamp('sent_at', { withTimezone: true }),
  },
  (table) => [
    index('email_outbox_to_created_idx').on(table.toEmail, table.createdAt),
    index('email_outbox_status_idx').on(table.status),
  ],
);

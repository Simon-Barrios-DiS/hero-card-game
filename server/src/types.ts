import type { Database } from './db';
import type { users } from './db/schema';
import type { Env } from './env';

export interface AppVariables {
  db: Database;
  user: typeof users.$inferSelect;
  sessionId: string;
  tokenHash: string;
}

export type AppEnv = {
  Bindings: Env;
  Variables: AppVariables;
};

export interface UserSnapshot {
  id: string;
  username: string;
  email: string | null;
  emailVerified: boolean;
  tokens: number;
  ownsAllCards: boolean;
  tutorial: {
    singleBought: boolean;
    fiveBought: boolean;
    completed: boolean;
  };
  record: {
    wins: number;
    losses: number;
    draws: number;
    matches: number;
  };
  ownedHeroIds: number[];
  deckIds: number[];
  lastSeenAt: string;
  createdAt: string;
}

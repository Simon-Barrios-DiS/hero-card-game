import type { Context } from 'hono';
import type { Database } from '../db';
import type { AppEnv } from '../types';
import { createAuthToken, type AuthTokenType } from './authTokens';
import { buildEmail, sendTransactionalEmail } from './email';
import { requirePepper } from './emailCodes';

export async function sendEmailCode(
  c: Context<AppEnv>,
  db: Database,
  options: {
    userId: string;
    to: string;
    kind: AuthTokenType;
    metadata?: Record<string, unknown>;
  },
): Promise<'sent' | 'stored' | 'failed'> {
  const pepper = requirePepper(c.env.AUTH_CODE_PEPPER);
  const code = await createAuthToken(db, {
    userId: options.userId,
    type: options.kind,
    pepper,
    metadata: options.metadata,
  });

  const template = buildEmail(
    options.kind,
    code,
    c.env.PUBLIC_APP_URL ?? 'https://hero-card-game.pages.dev',
  );

  return sendTransactionalEmail(c, db, {
    userId: options.userId,
    to: options.to,
    subject: template.subject,
    text: template.text,
    html: template.html,
    metadata: options.metadata,
  });
}

import { normalizeEmail } from './emailCodes';
import { ApiError } from './errors';

const DISCORD_API = 'https://discord.com/api';

export interface DiscordProfile {
  id: string;
  username: string;
  globalName?: string;
  email: string;
  verified: boolean;
}

interface DiscordTokenResponse {
  access_token?: string;
  token_type?: string;
}

interface DiscordUserResponse {
  id?: string;
  username?: string;
  global_name?: string | null;
  email?: string | null;
  verified?: boolean;
}

function discordError(): ApiError {
  return new ApiError(
    401,
    'invalid_discord_code',
    'No se pudo validar la cuenta de Discord.',
  );
}

export async function exchangeDiscordCode(options: {
  code: string;
  redirectUri: string;
  clientId: string;
  clientSecret: string;
}): Promise<DiscordProfile> {
  const tokenResponse = await fetch(`${DISCORD_API}/oauth2/token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: new URLSearchParams({
      client_id: options.clientId,
      client_secret: options.clientSecret,
      grant_type: 'authorization_code',
      code: options.code,
      redirect_uri: options.redirectUri,
    }),
  });

  if (!tokenResponse.ok) {
    console.error(`Discord token exchange failed: HTTP ${tokenResponse.status}`);
    throw discordError();
  }

  const token = (await tokenResponse.json()) as DiscordTokenResponse;
  if (!token.access_token) throw discordError();

  const userResponse = await fetch(`${DISCORD_API}/users/@me`, {
    headers: {
      Authorization: `Bearer ${token.access_token}`,
      Accept: 'application/json',
    },
  });

  if (!userResponse.ok) {
    console.error(`Discord user fetch failed: HTTP ${userResponse.status}`);
    throw discordError();
  }

  const user = (await userResponse.json()) as DiscordUserResponse;
  if (
    typeof user.id !== 'string' ||
    !user.id ||
    typeof user.email !== 'string' ||
    !user.email
  ) {
    throw new ApiError(
      401,
      'discord_email_missing',
      'Discord no devolvió un correo. Autoriza el permiso de email.',
    );
  }

  return {
    id: user.id,
    username: user.username || 'player',
    globalName: user.global_name || undefined,
    email: normalizeEmail(user.email),
    verified: user.verified === true,
  };
}

import { fromBase64Url } from './crypto';
import { normalizeEmail } from './emailCodes';
import { ApiError } from './errors';

const GOOGLE_CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const ALLOWED_ISSUERS = new Set([
  'https://accounts.google.com',
  'accounts.google.com',
]);

interface GoogleJwk extends JsonWebKey {
  kid?: string;
}

interface CachedKeys {
  keys: GoogleJwk[];
  expiresAt: number;
}

let cachedKeys: CachedKeys | null = null;

const decoder = new TextDecoder();

function decodeJson(part: string): Record<string, unknown> {
  try {
    return JSON.parse(decoder.decode(fromBase64Url(part))) as Record<
      string,
      unknown
    >;
  } catch {
    throw new ApiError(
      401,
      'invalid_google_token',
      'No se pudo validar la cuenta de Google.',
    );
  }
}

async function getGoogleKeys(force = false): Promise<GoogleJwk[]> {
  if (!force && cachedKeys && cachedKeys.expiresAt > Date.now()) {
    return cachedKeys.keys;
  }

  const response = await fetch(GOOGLE_CERTS_URL, {
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    throw new ApiError(
      503,
      'google_unavailable',
      'No se pudieron obtener las claves de Google.',
    );
  }

  const payload = (await response.json()) as { keys?: GoogleJwk[] };
  if (!Array.isArray(payload.keys)) {
    throw new ApiError(
      503,
      'google_unavailable',
      'Google devolvió un formato de claves inesperado.',
    );
  }

  const cacheControl = response.headers.get('cache-control') ?? '';
  const maxAge = Number(/max-age=(\d+)/.exec(cacheControl)?.[1] ?? 3600);
  cachedKeys = {
    keys: payload.keys,
    expiresAt: Date.now() + Math.max(300, maxAge) * 1000,
  };
  return payload.keys;
}

export interface GoogleIdentity {
  sub: string;
  email: string;
  name?: string;
  picture?: string;
}

/**
 * Verifica un ID token de Google con su JWKS público. No confía en ningún
 * dato del cliente: firma, issuer, audience, expiración y email verificado.
 */
export async function verifyGoogleIdToken(
  idToken: string,
  clientId: string,
): Promise<GoogleIdentity> {
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new ApiError(
      401,
      'invalid_google_token',
      'No se pudo validar la cuenta de Google.',
    );
  }

  const [headerPart, payloadPart, signaturePart] = parts as [
    string,
    string,
    string,
  ];
  const header = decodeJson(headerPart);

  if (header.alg !== 'RS256' || typeof header.kid !== 'string') {
    throw new ApiError(
      401,
      'invalid_google_token',
      'No se pudo validar la cuenta de Google.',
    );
  }

  let keys = await getGoogleKeys();
  let jwk = keys.find((key) => key.kid === header.kid);
  if (!jwk) {
    keys = await getGoogleKeys(true);
    jwk = keys.find((key) => key.kid === header.kid);
  }
  if (!jwk) {
    throw new ApiError(
      401,
      'invalid_google_token',
      'No se pudo validar la cuenta de Google.',
    );
  }

  try {
    const key = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    const valid = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      key,
      fromBase64Url(signaturePart),
      new TextEncoder().encode(`${headerPart}.${payloadPart}`),
    );
    if (!valid) {
      throw new Error('firma inválida');
    }
  } catch {
    throw new ApiError(
      401,
      'invalid_google_token',
      'No se pudo validar la cuenta de Google.',
    );
  }

  const payload = decodeJson(payloadPart);
  const issuer = String(payload.iss ?? '');
  const audience = payload.aud;
  const exp = Number(payload.exp ?? 0);
  const emailVerified =
    payload.email_verified === true || payload.email_verified === 'true';

  const audienceMatches = Array.isArray(audience)
    ? audience.includes(clientId)
    : audience === clientId;

  if (
    !ALLOWED_ISSUERS.has(issuer) ||
    !audienceMatches ||
    !Number.isFinite(exp) ||
    exp * 1000 < Date.now() - 60_000 ||
    !emailVerified ||
    typeof payload.sub !== 'string' ||
    !payload.sub ||
    typeof payload.email !== 'string' ||
    !payload.email
  ) {
    throw new ApiError(
      401,
      'invalid_google_token',
      'No se pudo validar la cuenta de Google.',
    );
  }

  return {
    sub: payload.sub,
    email: normalizeEmail(payload.email),
    name: typeof payload.name === 'string' ? payload.name : undefined,
    picture: typeof payload.picture === 'string' ? payload.picture : undefined,
  };
}

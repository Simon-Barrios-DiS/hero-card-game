import { ApiError } from './errors';
import { constantTimeEqual } from './crypto';

const encoder = new TextEncoder();

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function generateEmailCode(): string {
  const bytes = new Uint32Array(1);
  crypto.getRandomValues(bytes);
  return (bytes[0]! % 1_000_000).toString().padStart(6, '0');
}

/**
 * HMAC-SHA256 con un pepper del Worker. El código de 6 dígitos nunca se
 * guarda en claro; sin el pepper, un dump de la tabla no permite probarlo.
 */
export async function hashEmailCode(
  code: string,
  pepper: string,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(pepper),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    encoder.encode(code.trim()),
  );
  return Array.from(new Uint8Array(signature))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

export function codeMatches(actualHash: string, expectedHash: string): boolean {
  return constantTimeEqual(encoder.encode(actualHash), encoder.encode(expectedHash));
}

export function requirePepper(value: string | undefined): string {
  const pepper = value?.trim();
  if (!pepper) {
    throw new ApiError(
      500,
      'email_not_configured',
      'El envío de códigos no está configurado en el servidor.',
    );
  }
  return pepper;
}

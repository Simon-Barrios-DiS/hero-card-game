export interface Env {
  /** Binding de Cloudflare Hyperdrive hacia Neon. */
  HYPERDRIVE: Hyperdrive;
  ENVIRONMENT?: string;
  /** Lista separada por comas, o "*" para permitir cualquier origen. */
  ALLOWED_ORIGINS?: string;
  AUTH_BCRYPT_COST?: string;
  SESSION_TTL_DAYS?: string;
  /** Secreto HMAC para los códigos de correo. */
  AUTH_CODE_PEPPER?: string;
  /** Activa el flujo de Google. El Client ID web es público. */
  GOOGLE_CLIENT_ID?: string;
  /** Discord OAuth2. El Client ID es público; el secret va como secreto. */
  DISCORD_CLIENT_ID?: string;
  DISCORD_CLIENT_SECRET?: string;
  /** Resend (https://resend.com). Si falta, el correo queda en email_outbox. */
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  EMAIL_REPLY_TO?: string;
  PUBLIC_APP_URL?: string;
}

export function intVar(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

export function allowedOrigins(value: string | undefined): string[] {
  return (value ?? '*')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

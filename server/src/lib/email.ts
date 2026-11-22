import { eq } from 'drizzle-orm';
import type { Context } from 'hono';
import type { Database } from '../db';
import { emailOutbox } from '../db/schema';
import type { AppEnv } from '../types';
import { normalizeEmail } from './emailCodes';

export type EmailKind = 'verify_email' | 'reset_password' | 'change_email';

const COPY: Record<EmailKind, { subject: string; title: string; intro: string; minutes: number }> = {
  verify_email: {
    subject: 'Verifica tu correo · Hero Card Game',
    title: 'Verifica tu correo',
    intro: 'Usa este código para confirmar el correo de tu cuenta.',
    minutes: 15,
  },
  reset_password: {
    subject: 'Restablece tu contraseña · Hero Card Game',
    title: 'Restablece tu contraseña',
    intro: 'Usa este código para elegir una contraseña nueva.',
    minutes: 30,
  },
  change_email: {
    subject: 'Confirma tu nuevo correo · Hero Card Game',
    title: 'Confirma tu nuevo correo',
    intro: 'Usa este código para confirmar tu nueva dirección de correo.',
    minutes: 30,
  },
};

function appLink(appUrl: string): string {
  return appUrl.replace(/\/+$/, '');
}

export function buildEmail(kind: EmailKind, code: string, appUrl: string) {
  const copy = COPY[kind];
  const app = appLink(appUrl);
  const text = [
    `${copy.title}`,
    '',
    copy.intro,
    '',
    `Código: ${code}`,
    `Caduca en ${copy.minutes} minutos.`,
    '',
    `Hero Card Game · ${app}`,
    'Si no solicitaste este correo, puedes ignorarlo.',
  ].join('\n');

  const html = `<!doctype html>
<html lang="es">
  <body style="margin:0;padding:32px;background:#070B16;color:#E8F1FF;font-family:Arial,Helvetica,sans-serif">
    <div style="max-width:520px;margin:0 auto;border:1px solid #1E3350;border-radius:16px;padding:28px;background:#0C1424">
      <p style="margin:0 0 8px;font-size:12px;letter-spacing:2px;color:#38E1FF">HERO CARD GAME</p>
      <h1 style="margin:0 0 12px;font-size:24px;color:#FFFFFF">${copy.title}</h1>
      <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#A9BBD3">${copy.intro}</p>
      <div style="margin:0 0 20px;padding:18px;border-radius:12px;border:1px solid #2B4A70;background:#0A1A2E;text-align:center">
        <span style="font-size:34px;font-weight:700;letter-spacing:10px;color:#FFC857">${code}</span>
      </div>
      <p style="margin:0 0 8px;font-size:13px;color:#A9BBD3">Caduca en ${copy.minutes} minutos.</p>
      <p style="margin:0;font-size:12px;color:#6F86A6">Si no solicitaste este correo, puedes ignorarlo.</p>
    </div>
  </body>
</html>`;

  return { subject: copy.subject, text, html };
}

export interface TransactionalEmail {
  userId?: string | null;
  to: string;
  subject: string;
  text: string;
  html: string;
  metadata?: Record<string, unknown>;
}

/**
 * Patrón outbox: siempre se guarda el correo en Postgres antes de intentar
 * enviarlo. Sin RESEND_API_KEY/EMAIL_FROM queda en estado "stored" para poder
 * inspeccionarlo, y la app sigue funcionando.
 */
export async function sendTransactionalEmail(
  c: Context<AppEnv>,
  db: Database,
  email: TransactionalEmail,
): Promise<'sent' | 'stored' | 'failed'> {
  const to = normalizeEmail(email.to);
  const inserted = await db
    .insert(emailOutbox)
    .values({
      userId: email.userId ?? null,
      toEmail: to,
      subject: email.subject,
      text: email.text,
      html: email.html,
      metadata: email.metadata ?? {},
    })
    .returning({ id: emailOutbox.id });

  const outboxId = inserted[0]?.id;
  if (!outboxId) return 'failed';

  const apiKey = c.env.RESEND_API_KEY?.trim();
  const from = c.env.EMAIL_FROM?.trim();

  if (!apiKey || !from) {
    await db
      .update(emailOutbox)
      .set({ status: 'stored', provider: 'outbox' })
      .where(eq(emailOutbox.id, outboxId));
    console.log(`[email:outbox] ${to} · ${email.subject}`);
    return 'stored';
  }

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject: email.subject,
        html: email.html,
        text: email.text,
        ...(c.env.EMAIL_REPLY_TO?.trim()
          ? { reply_to: c.env.EMAIL_REPLY_TO.trim() }
          : {}),
      }),
    });

    const payload = (await response.json().catch(() => null)) as
      | { id?: string; message?: string }
      | null;

    if (!response.ok) {
      throw new Error(payload?.message ?? `Resend HTTP ${response.status}`);
    }

    await db
      .update(emailOutbox)
      .set({
        status: 'sent',
        provider: 'resend',
        sentAt: new Date(),
        metadata: {
          ...(email.metadata ?? {}),
          ...(payload?.id ? { providerId: payload.id } : {}),
        },
      })
      .where(eq(emailOutbox.id, outboxId));

    return 'sent';
  } catch (error) {
    const message =
      error instanceof Error ? error.message.slice(0, 500) : 'Error desconocido';
    await db
      .update(emailOutbox)
      .set({ status: 'failed', provider: 'resend', error: message })
      .where(eq(emailOutbox.id, outboxId));
    console.error(`[email:failed] ${to} · ${message}`);
    return 'failed';
  }
}

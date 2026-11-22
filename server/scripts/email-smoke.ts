import { Pool } from 'pg';
import { directDatabaseUrl } from './load-env';

const base = process.env.API_URL ?? 'https://heroes-api.heroes-server.workers.dev';

interface AuthPayload {
  user: {
    id: string;
    username: string;
    email: string | null;
    emailVerified: boolean;
  };
  token: string;
  emailDelivery?: string;
}

interface Envelope<T> {
  ok: boolean;
  data?: T;
  error?: { code: string; message: string };
}

async function call<T>(
  path: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
    expect?: number;
  } = {},
): Promise<T> {
  const response = await fetch(`${base}${path}`, {
    method: options.method ?? 'GET',
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: AbortSignal.timeout(30_000),
  });
  const payload = (await response.json().catch(() => null)) as Envelope<T> | null;
  const expected = options.expect ?? 200;
  if (response.status !== expected || !payload?.ok) {
    throw new Error(
      `${options.method ?? 'GET'} ${path} → ${response.status} ${payload?.error?.message ?? ''}`,
    );
  }
  return payload.data as T;
}

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

async function latestCode(
  pool: Pool,
  email: string,
  subjectLike: string,
): Promise<string> {
  const result = await pool.query<{ text: string }>(
    `select text from email_outbox
     where to_email = $1 and subject like $2
     order by created_at desc limit 1`,
    [email, subjectLike],
  );
  const text = result.rows[0]?.text ?? '';
  const match = /Código:\s*(\d{6})/.exec(text);
  if (!match?.[1]) throw new Error(`No hay código en el outbox para ${subjectLike}`);
  return match[1];
}

async function main() {
  const suffix = Date.now().toString(36).slice(-6);
  const username = `mail_${suffix}`;
  const supplied = process.env.TEST_EMAIL?.trim().toLowerCase();
  const email = supplied || `mail_${suffix}@example.com`;
  const newEmail = supplied
    ? supplied.replace('@', '+new@')
    : `mail_${suffix}_new@example.com`;
  const password = 'secreto123';
  const newPassword = 'secreto456';

  const pool = new Pool({ connectionString: directDatabaseUrl(), max: 1 });

  try {
    console.log(`Probando correo contra ${base}`);

    const registered = await call<AuthPayload>('/v1/auth/register', {
      method: 'POST',
      body: { username, password, email },
      expect: 201,
    });
    assert(registered.user.email === email, 'Email no guardado en el registro');
    assert(registered.user.emailVerified === false, 'El email no debe nacer verificado');
    console.log(`  ✓ registro (${registered.emailDelivery})`);

    const verifyCode = await latestCode(pool, email, 'Verifica tu correo%');
    const verified = await call<AuthPayload['user']>('/v1/auth/email/verify', {
      method: 'POST',
      token: registered.token,
      body: { code: verifyCode },
    });
    assert(verified.emailVerified === true, 'El email no quedó verificado');
    console.log('  ✓ verificación de correo');

    await call('/v1/auth/password/forgot', {
      method: 'POST',
      body: { email },
    });
    const resetCode = await latestCode(pool, email, 'Restablece tu contraseña%');
    await call('/v1/auth/password/reset', {
      method: 'POST',
      body: { email, code: resetCode, password: newPassword },
    });
    console.log('  ✓ recuperación de contraseña');

    const login = await call<AuthPayload>('/v1/auth/login', {
      method: 'POST',
      body: { identifier: email, password: newPassword },
    });
    assert(login.user.emailVerified === true, 'Login por email incorrecto');
    console.log('  ✓ login por email con la nueva contraseña');

    await call('/v1/me/email', {
      method: 'POST',
      token: login.token,
      body: { email: newEmail },
    });
    const changeCode = await latestCode(pool, newEmail, 'Confirma tu nuevo correo%');
    const changed = await call<AuthPayload['user']>('/v1/me/email/verify', {
      method: 'POST',
      token: login.token,
      body: { code: changeCode },
    });
    assert(changed.email === newEmail, 'El cambio de email no se aplicó');
    assert(changed.emailVerified === true, 'El nuevo email no quedó verificado');
    console.log('  ✓ cambio de email verificado');

    console.log('Email smoke test OK');
  } finally {
    await pool.query('delete from users where username = $1', [username]);
    await pool.query('delete from email_outbox where to_email in ($1, $2)', [
      email,
      newEmail,
    ]);
    await pool.end();
  }
}

main().catch((error) => {
  console.error(
    'Email smoke test FALLÓ:',
    error instanceof Error ? error.message : error,
  );
  process.exitCode = 1;
});

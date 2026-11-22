import { Pool } from 'pg';
import { directDatabaseUrl } from './load-env';

const base = process.env.API_URL ?? 'https://heroes-api.heroes-server.workers.dev';
const username = `beta_${Date.now().toString(36).slice(-6)}`;
const password = 'secreto123';

const pool = new Pool({ connectionString: directDatabaseUrl(), max: 1 });

try {
  const register = await fetch(`${base}/v1/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const body = (await register.json()) as {
    ok: boolean;
    data?: {
      user: { email: string | null; emailVerified: boolean };
      token: string;
      emailDelivery?: string;
    };
    error?: { message: string };
  };
  if (!register.ok || !body.ok || !body.data) {
    throw new Error(`Registro ${register.status}: ${body.error?.message ?? ''}`);
  }
  if (body.data.user.email !== null) throw new Error('La cuenta beta no debe tener email');
  if (body.data.emailDelivery !== 'skipped') {
    throw new Error(`emailDelivery inesperado: ${body.data.emailDelivery}`);
  }

  const me = await fetch(`${base}/v1/me`, {
    headers: { Authorization: `Bearer ${body.data.token}` },
  });
  const meBody = (await me.json()) as {
    ok: boolean;
    data?: { email: string | null; lastSeenAt: string };
  };
  if (!me.ok || !meBody.ok || !meBody.data) {
    throw new Error(`/me ${me.status}`);
  }
  if (meBody.data.email !== null) throw new Error('El snapshot debe tener email null');
  if (!meBody.data.lastSeenAt) throw new Error('Falta lastSeenAt');

  console.log({
    register: register.status,
    me: me.status,
    email: meBody.data.email,
    emailDelivery: body.data.emailDelivery,
    lastSeenAt: meBody.data.lastSeenAt,
  });
  console.log('Cuenta beta sin correo OK');
} finally {
  await pool.query('delete from users where username = $1', [username]);
  await pool.end();
}

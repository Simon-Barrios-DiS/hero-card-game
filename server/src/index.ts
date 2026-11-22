import { sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { HTTPException } from 'hono/http-exception';
import { createDb } from './db';
import { allowedOrigins } from './env';
import { ApiError, fail } from './lib/errors';
import { runMaintenance } from './lib/maintenance';
import type { AppEnv } from './types';
import type { Env } from './env';
import authRoutes from './routes/auth';
import catalogRoutes from './routes/catalog';
import matchRoutes from './routes/matches';
import meRoutes from './routes/me';
import shopRoutes from './routes/shop';

const app = new Hono<AppEnv>();

app.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'no-referrer');
  c.header('X-Frame-Options', 'DENY');
});

app.use('*', async (c, next) => {
  const requestId = crypto.randomUUID();
  c.header('X-Request-Id', requestId);
  await next();
});

app.use(
  '*',
  cors({
    origin: (origin, c) => {
      const list = allowedOrigins(c.env.ALLOWED_ORIGINS);
      if (list.includes('*')) return origin ?? '*';
      if (origin && list.includes(origin)) return origin;
      return '';
    },
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
    exposeHeaders: ['X-Request-Id'],
    maxAge: 86_400,
  }),
);

app.use('*', async (c, next) => {
  const { client, db } = await createDb(c.env.HYPERDRIVE.connectionString);
  c.set('db', db);
  try {
    await next();
  } finally {
    const closing = client.end().catch(() => undefined);
    try {
      c.executionCtx.waitUntil(closing);
    } catch {
      await closing;
    }
  }
});

app.get('/', (c) =>
  c.json({
    ok: true,
    data: {
      name: 'heroes-api',
      version: '0.1.0',
      docs: 'Consulta server/README.md para el contrato completo.',
    },
  }),
);

app.get('/health', async (c) => {
  await c.get('db').execute(sql`select 1`);
  return c.json({
    ok: true,
    data: {
      status: 'up',
      database: 'up',
      timestamp: new Date().toISOString(),
    },
  });
});

app.route('/v1/auth', authRoutes);
app.route('/v1/me', meRoutes);
app.route('/v1', catalogRoutes);
app.route('/v1', shopRoutes);
app.route('/v1', matchRoutes);

app.notFound((c) => fail(c, 404, 'not_found', 'Ruta no encontrada.'));

app.onError((error, c) => {
  if (error instanceof ApiError) {
    return fail(c, error.status, error.code, error.message, error.details);
  }
  if (error instanceof HTTPException) {
    return fail(c, error.status, 'http_error', error.message);
  }

  console.error('Unhandled API error', error);
  return fail(c, 500, 'internal_error', 'Error interno del servidor.');
});

export default {
  fetch: app.fetch,
  async scheduled(_controller, env, ctx) {
    const { client, db } = await createDb(env.HYPERDRIVE.connectionString);
    ctx.waitUntil(
      runMaintenance(db)
        .catch((error) => console.error('Maintenance failed', error))
        .finally(() => client.end()),
    );
  },
} satisfies ExportedHandler<Env>;

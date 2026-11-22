import { asc, desc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { heroes } from '../db/schema';
import { notFound, ok } from '../lib/errors';
import { heroRowToApi } from '../lib/heroes';
import type { AppEnv } from '../types';

const catalog = new Hono<AppEnv>();

catalog.get('/catalog', async (c) => {
  const db = c.get('db');
  const [rows, latest] = await Promise.all([
    db.select().from(heroes).orderBy(asc(heroes.name)),
    db
      .select({ updatedAt: heroes.updatedAt })
      .from(heroes)
      .orderBy(desc(heroes.updatedAt))
      .limit(1),
  ]);

  c.header('Cache-Control', 'public, max-age=300, stale-while-revalidate=3600');
  return ok(c, {
    count: rows.length,
    updatedAt: latest[0]?.updatedAt.toISOString() ?? null,
    heroes: rows.map(heroRowToApi),
  });
});

catalog.get('/heroes/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) throw notFound('Héroe no encontrado.');

  const rows = await c
    .get('db')
    .select()
    .from(heroes)
    .where(eq(heroes.id, id))
    .limit(1);

  const row = rows[0];
  if (!row) throw notFound('Héroe no encontrado.');

  c.header('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
  return ok(c, heroRowToApi(row));
});

export default catalog;

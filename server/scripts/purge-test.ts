import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from '../src/db/schema';
import { runMaintenance } from '../src/lib/maintenance';
import { directDatabaseUrl } from './load-env';

const pool = new Pool({ connectionString: directDatabaseUrl(), max: 1 });
const db = drizzle(pool, { schema });
const username = `purge_${Date.now().toString(36).slice(-6)}`;

try {
  await pool.query(
    `insert into users (username, username_key, password_hash, last_seen_at)
     values ($1, $1, 'test-only', now() - interval '8 days')`,
    [username],
  );

  const before = await pool.query('select 1 from users where username = $1', [
    username,
  ]);
  if (before.rowCount !== 1) throw new Error('No se creó la cuenta de prueba');

  await runMaintenance(db);

  const after = await pool.query('select 1 from users where username = $1', [
    username,
  ]);
  if (after.rowCount !== 0) throw new Error('La cuenta inactiva no se eliminó');

  console.log({
    username,
    before: before.rowCount,
    after: after.rowCount,
    purgeAfterDays: 7,
  });
  console.log('Purga de cuentas beta OK');
} finally {
  await pool.query('delete from users where username = $1', [username]);
  await pool.end();
}

import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from '../src/db/schema';
import { runMaintenance } from '../src/lib/maintenance';
import { directDatabaseUrl } from './load-env';

const pool = new Pool({ connectionString: directDatabaseUrl(), max: 1 });
const db = drizzle(pool, { schema });
const suffix = Date.now().toString(36).slice(-6);
const beta = `purge_beta_${suffix}`;
const verified = `purge_verified_${suffix}`;

async function countUser(username: string): Promise<number> {
  const result = await pool.query('select 1 from users where username = $1', [
    username,
  ]);
  return result.rowCount ?? 0;
}

try {
  await pool.query(
    `insert into users (username, username_key, password_hash, last_seen_at)
     values ($1, $1, 'test-only', now() - interval '8 days')`,
    [beta],
  );
  await pool.query(
    `insert into users
       (username, username_key, email, email_key, email_verified_at, password_hash, last_seen_at)
     values ($1, $1, $2, $2, now(), 'test-only', now() - interval '8 days')`,
    [verified, `${verified}@example.com`],
  );

  const before = { beta: await countUser(beta), verified: await countUser(verified) };
  if (before.beta !== 1 || before.verified !== 1) {
    throw new Error('No se crearon las cuentas de prueba');
  }

  await runMaintenance(db);

  const after = { beta: await countUser(beta), verified: await countUser(verified) };
  if (after.beta !== 0) throw new Error('La cuenta beta inactiva no se eliminó');
  if (after.verified !== 1) throw new Error('La cuenta verificada se eliminó');

  console.log({ before, after, purgeAfterDays: 7 });
  console.log('Purga selectiva OK: beta eliminada, verificada intacta');
} finally {
  await pool.query('delete from users where username in ($1, $2)', [
    beta,
    verified,
  ]);
  await pool.end();
}

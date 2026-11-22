import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';
import { Client } from 'pg';

const here = dirname(fileURLToPath(import.meta.url));
const serverDir = resolve(here, '..');
const ROLE = 'hyperdrive_user';

config({
  path: [
    resolve(here, '../../.env.local'),
    resolve(here, '../../.env'),
    resolve(here, '../.env.local'),
    resolve(here, '../.env'),
  ],
  quiet: true,
});

const directUrl = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (!directUrl) {
  console.error('Falta DATABASE_URL_UNPOOLED/DATABASE_URL.');
  process.exit(1);
}

const parsed = new URL(directUrl);
const database = parsed.pathname.replace(/^\//, '');
if (!database) {
  console.error('La cadena de conexión no incluye una base de datos.');
  process.exit(1);
}
const quoteIdent = (value) => `"${value.replace(/"/g, '""')}"`;
const password = randomBytes(32).toString('base64url');

const owner = new Client({ connectionString: directUrl });
await owner.connect();

try {
  const exists = await owner.query(
    'select 1 from pg_roles where rolname = $1',
    [ROLE],
  );

  const passwordLiteral = owner.escapeLiteral(password);

  if (exists.rowCount === 0) {
    await owner.query(
      `create role ${quoteIdent(ROLE)} with login password ${passwordLiteral}`,
    );
  } else {
    await owner.query(
      `alter role ${quoteIdent(ROLE)} with login password ${passwordLiteral}`,
    );
  }

  await owner.query(
    `grant connect on database ${quoteIdent(database)} to ${quoteIdent(ROLE)}`,
  );
  await owner.query(`grant usage on schema public to ${quoteIdent(ROLE)}`);
  await owner.query(
    `grant select, insert, update, delete on all tables in schema public to ${quoteIdent(ROLE)}`,
  );
  await owner.query(
    `grant usage, select on all sequences in schema public to ${quoteIdent(ROLE)}`,
  );
  await owner.query(
    `alter default privileges in schema public grant select, insert, update, delete on tables to ${quoteIdent(ROLE)}`,
  );
  await owner.query(
    `alter default privileges in schema public grant usage, select on sequences to ${quoteIdent(ROLE)}`,
  );

  console.log(`Rol ${ROLE} creado/actualizado y permisos aplicados.`);
} finally {
  await owner.end();
}

// Prueba con las credenciales reales del rol, no con las del owner.
const roleUrl = new URL(directUrl);
roleUrl.username = ROLE;
roleUrl.password = password;
const roleClient = new Client({ connectionString: roleUrl.toString() });
await roleClient.connect();
try {
  const check = await roleClient.query(`
    select
      current_user as role,
      (select count(*) from heroes)::int as heroes,
      (select count(*) from users)::int as users,
      (select count(*) from auth_tokens)::int as auth_tokens,
      (select count(*) from email_outbox)::int as email_outbox,
      crypt('role-check', gen_salt('bf', 4)) is not null as bcrypt
  `);
  await roleClient.query(
    `insert into rate_limits (key, window_start, count)
     values ('role-check', now(), 1)
     on conflict (key) do update set count = rate_limits.count + 1`,
  );
  await roleClient.query(`delete from rate_limits where key = 'role-check'`);

  await roleClient.query('begin');
  try {
    await roleClient.query(
      `insert into email_outbox (to_email, subject, html, text, status, provider)
       values ('role-check@example.invalid', 'test', '<p>x</p>', 'x', 'stored', 'outbox')`,
    );
    await roleClient.query(
      `insert into auth_tokens (user_id, type, token_hash, expires_at)
       select id, 'verify_email', 'role-check', now() + interval '1 minute'
       from users limit 1`,
    );
    console.log('Escritura de auth_tokens/email_outbox: OK');
  } finally {
    await roleClient.query('rollback');
  }

  console.log('Prueba del rol:', check.rows[0]);
} finally {
  await roleClient.end();
}

const wranglerJs = resolve(serverDir, 'node_modules/wrangler/bin/wrangler.js');
const hyperdriveId = '9b32712e99c947e8bd958028f8c74d66';

const update = spawnSync(
  process.execPath,
  [
    wranglerJs,
    'hyperdrive',
    'update',
    hyperdriveId,
    '--connection-string',
    roleUrl.toString(),
    '--caching-disabled',
  ],
  { cwd: serverDir, env: process.env, encoding: 'utf8' },
);

const sanitize = (value) =>
  (value ?? '')
    .split(roleUrl.toString())
    .join('<redacted>')
    .split(password)
    .join('<redacted>')
    .replace(/postgres(?:ql)?:\/\/\S+/g, '<redacted>');

process.stdout.write(sanitize(update.stdout));
process.stderr.write(sanitize(update.stderr));

if (update.status !== 0) process.exit(update.status ?? 1);
console.log('Hyperdrive actualizado con el rol dedicado.');

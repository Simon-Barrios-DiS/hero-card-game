import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';

const here = dirname(fileURLToPath(import.meta.url));
const serverDir = resolve(here, '..');

config({
  path: [
    resolve(here, '../../.env.local'),
    resolve(here, '../../.env'),
    resolve(here, '../.env.local'),
    resolve(here, '../.env'),
  ],
  quiet: true,
});

const connectionString =
  process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;

if (!connectionString) {
  console.error(
    'Falta DATABASE_URL_UNPOOLED/DATABASE_URL. Ejecuta `neon deploy` en la raíz.',
  );
  process.exit(1);
}

const name = process.argv[2] ?? 'heroes-db';
const wranglerJs = resolve(serverDir, 'node_modules/wrangler/bin/wrangler.js');

const result = spawnSync(
  process.execPath,
  [
    wranglerJs,
    'hyperdrive',
    'create',
    name,
    '--connection-string',
    connectionString,
    '--binding',
    'HYPERDRIVE',
    '--update-config',
  ],
  {
    cwd: serverDir,
    env: process.env,
    encoding: 'utf8',
  },
);

const sanitize = (value) =>
  (value ?? '')
    .split(connectionString)
    .join('<redacted>')
    .replace(/postgres(?:ql)?:\/\/\S+/g, '<redacted>');

process.stdout.write(sanitize(result.stdout));
process.stderr.write(sanitize(result.stderr));
process.exit(result.status ?? 1);

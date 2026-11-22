import { spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';

const here = dirname(fileURLToPath(import.meta.url));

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
    'Falta DATABASE_URL_UNPOOLED/DATABASE_URL. Ejecuta `neon deploy` en la raíz del proyecto.',
  );
  process.exit(1);
}

process.env.CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE =
  connectionString;

const child = spawn('npx', ['wrangler', 'dev', ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: process.env,
  shell: process.platform === 'win32',
});

child.on('exit', (code) => process.exit(code ?? 0));

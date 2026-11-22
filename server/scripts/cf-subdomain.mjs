import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const configPath = join(
  process.env.APPDATA ?? '',
  'xdg.config',
  '.wrangler',
  'config',
  'default.toml',
);

const toml = readFileSync(configPath, 'utf8');
const token = /oauth_token\s*=\s*"([^"]+)"/.exec(toml)?.[1];
if (!token) {
  console.error('No se encontró el token OAuth de Wrangler.');
  process.exit(1);
}

const accountId = process.argv[2];
const subdomain = process.argv[3];

if (!accountId) {
  console.error('Uso: node scripts/cf-subdomain.mjs <account-id> [subdominio]');
  process.exit(1);
}

const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/subdomain`;
const response = await fetch(url, {
  method: subdomain ? 'PUT' : 'GET',
  headers: {
    Authorization: `Bearer ${token}`,
    ...(subdomain ? { 'Content-Type': 'application/json' } : {}),
  },
  body: subdomain ? JSON.stringify({ subdomain }) : undefined,
});

const body = await response.json().catch(() => null);
console.log(
  JSON.stringify(
    {
      status: response.status,
      success: body?.success,
      subdomain: body?.result?.subdomain ?? null,
      errors: body?.errors ?? null,
    },
    null,
    2,
  ),
);

if (!response.ok) process.exitCode = 1;

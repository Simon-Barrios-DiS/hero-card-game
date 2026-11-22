import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const configPath = join(
  process.env.APPDATA ?? '',
  'xdg.config',
  '.wrangler',
  'config',
  'default.toml',
);
const token = /oauth_token\s*=\s*"([^"]+)"/.exec(
  readFileSync(configPath, 'utf8'),
)?.[1];
if (!token) {
  console.error('No se encontró el token OAuth de Wrangler.');
  process.exit(1);
}

const accountId = process.argv[2];
const scriptName = process.argv[3] ?? 'heroes-api';
const enable = process.argv[4] === 'enable';

if (!accountId) {
  console.error(
    'Uso: node scripts/cf-worker-subdomain.mjs <account-id> [script] [enable]',
  );
  process.exit(1);
}

const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/scripts/${scriptName}/subdomain`;
const response = await fetch(url, {
  method: enable ? 'POST' : 'GET',
  headers: {
    Authorization: `Bearer ${token}`,
    ...(enable ? { 'Content-Type': 'application/json' } : {}),
  },
  body: enable ? JSON.stringify({ enabled: true, previews_enabled: true }) : undefined,
});

const body = await response.json().catch(() => null);
console.log(
  JSON.stringify(
    {
      status: response.status,
      success: body?.success,
      result: body?.result ?? null,
      errors: body?.errors ?? null,
    },
    null,
    2,
  ),
);

if (!response.ok) process.exitCode = 1;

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

const response = await fetch(
  'https://api.cloudflare.com/client/v4/zones?per_page=50',
  { headers: { Authorization: `Bearer ${token}` } },
);
const body = await response.json().catch(() => null);

console.log(
  JSON.stringify(
    {
      status: response.status,
      zones: (body?.result ?? []).map((zone) => ({
        id: zone.id,
        name: zone.name,
        status: zone.status,
      })),
      errors: body?.errors ?? null,
    },
    null,
    2,
  ),
);

if (!response.ok) process.exitCode = 1;

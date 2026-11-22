import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, appendFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const serverDir = resolve(here, '..');
const devVarsPath = resolve(serverDir, '.dev.vars');
const wranglerJs = resolve(serverDir, 'node_modules/wrangler/bin/wrangler.js');

let pepper = process.env.AUTH_CODE_PEPPER ?? '';
if (!pepper && existsSync(devVarsPath)) {
  const match = /^AUTH_CODE_PEPPER=(.+)$/m.exec(
    readFileSync(devVarsPath, 'utf8'),
  );
  pepper = match?.[1]?.trim() ?? '';
}
if (!pepper) pepper = randomBytes(32).toString('base64url');

if (!existsSync(devVarsPath)) {
  appendFileSync(
    devVarsPath,
    [
      'ALLOWED_ORIGINS=http://localhost:8081,https://hero-card-game.pages.dev',
      `AUTH_CODE_PEPPER=${pepper}`,
      '',
    ].join('\n'),
  );
} else {
  const content = readFileSync(devVarsPath, 'utf8');
  if (!/^AUTH_CODE_PEPPER=/m.test(content)) {
    appendFileSync(
      devVarsPath,
      `${content.endsWith('\n') || content.length === 0 ? '' : '\n'}AUTH_CODE_PEPPER=${pepper}\n`,
    );
  }
}

const result = spawnSync(
  process.execPath,
  [wranglerJs, 'secret', 'put', 'AUTH_CODE_PEPPER'],
  { cwd: serverDir, input: pepper, encoding: 'utf8' },
);

const sanitize = (value) =>
  (value ?? '').split(pepper).join('<redacted>');

process.stdout.write(sanitize(result.stdout));
process.stderr.write(sanitize(result.stderr));

if (result.status !== 0) process.exit(result.status ?? 1);
console.log('AUTH_CODE_PEPPER configurado en local y en el Worker.');

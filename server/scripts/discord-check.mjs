const base = process.env.API_URL ?? 'https://heroes-api.heroes-server.workers.dev';

const response = await fetch(`${base}/v1/auth/discord`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    code: 'invalid-code',
    redirectUri: 'https://hero-card-game.pages.dev/auth/discord',
  }),
});
const body = await response.json().catch(() => null);

if (response.status === 503 && body?.error?.code === 'discord_not_configured') {
  console.log('Discord listo pero sin Client ID/Secret configurado.');
} else if (response.status === 401) {
  console.log('Discord configurado y rechaza un código inválido.');
} else {
  throw new Error(
    `Respuesta inesperada: ${response.status} ${body?.error?.code ?? ''}`,
  );
}

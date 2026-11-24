const base = process.env.API_URL ?? 'https://heroes-api.heroes-server.workers.dev';

const response = await fetch(`${base}/v1/auth/google`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ idToken: 'x'.repeat(40) }),
});
const body = await response.json().catch(() => null);

if (response.status === 503 && body?.error?.code === 'google_not_configured') {
  console.log('Google listo pero sin Client ID configurado.');
} else if (response.status === 401) {
  console.log('Google configurado y rechaza un token inválido.');
} else {
  throw new Error(
    `Respuesta inesperada: ${response.status} ${body?.error?.code ?? ''}`,
  );
}

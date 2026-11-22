const base = process.env.API_URL ?? 'https://heroes-api.heroes-server.workers.dev';

async function main() {
  const login = await fetch(`${base}/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'pages_s9eslu', password: 'secreto123' }),
  });
  const loginBody = await login.json();
  if (!login.ok || !loginBody.ok) {
    throw new Error(`Login ${login.status}: ${loginBody?.error?.message ?? 'sin detalle'}`);
  }

  const { token } = loginBody.data;

  const me = await fetch(`${base}/v1/me`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const meBody = await me.json();
  if (!me.ok || !meBody.ok) {
    throw new Error(`/me ${me.status}: ${meBody?.error?.message ?? 'sin detalle'}`);
  }

  const logout = await fetch(`${base}/v1/auth/logout`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });

  const after = await fetch(`${base}/v1/me`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  console.log({
    login: login.status,
    me: me.status,
    username: meBody.data.username,
    tokens: meBody.data.tokens,
    record: meBody.data.record,
    deck: meBody.data.deckIds.length,
    logout: logout.status,
    afterLogout: after.status,
  });

  if (after.status !== 401) throw new Error('La sesión no se invalidó');
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});

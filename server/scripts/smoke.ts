const BASE = process.env.API_URL ?? 'http://127.0.0.1:8787';

interface ApiEnvelope<T> {
  ok: boolean;
  data?: T;
  error?: { code: string; message: string };
}

async function request<T>(
  path: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
    expectStatus?: number;
  } = {},
): Promise<T> {
  const response = await fetch(`${BASE}${path}`, {
    method: options.method ?? 'GET',
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: AbortSignal.timeout(30_000),
  });

  const payload = (await response.json().catch(() => null)) as ApiEnvelope<T> | null;
  const expected = options.expectStatus ?? 200;
  if (response.status !== expected) {
    throw new Error(
      `${options.method ?? 'GET'} ${path} → HTTP ${response.status}: ${payload?.error?.message ?? 'sin detalle'}`,
    );
  }
  if (!payload?.ok) {
    throw new Error(`${path} → ${payload?.error?.code ?? 'invalid_response'}`);
  }
  return payload.data as T;
}

async function waitForHealth(): Promise<void> {
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${BASE}/health`, {
        signal: AbortSignal.timeout(3_000),
      });
      if (response.ok) return;
    } catch {
      // El Worker todavía está arrancando.
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`El Worker no respondió en ${BASE}/health`);
}

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

interface Snapshot {
  id: string;
  username: string;
  tokens: number;
  ownedHeroIds: number[];
  deckIds: number[];
  record: { wins: number; losses: number; draws: number; matches: number };
  tutorial: { singleBought: boolean; fiveBought: boolean; completed: boolean };
}

interface AuthPayload {
  user: Snapshot;
  token: string;
  expiresAt: string;
}

interface Purchase {
  openingId: string;
  cards: { hero: { id: number }; duplicate: boolean }[];
  newCount: number;
  duplicateCount: number;
  refund: number;
  spent: number;
  tokens: number;
  tutorial: Snapshot['tutorial'];
  replayed: boolean;
}

async function main() {
  console.log(`Probando ${BASE}`);
  await waitForHealth();
  console.log('  ✓ /health');

  const catalog = await request<{ count: number; heroes: { id: number }[] }>(
    '/v1/catalog',
  );
  assert(catalog.count >= 500, `Catálogo inesperadamente pequeño: ${catalog.count}`);
  console.log(`  ✓ /v1/catalog (${catalog.count} héroes)`);

  const suffix = Date.now().toString(36).slice(-6);
  const username = `smoke_${suffix}`;
  const password = 'secreto123';

  const registered = await request<AuthPayload>('/v1/auth/register', {
    method: 'POST',
    body: { username, password, email: `${username}@example.com` },
    expectStatus: 201,
  });
  assert(registered.user.tokens === 50, `Tokens iniciales: ${registered.user.tokens}`);
  assert(registered.user.ownedHeroIds.length === 0, 'La cuenta nueva debe empezar vacía');
  console.log(`  ✓ /v1/auth/register (${username})`);

  const me = await request<Snapshot>('/v1/me', { token: registered.token });
  assert(me.tokens === 50, 'Snapshot inicial incorrecto');
  console.log('  ✓ /v1/me');

  const key1 = `smoke-${suffix}-a`;
  const first = await request<Purchase>('/v1/shop/purchase', {
    method: 'POST',
    token: registered.token,
    body: { offerId: 'pack1', idempotencyKey: key1 },
  });
  assert(first.cards.length === 5, `Sobre de 5 cartas: ${first.cards.length}`);
  assert(first.newCount === 5, `Cartas nuevas: ${first.newCount}`);
  assert(first.spent === 10 && first.tokens === 40, `Tokens tras pack1: ${first.tokens}`);
  assert(first.tutorial.singleBought, 'El tutorial debe marcar el sobre de 1');
  console.log(`  ✓ /v1/shop/purchase pack1 (${first.newCount} nuevas, ${first.tokens} tokens)`);

  const replay = await request<Purchase>('/v1/shop/purchase', {
    method: 'POST',
    token: registered.token,
    body: { offerId: 'pack1', idempotencyKey: key1 },
  });
  assert(replay.replayed, 'La compra repetida debe ser idempotente');
  assert(replay.tokens === 40, `La compra repetida no debe cobrar: ${replay.tokens}`);
  console.log('  ✓ idempotencia de compra');

  const blocked = await fetch(`${BASE}/v1/shop/purchase`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${registered.token}`,
    },
    body: JSON.stringify({ offerId: 'pack1', idempotencyKey: `smoke-${suffix}-b` }),
  });
  assert(blocked.status === 400, `El tutorial debía bloquear otro pack1: ${blocked.status}`);
  console.log('  ✓ bloqueo del tutorial');

  const pack5 = await request<Purchase>('/v1/shop/purchase', {
    method: 'POST',
    token: registered.token,
    body: { offerId: 'pack5', idempotencyKey: `smoke-${suffix}-c` },
  });
  assert(pack5.newCount === 25, `Pack de 5 debe dar 25 nuevas: ${pack5.newCount}`);
  assert(pack5.tokens === 0, `Tokens tras pack5: ${pack5.tokens}`);
  assert(pack5.tutorial.completed, 'El tutorial debe completarse');
  console.log(`  ✓ /v1/shop/purchase pack5 (${pack5.newCount} nuevas, ${pack5.tokens} tokens)`);

  const afterPacks = await request<Snapshot>('/v1/me', { token: registered.token });
  assert(afterPacks.ownedHeroIds.length === 30, `Colección: ${afterPacks.ownedHeroIds.length}`);
  assert(afterPacks.tutorial.completed, 'Tutorial incompleto');
  console.log('  ✓ colección persistida (30 cartas)');

  const matchId = `smoke-${suffix}-match`;
  const match = await request<{
    tokensAwarded: number;
    tokens: number;
    replayed: boolean;
    record: Snapshot['record'];
  }>('/v1/matches', {
    method: 'POST',
    token: registered.token,
    body: {
      mode: 'quick',
      result: 'win',
      combatsWon: 3,
      combatsLost: 1,
      clientMatchId: matchId,
    },
    expectStatus: 201,
  });
  assert(match.tokensAwarded === 15, `Recompensa: ${match.tokensAwarded}`);
  assert(match.tokens === 15, `Tokens tras partida: ${match.tokens}`);
  assert(match.record.wins === 1 && match.record.matches === 1, 'Récord incorrecto');
  console.log(`  ✓ /v1/matches (+${match.tokensAwarded} tokens)`);

  const matchReplay = await request<{ tokens: number; replayed: boolean }>(
    '/v1/matches',
    {
      method: 'POST',
      token: registered.token,
      body: {
        mode: 'quick',
        result: 'win',
        combatsWon: 3,
        combatsLost: 1,
        clientMatchId: matchId,
      },
      expectStatus: 201,
    },
  );
  assert(matchReplay.replayed && matchReplay.tokens === 15, 'Partida no idempotente');
  console.log('  ✓ idempotencia de partida');

  const deck = await request<Snapshot>('/v1/me/deck', {
    method: 'PUT',
    token: registered.token,
    body: { heroIds: afterPacks.ownedHeroIds },
  });
  assert(deck.deckIds.length === 30, `Mazo guardado: ${deck.deckIds.length}`);
  console.log('  ✓ /v1/me/deck (30 cartas)');

  const login = await request<AuthPayload>('/v1/auth/login', {
    method: 'POST',
    body: { username, password },
  });
  assert(login.user.tokens === 15, `Login con tokens: ${login.user.tokens}`);
  assert(login.user.deckIds.length === 30, 'El mazo no sobrevivió al login');
  console.log('  ✓ /v1/auth/login con snapshot');

  const ledger = await request<{ entries: { reason: string }[] }>('/v1/me/ledger', {
    token: login.token,
  });
  assert(ledger.entries.length >= 2, `Ledger vacío: ${ledger.entries.length}`);
  console.log(`  ✓ /v1/me/ledger (${ledger.entries.length} movimientos)`);

  await request('/v1/auth/logout', { method: 'POST', token: login.token });
  const afterLogout = await fetch(`${BASE}/v1/me`, {
    headers: { Authorization: `Bearer ${login.token}` },
  });
  assert(afterLogout.status === 401, `La sesión cerrada seguía válida: ${afterLogout.status}`);
  console.log('  ✓ /v1/auth/logout invalida el token');

  console.log('Smoke test OK');
}

main().catch((error) => {
  console.error('Smoke test FALLÓ:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});

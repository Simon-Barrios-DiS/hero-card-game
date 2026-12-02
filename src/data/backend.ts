import AsyncStorage from '@react-native-async-storage/async-storage';
import { applyBalanceOverride } from './balanceOverrides';
import type { Hero, MatchRecord } from '../game/types';
import type { PackOfferId, TutorialState } from '../game/shop';
import type { StoredUser } from './authStorage';

const RAW_API_URL = (process.env.EXPO_PUBLIC_API_URL ?? '').trim();
export const API_URL = RAW_API_URL.replace(/\/+$/, '');
export const BACKEND_ENABLED = API_URL.length > 0;

const SESSION_KEY = '@hero-card-game/session/v1';
const REQUEST_TIMEOUT_MS = 25_000;

export interface RemoteSnapshot {
  id: string;
  username: string;
  email: string | null;
  emailVerified: boolean;
  tokens: number;
  ownsAllCards: boolean;
  tutorial: TutorialState;
  record: MatchRecord;
  ownedHeroIds: number[];
  deckIds: number[];
  createdAt: string;
}

export interface RemoteAuth {
  user: RemoteSnapshot;
  token: string;
  expiresAt: string;
  emailDelivery?: 'sent' | 'stored' | 'failed' | 'skipped';
}

export interface RemotePackCard {
  hero: Hero;
  duplicate: boolean;
  refund: number;
}

export interface RemotePurchase {
  openingId: string;
  offerId: PackOfferId;
  packs: number;
  price: number;
  cards: RemotePackCard[];
  newCount: number;
  duplicateCount: number;
  refund: number;
  spent: number;
  tokens: number;
  tutorial: TutorialState;
  replayed: boolean;
  createdAt: string;
}

export interface RemoteMatch {
  matchId: string;
  tokens: number;
  tokensAwarded: number;
  replayed: boolean;
  record: MatchRecord;
}

interface ApiEnvelope<T> {
  ok: boolean;
  data?: T;
  error?: { code: string; message: string; details?: unknown };
}

export class BackendError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'BackendError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function request<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
    token?: string | null;
    body?: unknown;
  } = {},
): Promise<T> {
  if (!BACKEND_ENABLED) {
    throw new BackendError(0, 'backend_disabled', 'El backend no está configurado.');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(`${API_URL}${path}`, {
      method: options.method ?? 'GET',
      headers: {
        Accept: 'application/json',
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });

    const payload = (await response
      .json()
      .catch(() => null)) as ApiEnvelope<T> | null;

    if (!response.ok || !payload?.ok) {
      throw new BackendError(
        response.status,
        payload?.error?.code ?? 'http_error',
        payload?.error?.message ?? `La API respondió HTTP ${response.status}.`,
        payload?.error?.details,
      );
    }

    return payload.data as T;
  } catch (error) {
    if (error instanceof BackendError) throw error;
    if (error instanceof Error && error.name === 'AbortError') {
      throw new BackendError(0, 'timeout', 'La conexión con el servidor tardó demasiado.');
    }
    throw new BackendError(
      0,
      'network_error',
      'No se pudo conectar con el servidor.',
    );
  } finally {
    clearTimeout(timer);
  }
}

export function errorMessage(error: unknown): string {
  if (error instanceof BackendError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Ha ocurrido un error inesperado.';
}

export function toStoredUser(snapshot: RemoteSnapshot): StoredUser {
  return {
    id: snapshot.id,
    username: snapshot.username,
    email: snapshot.email ?? null,
    emailVerified: snapshot.emailVerified === true,
    passwordHash: '',
    passwordSalt: '',
    tokens: snapshot.tokens,
    ownsAllCards: snapshot.ownsAllCards,
    ownedHeroIds: snapshot.ownedHeroIds,
    deckIds: snapshot.deckIds,
    record: snapshot.record,
    tutorial: snapshot.tutorial,
    starterPlan: [],
    createdAt: Date.parse(snapshot.createdAt) || Date.now(),
  };
}

export async function loadSessionToken(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
}

export async function saveSessionToken(token: string): Promise<void> {
  try {
    await AsyncStorage.setItem(SESSION_KEY, token);
  } catch {
    // La sesión sigue viva en memoria aunque no se pueda persistir.
  }
}

export async function clearSessionToken(): Promise<void> {
  try {
    await AsyncStorage.removeItem(SESSION_KEY);
  } catch {
    // Sin consecuencia.
  }
}

export function registerRemote(
  username: string,
  password: string,
  email?: string,
): Promise<RemoteAuth> {
  return request<RemoteAuth>('/v1/auth/register', {
    method: 'POST',
    body: { username, password, ...(email ? { email } : {}) },
  });
}

export function loginRemote(
  identifier: string,
  password: string,
): Promise<RemoteAuth> {
  return request<RemoteAuth>('/v1/auth/login', {
    method: 'POST',
    body: { identifier, password },
  });
}

export function googleLoginRemote(idToken: string): Promise<RemoteAuth> {
  return request<RemoteAuth>('/v1/auth/google', {
    method: 'POST',
    body: { idToken },
  });
}

export function discordLoginRemote(
  code: string,
  redirectUri: string,
): Promise<RemoteAuth> {
  return request<RemoteAuth>('/v1/auth/discord', {
    method: 'POST',
    body: { code, redirectUri },
  });
}

export function logoutRemote(token: string | null): Promise<unknown> {
  return request('/v1/auth/logout', { method: 'POST', token });
}

export function fetchMe(token: string): Promise<RemoteSnapshot> {
  return request<RemoteSnapshot>('/v1/me', { token });
}

export function verifyEmailRemote(
  token: string,
  code: string,
): Promise<RemoteSnapshot> {
  return request<RemoteSnapshot>('/v1/auth/email/verify', {
    method: 'POST',
    token,
    body: { code },
  });
}

export function resendEmailVerificationRemote(
  token: string,
): Promise<{ sent: boolean; delivery: string }> {
  return request('/v1/auth/email/resend', {
    method: 'POST',
    token,
  });
}

export function requestPasswordResetRemote(
  email: string,
): Promise<{ sent: boolean }> {
  return request('/v1/auth/password/forgot', {
    method: 'POST',
    body: { email },
  });
}

export function resetPasswordRemote(
  email: string,
  code: string,
  password: string,
): Promise<{ reset: boolean }> {
  return request('/v1/auth/password/reset', {
    method: 'POST',
    body: { email, code, password },
  });
}

export function requestEmailChangeRemote(
  token: string,
  email: string,
): Promise<{ sent: boolean; delivery: string }> {
  return request('/v1/me/email', {
    method: 'POST',
    token,
    body: { email },
  });
}

export function verifyEmailChangeRemote(
  token: string,
  code: string,
): Promise<RemoteSnapshot> {
  return request<RemoteSnapshot>('/v1/me/email/verify', {
    method: 'POST',
    token,
    body: { code },
  });
}

export async function fetchBackendCatalog(): Promise<{
  heroes: Hero[];
  updatedAt: number | null;
}> {
  const data = await request<{
    count: number;
    updatedAt: string | null;
    heroes: Hero[];
  }>('/v1/catalog');
  return {
    heroes: data.heroes.map((hero) => applyBalanceOverride(hero)),
    updatedAt: data.updatedAt ? Date.parse(data.updatedAt) : null,
  };
}

export async function purchaseRemote(
  token: string,
  offerId: PackOfferId,
  idempotencyKey: string,
): Promise<RemotePurchase> {
  const result = await request<RemotePurchase>('/v1/shop/purchase', {
    method: 'POST',
    token,
    body: { offerId, idempotencyKey },
  });
  return {
    ...result,
    cards: result.cards.map((card) => ({
      ...card,
      hero: applyBalanceOverride(card.hero),
    })),
  };
}

export function saveDeckRemote(
  token: string,
  heroIds: number[],
): Promise<RemoteSnapshot> {
  return request<RemoteSnapshot>('/v1/me/deck', {
    method: 'PUT',
    token,
    body: { heroIds },
  });
}

export function recordMatchRemote(
  token: string,
  payload: {
    mode: 'classic' | 'quick';
    result: 'win' | 'loss' | 'draw';
    combatsWon: number;
    combatsLost?: number;
    clientMatchId: string;
  },
): Promise<RemoteMatch> {
  return request<RemoteMatch>('/v1/matches', {
    method: 'POST',
    token,
    body: payload,
  });
}

export function createClientId(prefix: string): string {
  const random = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${random}`;
}

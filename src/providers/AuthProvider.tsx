import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { GAME } from '../game/config';
import { buildFilledDeck } from '../game/deckRules';
import {
  COMPLETED_TUTORIAL,
  EMPTY_TUTORIAL,
  type TutorialState,
} from '../game/shop';
import { SEED_HEROES } from '../data/seedHeroes';
import { applyBalanceOverride } from '../data/balanceOverrides';
import { emptyRecord, loadPreferences } from '../data/storage';
import {
  loadAccountStore,
  saveAccountStore,
  type StoredUser,
} from '../data/authStorage';
import {
  BACKEND_ENABLED,
  BackendError,
  clearSessionToken,
  discordLoginRemote,
  errorMessage,
  fetchMe,
  googleLoginRemote,
  loadSessionToken,
  loginRemote,
  logoutRemote,
  registerRemote,
  saveSessionToken,
  toStoredUser,
} from '../data/backend';
import { createSalt, hashPassword } from '../utils/password';
import type { MatchRecord } from '../game/types';

const USERNAME_PATTERN = /^[a-zA-Z0-9_]{3,16}$/;
const MIN_PASSWORD_LENGTH = 6;

export type AuthResult =
  | { ok: true; user: StoredUser }
  | { ok: false; error: string };

interface AuthContextValue {
  ready: boolean;
  currentUser: StoredUser | null;
  backendEnabled: boolean;
  sessionToken: string | null;
  login: (identifier: string, password: string) => Promise<AuthResult>;
  register: (username: string, password: string) => Promise<AuthResult>;
  loginWithGoogle: (idToken: string) => Promise<AuthResult>;
  loginWithDiscord: (code: string, redirectUri: string) => Promise<AuthResult>;
  logout: () => Promise<void>;
  updateCurrentUser: (updater: (user: StoredUser) => StoredUser) => void;
  refreshUser: () => Promise<StoredUser | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function normalizeUsername(username: string): string {
  return username.trim().toLowerCase();
}

interface NewUserOptions {
  id: string;
  username: string;
  email?: string | null;
  password: string;
  tokens?: number;
  ownsAllCards?: boolean;
  deckIds?: number[];
  record?: MatchRecord;
  tutorial?: TutorialState;
}

function createUser({
  id,
  username,
  email = null,
  password,
  tokens = GAME.startingTokens,
  ownsAllCards = false,
  deckIds = [],
  record = emptyRecord(),
  tutorial = { ...EMPTY_TUTORIAL },
}: NewUserOptions): StoredUser {
  const passwordSalt = createSalt();
  return {
    id,
    username,
    email,
    emailVerified: false,
    passwordHash: hashPassword(password, passwordSalt),
    passwordSalt,
    tokens,
    ownsAllCards,
    ownedHeroIds: [],
    deckIds,
    record,
    tutorial,
    starterPlan: [],
    createdAt: Date.now(),
  };
}

async function buildSeedUsers(): Promise<StoredUser[]> {
  const legacy = await loadPreferences();
  const legacyDeck =
    legacy && legacy.deckIds.length > 0
      ? legacy.deckIds.slice(0, GAME.deckSize)
      : buildFilledDeck([], SEED_HEROES.map((hero) => applyBalanceOverride(hero))).map(
          (hero) => hero.id,
        );

  return [
    createUser({
      id: 'user_coleccion',
      username: 'coleccion',
      password: 'coleccion123',
      tokens: 1000,
      ownsAllCards: true,
      deckIds: legacyDeck,
      record: legacy?.record,
      tutorial: { ...COMPLETED_TUTORIAL },
    }),
    createUser({
      id: 'user_novato',
      username: 'novato',
      password: 'novato123',
    }),
  ];
}

function createUserId(): string {
  return `user_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 8)}`;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  // Modo local (sin EXPO_PUBLIC_API_URL) para no romper el uso offline.
  const [users, setUsers] = useState<StoredUser[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);

  // Modo remoto (Neon a través de la API).
  const [remoteUser, setRemoteUser] = useState<StoredUser | null>(null);
  const [sessionToken, setSessionToken] = useState<string | null>(null);

  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;

    (async () => {
      if (BACKEND_ENABLED) {
        const token = await loadSessionToken();
        if (!active) return;
        if (token) {
          try {
            const snapshot = await fetchMe(token);
            if (!active) return;
            setSessionToken(token);
            setRemoteUser(toStoredUser(snapshot));
          } catch {
            await clearSessionToken();
          }
        }
        if (active) setReady(true);
        return;
      }

      const stored = await loadAccountStore();
      if (!active) return;

      if (stored) {
        setUsers(stored.users);
        setCurrentUserId(stored.currentUserId);
      } else {
        const seeded = await buildSeedUsers();
        if (!active) return;
        setUsers(seeded);
        setCurrentUserId(null);
      }

      setReady(true);
    })();

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!ready || BACKEND_ENABLED) return;
    void saveAccountStore({ users, currentUserId });
  }, [users, currentUserId, ready]);

  const applyRemoteAuth = useCallback(
    async (
      username: string,
      password: string,
      mode: 'login' | 'register',
    ) => {
      try {
        const auth =
          mode === 'login'
            ? await loginRemote(username, password)
            : await registerRemote(username, password);
        await saveSessionToken(auth.token);
        const user = toStoredUser(auth.user);
        setSessionToken(auth.token);
        setRemoteUser(user);
        return { ok: true as const, user };
      } catch (error) {
        return { ok: false as const, error: errorMessage(error) };
      }
    },
    [],
  );

  const login = useCallback(
    async (identifier: string, password: string): Promise<AuthResult> => {
      if (BACKEND_ENABLED) {
        return applyRemoteAuth(identifier, password, 'login');
      }

      const key = normalizeUsername(identifier);
      const user = users.find(
        (item) =>
          normalizeUsername(item.username) === key ||
          (item.email ? normalizeUsername(item.email) === key : false),
      );
      if (!user) {
        return { ok: false, error: 'Usuario o contraseña incorrectos.' };
      }
      const hash = hashPassword(password, user.passwordSalt);
      if (hash !== user.passwordHash) {
        return { ok: false, error: 'Usuario o contraseña incorrectos.' };
      }
      setCurrentUserId(user.id);
      return { ok: true, user };
    },
    [applyRemoteAuth, users],
  );

  const loginWithGoogle = useCallback(
    async (idToken: string): Promise<AuthResult> => {
      if (!BACKEND_ENABLED) {
        return { ok: false, error: 'El acceso con Google requiere el backend.' };
      }
      try {
        const auth = await googleLoginRemote(idToken);
        await saveSessionToken(auth.token);
        const user = toStoredUser(auth.user);
        setSessionToken(auth.token);
        setRemoteUser(user);
        return { ok: true, user };
      } catch (error) {
        return { ok: false, error: errorMessage(error) };
      }
    },
    [],
  );

  const loginWithDiscord = useCallback(
    async (code: string, redirectUri: string): Promise<AuthResult> => {
      if (!BACKEND_ENABLED) {
        return { ok: false, error: 'El acceso con Discord requiere el backend.' };
      }
      try {
        const auth = await discordLoginRemote(code, redirectUri);
        await saveSessionToken(auth.token);
        const user = toStoredUser(auth.user);
        setSessionToken(auth.token);
        setRemoteUser(user);
        return { ok: true, user };
      } catch (error) {
        return { ok: false, error: errorMessage(error) };
      }
    },
    [],
  );

  const register = useCallback(
    async (username: string, password: string): Promise<AuthResult> => {
      const cleanUsername = username.trim();

      if (!USERNAME_PATTERN.test(cleanUsername)) {
        return {
          ok: false,
          error: 'El usuario debe tener 3-16 letras, números o guiones bajos.',
        };
      }
      if (password.length < MIN_PASSWORD_LENGTH) {
        return {
          ok: false,
          error: `La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`,
        };
      }

      if (BACKEND_ENABLED) {
        return applyRemoteAuth(cleanUsername, password, 'register');
      }

      const key = normalizeUsername(cleanUsername);
      if (users.some((user) => normalizeUsername(user.username) === key)) {
        return { ok: false, error: 'Ese usuario ya existe.' };
      }

      const user = createUser({
        id: createUserId(),
        username: cleanUsername,
        password,
      });
      setUsers((previous) => [...previous, user]);
      setCurrentUserId(user.id);
      return { ok: true, user };
    },
    [applyRemoteAuth, users],
  );

  const logout = useCallback(async () => {
    if (BACKEND_ENABLED) {
      try {
        await logoutRemote(sessionToken);
      } catch {
        // Cerrar sesión localmente es suficiente.
      }
      await clearSessionToken();
      setSessionToken(null);
      setRemoteUser(null);
      return;
    }
    setCurrentUserId(null);
  }, [sessionToken]);

  const updateCurrentUser = useCallback(
    (updater: (user: StoredUser) => StoredUser) => {
      if (BACKEND_ENABLED) {
        setRemoteUser((previous) => (previous ? updater(previous) : previous));
        return;
      }
      if (!currentUserId) return;
      setUsers((previous) =>
        previous.map((user) =>
          user.id === currentUserId ? updater(user) : user,
        ),
      );
    },
    [currentUserId],
  );

  const refreshUser = useCallback(async (): Promise<StoredUser | null> => {
    if (!BACKEND_ENABLED) {
      return users.find((user) => user.id === currentUserId) ?? null;
    }
    if (!sessionToken) return null;
    try {
      const snapshot = await fetchMe(sessionToken);
      const user = toStoredUser(snapshot);
      setRemoteUser(user);
      return user;
    } catch (error) {
      if (error instanceof BackendError && error.status === 401) {
        await clearSessionToken();
        setSessionToken(null);
        setRemoteUser(null);
      }
      return null;
    }
  }, [currentUserId, sessionToken, users]);

  const currentUser = useMemo(() => {
    if (BACKEND_ENABLED) return remoteUser;
    return users.find((user) => user.id === currentUserId) ?? null;
  }, [currentUserId, remoteUser, users]);

  const value = useMemo<AuthContextValue>(
    () => ({
      ready,
      currentUser,
      backendEnabled: BACKEND_ENABLED,
      sessionToken,
      login,
      register,
      loginWithGoogle,
      loginWithDiscord,
      logout,
      updateCurrentUser,
      refreshUser,
    }),
    [
      ready,
      currentUser,
      sessionToken,
      login,
      register,
      loginWithGoogle,
      loginWithDiscord,
      logout,
      updateCurrentUser,
      refreshUser,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth debe usarse dentro de AuthProvider.');
  }
  return context;
}

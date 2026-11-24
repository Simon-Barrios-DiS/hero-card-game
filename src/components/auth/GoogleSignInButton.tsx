import React, { useEffect, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { AppText } from '../ui/AppText';
import { useAuth } from '../../providers/AuthProvider';
import { colors, radii, spacing } from '../../theme';

const GOOGLE_CLIENT_ID = (
  process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID ?? ''
).trim();

export const GOOGLE_SIGNIN_ENABLED =
  Platform.OS === 'web' && GOOGLE_CLIENT_ID.length > 0;

interface CredentialResponse {
  credential?: string;
}

interface GoogleAccountsId {
  initialize: (config: {
    client_id: string;
    callback: (response: CredentialResponse) => void;
  }) => void;
  renderButton: (parent: HTMLElement, options: Record<string, unknown>) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: GoogleAccountsId;
      };
    };
  }
}

let scriptPromise: Promise<void> | null = null;

function loadGoogleScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Google solo está disponible en web.'));
  }
  if (window.google?.accounts?.id) return Promise.resolve();
  if (scriptPromise) return scriptPromise;

  scriptPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('No se pudo cargar Google.'));
    document.head.appendChild(script);
  });
  return scriptPromise;
}

export function GoogleSignInButton() {
  const { loginWithGoogle } = useAuth();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!GOOGLE_SIGNIN_ENABLED) return;
    let cancelled = false;

    loadGoogleScript()
      .then(() => {
        if (cancelled) return;
        const api = window.google?.accounts?.id;
        if (!api) throw new Error('Google no está disponible.');

        api.initialize({
          client_id: GOOGLE_CLIENT_ID,
          callback: async (response) => {
            if (!response.credential) {
              setError('Google no devolvió credenciales.');
              return;
            }
            setLoading(true);
            setError(null);
            const result = await loginWithGoogle(response.credential);
            if (!result.ok) setError(result.error);
            setLoading(false);
          },
        });

        const host = document.getElementById('google-signin-host');
        if (host) {
          api.renderButton(host, {
            theme: 'filled_black',
            size: 'large',
            text: 'continue_with',
            shape: 'pill',
            width: 300,
            logo_alignment: 'left',
          });
        }
      })
      .catch(() => {
        if (!cancelled) setError('No se pudo cargar Google.');
      });

    return () => {
      cancelled = true;
    };
  }, [loginWithGoogle]);

  if (!GOOGLE_SIGNIN_ENABLED) return null;

  return (
    <View style={styles.container}>
      <View style={styles.divider}>
        <View style={styles.line} />
        <AppText variant="caption" size={10} color={colors.textDim}>
          o
        </AppText>
        <View style={styles.line} />
      </View>
      <View nativeID="google-signin-host" style={styles.host} />
      {loading ? (
        <AppText variant="caption" size={10} color={colors.textMuted}>
          Conectando con Google…
        </AppText>
      ) : null}
      {error ? (
        <AppText variant="caption" size={10} color={colors.red} align="center">
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    gap: spacing.sm,
    width: '100%',
  },
  divider: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    width: '100%',
    maxWidth: 340,
  },
  line: {
    flex: 1,
    height: 1,
    backgroundColor: colors.border,
  },
  host: {
    minHeight: 44,
    width: '100%',
    maxWidth: 340,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
    overflow: 'hidden',
  },
});

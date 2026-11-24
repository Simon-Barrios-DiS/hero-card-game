import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  StyleSheet,
  View,
} from 'react-native';
import { router } from 'expo-router';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { AppText } from '../ui/AppText';
import { Button } from '../ui/Button';
import { useAuth } from '../../providers/AuthProvider';
import { colors, radii, spacing, withAlpha } from '../../theme';

function getInitialError(): string | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') {
    return 'Discord solo está disponible en la versión web por ahora.';
  }

  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');
  const state = params.get('state');
  const savedState = window.sessionStorage.getItem('discord_oauth_state');
  window.sessionStorage.removeItem('discord_oauth_state');

  if (!code) {
    return (
      params.get('error_description') ??
      'Discord no devolvió un código de autorización.'
    );
  }
  if (!state || !savedState || state !== savedState) {
    return 'La sesión de Discord no es válida. Inténtalo de nuevo.';
  }
  return null;
}

export function DiscordCallbackScreen() {
  const { loginWithDiscord } = useAuth();
  const [error, setError] = useState<string | null>(getInitialError);
  const started = useRef(false);

  useEffect(() => {
    if (started.current || error) return;
    started.current = true;

    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    if (!code) return;

    const redirectUri = `${window.location.origin}/auth/discord`;
    void loginWithDiscord(code, redirectUri).then((result) => {
      if (result.ok) {
        router.replace('/');
      } else {
        setError(result.error);
      }
    });
  }, [error, loginWithDiscord]);

  return (
    <View style={styles.root}>
      <View style={styles.card}>
        <View style={styles.icon}>
          <MaterialCommunityIcons
            name={error ? 'alert-circle-outline' : 'forum-outline'}
            size={30}
            color={error ? colors.red : colors.accent}
          />
        </View>
        <AppText variant="display" size={30} align="center">
          {error ? 'DISCORD' : 'CONECTANDO'}
        </AppText>
        {error ? (
          <AppText variant="body" color={colors.textMuted} align="center">
            {error}
          </AppText>
        ) : (
          <>
            <ActivityIndicator color={colors.accent} />
            <AppText variant="caption" color={colors.textMuted} align="center">
              Validando tu cuenta de Discord…
            </AppText>
          </>
        )}
        {error ? (
          <Button
            label="Volver al acceso"
            onPress={() => router.replace('/')}
            icon="chevron-left"
            variant="secondary"
            size="md"
            fullWidth
          />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.bgDeep,
    padding: spacing.lg,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  icon: {
    width: 62,
    height: 62,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: withAlpha(colors.accent, 0.35),
    backgroundColor: withAlpha(colors.accent, 0.08),
  },
});

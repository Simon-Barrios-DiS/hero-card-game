import React, { useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { AppText } from '../ui/AppText';
import { Button } from '../ui/Button';
import { colors, spacing } from '../../theme';

const DISCORD_CLIENT_ID = (
  process.env.EXPO_PUBLIC_DISCORD_CLIENT_ID ?? ''
).trim();

export const DISCORD_SIGNIN_ENABLED =
  Platform.OS === 'web' && DISCORD_CLIENT_ID.length > 0;

export function DiscordSignInButton() {
  const [error, setError] = useState<string | null>(null);

  if (!DISCORD_SIGNIN_ENABLED) return null;

  const handlePress = () => {
    try {
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      const state = Array.from(bytes)
        .map((byte) => byte.toString(16).padStart(2, '0'))
        .join('');
      window.sessionStorage.setItem('discord_oauth_state', state);

      const redirectUri = `${window.location.origin}/auth/discord`;
      const params = new URLSearchParams({
        client_id: DISCORD_CLIENT_ID,
        response_type: 'code',
        redirect_uri: redirectUri,
        scope: 'identify email',
        state,
        prompt: 'consent',
      });

      window.location.assign(
        `https://discord.com/oauth2/authorize?${params.toString()}`,
      );
    } catch {
      setError('No se pudo iniciar el acceso con Discord.');
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.divider}>
        <View style={styles.line} />
        <AppText variant="caption" size={10} color={colors.textDim}>
          o
        </AppText>
        <View style={styles.line} />
      </View>
      <Button
        label="Continuar con Discord"
        onPress={handlePress}
        icon="forum-outline"
        variant="secondary"
        size="md"
        fullWidth
      />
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
    width: '100%',
    maxWidth: 340,
    alignSelf: 'center',
    gap: spacing.sm,
  },
  divider: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    width: '100%',
  },
  line: {
    flex: 1,
    height: 1,
    backgroundColor: colors.border,
  },
});

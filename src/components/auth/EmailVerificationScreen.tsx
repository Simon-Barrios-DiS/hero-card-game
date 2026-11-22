import React, { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { ScrollScreen } from '../ui/Screen';
import { AppText } from '../ui/AppText';
import { Button } from '../ui/Button';
import { useAuth } from '../../providers/AuthProvider';
import {
  errorMessage,
  resendEmailVerificationRemote,
  verifyEmailRemote,
} from '../../data/backend';
import { colors, fonts, radii, spacing, withAlpha } from '../../theme';

export function EmailVerificationScreen() {
  const { currentUser, sessionToken, refreshUser, logout } = useAuth();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);

  const handleVerify = async () => {
    if (!sessionToken || submitting) return;
    if (!/^\d{6}$/.test(code.trim())) {
      setError('Escribe el código de 6 dígitos.');
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await verifyEmailRemote(sessionToken, code.trim());
      await refreshUser();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSubmitting(false);
    }
  };

  const handleResend = async () => {
    if (!sessionToken || resending) return;
    setResending(true);
    setError(null);
    setNotice(null);
    try {
      await resendEmailVerificationRemote(sessionToken);
      setNotice('Te enviamos un código nuevo. Revisa también la carpeta de spam.');
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setResending(false);
    }
  };

  return (
    <ScrollScreen
      contentContainerStyle={styles.content}
      accent="gold"
      edges={['top', 'bottom', 'left', 'right']}
    >
      <View style={styles.brand}>
        <View style={styles.mark}>
          <MaterialCommunityIcons
            name="email-check-outline"
            size={28}
            color={colors.gold}
          />
        </View>
        <AppText variant="display" size={36} align="center">
          VERIFICA TU CORREO
        </AppText>
        <AppText variant="caption" color={colors.textMuted} align="center">
          Enviamos un código de 6 dígitos a
        </AppText>
        <AppText variant="heading" size={16} color={colors.gold} align="center">
          {currentUser?.email ?? 'tu correo'}
        </AppText>
      </View>

      <View style={styles.card}>
        <View style={styles.field}>
          <AppText variant="label" size={8} color={colors.textDim}>
            CÓDIGO DE VERIFICACIÓN
          </AppText>
          <TextInput
            value={code}
            onChangeText={setCode}
            placeholder="000000"
            placeholderTextColor={colors.textDim}
            keyboardType="number-pad"
            maxLength={6}
            returnKeyType="go"
            onSubmitEditing={handleVerify}
            style={[styles.input, styles.codeInput]}
          />
        </View>

        {notice ? (
          <AppText variant="caption" size={11} color={colors.green}>
            {notice}
          </AppText>
        ) : null}
        {error ? (
          <AppText variant="caption" size={11} color={colors.red}>
            {error}
          </AppText>
        ) : null}

        <Button
          label="Verificar correo"
          onPress={handleVerify}
          icon="email-check-outline"
          size="md"
          fullWidth
          loading={submitting}
          disabled={code.trim().length !== 6}
        />

        <Pressable
          accessibilityRole="button"
          onPress={handleResend}
          disabled={resending}
          style={({ pressed }) => [styles.link, pressed ? styles.pressed : null]}
        >
          <AppText variant="caption" size={11} color={colors.accent}>
            {resending ? 'Enviando…' : 'Reenviar código'}
          </AppText>
        </Pressable>
      </View>

      <AppText variant="caption" size={10} color={colors.textDim} align="center">
        El código caduca en 15 minutos. Si no llega, revisa spam o vuelve a
        enviarlo.
      </AppText>

      <Pressable
        accessibilityRole="button"
        onPress={() => void logout()}
        style={({ pressed }) => [styles.link, pressed ? styles.pressed : null]}
      >
        <AppText variant="caption" size={10} color={colors.textMuted}>
          Cerrar sesión
        </AppText>
      </Pressable>
    </ScrollScreen>
  );
}

const styles = StyleSheet.create({
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xxl,
    gap: spacing.lg,
    maxWidth: 440,
    width: '100%',
    alignSelf: 'center',
  },
  brand: {
    alignItems: 'center',
    gap: spacing.xs,
  },
  mark: {
    width: 58,
    height: 58,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: withAlpha(colors.gold, 0.35),
    backgroundColor: withAlpha(colors.gold, 0.08),
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  card: {
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: spacing.md,
    gap: spacing.md,
  },
  field: {
    gap: 4,
  },
  input: {
    height: 44,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgSoft,
    paddingHorizontal: spacing.md,
    color: colors.text,
    fontFamily: fonts.condensed,
    fontSize: 15,
    letterSpacing: 0.3,
  },
  codeInput: {
    textAlign: 'center',
    fontSize: 24,
    letterSpacing: 8,
    fontFamily: fonts.condensedBold,
  },
  link: {
    alignItems: 'center',
    paddingVertical: 4,
  },
  pressed: {
    opacity: 0.75,
  },
});

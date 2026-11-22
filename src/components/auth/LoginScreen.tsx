import React, { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { ScrollScreen } from '../ui/Screen';
import { AppText } from '../ui/AppText';
import { Button } from '../ui/Button';
import { useAuth } from '../../providers/AuthProvider';
import {
  errorMessage,
  requestPasswordResetRemote,
  resetPasswordRemote,
} from '../../data/backend';
import { colors, fonts, radii, spacing, withAlpha } from '../../theme';

type AuthMode = 'login' | 'register' | 'forgot' | 'reset';

export function LoginScreen() {
  const { login, register, backendEnabled } = useAuth();
  const [mode, setMode] = useState<AuthMode>('login');
  const [identifier, setIdentifier] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError(null);
    setNotice(null);
  };

  const handleSubmit = async () => {
    if (submitting) return;
    setError(null);
    setNotice(null);

    if ((mode === 'register' || mode === 'reset') && password !== confirmation) {
      setError('Las contraseñas no coinciden.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'login') {
        const result = await login(identifier, password);
        if (!result.ok) setError(result.error);
      } else if (mode === 'register') {
        const result = await register(username, password, email);
        if (!result.ok) setError(result.error);
      } else if (mode === 'forgot') {
        if (!backendEnabled) {
          setError('La recuperación por correo requiere el backend.');
          return;
        }
        await requestPasswordResetRemote(email);
        setMode('reset');
        setResetCode('');
        setPassword('');
        setConfirmation('');
        setNotice('Si el correo existe, te enviamos un código de 6 dígitos.');
      } else {
        if (!backendEnabled) {
          setError('La recuperación por correo requiere el backend.');
          return;
        }
        await resetPasswordRemote(email, resetCode, password);
        setMode('login');
        setPassword('');
        setConfirmation('');
        setResetCode('');
        setNotice('Contraseña actualizada. Inicia sesión.');
      }
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSubmitting(false);
    }
  };

  const submitLabel =
    mode === 'login'
      ? 'Entrar'
      : mode === 'register'
        ? 'Crear cuenta'
        : mode === 'forgot'
          ? 'Enviar código'
          : 'Cambiar contraseña';

  const submitIcon =
    mode === 'login'
      ? 'login'
      : mode === 'register'
        ? 'account-plus-outline'
        : mode === 'forgot'
          ? 'email-outline'
          : 'lock-reset';

  return (
    <ScrollScreen
      contentContainerStyle={styles.content}
      accent="cyan"
      edges={['top', 'bottom', 'left', 'right']}
    >
      <View style={styles.brand}>
        <View style={styles.mark}>
          <MaterialCommunityIcons
            name="cards-playing-outline"
            size={26}
            color={colors.accent}
          />
        </View>
        <AppText variant="display" size={40} align="center">
          HERO CARD GAME
        </AppText>
        <AppText variant="caption" color={colors.textMuted} align="center">
          Beta 1.2 · Cuenta con correo · usuario o email
        </AppText>
      </View>

      <View style={styles.card}>
        <View style={styles.modeRow}>
          <ModeChip
            label="Entrar"
            active={mode === 'login'}
            onPress={() => switchMode('login')}
          />
          <ModeChip
            label="Crear cuenta"
            active={mode === 'register'}
            onPress={() => switchMode('register')}
          />
        </View>

        {mode === 'login' ? (
          <View style={styles.field}>
            <AppText variant="label" size={8} color={colors.textDim}>
              USUARIO O CORREO
            </AppText>
            <TextInput
              value={identifier}
              onChangeText={setIdentifier}
              placeholder="Tu usuario o correo"
              placeholderTextColor={colors.textDim}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="next"
              style={styles.input}
            />
          </View>
        ) : null}

        {mode === 'register' ? (
          <View style={styles.field}>
            <AppText variant="label" size={8} color={colors.textDim}>
              USUARIO
            </AppText>
            <TextInput
              value={username}
              onChangeText={setUsername}
              placeholder="3-16 letras, números o _"
              placeholderTextColor={colors.textDim}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="next"
              style={styles.input}
            />
          </View>
        ) : null}

        {mode === 'register' || mode === 'forgot' || mode === 'reset' ? (
          <View style={styles.field}>
            <AppText variant="label" size={8} color={colors.textDim}>
              CORREO
            </AppText>
            <TextInput
              value={email}
              onChangeText={setEmail}
              placeholder="tu@correo.com"
              placeholderTextColor={colors.textDim}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              returnKeyType="next"
              style={styles.input}
            />
          </View>
        ) : null}

        {mode === 'reset' ? (
          <View style={styles.field}>
            <AppText variant="label" size={8} color={colors.textDim}>
              CÓDIGO DE 6 DÍGITOS
            </AppText>
            <TextInput
              value={resetCode}
              onChangeText={setResetCode}
              placeholder="000000"
              placeholderTextColor={colors.textDim}
              keyboardType="number-pad"
              maxLength={6}
              returnKeyType="next"
              style={styles.input}
            />
          </View>
        ) : null}

        {mode !== 'forgot' ? (
          <View style={styles.field}>
            <AppText variant="label" size={8} color={colors.textDim}>
              {mode === 'reset' ? 'NUEVA CONTRASEÑA' : 'CONTRASEÑA'}
            </AppText>
            <TextInput
              value={password}
              onChangeText={setPassword}
              placeholder="Mínimo 6 caracteres"
              placeholderTextColor={colors.textDim}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType={mode === 'login' ? 'go' : 'next'}
              onSubmitEditing={mode === 'login' ? handleSubmit : undefined}
              style={styles.input}
            />
          </View>
        ) : null}

        {mode === 'register' || mode === 'reset' ? (
          <View style={styles.field}>
            <AppText variant="label" size={8} color={colors.textDim}>
              REPITE LA CONTRASEÑA
            </AppText>
            <TextInput
              value={confirmation}
              onChangeText={setConfirmation}
              placeholder="Otra vez"
              placeholderTextColor={colors.textDim}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="go"
              onSubmitEditing={handleSubmit}
              style={styles.input}
            />
          </View>
        ) : null}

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
          label={submitLabel}
          onPress={handleSubmit}
          icon={submitIcon}
          size="md"
          fullWidth
          loading={submitting}
        />

        {mode === 'login' ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => switchMode('forgot')}
            style={({ pressed }) => [styles.link, pressed ? styles.pressed : null]}
          >
            <AppText variant="caption" size={11} color={colors.accent}>
              ¿Olvidaste tu contraseña?
            </AppText>
          </Pressable>
        ) : null}

        {mode === 'forgot' || mode === 'reset' ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => switchMode('login')}
            style={({ pressed }) => [styles.link, pressed ? styles.pressed : null]}
          >
            <AppText variant="caption" size={11} color={colors.textMuted}>
              Volver a iniciar sesión
            </AppText>
          </Pressable>
        ) : null}
      </View>

      {backendEnabled ? (
        <View style={styles.demo}>
          <AppText variant="label" size={8} color={colors.textDim}>
            CUENTA EN LA NUBE
          </AppText>
          <AppText variant="caption" size={10} color={colors.textMuted}>
            Verificamos tu correo con un código de 6 dígitos. Tu colección,
            mazos y tokens se guardan en Neon.
          </AppText>
        </View>
      ) : (
        <View style={styles.demo}>
          <AppText variant="label" size={8} color={colors.textDim}>
            CUENTAS DE PRUEBA
          </AppText>
          <AppText variant="caption" size={10} color={colors.textMuted}>
            coleccion · coleccion123 — todas las cartas
          </AppText>
          <AppText variant="caption" size={10} color={colors.textMuted}>
            novato · novato123 — cuenta de prueba con 50 tokens iniciales
          </AppText>
        </View>
      )}
    </ScrollScreen>
  );
}

function ModeChip({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.modeChip,
        active ? styles.modeChipActive : null,
        pressed ? styles.pressed : null,
      ]}
    >
      <AppText
        variant="label"
        size={9}
        color={active ? colors.accent : colors.textMuted}
      >
        {label}
      </AppText>
    </Pressable>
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
    width: 54,
    height: 54,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: withAlpha(colors.accent, 0.35),
    backgroundColor: withAlpha(colors.accent, 0.08),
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
  modeRow: {
    flexDirection: 'row',
    gap: 4,
    padding: 3,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.025)',
  },
  modeChip: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 7,
    borderRadius: radii.sm,
  },
  modeChipActive: {
    backgroundColor: withAlpha(colors.accent, 0.12),
  },
  pressed: {
    opacity: 0.75,
  },
  link: {
    alignItems: 'center',
    paddingVertical: 4,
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
  demo: {
    gap: 2,
    paddingHorizontal: spacing.sm,
  },
});

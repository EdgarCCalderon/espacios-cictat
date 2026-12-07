/**
 * A-04: Login Administrativo CICTAT (/auth/admin).
 *
 * Acceso exclusivo para cuentas previamente autorizadas con `rol = 'administrador'`
 * en `perfiles_usuarios`. No permite autorregistro ni creación de cuentas admin.
 */
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, HelperText, Text, TextInput } from 'react-native-paper';

import {
  AuthErrorBanner,
  AuthRateLimitBanner,
  AuthScreenContainer,
} from '@/presentation/components/auth/AuthLayout';
import { BrushTitle } from '@/presentation/components/common/BrushTitle';
import {
  normalizarParametro,
  useAuthController,
} from '@/presentation/controllers/useAuthController';
import {
  cictatColors,
  getTerracottaShadow,
  radius,
  spacing,
} from '@/presentation/theme/cictatTheme';

export default function AdminAuthScreen() {
  const rawParams = useLocalSearchParams<{
    espacioId?: string;
    returnTo?: string;
    fecha?: string;
  }>();

  const espacioId = normalizarParametro(rawParams.espacioId);
  const fecha = normalizarParametro(rawParams.fecha);
  const returnTo = normalizarParametro(rawParams.returnTo) ?? (espacioId ? undefined : '/admin');

  const {
    cargando,
    error,
    bloqueado,
    tiempoRestanteTexto,
    intentosFallidos,
    errorCampo,
    limpiarMensajes,
    autenticarAdmin,
  } = useAuthController({ returnTo, espacioId, fecha });

  const [correo, setCorreo] = useState('');
  const [password, setPassword] = useState('');
  const [mostrarPassword, setMostrarPassword] = useState(false);

  const enviar = async () => {
    if (bloqueado || cargando) return;
    await autenticarAdmin({
      correo,
      password,
    });
  };

  const errCorreo = errorCampo('correo');
  const errPassword = errorCampo('password');

  return (
    <AuthScreenContainer etiquetaVolver="Perfiles">
      <View style={styles.header}>
        <View style={styles.badgeAdmin}>
          <MaterialCommunityIcons name="shield-account" size={16} color={cictatColors.ochre} />
          <Text variant="labelMedium" style={styles.badgeAdminTexto}>
            Encargado / Administrador CICTAT
          </Text>
        </View>

        <BrushTitle text="Gestión Administrativa" highlight="Administrativa" size="lg" />
        <Text variant="bodyMedium" style={styles.subtitulo}>
          Acceso exclusivo para personal previamente autorizado del CICTAT (aprobación de reservas,
          gestión de salas, cubículos y bitácora operativa).
        </Text>
      </View>

      <AuthRateLimitBanner
        bloqueado={bloqueado}
        tiempoRestante={tiempoRestanteTexto}
        intentosFallidos={intentosFallidos}
      />

      <AuthErrorBanner error={error} />

      <View style={[styles.formCard, getTerracottaShadow({ border: 'structural' })]}>
        <View style={styles.campoWrap}>
          <TextInput
            mode="outlined"
            label="Correo del Encargado / Administrador *"
            placeholder="encargado@ujat.mx"
            value={correo}
            onChangeText={(v) => {
              setCorreo(v);
              if (error) limpiarMensajes();
            }}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            error={!!errCorreo}
            disabled={cargando || bloqueado}
            left={<TextInput.Icon icon="email-lock-outline" />}
            style={styles.input}
          />
          {errCorreo ? (
            <HelperText type="error" visible padding="none">
              {errCorreo}
            </HelperText>
          ) : (
            <HelperText type="info" visible padding="none">
              Sólo cuentas dadas de alta con rol de administrador pueden acceder.
            </HelperText>
          )}
        </View>

        <View style={styles.campoWrap}>
          <TextInput
            mode="outlined"
            label="Contraseña *"
            placeholder="Mínimo 6 caracteres"
            value={password}
            onChangeText={(v) => {
              setPassword(v);
              if (error) limpiarMensajes();
            }}
            secureTextEntry={!mostrarPassword}
            autoCapitalize="none"
            autoCorrect={false}
            error={!!errPassword}
            disabled={cargando || bloqueado}
            left={<TextInput.Icon icon="lock-outline" />}
            right={
              <TextInput.Icon
                icon={mostrarPassword ? 'eye-off-outline' : 'eye-outline'}
                onPress={() => setMostrarPassword((v) => !v)}
                forceTextInputFocus={false}
              />
            }
            onSubmitEditing={() => void enviar()}
            style={styles.input}
          />
          {errPassword ? (
            <HelperText type="error" visible padding="none">
              {errPassword}
            </HelperText>
          ) : null}
        </View>

        <Button
          mode="contained"
          icon={bloqueado ? 'shield-lock-outline' : 'shield-key'}
          onPress={() => void enviar()}
          loading={cargando}
          disabled={cargando || bloqueado}
          buttonColor={cictatColors.terracotta}
          textColor="#FFFFFF"
          style={[styles.cta, getTerracottaShadow({ border: 'structural', intensity: 1.25 })]}
          contentStyle={styles.ctaContent}
          labelStyle={styles.ctaLabel}
        >
          {bloqueado ? `Bloqueado (${tiempoRestanteTexto})` : 'Ingresar como Administrador'}
        </Button>
      </View>
    </AuthScreenContainer>
  );
}

const styles = StyleSheet.create({
  header: { gap: spacing.sm + 2 },
  badgeAdmin: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
    backgroundColor: cictatColors.carbon,
    borderRadius: radius.pill,
    paddingVertical: spacing.xs + 1,
    paddingHorizontal: spacing.md,
  },
  badgeAdminTexto: { color: '#FFFFFF', fontWeight: '800' },
  subtitulo: { color: cictatColors.textSecondary },
  formCard: {
    backgroundColor: cictatColors.surfaceElevated,
    borderRadius: radius.lg,
    padding: spacing.lg + 2,
    gap: spacing.md,
  },
  campoWrap: { gap: 2 },
  input: { backgroundColor: cictatColors.surfaceElevated },
  cta: { borderRadius: radius.md, marginTop: spacing.xs },
  ctaContent: { paddingVertical: spacing.xs + 2 },
  ctaLabel: { fontWeight: '800', fontSize: 15 },
});

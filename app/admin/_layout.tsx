/**
 * Layout del módulo administrativo (/admin) — Guardián de Ruta estricto.
 *
 * - Verifica `!isLoading` e `isAdmin === true`.
 * - Al montar (o cambiar de usuario), revalida el perfil directamente contra
 *   Supabase (`repositorios.perfiles.obtenerPorId`) para evitar bypass de estado local.
 * - Si no está autenticado o no es administrador, redirige de inmediato con
 *   `<Redirect href="/" />` sin renderizar ningún componente administrativo,
 *   registrando `INTENTO_ACCESO_RUTA_ADMIN` si hay usuario autenticado sin rol admin.
 */
import { Redirect, Slot } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ActivityIndicator, Text } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';

import { repositorios } from '@/infrastructure/repositories';
import { TABLAS } from '@/infrastructure/supabase/tables';
import { useAuth } from '@/presentation/context/AuthContext';
import { cictatColors, spacing } from '@/presentation/theme/cictatTheme';

type EstadoVerificacion = 'pendiente' | 'autorizado' | 'denegado';

export default function AdminLayout() {
  const { user, perfil, isAdmin, isLoading } = useAuth();
  const [estadoRemoto, setEstadoRemoto] = useState<EstadoVerificacion>('pendiente');
  const eventoRegistradoRef = useRef<string | null>(null);

  const registrarIntentoNoAutorizado = (usuarioId: string, rolDetectado: string | null) => {
    if (eventoRegistradoRef.current === usuarioId) return;
    eventoRegistradoRef.current = usuarioId;
    void repositorios.auditoria.registrar({
      evento: 'INTENTO_ACCESO_RUTA_ADMIN',
      severidad: 'CRITICAL',
      usuario_id: usuarioId,
      tabla_afectada: TABLAS.perfilesUsuarios,
      detalle: {
        ruta: '/admin',
        rol_detectado: rolDetectado,
      },
    });
  };

  useEffect(() => {
    if (isLoading) return;

    if (!user) {
      setEstadoRemoto('denegado');
      return;
    }

    if (!isAdmin) {
      registrarIntentoNoAutorizado(user.id, perfil?.rol ?? null);
      setEstadoRemoto('denegado');
      return;
    }

    let cancelado = false;
    setEstadoRemoto('pendiente');

    repositorios.perfiles
      .obtenerPorId(user.id)
      .then((perfilRemoto) => {
        if (cancelado) return;
        if (perfilRemoto && perfilRemoto.rol === 'administrador') {
          setEstadoRemoto('autorizado');
        } else {
          registrarIntentoNoAutorizado(user.id, perfilRemoto?.rol ?? null);
          setEstadoRemoto('denegado');
        }
      })
      .catch(() => {
        if (cancelado) return;
        setEstadoRemoto('denegado');
      });

    return () => {
      cancelado = true;
    };
  }, [isLoading, user, isAdmin, perfil?.rol]);

  // Mientras carga sesión o se valida el rol directo contra Supabase: nunca renderizar <Slot />.
  if (isLoading) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.centro}>
          <ActivityIndicator size="large" color={cictatColors.verde1} />
          <Text variant="bodyMedium" style={styles.subtitulo}>
            Verificando permisos administrativos…
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  // Sin sesión o sin rol admin local: redirección inmediata sin renderizar UI administrativa.
  if (!user || !isAdmin || estadoRemoto === 'denegado') {
    return <Redirect href="/" />;
  }

  if (estadoRemoto === 'pendiente') {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.centro}>
          <ActivityIndicator size="large" color={cictatColors.verde1} />
          <Text variant="bodyMedium" style={styles.subtitulo}>
            Validando autorización en servidor…
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  return <Slot />;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: cictatColors.background },
  centro: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    gap: spacing.md,
  },
  subtitulo: { color: cictatColors.textSecondary },
});

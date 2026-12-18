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
import { Redirect, Slot, useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Text } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  RepositorioError,
  errorInfoDesde,
  repositorios,
  type ErrorInfo,
} from '@/infrastructure/repositories';
import { TABLAS } from '@/infrastructure/supabase/tables';
import { ErrorPanel } from '@/presentation/components/common/ErrorPanel';
import { useAuth } from '@/presentation/context/AuthContext';
import { cictatColors, radius, spacing } from '@/presentation/theme/cictatTheme';

type EstadoVerificacion = 'pendiente' | 'autorizado' | 'denegado' | 'error_red';

const esErrorPermisoOSesion = (err: unknown): boolean => {
  if (err instanceof RepositorioError) {
    return (
      err.status === 401 ||
      err.status === 403 ||
      err.code === '42501' ||
      err.code === 'PGRST301' ||
      err.code === 'PGRST302'
    );
  }
  return false;
};

export default function AdminLayout() {
  const router = useRouter();
  const { user, perfil, isAdmin, isLoading } = useAuth();
  const [estadoRemoto, setEstadoRemoto] = useState<EstadoVerificacion>('pendiente');
  const [errorVerificacion, setErrorVerificacion] = useState<ErrorInfo | null>(null);
  const [intentoVerificacion, setIntentoVerificacion] = useState(0);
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
      setErrorVerificacion(null);
      setEstadoRemoto('denegado');
      return;
    }

    if (!isAdmin) {
      setErrorVerificacion(null);
      registrarIntentoNoAutorizado(user.id, perfil?.rol ?? null);
      setEstadoRemoto('denegado');
      return;
    }

    let cancelado = false;
    setErrorVerificacion(null);
    setEstadoRemoto('pendiente');

    repositorios.perfiles
      .obtenerPorId(user.id)
      .then((perfilRemoto) => {
        if (cancelado) return;
        if (perfilRemoto && perfilRemoto.rol === 'administrador') {
          setErrorVerificacion(null);
          setEstadoRemoto('autorizado');
        } else {
          registrarIntentoNoAutorizado(user.id, perfilRemoto?.rol ?? null);
          setEstadoRemoto('denegado');
        }
      })
      .catch((err) => {
        if (cancelado) return;
        if (esErrorPermisoOSesion(err)) {
          setEstadoRemoto('denegado');
          return;
        }
        // Error transitorio de red o servidor: mantenemos fail-closed sin expulsar al admin
        // y ofrecemos un reintento explícito.
        setErrorVerificacion(errorInfoDesde('Verificación de sesión administrativa', err));
        setEstadoRemoto('error_red');
      });

    return () => {
      cancelado = true;
    };
  }, [isLoading, user, isAdmin, perfil?.rol, intentoVerificacion]);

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

  // Sin sesión o sin rol admin confirmado: redirección inmediata sin renderizar UI administrativa.
  if (!user || !isAdmin || estadoRemoto === 'denegado') {
    return <Redirect href="/" />;
  }

  // Fallo de conectividad transitorio: fail-closed (no se renderiza <Slot />) con botón Reintentar.
  if (estadoRemoto === 'error_red') {
    const info =
      errorVerificacion ??
      errorInfoDesde(
        'Verificación de sesión administrativa',
        new Error('No se pudo contactar al servidor para confirmar tus permisos administrativos.'),
      );

    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.centro}>
          <View style={styles.errorWrap}>
            <ErrorPanel
              error={info}
              titulo="No se pudo verificar tu sesión administrativa"
              onReintentar={() => setIntentoVerificacion((n) => n + 1)}
            />
            <Button
              mode="outlined"
              icon="arrow-left"
              onPress={() => router.replace('/')}
              textColor={cictatColors.carbon}
              style={styles.btnVolver}
              labelStyle={styles.btnVolverLabel}
            >
              Volver al catálogo
            </Button>
          </View>
        </View>
      </SafeAreaView>
    );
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
  errorWrap: {
    width: '100%',
    maxWidth: 520,
    gap: spacing.md,
  },
  btnVolver: {
    alignSelf: 'flex-start',
    borderRadius: radius.md,
    borderColor: cictatColors.carbon,
    borderWidth: 1.5,
  },
  btnVolverLabel: { fontWeight: '700' },
});

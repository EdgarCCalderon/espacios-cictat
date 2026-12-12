/**
 * Catálogo Digital de Espacios CICTAT (pantalla principal, pública).
 *
 * Vista MVC: no conoce Supabase; consume `useCatalogoController` y las reglas
 * de acceso del dominio. Los Cubículos 7-9 son visibles para todos pero sólo
 * accesibles para Alumnos de Posgrado / Administradores.
 */
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { ActivityIndicator, Text } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { Espacio } from '@/domain/models';
import { puedeAccederAEspacio } from '@/domain/usecases';
import { AccesoPosgradoDialog } from '@/presentation/components/common/AccesoDialogs';
import { BrushTitle } from '@/presentation/components/common/BrushTitle';
import { ErrorPanel } from '@/presentation/components/common/ErrorPanel';
import { EstadoVivoBadge } from '@/presentation/components/common/EstadoVivoBadge';
import { CatalogoFiltros } from '@/presentation/components/catalogo/CatalogoFiltros';
import { EspacioCard } from '@/presentation/components/catalogo/EspacioCard';
import { SesionButton } from '@/presentation/components/catalogo/SesionButton';
import { useAuth } from '@/presentation/context/AuthContext';
import { useCatalogoController } from '@/presentation/controllers/useCatalogoController';
import {
  cictatColors,
  getTerracottaShadow,
  radius,
  spacing,
} from '@/presentation/theme/cictatTheme';

export default function CatalogoScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { user, perfil, isAdmin, isLoading: authCargando } = useAuth();
  const rol = perfil?.rol ?? null;

  const {
    espacios,
    conteos,
    filtro,
    setFiltro,
    cargando,
    refrescando,
    error,
    estadoVivo,
    detalleVivo,
    recargar,
  } = useCatalogoController();

  const [espacioCandadoId, setEspacioCandadoId] = useState<string | null>(null);

  const irASelectorDeAcceso = useCallback(() => {
    setEspacioCandadoId(null);
    router.push('/auth/selector');
  }, [router]);

  const irALoginAlumnoPosgrado = useCallback(() => {
    const idDestino = espacioCandadoId;
    setEspacioCandadoId(null);
    router.push({
      pathname: '/auth/ujat',
      params: idDestino
        ? { rol: 'estudiante_posgrado', espacioId: idDestino }
        : { rol: 'estudiante_posgrado' },
    });
  }, [espacioCandadoId, router]);

  const abrirEspacio = useCallback(
    (espacio: Espacio) => {
      if (!espacio.esta_activo) return;
      if (!puedeAccederAEspacio(espacio, rol)) {
        // Mientras se resuelve el perfil no sabemos aún el rol: no molestar con el diálogo.
        if (authCargando) return;
        setEspacioCandadoId(espacio.id);
        return;
      }
      router.push({ pathname: '/espacio/[id]', params: { id: espacio.id } });
    },
    [rol, authCargando, router],
  );

  const dosColumnas = width >= 900;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refrescando}
            onRefresh={recargar}
            tintColor={cictatColors.terracotta}
            colors={[cictatColors.terracotta]}
          />
        }
      >
        {/* Barra superior: acceso a Panel de Administración (si es admin) + Mis Solicitudes + Guía de Uso + sesión */}
        <View style={styles.topBar}>
          <Pressable
            onPress={() => router.push('/guia')}
            accessibilityRole="button"
            accessibilityLabel="Ver Guía de Uso de Espacios CICTAT"
            style={({ pressed }) => [
              styles.guiaHeaderBtn,
              getTerracottaShadow({ border: 'structural', intensity: 0.8 }),
              pressed && styles.pressed,
            ]}
          >
            <MaterialCommunityIcons name="book-open-page-variant" size={17} color={cictatColors.verde1} />
            <Text variant="labelLarge" style={styles.guiaHeaderBtnTexto}>
              Guía de Uso de Espacios CICTAT
            </Text>
          </Pressable>

          {isAdmin ? (
            <Pressable
              onPress={() => router.push('/admin')}
              accessibilityRole="button"
              accessibilityLabel="Abrir Panel de Administración"
              style={({ pressed }) => [
                styles.adminHeaderBtn,
                getTerracottaShadow({ border: 'structural', intensity: 1.1 }),
                pressed && styles.pressed,
              ]}
            >
              <MaterialCommunityIcons name="shield-crown" size={18} color="#FFFFFF" />
              <Text variant="labelLarge" style={styles.adminHeaderBtnTexto}>
                Panel de Administración
              </Text>
              <MaterialCommunityIcons name="arrow-right" size={16} color="#FFFFFF" />
            </Pressable>
          ) : null}
          {user ? (
            <Pressable
              onPress={() => router.push('/solicitud/mis-solicitudes')}
              accessibilityRole="button"
              accessibilityLabel="Mis Solicitudes de Reserva"
              style={({ pressed }) => [
                styles.misSolicitudesHeaderBtn,
                getTerracottaShadow({ border: 'structural', intensity: 0.9 }),
                pressed && styles.pressed,
              ]}
            >
              <MaterialCommunityIcons name="clipboard-text-clock" size={18} color={cictatColors.carbon} />
              <Text variant="labelLarge" style={styles.misSolicitudesHeaderBtnTexto}>
                Mis Solicitudes
              </Text>
            </Pressable>
          ) : null}
          <SesionButton onIniciarSesion={irASelectorDeAcceso} />
        </View>

        {/* Encabezado */}
        <View style={styles.header}>
          <BrushTitle text="Espacios CICTAT" highlight="CICTAT" size={width >= 600 ? 'xl' : 'lg'} />
          <Text variant="bodyLarge" style={styles.subtitulo}>
            Reserva de salas y cubículos de posgrado · CICTAT — UJAT
          </Text>
        </View>

        {/* Apartado interactivo: Banner de Guía de Uso */}
        <Pressable
          onPress={() => router.push('/guia')}
          accessibilityRole="button"
          accessibilityLabel="Abrir Guía de Uso de Espacios CICTAT"
          style={({ pressed }) => [
            styles.guiaBanner,
            getTerracottaShadow({ border: 'structural', intensity: 0.85 }),
            pressed && styles.pressed,
          ]}
        >
          <View style={styles.guiaBannerIcono}>
            <MaterialCommunityIcons name="school" size={26} color={cictatColors.verde1} />
          </View>
          <View style={styles.guiaBannerTextos}>
            <View style={styles.guiaBannerFilaTitulo}>
              <Text variant="titleSmall" style={styles.guiaBannerTitulo}>
                ¿Primera vez usando Espacios CICTAT?
              </Text>
              <View style={styles.guiaPill}>
                <Text variant="labelSmall" style={styles.guiaPillTexto}>
                  GUÍA DE USO DE ESPACIOS CICTAT
                </Text>
              </View>
            </View>
            <Text variant="bodySmall" style={styles.guiaBannerDesc}>
              Conoce los tipos de acceso, el paso a paso para reservar y las normas clave (24h de anticipación y hora de limpieza).
            </Text>
          </View>
          <View style={styles.guiaBannerAccion}>
            <Text variant="labelMedium" style={styles.guiaBannerAccionTexto}>
              Ver Guía
            </Text>
            <MaterialCommunityIcons name="arrow-right" size={16} color={cictatColors.verde1} />
          </View>
        </Pressable>

        {/* Filtros */}
        <CatalogoFiltros filtro={filtro} onChange={setFiltro} conteos={conteos} />

        <View style={styles.filaEstado}>
          <Text variant="labelMedium" style={styles.contador}>
            {espacios.length} espacio{espacios.length === 1 ? '' : 's'}
          </Text>
          <EstadoVivoBadge estado={estadoVivo} detalle={detalleVivo} />
        </View>

        {/* Contenido */}
        {cargando && espacios.length === 0 ? (
          <View style={styles.centro}>
            <ActivityIndicator animating color={cictatColors.terracotta} size="large" />
            <Text variant="bodyMedium" style={styles.muted}>
              Cargando catálogo…
            </Text>
          </View>
        ) : error && espacios.length === 0 ? (
          <ErrorPanel error={error} onReintentar={recargar} />
        ) : (
          <>
            {error ? <ErrorPanel error={error} compacto onReintentar={recargar} /> : null}

            {espacios.length === 0 ? (
              <View style={styles.centro}>
                <Text variant="bodyLarge" style={styles.muted}>
                  No hay espacios para mostrar en este filtro.
                </Text>
              </View>
            ) : (
              <View style={styles.grid}>
                {espacios.map((espacio) => (
                  <View key={espacio.id} style={dosColumnas ? styles.celdaDoble : styles.celda}>
                    <EspacioCard
                      espacio={espacio}
                      bloqueadoParaUsuario={!puedeAccederAEspacio(espacio, rol)}
                      onPress={abrirEspacio}
                    />
                  </View>
                ))}
              </View>
            )}
          </>
        )}

        <Text variant="bodySmall" style={styles.pie}>
          Las reservas requieren mínimo 24 horas de anticipación. Ventana operativa: lunes a viernes de 08:00 a 15:00 hrs.
        </Text>
      </ScrollView>

      <AccesoPosgradoDialog
        visible={!!espacioCandadoId}
        onDismiss={() => setEspacioCandadoId(null)}
        rolActual={rol}
        onIniciarSesion={irALoginAlumnoPosgrado}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: cictatColors.background },
  content: {
    padding: spacing.xl,
    gap: spacing.lg,
    width: '100%',
    maxWidth: 980,
    alignSelf: 'center',
    paddingBottom: spacing.xxxl,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    flexWrap: 'wrap',
    gap: spacing.sm + 2,
  },
  guiaHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
    backgroundColor: cictatColors.verde1Soft,
    borderColor: cictatColors.carbon,
    borderWidth: 1.5,
    borderRadius: radius.pill,
    paddingVertical: spacing.sm + 1,
    paddingHorizontal: spacing.md + 4,
  },
  guiaHeaderBtnTexto: {
    color: cictatColors.carbon,
    fontWeight: '800',
  },
  adminHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
    backgroundColor: cictatColors.verde1,
    borderColor: cictatColors.carbon,
    borderWidth: 1.5,
    borderRadius: radius.pill,
    paddingVertical: spacing.sm + 1,
    paddingHorizontal: spacing.md + 4,
  },
  adminHeaderBtnTexto: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  misSolicitudesHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
    backgroundColor: cictatColors.surfaceElevated,
    borderColor: cictatColors.carbon,
    borderWidth: 1.5,
    borderRadius: radius.pill,
    paddingVertical: spacing.sm + 1,
    paddingHorizontal: spacing.md + 4,
  },
  misSolicitudesHeaderBtnTexto: {
    color: cictatColors.carbon,
    fontWeight: '800',
  },
  pressed: { opacity: 0.8 },
  header: { gap: spacing.md },
  subtitulo: { color: cictatColors.textSecondary },

  guiaBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: cictatColors.surfaceElevated,
    borderRadius: radius.lg,
    padding: spacing.md + 2,
    gap: spacing.md,
  },
  guiaBannerIcono: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: cictatColors.verde1Soft,
    borderColor: cictatColors.verde1,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  guiaBannerTextos: {
    flex: 1,
    gap: 3,
  },
  guiaBannerFilaTitulo: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.xs + 2,
  },
  guiaBannerTitulo: {
    color: cictatColors.carbon,
    fontWeight: '800',
  },
  guiaPill: {
    backgroundColor: cictatColors.verde2,
    borderRadius: radius.pill,
    paddingHorizontal: 7,
    paddingVertical: 1,
  },
  guiaPillTexto: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 10,
    letterSpacing: 0.5,
  },
  guiaBannerDesc: {
    color: cictatColors.textSecondary,
    lineHeight: 18,
  },
  guiaBannerAccion: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: spacing.xs,
  },
  guiaBannerAccionTexto: {
    color: cictatColors.verde1,
    fontWeight: '800',
  },
  filaEstado: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    flexWrap: 'wrap',
  },
  contador: { color: cictatColors.textSecondary, fontWeight: '700' },
  centro: { alignItems: 'center', gap: spacing.md, paddingVertical: spacing.xxl },
  muted: { color: cictatColors.textSecondary, textAlign: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.lg },
  celda: { width: '100%' },
  celdaDoble: { width: '48.5%' },
  pie: { color: cictatColors.textSecondary, textAlign: 'center', marginTop: spacing.md },
});

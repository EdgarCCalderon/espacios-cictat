/**
 * Vista 5 del Panel Administrativo — Monitor de Seguridad y Logs (`security_audit_logs`).
 *
 * Muestra:
 *  - Contadores de eventos en las últimas 24 horas: CRITICAL, WARNING e INFO.
 *  - Filtros por severidad (`Todas`, `CRITICAL`, `WARNING`, `INFO`) + botón de refresco manual.
 *  - Listado cronológico con fecha/hora exacta, badge de severidad, nombre del evento,
 *    tabla afectada, usuario involucrado enriquecido y bloque JSON formateado de `detalle`.
 */
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Text } from 'react-native-paper';

import {
  ETIQUETA_ROL,
  type ResumenSeguridad24h,
  type SecurityAuditLogItem,
  type SeveridadSeguridad,
} from '@/domain/models';
import { esEventoSospechoso } from '../../controllers/PanelAdminController';
import type { FiltroSeveridadSeguridad } from '../../controllers/usePanelAdminController';
import {
  cictatColors,
  getTerracottaShadow,
  radius,
  spacing,
} from '../../theme/cictatTheme';

export interface SeguridadLogsViewProps {
  logs: SecurityAuditLogItem[];
  resumen24h: ResumenSeguridad24h;
  filtroSeveridad: FiltroSeveridadSeguridad;
  onChangeFiltro: (filtro: FiltroSeveridadSeguridad) => void;
  cargando: boolean;
  onRefrescar: () => Promise<void>;
}

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

const FILTROS_SEVERIDAD: {
  id: FiltroSeveridadSeguridad;
  label: string;
  icono: IconName;
}[] = [
  { id: 'todas', label: 'Todas', icono: 'format-list-bulleted' },
  { id: 'CRITICAL', label: 'CRITICAL', icono: 'shield-alert' },
  { id: 'WARNING', label: 'WARNING', icono: 'alert-outline' },
  { id: 'INFO', label: 'INFO', icono: 'shield-check-outline' },
];

const estiloSeveridad = (severidad: string) => {
  const s = String(severidad || '').toUpperCase();
  if (s === 'CRITICAL') {
    return {
      etiqueta: 'CRITICAL' as SeveridadSeguridad,
      bg: cictatColors.danger,
      soft: cictatColors.dangerSoft,
      border: cictatColors.danger,
      icono: 'shield-alert' as IconName,
    };
  }
  if (s === 'WARNING') {
    return {
      etiqueta: 'WARNING' as SeveridadSeguridad,
      bg: cictatColors.warning,
      soft: cictatColors.warningSoft,
      border: cictatColors.warning,
      icono: 'alert-outline' as IconName,
    };
  }
  return {
    etiqueta: 'INFO' as SeveridadSeguridad,
    bg: cictatColors.verde1,
    soft: cictatColors.verde1Soft,
    border: cictatColors.verde1,
    icono: 'shield-check-outline' as IconName,
  };
};

const formatearDetalleJson = (detalle: SecurityAuditLogItem['detalle']): string | null => {
  if (detalle === null || detalle === undefined) return null;
  if (typeof detalle === 'string') {
    const trimmed = detalle.trim();
    if (!trimmed) return null;
    try {
      return JSON.stringify(JSON.parse(trimmed), null, 2);
    } catch {
      return trimmed;
    }
  }
  try {
    if (Object.keys(detalle).length === 0) return null;
    return JSON.stringify(detalle, null, 2);
  } catch {
    return String(detalle);
  }
};

const formatearFechaExacta = (iso: string): string => {
  try {
    return new Date(iso).toLocaleString('es-MX', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return iso;
  }
};

export const SeguridadLogsView: React.FC<SeguridadLogsViewProps> = ({
  logs,
  resumen24h,
  filtroSeveridad,
  onChangeFiltro,
  cargando,
  onRefrescar,
}) => {
  return (
    <View style={styles.contenedor}>
      {/* Cabecera */}
      <View style={[styles.seccionCard, getTerracottaShadow({ border: 'structural' })]}>
        <View style={styles.headerTop}>
          <View style={styles.headerTextos}>
            <View style={styles.tituloRow}>
              <MaterialCommunityIcons
                name="shield-search"
                size={22}
                color={cictatColors.verde1}
              />
              <Text variant="titleMedium" style={styles.titulo}>
                Monitor de Seguridad y Auditoría
              </Text>
            </View>
            <Text variant="bodySmall" style={styles.subtitulo}>
              Muestra únicamente actividad sospechosa (alertas CRITICAL y WARNING) y acciones de
              Administradores; se omiten los eventos rutinarios de usuarios regulares.
            </Text>
          </View>

          <Button
            mode="contained"
            icon="refresh"
            loading={cargando}
            disabled={cargando}
            onPress={() => void onRefrescar()}
            buttonColor={cictatColors.verde1}
            textColor="#FFFFFF"
            labelStyle={styles.boldBlanco}
          >
            Refrescar
          </Button>
        </View>
      </View>

      {/* Contadores de las últimas 24 horas */}
      <View style={styles.kpisGrid}>
        <View
          style={[
            styles.kpiCard,
            { backgroundColor: cictatColors.dangerSoft, borderColor: cictatColors.danger },
            getTerracottaShadow({ border: 'none', intensity: 0.65 }),
          ]}
        >
          <View style={styles.kpiTop}>
            <Text variant="labelMedium" style={[styles.kpiTitulo, { color: cictatColors.danger }]}>
              CRITICAL (24H)
            </Text>
            <MaterialCommunityIcons name="shield-alert" size={22} color={cictatColors.danger} />
          </View>
          <Text variant="headlineMedium" style={[styles.kpiValor, { color: cictatColors.danger }]}>
            {resumen24h.critical}
          </Text>
          <Text variant="bodySmall" style={styles.kpiSub}>
            Intentos no autorizados o escaladas
          </Text>
        </View>

        <View
          style={[
            styles.kpiCard,
            { backgroundColor: cictatColors.warningSoft, borderColor: cictatColors.warning },
            getTerracottaShadow({ border: 'none', intensity: 0.65 }),
          ]}
        >
          <View style={styles.kpiTop}>
            <Text variant="labelMedium" style={[styles.kpiTitulo, { color: '#9A3412' }]}>
              WARNING (24H)
            </Text>
            <MaterialCommunityIcons name="alert-outline" size={22} color={cictatColors.warning} />
          </View>
          <Text variant="headlineMedium" style={[styles.kpiValor, { color: '#9A3412' }]}>
            {resumen24h.warning}
          </Text>
          <Text variant="bodySmall" style={styles.kpiSub}>
            Fuerza bruta, rate limit o archivos bloqueados
          </Text>
        </View>

        <View
          style={[
            styles.kpiCard,
            { backgroundColor: cictatColors.verde1Soft, borderColor: cictatColors.verde1 },
            getTerracottaShadow({ border: 'none', intensity: 0.65 }),
          ]}
        >
          <View style={styles.kpiTop}>
            <Text variant="labelMedium" style={[styles.kpiTitulo, { color: cictatColors.verde1 }]}>
              INFO (24H)
            </Text>
            <MaterialCommunityIcons
              name="shield-check-outline"
              size={22}
              color={cictatColors.verde1}
            />
          </View>
          <Text variant="headlineMedium" style={[styles.kpiValor, { color: cictatColors.verde1 }]}>
            {resumen24h.info}
          </Text>
          <Text variant="bodySmall" style={styles.kpiSub}>
            Actividad de administradores
          </Text>
        </View>
      </View>

      {/* Filtros por severidad */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filtrosRow}
      >
        {FILTROS_SEVERIDAD.map((f) => {
          const activo = filtroSeveridad === f.id;
          return (
            <Pressable
              key={f.id}
              onPress={() => onChangeFiltro(f.id)}
              accessibilityRole="tab"
              accessibilityState={{ selected: activo }}
              style={[
                styles.filtroChip,
                activo && styles.filtroChipActivo,
                activo && f.id === 'CRITICAL' && { backgroundColor: cictatColors.danger },
                activo && f.id === 'WARNING' && { backgroundColor: cictatColors.warning },
                activo && f.id === 'INFO' && { backgroundColor: cictatColors.verde1 },
              ]}
            >
              <MaterialCommunityIcons
                name={f.icono}
                size={16}
                color={activo ? '#FFFFFF' : cictatColors.carbon}
              />
              <Text
                variant="labelMedium"
                style={[styles.filtroTexto, activo && styles.filtroTextoActivo]}
              >
                {f.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Listado cronológico de eventos */}
      <View style={[styles.seccionCard, getTerracottaShadow({ border: 'structural' })]}>
        <View style={styles.listaHeader}>
          <Text variant="titleMedium" style={styles.titulo}>
            Bitácora Cronológica ({logs.length}{' '}
            {logs.length === 1 ? 'registro' : 'registros'})
          </Text>
          <Text variant="labelSmall" style={styles.subtitulo}>
            Ordenado del más reciente al más antiguo
          </Text>
        </View>

        {cargando && logs.length === 0 ? (
          <View style={styles.estadoVacio}>
            <ActivityIndicator size="small" color={cictatColors.verde1} />
            <Text variant="bodySmall" style={styles.subtitulo}>
              Consultando bitácora de seguridad…
            </Text>
          </View>
        ) : logs.length === 0 ? (
          <View style={styles.estadoVacio}>
            <MaterialCommunityIcons
              name="shield-check-outline"
              size={38}
              color={cictatColors.verde1}
            />
            <Text variant="titleSmall" style={styles.titulo}>
              Sin eventos registrados
            </Text>
            <Text variant="bodySmall" style={styles.subtitulo}>
              No se encontraron eventos de seguridad para el filtro seleccionado.
            </Text>
          </View>
        ) : (
          <View style={styles.logsLista}>
            {logs.map((item) => {
              const sev = estiloSeveridad(item.severidad);
              const detalleJson = formatearDetalleJson(item.detalle);

              return (
                <View
                  key={item.id}
                  style={[
                    styles.logCard,
                    { borderLeftColor: sev.border },
                  ]}
                >
                  {/* Fila superior: severidad + evento + fecha exacta */}
                  <View style={styles.logTopRow}>
                    <View style={styles.logLeftMeta}>
                      <View style={[styles.sevBadge, { backgroundColor: sev.bg }]}>
                        <MaterialCommunityIcons name={sev.icono} size={13} color="#FFFFFF" />
                        <Text variant="labelSmall" style={styles.sevBadgeTexto}>
                          {sev.etiqueta}
                        </Text>
                      </View>

                      <Text variant="labelLarge" style={styles.eventoNombre} selectable>
                        {item.evento}
                      </Text>
                    </View>

                    <Text variant="labelSmall" style={styles.fechaTexto}>
                      {formatearFechaExacta(item.created_at)}
                    </Text>
                  </View>

                  {/* Fila de metadatos: origen (Sospechoso / Admin), tabla afectada y usuario */}
                  <View style={styles.metaFila}>
                    {esEventoSospechoso(item) ? (
                      <View style={styles.origenSospechosoChip}>
                        <MaterialCommunityIcons
                          name="account-alert-outline"
                          size={13}
                          color={cictatColors.danger}
                        />
                        <Text variant="labelSmall" style={styles.origenSospechosoTexto}>
                          Actividad sospechosa
                        </Text>
                      </View>
                    ) : (
                      <View style={styles.origenAdminChip}>
                        <MaterialCommunityIcons
                          name="shield-account-outline"
                          size={13}
                          color={cictatColors.verde1}
                        />
                        <Text variant="labelSmall" style={styles.origenAdminTexto}>
                          Administrador
                        </Text>
                      </View>
                    )}

                    {item.tabla_afectada ? (
                      <View style={styles.tablaChip}>
                        <MaterialCommunityIcons
                          name="table"
                          size={13}
                          color={cictatColors.textSecondary}
                        />
                        <Text variant="labelSmall" style={styles.tablaChipTexto}>
                          {item.tabla_afectada}
                        </Text>
                      </View>
                    ) : null}

                    <View style={styles.usuarioChip}>
                      <MaterialCommunityIcons
                        name="account-outline"
                        size={14}
                        color={cictatColors.carbon}
                      />
                      <Text variant="bodySmall" style={styles.usuarioTexto} numberOfLines={1}>
                        {item.usuario
                          ? `${item.usuario.nombre_completo} (${ETIQUETA_ROL[item.usuario.rol]}) · ${item.usuario.correo}`
                          : item.usuario_id
                            ? `Usuario ID: ${item.usuario_id}`
                            : 'Sistema / Sin sesión'}
                      </Text>
                    </View>
                  </View>

                  {/* Bloque JSON formateado y legible del campo detalle */}
                  {detalleJson ? (
                    <View style={styles.jsonBox}>
                      <Text variant="labelSmall" style={styles.jsonEtiqueta}>
                        DETALLE DEL EVENTO (JSON)
                      </Text>
                      <Text variant="bodySmall" style={styles.jsonCodigo} selectable>
                        {detalleJson}
                      </Text>
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  contenedor: { gap: spacing.lg },
  tituloRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs + 2 },
  titulo: { color: cictatColors.carbon, fontWeight: '800' },
  subtitulo: { color: cictatColors.textSecondary },
  boldBlanco: { color: '#FFFFFF', fontWeight: '800' },

  seccionCard: {
    backgroundColor: cictatColors.surfaceElevated,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.md,
  },
  headerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.md,
  },
  headerTextos: { flex: 1, minWidth: 240, gap: 4 },

  kpisGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
  },
  kpiCard: {
    flexGrow: 1,
    flexBasis: 190,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    padding: spacing.md + 2,
    gap: 4,
  },
  kpiTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  kpiTitulo: { fontWeight: '800', letterSpacing: 0.5 },
  kpiValor: { fontWeight: '900' },
  kpiSub: { color: cictatColors.textSecondary },

  filtrosRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingVertical: 2,
  },
  filtroChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: cictatColors.surfaceElevated,
    borderWidth: 1.5,
    borderColor: cictatColors.carbon,
    borderRadius: radius.pill,
    paddingVertical: spacing.xs + 2,
    paddingHorizontal: spacing.md,
  },
  filtroChipActivo: {
    backgroundColor: cictatColors.carbon,
  },
  filtroTexto: { color: cictatColors.carbon, fontWeight: '800' },
  filtroTextoActivo: { color: '#FFFFFF' },

  listaHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  estadoVacio: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xl,
    gap: spacing.xs,
  },

  logsLista: { gap: spacing.md },
  logCard: {
    backgroundColor: cictatColors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: cictatColors.borderSoft,
    borderLeftWidth: 4,
    padding: spacing.md,
    gap: spacing.sm,
  },
  logTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  logLeftMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.sm,
    flex: 1,
    minWidth: 200,
  },
  sevBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 2,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.pill,
  },
  sevBadgeTexto: {
    color: '#FFFFFF',
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  eventoNombre: {
    color: cictatColors.carbon,
    fontWeight: '800',
    fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }),
    fontSize: 13,
  },
  fechaTexto: {
    color: cictatColors.textSecondary,
    fontWeight: '600',
  },

  metaFila: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  origenSospechosoChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: cictatColors.dangerSoft,
    borderWidth: 1,
    borderColor: cictatColors.danger,
    borderRadius: radius.sm,
    paddingVertical: 2,
    paddingHorizontal: spacing.sm,
  },
  origenSospechosoTexto: {
    color: cictatColors.danger,
    fontWeight: '800',
  },
  origenAdminChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: cictatColors.verde1Soft,
    borderWidth: 1,
    borderColor: cictatColors.verde1,
    borderRadius: radius.sm,
    paddingVertical: 2,
    paddingHorizontal: spacing.sm,
  },
  origenAdminTexto: {
    color: cictatColors.verde1,
    fontWeight: '800',
  },
  tablaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: cictatColors.surfaceElevated,
    borderWidth: 1,
    borderColor: cictatColors.borderSoft,
    borderRadius: radius.sm,
    paddingVertical: 2,
    paddingHorizontal: spacing.sm,
  },
  tablaChipTexto: {
    color: cictatColors.textSecondary,
    fontWeight: '700',
    fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }),
  },
  usuarioChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
  },
  usuarioTexto: {
    color: cictatColors.carbon,
    fontWeight: '600',
  },

  jsonBox: {
    backgroundColor: cictatColors.surfaceElevated,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: cictatColors.borderSoft,
    padding: spacing.sm + 2,
    gap: 4,
  },
  jsonEtiqueta: {
    color: cictatColors.textSecondary,
    fontWeight: '800',
    letterSpacing: 0.5,
    fontSize: 10,
  },
  jsonCodigo: {
    fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }),
    color: cictatColors.carbon,
    fontSize: 11.5,
    lineHeight: 16,
  },
});

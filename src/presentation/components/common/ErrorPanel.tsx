/**
 * <ErrorPanel /> — Aviso discreto y amigable para el usuario cuando ocurre un error.
 *
 * Por defecto sólo muestra un mensaje breve y calmado junto al botón "Reintentar"
 * para no alarmar al cliente. El detalle técnico real (message, details, hint,
 * code, status y JSON completo) permanece colapsado bajo "Ver detalle técnico"
 * para depuración rápida.
 */
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React, { useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { Button, Text } from 'react-native-paper';

import type { ErrorInfo } from '@/infrastructure/repositories';
import { cictatColors, radius, spacing } from '../../theme/cictatTheme';

export interface ErrorPanelProps {
  error: ErrorInfo;
  titulo?: string;
  onReintentar?: () => void;
  /** Versión aún más compacta (banner) cuando ya hay datos en pantalla. */
  compacto?: boolean;
}

const MAX_DETALLES = 400;

export const ErrorPanel: React.FC<ErrorPanelProps> = ({ error, titulo, onReintentar, compacto }) => {
  const [verDetalle, setVerDetalle] = useState(false);
  const [verJson, setVerJson] = useState(false);
  const detalles =
    error.detalles && error.detalles.length > MAX_DETALLES
      ? error.detalles.slice(0, MAX_DETALLES) + '…'
      : error.detalles;

  return (
    <View
      accessibilityRole="alert"
      style={[styles.box, compacto && styles.compacto]}
    >
      <View style={styles.cabecera}>
        <MaterialCommunityIcons
          name="alert-circle-outline"
          size={20}
          color={cictatColors.ochre}
        />
        <View style={styles.textos}>
          <Text variant="titleSmall" style={styles.titulo}>
            {titulo ?? 'No se pudo cargar la información en este momento'}
          </Text>
          <Text variant="bodySmall" style={styles.subtitulo}>
            Se detectó un problema temporal de conexión. Intenta nuevamente en unos segundos.
          </Text>
        </View>
      </View>

      <View style={styles.acciones}>
        {onReintentar ? (
          <Button
            mode="contained"
            compact
            icon="refresh"
            onPress={onReintentar}
            buttonColor={cictatColors.verde1}
            textColor="#FFFFFF"
            style={styles.btn}
            labelStyle={styles.btnLabel}
          >
            Reintentar
          </Button>
        ) : null}

        <Pressable
          onPress={() => {
            setVerDetalle((v) => {
              if (v) setVerJson(false);
              return !v;
            });
          }}
          accessibilityRole="button"
          hitSlop={8}
        >
          <Text variant="labelSmall" style={styles.linkDiscreto}>
            {verDetalle ? 'Ocultar detalle técnico' : 'Ver detalle técnico'}
          </Text>
        </Pressable>
      </View>

      {verDetalle ? (
        <View style={styles.detalleCaja}>
          <Text variant="labelSmall" selectable style={styles.contextoTecnico}>
            {error.contexto}
          </Text>

          <Text variant="bodySmall" selectable style={styles.mensajeTecnico}>
            {error.mensaje}
          </Text>

          {detalles ? (
            <Text variant="bodySmall" selectable style={styles.mono}>
              <Text style={styles.bold}>details: </Text>
              {detalles}
            </Text>
          ) : null}

          {error.hint ? (
            <Text variant="bodySmall" selectable style={styles.mono}>
              <Text style={styles.bold}>hint: </Text>
              {error.hint}
            </Text>
          ) : null}

          {error.code || error.status !== null ? (
            <Text variant="bodySmall" selectable style={styles.mono}>
              {error.code ? `code: ${error.code}   ` : ''}
              {error.status !== null ? `status: ${error.status}` : ''}
            </Text>
          ) : null}

          <Pressable onPress={() => setVerJson((v) => !v)} accessibilityRole="button" hitSlop={8}>
            <Text variant="labelSmall" style={styles.link}>
              {verJson ? 'Ocultar JSON completo' : 'Ver JSON completo'}
            </Text>
          </Pressable>

          {verJson ? (
            <Text variant="bodySmall" selectable style={[styles.mono, styles.json]}>
              {error.json}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  box: {
    backgroundColor: cictatColors.surfaceElevated,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: cictatColors.borderSoft,
    padding: spacing.md,
    gap: spacing.sm,
  },
  compacto: { paddingVertical: spacing.sm + 2, paddingHorizontal: spacing.md },
  cabecera: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  textos: { flex: 1, gap: 2 },
  titulo: { color: cictatColors.carbon, fontWeight: '700' },
  subtitulo: { color: cictatColors.textSecondary },
  acciones: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.sm,
    paddingLeft: 28,
  },
  btn: { borderRadius: radius.pill },
  btnLabel: { fontWeight: '700', fontSize: 12 },
  linkDiscreto: {
    color: cictatColors.textSecondary,
    textDecorationLine: 'underline',
  },
  detalleCaja: {
    backgroundColor: cictatColors.surface,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: cictatColors.borderSoft,
    padding: spacing.sm + 2,
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  contextoTecnico: { color: cictatColors.textSecondary, fontWeight: '700' },
  mensajeTecnico: { color: cictatColors.carbon, fontWeight: '700' },
  bold: { fontWeight: '700' },
  mono: {
    color: cictatColors.textSecondary,
    fontSize: 11,
    fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }),
  },
  json: {
    backgroundColor: cictatColors.background,
    padding: spacing.sm,
    borderRadius: radius.sm,
  },
  link: { color: cictatColors.terracotta, fontWeight: '700', textDecorationLine: 'underline' },
});

export default ErrorPanel;

/**
 * <DateStrip /> — Selector de fecha: flechas ‹ › + tira horizontal de días.
 * Sin dependencias nativas extra (funciona igual en iOS, Android y Web).
 * Deshabilita sábados y domingos por defecto (días no laborales CICTAT).
 */
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React, { useEffect, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { IconButton, Text } from 'react-native-paper';

import type { ISODate } from '@/domain/models';
import {
  DURACION_BLOQUE_MIN,
  VENTANA_FIN_MIN,
  cumpleAnticipacion,
  desdeFechaISO,
  esFinDeSemana,
  formatearFechaLarga,
  nombreDia,
  nombreMes,
} from '@/domain/usecases';
import { cictatColors, radius, spacing } from '../../theme/cictatTheme';

const ANCHO = 62;
const GAP = spacing.sm;

export interface DateStripProps {
  dias: readonly ISODate[];
  seleccionado: ISODate;
  hoyISO: ISODate;
  onChange: (fecha: ISODate) => void;
  /** Cuando es `true` (por defecto), sábado y domingo se muestran deshabilitados y se saltan al navegar. */
  deshabilitarFinesDeSemana?: boolean;
}

export const DateStrip: React.FC<DateStripProps> = ({
  dias,
  seleccionado,
  hoyISO,
  onChange,
  deshabilitarFinesDeSemana = true,
}) => {
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const indice = dias.indexOf(seleccionado);

  useEffect(() => {
    if (indice < 0) return;
    scrollRef.current?.scrollTo({ x: Math.max(0, indice * (ANCHO + GAP) - 60), animated: true });
  }, [indice]);

  const buscarIndiceDestino = (desde: number, delta: -1 | 1): number => {
    if (desde < 0) return -1;
    let i = desde + delta;
    while (i >= 0 && i < dias.length) {
      if (!deshabilitarFinesDeSemana || !esFinDeSemana(dias[i])) return i;
      i += delta;
    }
    return -1;
  };

  const indiceAnterior = buscarIndiceDestino(indice, -1);
  const indiceSiguiente = buscarIndiceDestino(indice, 1);

  const ahora = new Date();

  return (
    <View style={styles.contenedor}>
      <View style={styles.cabecera}>
        <IconButton
          icon="chevron-left"
          size={22}
          disabled={indiceAnterior < 0}
          onPress={() => {
            if (indiceAnterior >= 0) onChange(dias[indiceAnterior]);
          }}
          accessibilityLabel="Día hábil anterior"
          iconColor={cictatColors.carbon}
        />
        <View style={styles.fechaWrap}>
          <MaterialCommunityIcons name="calendar" size={18} color={cictatColors.verde1} />
          <Text variant="titleSmall" style={styles.fechaLarga} numberOfLines={2}>
            {formatearFechaLarga(seleccionado)}
          </Text>
        </View>
        <IconButton
          icon="chevron-right"
          size={22}
          disabled={indiceSiguiente < 0}
          onPress={() => {
            if (indiceSiguiente >= 0) onChange(dias[indiceSiguiente]);
          }}
          accessibilityLabel="Siguiente día hábil"
          iconColor={cictatColors.carbon}
        />
      </View>

      <ScrollView
        ref={scrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.tira}
      >
        {dias.map((iso, i) => {
          const finDeSemana = esFinDeSemana(iso);
          const deshabilitado = deshabilitarFinesDeSemana && finDeSemana;
          const activo = iso === seleccionado && !deshabilitado;
          const esHoy = iso === hoyISO;
          const reservable =
            !deshabilitado && cumpleAnticipacion(iso, VENTANA_FIN_MIN - DURACION_BLOQUE_MIN, ahora);
          const dia = desdeFechaISO(iso).getDate();
          const mostrarMes = i === 0 || dia === 1;
          return (
            <Pressable
              key={iso}
              disabled={deshabilitado}
              onPress={() => {
                if (!deshabilitado) onChange(iso);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: activo, disabled: deshabilitado }}
              accessibilityLabel={
                formatearFechaLarga(iso) +
                (esHoy ? ', hoy' : '') +
                (deshabilitado ? ', fin de semana no laboral' : '')
              }
              style={[
                styles.pill,
                deshabilitado
                  ? styles.pillNoLaboral
                  : activo
                    ? styles.pillActivo
                    : styles.pillInactivo,
                !deshabilitado && !reservable && !activo && styles.pillMuted,
              ]}
            >
              <Text
                variant="labelSmall"
                style={[
                  styles.dow,
                  activo && styles.textoActivo,
                  deshabilitado && styles.textoNoLaboral,
                ]}
              >
                {nombreDia(iso, true).toUpperCase()}
              </Text>
              <Text
                variant="titleLarge"
                style={[
                  styles.num,
                  activo && styles.textoActivo,
                  deshabilitado && styles.textoNoLaboral,
                ]}
              >
                {dia}
              </Text>
              <Text
                variant="labelSmall"
                style={[
                  styles.mes,
                  activo && styles.textoActivo,
                  deshabilitado && styles.etiquetaNoLaboral,
                ]}
                numberOfLines={1}
              >
                {deshabilitado
                  ? 'NO LAB'
                  : esHoy
                    ? 'HOY'
                    : mostrarMes
                      ? nombreMes(iso, true).toUpperCase()
                      : ' '}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  contenedor: { gap: spacing.sm },
  cabecera: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  fechaWrap: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  fechaLarga: { color: cictatColors.carbon, fontWeight: '800', textTransform: 'capitalize', flexShrink: 1, textAlign: 'center' },
  tira: { gap: GAP, paddingVertical: spacing.xs, paddingHorizontal: spacing.xs },
  pill: {
    width: ANCHO,
    alignItems: 'center',
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: cictatColors.carbon,
    paddingVertical: spacing.sm,
  },
  pillInactivo: { backgroundColor: cictatColors.surfaceElevated },
  pillActivo: { backgroundColor: cictatColors.verde1 },
  pillMuted: { opacity: 0.5, borderStyle: 'dashed' },
  pillNoLaboral: {
    backgroundColor: cictatColors.surface,
    borderColor: cictatColors.borderSoft,
    borderStyle: 'dashed',
    opacity: 0.55,
  },
  dow: { color: cictatColors.textSecondary, fontWeight: '700', letterSpacing: 0.6 },
  num: { color: cictatColors.carbon, fontWeight: '800' },
  mes: { color: cictatColors.verde2, fontWeight: '800', letterSpacing: 0.6 },
  textoActivo: { color: '#FFFFFF' },
  textoNoLaboral: { color: cictatColors.textSecondary },
  etiquetaNoLaboral: { color: cictatColors.textSecondary, fontSize: 9, fontWeight: '800', letterSpacing: 0.3 },
});

export default DateStrip;

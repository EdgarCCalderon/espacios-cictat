/**
 * <EspacioCard /> — Tarjeta de un espacio en el catálogo digital.
 */
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';

import { obtenerImagenesEspacio, type Espacio } from '@/domain/models';
import { cictatColors, getTerracottaShadow, radius, spacing } from '../../theme/cictatTheme';
import { EspacioImage } from '../common/EspacioImage';
import { BadgeEstadoEspacio } from './Badges';

export interface EspacioCardProps {
  espacio: Espacio;
  /** `true` si el espacio es exclusivo y el usuario actual no tiene acceso. */
  bloqueadoParaUsuario: boolean;
  onPress: (espacio: Espacio) => void;
}

const etiquetaTipo = (e: Espacio) =>
  e.tipo_espacio === 'cubiculo_estudio' ? 'Cubículo de estudio' : 'Sala de posgrado';

export const EspacioCard: React.FC<EspacioCardProps> = ({ espacio, bloqueadoParaUsuario, onPress }) => {
  const activo = espacio.esta_activo;

  return (
    <Pressable
      onPress={() => onPress(espacio)}
      accessibilityRole="button"
      accessibilityLabel={`${espacio.nombre}, ${espacio.capacidad} personas${
        espacio.exclusivo_alumnos_posgrado ? ', exclusivo para alumnos de posgrado' : ''
      }${activo ? '' : ', en mantenimiento'}`}
      accessibilityState={{ disabled: !activo }}
      style={({ pressed }) => [
        styles.card,
        getTerracottaShadow({ border: 'structural' }),
        pressed && activo && styles.pressed,
        !activo && styles.inactiva,
      ]}
    >
      {/* Banner fotográfico con badges superpuestos */}
      <EspacioImage
        uri={obtenerImagenesEspacio(espacio)[0] ?? espacio.imagen_url}
        codigoEspacio={espacio.codigo_espacio}
        isLocked={espacio.exclusivo_alumnos_posgrado && bloqueadoParaUsuario}
        style={styles.imagen}
      >
        <View style={styles.overlayIzq} pointerEvents="none">
          <BadgeEstadoEspacio activo={activo} />
        </View>
        {espacio.exclusivo_alumnos_posgrado ? (
          <View style={styles.overlayDer} pointerEvents="none">
            <View
              style={[styles.badgeAcceso, !bloqueadoParaUsuario && styles.badgeAccesoAbierto]}
              accessibilityLabel={
                bloqueadoParaUsuario ? 'Exclusivo para posgrado' : 'Acceso posgrado habilitado'
              }
            >
              <MaterialCommunityIcons
                name={bloqueadoParaUsuario ? 'lock' : 'lock-open-variant'}
                size={13}
                color={cictatColors.carbon}
              />
              <Text variant="labelMedium" style={styles.badgeAccesoTexto}>
                {bloqueadoParaUsuario ? 'Exclusivo Posgrado' : 'Acceso Posgrado'}
              </Text>
            </View>
          </View>
        ) : null}
      </EspacioImage>

      <View style={styles.cuerpo}>
        <View style={styles.filaSuperior}>
          <View style={styles.codigo}>
            <Text variant="labelMedium" style={styles.codigoTexto}>
              {espacio.codigo_espacio}
            </Text>
          </View>
        </View>

        <Text variant="titleLarge" style={styles.nombre}>
          {espacio.nombre}
        </Text>

        <View style={styles.meta}>
          <View style={styles.metaItem}>
            <MaterialCommunityIcons name="account-group" size={18} color={cictatColors.ochre} />
            <Text variant="bodyMedium" style={styles.metaTexto}>
              {espacio.capacidad} personas
            </Text>
          </View>
          <Text variant="bodySmall" style={styles.tipo}>
            {etiquetaTipo(espacio)}
          </Text>
        </View>

        {espacio.equipamiento_incluido ? (
          <View style={styles.equipo}>
            <MaterialCommunityIcons
              name={espacio.tipo_espacio === 'sala_posgrado' ? 'projector-screen-outline' : 'power-plug'}
              size={18}
              color={cictatColors.textSecondary}
            />
            <Text variant="bodySmall" style={styles.equipoTexto}>
              {espacio.equipamiento_incluido}
            </Text>
          </View>
        ) : null}

        <View style={styles.pie}>
          {!activo ? (
            <Text variant="labelMedium" style={styles.pieMuted}>
              No disponible por mantenimiento
            </Text>
          ) : bloqueadoParaUsuario ? (
            <View style={styles.pieAccion}>
              <MaterialCommunityIcons name="lock" size={16} color={cictatColors.carbon} />
              <Text variant="labelLarge" style={styles.pieTexto}>
                Inicia sesión para consultar
              </Text>
            </View>
          ) : (
            <View style={styles.pieAccion}>
              <Text variant="labelLarge" style={[styles.pieTexto, { color: cictatColors.terracotta }]}>
                Ver disponibilidad
              </Text>
              <MaterialCommunityIcons name="arrow-right" size={18} color={cictatColors.terracotta} />
            </View>
          )}
        </View>
      </View>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: cictatColors.surfaceElevated,
    borderRadius: radius.lg,
    overflow: 'hidden',
  },
  pressed: { transform: [{ scale: 0.99 }], backgroundColor: cictatColors.surface },
  inactiva: { opacity: 0.7 },
  imagen: {
    width: '100%',
    height: 170,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: cictatColors.surface,
    borderBottomWidth: 1,
    borderBottomColor: cictatColors.carbon,
  },
  overlayIzq: { position: 'absolute', top: spacing.sm, left: spacing.sm },
  overlayDer: { position: 'absolute', top: spacing.sm, right: spacing.sm },
  badgeAcceso: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 1,
    backgroundColor: cictatColors.ochre,
    borderColor: cictatColors.carbon,
    borderWidth: 1.5,
    borderRadius: radius.pill,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm + 2,
  },
  badgeAccesoAbierto: { backgroundColor: cictatColors.surfaceElevated },
  badgeAccesoTexto: { color: cictatColors.carbon, fontWeight: '800' },
  cuerpo: { padding: spacing.lg, gap: spacing.md },
  filaSuperior: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  codigo: {
    backgroundColor: cictatColors.surface,
    borderColor: cictatColors.carbon,
    borderWidth: 1,
    borderRadius: radius.sm,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm,
  },
  codigoTexto: { color: cictatColors.carbon, fontWeight: '800', letterSpacing: 0.8 },
  nombre: { color: cictatColors.carbon, fontWeight: '800' },
  meta: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, flexWrap: 'wrap' },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs + 2 },
  metaTexto: { color: cictatColors.carbon, fontWeight: '700' },
  tipo: { color: cictatColors.textSecondary },
  equipo: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  equipoTexto: { color: cictatColors.textSecondary, flex: 1 },
  pie: {
    borderTopWidth: 1,
    borderTopColor: cictatColors.borderSoft,
    paddingTop: spacing.md,
    alignItems: 'flex-end',
  },
  pieAccion: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs + 2 },
  pieTexto: { color: cictatColors.carbon, fontWeight: '800' },
  pieMuted: { color: cictatColors.textSecondary, fontStyle: 'italic' },
});

export default EspacioCard;

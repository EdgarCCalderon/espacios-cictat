/**
 * <EspacioImage /> — Fotografía de un espacio (Sala / Cubículo) con estados de
 * carga, error y bloqueo. Compatible con Expo Web e iOS/Android.
 *
 *  - Carga: fondo `surface` (#F3EFE6) con indicador sutil.
 *  - Error o URI vacía: placeholder crema con ícono arquitectónico + código en Negro Carbón.
 *  - `isLocked`: velo oscuro sutil `rgba(28, 25, 23, 0.35)` para que destaquen los badges.
 */
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Image, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Text } from 'react-native-paper';

import { sanitizarUrlImagen } from '@/application/security/sanitizer';
import { cictatColors, spacing } from '../../theme/cictatTheme';

export interface EspacioImageProps {
  uri?: string | null;
  codigoEspacio: string;
  style?: StyleProp<ViewStyle>;
  /** `true` para Cubículos 7-9 cuando el usuario no es posgrado ni administrador. */
  isLocked?: boolean;
  /** Tamaño reducido del placeholder (miniaturas). */
  compact?: boolean;
  children?: React.ReactNode;
}

const VELO_BLOQUEADO = 'rgba(28, 25, 23, 0.35)';

export const EspacioImage: React.FC<EspacioImageProps> = ({
  uri,
  codigoEspacio,
  style,
  isLocked = false,
  compact = false,
  children,
}) => {
  const uriSegura = sanitizarUrlImagen(uri);
  const [cargando, setCargando] = useState(!!uriSegura);
  const [falló, setFalló] = useState(false);

  // Si cambia la URL (p. ej. el admin la edita), se reinicia el estado.
  useEffect(() => {
    setCargando(!!uriSegura);
    setFalló(false);
  }, [uriSegura]);

  const mostrarPlaceholder = !uriSegura || falló;

  return (
    <View style={[styles.contenedor, style]}>
      {!mostrarPlaceholder ? (
        <Image
          source={{ uri: uriSegura as string }}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
          accessibilityLabel={`Fotografía de ${codigoEspacio}`}
          onLoadStart={() => setCargando(true)}
          onLoad={() => setCargando(false)}
          onLoadEnd={() => setCargando(false)}
          onError={() => {
            setFalló(true);
            setCargando(false);
          }}
        />
      ) : (
        <View style={styles.placeholder} accessibilityLabel={`Sin fotografía de ${codigoEspacio}`}>
          <MaterialCommunityIcons
            name="office-building-outline"
            size={compact ? 22 : 44}
            color={cictatColors.ochre}
          />
          <Text variant={compact ? 'labelSmall' : 'titleMedium'} style={styles.placeholderCodigo} numberOfLines={1}>
            {codigoEspacio}
          </Text>
        </View>
      )}

      {cargando && !mostrarPlaceholder ? (
        <View style={styles.cargando} pointerEvents="none">
          <ActivityIndicator size="small" color={cictatColors.ochre} />
        </View>
      ) : null}

      {isLocked && !mostrarPlaceholder ? <View style={styles.velo} pointerEvents="none" /> : null}

      {children}
    </View>
  );
};

const styles = StyleSheet.create({
  contenedor: {
    width: '100%',
    overflow: 'hidden',
    backgroundColor: cictatColors.surface,
  },
  placeholder: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    backgroundColor: cictatColors.background,
  },
  placeholderCodigo: {
    color: cictatColors.carbon,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  cargando: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: cictatColors.surface,
  },
  velo: {
    ...StyleSheet.absoluteFill,
    backgroundColor: VELO_BLOQUEADO,
  },
});

export default EspacioImage;

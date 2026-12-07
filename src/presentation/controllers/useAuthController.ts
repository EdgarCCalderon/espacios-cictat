/**
 * Hook de presentación — Conecta `AuthController` con `AuthContext`,
 * `rateLimiter` (anti fuerza bruta) y Expo Router.
 *
 * Orquesta:
 *  - Estado de carga (`cargando`)
 *  - Bloqueo progresivo por intentos fallidos (`bloqueado`, cuenta regresiva en vivo)
 *  - Error tipado (`error: ErrorAuthInfo | null`) y errores por campo
 *  - Mensaje cuando Supabase exige confirmación de correo (`mensajeConfirmacion`)
 *  - Refresco inmediato de `AuthContext` (`refreshPerfil()`) al autenticarse
 *  - Redirección inteligente tras iniciar sesión (`returnTo`, `espacioId`, `fecha` o `/`)
 */
import { type Href, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';

import {
  consultarBloqueo,
  formatearTiempoRestante,
  registrarIntentoExitoso,
  registrarIntentoFallido,
  type ResultadoConsultaRateLimit,
} from '@/application/security/rateLimiter';
import { normalizarUUID } from '@/application/security/sanitizer';
import type { CodigoErrorAuth, ErrorAuthInfo } from '@/domain/errors/ErrorAuth';
import { esRutaInternaSegura } from '@/domain/usecases/autenticacion';
import { repositorios } from '@/infrastructure/repositories';
import { TABLAS } from '@/infrastructure/supabase/tables';
import { useAuth } from '../context/AuthContext';
import {
  authController,
  type EntradaAdmin,
  type EntradaLoginExterno,
  type EntradaRegistroExterno,
  type EntradaUJAT,
  type ResultadoAuth,
} from './AuthController';

export interface ParametrosRedireccionAuth {
  returnTo?: string;
  espacioId?: string;
  fecha?: string;
}

export const normalizarParametro = (valor: string | string[] | undefined): string | undefined => {
  if (Array.isArray(valor)) return valor[0]?.trim() || undefined;
  return valor?.trim() || undefined;
};

const ESTADO_RATE_INICIAL: ResultadoConsultaRateLimit = {
  intentosFallidos: 0,
  bloqueadoHasta: null,
  bloqueado: false,
  segundosRestantes: 0,
  intentosRestantes: 5,
};

const CODIGOS_FALLO_CREDENCIALES: ReadonlySet<CodigoErrorAuth> = new Set([
  'credenciales_invalidas',
  'rol_no_coincide',
  'usuario_existente',
  'perfil_incompleto',
  'limite_solicitudes',
]);

export const useAuthController = (redireccion?: ParametrosRedireccionAuth) => {
  const router = useRouter();
  const { refreshPerfil } = useAuth();

  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<ErrorAuthInfo | null>(null);
  const [mensajeConfirmacion, setMensajeConfirmacion] = useState<string | null>(null);
  const [estadoBloqueo, setEstadoBloqueo] = useState<ResultadoConsultaRateLimit>(ESTADO_RATE_INICIAL);

  // Al montar, consultar si existe un bloqueo persistido en AsyncStorage / memoria.
  useEffect(() => {
    let cancelado = false;
    consultarBloqueo()
      .then((estado) => {
        if (!cancelado) setEstadoBloqueo(estado);
      })
      .catch(() => undefined);
    return () => {
      cancelado = true;
    };
  }, []);

  // Cuenta regresiva en vivo cada segundo mientras el bloqueo esté activo.
  useEffect(() => {
    if (!estadoBloqueo.bloqueado || !estadoBloqueo.bloqueadoHasta) return;
    const intervalo = setInterval(() => {
      void consultarBloqueo().then((actualizado) => {
        setEstadoBloqueo(actualizado);
      });
    }, 1000);
    return () => clearInterval(intervalo);
  }, [estadoBloqueo.bloqueado, estadoBloqueo.bloqueadoHasta]);

  const limpiarMensajes = useCallback(() => {
    setError(null);
    setMensajeConfirmacion(null);
  }, []);

  const redirigirTrasLogin = useCallback(
    (override?: ParametrosRedireccionAuth) => {
      const returnTo = override?.returnTo ?? redireccion?.returnTo;
      const espacioId = normalizarUUID(override?.espacioId ?? redireccion?.espacioId);
      const fecha = override?.fecha ?? redireccion?.fecha;

      if (esRutaInternaSegura(returnTo)) {
        router.replace(returnTo as Href);
        return;
      }

      if (espacioId) {
        router.replace({
          pathname: '/espacio/[id]',
          params: fecha ? { id: espacioId, fecha } : { id: espacioId },
        });
        return;
      }

      router.replace('/');
    },
    [redireccion?.espacioId, redireccion?.fecha, redireccion?.returnTo, router],
  );

  const procesarResultado = useCallback(
    async (
      ejecutarAuth: () => Promise<ResultadoAuth>,
      origen: string,
    ): Promise<ResultadoAuth> => {
      const bloqueoActual = await consultarBloqueo();
      setEstadoBloqueo(bloqueoActual);

      if (bloqueoActual.bloqueado) {
        const errorBloqueo: ErrorAuthInfo = {
          codigo: 'limite_solicitudes',
          mensaje: `Demasiados intentos fallidos. Espera ${formatearTiempoRestante(bloqueoActual.segundosRestantes)} antes de volver a intentarlo.`,
          detalleTecnico: null,
          campos: {},
        };
        setError(errorBloqueo);
        return { ok: false, error: errorBloqueo };
      }

      setCargando(true);
      setError(null);
      setMensajeConfirmacion(null);
      try {
        const resultado = await ejecutarAuth();
        if (!resultado.ok) {
          if (CODIGOS_FALLO_CREDENCIALES.has(resultado.error.codigo)) {
            const nuevoEstado = await registrarIntentoFallido();
            setEstadoBloqueo(nuevoEstado);

            if (nuevoEstado.bloqueado) {
              void repositorios.auditoria.registrar({
                evento: 'BLOQUEO_FUERZA_BRUTA_LOGIN',
                severidad: 'WARNING',
                usuario_id: null,
                tabla_afectada: TABLAS.perfilesUsuarios,
                detalle: {
                  origen,
                  intentos_fallidos: nuevoEstado.intentosFallidos,
                  bloqueo_segundos: nuevoEstado.segundosRestantes,
                  codigo_error: resultado.error.codigo,
                },
              });
            }
          }
          setError(resultado.error);
          return resultado;
        }

        if (resultado.estado === 'confirmacion_pendiente') {
          await registrarIntentoExitoso();
          setEstadoBloqueo(await consultarBloqueo());
          setMensajeConfirmacion(resultado.mensaje);
          return resultado;
        }

        await registrarIntentoExitoso();
        setEstadoBloqueo(await consultarBloqueo());
        await refreshPerfil();
        redirigirTrasLogin();
        return resultado;
      } finally {
        setCargando(false);
      }
    },
    [redirigirTrasLogin, refreshPerfil],
  );

  const autenticarComunidadUJAT = useCallback(
    (entrada: EntradaUJAT) =>
      procesarResultado(() => authController.autenticarComunidadUJAT(entrada), '/auth/ujat'),
    [procesarResultado],
  );

  const iniciarSesionExterno = useCallback(
    (entrada: EntradaLoginExterno) =>
      procesarResultado(() => authController.iniciarSesionExterno(entrada), '/auth/externo'),
    [procesarResultado],
  );

  const registrarExterno = useCallback(
    (entrada: EntradaRegistroExterno) =>
      procesarResultado(() => authController.registrarExterno(entrada), '/auth/externo:registro'),
    [procesarResultado],
  );

  const autenticarAdmin = useCallback(
    (entrada: EntradaAdmin) =>
      procesarResultado(() => authController.autenticarAdmin(entrada), '/auth/admin'),
    [procesarResultado],
  );

  const errorCampo = useCallback(
    (campo: string): string | null => error?.campos?.[campo] ?? null,
    [error],
  );

  const tiempoRestanteTexto = formatearTiempoRestante(estadoBloqueo.segundosRestantes);

  return {
    cargando,
    error,
    mensajeConfirmacion,
    bloqueado: estadoBloqueo.bloqueado,
    segundosRestantes: estadoBloqueo.segundosRestantes,
    tiempoRestanteTexto,
    intentosFallidos: estadoBloqueo.intentosFallidos,
    intentosRestantes: estadoBloqueo.intentosRestantes,
    errorCampo,
    limpiarMensajes,
    autenticarComunidadUJAT,
    iniciarSesionExterno,
    registrarExterno,
    autenticarAdmin,
    redirigirTrasLogin,
  };
};

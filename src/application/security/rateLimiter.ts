/**
 * Aplicación — Seguridad: Limitador de intentos de inicio de sesión (anti fuerza bruta).
 *
 * Rastrea los intentos fallidos CONSECUTIVOS en cualquiera de las pantallas de
 * `app/auth/` (UJAT, Público General y Administrador comparten el contador para
 * que cambiar de pantalla no reinicie el bloqueo).
 *
 *  - 5.º fallo consecutivo      → bloqueo de 60 segundos.
 *  - 6.º y 7.º fallo            → nuevo bloqueo de 60 segundos cada uno.
 *  - 8.º fallo en adelante      → bloqueo de 5 minutos por cada fallo.
 *  - Inicio de sesión exitoso   → el contador se reinicia.
 *
 * Persistencia: `AsyncStorage` en iOS/Android y `window.localStorage` en Web
 * (con respaldo en memoria sólo en SSR / entornos sin almacenamiento), para que
 * recargar la página (F5) no reinicie el conteo ni el bloqueo. Es una barrera
 * de UX/cliente; el límite real del servidor lo aplica Supabase Auth.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

export const UMBRAL_BLOQUEO_CORTO = 5;
export const UMBRAL_BLOQUEO_LARGO = 8;
export const DURACION_BLOQUEO_CORTO_MS = 60 * 1000;
export const DURACION_BLOQUEO_LARGO_MS = 5 * 60 * 1000;

const CLAVE_STORAGE_PREFIJO = '@cictat/security/login-rate-limit';
const CLAVE_GLOBAL_LOGIN = 'auth';

export interface EstadoRateLimit {
  /** Fallos consecutivos acumulados. */
  intentosFallidos: number;
  /** Epoch (ms) hasta el que está bloqueado el envío; `null` si no hay bloqueo. */
  bloqueadoHasta: number | null;
}

export interface ResultadoConsultaRateLimit extends EstadoRateLimit {
  bloqueado: boolean;
  /** Segundos que faltan para desbloquear (0 si no está bloqueado). */
  segundosRestantes: number;
  /** Intentos que quedan antes del siguiente bloqueo (0 si ya está bloqueado). */
  intentosRestantes: number;
}

const ESTADO_VACIO: EstadoRateLimit = { intentosFallidos: 0, bloqueadoHasta: null };
const memoria = new Map<string, EstadoRateLimit>();
const usarAsyncStorage = Platform.OS !== 'web';

const claveStorage = (clave: string) => `${CLAVE_STORAGE_PREFIJO}:${clave}`;

const obtenerWebStorage = (): Storage | null => {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
};

function parsearEstado(raw: string | null): EstadoRateLimit | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<EstadoRateLimit>;
    return {
      intentosFallidos:
        Number.isFinite(parsed.intentosFallidos) && Number(parsed.intentosFallidos) >= 0
          ? Number(parsed.intentosFallidos)
          : 0,
      bloqueadoHasta: Number.isFinite(parsed.bloqueadoHasta) ? Number(parsed.bloqueadoHasta) : null,
    };
  } catch {
    return null;
  }
}

async function leer(clave: string): Promise<EstadoRateLimit> {
  if (!usarAsyncStorage) {
    const webStorage = obtenerWebStorage();
    if (webStorage) {
      try {
        const desdeStorage = parsearEstado(webStorage.getItem(claveStorage(clave)));
        if (desdeStorage) {
          memoria.set(clave, desdeStorage);
          return desdeStorage;
        }
      } catch {
        // Fallback a memoria
      }
    }
    return memoria.get(clave) ?? { ...ESTADO_VACIO };
  }

  const enMemoria = memoria.get(clave);
  if (enMemoria) return enMemoria;

  try {
    const estado = parsearEstado(await AsyncStorage.getItem(claveStorage(clave))) ?? { ...ESTADO_VACIO };
    memoria.set(clave, estado);
    return estado;
  } catch {
    return { ...ESTADO_VACIO };
  }
}

async function guardar(clave: string, estado: EstadoRateLimit): Promise<void> {
  memoria.set(clave, estado);
  if (!usarAsyncStorage) {
    const webStorage = obtenerWebStorage();
    if (webStorage) {
      try {
        webStorage.setItem(claveStorage(clave), JSON.stringify(estado));
      } catch {
        // Si localStorage no está disponible se conserva el estado en memoria.
      }
    }
    return;
  }
  try {
    await AsyncStorage.setItem(claveStorage(clave), JSON.stringify(estado));
  } catch {
    // Si el almacenamiento falla se conserva el estado en memoria.
  }
}

/** Duración del bloqueo que corresponde a un número de fallos consecutivos. */
export function calcularDuracionBloqueoMs(intentosFallidos: number): number {
  if (intentosFallidos >= UMBRAL_BLOQUEO_LARGO) return DURACION_BLOQUEO_LARGO_MS;
  if (intentosFallidos >= UMBRAL_BLOQUEO_CORTO) return DURACION_BLOQUEO_CORTO_MS;
  return 0;
}

function describir(estado: EstadoRateLimit, ahora = Date.now()): ResultadoConsultaRateLimit {
  const restanteMs = estado.bloqueadoHasta ? estado.bloqueadoHasta - ahora : 0;
  const bloqueado = restanteMs > 0;
  const siguienteUmbral =
    estado.intentosFallidos < UMBRAL_BLOQUEO_CORTO ? UMBRAL_BLOQUEO_CORTO : estado.intentosFallidos + 1;
  return {
    ...estado,
    bloqueado,
    segundosRestantes: bloqueado ? Math.ceil(restanteMs / 1000) : 0,
    intentosRestantes: bloqueado ? 0 : Math.max(0, siguienteUmbral - estado.intentosFallidos),
  };
}

/** Consulta si el formulario de acceso está bloqueado en este momento. */
export async function consultarBloqueo(clave: string = CLAVE_GLOBAL_LOGIN): Promise<ResultadoConsultaRateLimit> {
  return describir(await leer(clave));
}

/** Registra un intento fallido y, si se alcanza el umbral, activa el bloqueo progresivo. */
export async function registrarIntentoFallido(clave: string = CLAVE_GLOBAL_LOGIN): Promise<ResultadoConsultaRateLimit> {
  const actual = await leer(clave);
  const intentosFallidos = actual.intentosFallidos + 1;
  const duracion = calcularDuracionBloqueoMs(intentosFallidos);
  const nuevo: EstadoRateLimit = {
    intentosFallidos,
    bloqueadoHasta: duracion > 0 ? Date.now() + duracion : null,
  };
  await guardar(clave, nuevo);
  return describir(nuevo);
}

/** Reinicia el contador tras un inicio de sesión exitoso. */
export async function registrarIntentoExitoso(clave: string = CLAVE_GLOBAL_LOGIN): Promise<void> {
  memoria.delete(clave);
  if (!usarAsyncStorage) {
    const webStorage = obtenerWebStorage();
    if (webStorage) {
      try {
        webStorage.removeItem(claveStorage(clave));
      } catch {
        // Sin acción
      }
    }
    return;
  }
  try {
    await AsyncStorage.removeItem(claveStorage(clave));
  } catch {
    // Sin acción: el estado en memoria ya quedó limpio.
  }
}

/** Texto amigable "1 min 05 s" / "45 s". */
export function formatearTiempoRestante(segundos: number): string {
  const s = Math.max(0, Math.ceil(segundos));
  const min = Math.floor(s / 60);
  const seg = s % 60;
  if (min === 0) return `${seg} s`;
  return `${min} min ${String(seg).padStart(2, '0')} s`;
}

export const loginRateLimiter = {
  consultarBloqueo,
  registrarIntentoFallido,
  registrarIntentoExitoso,
  calcularDuracionBloqueoMs,
  formatearTiempoRestante,
};

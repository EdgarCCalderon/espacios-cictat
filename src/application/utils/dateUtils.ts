/**
 * Aplicación — Utilidades de fecha en HORA LOCAL del dispositivo.
 *
 * `new Date().toISOString().split('T')[0]` devuelve la fecha en UTC: en México
 * (UTC-6) después de las 18:00 ya devuelve el día siguiente, lo que rompía
 * `fecha_evento` y la regla de anticipación. Estas funciones puras usan sólo
 * `getFullYear()/getMonth()/getDate()` (hora local) y nunca `toISOString()`.
 */

const dos = (n: number): string => String(n).padStart(2, '0');

const MS_24_HORAS = 24 * 60 * 60 * 1000;

/** `YYYY-MM-DD` en hora local del dispositivo. */
export function getLocalDateISO(date: Date = new Date()): string {
  return `${date.getFullYear()}-${dos(date.getMonth() + 1)}-${dos(date.getDate())}`;
}

/**
 * Suma `days` días (negativos restan) a `baseDate` en hora local y devuelve `YYYY-MM-DD`.
 * No muta `baseDate` y es seguro ante cambios de horario de verano (opera a las 12:00).
 */
export function addDaysLocalISO(baseDate: Date, days: number): string {
  const copia = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate(), 12, 0, 0, 0);
  copia.setDate(copia.getDate() + days);
  return getLocalDateISO(copia);
}

/**
 * Parsea un `YYYY-MM-DD` estricto en hora local (12:00) y devuelve `null` si el
 * formato o la fecha no existen en el calendario (evita rollover como `2026-02-31`).
 */
export function parseFechaISOLocalEstricta(fechaISO: string): Date | null {
  if (typeof fechaISO !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(fechaISO)) return null;
  const [y, m, d] = fechaISO.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const fecha = new Date(y, m - 1, d, 12, 0, 0, 0);
  if (
    Number.isNaN(fecha.getTime()) ||
    fecha.getFullYear() !== y ||
    fecha.getMonth() !== m - 1 ||
    fecha.getDate() !== d
  ) {
    return null;
  }
  return fecha;
}

/**
 * `true` si la fecha `YYYY-MM-DD` válida (en hora local) cae en sábado (6) o domingo (0).
 * Devuelve `false` si la fecha no es válida en el calendario.
 */
export function esFinDeSemanaISO(fechaISO: string): boolean {
  const fecha = parseFechaISOLocalEstricta(fechaISO);
  if (!fecha) return false;
  const diaSemana = fecha.getDay();
  return diaSemana === 0 || diaSemana === 6;
}

/** `true` si `fechaISO` es un `YYYY-MM-DD` real del calendario entre lunes y viernes (día laboral). */
export function esDiaHabilISO(fechaISO: string): boolean {
  const fecha = parseFechaISOLocalEstricta(fechaISO);
  if (!fecha) return false;
  const diaSemana = fecha.getDay();
  return diaSemana !== 0 && diaSemana !== 6;
}

/**
 * Devuelve la siguiente fecha laboral (`YYYY-MM-DD`, lunes a viernes) a partir de
 * `baseDate + minDaysAhead` días en hora local. Si cae en sábado o domingo salta al lunes.
 */
export function getNextBusinessDayISO(baseDate: Date = new Date(), minDaysAhead: number = 1): string {
  const copia = new Date(
    baseDate.getFullYear(),
    baseDate.getMonth(),
    baseDate.getDate() + minDaysAhead,
    12,
    0,
    0,
    0,
  );
  while (copia.getDay() === 0 || copia.getDay() === 6) {
    copia.setDate(copia.getDate() + 1);
  }
  return getLocalDateISO(copia);
}

/**
 * `true` si `fechaISO` existe en el calendario y faltan al menos 24 horas,
 * medidas en hora local, entre `ahora` y el inicio del evento (`fechaISO` + `horaInicio`).
 */
export function cumpleAnticipacion24Horas(
  fechaISO: string,
  horaInicio: string,
  ahora: Date = new Date(),
): boolean {
  const fechaBase = parseFechaISOLocalEstricta(fechaISO);
  if (!fechaBase || !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(horaInicio)) return false;
  const [hh, mm] = horaInicio.slice(0, 5).split(':').map(Number);
  const inicio = new Date(
    fechaBase.getFullYear(),
    fechaBase.getMonth(),
    fechaBase.getDate(),
    hh,
    mm,
    0,
    0,
  );
  return inicio.getTime() - ahora.getTime() >= MS_24_HORAS;
}

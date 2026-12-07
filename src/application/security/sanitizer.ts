/**
 * Aplicación — Seguridad: Sanitización anti-XSS / anti-inyección.
 *
 * - `sanitizeInput`: limpia texto libre capturado en formularios ANTES de
 *   enviarlo a Supabase (elimina etiquetas HTML, manejadores `on*=`, esquemas
 *   `javascript:`/`vbscript:`/`data:text/html` y caracteres de control).
 * - `escapeHtml`: escapa cualquier valor que se interpole dentro de plantillas
 *   HTML (PDF / impresión web) para que se pinte como texto y nunca se ejecute.
 * - `esUUIDValido`: valida identificadores recibidos por parámetros de ruta
 *   antes de usarlos en una consulta (anti-IDOR / anti-inyección de filtros).
 *
 * Nota: todas las consultas a Supabase usan los métodos parametrizados del SDK
 * (`.eq()`, `.in()`, `.gte()`…); estas funciones son una capa adicional de
 * defensa en profundidad, no un sustituto de RLS.
 */

/** Longitud máxima por defecto para textos libres (temas, motivos, descripciones). */
export const LONGITUD_MAXIMA_TEXTO = 1000;

// Caracteres de control C0/C1 excepto \t (09), \n (0A) y \r (0D), más
// caracteres invisibles de dirección/ancho cero usados en ataques de spoofing.
// eslint-disable-next-line no-control-regex
const CARACTERES_CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;

const BLOQUES_PELIGROSOS = /<\s*(script|style|iframe|object|embed|svg|math|template|noscript)\b[\s\S]*?<\s*\/\s*\1\s*>/gi;
const COMENTARIOS_HTML = /<!--[\s\S]*?-->/g;
const ETIQUETAS_HTML = /<\/?[a-z!?][^>]*>/gi;
const ETIQUETA_SIN_CERRAR = /<\/?[a-z!?][^<>]*$/gi;
const MANEJADORES_EVENTO = /\bon[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]*)/gi;
const ESQUEMAS_PELIGROSOS = /\b(?:java|vb|live)\s*script\s*:|\bdata\s*:\s*text\/html/gi;
const EXPRESIONES_CSS = /\bexpression\s*\(/gi;

/**
 * Limpia un texto capturado por el usuario.
 * Conserva acentos, saltos de línea y puntuación normal.
 */
export function sanitizeInput(text: string | null | undefined, maxLength: number = LONGITUD_MAXIMA_TEXTO): string {
  if (text === null || text === undefined) return '';
  let limpio = String(text).normalize('NFC');

  limpio = limpio.replace(CARACTERES_CONTROL, '');

  // Se repite hasta estabilizar para neutralizar payloads anidados
  // (ej. "<scr<script>ipt>" o "javajavascript:script:").
  let anterior: string;
  let vueltas = 0;
  do {
    anterior = limpio;
    limpio = limpio
      .replace(BLOQUES_PELIGROSOS, '')
      .replace(COMENTARIOS_HTML, '')
      .replace(ETIQUETAS_HTML, '')
      .replace(ETIQUETA_SIN_CERRAR, '')
      .replace(MANEJADORES_EVENTO, '')
      .replace(ESQUEMAS_PELIGROSOS, '')
      .replace(EXPRESIONES_CSS, '');
    vueltas += 1;
  } while (limpio !== anterior && vueltas < 5);

  // Los signos < y > sueltos que sobrevivan no tienen uso legítimo en estos formularios.
  limpio = limpio.replace(/[<>]/g, '');

  // Normaliza espacios sin perder los saltos de línea intencionales.
  limpio = limpio
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (maxLength > 0 && limpio.length > maxLength) {
    limpio = limpio.slice(0, maxLength).trim();
  }
  return limpio;
}

/** Igual que `sanitizeInput`, pero devuelve `null` si el resultado queda vacío. */
export function sanitizeInputONull(text: string | null | undefined, maxLength?: number): string | null {
  const limpio = sanitizeInput(text, maxLength);
  return limpio.length > 0 ? limpio : null;
}

const ENTIDADES_HTML: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
  '`': '&#96;',
};

/** Escapa `&`, `<`, `>`, `"`, `'` (y la comilla invertida) a entidades HTML seguras. */
export function escapeHtml(text: unknown): string {
  if (text === null || text === undefined) return '';
  return String(text).replace(/[&<>"'`]/g, (c) => ENTIDADES_HTML[c] ?? c);
}

/** UUID canónico (versiones 1–8 + nil), tal como los genera PostgreSQL. */
export const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function esUUIDValido(valor: unknown): valor is string {
  return typeof valor === 'string' && UUID_REGEX.test(valor.trim());
}

/** Devuelve el UUID normalizado (minúsculas) o `null` si el valor no es un UUID válido. */
export function normalizarUUID(valor: unknown): string | null {
  if (Array.isArray(valor)) return normalizarUUID(valor[0]);
  return esUUIDValido(valor) ? valor.trim().toLowerCase() : null;
}

/** Lanza un error controlado si el identificador no es un UUID válido. */
export function exigirUUID(valor: unknown, etiqueta = 'identificador'): string {
  const uuid = normalizarUUID(valor);
  if (!uuid) throw new Error(`El ${etiqueta} recibido no tiene un formato válido.`);
  return uuid;
}

/** Fecha "YYYY-MM-DD" estricta. */
export function esFechaISOValida(valor: unknown): valor is string {
  return typeof valor === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(valor) && !Number.isNaN(Date.parse(valor));
}

/** Hora "HH:mm" u "HH:mm:ss" estricta. */
export function esHoraValida(valor: unknown): valor is string {
  return typeof valor === 'string' && /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(valor);
}

/**
 * Sólo permite URLs de imagen con esquemas seguros (https, http, file, blob y
 * data:image). Devuelve `null` si el esquema no es seguro.
 */
export function sanitizarUrlImagen(url: string | null | undefined): string | null {
  const limpia = (url ?? '').trim().replace(CARACTERES_CONTROL, '');
  if (!limpia) return null;
  if (/^(https?:\/\/|file:\/\/|blob:|data:image\/(png|jpe?g|webp);base64,)/i.test(limpia)) return limpia;
  return null;
}

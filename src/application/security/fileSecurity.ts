/**
 * Aplicación — Seguridad: Validación y re-codificación de archivos antes de subirlos
 * a Supabase Storage (buckets PRIVADOS `identificaciones` y `formatos_pdf`).
 *
 * Defensas aplicadas (en este orden):
 *  1. Nombre: sin rutas, sin bytes nulos y SIN doble extensión peligrosa
 *     (`foto.php.jpg`, `script.js.png`, `x.html.pdf`…).
 *  2. Lista blanca estricta de extensión + MIME: `image/jpeg`, `image/png`, `application/pdf`.
 *  3. Tamaño máximo de 5 MB (antes y después de procesar).
 *  4. Firma binaria ("magic bytes") coherente con la extensión declarada.
 *  5. PDFs: se rechazan los que contienen acciones activas (`/JavaScript`, `/JS`,
 *     `/Launch`, `/EmbeddedFile`, `/OpenAction` con script).
 *  6. Imágenes: re-codificación OBLIGATORIA con `expo-image-manipulator`
 *     (resize 1600 px + JPEG 80 %) para regenerar los píxeles desde cero y
 *     destruir cualquier Web Shell, payload polyglot o metadato EXIF.
 *  7. Nombre final aleatorio y seguro → `${userId}/${solicitudId}/${nombreSeguro}`.
 */
import * as ImageManipulator from 'expo-image-manipulator';

import { esUUIDValido, sanitizeInput } from './sanitizer';

export const TAMANO_MAXIMO_ARCHIVO_BYTES = 5 * 1024 * 1024; // 5 MB
export const ANCHO_REENCODE_IMAGEN = 1600;

export type MimePermitido = 'image/jpeg' | 'image/png' | 'application/pdf';

const MIME_POR_EXTENSION: Record<string, MimePermitido> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  pdf: 'application/pdf',
};

/** Extensiones que jamás deben aparecer como "extensión intermedia". */
const EXTENSIONES_PELIGROSAS = new Set([
  'php', 'php3', 'php4', 'php5', 'php7', 'phtml', 'phar', 'pht',
  'js', 'mjs', 'cjs', 'jsx', 'ts', 'html', 'htm', 'xhtml', 'shtml', 'svg', 'xml', 'hta',
  'exe', 'dll', 'scr', 'msi', 'com', 'bat', 'cmd', 'ps1', 'psm1', 'vbs', 'vbe', 'wsf', 'sh', 'bash',
  'asp', 'aspx', 'ashx', 'jsp', 'jspx', 'cgi', 'pl', 'py', 'rb', 'jar', 'war', 'apk', 'swf',
  'htaccess', 'htpasswd', 'config', 'ini', 'env',
]);

/** Archivo de entrada compatible con `DocumentPickerAsset` de expo-document-picker. */
export interface ArchivoEntrada {
  uri: string;
  name: string;
  mimeType?: string | null;
  size?: number | null;
}

export interface ArchivoSeguro {
  /** Contenido binario listo para `supabase.storage.upload` (fiable en Web, iOS y Android). */
  datos: ArrayBuffer;
  /** Nombre aleatorio y seguro para Storage (sin datos del usuario). */
  nombreSeguro: string;
  /** Nombre original sanitizado (sólo para mostrar en la UI / BD). */
  nombreOriginalSanitizado: string;
  mimeType: MimePermitido;
  tamanoBytes: number;
  /** `true` si la imagen fue regenerada con ImageManipulator. */
  reCodificada: boolean;
}

export class ErrorArchivoInseguro extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = 'ErrorArchivoInseguro';
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Validaciones de nombre / extensión / MIME
// ─────────────────────────────────────────────────────────────────────────────

/** Valida el nombre y devuelve la extensión final normalizada. Lanza si es inseguro. */
export function validarNombreArchivo(nombre: string): keyof typeof MIME_POR_EXTENSION {
  const crudo = (nombre ?? '').trim();
  if (!crudo) throw new ErrorArchivoInseguro('El archivo no tiene nombre.');
  if (crudo.startsWith('.') || /[\u0000-\u001F\\/]/.test(crudo) || crudo.includes('..')) {
    throw new ErrorArchivoInseguro('El nombre del archivo contiene caracteres o rutas no permitidas.');
  }

  const partes = crudo.toLowerCase().split('.');
  if (partes.length < 2) {
    throw new ErrorArchivoInseguro('El archivo no tiene extensión. Usa PDF, JPG o PNG.');
  }

  const extension = partes[partes.length - 1].trim();
  if (!(extension in MIME_POR_EXTENSION)) {
    throw new ErrorArchivoInseguro(`Extensión «.${extension}» no permitida. Sólo se aceptan PDF, JPG o PNG.`);
  }

  // Doble extensión: cualquier segmento intermedio peligroso o que sea en sí una
  // extensión de las permitidas (ej. "credencial.pdf.png" o "foto.php.jpg").
  const intermedias = partes.slice(1, -1).map((p) => p.trim());
  for (const seg of intermedias) {
    if (EXTENSIONES_PELIGROSAS.has(seg) || seg in MIME_POR_EXTENSION) {
      throw new ErrorArchivoInseguro(
        `Nombre de archivo sospechoso (doble extensión «.${seg}.${extension}»). Renombra el archivo e inténtalo de nuevo.`,
      );
    }
  }

  return extension as keyof typeof MIME_POR_EXTENSION;
}

function validarMimeDeclarado(mimeDeclarado: string | null | undefined, esperado: MimePermitido): void {
  const mime = (mimeDeclarado ?? '').toLowerCase().split(';')[0].trim();
  // Algunos selectores no informan MIME o devuelven uno genérico: la firma binaria decide.
  if (!mime || mime === 'application/octet-stream' || mime === '*/*') return;
  const equivalente = mime === 'image/jpg' || mime === 'image/pjpeg' ? 'image/jpeg' : mime;
  if (equivalente !== esperado) {
    throw new ErrorArchivoInseguro(
      `El tipo del archivo (${mime}) no coincide con su extensión. Sólo se aceptan PDF, JPG o PNG auténticos.`,
    );
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Lectura binaria multiplataforma
// ─────────────────────────────────────────────────────────────────────────────

async function blobAArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  const conMetodo = blob as Blob & { arrayBuffer?: () => Promise<ArrayBuffer> };
  if (typeof conMetodo.arrayBuffer === 'function') {
    try {
      return await conMetodo.arrayBuffer();
    } catch {
      // Se intenta con FileReader.
    }
  }

  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new ErrorArchivoInseguro('No se pudo leer el contenido del archivo.'));
    reader.onload = () => {
      const r = reader.result;
      if (r instanceof ArrayBuffer) {
        resolve(r);
        return;
      }
      if (typeof r === 'string' && r.includes('base64,')) {
        const b64 = r.slice(r.indexOf('base64,') + 7);
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
        resolve(bytes.buffer);
        return;
      }
      reject(new ErrorArchivoInseguro('Formato de lectura de archivo no soportado.'));
    };
    if (typeof reader.readAsArrayBuffer === 'function') {
      try {
        reader.readAsArrayBuffer(blob);
        return;
      } catch {
        // Se intenta con Data URL.
      }
    }
    reader.readAsDataURL(blob);
  });
}

async function leerArchivo(uri: string): Promise<ArrayBuffer> {
  const res = await fetch(uri);
  if (!res.ok && res.status !== 0) {
    throw new ErrorArchivoInseguro('No se pudo acceder al archivo seleccionado.');
  }
  return blobAArrayBuffer(await res.blob());
}

// ─────────────────────────────────────────────────────────────────────────────
// Firmas binarias y contenido activo
// ─────────────────────────────────────────────────────────────────────────────

const empiezaCon = (bytes: Uint8Array, firma: number[]) =>
  bytes.length >= firma.length && firma.every((b, i) => bytes[i] === b);

export function detectarTipoPorFirma(datos: ArrayBuffer): MimePermitido | null {
  const bytes = new Uint8Array(datos, 0, Math.min(16, datos.byteLength));
  if (empiezaCon(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return 'application/pdf'; // %PDF-
  if (empiezaCon(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (empiezaCon(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  return null;
}

function bytesALatin1(datos: ArrayBuffer): string {
  const bytes = new Uint8Array(datos);
  let out = '';
  const BLOQUE = 0x8000;
  for (let i = 0; i < bytes.length; i += BLOQUE) {
    out += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + BLOQUE)));
  }
  return out;
}

const PATRONES_PDF_ACTIVO = [
  /\/JavaScript\b/i,
  /\/JS\b/,
  /\/OpenAction\b/,
  /\/AA\b/,
  /\/Launch\b/,
  /\/GoToR\b/,
  /\/GoToE\b/,
  /\/EmbeddedFile\b/,
  /\/RichMedia\b/,
  /\/XFA\b/,
  /\/SubmitForm\b/,
  /\/ImportData\b/,
];

/** Decodifica nombres PDF ofuscados con escapes hex (`#61` → `a`) para impedir bypass del escáner. */
function decodificarNombresHexPdf(texto: string): string {
  return texto.replace(/#([0-9a-fA-F]{2})/g, (_, hex: string) => {
    const code = Number.parseInt(hex, 16);
    return code >= 32 && code <= 126 ? String.fromCharCode(code) : '';
  });
}

/** Rechaza PDFs con contenido activo (scripts, acciones automáticas, lanzadores o archivos incrustados). */
export function validarPdfSinContenidoActivo(datos: ArrayBuffer): void {
  const texto = bytesALatin1(datos);
  const normalizado = decodificarNombresHexPdf(texto);
  if (
    /<\s*script\b|<\?php/i.test(texto) ||
    /<\s*script\b|<\?php/i.test(normalizado) ||
    PATRONES_PDF_ACTIVO.some((re) => re.test(texto) || re.test(normalizado))
  ) {
    throw new ErrorArchivoInseguro(
      'El PDF contiene contenido activo (scripts, acciones automáticas o archivos incrustados) y fue bloqueado por seguridad. Exporta o escanea el documento como un PDF simple.',
    );
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Re-codificación de imágenes
// ─────────────────────────────────────────────────────────────────────────────

/** Regenera los píxeles de una imagen y la exporta como JPEG limpio (sin EXIF ni payloads). */
export async function reCodificarImagen(uri: string): Promise<{ uri: string; datos: ArrayBuffer }> {
  let resultado: ImageManipulator.ImageResult;
  try {
    resultado = await ImageManipulator.manipulateAsync(
      uri,
      [{ resize: { width: ANCHO_REENCODE_IMAGEN } }],
      { compress: 0.8, format: ImageManipulator.SaveFormat.JPEG },
    );
  } catch (err) {
    throw new ErrorArchivoInseguro(
      `No se pudo procesar la imagen de forma segura (${err instanceof Error ? err.message : 'formato dañado'}). Intenta con otra foto JPG o PNG.`,
    );
  }

  const datos = await leerArchivo(resultado.uri);
  if (detectarTipoPorFirma(datos) !== 'image/jpeg') {
    throw new ErrorArchivoInseguro('La imagen re-codificada no es un JPEG válido.');
  }
  return { uri: resultado.uri, datos };
}

// ─────────────────────────────────────────────────────────────────────────────
// Nombre y ruta seguros
// ─────────────────────────────────────────────────────────────────────────────

const aleatorio = (longitud = 8): string => {
  const alfabeto = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const cryptoGlobal = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  const bytes = new Uint8Array(longitud);
  if (cryptoGlobal?.getRandomValues) {
    cryptoGlobal.getRandomValues(bytes);
  } else {
    for (let i = 0; i < longitud; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => alfabeto[b % alfabeto.length]).join('');
};

/** Genera un nombre de archivo neutro: `identificacion_20261202T171500_k3j9x2pa.jpg`. */
export function generarNombreSeguro(prefijo: string, extension: 'jpg' | 'png' | 'pdf'): string {
  const base = (prefijo || 'documento').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 30) || 'documento';
  const sello = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, '');
  return `${base}_${sello}_${aleatorio()}.${extension}`;
}

/** Ruta obligatoria en Storage: `${userId}/${solicitudId}/${nombreSeguro}`. */
export function construirRutaStorage(userId: string, solicitudId: string, nombreSeguro: string): string {
  if (!esUUIDValido(userId) || !esUUIDValido(solicitudId)) {
    throw new ErrorArchivoInseguro('Identificadores inválidos para construir la ruta del archivo.');
  }
  if (!/^[a-z0-9_-]+\.(jpg|png|pdf)$/.test(nombreSeguro)) {
    throw new ErrorArchivoInseguro('Nombre de archivo inválido para Storage.');
  }
  return `${userId.toLowerCase()}/${solicitudId.toLowerCase()}/${nombreSeguro}`;
}

/** Valida que una ruta de Storage no intente salir de su carpeta (path traversal plano o codificado). */
export function esRutaStorageSegura(ruta: string | null | undefined): ruta is string {
  if (!ruta) return false;
  const limpia = ruta.trim();
  return (
    limpia.length > 0 &&
    limpia.length <= 512 &&
    !limpia.startsWith('/') &&
    !limpia.includes('..') &&
    !limpia.includes('\\') &&
    !limpia.includes('%') &&
    !/^[a-z]+:\/\//i.test(limpia) &&
    !/[\u0000-\u001F]/.test(limpia)
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// API principal
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Ejecuta todas las validaciones y devuelve el archivo listo para subir.
 * Lanza `ErrorArchivoInseguro` con un mensaje claro para el usuario si algo falla.
 */
export async function prepararArchivoSeguro(
  archivo: ArchivoEntrada,
  opciones: { prefijoNombre?: string } = {},
): Promise<ArchivoSeguro> {
  const extension = validarNombreArchivo(archivo.name);
  const mimeEsperado = MIME_POR_EXTENSION[extension];
  validarMimeDeclarado(archivo.mimeType, mimeEsperado);

  if (typeof archivo.size === 'number' && archivo.size > TAMANO_MAXIMO_ARCHIVO_BYTES) {
    throw new ErrorArchivoInseguro('El archivo excede el tamaño máximo permitido de 5 MB.');
  }

  const original = await leerArchivo(archivo.uri);
  if (original.byteLength === 0) throw new ErrorArchivoInseguro('El archivo está vacío.');
  if (original.byteLength > TAMANO_MAXIMO_ARCHIVO_BYTES) {
    throw new ErrorArchivoInseguro('El archivo excede el tamaño máximo permitido de 5 MB.');
  }

  const tipoReal = detectarTipoPorFirma(original);
  if (tipoReal !== mimeEsperado) {
    throw new ErrorArchivoInseguro(
      'El contenido real del archivo no corresponde a un PDF, JPG o PNG válido. Fue bloqueado por seguridad.',
    );
  }

  const nombreOriginalSanitizado = sanitizeInput(archivo.name, 120) || `documento.${extension}`;
  const prefijo = opciones.prefijoNombre ?? 'documento';

  if (mimeEsperado === 'application/pdf') {
    validarPdfSinContenidoActivo(original);
    return {
      datos: original,
      nombreSeguro: generarNombreSeguro(prefijo, 'pdf'),
      nombreOriginalSanitizado,
      mimeType: 'application/pdf',
      tamanoBytes: original.byteLength,
      reCodificada: false,
    };
  }

  // Imagen JPG/PNG → re-codificación obligatoria a JPEG limpio.
  const { datos } = await reCodificarImagen(archivo.uri);
  if (datos.byteLength > TAMANO_MAXIMO_ARCHIVO_BYTES) {
    throw new ErrorArchivoInseguro('La imagen procesada excede los 5 MB. Usa una foto de menor resolución.');
  }

  return {
    datos,
    nombreSeguro: generarNombreSeguro(prefijo, 'jpg'),
    nombreOriginalSanitizado: nombreOriginalSanitizado.replace(/\.(png|jpe?g)$/i, '.jpg'),
    mimeType: 'image/jpeg',
    tamanoBytes: datos.byteLength,
    reCodificada: true,
  };
}

export const fileSecurity = {
  prepararArchivoSeguro,
  validarNombreArchivo,
  detectarTipoPorFirma,
  validarPdfSinContenidoActivo,
  reCodificarImagen,
  generarNombreSeguro,
  construirRutaStorage,
  esRutaStorageSegura,
  TAMANO_MAXIMO_ARCHIVO_BYTES,
};

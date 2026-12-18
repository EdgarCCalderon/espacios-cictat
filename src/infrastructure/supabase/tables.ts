/**
 * Infraestructura — Nombres de tablas en Supabase (fuente única de verdad).
 * Verificados contra el esquema real del proyecto.
 */
export const TABLAS = {
  perfilesUsuarios: 'perfiles_usuarios',
  espacios: 'espacios',
  solicitudesReservas: 'solicitudes_reservas',
  documentosSolicitud: 'documentos_solicitud',
  historialEstadosSolicitud: 'historial_estados_solicitud',
  /** Bitácora de seguridad (sólo lectura para administradores por RLS). */
  securityAuditLogs: 'security_audit_logs',
} as const;

/**
 * Vistas públicas sanitizadas (Parche de Seguridad V1 · anti-IDOR).
 * `calendario_publico_disponibilidad` expone SÓLO:
 * id, espacio_id, fecha_evento, hora_inicio, hora_fin, hora_fin_limpieza, estado
 * (nunca `usuario_id`, `tema_evento` ni datos personales).
 */
export const VISTAS = {
  calendarioPublico: 'calendario_publico_disponibilidad',
} as const;

/**
 * Buckets de Storage.
 * - `identificaciones` y `formatos_pdf` son PRIVADOS (sólo Signed URLs).
 * - `espacios-fotos` es el bucket público para las fotografías del catálogo de espacios.
 */
export const BUCKETS = {
  identificaciones: 'identificaciones',
  formatosPdf: 'formatos_pdf',
  espaciosFotos: 'espacios-fotos',
  /** Bucket heredado de versiones anteriores (respaldo). */
  documentosSolicitud: 'documentos-solicitud',
} as const;

/** Vigencia de las Signed URLs para ver credenciales / INE / PDFs (segundos). */
export const SIGNED_URL_TTL_SEGUNDOS = 300;

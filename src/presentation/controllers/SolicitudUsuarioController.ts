/**
 * Presentación — SolicitudUsuarioController
 *
 * Controlador de dominio para operaciones del flujo de solicitante (Fase 5):
 * - Validación de disponibilidad y reglas de negocio institucionales (24h anticipación, 08:00–15:00, limpieza).
 * - Carga y almacenamiento de Credencial UJAT o INE en Supabase Storage (bucket 'identificaciones').
 * - Orquestación completa de creación de solicitud + generación automática de Formato PDF pre-llenado.
 * - Consulta enriquecida de "Mis Solicitudes" e historial de auditoría.
 * - Cancelación de solicitudes propias.
 * - Suscripción en tiempo real a los cambios de estado de las solicitudes.
 */

import type { DocumentPickerAsset } from 'expo-document-picker';

import {
  construirRutaStorage,
  ErrorArchivoInseguro,
  prepararArchivoSeguro,
  type ArchivoSeguro,
} from '@/application/security/fileSecurity';
import {
  esFechaISOValida,
  esHoraValida,
  esUUIDValido,
  exigirUUID,
  sanitizeInput,
} from '@/application/security/sanitizer';
import { generadorFormatoPDFService } from '@/application/services/GeneradorFormatoPDFService';
import { cumpleAnticipacion24Horas, esFinDeSemanaISO } from '@/application/utils/dateUtils';
import type {
  DocumentoSolicitud,
  Espacio,
  EstadoSolicitud,
  HistorialEstadoSolicitud,
  NuevoDocumentoSolicitud,
  PerfilUsuario,
  RolUsuario,
  SolicitudReserva,
} from '@/domain/models';
import { repositorios } from '@/infrastructure/repositories';
import { supabase } from '@/infrastructure/supabase/supabaseClient';
import { BUCKETS, TABLAS, VISTAS } from '@/infrastructure/supabase/tables';

// Nombres de buckets privados para almacenamiento
const BUCKET_IDENTIFICACIONES = BUCKETS.identificaciones;
const BUCKET_FALLBACK_STORAGE = BUCKETS.documentosSolicitud;

// ─────────────────────────────────────────────────────────────────────────────
// Tipos del Controlador
// ─────────────────────────────────────────────────────────────────────────────

/** Resultado de la validación de disponibilidad y reglas de negocio. */
export interface ResultadoValidacion {
  ok: boolean;
  error?: string;
  aviso?: string;
  horaFinLimpieza?: string;
}

/** Solicitud enriquecida para el módulo del solicitante. */
export type SolicitudConDetalles = SolicitudReserva & {
  espacio: Espacio | null;
  documentos: DocumentoSolicitud[];
  historial: HistorialEstadoSolicitud[];
};

// ─────────────────────────────────────────────────────────────────────────────
// Helpers de tiempo
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Convierte "HH:mm" o "HH:mm:ss" en minutos totales desde medianoche.
 */
function horaAMinutos(hora: string): number {
  const [h, m] = hora.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

/**
 * Suma `deltaMins` minutos a una hora "HH:mm" y devuelve "HH:mm".
 */
function sumarMinutos(hora: string, deltaMins: number): string {
  const total = horaAMinutos(hora) + deltaMins;
  const hh = Math.floor(total / 60)
    .toString()
    .padStart(2, '0');
  const mm = (total % 60).toString().padStart(2, '0');
  return `${hh}:${mm}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Clase SolicitudUsuarioController
// ─────────────────────────────────────────────────────────────────────────────

class SolicitudUsuarioController {
  // ───────────────────────────────────────────────────────────────────────────
  // 1. Validar disponibilidad y reglas institucionales CICTAT
  // ───────────────────────────────────────────────────────────────────────────

  /**
   * Valida si la solicitud solicitada cumple con todas las reglas de negocio:
   * - Si el espacio es exclusivo para Alumnos de Posgrado (Cubículos 7 a 9), el usuario
   *   debe ser estudiante_posgrado o administrador.
   * - Horario permitido: horaInicio >= '08:00', horaFin <= '15:00' y horaFin > horaInicio.
   * - Regla de anticipación mínima de 24 horas.
   * - Cálculo del bloque de limpieza (+1 hora posterior).
   * - Detección de colisiones:
   *   * Si se traslapa con una 'aprobada' (incluyendo limpieza), bloquea el envío con error.
   *   * Si se traslapa únicamente con solicitudes 'pendiente', permite continuar con aviso.
   */
  async validarDisponibilidadYReglas(
    espacio: Espacio,
    perfil: PerfilUsuario,
    fechaISO: string,
    horaInicio: string,
    horaFin: string,
  ): Promise<ResultadoValidacion> {
    // 0. Validación defensiva de identificadores y formatos (Anti-IDOR)
    if (!esUUIDValido(espacio.id) || !esUUIDValido(perfil.id)) {
      return { ok: false, error: 'Identificador de espacio o usuario inválido.' };
    }
    if (!esFechaISOValida(fechaISO) || !esHoraValida(horaInicio) || !esHoraValida(horaFin)) {
      return { ok: false, error: 'La fecha o el horario seleccionado no tiene un formato válido.' };
    }

    // 1a. Regla: Días hábiles únicamente (lunes a viernes; fines de semana no laborales)
    if (esFinDeSemanaISO(fechaISO)) {
      return {
        ok: false,
        error:
          'Los sábados y domingos son días no laborales en el CICTAT. Selecciona una fecha de lunes a viernes.',
      };
    }

    // 1. Regla: Espacio exclusivo para alumnos de posgrado
    if (espacio.exclusivo_alumnos_posgrado) {
      const rolesPermitidos: RolUsuario[] = ['estudiante_posgrado', 'administrador'];
      if (!rolesPermitidos.includes(perfil.rol)) {
        return {
          ok: false,
          error:
            'Este espacio (Cubículo de estudio) es de uso exclusivo para Alumnos de Posgrado del CICTAT - UJAT.',
        };
      }
    }

    // 2. Regla: Horario operativo (08:00 a 15:00)
    if (horaInicio < '08:00') {
      return { ok: false, error: 'El horario de inicio no puede ser anterior a las 08:00 hrs.' };
    }
    if (horaFin > '15:00') {
      return { ok: false, error: 'El horario de fin no puede ser posterior a las 15:00 hrs.' };
    }
    if (horaFin <= horaInicio) {
      return { ok: false, error: 'La hora de finalización debe ser posterior a la hora de inicio.' };
    }

    // 3. Regla: Anticipación mínima de 24 horas (hora local del dispositivo)
    if (!cumpleAnticipacion24Horas(fechaISO, horaInicio)) {
      return {
        ok: false,
        error:
          'Las reservas requieren realizarse con un mínimo de 24 horas de anticipación a la hora de inicio solicitada.',
      };
    }

    // 4. Calcular hora_fin_limpieza (+1 hora posterior)
    const horaFinLimpieza = sumarMinutos(horaFin, 60);

    // 5. Consultar disponibilidad desde la vista pública sanitizada (Anti-IDOR: sin usuario_id ni tema_evento)
    const { data: solicitudesExistentes, error: dbError } = await supabase
      .from(VISTAS.calendarioPublico)
      .select('id, hora_inicio, hora_fin, hora_fin_limpieza, estado')
      .eq('espacio_id', espacio.id)
      .eq('fecha_evento', fechaISO)
      .in('estado', ['aprobada', 'pendiente'] satisfies EstadoSolicitud[]);

    if (dbError) {
      return {
        ok: false,
        error: `Error al consultar la disponibilidad en la base de datos: ${dbError.message}`,
      };
    }

    // 6. Detectar traslapes de horario
    const iniA = horaAMinutos(horaInicio);
    const finA = horaAMinutos(horaFinLimpieza);

    let soloTraslapeConPendiente = false;

    for (const sol of solicitudesExistentes ?? []) {
      const inB = horaAMinutos(sol.hora_inicio as string);
      const finBLimpieza = sol.hora_fin_limpieza
        ? horaAMinutos(sol.hora_fin_limpieza as string)
        : horaAMinutos(sol.hora_fin as string) + 60;

      // Dos intervalos [A_ini, A_fin] y [B_ini, B_fin] se traslapan si:
      // A_ini < B_fin && A_fin > B_ini
      const hayTraslape = iniA < finBLimpieza && finA > inB;

      if (hayTraslape) {
        if ((sol.estado as EstadoSolicitud) === 'aprobada') {
          return {
            ok: false,
            error: `El horario solicitado (${horaInicio} a ${horaFin} hrs, bloque protegido hasta ${horaFinLimpieza} hrs) colisiona con una reserva formalmente aprobada.`,
          };
        }
        // Estado pendiente
        soloTraslapeConPendiente = true;
      }
    }

    if (soloTraslapeConPendiente) {
      return {
        ok: true,
        aviso:
          'Existen otras solicitudes pendientes en este horario. Tu solicitud será enviada a evaluación; recuerda que al aprobarse una, las demás en el mismo horario serán descartadas automáticamente.',
        horaFinLimpieza,
      };
    }

    return { ok: true, horaFinLimpieza };
  }

  // ───────────────────────────────────────────────────────────────────────────
  // 2. Subir Archivo de Identificación (Credencial / INE)
  // ───────────────────────────────────────────────────────────────────────────

  /**
   * Sube la identificación oficial (Credencial Posgrado o INE) al bucket 'identificaciones'
   * de Supabase Storage e inserta la referencia en `public.documentos_solicitud`.
   */
  async subirArchivoIdentificacion(
    usuarioId: string,
    solicitudId: string,
    archivoSeleccionado: DocumentPickerAsset,
    rol: RolUsuario,
    archivoPrevalidado?: ArchivoSeguro,
  ): Promise<{ path: string; url: string | null }> {
    const uid = exigirUUID(usuarioId, 'identificador del usuario');
    const sid = exigirUUID(solicitudId, 'identificador de la solicitud');
    const tipoDocumento = rol === 'publico_general' ? 'ine_externo' : 'credencial_posgrado';

    // 1. Validación estricta anti Web Shells, doble extensión, magic bytes, 5 MB y re-codificación
    let archivoSeguro: ArchivoSeguro;
    if (archivoPrevalidado) {
      archivoSeguro = archivoPrevalidado;
    } else {
      try {
        archivoSeguro = await prepararArchivoSeguro(archivoSeleccionado, {
          prefijoNombre: tipoDocumento,
        });
      } catch (err) {
        if (err instanceof ErrorArchivoInseguro) {
          void repositorios.auditoria.registrar({
            evento: 'ARCHIVO_RECHAZADO_SEGURIDAD',
            severidad: 'WARNING',
            usuario_id: uid,
            tabla_afectada: TABLAS.documentosSolicitud,
            detalle: {
              solicitud_id: sid,
              nombre_archivo: sanitizeInput(archivoSeleccionado.name, 160),
              mime_declarado: archivoSeleccionado.mimeType ?? null,
              tamano_declarado: archivoSeleccionado.size ?? null,
              motivo: err.message,
            },
          });
        }
        throw err;
      }
    }

    // 2. Ruta segura obligatoria en bucket privado: `${userId}/${solicitudId}/${nombreSeguro}`
    const path = construirRutaStorage(uid, sid, archivoSeguro.nombreSeguro);

    // 3. Subir binario limpio al bucket PRIVADO 'identificaciones' (fallback controlado si no existe)
    let bucketElegido: string = BUCKET_IDENTIFICACIONES;
    let { error: uploadError } = await supabase.storage
      .from(BUCKET_IDENTIFICACIONES)
      .upload(path, archivoSeguro.datos, {
        contentType: archivoSeguro.mimeType,
        upsert: true,
      });

    if (uploadError && /bucket.*not.*found/i.test(uploadError.message)) {
      bucketElegido = BUCKET_FALLBACK_STORAGE;
      const resFallback = await supabase.storage
        .from(BUCKET_FALLBACK_STORAGE)
        .upload(path, archivoSeguro.datos, {
          contentType: archivoSeguro.mimeType,
          upsert: true,
        });
      uploadError = resFallback.error;
    }

    if (uploadError) {
      throw new Error(
        `Error al subir la identificación oficial al almacenamiento seguro: ${uploadError.message}`,
      );
    }

    // 4. Registrar referencia privada en `documentos_solicitud` (NUNCA se guarda URL pública)
    const nuevoDocumento: NuevoDocumentoSolicitud = {
      solicitud_id: sid,
      tipo_documento: tipoDocumento,
      nombre_archivo: archivoSeguro.nombreOriginalSanitizado,
      storage_path: path,
      storage_bucket: bucketElegido,
      url_descarga: null,
      mime_type: archivoSeguro.mimeType,
    };

    const { error: insertError } = await supabase
      .from(TABLAS.documentosSolicitud)
      .insert(nuevoDocumento);

    if (insertError) {
      throw new Error(`Error al registrar el documento en la base de datos: ${insertError.message}`);
    }

    return { path, url: null };
  }

  // ───────────────────────────────────────────────────────────────────────────
  // 3. Crear Solicitud Completa (Orquestador Fase 5)
  // ───────────────────────────────────────────────────────────────────────────

  /**
   * Orquesta la creación completa en orden estricto:
   * 1. Validación de reglas y disponibilidad.
   * 2. Insert en public.solicitudes_reservas con estado 'pendiente'.
   * 3. Subida del documento de identificación oficial a Supabase Storage.
   * 4. Generación, subida a Storage y registro del Formato PDF pre-llenado sin firma.
   * 5. Retorno de la solicitud creada y la URI/URL del PDF.
   */
  async crearSolicitudCompleta(params: {
    espacio: Espacio;
    perfil: PerfilUsuario;
    fechaISO: string;
    horaInicio: string;
    horaFin: string;
    horaFinLimpieza: string;
    temaEvento: string;
    archivoIdentificacion: DocumentPickerAsset;
  }): Promise<{ solicitud: SolicitudReserva; pdfUri: string; pdfUrl: string | null }> {
    const {
      espacio,
      perfil,
      fechaISO,
      horaInicio,
      horaFin,
      horaFinLimpieza,
      temaEvento,
      archivoIdentificacion,
    } = params;

    const uid = exigirUUID(perfil.id, 'identificador del usuario');
    const eid = exigirUUID(espacio.id, 'identificador del espacio');
    const temaSanitizado = sanitizeInput(temaEvento, 500);
    if (!temaSanitizado) {
      throw new Error('Por favor describe un tema o motivo válido para el evento.');
    }

    // Paso 1: Re-validar reglas de negocio
    const validacion = await this.validarDisponibilidadYReglas(
      espacio,
      perfil,
      fechaISO,
      horaInicio,
      horaFin,
    );
    if (!validacion.ok) {
      throw new Error(validacion.error ?? 'La solicitud no cumple con las reglas institucionales.');
    }

    // Paso 1.5 (A-01): Validar y re-codificar el archivo ANTES de insertar en BD para no crear solicitudes huérfanas.
    const tipoDocumento = perfil.rol === 'publico_general' ? 'ine_externo' : 'credencial_posgrado';
    let archivoSeguro: ArchivoSeguro;
    try {
      archivoSeguro = await prepararArchivoSeguro(archivoIdentificacion, {
        prefijoNombre: tipoDocumento,
      });
    } catch (err) {
      if (err instanceof ErrorArchivoInseguro) {
        void repositorios.auditoria.registrar({
          evento: 'ARCHIVO_RECHAZADO_SEGURIDAD',
          severidad: 'WARNING',
          usuario_id: uid,
          tabla_afectada: TABLAS.documentosSolicitud,
          detalle: {
            solicitud_id: null,
            nombre_archivo: sanitizeInput(archivoIdentificacion.name, 160),
            mime_declarado: archivoIdentificacion.mimeType ?? null,
            tamano_declarado: archivoIdentificacion.size ?? null,
            motivo: err.message,
          },
        });
      }
      throw err;
    }

    // Paso 2 (M-03): Insert usando siempre `horaFinLimpieza` autoritativa calculada por el controlador.
    const horaFinLimpiezaAutoritativa = validacion.horaFinLimpieza ?? sumarMinutos(horaFin, 60);
    const insertPayload = {
      usuario_id: uid,
      espacio_id: eid,
      fecha_evento: fechaISO,
      hora_inicio: horaInicio,
      hora_fin: horaFin,
      hora_fin_limpieza: horaFinLimpiezaAutoritativa,
      tema_evento: temaSanitizado,
      estado: 'pendiente' satisfies EstadoSolicitud,
    };

    const { data: solicitudData, error: insertError } = await supabase
      .from(TABLAS.solicitudesReservas)
      .insert(insertPayload)
      .select()
      .single();

    if (insertError || !solicitudData) {
      throw new Error(
        `Error al registrar la solicitud de reserva: ${insertError?.message ?? 'Sin respuesta del servidor'}`,
      );
    }

    const solicitud = solicitudData as SolicitudReserva;

    // Paso 3 (A-01): Subida de Credencial / INE con limpieza/rollback automático si falla Storage o BD.
    try {
      await this.subirArchivoIdentificacion(
        uid,
        solicitud.id,
        archivoIdentificacion,
        perfil.rol,
        archivoSeguro,
      );
    } catch (uploadErr) {
      try {
        const { error: delErr } = await supabase
          .from(TABLAS.solicitudesReservas)
          .delete()
          .eq('id', solicitud.id)
          .eq('usuario_id', uid);
        if (delErr) {
          await supabase
            .from(TABLAS.solicitudesReservas)
            .update({
              estado: 'cancelada' satisfies EstadoSolicitud,
              motivo_rechazo_cancelacion:
                'Cancelada automáticamente por fallo al adjuntar la identificación oficial.',
            })
            .eq('id', solicitud.id)
            .eq('usuario_id', uid);
        }
      } catch (cleanupErr) {
        console.warn('[SolicitudUsuarioController] No se pudo limpiar solicitud tras fallo de archivo:', cleanupErr);
      }
      throw uploadErr;
    }

    // Paso 4: Generación y subida del Formato PDF pre-llenado
    const { uri: pdfUri, publicUrl: pdfUrl } =
      await generadorFormatoPDFService.generarYSubirPDFPrellenado(perfil, espacio, solicitud);

    return { solicitud, pdfUri, pdfUrl };
  }

  // ───────────────────────────────────────────────────────────────────────────
  // 4. Módulo "Mis Solicitudes"
  // ───────────────────────────────────────────────────────────────────────────

  /**
   * Lista todas las solicitudes del usuario autenticado, enriquecidas con:
   * - Espacio solicitado
   * - Documentos adjuntos (credencial, formato pdf pre-llenado)
   * - Historial de estados (bitácora de auditoría)
   */
  async obtenerMisSolicitudes(usuarioId: string): Promise<SolicitudConDetalles[]> {
    if (!esUUIDValido(usuarioId)) return [];

    // Consulta única con relaciones anidadas (elimina la tormenta N+1 de 1+3N peticiones).
    const { data: filasAnidadas, error: nestedError } = await supabase
      .from(TABLAS.solicitudesReservas)
      .select(
        '*, espacio:espacios!espacio_id(*), documentos:documentos_solicitud(*), historial:historial_estados_solicitud(*)',
      )
      .eq('usuario_id', usuarioId)
      .order('created_at', { ascending: false });

    if (!nestedError && filasAnidadas) {
      return (filasAnidadas as Record<string, unknown>[]).map((raw) => {
        const espacioRaw = raw.espacio;
        const docsRaw = raw.documentos;
        const histRaw = raw.historial;
        const espacio = (Array.isArray(espacioRaw) ? espacioRaw[0] : espacioRaw) as Espacio | null;
        const documentos = (Array.isArray(docsRaw) ? docsRaw : []) as DocumentoSolicitud[];
        const historial = (Array.isArray(histRaw) ? [...histRaw] : []) as HistorialEstadoSolicitud[];
        historial.sort((a, b) => a.fecha_cambio.localeCompare(b.fecha_cambio));

        return {
          ...(raw as unknown as SolicitudReserva),
          espacio: espacio ?? null,
          documentos,
          historial,
        };
      });
    }

    // Respaldo por lotes (máximo 4 consultas totales sin N+1) si el join embebido no responde
    const { data: solicitudes, error } = await supabase
      .from(TABLAS.solicitudesReservas)
      .select('*')
      .eq('usuario_id', usuarioId)
      .order('created_at', { ascending: false });

    if (error) {
      throw new Error(`Error al consultar tus solicitudes: ${error.message}`);
    }

    const lista = (solicitudes as SolicitudReserva[]) ?? [];
    if (lista.length === 0) return [];

    const solicitudIds = lista.map((s) => s.id);
    const espacioIds = Array.from(new Set(lista.map((s) => s.espacio_id)));

    const [espaciosRes, docsRes, histRes] = await Promise.all([
      supabase.from(TABLAS.espacios).select('*').in('id', espacioIds),
      supabase.from(TABLAS.documentosSolicitud).select('*').in('solicitud_id', solicitudIds),
      supabase
        .from(TABLAS.historialEstadosSolicitud)
        .select('*')
        .in('solicitud_id', solicitudIds)
        .order('fecha_cambio', { ascending: true }),
    ]);

    const mapaEspacios = new Map<string, Espacio>(
      ((espaciosRes.data as Espacio[]) ?? []).map((e) => [e.id, e]),
    );
    const mapaDocs = new Map<string, DocumentoSolicitud[]>();
    for (const d of (docsRes.data as DocumentoSolicitud[]) ?? []) {
      const arr = mapaDocs.get(d.solicitud_id) ?? [];
      arr.push(d);
      mapaDocs.set(d.solicitud_id, arr);
    }
    const mapaHist = new Map<string, HistorialEstadoSolicitud[]>();
    for (const h of (histRes.data as HistorialEstadoSolicitud[]) ?? []) {
      const arr = mapaHist.get(h.solicitud_id) ?? [];
      arr.push(h);
      mapaHist.set(h.solicitud_id, arr);
    }

    return lista.map((sol) => ({
      ...sol,
      espacio: mapaEspacios.get(sol.espacio_id) ?? null,
      documentos: mapaDocs.get(sol.id) ?? [],
      historial: mapaHist.get(sol.id) ?? [],
    }));
  }

  // ───────────────────────────────────────────────────────────────────────────
  // 5. Cancelar Solicitud Propia
  // ───────────────────────────────────────────────────────────────────────────

  /**
   * Permite al solicitante cancelar una solicitud suya que esté 'pendiente' o 'aprobada'.
   */
  async cancelarSolicitudPropia(
    solicitudId: string,
    usuarioId: string,
    motivo: string,
  ): Promise<{ ok: boolean; error?: string }> {
    if (!esUUIDValido(solicitudId) || !esUUIDValido(usuarioId)) {
      return { ok: false, error: 'Identificador de solicitud o usuario inválido.' };
    }

    const { data: solicitud, error: fetchError } = await supabase
      .from(TABLAS.solicitudesReservas)
      .select('id, usuario_id, estado')
      .eq('id', solicitudId)
      .single();

    if (fetchError || !solicitud) {
      return { ok: false, error: 'No se encontró la solicitud de reserva indicada.' };
    }

    if ((solicitud as { usuario_id: string }).usuario_id !== usuarioId) {
      return { ok: false, error: 'No cuentas con autorización para cancelar esta solicitud.' };
    }

    const estadoActual = (solicitud as { estado: EstadoSolicitud }).estado;
    const estadosCancelables: EstadoSolicitud[] = ['pendiente', 'aprobada'];
    if (!estadosCancelables.includes(estadoActual)) {
      return {
        ok: false,
        error: `No es posible cancelar una solicitud con estado actual '${estadoActual}'.`,
      };
    }

    const motivoSanitizado = sanitizeInput(motivo, 500) || 'Cancelada por el solicitante.';

    const { error: updateError } = await supabase
      .from(TABLAS.solicitudesReservas)
      .update({
        estado: 'cancelada' satisfies EstadoSolicitud,
        motivo_rechazo_cancelacion: motivoSanitizado,
      })
      .eq('id', solicitudId);

    if (updateError) {
      return { ok: false, error: `Error al cancelar la solicitud: ${updateError.message}` };
    }

    return { ok: true };
  }

  // ───────────────────────────────────────────────────────────────────────────
  // 6. Suscripción en Tiempo Real (Realtime)
  // ───────────────────────────────────────────────────────────────────────────

  /**
   * Suscribe a cambios en vivo de las solicitudes del usuario actual.
   */
  suscribirMisSolicitudes(
    usuarioId: string,
    onCambio: (solicitudes: SolicitudConDetalles[]) => void,
  ): () => void {
    if (!esUUIDValido(usuarioId)) {
      return () => {};
    }

    let activo = true;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    const programarRefresco = () => {
      if (!activo) return;
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        if (!activo) return;
        this.obtenerMisSolicitudes(usuarioId)
          .then((datos) => {
            if (activo) onCambio(datos);
          })
          .catch((err: unknown) => {
            console.warn('[SolicitudUsuarioController] Error al refrescar realtime:', err);
          });
      }, 300);
    };

    const canal = supabase
      .channel(`mis-solicitudes-${usuarioId}-${Math.random().toString(36).slice(2, 7)}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: TABLAS.solicitudesReservas,
          filter: `usuario_id=eq.${usuarioId}`,
        },
        programarRefresco,
      )
      .subscribe();

    return () => {
      activo = false;
      if (debounceTimer) clearTimeout(debounceTimer);
      void supabase.removeChannel(canal);
    };
  }
}

export const solicitudUsuarioController = new SolicitudUsuarioController();

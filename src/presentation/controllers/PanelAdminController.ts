/**
 * Presentación (Controlador MVC) — Panel de Administración y Control (Fase 6).
 *
 * Orquesta los repositorios de `solicitudes_reservas`, `espacios`,
 * `documentos_solicitud` e `historial_estados_solicitud` con las reglas puras
 * de dominio (`calcularColisionesPendientes`, `construirReporteOcupacion`).
 *
 * Manejo de errores: todas las operaciones de repositorio propagan
 * `RepositorioError` con `message`, `details`, `hint` y `code` reales de
 * PostgREST, sin ocultar nunca la causa.
 */
import {
  ErrorArchivoInseguro,
  prepararArchivoSeguro,
  type ArchivoEntrada,
} from '@/application/security/fileSecurity';
import {
  exigirUUID,
  sanitizeInput,
  sanitizeInputONull,
  sanitizarUrlImagenPublica,
} from '@/application/security/sanitizer';
import type {
  Espacio,
  EstadoDictamen,
  EstadoSolicitud,
  HistorialAuditoriaItem,
  ISODate,
  NuevoDocumentoSolicitud,
  PerfilUsuario,
  ReporteOcupacionDTO,
  ResumenSeguridad24h,
  SecurityAuditLogItem,
  SeveridadSeguridad,
  SolicitudAdminItem,
  SolicitudReserva,
  UUID,
} from '@/domain/models';
import type {
  IDocumentoSolicitudRepository,
  IEspacioRepository,
  IHistorialSolicitudRepository,
  IPerfilRepository,
  ISecurityAuditRepository,
  ISolicitudReservaRepository,
  ReferenciaDocumentoStorage,
} from '@/domain/repositories';
import {
  calcularColisionesPendientes,
  construirReporteOcupacion,
  obtenerFechaDemoValidada,
} from '@/domain/usecases/panelAdmin';
import { repositorios } from '@/infrastructure/repositories';
import { SIGNED_URL_TTL_SEGUNDOS } from '@/infrastructure/supabase/tables';

export interface PanelAdminControllerDeps {
  solicitudes: ISolicitudReservaRepository;
  espacios: IEspacioRepository;
  documentos: IDocumentoSolicitudRepository;
  historial: IHistorialSolicitudRepository;
  auditoria: ISecurityAuditRepository;
  perfiles: IPerfilRepository;
}

export interface ResultadoLogsSeguridad {
  logs: SecurityAuditLogItem[];
  resumen24h: ResumenSeguridad24h;
}

const PATRON_EVENTO_SOSPECHOSO =
  /INTENTO_|BLOQUEO_|RECHAZADO_SEGURIDAD|RATE_LIMIT|ESCALADA|NO_AUTORIZADO|DENEGADO|SOSPECHOS|ATAQUE|FORBIDDEN|FUERZA_BRUTA/i;

const PATRON_EVENTO_ADMIN = /(?:^|_)ADMIN(?:_|$)/i;

/** Indica si un evento corresponde a actividad sospechosa / alerta de seguridad. */
export function esEventoSospechoso(
  item: Pick<SecurityAuditLogItem, 'severidad' | 'evento'>,
): boolean {
  const sev = String(item.severidad ?? '').toUpperCase();
  return (
    sev === 'CRITICAL' ||
    sev === 'WARNING' ||
    PATRON_EVENTO_SOSPECHOSO.test(item.evento ?? '')
  );
}

/** Indica si un evento corresponde a actividad de un administrador. */
export function esEventoDeAdmin(
  item: Pick<SecurityAuditLogItem, 'evento' | 'usuario'>,
): boolean {
  if (item.usuario?.rol === 'administrador') return true;
  if (
    !PATRON_EVENTO_SOSPECHOSO.test(item.evento ?? '') &&
    PATRON_EVENTO_ADMIN.test(item.evento ?? '')
  ) {
    return true;
  }
  return false;
}

/**
 * Regla del Monitor de Seguridad: sólo mostrar eventos sospechosos
 * (CRITICAL / WARNING / bloqueos) y actividad de Administradores,
 * excluyendo eventos rutinarios INFO de usuarios regulares.
 */
export function esEventoRelevanteMonitorSeguridad(item: SecurityAuditLogItem): boolean {
  return esEventoSospechoso(item) || esEventoDeAdmin(item);
}

export interface ResultadoDictamenAdmin {
  solicitudActualizada: SolicitudReserva;
  solicitudesRecargadas: SolicitudAdminItem[];
}

export interface ResultadoDemoAdmin {
  creadas: SolicitudReserva[];
  fechaDemoISO: ISODate;
  salaColisionNombre: string;
}

export class PanelAdminController {
  private readonly solicitudes: ISolicitudReservaRepository;
  private readonly espacios: IEspacioRepository;
  private readonly documentos: IDocumentoSolicitudRepository;
  private readonly historial: IHistorialSolicitudRepository;
  private readonly auditoria: ISecurityAuditRepository;
  private readonly perfiles: IPerfilRepository;

  constructor(deps: PanelAdminControllerDeps) {
    this.solicitudes = deps.solicitudes;
    this.espacios = deps.espacios;
    this.documentos = deps.documentos;
    this.historial = deps.historial;
    this.auditoria = deps.auditoria;
    this.perfiles = deps.perfiles;
  }

  // ── 1. Bandeja de solicitudes con detección de colisiones en memoria ────────

  async listarSolicitudesAdmin(filtroEstado?: EstadoSolicitud): Promise<SolicitudAdminItem[]> {
    const filas = await this.solicitudes.listarParaAdmin(filtroEstado);
    return calcularColisionesPendientes(filas);
  }

  // ── 2. Dictamen (aprobar / rechazar / cancelar) + recarga post-trigger ─────

  async dictaminarSolicitud(
    solicitudId: UUID,
    adminId: UUID,
    nuevoEstado: EstadoDictamen,
    motivo?: string,
  ): Promise<ResultadoDictamenAdmin> {
    const sid = exigirUUID(solicitudId, 'identificador de la solicitud');
    const aid = exigirUUID(adminId, 'identificador del administrador');

    const motivoLimpio = sanitizeInputONull(motivo, 500);
    if ((nuevoEstado === 'rechazada' || nuevoEstado === 'cancelada') && !motivoLimpio) {
      throw new Error(
        nuevoEstado === 'rechazada'
          ? 'Escribe el motivo del rechazo antes de confirmar.'
          : 'Escribe el motivo de la cancelación antes de confirmar.',
      );
    }

    const solicitudActualizada = await this.solicitudes.dictaminar({
      solicitudId: sid,
      adminId: aid,
      nuevoEstado,
      motivo: motivoLimpio,
      fechaDictamenISO: new Date().toISOString(),
    });

    // Al pasar a 'aprobada', el trigger SQL `trg_after_solicitud_reserva` en
    // Supabase bloquea hasta `hora_fin_limpieza` (+1h) y rechaza en cascada las
    // solicitudes pendientes en colisión. Recargamos de inmediato.
    const solicitudesRecargadas = await this.listarSolicitudesAdmin();

    return {
      solicitudActualizada,
      solicitudesRecargadas,
    };
  }

  // ── 3. Gestión del catálogo de espacios y mantenimiento ────────────────────

  async listarEspaciosAdmin(): Promise<Espacio[]> {
    return this.espacios.listarCatalogo();
  }

  async actualizarEspacioCatalogo(
    espacioId: UUID,
    datos: Partial<Espacio>,
  ): Promise<Espacio> {
    const eid = exigirUUID(espacioId, 'identificador del espacio');
    if (datos.capacidad !== undefined && (!Number.isFinite(datos.capacidad) || datos.capacidad < 1)) {
      throw new Error('La capacidad del espacio debe ser un número mayor o igual a 1.');
    }

    const datosSanitizados: Partial<Espacio> = { ...datos };
    // La columna `imagenes` no existe en `public.espacios`; siempre persistir únicamente en `imagen_url`.
    delete datosSanitizados.imagenes;

    if (datos.nombre !== undefined) {
      datosSanitizados.nombre = sanitizeInput(datos.nombre, 120);
    }
    if (datos.equipamiento_incluido !== undefined) {
      datosSanitizados.equipamiento_incluido = sanitizeInputONull(datos.equipamiento_incluido, 1000);
    }
    if (datos.reglamento !== undefined) {
      datosSanitizados.reglamento = sanitizeInputONull(datos.reglamento, 1000);
    }
    if (datos.imagenes !== undefined) {
      const imgsSeguras = (datos.imagenes ?? [])
        .map((url) => sanitizarUrlImagenPublica(url))
        .filter((u): u is string => Boolean(u));
      datosSanitizados.imagen_url = imgsSeguras.length > 0 ? imgsSeguras.join('||') : null;
    } else if (datos.imagen_url !== undefined) {
      const partes = (datos.imagen_url ?? '')
        .split('||')
        .map((url) => sanitizarUrlImagenPublica(url))
        .filter((u): u is string => Boolean(u));
      datosSanitizados.imagen_url = partes.length > 0 ? partes.join('||') : null;
    }

    return this.espacios.actualizar(eid, datosSanitizados);
  }

  async toggleEstadoEspacio(espacioId: UUID, estaActivo: boolean): Promise<Espacio> {
    const eid = exigirUUID(espacioId, 'identificador del espacio');
    return this.espacios.actualizar(eid, { esta_activo: estaActivo });
  }

  /**
   * Valida, re-codifica a JPEG limpio (anti-WebShell/EXIF, máx. 5 MB) y sube una
   * fotografía del catálogo al bucket público `espacios-fotos`, devolviendo su URL `https://`.
   */
  async subirFotoEspacio(
    espacioId: UUID,
    codigoEspacio: string,
    archivo: ArchivoEntrada,
  ): Promise<string> {
    const eid = exigirUUID(espacioId, 'identificador del espacio');
    const prefijo =
      sanitizeInput(codigoEspacio, 24)
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, '') || 'espacio';

    const archivoSeguro = await prepararArchivoSeguro(archivo, { prefijoNombre: prefijo });
    if (archivoSeguro.mimeType !== 'image/jpeg' && archivoSeguro.mimeType !== 'image/png') {
      throw new ErrorArchivoInseguro(
        'Sólo se permiten fotografías en formato JPG o PNG para los espacios del catálogo.',
      );
    }

    return this.espacios.subirFoto({
      espacioId: eid,
      codigoEspacio: prefijo,
      nombreSeguro: archivoSeguro.nombreSeguro,
      datos: archivoSeguro.datos,
      mimeType: archivoSeguro.mimeType,
    });
  }

  // ── 4. Reporte de ocupación, KPIs y bitácora de auditoría ──────────────────

  async generarReporteOcupacion(
    fechaInicioISO: ISODate,
    fechaFinISO: ISODate,
  ): Promise<ReporteOcupacionDTO> {
    const [filasSolicitudes, espacios] = await Promise.all([
      this.solicitudes.listarParaReporte(fechaInicioISO, fechaFinISO),
      this.espacios.listarCatalogo(),
    ]);

    const solicitudesConColision = calcularColisionesPendientes(filasSolicitudes);
    const idsSolicitudes = solicitudesConColision.map((s) => s.id);

    let historial: HistorialAuditoriaItem[] = [];
    try {
      const [porSolicitudes, reciente] = await Promise.all([
        this.historial.listarPorSolicitudes(idsSolicitudes),
        this.historial.listarReciente(40),
      ]);
      const mapa = new Map<UUID, HistorialAuditoriaItem>();
      for (const h of [...porSolicitudes, ...reciente]) {
        mapa.set(h.id, h);
      }
      historial = Array.from(mapa.values()).sort((a, b) =>
        b.fecha_cambio.localeCompare(a.fecha_cambio),
      );
    } catch (err) {
      console.warn('[PanelAdminController] No se pudo leer historial_estados_solicitud:', err);
    }

    return construirReporteOcupacion({
      fechaInicioISO,
      fechaFinISO,
      solicitudes: solicitudesConColision,
      espacios,
      historial,
    });
  }

  // ── 5. Generador de datos demo (independiente de la Fase 5) ─────────────────

  async generarDatosDemoParaPruebas(adminUserId: UUID): Promise<ResultadoDemoAdmin> {
    const aid = exigirUUID(adminUserId, 'identificador del administrador');
    if (!aid) {
      throw new Error('Debes tener sesión activa de Administrador para generar datos demo.');
    }

    const espacios = await this.espacios.listarCatalogo();
    if (espacios.length === 0) {
      throw new Error('No hay espacios registrados en public.espacios.');
    }

    // Buscamos Sala 1 (SALA-01) para las 2 solicitudes en colisión y un segundo espacio
    // (Cubículo 7 o Sala 2) para la tercera solicitud sin colisión.
    const sala1 =
      espacios.find((e) => e.codigo_espacio.toUpperCase() === 'SALA-01') ??
      espacios.find((e) => e.tipo_espacio === 'sala_posgrado') ??
      espacios[0];

    const otroEspacio =
      espacios.find((e) => e.codigo_espacio.toUpperCase() === 'CUB-07') ??
      espacios.find((e) => e.id !== sala1.id) ??
      sala1;

    const fechaDemoISO = obtenerFechaDemoValidada(new Date());

    // Insertamos las 3 solicitudes en estado 'pendiente':
    //  1) Sala 1: 09:00 a 11:00 (limpieza hasta 12:00)
    //  2) Sala 1: 10:00 a 12:00 (limpieza hasta 13:00) → ¡Colisión real con la #1!
    //  3) Cubículo 7 / Sala 2: 11:00 a 13:00 (limpieza hasta 14:00) → Sin colisión
    const s1 = await this.solicitudes.crearDemo({
      usuario_id: adminUserId,
      espacio_id: sala1.id,
      fecha_evento: fechaDemoISO,
      hora_inicio: '09:00:00',
      hora_fin: '11:00:00',
      hora_fin_limpieza: '12:00:00',
      tema_evento: '[DEMO COLISIÓN A] Examen predoctoral de Ciencias de la Computación',
    });

    const s2 = await this.solicitudes.crearDemo({
      usuario_id: adminUserId,
      espacio_id: sala1.id,
      fecha_evento: fechaDemoISO,
      hora_inicio: '10:00:00',
      hora_fin: '12:00:00',
      hora_fin_limpieza: '13:00:00',
      tema_evento: '[DEMO COLISIÓN B] Seminario de Investigación del Cuerpo Académico IA',
    });

    const s3 = await this.solicitudes.crearDemo({
      usuario_id: adminUserId,
      espacio_id: otroEspacio.id,
      fecha_evento: fechaDemoISO,
      hora_inicio: '11:00:00',
      hora_fin: '13:00:00',
      hora_fin_limpieza: '14:00:00',
      tema_evento: '[DEMO ESTUDIO POSGRADO]Asesoría y revisión de tesis de posgrado CICTAT',
    });

    const creadas = [s1, s2, s3];

    // Documentos dummy en `public.documentos_solicitud`
    const docsDummy: NuevoDocumentoSolicitud[] = [
      {
        solicitud_id: s1.id,
        tipo_documento: 'formato_pdf_prellenado',
        nombre_archivo: `Formato_Solicitud_${sala1.codigo_espacio}_ColisionA.pdf`,
        storage_path: `demo/${s1.id}/Formato_Solicitud_ColisionA.pdf`,
        mime_type: 'application/pdf',
      },
      {
        solicitud_id: s1.id,
        tipo_documento: 'credencial_posgrado',
        nombre_archivo: 'Credencial_UJAT_Posgrado_222H17001.pdf',
        storage_path: `demo/${s1.id}/Credencial_UJAT_Posgrado.pdf`,
        mime_type: 'application/pdf',
      },
      {
        solicitud_id: s2.id,
        tipo_documento: 'formato_pdf_prellenado',
        nombre_archivo: `Formato_Solicitud_${sala1.codigo_espacio}_ColisionB.pdf`,
        storage_path: `demo/${s2.id}/Formato_Solicitud_ColisionB.pdf`,
        mime_type: 'application/pdf',
      },
      {
        solicitud_id: s3.id,
        tipo_documento: 'credencial_posgrado',
        nombre_archivo: `Credencial_Posgrado_${otroEspacio.codigo_espacio}.pdf`,
        storage_path: `demo/${s3.id}/Credencial_Posgrado.pdf`,
        mime_type: 'application/pdf',
      },
    ];

    try {
      await this.documentos.crearVarios(docsDummy);
    } catch (err) {
      // Si las políticas RLS de documentos_solicitud aún restringen el insert directo,
      // conservamos las 3 solicitudes recién creadas para no bloquear la prueba de colisión.
      console.warn('[PanelAdminController] Aviso al insertar documentos dummy:', err);
    }

    return {
      creadas,
      fechaDemoISO,
      salaColisionNombre: `${sala1.codigo_espacio} · ${sala1.nombre}`,
    };
  }

  // ── 6. Monitor de Seguridad y Auditoría (`security_audit_logs`) ────────────

  async listarLogsSeguridad(
    severidad?: SeveridadSeguridad,
    limite = 200,
  ): Promise<ResultadoLogsSeguridad> {
    const hace24hISO = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const [crudos, crudos24h] = await Promise.all([
      this.auditoria.listar({ severidad, limite }),
      this.auditoria.listar({ desdeISO: hace24hISO, limite: 500 }),
    ]);

    const userIds = Array.from(
      new Set(
        [...crudos, ...crudos24h]
          .map((l) => l.usuario_id)
          .filter((id): id is UUID => typeof id === 'string' && id.length > 0),
      ),
    );

    const mapaPerfiles = new Map<
      UUID,
      Pick<PerfilUsuario, 'id' | 'nombre_completo' | 'correo' | 'rol'>
    >();

    if (userIds.length > 0) {
      try {
        const perfiles = await this.perfiles.obtenerResumenPorIds(userIds);
        for (const p of perfiles) {
          mapaPerfiles.set(p.id, p);
        }
      } catch (err) {
        console.warn('[PanelAdminController] No se pudieron enriquecer perfiles en logs:', err);
      }
    }

    const enriquecer = (lista: typeof crudos): SecurityAuditLogItem[] =>
      lista
        .map((l) => ({
          ...l,
          usuario: l.usuario_id ? mapaPerfiles.get(l.usuario_id) ?? null : null,
        }))
        .filter(esEventoRelevanteMonitorSeguridad);

    const logs = enriquecer(crudos);
    const logs24hRelevantes = enriquecer(crudos24h);

    let critical = 0;
    let warning = 0;
    let info = 0;
    for (const item of logs24hRelevantes) {
      const sev = String(item.severidad ?? '').toUpperCase();
      if (sev === 'CRITICAL') critical += 1;
      else if (sev === 'WARNING') warning += 1;
      else if (sev === 'INFO') info += 1;
    }

    const resumen24h: ResumenSeguridad24h = {
      critical,
      warning,
      info,
      total: critical + warning + info,
    };

    return { logs, resumen24h };
  }

  // ── Auxiliar: generar Signed URL temporal (300 s) de un documento privado ──

  async obtenerUrlDocumento(
    documento: ReferenciaDocumentoStorage,
  ): Promise<string | null> {
    return this.documentos.obtenerUrlFirmada(documento, SIGNED_URL_TTL_SEGUNDOS);
  }
}

/** Instancia única del controlador administrativo conectada a Supabase. */
export const panelAdminController = new PanelAdminController({
  solicitudes: repositorios.solicitudes,
  espacios: repositorios.espacios,
  documentos: repositorios.documentos,
  historial: repositorios.historial,
  auditoria: repositorios.auditoria,
  perfiles: repositorios.perfiles,
});

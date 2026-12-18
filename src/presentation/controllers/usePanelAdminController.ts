/**
 * Hook de presentación — Estado reactivo y suscripción Realtime para el Panel
 * de Administración (Fase 6 + Parche de Seguridad V1).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { ArchivoEntrada } from '@/application/security/fileSecurity';
import type {
  Espacio,
  EstadoDictamen,
  EstadoSolicitud,
  ISODate,
  ReporteOcupacionDTO,
  ResumenSeguridad24h,
  SecurityAuditLogItem,
  SeveridadSeguridad,
  SolicitudAdminItem,
  UUID,
} from '@/domain/models';
import type { EstadoEnVivo, ReferenciaDocumentoStorage } from '@/domain/repositories';
import {
  aFechaISOLocal,
  esFinDeSemana,
  primerDiaHabilReservable,
  siguienteDiaHabil,
  sumarDias,
} from '@/domain/usecases/calendario';
import {
  errorInfoDesde,
  repositorios,
  type ErrorInfo,
} from '@/infrastructure/repositories';
import { useAuth } from '../context/AuthContext';
import { useDebouncedCallback } from '../hooks/useDebouncedCallback';
import { panelAdminController } from './PanelAdminController';

export type VistaPanelAdmin = 'bandeja' | 'calendario' | 'espacios' | 'reportes' | 'seguridad';
export type FiltroEstadoBandeja = EstadoSolicitud | 'todas';
export type FiltroSeveridadSeguridad = SeveridadSeguridad | 'todas';

export interface ConteosBandejaAdmin {
  todas: number;
  pendiente: number;
  aprobada: number;
  rechazada: number;
  cancelada: number;
  colisionesPendientes: number;
}

const RESUMEN_SEGURIDAD_VACIO: ResumenSeguridad24h = {
  critical: 0,
  warning: 0,
  info: 0,
  total: 0,
};

export const usePanelAdminController = () => {
  const { user } = useAuth();
  const adminId = user?.id ?? '';

  const hoyISO = useMemo(() => aFechaISOLocal(new Date()), []);
  const [vistaActiva, setVistaActiva] = useState<VistaPanelAdmin>('bandeja');
  const [filtroEstado, setFiltroEstado] = useState<FiltroEstadoBandeja>('pendiente');
  const [filtroSeveridadSeguridad, setFiltroSeveridadSeguridad] =
    useState<FiltroSeveridadSeguridad>('todas');

  // Datos principales
  const [solicitudes, setSolicitudes] = useState<SolicitudAdminItem[]>([]);
  const [espacios, setEspacios] = useState<Espacio[]>([]);
  const [reporte, setReporte] = useState<ReporteOcupacionDTO | null>(null);
  const [logsSeguridad, setLogsSeguridad] = useState<SecurityAuditLogItem[]>([]);
  const [resumenSeguridad24h, setResumenSeguridad24h] =
    useState<ResumenSeguridad24h>(RESUMEN_SEGURIDAD_VACIO);
  const [cargandoLogsSeguridad, setCargandoLogsSeguridad] = useState(false);

  // Rango de fechas del reporte (por defecto: hace 15 días hasta hoy + 15 días para cubrir demos futuras)
  const [fechaInicioReporte, setFechaInicioReporte] = useState<ISODate>(() =>
    sumarDias(hoyISO, -15),
  );
  const [fechaFinReporte, setFechaFinReporte] = useState<ISODate>(() =>
    sumarDias(hoyISO, 15),
  );

  // Fecha seleccionada en el Calendario Maestro (por defecto: primer día hábil reservable, lun–vie)
  const [fechaCalendarioMaestro, setFechaCalendarioMaestroState] = useState<ISODate>(() =>
    primerDiaHabilReservable(new Date()),
  );
  const setFechaCalendarioMaestro = useCallback((nuevaFecha: ISODate) => {
    setFechaCalendarioMaestroState(
      esFinDeSemana(nuevaFecha) ? siguienteDiaHabil(nuevaFecha) : nuevaFecha,
    );
  }, []);

  // Estados de carga / feedback
  const [cargando, setCargando] = useState(true);
  const [refrescando, setRefrescando] = useState(false);
  const [procesandoId, setProcesandoId] = useState<string | null>(null);
  const [generandoDemo, setGenerandoDemo] = useState(false);
  const [error, setError] = useState<ErrorInfo | null>(null);
  const [mensajeExito, setMensajeExito] = useState<string | null>(null);

  // Estado Realtime
  const [estadoVivo, setEstadoVivo] = useState<EstadoEnVivo>('conectando');
  const [detalleVivo, setDetalleVivo] = useState<string | undefined>(undefined);

  const reqRef = useRef(0);
  const logsReqRef = useRef(0);

  const cargarLogsSeguridad = useCallback(
    async (filtroOverride?: FiltroSeveridadSeguridad, mostrarCarga = true) => {
      const reqId = ++logsReqRef.current;
      const filtro = filtroOverride ?? filtroSeveridadSeguridad;
      const severidad = filtro === 'todas' ? undefined : filtro;

      if (mostrarCarga) setCargandoLogsSeguridad(true);
      try {
        const res = await panelAdminController.listarLogsSeguridad(severidad);
        if (reqId !== logsReqRef.current) return;
        setLogsSeguridad(res.logs);
        setResumenSeguridad24h(res.resumen24h);
      } catch (e) {
        if (reqId !== logsReqRef.current) return;
        setError(errorInfoDesde('Seguridad y Logs', e));
      } finally {
        if (reqId === logsReqRef.current) {
          setCargandoLogsSeguridad(false);
        }
      }
    },
    [filtroSeveridadSeguridad],
  );

  const cargarTodo = useCallback(
    async (modo: 'inicial' | 'refresco' | 'silencioso' = 'silencioso') => {
      const reqId = ++reqRef.current;
      if (modo === 'inicial') setCargando(true);
      if (modo === 'refresco') setRefrescando(true);
      if (modo !== 'silencioso') setError(null);

      try {
        const [listaSolicitudes, listaEspacios, dtoReporte] = await Promise.all([
          panelAdminController.listarSolicitudesAdmin(),
          panelAdminController.listarEspaciosAdmin(),
          panelAdminController.generarReporteOcupacion(fechaInicioReporte, fechaFinReporte),
        ]);

        if (reqId !== reqRef.current) return;
        setSolicitudes(listaSolicitudes);
        setEspacios(listaEspacios);
        setReporte(dtoReporte);
        setError(null);

        // Actualizar logs y contadores 24h en paralelo sin bloquear el panel principal
        panelAdminController
          .listarLogsSeguridad(
            filtroSeveridadSeguridad === 'todas' ? undefined : filtroSeveridadSeguridad,
          )
          .then((resSeg) => {
            if (reqId !== reqRef.current) return;
            setLogsSeguridad(resSeg.logs);
            setResumenSeguridad24h(resSeg.resumen24h);
          })
          .catch((segErr) => {
            if (__DEV__) {
              console.warn('[PanelAdmin] No se pudieron consultar logs de seguridad:', segErr);
            }
          });
      } catch (e) {
        if (reqId !== reqRef.current) return;
        setError(errorInfoDesde('Panel de Administración', e));
      } finally {
        if (reqId === reqRef.current) {
          setCargando(false);
          setRefrescando(false);
        }
      }
    },
    [fechaFinReporte, fechaInicioReporte, filtroSeveridadSeguridad],
  );

  useEffect(() => {
    void cargarTodo('inicial');
  }, [cargarTodo]);

  // Refrescar logs al cambiar de filtro o entrar a la pestaña de Seguridad
  const cambiarFiltroSeveridadSeguridad = useCallback(
    (nuevoFiltro: FiltroSeveridadSeguridad) => {
      setFiltroSeveridadSeguridad(nuevoFiltro);
      void cargarLogsSeguridad(nuevoFiltro, true);
    },
    [cargarLogsSeguridad],
  );

  // Suscripción en tiempo real a `solicitudes_reservas` y `espacios`
  const recargarDebounced = useDebouncedCallback(() => {
    void cargarTodo('silencioso');
  }, 300);

  useEffect(() => {
    const cancelar = repositorios.cambiosEnVivo.suscribir({
      tablas: ['solicitudes_reservas', 'espacios'],
      onCambio: () => recargarDebounced(),
      onEstado: (st, det) => {
        setEstadoVivo(st);
        setDetalleVivo(det);
      },
    });
    return cancelar;
  }, [recargarDebounced]);

  // Solicitudes filtradas según el tab de la Bandeja
  const solicitudesFiltradas = useMemo(() => {
    if (filtroEstado === 'todas') return solicitudes;
    return solicitudes.filter((s) => s.estado === filtroEstado);
  }, [filtroEstado, solicitudes]);

  // Conteos para badges de la Bandeja y Sidebar
  const conteos = useMemo<ConteosBandejaAdmin>(() => {
    const out: ConteosBandejaAdmin = {
      todas: solicitudes.length,
      pendiente: 0,
      aprobada: 0,
      rechazada: 0,
      cancelada: 0,
      colisionesPendientes: 0,
    };
    for (const s of solicitudes) {
      out[s.estado] += 1;
      if (s.tieneColisionPendiente) out.colisionesPendientes += 1;
    }
    return out;
  }, [solicitudes]);

  // ── Acciones ────────────────────────────────────────────────────────────────

  const dictaminarSolicitud = useCallback(
    async (solicitudId: UUID, nuevoEstado: EstadoDictamen, motivo?: string): Promise<boolean> => {
      if (!adminId) {
        setError(
          errorInfoDesde(
            'Dictamen',
            new Error('Debes iniciar sesión como Administrador para dictaminar solicitudes.'),
          ),
        );
        return false;
      }

      setProcesandoId(solicitudId);
      setError(null);
      try {
        const res = await panelAdminController.dictaminarSolicitud(
          solicitudId,
          adminId,
          nuevoEstado,
          motivo,
        );
        setSolicitudes(res.solicitudesRecargadas);

        const dto = await panelAdminController.generarReporteOcupacion(
          fechaInicioReporte,
          fechaFinReporte,
        );
        setReporte(dto);

        const msg =
          nuevoEstado === 'aprobada'
            ? 'Reserva aprobada (+1h de limpieza bloqueada y solicitudes en colisión actualizadas).'
            : nuevoEstado === 'rechazada'
              ? 'Solicitud rechazada correctamente.'
              : 'Reserva cancelada correctamente.';
        setMensajeExito(msg);
        return true;
      } catch (e) {
        setError(errorInfoDesde('Dictaminar solicitud', e));
        return false;
      } finally {
        setProcesandoId(null);
      }
    },
    [adminId, fechaFinReporte, fechaInicioReporte],
  );

  const generarDatosDemo = useCallback(async (): Promise<boolean> => {
    if (!adminId) {
      setError(
        errorInfoDesde(
          'Datos Demo',
          new Error('Inicia sesión como Administrador para insertar las solicitudes de prueba.'),
        ),
      );
      return false;
    }

    setGenerandoDemo(true);
    setError(null);
    try {
      const res = await panelAdminController.generarDatosDemoParaPruebas(adminId);
      setFiltroEstado('pendiente');
      setFechaCalendarioMaestro(res.fechaDemoISO);
      await cargarTodo('silencioso');
      setMensajeExito(
        `Se crearon 3 solicitudes demo para el ${res.fechaDemoISO} (2 en colisión en ${res.salaColisionNombre}).`,
      );
      return true;
    } catch (e) {
      setError(errorInfoDesde('Generar solicitudes demo', e));
      return false;
    } finally {
      setGenerandoDemo(false);
    }
  }, [adminId, cargarTodo]);

  const toggleEstadoEspacio = useCallback(
    async (espacioId: UUID, estaActivo: boolean): Promise<boolean> => {
      setProcesandoId(espacioId);
      setError(null);
      try {
        const actualizado = await panelAdminController.toggleEstadoEspacio(espacioId, estaActivo);
        setEspacios((prev) => prev.map((e) => (e.id === espacioId ? actualizado : e)));
        setMensajeExito(
          `${actualizado.nombre}: ${
            actualizado.esta_activo ? 'Habilitado (Disponible)' : 'Puesto en Mantenimiento'
          }.`,
        );
        return true;
      } catch (e) {
        setError(errorInfoDesde('Cambiar estado del espacio', e));
        return false;
      } finally {
        setProcesandoId(null);
      }
    },
    [],
  );

  const actualizarEspacioCatalogo = useCallback(
    async (espacioId: UUID, datos: Partial<Espacio>): Promise<boolean> => {
      setProcesandoId(espacioId);
      setError(null);
      try {
        const actualizado = await panelAdminController.actualizarEspacioCatalogo(espacioId, datos);
        setEspacios((prev) => prev.map((e) => (e.id === espacioId ? actualizado : e)));
        setMensajeExito(`Se actualizaron los datos de ${actualizado.nombre}.`);
        return true;
      } catch (e) {
        setError(errorInfoDesde('Actualizar espacio', e));
        return false;
      } finally {
        setProcesandoId(null);
      }
    },
    [],
  );

  const subirFotoEspacio = useCallback(
    async (espacioId: UUID, codigoEspacio: string, archivo: ArchivoEntrada): Promise<string> => {
      const urlPublica = await panelAdminController.subirFotoEspacio(
        espacioId,
        codigoEspacio,
        archivo,
      );
      setMensajeExito('Fotografía subida a Storage. Pulsa "Guardar Cambios" para aplicarla.');
      return urlPublica;
    },
    [],
  );

  const actualizarRangoReporte = useCallback(
    async (inicioISO: ISODate, finISO: ISODate) => {
      setFechaInicioReporte(inicioISO);
      setFechaFinReporte(finISO);
      try {
        const dto = await panelAdminController.generarReporteOcupacion(inicioISO, finISO);
        setReporte(dto);
      } catch (e) {
        setError(errorInfoDesde('Reporte de ocupación', e));
      }
    },
    [],
  );

  const obtenerUrlDocumento = useCallback(
    (documento: ReferenciaDocumentoStorage) => panelAdminController.obtenerUrlDocumento(documento),
    [],
  );

  return {
    vistaActiva,
    setVistaActiva,
    filtroEstado,
    setFiltroEstado,
    solicitudes,
    solicitudesFiltradas,
    conteos,
    espacios,
    reporte,
    fechaInicioReporte,
    fechaFinReporte,
    actualizarRangoReporte,
    fechaCalendarioMaestro,
    setFechaCalendarioMaestro,
    logsSeguridad,
    resumenSeguridad24h,
    filtroSeveridadSeguridad,
    setFiltroSeveridadSeguridad: cambiarFiltroSeveridadSeguridad,
    cargandoLogsSeguridad,
    refrescarLogsSeguridad: () => cargarLogsSeguridad(undefined, true),
    cargando,
    refrescando,
    procesandoId,
    generandoDemo,
    error,
    limpiarError: () => setError(null),
    mensajeExito,
    limpiarMensajeExito: () => setMensajeExito(null),
    estadoVivo,
    detalleVivo,
    recargar: () => cargarTodo('refresco'),
    dictaminarSolicitud,
    generarDatosDemo,
    toggleEstadoEspacio,
    actualizarEspacioCatalogo,
    subirFotoEspacio,
    obtenerUrlDocumento,
  };
};

/**
 * Aplicación — GeneradorFormatoPDFService
 *
 * Servicio encargado de generar el Formato Oficial de Solicitud de Reserva
 * de Espacios CICTAT (UJAT) pre-llenado (sin firma digital),
 * subirlo a Supabase Storage y permitir su descarga o impresión nativa/web.
 */
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import { construirRutaStorage } from '@/application/security/fileSecurity';
import { escapeHtml, exigirUUID } from '@/application/security/sanitizer';
import type {
  Espacio,
  NuevoDocumentoSolicitud,
  PerfilUsuario,
  SolicitudReserva,
} from '@/domain/models';
import { formatearFechaLarga } from '@/domain/usecases/calendario';
import { supabase, supabaseUrl } from '@/infrastructure/supabase/supabaseClient';
import { BUCKETS, TABLAS } from '@/infrastructure/supabase/tables';

import { LOGO_SIPV_DATA_URI, LOGO_UJAT_DATA_URI } from './logosInstitucionales';

// Nombres de buckets privados institucionales
const BUCKET_FORMATOS_PDF = BUCKETS.formatosPdf;
const BUCKET_FALLBACK = BUCKETS.documentosSolicitud;

/**
 * Traduce el tipo de rol de usuario a una denominación formal universitaria.
 */
function obtenerEtiquetaRolFormal(rol: string): string {
  switch (rol) {
    case 'estudiante_posgrado':
      return 'Estudiante de Posgrado';
    case 'doctor_posgrado':
      return 'Doctor de Posgrado';
    case 'publico_general':
      return 'Público General';
    case 'administrador':
      return 'Administrador Institucional';
    default:
      return rol;
  }
}

/**
 * Traduce el estado de la solicitud a una etiqueta formal.
 */
function obtenerEtiquetaEstadoFormal(estado: string): string {
  switch (estado) {
    case 'pendiente':
      return 'PENDIENTE DE APROBACIÓN';
    case 'aprobada':
      return 'APROBADA';
    case 'rechazada':
      return 'RECHAZADA';
    case 'cancelada':
      return 'CANCELADA';
    default:
      return estado.toUpperCase();
  }
}

/**
 * Genera la plantilla HTML institucional tamaño Carta del Formato CICTAT.
 */
export function generarHTMLFormatoCICTAT(
  usuario: PerfilUsuario,
  espacio: Espacio,
  solicitud: SolicitudReserva,
): string {
  const folioCorto = solicitud.id ? solicitud.id.slice(0, 8).toUpperCase() : 'PENDIENTE';
  const fechaRegistro = solicitud.created_at
    ? new Date(solicitud.created_at).toLocaleString('es-MX', {
        dateStyle: 'long',
        timeStyle: 'short',
      })
    : new Date().toLocaleString('es-MX', { dateStyle: 'long', timeStyle: 'short' });

  const esSala =
    espacio.tipo_espacio === 'sala_posgrado' ||
    espacio.codigo_espacio.toUpperCase().startsWith('SALA');

  const textoEquipamiento = esSala
    ? 'Incluye acceso y préstamo intrínseco de: Proyector, Laptop y Extensión eléctrica.'
    : 'Cubículo de estudio exclusivo para Posgrado (5 personas): Mesa colaborativa, contactos eléctricos y climatización.';

  const horaFinLimpiezaTexto =
    solicitud.hora_fin_limpieza ||
    `${solicitud.hora_fin.split(':')[0] ? String(Number(solicitud.hora_fin.split(':')[0]) + 1).padStart(2, '0') : '16'}:${solicitud.hora_fin.split(':')[1] ?? '00'}`;

  return `
<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Formato de Solicitud de Reserva - CICTAT UJAT</title>
  <style>
    @page {
      size: letter;
      margin: 15mm 18mm 15mm 18mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    body {
      font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif;
      color: #1C1917;
      background-color: #FFFFFF;
      margin: 0;
      padding: 0;
      font-size: 11pt;
      line-height: 1.35;
    }
    .header-institucional {
      text-align: center;
      border-bottom: 2.5px solid #1C1917;
      padding-bottom: 9px;
      margin-bottom: 12px;
    }
    .header-superior {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      width: 100%;
      margin-bottom: 7px;
    }
    .header-logo-col {
      flex: 0 0 27.5%;
      max-width: 210px;
      display: flex;
      align-items: center;
    }
    .header-logo-col.izq {
      justify-content: flex-start;
    }
    .header-logo-col.der {
      justify-content: flex-end;
    }
    .header-logo-ujat {
      width: 100%;
      max-width: 168px;
      height: auto;
      display: block;
      object-fit: contain;
    }
    .header-logo-sipv {
      width: 100%;
      max-width: 205px;
      height: auto;
      display: block;
      object-fit: contain;
    }
    .header-centro {
      flex: 1;
      min-width: 0;
      text-align: center;
      padding: 0 4px;
    }
    .header-institucional h1 {
      font-size: 10.8pt;
      margin: 0 0 3px 0;
      text-transform: uppercase;
      letter-spacing: 0.25px;
      line-height: 1.2;
      color: #1C1917;
      font-weight: 800;
    }
    .header-institucional h2 {
      font-size: 9pt;
      margin: 0 0 2px 0;
      line-height: 1.25;
      font-weight: 600;
      color: #41AD49;
    }
    .header-institucional h3 {
      font-size: 8.5pt;
      margin: 0;
      line-height: 1.25;
      font-weight: 500;
      color: #57534E;
    }
    .titulo-documento {
      display: inline-block;
      background-color: #1C8443;
      color: #FFFFFF;
      padding: 5px 18px;
      font-size: 10.5pt;
      font-weight: 700;
      letter-spacing: 0.9px;
      border-radius: 4px;
      text-transform: uppercase;
      margin-top: 2px;
    }
    .meta-banda {
      display: flex;
      justify-content: space-between;
      align-items: center;
      background-color: #FAF8F5;
      border: 1px solid #DCE8DE;
      padding: 7px 12px;
      border-radius: 4px;
      margin-bottom: 14px;
      font-size: 9.5pt;
    }
    .meta-banda strong {
      color: #1C1917;
    }
    .badge-estado {
      background-color: #1C8443;
      color: #FFFFFF;
      padding: 3px 8px;
      border-radius: 3px;
      font-weight: 700;
      font-size: 8.5pt;
      letter-spacing: 0.5px;
    }
    .seccion-titulo {
      font-size: 10.5pt;
      font-weight: 800;
      color: #1C1917;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      border-left: 4px solid #1C8443;
      padding-left: 8px;
      margin: 12px 0 6px 0;
    }
    table.tabla-datos {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 12px;
      font-size: 10pt;
    }
    table.tabla-datos th,
    table.tabla-datos td {
      border: 1px solid #D6CFBF;
      padding: 6px 9px;
      vertical-align: top;
      text-align: left;
    }
    table.tabla-datos th {
      background-color: #F4F1EA;
      color: #1C1917;
      font-weight: 700;
      width: 28%;
    }
    table.tabla-datos td {
      background-color: #FFFFFF;
      color: #1C1917;
    }
    .nota-limpieza {
      color: #1C8443;
      font-weight: 700;
      display: block;
      margin-top: 3px;
      font-size: 9pt;
    }
    .tema-caja {
      background-color: #FAF8F5;
      border: 1px solid #DCE8DE;
      border-radius: 4px;
      padding: 8px 10px;
      font-style: italic;
      color: #1C1917;
      margin-top: 2px;
      white-space: pre-wrap;
    }
    .clausula-responsabilidad {
      border: 1.5px solid #1C8443;
      background-color: #FAF8F5;
      border-radius: 4px;
      padding: 10px 12px;
      margin: 14px 0 20px 0;
      font-size: 8.5pt;
      line-height: 1.38;
      text-align: justify;
    }
    .clausula-responsabilidad strong {
      color: #1C8443;
      font-weight: 800;
    }
    .seccion-firmas {
      margin-top: 28px;
      display: flex;
      justify-content: space-between;
      page-break-inside: avoid;
    }
    .bloque-firma {
      width: 46%;
      text-align: center;
      font-size: 9pt;
    }
    .linea-firma {
      border-top: 1.5px solid #1C1917;
      margin-bottom: 6px;
      width: 100%;
    }
    .firma-cargo {
      color: #57534E;
      font-size: 8pt;
      font-style: italic;
      margin-top: 3px;
    }
    .pie-folio {
      margin-top: 18px;
      text-align: center;
      font-size: 7.5pt;
      color: #78716C;
      border-top: 1px dashed #D6CFBF;
      padding-top: 6px;
    }
    @media print {
      .barra-acciones-impresion {
        display: none !important;
      }
      body {
        padding: 0 !important;
      }
    }
  </style>
</head>
<body>

  <!-- Barra de Acciones para Visualización Web (Oculta al Imprimir) -->
  <div class="barra-acciones-impresion" style="position: sticky; top: 0; background: #1C1917; color: #FAF7F2; padding: 12px 20px; display: flex; justify-content: space-between; align-items: center; border-radius: 8px; margin-bottom: 24px; box-shadow: 0 4px 12px rgba(0,0,0,0.18); font-family: sans-serif; z-index: 9999;">
    <div style="font-size: 14px; font-weight: bold; display: flex; align-items: center; gap: 8px;">
      <span>📄</span> Formato Oficial de Solicitud de Reserva CICTAT · UJAT
    </div>
    <div style="display: flex; gap: 10px;">
      <button onclick="window.print()" style="background: #1C8443; color: #FFFFFF; border: none; padding: 8px 16px; border-radius: 6px; font-weight: bold; cursor: pointer; font-size: 13px; display: flex; align-items: center; gap: 6px;">
        <span>🖨️</span> Imprimir / Guardar como PDF
      </button>
      <button onclick="window.close()" style="background: #44403C; color: #FFFFFF; border: none; padding: 8px 16px; border-radius: 6px; font-weight: bold; cursor: pointer; font-size: 13px;">
        Cerrar
      </button>
    </div>
  </div>

  <!-- Encabezado Institucional -->
  <div class="header-institucional">
    <div class="header-superior">
      <div class="header-logo-col izq">
        <img class="header-logo-ujat" src="${LOGO_UJAT_DATA_URI}" alt="Universidad Juárez Autónoma de Tabasco" />
      </div>
      <div class="header-centro">
        <h1>UNIVERSIDAD JUÁREZ AUTÓNOMA DE TABASCO</h1>
        <h2>Centro de Investigación de Ciencia y Tecnología Aplicada de Tabasco (CICTAT)</h2>
        <h3>Coordinación de Espacios y Laboratorios</h3>
      </div>
      <div class="header-logo-col der">
        <img class="header-logo-sipv" src="${LOGO_SIPV_DATA_URI}" alt="Secretaría de Investigación, Posgrado y Vinculación" />
      </div>
    </div>
    <div class="titulo-documento">FORMATO OFICIAL DE SOLICITUD DE RESERVA DE ESPACIO</div>
  </div>

  <!-- Banda de Folio y Fecha -->
  <div class="meta-banda">
    <div><strong>FOLIO:</strong> CICTAT-${escapeHtml(folioCorto)}</div>
    <div><strong>FECHA DE REGISTRO:</strong> ${escapeHtml(fechaRegistro)}</div>
    <div><strong>ESTADO:</strong> <span class="badge-estado" style="${solicitud.estado === 'rechazada' ? 'background-color: #D97706;' : ''}">${escapeHtml(obtenerEtiquetaEstadoFormal(solicitud.estado))}</span></div>
  </div>

  <!-- Tabla 1: Datos del Solicitante -->
  <div class="seccion-titulo">1. Datos del Solicitante</div>
  <table class="tabla-datos">
    <tr>
      <th>Nombre Completo:</th>
      <td><strong>${escapeHtml(usuario.nombre_completo || 'No especificado')}</strong></td>
    </tr>
    <tr>
      <th>Correo Electrónico:</th>
      <td>${escapeHtml(usuario.correo || 'No especificado')}</td>
    </tr>
    <tr>
      <th>Teléfono de Contacto:</th>
      <td>${escapeHtml(usuario.telefono || 'No proporcionado')}</td>
    </tr>
    <tr>
      <th>Tipo de Usuario:</th>
      <td>${escapeHtml(obtenerEtiquetaRolFormal(usuario.rol))}</td>
    </tr>
    <tr>
      <th>Matrícula UJAT:</th>
      <td>${escapeHtml(usuario.matricula ? usuario.matricula : 'No aplica (Público General / Externo)')}</td>
    </tr>
    <tr>
      <th>Dependencia / Procedencia:</th>
      <td>${escapeHtml(usuario.dependencia_procedencia || 'CICTAT — Universidad Juárez Autónoma de Tabasco')}</td>
    </tr>
  </table>

  <!-- Tabla 2: Especificaciones del Espacio y Evento -->
  <div class="seccion-titulo">2. Especificaciones del Espacio y Evento Solicitado</div>
  <table class="tabla-datos">
    <tr>
      <th>Espacio Solicitado:</th>
      <td><strong>${escapeHtml(espacio.nombre)}</strong> (${escapeHtml(espacio.codigo_espacio)})</td>
    </tr>
    <tr>
      <th>Capacidad Máxima:</th>
      <td>${escapeHtml(espacio.capacidad)} personas</td>
    </tr>
    <tr>
      <th>Fecha Programada:</th>
      <td><strong>${escapeHtml(formatearFechaLarga(solicitud.fecha_evento))}</strong> (${escapeHtml(solicitud.fecha_evento)})</td>
    </tr>
    <tr>
      <th>Horario Solicitado:</th>
      <td>
        <strong>${escapeHtml(solicitud.hora_inicio)} a ${escapeHtml(solicitud.hora_fin)} hrs</strong>
        <span class="nota-limpieza">
          * Bloque Institucional de Limpieza (+1 hora posterior): Espacio ocupado y protegido hasta las ${escapeHtml(horaFinLimpiezaTexto)} hrs.
        </span>
      </td>
    </tr>
    <tr>
      <th>Equipamiento e Infraestructura:</th>
      <td>${escapeHtml(textoEquipamiento)}</td>
    </tr>
    <tr>
      <th>Tema / Descripción del Evento:</th>
      <td>
        <div class="tema-caja">${escapeHtml(solicitud.tema_evento || 'Sin descripción ingresada')}</div>
      </td>
    </tr>
  </table>

  <!-- Cláusula Legal Obligatoria de Responsabilidad y Deslinde -->
  <div class="clausula-responsabilidad">
    <strong>CARTA COMPROMISO Y DESLINDE DE RESPONSABILIDAD:</strong>
    Por medio de la presente, el solicitante se compromete a hacer uso adecuado de las instalaciones del CICTAT y a entregar el espacio puntualmente en la hora de finalización establecida para permitir el bloque institucional de limpieza. Asimismo, el solicitante asume total responsabilidad financiera y administrativa en caso de daño, desperfecto o faltante en el mobiliario, instalaciones o equipo tecnológico prestado intrínsecamente con la sala (proyector, laptop, extensión eléctrica y accesorios). Finalmente, la administración de Espacios CICTAT - UJAT se deslinda de toda responsabilidad por objetos personales, documentos o equipos olvidados o extraviados dentro de las instalaciones tras concluir la reserva.
  </div>

  <!-- Sección de Firmas Físicas (listas para firmar en físico el día del evento) -->
  <div class="seccion-firmas">
    <div class="bloque-firma">
      <div class="linea-firma"></div>
      <strong>Nombre y Firma Autógrafa del Solicitante</strong><br />
      <span class="firma-cargo">(Presentar este formato impreso el día del evento ya firmado por el usuario)</span>
    </div>
    <div class="bloque-firma">
      <div class="linea-firma"></div>
      <strong>Sello y Firma del Encargado de Espacios CICTAT</strong><br />
      <span class="firma-cargo">(Validación presencial CICTAT - UJAT)</span>
    </div>
  </div>

  <div class="pie-folio">
    Sistema de Gestión de Espacios CICTAT · UJAT · Documento generado electrónicamente sin validez de reserva hasta recabar visto bueno y firmas presenciales.
  </div>

</body>
</html>
  `.trim();
}

/**
 * Genera el archivo PDF a partir de los datos de la solicitud y lo sube al bucket
 * privado `formatos_pdf` de Supabase Storage (sin URLs públicas).
 * Retorna la URI local y la ruta/bucket registrados en Storage.
 */
export async function generarYSubirPDFPrellenado(
  usuario: PerfilUsuario,
  espacio: Espacio,
  solicitud: SolicitudReserva,
): Promise<{ uri: string; publicUrl: string | null; storagePath: string; storageBucket: string }> {
  const uid = exigirUUID(usuario.id, 'identificador del usuario');
  const sid = exigirUUID(solicitud.id, 'identificador de la solicitud');
  const html = generarHTMLFormatoCICTAT(usuario, espacio, solicitud);
  const nombreArchivo = 'formato_solicitud_cictat.pdf';
  const storagePath = construirRutaStorage(uid, sid, nombreArchivo);

  let localUri = '';
  let bucketUsado: string = BUCKET_FORMATOS_PDF;

  if (Platform.OS === 'web') {
    // En Web, subimos el respaldo documental al bucket privado sin exponer Blob URLs por query param
    const blob = new Blob([html], { type: 'text/html' });
    localUri = '';

    try {
      let { error: uploadError } = await supabase.storage
        .from(BUCKET_FORMATOS_PDF)
        .upload(storagePath, blob, { contentType: 'text/html', upsert: true });

      if (uploadError && /bucket.*not.*found/i.test(uploadError.message)) {
        bucketUsado = BUCKET_FALLBACK;
        await supabase.storage
          .from(BUCKET_FALLBACK)
          .upload(storagePath, blob, { contentType: 'text/html', upsert: true });
      }
    } catch (e) {
      console.warn('[PDFService Web] No se pudo subir el archivo de respaldo a Storage:', e);
    }
  } else {
    // En Móvil (iOS / Android), usar expo-print para generar el binario PDF
    const printResult = await Print.printToFileAsync({
      html,
      base64: false,
    });
    localUri = printResult.uri;

    try {
      const response = await fetch(localUri);
      const pdfBlob = await response.blob();

      // Subir al bucket PRIVADO formatos_pdf (con fallback a documentos-solicitud si no existe)
      let { error: uploadError } = await supabase.storage
        .from(BUCKET_FORMATOS_PDF)
        .upload(storagePath, pdfBlob, {
          contentType: 'application/pdf',
          upsert: true,
        });

      if (uploadError && /bucket.*not.*found/i.test(uploadError.message)) {
        bucketUsado = BUCKET_FALLBACK;
        const resFallback = await supabase.storage
          .from(BUCKET_FALLBACK)
          .upload(storagePath, pdfBlob, {
            contentType: 'application/pdf',
            upsert: true,
          });
        uploadError = resFallback.error;
      }

      if (uploadError) {
        console.warn('[PDFService] Advertencia al subir PDF a Storage:', uploadError.message);
      }
    } catch (err) {
      console.warn('[PDFService] Error al convertir/subir PDF local a Supabase Storage:', err);
    }
  }

  // Registrar fila en public.documentos_solicitud (NUNCA guardar URL pública)
  try {
    const { data: existente } = await supabase
      .from(TABLAS.documentosSolicitud)
      .select('id')
      .eq('solicitud_id', sid)
      .eq('tipo_documento', 'formato_pdf_prellenado')
      .maybeSingle();

    if (!existente) {
      const nuevoDoc: NuevoDocumentoSolicitud = {
        solicitud_id: sid,
        tipo_documento: 'formato_pdf_prellenado',
        nombre_archivo: nombreArchivo,
        storage_path: storagePath,
        storage_bucket: bucketUsado,
        url_descarga: null,
        mime_type: Platform.OS === 'web' ? 'text/html' : 'application/pdf',
      };

      await supabase.from(TABLAS.documentosSolicitud).insert(nuevoDoc);
    }
  } catch (dbErr) {
    console.warn('[PDFService] No se pudo insertar en documentos_solicitud:', dbErr);
  }

  return { uri: localUri, publicUrl: null, storagePath, storageBucket: bucketUsado };
}

/** Verifica si una URI local de archivo (`file://`) es segura (sin path traversal). */
export function esUriArchivoLocalSegura(uri: string | null | undefined): boolean {
  if (!uri) return false;
  const limpia = uri.trim();
  // eslint-disable-next-line no-control-regex
  if (!limpia || /[\u0000-\u001F<>]/.test(limpia) || limpia.includes('..')) return false;
  return /^file:\/\/\//i.test(limpia);
}

/**
 * Valida que una URI externa/blob de descarga provenga únicamente de un origen
 * de confianza (mismo origen para `blob:` o nuestro host Supabase para `https:`).
 * Bloquea DOM XSS (`<html>`), `javascript:`, `data:` y Open Redirects.
 */
export function esUriDescargaSegura(uri: string | null | undefined): boolean {
  if (!uri) return false;
  const limpia = uri.trim();
  // eslint-disable-next-line no-control-regex
  if (!limpia || /[\u0000-\u001F<>]/.test(limpia)) return false;

  if (Platform.OS !== 'web' && esUriArchivoLocalSegura(limpia)) {
    return true;
  }

  if (
    Platform.OS === 'web' &&
    typeof window !== 'undefined' &&
    window.location?.origin &&
    limpia.startsWith(`blob:${window.location.origin}/`)
  ) {
    return true;
  }

  if (/^https:\/\//i.test(limpia) && supabaseUrl) {
    try {
      const destino = new URL(limpia);
      const origenSupabase = new URL(supabaseUrl).origin;
      return destino.origin === origenSupabase;
    } catch {
      return false;
    }
  }

  return false;
}

/**
 * Permite abrir el menú nativo de compartir/guardar el PDF o la ventana limpia de impresión.
 * Nunca interpreta HTML proveniente de `uri`; sólo acepta HTML interno explícito en `htmlRespaldo`.
 */
export async function descargarOCompartirPDF(
  uri: string,
  htmlRespaldo?: string,
): Promise<void> {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined') {
      if (htmlRespaldo) {
        const ventana = window.open('', '_blank');
        if (ventana) {
          ventana.document.open();
          ventana.document.write(htmlRespaldo);
          ventana.document.close();
          ventana.focus();
          return;
        }
      }
      if (esUriDescargaSegura(uri)) {
        window.open(uri, '_blank', 'noopener,noreferrer');
        return;
      }
      throw new Error('Enlace de documento bloqueado por política de seguridad.');
    }
    return;
  }

  // Móvil (iOS / Android)
  const isAvailable = await Sharing.isAvailableAsync();
  if (isAvailable && esUriArchivoLocalSegura(uri)) {
    await Sharing.shareAsync(uri, {
      mimeType: 'application/pdf',
      dialogTitle: 'Descargar Formato Pre-llenado CICTAT',
      UTI: 'com.adobe.pdf',
    });
  } else if (htmlRespaldo) {
    await Print.printAsync({ html: htmlRespaldo });
  } else if (esUriDescargaSegura(uri)) {
    await Print.printAsync({ uri });
  } else {
    throw new Error('Enlace de documento bloqueado por política de seguridad.');
  }
}

/**
 * Regenera y descarga o comparte el formato PDF de una solicitud existente.
 */
export async function regenerarYDescargarPDF(
  usuario: PerfilUsuario,
  espacio: Espacio,
  solicitud: SolicitudReserva,
): Promise<void> {
  const html = generarHTMLFormatoCICTAT(usuario, espacio, solicitud);
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined') {
      const ventana = window.open('', '_blank');
      if (ventana) {
        ventana.document.open();
        ventana.document.write(html);
        ventana.document.close();
        ventana.focus();
        return;
      }
    }
    return;
  }

  const { uri } = await Print.printToFileAsync({ html, base64: false });
  await descargarOCompartirPDF(uri, html);
}

export const generadorFormatoPDFService = {
  generarHTMLFormatoCICTAT,
  generarYSubirPDFPrellenado,
  descargarOCompartirPDF,
  regenerarYDescargarPDF,
  esUriArchivoLocalSegura,
  esUriDescargaSegura,
};

export default generadorFormatoPDFService;

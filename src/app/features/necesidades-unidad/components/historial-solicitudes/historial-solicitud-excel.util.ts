import * as XLSX from 'xlsx';
import { DetalleHistorico } from '../../../../services/necesidades-primer-nivel.service';

export const NOTA_INTEGRIDAD_HISTORICA =
  'Documento de consulta generado a partir del registro histórico. Las descripciones y presentaciones pueden corresponder al catálogo vigente.';

export const NOMBRE_HOJA_HISTORICO = 'Solicitud';

function sanitizarSegmento(valor: string | null | undefined, fallback: string, maxLen = 48): string {
  const limpio = String(valor ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, maxLen);
  return limpio || fallback;
}

export function construirNombreArchivoHistorico(
  clues: string,
  periodo: string | null | undefined,
  folio: string | null | undefined
): string {
  const segClues = sanitizarSegmento(clues, 'CLUES', 24);
  const segPeriodo = sanitizarSegmento(periodo, 'SIN_PERIODO', 32);
  const segFolio = sanitizarSegmento(folio, 'SIN_FOLIO', 48);
  return `Wishlist_Historico_${segClues}_${segPeriodo}_${segFolio}.xlsx`;
}

export function formatearFechaRegistroHistorico(iso: string): string {
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return iso || '';
  return new Intl.DateTimeFormat('es-MX', {
    timeZone: 'America/Tijuana',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(fecha);
}

function parseCantidadHistorica(cantidad: string): number | string {
  const limpia = String(cantidad ?? '').trim();
  if (!limpia) return '';
  const numero = Number(limpia);
  return Number.isFinite(numero) ? numero : limpia;
}

export function construirWorkbookSolicitudHistorica(
  unidad: string,
  clues: string,
  detalle: DetalleHistorico
): XLSX.WorkBook {
  const filas: Array<Array<string | number>> = [
    ['Solicitud histórica Wishlist de Primer Nivel'],
    ['Unidad', unidad.trim()],
    ['CLUES', clues.trim()],
    ['Folio', detalle.folio?.trim() || 'Sin folio'],
    ['Fecha de registro', formatearFechaRegistroHistorico(detalle.fechaRegistro)],
    ['Periodo registrado', detalle.periodo?.trim() || 'Periodo sin registrar'],
    ['Nota', NOTA_INTEGRIDAD_HISTORICA],
    [],
    ['Clave CNIS', 'Descripción', 'Presentación', 'Cantidad solicitada'],
    ...detalle.articulos.map(art => [
      art.clave,
      art.descripcion?.trim() ?? '',
      art.presentacion?.trim() ?? '',
      parseCantidadHistorica(art.cantidad),
    ]),
  ];

  const hoja = XLSX.utils.aoa_to_sheet(filas);
  hoja['!cols'] = [{ wch: 22 }, { wch: 56 }, { wch: 32 }, { wch: 20 }];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, hoja, NOMBRE_HOJA_HISTORICO);
  return workbook;
}

export function descargarWorkbookSolicitudHistorica(
  unidad: string,
  clues: string,
  detalle: DetalleHistorico,
  escritor: (wb: XLSX.WorkBook, filename: string) => void = XLSX.writeFile
): string {
  const workbook = construirWorkbookSolicitudHistorica(unidad, clues, detalle);
  const nombreArchivo = construirNombreArchivoHistorico(clues, detalle.periodo, detalle.folio);
  escritor(workbook, nombreArchivo);
  return nombreArchivo;
}

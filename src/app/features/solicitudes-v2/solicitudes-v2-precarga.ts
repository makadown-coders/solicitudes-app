import * as XLSX from 'xlsx';
import type { SolicitudV2Renglon } from './solicitudes-v2.model';

export interface FilaPrecargaV2 {
  fila: number;
  clave: string;
  cantidad: number | null;
}

export interface FilaVistaPreviaV2 extends FilaPrecargaV2 {
  renglon: SolicitudV2Renglon | null;
  duplicada: boolean;
  motivo: string;
  cantidadActual: number | null | undefined;
  sugerencia?: SolicitudV2Renglon | null;
  sugerenciaDuplicada?: boolean;
}

export function clavesCandidatasSugerencia(clave: string): string[] {
  const c = clave.trim().toUpperCase();
  const candidatas = new Set<string>();
  if (c.startsWith('010.')) {
    const con040 = '040.' + c.slice(4);
    candidatas.add(con040);
    if (con040.endsWith('.00')) candidatas.add(con040.slice(0, -3));
    else candidatas.add(con040 + '.00');
  } else if (c.startsWith('040.')) {
    const con010 = '010.' + c.slice(4);
    candidatas.add(con010);
    if (con010.endsWith('.00')) candidatas.add(con010.slice(0, -3));
    else candidatas.add(con010 + '.00');
  }
  candidatas.delete(c);
  return [...candidatas];
}

const encabezadosClave = new Set(['clave', 'clave cnis', 'clave del insumo']);
const encabezadosCantidad = new Set([
  'cantidad', 'cantidad solicitada', 'cantidad requerida', 'solicitado',
  'total', 'total solicitado', 'total cantidad', 'cantidad total',
]);

function encabezado(valor: unknown): string {
  return typeof valor === 'string'
    ? valor.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      .replace(/[_\s]+/g, ' ').trim()
    : '';
}

export function clavePrecarga(valor: unknown): string {
  if (typeof valor !== 'string') return '';
  const limpia = valor.trim().toUpperCase();
  if (!/^[0-9]+(?:\.[0-9]+)*$/.test(limpia) || limpia.length < 2 || limpia.length > 50) return '';
  // Se corrige el sufijo .00 de 060 y 080. Para 040 se conserva .00 (medicamento) y se formatea si viene sin puntos.
  const clave = limpia.replace(/^((?:060|080)[.][0-9]{3}[.][0-9]{4})[.]00$/, '$1');
  if (/^((?:060|080)[0-9]{7})00$/.test(clave)) return clave.replace(/^(060|080)([0-9]{3})([0-9]{4})00$/, '$1.$2.$3');
  if (/^040[0-9]{9}$/.test(clave)) return clave.replace(/^(040)([0-9]{3})([0-9]{4})([0-9]{2})$/, '$1.$2.$3.$4');
  return clave;
}

export function variantesAlternas040(clave: string): string[] {
  const c = clave.trim().toUpperCase();
  if (!c.startsWith('040.')) return [];
  if (/^040\.[0-9]{3}\.[0-9]{4}\.00$/.test(c)) return [c.slice(0, -3)];
  if (/^040\.[0-9]{3}\.[0-9]{4}$/.test(c)) return [`${c}.00`];
  return [];
}

function cantidadPrecarga(celda: XLSX.CellObject | undefined): number | null {
  if (!celda || celda.f || celda.F || (celda.t !== 'n' && celda.t !== 's')) return null;
  const valor = celda.v;
  const numero = typeof valor === 'number' ? valor
    : typeof valor === 'string' && /^\d+$/.test(valor.trim()) ? Number(valor.trim()) : NaN;
  return Number.isSafeInteger(numero) && numero >= 0 && numero <= 99999 ? numero : null;
}

export async function leerPrecargaV2(archivo: File): Promise<FilaPrecargaV2[]> {
  if (!/\.(xlsx|xls|csv)$/i.test(archivo.name)) throw new Error('Selecciona un archivo .xlsx, .xls o .csv.');
  let libro: XLSX.WorkBook;
  try {
    libro = XLSX.read(await archivo.arrayBuffer(), {
      type: 'array', raw: true, cellDates: true, cellFormula: true,
    });
  } catch {
    throw new Error('No fue posible abrir el archivo de precarga.');
  }
  const hoja = libro.Sheets['Lista de necesidades'] ?? libro.Sheets[libro.SheetNames[0]];
  if (!hoja?.['!ref']) throw new Error('El archivo no contiene filas para importar.');
  const rango = XLSX.utils.decode_range(hoja['!ref']);
  const celda = (r: number, c: number): XLSX.CellObject | undefined => hoja[XLSX.utils.encode_cell({ r, c })];
  let filaEncabezado = -1;
  let colClave = -1;
  let colCantidad = -1;
  for (let r = rango.s.r; r <= Math.min(rango.e.r, rango.s.r + 30); r++) {
    const claves: number[] = [];
    const cantidades: number[] = [];
    for (let c = rango.s.c; c <= rango.e.c; c++) {
      const texto = encabezado(celda(r, c)?.v);
      if (encabezadosClave.has(texto)) claves.push(c);
      if (encabezadosCantidad.has(texto)) cantidades.push(c);
    }
    if (!claves.length || !cantidades.length) continue;
    if (claves.length !== 1 || cantidades.length !== 1) {
      throw new Error('El encabezado tiene varias columnas posibles de clave o cantidad.');
    }
    [filaEncabezado, colClave, colCantidad] = [r, claves[0], cantidades[0]];
    break;
  }
  if (filaEncabezado < 0) throw new Error('No se encontraron encabezados inequívocos de clave CNIS y cantidad.');

  const filas: FilaPrecargaV2[] = [];
  for (let r = filaEncabezado + 1; r <= rango.e.r; r++) {
    const clave = celda(r, colClave);
    const cantidad = celda(r, colCantidad);
    if ([clave, cantidad].every(item => !item?.f && !item?.F && String(item?.v ?? '').trim() === '')) continue;
    filas.push({
      fila: r + 1,
      clave: clave?.f || clave?.F ? '' : clavePrecarga(clave?.v),
      cantidad: cantidadPrecarga(cantidad),
    });
  }
  if (!filas.length) throw new Error('El archivo tiene encabezados, pero no contiene filas de captura.');
  return filas;
}

import { Injectable } from '@angular/core';
import JSZip from 'jszip';
import { RhFirmantesVacacionesResponse, RhRolFirmanteVacaciones } from '../../../services/rh.service';

const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const TIPO_TRABAJADOR_PROVISIONAL_UNIDAD_177 = 'MANDO MEDIO';
const formatoEmision = new Intl.DateTimeFormat('es-MX', {
  timeZone: 'America/Tijuana', day: 'numeric', month: 'long', year: 'numeric',
});

export function resolverFirmasJustificacion(resultado: RhFirmantesVacacionesResponse | null) {
  const nivel = resultado?.nivel_jerarquico;
  if (resultado?.unidad_medica_id !== 177 || resultado.estado !== 'COMPLETO' ||
      nivel == null || !Number.isInteger(nivel) || nivel < 2 || nivel > 10) return null;

  const buscar = (rol: RhRolFirmanteVacaciones) => resultado.participantes.find(p => p.rol_tecnico === rol);
  const solicitante = buscar('SOLICITANTE');
  const autoriza = buscar(nivel === 2 ? 'JEFE_MAXIMO' : nivel === 3 ? 'JEFE_DIRECTO' : 'SEGUNDO_SUPERIOR');
  const vistoBueno = nivel >= 4 ? buscar('JEFE_DIRECTO') : undefined;
  const firmantes = nivel >= 4 ? [solicitante, autoriza, vistoBueno] : [solicitante, autoriza];
  if (resultado.participantes.length !== firmantes.length ||
      new Set(firmantes.map(p => p?.persona_id)).size !== firmantes.length ||
      !firmantes.every(p => p?.nombre_completo?.trim() && p.cargo?.trim()) ||
      !solicitante || !autoriza) return null;

  return { solicitante, autoriza, vistoBueno };
}

export function esFechaSolicitada(fecha: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fecha);
  if (!match) return false;
  const [, anio, mes, dia] = match;
  const year = Number(anio);
  const month = Number(mes);
  const day = Number(dia);
  const bisiesto = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const dias = [31, bisiesto ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return year > 0 && day > 0 && day <= dias[month - 1];
}

const meses = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO',
  'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];

interface JustificacionVacaciones {
  firmantes: RhFirmantesVacacionesResponse;
  periodo: string;
  fechas: readonly string[];
  diasSolicitados: number;
  saldoAdministrativo: number;
  horario: string | null;
  unidad: string;
}

@Injectable({ providedIn: 'root' })
export class RhJustificacionVacacionesXlsxService {
  async generar(machote: ArrayBuffer, datos: JustificacionVacaciones, ahora = new Date()): Promise<Blob> {
    const firmas = resolverFirmasJustificacion(datos.firmantes);
    const fechasUnicas = [...new Set(datos.fechas)].sort();
    const { diasSolicitados, saldoAdministrativo } = datos;
    if (!firmas || !datos.periodo.trim() || !Number.isInteger(diasSolicitados) || diasSolicitados <= 0 ||
        !Number.isInteger(saldoAdministrativo) || diasSolicitados > saldoAdministrativo ||
        fechasUnicas.length !== diasSolicitados || !fechasUnicas.every(esFechaSolicitada)) {
      throw new Error('La información de la justificación está incompleta.');
    }

    const fechaLocal = formatoEmision.formatToParts(ahora);
    const parte = (tipo: Intl.DateTimeFormatPartTypes) => fechaLocal.find(p => p.type === tipo)?.value ?? '';
    const grupos = new Map<string, number[]>();
    for (const fecha of fechasUnicas) {
      const [anio, mes, dia] = fecha.split('-');
      const periodo = `${meses[Number(mes) - 1]} ${anio}`;
      const dias = grupos.get(periodo) ?? [];
      dias.push(Number(dia));
      grupos.set(periodo, dias);
    }
    const fechas = Array.from(grupos, ([periodo, dias]) => `${dias.join(', ')} ${periodo}`);

    const zip = await JSZip.loadAsync(machote);
    const ruta = 'xl/worksheets/sheet1.xml';
    const hoja = zip.file(ruta);
    if (!hoja) throw new Error('El machote no contiene la hoja institucional.');
    const xml = new DOMParser().parseFromString(await hoja.async('string'), 'application/xml');
    const ns = xml.documentElement.namespaceURI;
    const celdas = new Map(Array.from(xml.getElementsByTagNameNS(ns, 'c')).map(c => [c.getAttribute('r'), c]));
    const celda = (ref: string) => {
      const nodo = celdas.get(ref);
      if (!nodo) throw new Error(`Falta la celda ${ref} del machote.`);
      return nodo;
    };
    const escribir = (ref: string, valor: string | number | null) => {
      const nodo = celda(ref);
      nodo.replaceChildren();
      nodo.removeAttribute('t');
      if (valor === null || valor === '') return;
      if (typeof valor === 'number') {
        const valorNumerico = xml.createElementNS(ns, 'v');
        valorNumerico.textContent = String(valor);
        nodo.append(valorNumerico);
        return;
      }
      nodo.setAttribute('t', 'inlineStr');
      const cadena = xml.createElementNS(ns, 'is');
      const texto = xml.createElementNS(ns, 't');
      texto.textContent = valor.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '');
      cadena.append(texto);
      nodo.append(cadena);
    };

    const { solicitante, autoriza, vistoBueno } = firmas;
    const derecha = vistoBueno ?? solicitante;
    const valores = {
      M9: Number(parte('day')), O9: parte('month').toLocaleUpperCase('es-MX'), T9: Number(parte('year')),
      E11: solicitante.nombre_completo, E13: datos.horario, G15: datos.unidad,
      R19: TIPO_TRABAJADOR_PROVISIONAL_UNIDAD_177,
      L26: datos.periodo, H29: fechas.join(' / '), H24: diasSolicitados, P24: saldoAdministrativo - diasSolicitados,
      J39: 'AUTORIZA', J40: autoriza.cargo, J47: autoriza.nombre_completo,
      P39: vistoBueno ? 'Vo. Bo.' : 'SOLICITA', P40: derecha.cargo, P47: derecha.nombre_completo,
      M50: vistoBueno ? 'SOLICITA' : null, M51: vistoBueno ? solicitante.cargo : null,
      M58: vistoBueno ? solicitante.nombre_completo : null,
    };
    for (const [ref, valor] of Object.entries(valores)) escribir(ref, valor);

    if (!vistoBueno) {
      // Estilos equivalentes del machote limpio, con solo el borde de la línea inferior retirado.
      for (const columna of 'MNOPQ') {
        celda(`${columna}57`).setAttribute('s', '101');
        celda(`${columna}58`).setAttribute('s', '102');
      }
    }

    zip.file(ruta, new XMLSerializer().serializeToString(xml));
    return zip.generateAsync({ type: 'blob', mimeType: mime, compression: 'DEFLATE' });
  }

  async descargar(datos: JustificacionVacaciones): Promise<void> {
    const ahora = new Date();
    const nombre = resolverFirmasJustificacion(datos.firmantes)?.solicitante.nombre_completo;
    if (!nombre) throw new Error('La información de la justificación está incompleta.');
    const nombreArchivo = nombre.normalize('NFC').toLocaleUpperCase('es-MX')
      .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'TRABAJADOR';
    const anio = formatoEmision.formatToParts(ahora).find(parte => parte.type === 'year')!.value;
    const respuesta = await fetch(new URL('rh/justificacion-vacaciones.xlsx', document.baseURI));
    if (!respuesta.ok) throw new Error('No se pudo cargar el machote institucional.');
    const archivo = await this.generar(await respuesta.arrayBuffer(), datos, ahora);
    const url = URL.createObjectURL(archivo);
    const enlace = document.createElement('a');
    enlace.href = url;
    enlace.download = `Justificacion-Vacaciones-${nombreArchivo}-${anio}.xlsx`;
    enlace.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

import type { CellObject, WorkBook } from 'xlsx';

type Xlsx = typeof import('xlsx');

interface ResumenClavesExcel {
  solicitadas: number;
  evaluables: number;
  cubiertas: number;
  parciales: number;
  sinSalida: number;
  noEvaluables: number;
  porClaves: number | null;
}

interface UnidadExcel {
  nombre: string;
  clues: string;
  jurisdiccion: string;
  evaluables: number;
  cubiertas: number;
  porClaves: number | null;
  parciales: number;
  sinSalida: number;
  sinCoberturaConMovimiento?: number;
}

interface ResumenExcel {
  nivel: 'Primer' | 'Segundo';
  corte: string;
  parametros: [string, string][];
  resumen: ResumenClavesExcel;
  sinSalidaEvaluables: number;
  sinCoberturaConMovimiento: number;
  unidades: readonly UnidadExcel[];
  sinSolicitud: number;
  incidencias: number;
  sustituciones: number;
  notas: string[];
}

export function porcentajeExcel(escala100: number | null): CellObject | string {
  return escala100 === null ? 'N/D' : { t: 'n', v: escala100 / 100, z: '0.00%' };
}

export function hojaOperativa(
  x: Xlsx, libro: WorkBook, nombre: string, filas: unknown[][], anchos?: number[],
): void {
  const hoja = x.utils.aoa_to_sheet(filas);
  hoja['!cols'] = filas[0].map((titulo, i) => ({
    wch: anchos?.[i] ?? Math.max(14, Math.min(36, String(titulo).length + 3)),
  }));
  hoja['!autofilter'] = { ref: x.utils.encode_range({
    s: { r: 0, c: 0 }, e: { r: filas.length - 1, c: filas[0].length - 1 },
  }) };
  x.utils.book_append_sheet(libro, hoja, nombre);
}

function barraCobertura(porcentaje: number | null): string {
  if (porcentaje === null) return 'N/D';
  const llenos = Math.round(porcentaje / 5);
  return '█'.repeat(llenos) + '░'.repeat(20 - llenos);
}

function barraEstados(cantidades: number[], total: number): string {
  if (!total) return 'N/D';
  let acumulado = 0;
  let anterior = 0;
  return cantidades.map((cantidad, i) => {
    acumulado += cantidad;
    const limite = Math.round(20 * acumulado / total);
    const segmento = ['█', '▓', '▒', '░'][i].repeat(limite - anterior);
    anterior = limite;
    return segmento;
  }).join('');
}

export function agregarResumenEjecutivo(x: Xlsx, libro: WorkBook, nombre: string, datos: ResumenExcel): void {
  const { resumen, unidades } = datos;
  const primerNivel = datos.nivel === 'Primer';
  const sinRegistro = primerNivel ? 'Sin salida registrada' : 'Sin abastecimiento registrado';
  const agregados = [resumen.cubiertas, resumen.parciales, datos.sinSalidaEvaluables, datos.sinCoberturaConMovimiento];
  const filas: unknown[][] = [];
  const merges: NonNullable<import('xlsx').WorkSheet['!merges']> = [];
  const ultimaColumna = primerNivel ? 5 : 7;

  const banda = (texto: string) => {
    const r = filas.length;
    filas.push([texto]);
    merges.push({ s: { r, c: 0 }, e: { r, c: ultimaColumna } });
  };
  const parametro = (etiqueta: string, valor: string) => {
    const r = filas.length;
    filas.push([etiqueta, valor]);
    merges.push({ s: { r, c: 1 }, e: { r, c: ultimaColumna } });
  };

  banda('IMSS-BIENESTAR · Coordinación Estatal de Baja California');
  banda('RESUMEN EJECUTIVO DE ABASTO · ' + datos.nivel + ' Nivel de Atención');
  filas.push(['% Claves abastecidas', porcentajeExcel(resumen.porClaves)]);
  parametro('Fecha efectiva de corte', datos.corte);
  filas.push([]);
  banda('PARÁMETROS DEL ANÁLISIS');
  datos.parametros.forEach(([etiqueta, valor]) => parametro(etiqueta, valor));

  filas.push([]);
  banda('INDICADORES · Unidad médica + clave CNIS');
  filas.push(
    [primerNivel ? 'Unidades médicas con solicitudes' : 'Hospitales con solicitudes', unidades.length, 'Claves solicitadas', resumen.solicitadas],
    ['Claves evaluables', resumen.evaluables, 'Claves cubiertas', resumen.cubiertas],
    ['Claves parciales', resumen.parciales, 'Claves no evaluables', resumen.noEvaluables],
    [sinRegistro, resumen.sinSalida, 'Con movimiento sin cobertura', datos.sinCoberturaConMovimiento],
  );

  filas.push([]);
  banda('DISTRIBUCIÓN DE ESTADOS · Claves evaluables');
  filas.push(['Distribución consolidada', barraEstados(agregados, resumen.evaluables)]);
  banda('█ Cubiertas · ▓ Parciales · ▒ Sin registro · ░ Con movimiento sin cobertura');
  filas.push(['Cubiertas', agregados[0], 'Parciales', agregados[1]]);
  filas.push(['Sin registro (evaluables)', agregados[2], 'Con movimiento sin cobertura', agregados[3]]);
  if (primerNivel && resumen.sinSalida !== agregados[2]) {
    banda('El indicador «Sin salida registrada» también incluye claves no evaluables sin salida.');
  }

  filas.push([]);
  if (primerNivel) {
    const jurisdicciones = new Map<string, { unidades: number; evaluables: number; cubiertas: number }>();
    for (const unidad of unidades) {
      const grupo = jurisdicciones.get(unidad.jurisdiccion) ?? { unidades: 0, evaluables: 0, cubiertas: 0 };
      grupo.unidades++;
      grupo.evaluables += unidad.evaluables;
      grupo.cubiertas += unidad.cubiertas;
      jurisdicciones.set(unidad.jurisdiccion, grupo);
    }
    banda('COBERTURA POR JURISDICCIÓN SANITARIA');
    filas.push(['Jurisdicción', 'Unidades', 'Evaluables', 'Cubiertas', '% Claves', 'Cobertura']);
    for (const [jurisdiccion, grupo] of [...jurisdicciones.entries()].sort(([a], [b]) => a.localeCompare(b, 'es'))) {
      const porcentaje = grupo.evaluables ? 100 * grupo.cubiertas / grupo.evaluables : null;
      filas.push([jurisdiccion, grupo.unidades, grupo.evaluables, grupo.cubiertas, porcentajeExcel(porcentaje), barraCobertura(porcentaje)]);
    }
    filas.push([]);
    banda('UNIDADES CON MAYOR COBERTURA');
    filas.push(['Unidad médica', 'CLUES', 'Evaluables', 'Cubiertas', '% Claves']);
    for (const u of unidades.filter(u => u.porClaves !== null).slice(0, 5)) {
      filas.push([u.nombre, u.clues, u.evaluables, u.cubiertas, porcentajeExcel(u.porClaves)]);
    }
    banda('Ranking completo disponible en COBERTURA_POR_UNIDAD.');
  } else {
    banda('COBERTURA Y DISTRIBUCIÓN POR HOSPITAL');
    filas.push(['Hospital', 'CLUES', 'Evaluables', 'Cubiertas', '% Claves', 'Cobertura', 'Estados', 'Conteos █ / ▓ / ▒ / ░']);
    for (const u of unidades) {
      const estados = [u.cubiertas, u.parciales, u.sinSalida, u.sinCoberturaConMovimiento ?? 0];
      filas.push([u.nombre, u.clues, u.evaluables, u.cubiertas, porcentajeExcel(u.porClaves),
        barraCobertura(u.porClaves), barraEstados(estados, u.evaluables), u.evaluables ? estados.join(' / ') : 'N/D']);
    }
  }
  if (!unidades.length) banda('Sin solicitudes para los filtros aplicados.');

  filas.push([]);
  banda('HALLAZGOS OPERATIVOS');
  filas.push(
    ['Unidades evaluables al 0 %', unidades.filter(u => u.porClaves === 0).length, 'Abastecimiento sin solicitud', datos.sinSolicitud],
    ['Registros de incidencias', datos.incidencias, 'Sustituciones potenciales', datos.sustituciones],
  );
  filas.push([]);
  banda('NOTAS METODOLÓGICAS');
  datos.notas.forEach(banda);
  banda('El 0 % indica que ninguna clave evaluable alcanzó el total solicitado.');
  banda('Las sustituciones potenciales requieren validación. Informe preliminar de alcance operativo.');

  const hoja = x.utils.aoa_to_sheet(filas);
  hoja['!merges'] = merges;
  hoja['!cols'] = (primerNivel ? [38, 22, 32, 12, 12, 25] : [38, 22, 32, 12, 12, 25, 25, 23]).map(wch => ({ wch }));
  hoja['!margins'] = { left: .3, right: .3, top: .45, bottom: .45, header: .2, footer: .2 };
  x.utils.book_append_sheet(libro, hoja, nombre);
  libro.Workbook = { Names: [{
    Name: '_xlnm.Print_Area', Sheet: 0,
    Ref: "'" + nombre.replace(/'/g, "''") + "'!$A$1:$" + x.utils.encode_col(ultimaColumna) + '$' + filas.length,
  }] };
}

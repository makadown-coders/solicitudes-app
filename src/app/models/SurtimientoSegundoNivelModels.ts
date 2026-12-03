export type ZonaAlmacen2N = 'AZM' | 'AZT' | 'AZE';
export type PresetVentana2N = 'MES_OPERATIVO' | 'ULTIMOS_30_DIAS' | 'PERSONALIZADO';
export interface RangoFechas2N { desde: string; hasta: string }

export interface ConsultaSurtimiento2N {
  ventanaSolicitudes: RangoFechas2N;
  ventanaSalidas: RangoFechas2N;
  zonas: ZonaAlmacen2N[];
}

export interface Almacen2N {
  id: number;
  nombre: string;
  zonas: ZonaAlmacen2N[];
}

export interface SolicitudTrazabilidad2N {
  id: string;
  fecha: string;
  periodo: string;
  tipo: string;
}

export interface FilaSurtimiento2N {
  tieneMovimientoSas: boolean;
  tieneMovimientoCita: boolean;
  solicitudIds: string[];
  solicitudes: SolicitudTrazabilidad2N[];
  clues: string;
  nombre: string;
  municipio: string;
  jurisdiccion: string;
  clave: string;
  descripcion: string;
  tipoInsumo: string;
  solicitado: number | null;
  surtidoSas: number;
  recibidoCita: number;
  surtidoTotal: number;
  cubierto: number | null;
  pendiente: number | null;
  excedente: number | null;
  cobertura: number | null;
  relacion: number | null;
  estado: string;
}

export interface SustitucionPotencial2N {
  municipio: string;
  jurisdiccion: string;
  nombre: string;
  clues: string;
  claveSolicitada: string;
  descripcionSolicitada: string;
  pendienteDirecto: number;
  claveSustituta: string;
  descripcionSustituta: string;
  fuente: 'SAS' | 'CITAS' | 'SAS + CITAS';
  cantidadSustituta: number;
  factor: number;
  cantidadEquivalente: number;
  potencialAplicable: number;
  estado: string;
  ambigua: boolean;
}

export interface InformeSurtimiento2N {
  corte: string;
  ventanaSolicitudes: RangoFechas2N;
  ventanaSalidas: RangoFechas2N;
  zonas: ZonaAlmacen2N[];
  almacenes: Almacen2N[];
  filas: FilaSurtimiento2N[];
  sinSolicitud: FilaSurtimiento2N[];
  sustituciones: SustitucionPotencial2N[];
  incidencias: string[];
  limitacionesTemporales: string[];
}

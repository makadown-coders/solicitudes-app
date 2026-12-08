import { UniversoClave, UniversoUnidad } from '../../models/universos-abasto.model';

export type EstadoCatalogoFiltro = 'TODAS' | 'DISPONIBLES' | 'AGREGADAS';
export type VistaSolicitudV2 = 'CATALOGO' | 'SOLICITUD' | 'REVISION';

export interface SolicitudV2Contexto {
  unidad: UniversoUnidad | null;
  periodo: string;
  tipoPedido: 'Ordinario';
  responsableCaptura: string;
}

export interface SolicitudV2Renglon extends Omit<UniversoClave, 'cpm' | 'tipoInsumo'> {
  cpm: number | null;
  tipoInsumo: string | null;
  claveNormalizada: string;
  cantidad: number | null;
  fueraUniverso?: boolean;
  porRevisar?: boolean;
}

export interface SolicitudV2ClaveInstitucional {
  clave: string;
  descripcion: string | null;
  presentacion: string | null;
  tipoInsumo: string | null;
  cpm: number | null;
  perteneceUniverso: boolean;
  correspondenciaArticulo: boolean;
  estado: 'IDENTIFICADA' | 'AMBIGUA' | 'NO_IDENTIFICADA';
}

export interface SolicitudV2VerificacionLote {
  unidadId: number;
  cluesimb: string;
  data: Array<SolicitudV2ClaveInstitucional & {
    claveSolicitada: string;
    universoActivo: boolean;
    camposFaltantes: Array<'descripcion' | 'presentacion' | 'tipoInsumo'>;
  }>;
}

export interface SolicitudV2AnalisisAlternativa {
  clave: string;
  descripcion: string | null;
  presentacion: string | null;
  factor: number;
  cpm: number;
  existenciaAzm: number;
  existenciaAzt: number;
  existenciaAze: number;
  fechaSnapshot: string | null;
}

export interface SolicitudV2AnalisisRenglon {
  clave: string;
  cpm: number;
  existenciaAzm: number;
  existenciaAzt: number;
  existenciaAze: number;
  fechaSnapshot: string | null;
  alternativa: SolicitudV2AnalisisAlternativa | null;
}

export interface SolicitudV2AnalisisOperativo {
  jurisdiccion: 'MEXICALI' | 'TIJUANA' | 'ENSENADA' | null;
  snapshotExistencias: string | null;
  data: SolicitudV2AnalisisRenglon[];
}

export type ContenidoRegistroV2 = {
  unidadId: number;
  cluesimb: string;
  capturista?: string;
  articulos: ReadonlyArray<Readonly<{ clave: string; cantidad: number }>>;
};

export type SolicitudV2PayloadRegistro = Readonly<ContenidoRegistroV2 & { operacionId: string }>;

export interface SolicitudV2ResultadoRegistro {
  estado: 'REGISTRADA';
  folio: string;
  operacionId: string;
  reutilizada: boolean;
  entrega?: { estado: 'ACEPTADA_HTTP' | 'OMITIDA_REGISTRO_REUTILIZADO' | 'ERROR_LECTURA' | 'DATOS_INCONSISTENTES'
    | 'ERROR_EXCEL' | 'RECHAZADA_HTTP' | 'TIMEOUT' | 'INCIERTA' | 'DESTINO_NO_CONFIGURADO' | 'ERROR_PREPARACION_TRANSPORTE' };
  archivoHospital?: { nombreArchivo: string; contenidoBase64: string } | null;
}

import { HttpClient, HttpResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';

export type EnviarNecesidadesPrimerNivelPayload = {
  cluesimb: string;
  responsable?: string;
  periodo?: string;
  articulos: Array<{
    clave: string;
    cantidad: number;
    origenCaptura?: 'APS' | 'PROGRAMA_PREVENTIVO' | 'CLAVE';
    referenciaCaptura?: string | null;
  }>;
};

export type EnviarNecesidadesPrimerNivelResponse = {
  ok: true;
  solicitudId: string;
  folio: string;
  cluesimb: string;
  unidad: string;
  periodo: string | null;
  totalInsumos: number;
  totalPiezas: number;
  recibidoEn: string;
  desglose?: {
    medicamentos: number;
    materialesConsumo: number;
    sinClasificar: number;
    porAps: number;
    porClaveCnis: number;
    porPrograma: Array<{
      codigo: string;
      nombre: string;
      totalInsumos: number;
    }>;
  };
};

export interface SolicitudHistorica {
  folio: string;
  fechaRegistro: string;
  periodo: string | null;
  totalClaves: number;
  totalPiezas: string | null;
}

export interface DetalleHistorico {
  folio: string;
  periodo: string | null;
  fechaRegistro: string;
  articulos: { id: string; clave: string; descripcion: string | null; presentacion: string | null;
    cantidad: string; origenes: ('CLAVE' | 'APS' | 'PROGRAMA_PREVENTIVO')[] }[];
}

export interface PaginaHistorial {
  items: SolicitudHistorica[];
  periodos: string[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

@Injectable({ providedIn: 'root' })
export class NecesidadesPrimerNivelService {
  private readonly http = inject(HttpClient);

  listarHistorial(cluesimb: string, page: number, periodo: string) {
    return this.http.get<PaginaHistorial>(`${environment.apiUrl}/solicitudes/primer-nivel/historial`, {
      params: { cluesimb, page, ...(periodo ? { periodo } : {}) },
      headers: { 'X-Skip-Loader': '1' },
    });
  }

  detalleHistorial(cluesimb: string, folio: string) {
    return this.http.get<DetalleHistorico>(`${environment.apiUrl}/solicitudes/primer-nivel/historial/${encodeURIComponent(folio)}`, {
      params: { cluesimb }, headers: { 'X-Skip-Loader': '1' },
    });
  }

  enviar(payload: EnviarNecesidadesPrimerNivelPayload): Observable<EnviarNecesidadesPrimerNivelResponse> {
    return this.http.post<EnviarNecesidadesPrimerNivelResponse>(
      `${environment.apiUrl}/solicitudes/primer-nivel/enviar`,
      payload,
      { headers: { 'X-Skip-Loader': '1' } }
    );
  }

  generarVistaPreviaExcel(payload: EnviarNecesidadesPrimerNivelPayload): Observable<HttpResponse<Blob>> {
    return this.http.post(
      `${environment.apiUrl}/solicitudes/primer-nivel/vista-previa-excel`,
      payload,
      { observe: 'response', responseType: 'blob' }
    );
  }
}

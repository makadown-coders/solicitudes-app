import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { environment } from '../../../environments/environment';
import { SolicitudV2AnalisisOperativo, SolicitudV2ClaveInstitucional, SolicitudV2Renglon, SolicitudV2PayloadRegistro, SolicitudV2ResultadoRegistro, SolicitudV2VerificacionLote } from './solicitudes-v2.model';

export const MAX_CLAVES_VERIFICACION_V2 = 500;

@Injectable({ providedIn: 'root' })
export class SolicitudesV2OperativoService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiUrl}/abasto/universos`;

  registrar(payload: SolicitudV2PayloadRegistro) {
    return this.http.post<SolicitudV2ResultadoRegistro>(
      `${environment.apiUrl}/solicitudes/segundo-nivel/registrar`,
      payload,
      { headers: { 'X-Skip-Loader': 'true' } },
    );
  }

  consultarPeriodoActual() {
    return this.http.get<{ periodo: string }>(`${environment.apiUrl}/solicitudes/segundo-nivel/periodo-actual`, {
      headers: { 'X-Skip-Loader': 'true' },
    });
  }

  consultarClave(unidadId: number, clave: string) {
    return this.http.get<SolicitudV2ClaveInstitucional>(`${this.baseUrl}/catalogo/buscar`, {
      params: { unidadId, search: clave, modo: 'clave-exacta-v2' },
      headers: { 'X-Skip-Loader': 'true' },
    });
  }

  verificarClaves(unidadId: number, cluesimb: string, claves: string[]) {
    return this.http.post<SolicitudV2VerificacionLote>(
      `${this.baseUrl}/unidades/${unidadId}/verificacion-v2`, { cluesimb, claves },
      { headers: { 'X-Skip-Loader': 'true' } },
    );
  }

  obtenerAnalisis(unidadId: number, articulos: SolicitudV2Renglon[]) {
    return this.http.post<SolicitudV2AnalisisOperativo>(
      `${this.baseUrl}/unidades/${unidadId}/analisis-operativo`,
      {
        articulos: articulos.map(articulo => ({
          clave: articulo.clave,
          cantidad: articulo.cantidad,
        })),
      },
      { headers: { 'X-Skip-Loader': 'true' } },
    );
  }
}

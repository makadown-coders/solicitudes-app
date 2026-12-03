import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';
import {
  ConcentradoSegundoNivelV2Filtros,
  ConcentradoSegundoNivelV2Response,
  MatrizDistribucionSegundoNivelResponse,
} from '../models/ConcentradoSegundoNivelV2Models';

@Injectable({ providedIn: 'root' })
export class ConcentradoSegundoNivelV2Service {
  private readonly http = inject(HttpClient);

  consultar(filtros: ConcentradoSegundoNivelV2Filtros): Promise<ConcentradoSegundoNivelV2Response> {
    return firstValueFrom(this.http.get<ConcentradoSegundoNivelV2Response>(
      `${environment.apiUrl}/solicitudes/segundo-nivel/concentrado`,
      { params: this.params(filtros) }
    ));
  }

  exportar(filtros: ConcentradoSegundoNivelV2Filtros): Promise<ConcentradoSegundoNivelV2Response> {
    return firstValueFrom(this.http.get<ConcentradoSegundoNivelV2Response>(
      `${environment.apiUrl}/solicitudes/segundo-nivel/concentrado/export`,
      { params: this.params(filtros) }
    ));
  }

  matrizDistribucion(desde: string, hasta: string): Promise<MatrizDistribucionSegundoNivelResponse> {
    return firstValueFrom(this.http.get<MatrizDistribucionSegundoNivelResponse>(
      `${environment.apiUrl}/solicitudes/segundo-nivel/concentrado/matriz-distribucion`,
      { params: new HttpParams().set('desde', desde).set('hasta', hasta) }
    ));
  }

  private params(filtros: ConcentradoSegundoNivelV2Filtros): HttpParams {
    let params = new HttpParams()
      .set('desde', filtros.desde)
      .set('hasta', filtros.hasta);
    if (filtros.jurisdiccion) params = params.set('jurisdiccion', filtros.jurisdiccion);
    if (filtros.municipio) params = params.set('municipio', filtros.municipio);
    if (filtros.clues) params = params.set('clues', filtros.clues);
    if (filtros.search) params = params.set('search', filtros.search);
    if (filtros.clave) params = params.set('clave', filtros.clave);
    if (filtros.tipoInsumo) params = params.set('tipoInsumo', filtros.tipoInsumo);
    if (filtros.page) params = params.set('page', String(filtros.page));
    if (filtros.pageSize) params = params.set('pageSize', String(filtros.pageSize));
    return params;
  }
}

import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';
import { ConsultaSurtimiento2N, InformeSurtimiento2N } from '../models/SurtimientoSegundoNivelModels';

@Injectable({ providedIn: 'root' })
export class SurtimientoSegundoNivelService {
  private readonly http = inject(HttpClient);

  analizar(consulta: ConsultaSurtimiento2N): Promise<InformeSurtimiento2N> {
    return firstValueFrom(this.http.post<InformeSurtimiento2N>(
      `${environment.apiUrl}/solicitudes/segundo-nivel/surtimiento`,
      consulta
    ));
  }
}

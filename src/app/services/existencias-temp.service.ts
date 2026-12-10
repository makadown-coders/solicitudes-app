// src/app/services/existencias-temp.service.ts
import { inject, Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../environments/environment';
import { map, Observable, of, tap } from 'rxjs';

export type Fuente = 'SAS' | 'SALUS' | 'SALUS_INDICADORES' | 'FARMACIAS';
export type TempRow = {
  fuente: Fuente;
  alias_sas?: string | null;
  cluessa?: string | null;
  cluesimb?: string | null;
  clave_cnis: string;
  lote?: string | null;
  fecha_caducidad?: string | null;
  existencia: number;
};

export interface ExistUnidadRow {
  clave_cnis: string;
  existencia_total: number;
}
interface ExistUnidadResp { rows: ExistUnidadRow[]; }

export interface ExistenciasSnapshotInfo {
  cargado_en: string | null;
}

@Injectable({ providedIn: 'root' })
export class ExistenciasTempService {
  private http = inject(HttpClient);
  private baseUrl = `${environment.apiUrl}/existencias-temp`;

  // cache diario por unidad (memoria)
  private cache = new Map<string, { ts: number; rows: ExistUnidadRow[] }>();

  init(reset = true) {
    return this.http.post<{ ok: true }>(`${this.baseUrl}/init?reset=${reset}`, {});
  }

  batch(rows: TempRow[]) {
    return this.http.post<{ inserted: number }>(`${this.baseUrl}/batch`, { rows });
  }

  snapshotInfo(): Observable<ExistenciasSnapshotInfo> {
    return this.http.get<ExistenciasSnapshotInfo>(`${this.baseUrl}/snapshot-info`, {
      headers: { 'X-Skip-Loader': '1' },
    });
  }

  detalleUnidadActual(cluesimb: string): Observable<TempRow[]> {
    return this.http.get<{ rows: TempRow[] }>(`${this.baseUrl}/by-unidad-full`, {
      params: { cluesimb },
      cache: 'no-store',
      headers: { 'X-Skip-Loader': '1' },
    }).pipe(map(res => res.rows));
  }

  detalleAlmacenesActual(): Observable<TempRow[]> {
    return this.http.get<{ rows: TempRow[] }>(`${this.baseUrl}/almacenes-full`, {
      cache: 'no-store',
      headers: { 'X-Skip-Loader': '1' },
    }).pipe(map(res => res.rows));
  }

  /**
   * Devuelve la existencia total por clave_cnis de la unidad con CLUES IMB
   * dado, o vacío si no hay clave. La respuesta se almacena en cache (memoria)
   * por unidad y se devuelve directo en caso de que el request sea del mismo
   * día (se asume que no cambia en un día). Se puede forzar la recarga pasando
   * { force: true } en el segundo par metro.
   * @param cluesimb CLUES IMB de la unidad
   * @param opts Opciones extras; si { force: true } se fuerza la recarga
   */
  byUnidad(cluesimb: string, opts?: { force?: boolean }): Observable<ExistUnidadRow[]> {
    const key = (cluesimb || '').trim().toUpperCase();
    if (!key) return of([]);

    const now = Date.now();
    const hit = this.cache.get(key);
    const sameDay = hit && new Date(hit.ts).toDateString() === new Date(now).toDateString();

    if (!opts?.force && hit && sameDay) return of(hit.rows);

    return this.http
      .get<ExistUnidadResp>(`${this.baseUrl}/by-unidad?cluesimb=${encodeURIComponent(key)}`)
      .pipe(
        map(r => r?.rows ?? []),
        tap(rows => this.cache.set(key, { ts: now, rows }))
      );
  }

}

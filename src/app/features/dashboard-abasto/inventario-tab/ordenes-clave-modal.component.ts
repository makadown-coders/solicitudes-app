import { CommonModule } from '@angular/common';
import { Component, ElementRef, EventEmitter, HostListener, Input, OnChanges, Output, SimpleChanges, ViewChild } from '@angular/core';

export type OrdenesModalEstado = 'idle' | 'loading' | 'loaded' | 'empty' | 'error';

export interface OrdenSuministroClaveRow {
  id?: number;
  orden_de_suministro?: string | null;
  unidad?: string | null;
  fecha_emision?: string | null;
  fecha_recepcion_lista?: Array<string | null> | string | null;
  proveedor?: string | null;
  estatus?: string | null;
  no_de_piezas_emitidas?: number | string | null;
  pzas_recibidas_por_la_entidad?: number | string | null;
}

@Component({
  selector: 'app-ordenes-clave-modal',
  standalone: true,
  imports: [CommonModule],
  template: `
    @if (visible) {
      <div
        class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ordenes-clave-modal-title"
        (click)="onBackdropClick($event)">
        <div
          class="relative flex max-h-[90vh] w-full max-w-5xl flex-col rounded-lg bg-white shadow-xl"
          (click)="$event.stopPropagation()">
          <div class="flex items-start justify-between border-b px-5 py-4">
            <div>
              <h2 id="ordenes-clave-modal-title" class="text-lg font-bold text-emerald-900">
                Órdenes de suministro · Clave <span class="font-mono">{{ clave }}</span>
              </h2>
              <p class="mt-1 text-xs text-slate-600">
                Consulta contextual por clave CNIS en Existencias. No establece relación 1:1 con un lote o existencia específica.
              </p>
              <p class="mt-1 text-xs text-slate-500">
                Alcance: últimos {{ windowDays }} días ·
                {{ incluyeNoRecibidas ? 'Incluye órdenes sin recepción' : 'Solo órdenes con recepción' }} ·
                Límite: {{ limit }} registros (consulta acotada, no historial completo).
              </p>
            </div>
            <button
              #closeBtn
              type="button"
              (click)="cerrar.emit()"
              aria-label="Cerrar modal de órdenes de suministro"
              class="ml-4 rounded p-1 text-xl leading-none text-slate-500 hover:bg-slate-100 hover:text-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-700">
              &times;
            </button>
          </div>

          <div class="flex-1 overflow-auto p-5">
            @if (estado === 'loading') {
              <div class="py-10 text-center text-sm text-slate-600" role="status">
                Consultando órdenes de suministro...
              </div>
            } @else if (estado === 'error') {
              <div class="rounded border border-red-200 bg-red-50 p-4 text-sm text-red-800" role="alert">
                <p>{{ errorMsg || 'No fue posible consultar las órdenes de suministro.' }}</p>
                <button
                  type="button"
                  (click)="reintentar.emit()"
                  class="mt-3 rounded bg-red-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-700">
                  Reintentar
                </button>
              </div>
            } @else if (estado === 'empty') {
              <div class="py-10 text-center text-sm text-slate-600">
                No se encontraron órdenes de suministro para la clave <span class="font-mono font-semibold">{{ clave }}</span> en el periodo consultado.
              </div>
            } @else if (estado === 'loaded') {
              @if (ordenes.length >= limit) {
                <div class="mb-3 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  Se alcanzó el límite de {{ limit }} registros; pueden existir más órdenes de suministro fuera de este resultado.
                </div>
              }
              <table class="w-full border-collapse text-left text-xs">
                <thead>
                  <tr class="border-b bg-slate-50 text-slate-700">
                    <th class="p-2">Orden de suministro</th>
                    <th class="p-2">Unidad</th>
                    <th class="p-2">Fecha de emisión</th>
                    <th class="p-2">Fechas de recepción</th>
                    <th class="p-2">Proveedor</th>
                    <th class="p-2">Estatus</th>
                    <th class="p-2 text-right">Emitidas / Recibidas</th>
                  </tr>
                </thead>
                <tbody>
                  @for (o of ordenes; track o.id ?? $index) {
                    <tr class="border-b odd:bg-white even:bg-slate-50/60">
                      <td class="p-2 font-mono">{{ o.orden_de_suministro || '—' }}</td>
                      <td class="p-2">{{ o.unidad || '—' }}</td>
                      <td class="p-2 whitespace-nowrap">{{ formatFecha(o.fecha_emision) }}</td>
                      <td class="p-2">{{ formatRecepciones(o.fecha_recepcion_lista) }}</td>
                      <td class="p-2">{{ o.proveedor || '—' }}</td>
                      <td class="p-2">{{ o.estatus || '—' }}</td>
                      <td class="p-2 text-right whitespace-nowrap">
                        {{ o.no_de_piezas_emitidas ?? '—' }} / {{ o.pzas_recibidas_por_la_entidad ?? '—' }}
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            }
          </div>

          <div class="flex justify-end border-t px-5 py-3">
            <button
              type="button"
              (click)="cerrar.emit()"
              class="rounded bg-slate-700 px-4 py-1.5 text-sm font-medium text-white hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-700">
              Cerrar
            </button>
          </div>
        </div>
      </div>
    }
  `,
})
export class OrdenesClaveModalComponent implements OnChanges {
  @Input() visible = false;
  @Input() clave = '';
  @Input() estado: OrdenesModalEstado = 'idle';
  @Input() ordenes: OrdenSuministroClaveRow[] = [];
  @Input() windowDays = 30;
  @Input() incluyeNoRecibidas = true;
  @Input() limit = 200;
  @Input() errorMsg = '';

  @Output() cerrar = new EventEmitter<void>();
  @Output() reintentar = new EventEmitter<void>();

  @ViewChild('closeBtn') closeBtn?: ElementRef<HTMLButtonElement>;

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['visible']?.currentValue === true) {
      queueMicrotask(() => this.closeBtn?.nativeElement?.focus());
    }
  }

  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    if (this.visible) {
      this.cerrar.emit();
    }
  }

  onBackdropClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) {
      this.cerrar.emit();
    }
  }

  formatFecha(valor: string | null | undefined): string {
    if (!valor) return '—';
    const texto = String(valor).trim();
    const iso = /^(\d{4}-\d{2}-\d{2})(?:T|$)/.exec(texto);
    return iso ? iso[1] : texto;
  }

  formatRecepciones(lista: OrdenSuministroClaveRow['fecha_recepcion_lista']): string {
    if (!lista) return 'Sin recepción';
    const arr = Array.isArray(lista) ? lista : [lista];
    const limpias = arr
      .map(v => (v == null ? '' : this.formatFecha(String(v))))
      .filter(v => v !== '' && v !== '—');
    return limpias.length ? limpias.join(', ') : 'Sin recepción';
  }
}

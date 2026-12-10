import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

interface ConteoClaves {
  solicitadas: number;
  evaluables: number;
  cubiertas: number;
  parciales: number;
  sinSalida: number;
}

export function resumirClaves(unidades: readonly ConteoClaves[]) {
  const total: ConteoClaves = { solicitadas: 0, evaluables: 0, cubiertas: 0, parciales: 0, sinSalida: 0 };
  for (const unidad of unidades) {
    total.solicitadas += unidad.solicitadas;
    total.evaluables += unidad.evaluables;
    total.cubiertas += unidad.cubiertas;
    total.parciales += unidad.parciales;
    total.sinSalida += unidad.sinSalida;
  }
  return {
    ...total,
    noEvaluables: total.solicitadas - total.evaluables,
    porClaves: total.evaluables ? 100 * total.cubiertas / total.evaluables : null,
  };
}

@Component({
  selector: 'app-resumen-claves',
  imports: [DecimalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6" aria-label="Resumen ejecutivo">
      @for (tarjeta of tarjetas(); track tarjeta.etiqueta) {
        <article class="rounded-2xl border border-slate-200 bg-white p-3">
          <span class="block text-xs font-medium text-slate-600">{{ tarjeta.etiqueta }}</span>
          <strong class="text-xl font-bold" [class.text-emerald-800]="tarjeta.porcentaje">
            {{ tarjeta.valor === null ? 'N/D' : (tarjeta.valor | number:'1.0-2') + (tarjeta.porcentaje ? '%' : '') }}
          </strong>
        </article>
      }
    </div>
    @if (datos().noEvaluables) {
      <p class="text-sm text-slate-600">{{ datos().noEvaluables | number }} claves con solicitud positiva quedaron fuera del porcentaje.</p>
    }
  `,
})
export class ResumenClavesComponent {
  readonly datos = input.required<ReturnType<typeof resumirClaves>>();
  readonly sinRegistro = input.required<string>();
  readonly tarjetas = computed(() => {
    const d = this.datos();
    return [
      { etiqueta: '% de claves abastecidas', valor: d.porClaves, porcentaje: true },
      { etiqueta: 'Claves solicitadas', valor: d.solicitadas },
      { etiqueta: 'Claves evaluables', valor: d.evaluables },
      { etiqueta: 'Claves cubiertas', valor: d.cubiertas },
      { etiqueta: 'Claves parciales', valor: d.parciales },
      { etiqueta: this.sinRegistro(), valor: d.sinSalida },
    ];
  });
}

interface CoberturaUnidad {
  nombre: string;
  clues: string;
  cubiertas: number;
  evaluables: number;
  porClaves: number | null;
  parciales: number;
  sinSalida: number;
  sinCoberturaConMovimiento?: number;
  noEvaluables?: number;
}

@Component({
  selector: 'app-distribucion-claves',
  host: { class: 'block space-y-1' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (datos().evaluables) {
      <div class="flex h-2 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
        <span class="bg-emerald-700" [style.width.%]="100 * datos().cubiertas / datos().evaluables"></span>
        <span class="bg-amber-500" [style.width.%]="100 * datos().parciales / datos().evaluables"></span>
        <span class="bg-slate-500" [style.width.%]="100 * datos().sinSalida / datos().evaluables"></span>
        <span class="bg-indigo-600" [style.width.%]="100 * (datos().sinCoberturaConMovimiento ?? 0) / datos().evaluables"></span>
      </div>
      <p class="flex flex-wrap gap-x-3 text-xs text-slate-700">
        <span><i class="mr-1 inline-block size-2 rounded-sm bg-emerald-700" aria-hidden="true"></i>{{ datos().cubiertas }} cubiertas</span>
        <span><i class="mr-1 inline-block size-2 rounded-sm bg-amber-500" aria-hidden="true"></i>{{ datos().parciales }} parciales</span>
        <span><i class="mr-1 inline-block size-2 rounded-sm bg-slate-500" aria-hidden="true"></i>{{ datos().sinSalida }} {{ etiquetaSinSalida() }}</span>
        @if (datos().sinCoberturaConMovimiento) {
        <span><i class="mr-1 inline-block size-2 rounded-sm bg-indigo-600" aria-hidden="true"></i>{{ datos().sinCoberturaConMovimiento ?? 0 }} con movimiento y sin cobertura</span>
        }
      </p>
    } @else {
      <p class="text-xs text-slate-600">N/D · Sin claves evaluables</p>
    }
    @if (datos().noEvaluables) {
      <p class="text-xs text-slate-600">{{ datos().noEvaluables }} no evaluables</p>
    }
  `,
})
export class DistribucionClavesComponent {
  readonly datos = input.required<Pick<CoberturaUnidad, 'evaluables' | 'cubiertas' | 'parciales' | 'sinSalida' | 'sinCoberturaConMovimiento' | 'noEvaluables'>>();
  readonly etiquetaSinSalida = input('sin abastecimiento registrado');
}

@Component({
  selector: 'app-cobertura-claves',
  imports: [DecimalPipe, DistribucionClavesComponent],
  styles: `
    :host { display: block; container-type: inline-size; }
    .cobertura-fila {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 9rem;
      align-items: center;
      gap: .25rem .75rem;
    }
    .cobertura-unidad { grid-column: 1 / -1; overflow-wrap: anywhere; }
    @container (min-width: 38rem) {
      .cobertura-fila { grid-template-columns: minmax(0, 2fr) minmax(0, 3fr) 10rem; }
      .cobertura-unidad { grid-column: auto; }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul class="max-h-96 space-y-3 overflow-y-auto rounded-xl border border-slate-200 bg-white p-3" aria-label="Porcentaje de claves abastecidas" tabindex="0">
      @for (unidad of unidades(); track unidad.clues) {
        <li class="cobertura-fila">
          <span class="cobertura-unidad min-w-0 text-sm font-semibold">{{ unidad.nombre }} <span class="block text-xs font-normal text-slate-600">{{ unidad.clues }}</span></span>
          <div class="cobertura-pista h-2 overflow-hidden rounded-full bg-slate-100" [class.invisible]="unidad.porClaves === null" aria-hidden="true">
            @if (unidad.porClaves !== null) {
              <div class="h-full rounded-full bg-emerald-700" [style.width.%]="unidad.porClaves"></div>
            }
          </div>
          <span class="cobertura-valor grid grid-cols-[minmax(0,1fr)_3.75rem] items-center gap-1 text-right text-xs tabular-nums"><span>{{ unidad.cubiertas | number }} de {{ unidad.evaluables | number }}</span><strong>{{ unidad.porClaves === null ? 'N/D' : (unidad.porClaves | number:'1.0-2') + '%' }}</strong></span>
        </li>
      } @empty {
        <li class="text-sm text-slate-600">Sin unidades para estos filtros.</li>
      }
    </ul>
    @if (mostrarEstados() && unidades().length) {
      <h4 class="mt-4 font-semibold text-slate-900">Distribución de estados por hospital</h4>
      <p class="text-sm text-slate-600">Cada barra representa las claves evaluables del hospital.</p>
      <ul class="max-h-96 space-y-3 overflow-y-auto rounded-xl border border-slate-200 bg-white p-3" aria-label="Estados de abastecimiento por hospital" tabindex="0">
        @for (unidad of unidades(); track unidad.clues) {
          <li class="space-y-1">
            <p class="text-sm font-semibold">{{ unidad.nombre }} · {{ unidad.clues }}</p>
            <app-distribucion-claves [datos]="unidad" />
          </li>
        }
      </ul>
    }
  `,
})
export class CoberturaClavesComponent {
  readonly unidades = input.required<readonly CoberturaUnidad[]>();
  readonly mostrarEstados = input(false);
}

import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

@Component({
  selector: 'span[appPresentacionV2]',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '@for (segmento of segmentos(); track $index) {@if ($index % 2) {<b>{{ segmento }}</b>} @else {<ng-container>{{ segmento }}</ng-container>}}',
})
export class SolicitudesV2PresentacionComponent {
  readonly texto = input.required<string>({ alias: 'appPresentacionV2' });
  readonly segmentos = computed(() => this.texto().split(/(\p{Nd}+(?:[.,]\p{Nd}+)?)/u));
}

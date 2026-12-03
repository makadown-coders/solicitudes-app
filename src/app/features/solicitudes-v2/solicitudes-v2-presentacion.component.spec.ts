import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SolicitudesV2PresentacionComponent } from './solicitudes-v2-presentacion.component';

@Component({
  imports: [SolicitudesV2PresentacionComponent],
  template: '<span [appPresentacionV2]="texto"></span>',
})
class PresentacionHost {
  texto = '';
}

describe('Resaltado de presentaciones de Solicitudes V2', () => {
  function mostrar(texto: string): HTMLElement {
    const fixture = TestBed.createComponent(PresentacionHost);
    fixture.componentInstance.texto = texto;
    fixture.detectChanges();
    return fixture.nativeElement.querySelector('span');
  }

  for (const [texto, numeros] of [
    ['CAJA CON 10 TABLETAS', ['10']],
    ['SOLUCIÓN 100 MG/5 ML', ['100', '5']],
    ['ENVASE CON 20 PIEZAS', ['20']],
    ['FRASCO 10.5 ML; PRESENTACIÓN 0.01, DOSIS 2,5.', ['10.5', '0.01', '2,5']],
    ['SIN NÚMEROS & CON PUNTUACIÓN («ESTÉRIL»).', []],
    ['', []],
    ['Descripción extensa — '.repeat(40) + '10 ML/5 ML', ['10', '5']],
  ] as const) {
    it(`conserva el texto y destaca las secuencias de «${texto.slice(0, 35)}»`, () => {
      const elemento = mostrar(texto);
      expect(elemento.textContent).toBe(texto);
      expect([...elemento.querySelectorAll('b')].map(b => b.textContent)).toEqual([...numeros]);
    });
  }

  it('muestra el contenido HTML como texto literal', () => {
    const texto = '<img src=x onerror="alert(10)"> & <script>99</script>';
    const elemento = mostrar(texto);
    expect(elemento.textContent).toBe(texto);
    expect(elemento.querySelector('img, script')).toBeNull();
    expect([...elemento.querySelectorAll('b')].map(b => b.textContent)).toEqual(['10', '99']);
  });
});

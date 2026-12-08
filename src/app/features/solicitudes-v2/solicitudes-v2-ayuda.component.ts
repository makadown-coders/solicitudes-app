import { ChangeDetectionStrategy, Component, ViewEncapsulation, signal } from '@angular/core';

@Component({
  selector: 'app-solicitudes-v2-ayuda',
  standalone: true,
  templateUrl: './solicitudes-v2-ayuda.component.html',
  styles: ['html:has(dialog.solicitudes-v2-ayuda[open]) { overflow: hidden; }'],
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SolicitudesV2AyudaComponent {
  readonly pestanas = ['Guía rápida', 'Preguntas frecuentes'];
  readonly activa = signal(0);

  readonly preguntas = [
    ['¿Cómo comienzo una solicitud?', 'Busca el nombre o la CLUES de tu hospital, selecciona la unidad y pulsa Continuar. Busca y agrega claves en Catálogo, ajusta las cantidades en Mi solicitud y comprueba los datos en Revisión.'],
    ['¿Qué diferencia hay entre Catálogo y Mi solicitud?', 'Catálogo muestra las claves del hospital. Mi solicitud reúne las que agregaste y te permite cambiar cantidades o quitar claves.'],
    ['¿Qué sucede si no encuentro una clave?', 'Revisa la búsqueda y los filtros. Si la clave no está en el catálogo de tu unidad, usa Agregar clave fuera del universo y verifica la clave CNIS exacta. Solo podrás agregarla por esta vía si el sistema la identifica sin ambigüedad.'],
    ['¿Qué ocurre cuando utilizo los filtros?', 'Puedes buscar por clave o descripción, filtrar por tipo de insumo y elegir entre todas las claves, las disponibles para agregar o las ya agregadas. Los filtros cambian los resultados visibles y conservan tu captura.'],
    ['¿Qué significan una cantidad vacía y una cantidad cero?', 'Una cantidad vacía queda pendiente. Antes de enviar, escribe una cantidad o quita la clave. Un cero indica que no solicitas piezas de esa clave. El registro incluye únicamente cantidades positivas.'],
    ['¿Cómo funciona el Excel reutilizable?', 'Puedes descargar una plantilla vacía o respaldar tus cantidades capturadas, incluidos los ceros. Las cantidades pendientes se conservan en el borrador y quedan fuera del archivo. Para retomar el Excel usa Importar precarga y revisa los resultados antes de aplicarlos.'],
    ['¿Se pierde mi solicitud si cierro el navegador?', 'El borrador se conserva en el navegador y equipo que usaste, mientras se mantengan sus datos. Usa el Excel reutilizable como respaldo de las cantidades capturadas.'],
    ['¿Cómo sé que mi solicitud fue registrada?', 'Busca el folio de confirmación. El folio acredita el registro. Si el servicio de envío acepta la copia para Abasto, la recepción final y el surtimiento siguen pendientes de confirmación.'],
    ['¿Qué ocurre después de finalizar correctamente?', 'Cuando se muestra la confirmación de éxito, puedes copiar el folio antes de pulsar Finalizar y comenzar nueva captura. Esa acción limpia las claves y cantidades y conserva el hospital y la persona capturista.'],
    ['¿Puedo agregar claves que no pertenecen al universo del hospital?', 'Sí. Usa Agregar clave fuera del universo, verifica la clave e indica la cantidad. La clave quedará identificada como fuera del universo. Su incorporación permite solicitarla para revisión, sin garantizar autorización ni surtimiento.'],
  ] as const;

  navegarPestanas(evento: KeyboardEvent, lista: HTMLElement): void {
    const siguiente = { ArrowLeft: 1 - this.activa(), ArrowRight: 1 - this.activa(), Home: 0, End: 1 }[
      evento.key as 'ArrowLeft' | 'ArrowRight' | 'Home' | 'End'
    ];
    if (siguiente === undefined) return;
    evento.preventDefault();
    this.activa.set(siguiente);
    lista.querySelectorAll<HTMLButtonElement>('[role="tab"]')[siguiente]?.focus();
  }
}

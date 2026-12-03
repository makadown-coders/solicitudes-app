import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, ElementRef, inject, input, signal, viewChild } from '@angular/core';
import { Subscription } from 'rxjs';
import { History, LucideAngularModule } from 'lucide-angular';
import { DetalleHistorico, NecesidadesPrimerNivelService, PaginaHistorial, SolicitudHistorica } from '../../../../services/necesidades-primer-nivel.service';
import { descargarWorkbookSolicitudHistorica } from './historial-solicitud-excel.util';

@Component({
  selector: 'app-historial-solicitudes-primer-nivel',
  standalone: true,
  imports: [DatePipe, LucideAngularModule],
  templateUrl: './historial-solicitudes.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HistorialSolicitudesComponent {
  readonly iconoHistorial = History;
  readonly clues = input.required<string>();
  readonly unidad = input.required<string>();
  private readonly servicio = inject(NecesidadesPrimerNivelService);
  private readonly dialogo = viewChild.required<ElementRef<HTMLDialogElement>>('dialogo');
  private consulta?: Subscription;
  private descarga?: Subscription;
  private paginaSolicitada = 1;
  readonly periodo = signal('');
  readonly lista = signal<PaginaHistorial | null>(null);
  readonly detalle = signal<DetalleHistorico | null>(null);
  readonly seleccion = signal<SolicitudHistorica | null>(null);
  readonly cargando = signal(false);
  readonly error = signal('');
  readonly descargandoFolio = signal<string | null>(null);
  readonly errorDescarga = signal('');
  readonly paginas = computed(() => this.lista()?.totalPages ?? 0);
  readonly origen = { CLAVE: 'Por clave CNIS', APS: 'Medicamento APS', PROGRAMA_PREVENTIVO: 'Programa preventivo' };

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.consulta?.unsubscribe();
      this.descarga?.unsubscribe();
    });
  }

  abrir(): void {
    this.periodo.set('');
    this.lista.set(null);
    this.errorDescarga.set('');
    this.descargandoFolio.set(null);
    this.dialogo().nativeElement.showModal();
    this.listar(1);
  }

  cerrar(): void {
    this.cancelarConsulta();
    this.cancelarDescarga();
    this.dialogo().nativeElement.close();
  }

  cancelarConsulta(): void {
    this.consulta?.unsubscribe();
  }

  cancelarDescarga(): void {
    this.descarga?.unsubscribe();
    this.descargandoFolio.set(null);
  }

  alCerrar(): void {
    if (!this.dialogo().nativeElement.open) {
      this.cancelarConsulta();
      this.cancelarDescarga();
    }
  }

  filtrar(periodo: string): void {
    this.periodo.set(periodo);
    this.listar(1);
  }

  listar(pagina: number): void {
    this.cancelarConsulta();
    this.paginaSolicitada = pagina;
    this.seleccion.set(null);
    this.detalle.set(null);
    this.error.set('');
    this.cargando.set(true);
    const periodo = this.periodo();
    this.consulta = this.servicio.listarHistorial(this.clues(), pagina, periodo).subscribe({
      next: lista => { this.lista.set(lista); this.cargando.set(false); },
      error: () => {
        this.error.set('No se pudieron consultar las solicitudes anteriores.');
        this.cargando.set(false);
      },
    });
  }

  reintentar(): void {
    const seleccion = this.seleccion();
    if (seleccion) this.consultarDetalle(seleccion);
    else this.listar(this.paginaSolicitada);
  }

  consultarDetalle(solicitud: SolicitudHistorica): void {
    this.cancelarConsulta();
    this.seleccion.set(solicitud);
    this.detalle.set(null);
    this.error.set('');
    this.cargando.set(true);
    this.consulta = this.servicio.detalleHistorial(this.clues(), solicitud.folio).subscribe({
      next: detalle => { this.detalle.set(detalle); this.cargando.set(false); },
      error: (error: { status?: number }) => {
        this.error.set(error.status === 404 ? 'Detalle no disponible para esta solicitud.' : 'No se pudo consultar el detalle.');
        this.cargando.set(false);
      },
    });
  }

  volver(): void {
    this.cancelarConsulta();
    this.seleccion.set(null);
    this.detalle.set(null);
    this.error.set('');
    this.errorDescarga.set('');
    this.cargando.set(false);
  }

  descargarExcel(solicitud: Pick<SolicitudHistorica, 'folio'>): void {
    const folio = solicitud.folio;
    if (!folio || this.descargandoFolio() === folio) return;
    this.cancelarDescarga();
    this.errorDescarga.set('');

    const detalleActual = this.detalle();
    if (detalleActual && detalleActual.folio === folio) {
      this.generarDescargaExcel(folio, detalleActual);
      return;
    }

    this.descargandoFolio.set(folio);
    this.descarga = this.servicio.detalleHistorial(this.clues(), folio).subscribe({
      next: detalle => {
        if (!detalle || detalle.folio !== folio) {
          this.errorDescarga.set('El detalle recibido no corresponde a la solicitud seleccionada.');
          this.descargandoFolio.set(null);
          return;
        }
        this.generarDescargaExcel(folio, detalle);
      },
      error: (error: { status?: number }) => {
        this.errorDescarga.set(
          error.status === 404
            ? 'Detalle no disponible para descargar esta solicitud.'
            : 'No se pudo preparar el Excel de la solicitud. Intenta nuevamente.'
        );
        this.descargandoFolio.set(null);
      },
    });
  }

  protected ejecutarDescargaArchivo(detalle: DetalleHistorico): string {
    return descargarWorkbookSolicitudHistorica(this.unidad(), this.clues(), detalle);
  }

  private generarDescargaExcel(folio: string, detalle: DetalleHistorico): void {
    this.descargandoFolio.set(folio);
    try {
      this.ejecutarDescargaArchivo(detalle);
    } catch {
      this.errorDescarga.set('No se pudo generar el archivo Excel. Intenta nuevamente.');
    } finally {
      this.descargandoFolio.set(null);
    }
  }
}

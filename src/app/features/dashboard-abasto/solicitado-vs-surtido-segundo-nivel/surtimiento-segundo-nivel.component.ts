import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { CoberturaClavesComponent, ResumenClavesComponent, resumirClaves } from '../cobertura-claves';
import {
  ConsultaSurtimiento2N,
  FilaSurtimiento2N,
  InformeSurtimiento2N,
  PresetVentana2N,
  RangoFechas2N,
  ZonaAlmacen2N,
} from '../../../models/SurtimientoSegundoNivelModels';
import { SurtimientoSegundoNivelService } from '../../../services/surtimiento-segundo-nivel.service';
import { agregarResumenEjecutivo, hojaOperativa, porcentajeExcel } from '../surtimiento-excel-resumen';

@Component({
  selector: 'app-surtimiento-segundo-nivel',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, CoberturaClavesComponent, ResumenClavesComponent],
  templateUrl: './surtimiento-segundo-nivel.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SurtimientoSegundoNivelComponent {
  private readonly api = inject(SurtimientoSegundoNivelService);
  readonly todasZonas: ZonaAlmacen2N[] = ['AZM', 'AZT', 'AZE'];
  readonly hoyTijuana = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'America/Tijuana' }).format(new Date());
  readonly mesActualTijuana = this.hoyTijuana.slice(0, 7);

  mes = this.mesActualTijuana;
  preset: PresetVentana2N = 'MES_OPERATIVO';
  zona: ZonaAlmacen2N | '' = '';
  ventanaSolicitudes: RangoFechas2N = { desde: '', hasta: '' };
  ventanaSalidas: RangoFechas2N = { desde: '', hasta: '' };

  readonly informe = signal<InformeSurtimiento2N | null>(null);
  readonly ocupado = signal(false);
  readonly error = signal('');
  readonly pendiente = signal(false);

  readonly jurisdiccion = signal('');
  readonly municipio = signal('');
  readonly unidad = signal('');
  readonly clave = signal('');
  readonly tipoInsumo = signal('');
  readonly vista = signal(false);

  readonly registrosPorPagina = 10;
  readonly paginaHospitales = signal(1);
  readonly paginaConciliacion = signal(1);
  readonly paginaSinSolicitud = signal(1);
  readonly paginaSustituciones = signal(1);

  constructor() {
    this.cambiarMes();
  }

  private filtrar(filas: FilaSurtimiento2N[]) {
    const j = this.jurisdiccion().trim().toUpperCase();
    const m = this.municipio().trim().toUpperCase();
    const u = this.unidad().trim().toUpperCase();
    const c = this.clave().trim().toUpperCase();
    const t = this.tipoInsumo().trim().toUpperCase();
    return filas.filter(f =>
      (!j || f.jurisdiccion.toUpperCase().includes(j))
      && (!m || f.municipio.toUpperCase().includes(m))
      && (!u || `${f.nombre} ${f.clues}`.toUpperCase().includes(u))
      && (!c || f.clave.toUpperCase().includes(c))
      && (!t || f.tipoInsumo.toUpperCase().includes(t))
    );
  }

  readonly pedidosFiltrados = computed(() => this.filtrar(this.informe()?.filas ?? []));
  readonly sinPedidoFiltradas = computed(() => this.filtrar(this.informe()?.sinSolicitud ?? []));
  readonly filtradas = computed(() => this.vista() ? this.sinPedidoFiltradas() : this.pedidosFiltrados());
  readonly sustitucionesFiltradas = computed(() => {
    const j = this.jurisdiccion().trim().toUpperCase();
    const m = this.municipio().trim().toUpperCase();
    const u = this.unidad().trim().toUpperCase();
    const c = this.clave().trim().toUpperCase();
    return (this.informe()?.sustituciones ?? []).filter(s =>
      (!j || s.jurisdiccion.toUpperCase().includes(j))
      && (!m || s.municipio.toUpperCase().includes(m))
      && (!u || `${s.nombre} ${s.clues}`.toUpperCase().includes(u))
      && (!c || `${s.claveSolicitada} ${s.claveSustituta}`.toUpperCase().includes(c))
    );
  });

  readonly hospitales = computed(() => {
    const map = new Map<string, { nombre: string; municipio: string; jurisdiccion: string; clues: string; evaluables: number; cubiertas: number; parciales: number; solicitadas: number; sinSalida: number; sinCoberturaConMovimiento: number }>();
    for (const f of this.pedidosFiltrados()) {
      const h = map.get(f.clues) ?? { nombre: f.nombre, municipio: f.municipio, jurisdiccion: f.jurisdiccion, clues: f.clues, evaluables: 0, cubiertas: 0, parciales: 0, solicitadas: 0, sinSalida: 0, sinCoberturaConMovimiento: 0 };
      map.set(f.clues, h);
      if (f.clave && (f.solicitado ?? 0) > 0) h.solicitadas++;
      if (f.cobertura === null || f.solicitado === null || f.solicitado <= 0) continue;
      h.evaluables++;
      if ((f.cubierto ?? 0) >= f.solicitado) h.cubiertas++;
      else if ((f.cubierto ?? 0) > 0) h.parciales++;
      else if (!f.tieneMovimientoSas && !f.tieneMovimientoCita) h.sinSalida++;
      else h.sinCoberturaConMovimiento++;
    }
    return [...map.values()].map(h => ({
      ...h,
      noEvaluables: h.solicitadas - h.evaluables,
      porClaves: h.evaluables ? (100 * h.cubiertas) / h.evaluables : null,
    })).sort((a, b) => (b.porClaves ?? -1) - (a.porClaves ?? -1) || a.nombre.localeCompare(b.nombre, 'es'));
  });

  readonly resumen = computed(() => resumirClaves(this.hospitales()));

  totalPaginas(total: number): number { return Math.max(1, Math.ceil(total / this.registrosPorPagina)); }
  paginar<T>(rows: T[], page: number): T[] {
    const p = Math.min(Math.max(1, page), this.totalPaginas(rows.length));
    return rows.slice((p - 1) * this.registrosPorPagina, p * this.registrosPorPagina);
  }
  paginaDetalle(): number { return this.vista() ? this.paginaSinSolicitud() : this.paginaConciliacion(); }
  cambiarPaginaDetalle(p: number): void {
    const dest = this.vista() ? this.paginaSinSolicitud : this.paginaConciliacion;
    dest.set(Math.min(Math.max(1, p), this.totalPaginas(this.filtradas().length)));
  }
  reiniciarPaginas(): void {
    this.paginaHospitales.set(1);
    this.paginaConciliacion.set(1);
    this.paginaSinSolicitud.set(1);
    this.paginaSustituciones.set(1);
  }

  cambiarMes(): void {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(this.mes)) return;
    const [y, m] = this.mes.split('-').map(Number);
    const ultimo = `${this.mes}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
    const desde = `${this.mes}-01`;
    const hasta = ultimo > this.hoyTijuana ? this.hoyTijuana : ultimo;
    this.ventanaSolicitudes = { desde, hasta };
    this.ventanaSalidas = { desde, hasta };
    this.informe.set(null);
    this.pendiente.set(false);
  }

  aplicarPreset(): void {
    if (this.preset === 'MES_OPERATIVO') { this.cambiarMes(); return; }
    if (this.preset === 'ULTIMOS_30_DIAS') {
      const hasta = this.hoyTijuana;
      const d = new Date(hasta + 'T00:00:00Z');
      d.setUTCDate(d.getUTCDate() - 29);
      const desde = d.toISOString().slice(0, 10);
      this.ventanaSolicitudes = { desde, hasta };
      this.ventanaSalidas = { desde, hasta };
      this.informe.set(null);
      this.pendiente.set(false);
      return;
    }
    this.pendiente.set(true);
  }

  editarFechaPersonalizada(): void { this.preset = 'PERSONALIZADO'; this.pendiente.set(true); }
  editarVentana(): void { this.pendiente.set(true); }

  async analizar(): Promise<void> {
    if (this.ocupado()) return;
    this.error.set('');
    const a = this.ventanaSolicitudes;
    const b = this.ventanaSalidas;
    if (!a.desde || !a.hasta || !b.desde || !b.hasta || a.desde > a.hasta || b.desde > b.hasta) {
      this.error.set('Capture intervalos válidos en Ventana A y Ventana B.');
      return;
    }
    if (a.hasta > this.hoyTijuana || b.hasta > this.hoyTijuana) {
      this.error.set(`No se permiten fechas posteriores a hoy (${this.hoyTijuana}).`);
      return;
    }
    this.ocupado.set(true);
    const consulta: ConsultaSurtimiento2N = {
      ventanaSolicitudes: { ...a },
      ventanaSalidas: { ...b },
      zonas: this.zona ? [this.zona] : [...this.todasZonas],
    };
    try {
      this.informe.set(await this.api.analizar(consulta));
      this.reiniciarPaginas();
      this.pendiente.set(false);
    } catch (e: any) {
      this.error.set(e?.error?.error || 'No fue posible consultar el surtimiento de Segundo Nivel.');
      this.pendiente.set(true);
    } finally {
      this.ocupado.set(false);
    }
  }

  async excel(): Promise<void> {
    const r = this.informe();
    if (!r || this.pendiente()) return;
    const x = await import('xlsx');
    if (r !== this.informe() || this.pendiente()) return;
    const libro = x.utils.book_new();
    const hoja = (nombre: string, filas: unknown[][], anchos?: number[]) => hojaOperativa(x, libro, nombre, filas, anchos);
    const zonasTxt = r.zonas.join(', ');
    const notaCitas = 'Las citas con recepciones parciales múltiples se atribuyen a la ventana mediante fecha_recepcion_max. SAS y Citas son circuitos operativos independientes.';

    const hospitales = this.hospitales();
    const resumen = this.resumen();
    const pedidos = this.pedidosFiltrados();
    const sinSolicitud = this.sinPedidoFiltradas();
    const sustituciones = this.sustitucionesFiltradas();
    const filtros = [
      ['Jurisdicción', this.jurisdiccion()], ['Municipio', this.municipio()],
      ['Hospital / CLUES', this.unidad()], ['CNIS', this.clave()], ['Tipo de insumo', this.tipoInsumo()],
    ].filter(([, valor]) => valor.trim()).map(([nombre, valor]) => nombre + ': ' + valor.trim());
    agregarResumenEjecutivo(x, libro, 'Resumen ejecutivo', {
      nivel: 'Segundo',
      corte: r.corte,
      parametros: [
        ['Ventana A · Solicitudes V2', r.ventanaSolicitudes.desde + ' a ' + r.ventanaSolicitudes.hasta],
        ['Ventana B · SAS y Citas', r.ventanaSalidas.desde + ' a ' + r.ventanaSalidas.hasta],
        ['Almacenes SAS', zonasTxt || 'N/D'],
        ['Fuentes de abastecimiento', 'Salidas SAS y recepciones Citas (CDMX/proveedores)'],
        ['Filtros aplicados', filtros.join(' · ') || 'Todos'],
      ],
      resumen,
      sinSalidaEvaluables: resumen.sinSalida,
      sinCoberturaConMovimiento: hospitales.reduce((total, h) => total + h.sinCoberturaConMovimiento, 0),
      unidades: hospitales, sinSolicitud: sinSolicitud.length, incidencias: r.incidencias.length, sustituciones: sustituciones.length,
      notas: [
        'Ventanas inclusivas e independientes en America/Tijuana. La selección de almacenes aplica únicamente a SAS.',
        'SAS registra salidas de almacén. La recepción física se confirma por separado.',
        notaCitas,
        ...r.limitacionesTemporales,
      ],
    });
    hoja('Cobertura por hospital', [
      ['Jurisdicción', 'Municipio', 'Hospital', 'CLUES', 'Claves solicitadas', 'Claves evaluables', 'Cubiertas', 'Parciales', '% Claves abastecidas'],
      ...hospitales.map(h => [h.jurisdiccion, h.municipio, h.nombre, h.clues, h.solicitadas, h.evaluables, h.cubiertas, h.parciales, porcentajeExcel(h.porClaves)]),
    ], [20, 20, 42, 18, 20, 20, 14, 14, 23]);

    for (const [nombre, filas] of [['Conciliación', pedidos], ['Sin solicitud', sinSolicitud]] as const) {
      hoja(nombre, [
        ['Jurisdicción', 'Municipio', 'Hospital', 'CLUES', 'Clave CNIS', 'Descripción', 'Tipo de insumo', 'Solicitado V2', 'Surtido SAS', 'Recibido Citas', 'Total estimado', 'Cubierto', 'Pendiente', 'Excedente', 'Estado'],
        ...filas.map(f => [f.jurisdiccion, f.municipio, f.nombre, f.clues, f.clave, f.descripcion, f.tipoInsumo, f.solicitado, f.surtidoSas, f.recibidoCita, f.surtidoTotal, f.cubierto, f.pendiente, f.excedente, f.estado]),
      ], [20, 20, 42, 18, 19, 54, 24, 16, 16, 16, 18, 14, 14, 14, 34]);
    }

    hoja('Incidencias', [['Incidencia'], ...r.incidencias.map(i => [i])], [75]);

    hoja('Sustituciones potenciales', [
      ['Jurisdicción', 'Municipio', 'Hospital', 'CLUES', 'Clave solicitada', 'Pendiente directo', 'Clave sustituta', 'Fuente', 'Cantidad sustituta', 'Factor', 'Equivalente potencial', 'Potencial aplicable', 'Relación', 'Ambigua'],
      ...sustituciones.map(s => [s.jurisdiccion, s.municipio, s.nombre, s.clues, s.claveSolicitada, s.pendienteDirecto, s.claveSustituta, s.fuente, s.cantidadSustituta, s.factor, s.cantidadEquivalente, s.potencialAplicable, s.estado, s.ambigua ? 'Sí' : 'No']),
    ]);

    hoja('Corte', [
      ['Ventana A: Solicitudes V2 desde', 'Ventana A: Solicitudes V2 hasta', 'Ventana B: SAS + Citas desde', 'Ventana B: SAS + Citas hasta', 'Zonas SAS seleccionadas', 'Fecha de corte', 'Metodología de Citas'],
      [r.ventanaSolicitudes.desde, r.ventanaSolicitudes.hasta, r.ventanaSalidas.desde, r.ventanaSalidas.hasta, zonasTxt, r.corte, notaCitas],
    ]);

    x.writeFile(libro, `Surtimiento-Segundo-Nivel-A_${r.ventanaSolicitudes.desde}_a_${r.ventanaSolicitudes.hasta}-B_${r.ventanaSalidas.desde}_a_${r.ventanaSalidas.hasta}.xlsx`);
  }
}

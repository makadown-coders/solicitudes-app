import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  ConsultaSurtimiento2N,
  FilaSurtimiento2N,
  InformeSurtimiento2N,
  PresetVentana2N,
  RangoFechas2N,
  ZonaAlmacen2N,
} from '../../../models/SurtimientoSegundoNivelModels';
import { SurtimientoSegundoNivelService } from '../../../services/surtimiento-segundo-nivel.service';

@Component({
  selector: 'app-surtimiento-segundo-nivel',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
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
    const map = new Map<string, { nombre: string; municipio: string; jurisdiccion: string; clues: string; evaluables: number; cubiertas: number; parciales: number; cantidad: number; cubierta: number }>();
    for (const f of this.pedidosFiltrados()) {
      const h = map.get(f.clues) ?? { nombre: f.nombre, municipio: f.municipio, jurisdiccion: f.jurisdiccion, clues: f.clues, evaluables: 0, cubiertas: 0, parciales: 0, cantidad: 0, cubierta: 0 };
      map.set(f.clues, h);
      if (f.cobertura === null || f.solicitado === null || f.solicitado <= 0) continue;
      h.evaluables++;
      h.cantidad += f.solicitado;
      h.cubierta += f.cubierto ?? 0;
      if ((f.cubierto ?? 0) >= f.solicitado) h.cubiertas++;
      else if ((f.cubierto ?? 0) > 0) h.parciales++;
    }
    return [...map.values()].map(h => ({
      ...h,
      porClaves: h.evaluables ? (100 * h.cubiertas) / h.evaluables : null,
      porCantidad: h.cantidad ? (100 * h.cubierta) / h.cantidad : null,
    })).sort((a, b) => (b.porClaves ?? -1) - (a.porClaves ?? -1) || a.nombre.localeCompare(b.nombre, 'es'));
  });

  readonly resumen = computed(() => {
    const filas = this.pedidosFiltrados().filter(f => f.cobertura !== null);
    const solicitado = filas.reduce((s, f) => s + (f.solicitado ?? 0), 0);
    const surtidoSas = filas.reduce((s, f) => s + f.surtidoSas, 0);
    const recibidoCita = filas.reduce((s, f) => s + f.recibidoCita, 0);
    const surtidoTotal = filas.reduce((s, f) => s + f.surtidoTotal, 0);
    const cubierto = filas.reduce((s, f) => s + (f.cubierto ?? 0), 0);
    const pendiente = filas.reduce((s, f) => s + (f.pendiente ?? 0), 0);
    return { solicitado, surtidoSas, recibidoCita, surtidoTotal, pendiente, cobertura: solicitado ? (100 * cubierto) / solicitado : null };
  });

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
    const libro = x.utils.book_new();
    const hoja = (nombre: string, datos: unknown[][]) => x.utils.book_append_sheet(libro, x.utils.aoa_to_sheet(datos), nombre);
    const zonasTxt = r.zonas.join(', ');
    const notaCitas = 'Las citas con recepciones parciales múltiples se atribuyen a la ventana mediante fecha_recepcion_max. SAS y Citas son circuitos operativos independientes.';

    hoja('Corte', [
      ['Ventana A: Solicitudes V2 desde', 'Ventana A: Solicitudes V2 hasta', 'Ventana B: SAS + Citas desde', 'Ventana B: SAS + Citas hasta', 'Zonas SAS seleccionadas', 'Fecha de corte', 'Metodología de Citas'],
      [r.ventanaSolicitudes.desde, r.ventanaSolicitudes.hasta, r.ventanaSalidas.desde, r.ventanaSalidas.hasta, zonasTxt, r.corte, notaCitas],
    ]);

    for (const [nombre, filas] of [['Conciliación', this.pedidosFiltrados()], ['Sin solicitud', this.sinPedidoFiltradas()]] as const) {
      hoja(nombre, [
        ['Jurisdicción', 'Municipio', 'Hospital', 'CLUES', 'Clave CNIS', 'Descripción', 'Tipo de insumo', 'Solicitado V2', 'Surtido SAS', 'Recibido Citas', 'Total estimado', 'Cubierto', 'Pendiente', 'Excedente', 'Cobertura %', 'Estado'],
        ...filas.map(f => [f.jurisdiccion, f.municipio, f.nombre, f.clues, f.clave, f.descripcion, f.tipoInsumo, f.solicitado, f.surtidoSas, f.recibidoCita, f.surtidoTotal, f.cubierto, f.pendiente, f.excedente, f.cobertura === null ? 'N/D' : Number(f.cobertura.toFixed(2)), f.estado]),
      ]);
    }

    hoja('Incidencias', [['Incidencia'], ...r.incidencias.map(i => [i])]);

    hoja('Sustituciones potenciales', [
      ['Jurisdicción', 'Municipio', 'Hospital', 'CLUES', 'Clave solicitada', 'Pendiente directo', 'Clave sustituta', 'Fuente', 'Cantidad sustituta', 'Factor', 'Equivalente potencial', 'Potencial aplicable', 'Relación', 'Ambigua'],
      ...this.sustitucionesFiltradas().map(s => [s.jurisdiccion, s.municipio, s.nombre, s.clues, s.claveSolicitada, s.pendienteDirecto, s.claveSustituta, s.fuente, s.cantidadSustituta, s.factor, s.cantidadEquivalente, s.potencialAplicable, s.estado, s.ambigua ? 'Sí' : 'No']),
    ]);

    hoja('Cobertura por hospital', [
      ['Jurisdicción', 'Municipio', 'Hospital', 'CLUES', 'Claves evaluables', 'Cubiertas', 'Parciales', '% Claves abastecidas', 'Cobertura por cantidad %'],
      ...this.hospitales().map(h => [h.jurisdiccion, h.municipio, h.nombre, h.clues, h.evaluables, h.cubiertas, h.parciales, h.porClaves === null ? 'N/D' : Number(h.porClaves.toFixed(2)), h.porCantidad === null ? 'N/D' : Number(h.porCantidad.toFixed(2))]),
    ]);

    const res = this.resumen();
    hoja('Resumen ejecutivo', [
      ['Ventana A: Solicitudes V2', r.ventanaSolicitudes.desde, r.ventanaSolicitudes.hasta],
      ['Ventana B: Abastecimiento (SAS + Citas)', r.ventanaSalidas.desde, r.ventanaSalidas.hasta],
      ['Zonas SAS seleccionadas', zonasTxt],
      ['Fecha de corte', r.corte],
      ['Solicitado V2', res.solicitado],
      ['Fuente SAS (salidas)', res.surtidoSas],
      ['Fuente Citas (recepciones)', res.recibidoCita],
      ['Total estimado (SAS + Citas)', res.surtidoTotal],
      ['Pendiente estimado', res.pendiente],
      ['Cobertura estimada %', res.cobertura === null ? 'N/D' : Number(res.cobertura.toFixed(2))],
      ['Metodología', notaCitas],
    ]);

    x.writeFile(libro, `Surtimiento-Segundo-Nivel-A_${r.ventanaSolicitudes.desde}_a_${r.ventanaSolicitudes.hasta}-B_${r.ventanaSalidas.desde}_a_${r.ventanaSalidas.hasta}.xlsx`);
  }
}

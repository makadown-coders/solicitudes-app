import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import * as XLSX from 'xlsx';
import { ConcentradoSegundoNivelV2Response } from '../../../models/ConcentradoSegundoNivelV2Models';
import { ConcentradoSegundoNivelV2Service } from '../../../services/concentrado-segundo-nivel-v2.service';

function obtenerHoyTijuana(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Tijuana',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function restarDiasIso(iso: string, dias: number): string {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - dias);
  return d.toISOString().slice(0, 10);
}

function restarUnMesCalendario(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const ty = m === 1 ? y - 1 : y;
  const tm = m === 1 ? 12 : m - 1;
  const maxD = new Date(Date.UTC(ty, tm, 0)).getUTCDate();
  return `${String(ty).padStart(4, '0')}-${String(tm).padStart(2, '0')}-${String(Math.min(d, maxD)).padStart(2, '0')}`;
}

function sumarDiasIso(iso: string, dias: number): string {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

const HOY_INICIAL = obtenerHoyTijuana();
const VACIO: ConcentradoSegundoNivelV2Response = {
  mode: 'concentrado-segundo-nivel-v2',
  window: { desde: restarDiasIso(HOY_INICIAL, 29), hasta: HOY_INICIAL, dias: 30, zonaHoraria: 'America/Tijuana' },
  page: 1,
  pageSize: 10,
  total: 0,
  resumen: { hospitales: 0, solicitudes: 0, clavesDistintas: 0, piezas: 0 },
  filtrosDisponibles: { jurisdicciones: [], municipios: [], tiposInsumo: [] },
  data: [],
};

@Component({
  selector: 'app-concentrado-segundo-nivel',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './concentrado-segundo-nivel.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ConcentradoSegundoNivelComponent implements OnInit {
  private readonly service = inject(ConcentradoSegundoNivelV2Service);
  readonly hoyTijuana = obtenerHoyTijuana();
  readonly desde = signal(restarDiasIso(this.hoyTijuana, 29));
  readonly hasta = signal(this.hoyTijuana);
  readonly jurisdiccion = signal('');
  readonly municipio = signal('');
  readonly clues = signal('');
  readonly search = signal('');
  readonly clave = signal('');
  readonly tipoInsumo = signal('');
  readonly page = signal(1);
  readonly pageSize = 10;

  readonly resultado = signal<ConcentradoSegundoNivelV2Response>(VACIO);
  readonly loading = signal(false);
  readonly exporting = signal(false);
  readonly exportingMatriz = signal(false);
  readonly modalMatrizAbierto = signal(false);
  readonly desdeMatriz = signal('');
  readonly hastaMatriz = signal('');
  readonly minDesdeMatriz = computed(() => restarUnMesCalendario(this.hoyTijuana));
  readonly minHastaMatriz = computed(() => {
    const base = this.desdeMatriz() ? sumarDiasIso(this.desdeMatriz(), 1) : sumarDiasIso(this.minDesdeMatriz(), 1);
    return base > this.hoyTijuana ? this.hoyTijuana : base;
  });
  readonly errorRangoMatriz = computed(() => this.validarRangoMatriz(this.desdeMatriz(), this.hastaMatriz()));
  readonly rangoMatrizValido = computed(() => !this.errorRangoMatriz());
  readonly error = signal('');
  readonly totalPaginas = computed(() => Math.max(1, Math.ceil(this.resultado().total / this.pageSize)));

  ngOnInit(): void {
    void this.cargar(true);
  }

  async cargar(reiniciar = false): Promise<void> {
    if (reiniciar) this.page.set(1);
    const d = this.desde().trim();
    const h = this.hasta().trim();
    if (!d || !h || d > h) {
      this.error.set('Selecciona un intervalo válido donde Desde sea anterior o igual a Hasta.');
      return;
    }
    if (h > this.hoyTijuana) {
      this.error.set(`No se permiten fechas posteriores a hoy (${this.hoyTijuana}).`);
      return;
    }
    this.loading.set(true);
    this.error.set('');
    try {
      this.resultado.set(await this.service.consultar(this.filtros(true)));
    } catch (e: any) {
      this.error.set(e?.error?.detail || 'No fue posible consultar el Concentrado de Segundo Nivel.');
    } finally {
      this.loading.set(false);
    }
  }

  limpiarFiltros(): void {
    this.desde.set(restarDiasIso(this.hoyTijuana, 29));
    this.hasta.set(this.hoyTijuana);
    this.jurisdiccion.set('');
    this.municipio.set('');
    this.clues.set('');
    this.search.set('');
    this.clave.set('');
    this.tipoInsumo.set('');
    void this.cargar(true);
  }

  irPagina(delta: number): void {
    const next = this.page() + delta;
    if (next < 1 || next > this.totalPaginas()) return;
    this.page.set(next);
    void this.cargar(false);
  }

  async exportarExcel(): Promise<void> {
    if (this.exporting()) return;
    this.exporting.set(true);
    this.error.set('');
    try {
      const out = await this.service.exportar(this.filtros(false));
      const workbook = XLSX.utils.book_new();
      const resumen = XLSX.utils.aoa_to_sheet([
        ['Concentrado de Segundo Nivel — Solicitudes V2'],
        ['Intervalo consultado', `${out.window.desde} al ${out.window.hasta} (${out.window.dias} días, ${out.window.zonaHoraria})`],
        ['Jurisdicción', this.jurisdiccion() || 'Todas'],
        ['Municipio', this.municipio() || 'Todos'],
        ['CLUES', this.clues().trim() || 'Todas'],
        ['Clave CNIS', this.clave().trim() || 'Todas'],
        ['Tipo de insumo', this.tipoInsumo() || 'Todos'],
        ['Búsqueda', this.search().trim() || 'Sin filtro'],
        [],
        ['Hospitales con solicitudes', out.resumen.hospitales],
        ['Solicitudes V2 registradas', out.resumen.solicitudes],
        ['Claves CNIS distintas', out.resumen.clavesDistintas],
        ['Cantidad total solicitada (unidades heterogéneas)', out.resumen.piezas],
        [],
        ['Nota metodológica', 'Fuente exclusiva Solicitudes V2. No incluye sistema legado ni CPM. No acredita autorización ni surtimiento.'],
      ]);
      resumen['!cols'] = [{ wch: 44 }, { wch: 90 }];
      XLSX.utils.book_append_sheet(workbook, resumen, 'Resumen');

      const detalle = XLSX.utils.json_to_sheet(out.data.map(item => ({
        Jurisdicción: item.jurisdiccion,
        Municipio: item.municipio,
        Hospital: item.unidad,
        CLUES: item.cluesimb,
        'Clave CNIS': item.clave,
        Descripción: item.descripcion ?? '',
        Presentación: item.presentacion ?? '',
        'Tipo de insumo': item.tipoInsumo,
        'Solicitudes contribuyentes': item.solicitudes,
        'Cantidad solicitada': item.piezas,
        'Primera solicitud': item.primeraSolicitud,
        'Última solicitud': item.ultimaSolicitud,
      })));
      XLSX.utils.book_append_sheet(workbook, detalle, 'Concentrado');

      XLSX.writeFile(workbook, `concentrado_segundo_nivel_v2_${out.window.desde}_a_${out.window.hasta}.xlsx`);
      if (out.truncated) {
        this.error.set('El Excel alcanzó el límite de 50,000 renglones. Aplica filtros para exportar el resto.');
      }
    } catch {
      this.error.set('No fue posible generar el Excel del Concentrado de Segundo Nivel.');
    } finally {
      this.exporting.set(false);
    }
  }

  abrirModalMatriz(): void {
    if (this.exportingMatriz()) return;
    this.desdeMatriz.set(restarDiasIso(this.hoyTijuana, 14));
    this.hastaMatriz.set(this.hoyTijuana);
    this.modalMatrizAbierto.set(true);
  }

  cerrarModalMatriz(): void {
    if (this.exportingMatriz()) return;
    this.modalMatrizAbierto.set(false);
  }

  async confirmarMatriz(): Promise<void> {
    if (this.exportingMatriz()) return;
    const d = this.desdeMatriz().trim();
    const h = this.hastaMatriz().trim();
    if (this.validarRangoMatriz(d, h)) return;
    this.modalMatrizAbierto.set(false);
    await this.exportarMatrizDistribucion(d, h);
  }

  private validarRangoMatriz(desde: string, hasta: string): string {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(desde) || !/^\d{4}-\d{2}-\d{2}$/.test(hasta)) {
      return 'Selecciona fechas válidas en Desde y Hasta.';
    }
    const minDesde = restarUnMesCalendario(this.hoyTijuana);
    if (desde < minDesde) return `La fecha Desde no puede ser anterior al ${minDesde}.`;
    if (desde > this.hoyTijuana || hasta > this.hoyTijuana) return `No se permiten fechas posteriores a hoy (${this.hoyTijuana}).`;
    if (desde >= hasta) return 'La fecha Desde debe ser anterior a Hasta.';
    return '';
  }

  private async exportarMatrizDistribucion(desde: string, hasta: string): Promise<void> {
    if (this.exportingMatriz()) return;
    this.exportingMatriz.set(true);
    this.error.set('');
    try {
      const blob = await this.service.descargarMatrizDistribucion(desde, hasta);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `matriz_distribucion_hospitalaria_${desde}_a_${hasta}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      this.error.set(e?.error?.detail || 'No fue posible generar la matriz de distribución hospitalaria.');
    } finally {
      this.exportingMatriz.set(false);
    }
  }

  private filtros(paginar: boolean) {
    return {
      desde: this.desde().trim(),
      hasta: this.hasta().trim(),
      jurisdiccion: this.jurisdiccion().trim(),
      municipio: this.municipio().trim(),
      clues: this.clues().trim(),
      search: this.search().trim(),
      clave: this.clave().trim(),
      tipoInsumo: this.tipoInsumo().trim(),
      page: paginar ? this.page() : 1,
      pageSize: paginar ? this.pageSize : undefined,
    };
  }
}

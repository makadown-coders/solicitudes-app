import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  OnDestroy,
  OnInit,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RhAsistenciaCalendarService } from '../asistencia/rh-asistencia-calendar.service';
import {
  esFechaSolicitada,
  resolverFirmasJustificacion,
  RhJustificacionVacacionesXlsxService,
} from './rh-justificacion-vacaciones-xlsx.service';
import {
  AlertCircle,
  Calendar,
  Loader2,
  LucideAngularModule,
  RefreshCw,
} from 'lucide-angular';
import {
  RhService,
  RhFirmantesVacacionesResponse,
  RhMiContextoAdscripcionPropia,
  RhRolFirmanteVacaciones,
  RhVacacionFechaDto,
  RhVacacionKardexResponse,
  RhVacacionPeriodoDto,
} from '../../../services/rh.service';
import {
  formatFechaVacacionCortaEs,
  formatFechaVacacionLargaEs,
  getFechaLocalBajaCaliforniaIso,
  selectPeriodoVigentePorFecha,
  sortFechasVacacionCronologico,
} from './rh-vacaciones-fecha.utils';

const motivosFirmantes: Record<string, string> = {
  VERSION_NO_INEQUIVOCA: 'No hay una versión vigente inequívoca del organigrama.',
  NIVEL_INVALIDO: 'El nivel estructural requiere revisión.',
  SIN_OCUPACION: 'Falta una ocupación estructural confirmada.',
  OCUPACION_AMBIGUA: 'Hay más de una ocupación estructural.',
  PUESTO_INACTIVO: 'El puesto estructural está inactivo.',
  CARGO_ESTRUCTURAL_FALTANTE: 'Falta el cargo estructural.',
  RAIZ_NO_ENCONTRADA: 'No se encontró el puesto activo de la jefatura máxima.',
  RAIZ_AMBIGUA: 'Hay más de un puesto raíz activo.',
  RAIZ_VACANTE: 'El puesto de la jefatura máxima está vacante.',
  RAIZ_SIN_ASIGNAR: 'El puesto de la jefatura máxima sigue sin asignar.',
  JEFATURA_PENDIENTE: 'La jefatura aún está pendiente de confirmar.',
  SIN_JEFE_ASIGNADO: 'RH registró que no hay jefe directo asignado.',
  PERSONA_REPETIDA: 'La cadena de jefaturas repite a una persona.',
  PERSONA_NO_EXISTE: 'No se encontró la persona en el directorio institucional.',
  PERSONA_INACTIVA: 'La persona figura como inactiva.',
  SIN_ADSCRIPCION_VIGENTE_177: 'Falta una adscripción vigente en Coordinación Estatal.',
  ADSCRIPCION_AMBIGUA_177: 'Hay más de una adscripción vigente en Coordinación Estatal.',
  NOMBRE_FALTANTE: 'Falta el nombre institucional.',
};

@Component({
  selector: 'app-rh-mis-vacaciones',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './rh-mis-vacaciones.component.html',
})
export class RhMisVacacionesComponent implements OnInit, OnDestroy {
  private readonly rhService = inject(RhService);
  private readonly justificacion = inject(RhJustificacionVacacionesXlsxService);
  private readonly calendarioAsistencia = inject(RhAsistenciaCalendarService);
  readonly adscripciones = input<readonly RhMiContextoAdscripcionPropia[]>([]);
  readonly firmantes = signal<RhFirmantesVacacionesResponse | null>(null);
  readonly loadingFirmantes = signal(false);
  readonly errorFirmantes = signal(false);
  private readonly accesoFirmantesRechazado = signal(false);
  private destruido = false;
  readonly adscripcionCoordinacion = computed(() => {
    const candidatas = this.adscripciones().filter(ads => ads.unidad_medica_id === 177 && ads.activo && ads.es_vigente);
    return candidatas.length === 1 ? candidatas[0] : null;
  });
  readonly mostrarFirmantes = computed(() => !this.accesoFirmantesRechazado() && !!this.adscripcionCoordinacion());
  readonly jornadaOrdinaria = computed(() =>
    this.adscripcionCoordinacion()?.jornada?.trim().replace(/\s+/g, ' ').toUpperCase() === 'LUNES A VIERNES');
  readonly mesCalendario = signal(getFechaLocalBajaCaliforniaIso().slice(0, 7));
  readonly diasSemana = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
  readonly calendario = computed(() => {
    const mes = this.mesCalendario();
    const [anio, numeroMes] = mes.split('-').map(Number);
    // UTC se usa únicamente para aritmética de calendario. La selección sigue siendo YYYY-MM-DD.
    const primero = new Date(Date.UTC(anio, numeroMes - 1, 1));
    const inicio = (primero.getUTCDay() + 6) % 7;
    const total = new Date(Date.UTC(anio, numeroMes, 0)).getUTCDate();
    const titulo = new Intl.DateTimeFormat('es-MX', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(primero);
    const celdas = Array.from({ length: inicio + total }, (_, i) => {
      const dia = i - inicio + 1;
      return dia < 1 ? null : { dia, fecha: `${mes}-${String(dia).padStart(2, '0')}` };
    });
    return { titulo, celdas };
  });
  readonly diasSolicitados = signal<number | null>(null);
  readonly fechasSolicitadas = signal<string[]>([]);
  readonly descargandoJustificacion = signal(false);
  readonly errorJustificacion = signal('');
  readonly periodoJustificacion = computed(() => {
    const periodo = this.kardex()?.periodo;
    return !this.loading() && !this.error() && periodo?.id === this.selectedPeriodoId() ? periodo : null;
  });
  readonly firmasJustificacion = computed(() => resolverFirmasJustificacion(this.firmantes()));
  readonly saldoJustificacion = computed(() =>
    this.periodoJustificacion() ? this.kardex()?.resumen.saldo_administrativo ?? null : null);
  readonly cantidadValida = computed(() => {
    const dias = this.diasSolicitados();
    const saldo = this.saldoJustificacion();
    return dias !== null && Number.isInteger(dias) && dias > 0 && saldo !== null && dias <= saldo;
  });
  readonly diferenciaFechas = computed(() => (this.diasSolicitados() ?? 0) - this.fechasSolicitadas().length);
  readonly fechasRegistradas = computed(() => new Set(
    (this.periodoJustificacion() ? this.kardex()?.movimientos ?? [] : [])
      .filter(movimiento => movimiento.estado === 'REGISTRADO')
      .flatMap(movimiento => movimiento.fechas.filter(fecha => fecha.activo && fecha.computable).map(fecha => fecha.fecha))
  ));
  readonly hayFechasRegistradasEnSeleccion = computed(() =>
    this.fechasSolicitadas().some(fecha => this.fechasRegistradas().has(fecha)));
  readonly diasInhabiles = computed(() => {
    const dias = new Map<string, { tipo: 'festivo' | 'fin de semana'; motivo: string }>();
    if (!this.jornadaOrdinaria()) return dias;

    const meses = new Set([this.mesCalendario(), ...this.fechasSolicitadas().map(fecha => fecha.slice(0, 7))]);
    for (const mes of meses) {
      const [anio, numeroMes] = mes.split('-').map(Number);
      const calendario = this.calendarioAsistencia.buildMonthCalendar(anio, numeroMes);
      for (const dia of calendario.days) {
        const fecha = `${mes}-${String(dia.day).padStart(2, '0')}`;
        if (calendario.hasConfirmedInstitutionalCalendar && dia.holidayName) {
          dias.set(fecha, { tipo: 'festivo', motivo: `Festivo institucional · ${dia.holidayName}` });
        } else if (dia.isWeekend) {
          dias.set(fecha, { tipo: 'fin de semana', motivo: 'Fin de semana' });
        }
      }
    }
    return dias;
  });
  readonly fechasInhabilesEnSeleccion = computed(() =>
    this.fechasSolicitadas().filter(fecha => this.diasInhabiles().has(fecha)));
  readonly rolesFirmantes: Record<RhRolFirmanteVacaciones, string> = {
    SOLICITANTE: 'Solicitante',
    JEFE_DIRECTO: 'Jefe directo',
    JEFE_MAXIMO: 'Jefe máximo',
    SEGUNDO_SUPERIOR: 'Segundo superior',
  };

  readonly icons = {
    calendar: Calendar,
    loader: Loader2,
    alert: AlertCircle,
    refresh: RefreshCw,
  };

  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly periodos = signal<RhVacacionPeriodoDto[]>([]);
  readonly selectedAnio = signal<number | null>(null);
  readonly selectedPeriodoId = signal<number | null>(null);
  readonly kardex = signal<RhVacacionKardexResponse | null>(null);

  private requestSeq = 0;

  readonly availableYears = computed<number[]>(() => {
    const years = new Set<number>();
    for (const p of this.periodos()) {
      years.add(p.anio);
    }
    return Array.from(years).sort((a, b) => b - a);
  });

  readonly periodosForYear = computed<RhVacacionPeriodoDto[]>(() => {
    const anio = this.selectedAnio();
    if (anio === null) {
      return this.periodos();
    }
    return this.periodos().filter((p) => p.anio === anio);
  });

  ngOnInit(): void {
    void this.cargar();
  }

  ngOnDestroy(): void {
    this.destruido = true;
    this.requestSeq += 1;
  }

  alAlternarFirmantes(abierta: boolean): void {
    if (abierta && !this.firmantes() && !this.errorFirmantes()) void this.cargarFirmantes();
  }

  async cargarFirmantes(): Promise<void> {
    if (!this.mostrarFirmantes() || this.loadingFirmantes()) return;
    this.loadingFirmantes.set(true);
    this.errorFirmantes.set(false);
    try {
      const datos = await this.rhService.obtenerMisFirmantesVacacionesRh();
      if (!this.destruido && this.mostrarFirmantes()) this.firmantes.set(datos);
    } catch (err) {
      if (this.destruido) return;
      this.firmantes.set(null);
      if (err instanceof HttpErrorResponse && err.status === 403) {
        this.accesoFirmantesRechazado.set(true);
      } else {
        this.errorFirmantes.set(true);
      }
    } finally {
      if (!this.destruido) this.loadingFirmantes.set(false);
    }
  }

  motivoFirmante(codigo: string): string {
    return Object.prototype.hasOwnProperty.call(motivosFirmantes, codigo)
      ? motivosFirmantes[codigo] : 'La información de este firmante requiere revisión de RH.';
  }

  cambiarMesCalendario(delta: -1 | 1): void {
    const [anio, mes] = this.mesCalendario().split('-').map(Number);
    const destino = new Date(Date.UTC(anio, mes - 1 + delta, 1));
    this.mesCalendario.set(`${destino.getUTCFullYear()}-${String(destino.getUTCMonth() + 1).padStart(2, '0')}`);
  }

  puedeElegirFecha(fecha: string): boolean {
    return !this.descargandoJustificacion() && (this.fechasSolicitadas().includes(fecha) ||
      (this.cantidadValida() && this.diferenciaFechas() > 0 &&
        !this.fechasRegistradas().has(fecha) && !this.diasInhabiles().has(fecha)));
  }

  alternarFechaSolicitada(fecha: string): void {
    if (!esFechaSolicitada(fecha) || fecha.slice(0, 7) !== this.mesCalendario() || !this.puedeElegirFecha(fecha)) return;
    if (this.fechasSolicitadas().includes(fecha)) {
      this.quitarFechaSolicitada(fecha);
    } else {
      this.fechasSolicitadas.update(fechas => [...fechas, fecha].sort());
    }
  }

  quitarFechaSolicitada(fecha: string): void {
    this.fechasSolicitadas.update(fechas => fechas.filter(item => item !== fecha));
  }

  async descargarJustificacion(): Promise<void> {
    const adscripcion = this.adscripcionCoordinacion();
    const periodo = this.periodoJustificacion();
    const firmantes = this.firmantes();
    const fechas = this.fechasSolicitadas();
    const dias = this.diasSolicitados();
    if (!this.mostrarFirmantes() || !adscripcion || !periodo || !firmantes ||
        !this.firmasJustificacion() || !this.cantidadValida() || dias === null ||
        fechas.length !== dias || this.hayFechasRegistradasEnSeleccion() ||
        this.fechasInhabilesEnSeleccion().length || this.descargandoJustificacion()) return;

    const secuencia = this.requestSeq;
    this.descargandoJustificacion.set(true);
    this.errorJustificacion.set('');
    try {
      const actual = (await this.rhService.obtenerMisVacacionesRh(periodo.id)).kardex;
      if (this.destruido || secuencia !== this.requestSeq || this.selectedPeriodoId() !== periodo.id ||
          !this.mostrarFirmantes() || this.diasSolicitados() !== dias || this.fechasSolicitadas() !== fechas) return;
      if (!actual || actual.periodo.id !== periodo.id) {
        this.errorJustificacion.set('No se pudo confirmar el saldo del periodo seleccionado. Intenta de nuevo.');
        return;
      }
      this.kardex.set(actual);
      const saldo = this.saldoJustificacion();
      if (saldo === null || dias > saldo || this.hayFechasRegistradasEnSeleccion() ||
          this.fechasInhabilesEnSeleccion().length) return;
      await this.justificacion.descargar({
        firmantes, periodo: actual.periodo.nombre, fechas, diasSolicitados: dias, saldoAdministrativo: saldo,
        horario: adscripcion.horario, unidad: adscripcion.unidad.nombre,
      });
    } catch {
      this.errorJustificacion.set('No se pudo verificar el saldo o generar la justificación. Intenta de nuevo.');
    } finally {
      this.descargandoJustificacion.set(false);
    }
  }

  async cargar(periodoId?: number | null): Promise<void> {
    const seq = ++this.requestSeq;
    this.loading.set(true);
    this.error.set(null);

    try {
      const res = await this.rhService.obtenerMisVacacionesRh(periodoId ?? this.selectedPeriodoId());
      if (seq !== this.requestSeq) {
        return;
      }
      const list = Array.isArray(res?.periodos) ? res.periodos : [];
      this.periodos.set(list);

      const explicitPeriodoId = periodoId ?? this.selectedPeriodoId();
      if (explicitPeriodoId === null && list.length > 0) {
        const { periodo: vigente } = selectPeriodoVigentePorFecha(list);
        if (vigente && res?.kardex?.periodo?.id !== vigente.id) {
          this.selectedAnio.set(vigente.anio);
          this.selectedPeriodoId.set(vigente.id);
          const resVigente = await this.rhService.obtenerMisVacacionesRh(vigente.id);
          if (seq !== this.requestSeq) {
            return;
          }
          this.kardex.set(resVigente?.kardex ?? null);
          return;
        }
      }

      this.kardex.set(res?.kardex ?? null);

      const resolvedPeriodo = res?.kardex?.periodo ?? selectPeriodoVigentePorFecha(list).periodo ?? list[0] ?? null;
      if (resolvedPeriodo) {
        this.selectedAnio.set(resolvedPeriodo.anio);
        this.selectedPeriodoId.set(resolvedPeriodo.id);
      } else {
        this.selectedAnio.set(null);
        this.selectedPeriodoId.set(null);
      }
    } catch (err) {
      if (seq !== this.requestSeq) {
        return;
      }
      if (err instanceof HttpErrorResponse) {
        const msg =
          (err.error && typeof err.error === 'object' && typeof err.error.error === 'string'
            ? err.error.error
            : null) ?? 'No se pudo consultar tu información vacacional.';
        this.error.set(msg);
      } else {
        this.error.set('No se pudo consultar tu información vacacional.');
      }
    } finally {
      if (seq === this.requestSeq) {
        this.loading.set(false);
      }
    }
  }

  onAnioChange(rawAnio: number | string): void {
    const anio = Number(rawAnio);
    if (!Number.isFinite(anio)) {
      return;
    }
    this.selectedAnio.set(anio);
    const matching = this.periodos().filter((p) => p.anio === anio);
    if (matching.length > 0) {
      this.selectedPeriodoId.set(matching[0].id);
      void this.cargar(matching[0].id);
    }
  }

  onPeriodoChange(rawPeriodoId: number | string): void {
    const pid = Number(rawPeriodoId);
    if (!Number.isFinite(pid)) {
      return;
    }
    this.selectedPeriodoId.set(pid);
    void this.cargar(pid);
  }

  getBolsaEstadoLabel(estado: string): string {
    switch (estado) {
      case 'INEXISTENTE':
        return 'Bolsa no configurada';
      case 'PROVISIONAL':
        return 'Provisional';
      case 'CONFIRMADA':
        return 'Confirmada';
      case 'AJUSTADA':
        return 'Ajustada';
      default:
        return estado;
    }
  }

  formatFechaLarga(iso: string): string {
    return formatFechaVacacionLargaEs(iso);
  }

  formatFechaCorta(iso: string): string {
    return formatFechaVacacionCortaEs(iso);
  }

  getFechasOrdenadas(fechas: readonly RhVacacionFechaDto[]): RhVacacionFechaDto[] {
    return sortFechasVacacionCronologico(fechas);
  }

  isExcepcionFueraPeriodo(observaciones: string | null): boolean {
    return Boolean(observaciones && observaciones.includes('[EXCEPCIÓN FUERA DE PERIODO]'));
  }
}

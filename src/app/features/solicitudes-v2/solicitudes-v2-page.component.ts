import { HttpErrorResponse } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import { CommonModule } from '@angular/common';
import { Component, ElementRef, HostListener, OnInit, QueryList, ViewChildren, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { catchError, concatMap, defaultIfEmpty, firstValueFrom, forkJoin, from, map, mergeMap, of, toArray } from 'rxjs';
import type { Unidadv2 } from '../../models/articulo-solicitud';
import type { UniversoUnidad } from '../../models/universos-abasto.model';
import { UnidadesService } from '../../services/unidades.service';
import { FeatureFlagsService } from '../../services/feature-flags.service';
import { UniversosAbastoService } from '../../services/universos-abasto.service';
import { ContenidoRegistroV2, EstadoCatalogoFiltro, SolicitudV2AnalisisOperativo, SolicitudV2ClaveInstitucional, SolicitudV2Contexto, SolicitudV2Renglon, SolicitudV2ResultadoRegistro, VistaSolicitudV2 } from './solicitudes-v2.model';
import { SolicitudesV2ExcelService } from './solicitudes-v2-excel.service';
import { MAX_CLAVES_VERIFICACION_V2, SolicitudesV2OperativoService } from './solicitudes-v2-operativo.service';
import { SolicitudesV2PresentacionComponent } from './solicitudes-v2-presentacion.component';
import { SolicitudesV2AyudaComponent } from './solicitudes-v2-ayuda.component';
import { FilaVistaPreviaV2, clavesCandidatasSugerencia, leerPrecargaV2, variantesAlternas040 } from './solicitudes-v2-precarga';

type OperacionPreparadaV2 = Readonly<{ operacionId: string; contenido: string }>;

type DatosRenglonGuardado = Omit<SolicitudV2Renglon, 'clave' | 'claveNormalizada' | 'cantidad'>;

type BorradorSolicitudV2 = {
  version: 1;
  operacion?: OperacionPreparadaV2;
  registroPendiente?: boolean;
  registroConfirmado?: SolicitudV2ResultadoRegistro;
  unidadId: number;
  cluesimb?: string;
  nombreUnidad?: string;
  iniciado?: boolean;
  periodo: string;
  responsableCaptura: string;
  solicitud: Array<{ claveNormalizada: string; cantidad: number | null; excepcion?: boolean; datos?: DatosRenglonGuardado }>;
  seleccionCatalogo: string[];
  vista: VistaSolicitudV2;
  busqueda: string;
  tipoInsumo: string;
  estadoCatalogo: EstadoCatalogoFiltro;
  pagina: number;
};

@Component({
  selector: 'app-solicitudes-v2-page',
  standalone: true,
  imports: [CommonModule, FormsModule, SolicitudesV2PresentacionComponent, SolicitudesV2AyudaComponent],
  templateUrl: './solicitudes-v2-page.component.html',
  styleUrl: './solicitudes-v2-page.component.css',
})
export class SolicitudesV2PageComponent implements OnInit {
  private readonly featureFlagsApi = inject(FeatureFlagsService);
  private readonly universosApi = inject(UniversosAbastoService);
  private readonly unidadesApi = inject(UnidadesService);
  private readonly operativoApi = inject(SolicitudesV2OperativoService);
  private readonly excel = new SolicitudesV2ExcelService();
  private readonly pageSize = 100;
  private readonly borradorKey = 'solicitudes-v2:borrador:2027:v1';
  private consultaIdentificacion?: Promise<[Unidadv2[], UniversoUnidad[]]>;
  private readonly unidadesElegibles = signal<Array<{ unidad: UniversoUnidad; cluesSsa: string }> | null>(null);
  readonly busquedaUnidad = signal('');
  readonly selectorUnidadAbierto = signal(false);
  readonly opcionUnidadActiva = signal(-1);
  readonly cargandoSelectorUnidad = signal(false);
  readonly coincidenciasUnidad = computed(() => {
    const termino = this.normalizarTexto(this.busquedaUnidad());
    if (termino.length < 2 || this.contextoValido()) return [];
    return (this.unidadesElegibles() ?? []).filter(({ unidad, cluesSsa }) =>
      this.normalizarTexto(`${unidad.nombre} ${unidad.cluesimb} ${cluesSsa}`).includes(termino),
    ).slice(0, 10);
  });
  readonly cluesCapturada = signal('');

  @ViewChildren('cantidadInput') private cantidadInputs!: QueryList<ElementRef<HTMLInputElement>>;

  readonly contexto = signal<SolicitudV2Contexto>({
    unidad: null,
    periodo: '',
    tipoPedido: 'Ordinario',
    responsableCaptura: '',
  });
  readonly renglones = signal<SolicitudV2Renglon[]>([]);
  readonly miSolicitud = signal<SolicitudV2Renglon[]>([]);
  readonly seleccionCatalogo = signal<Set<string>>(new Set());
  readonly vista = signal<VistaSolicitudV2>('CATALOGO');
  readonly periodoRevision = signal<{ estado: 'cargando' | 'error' } | { estado: 'disponible'; periodo: string }>({ estado: 'cargando' });
  private readonly operacionPreparada = signal<OperacionPreparadaV2 | null>(null);
  readonly registroPendiente = signal(false);
  readonly puedeLimpiarCaptura = computed(() => this.universoCargado()
    && !this.cargandoUniverso() && !this.confirmandoSolicitud() && !this.simulandoEnvio()
    && !this.generandoExcelInstitucional() && !this.descargandoExcel() && !this.descargandoExcelInterno()
    && (this.miSolicitud().length > 0 || this.seleccionCatalogo().size > 0 || !!this.registroConfirmado()));
  private readonly verificacionRegistro = signal<{ contenido: string; errores: string[] } | null>(null);
  private readonly errorPreparacion = signal('');
  readonly cargandoUnidades = signal(false);
  readonly cargandoUniverso = signal(false);
  readonly universoCargado = signal(false);
  readonly restaurandoSesion = signal(false);
  readonly avisoRestauracion = signal('');
  private readonly catalogoDiferido = signal(false);
  readonly errorUnidades = signal('');
  readonly errorUniverso = signal('');
  readonly cambiosSinGuardar = signal(false);
  readonly descargandoExcel = signal(false);
  readonly descargandoExcelInterno = signal(false);
  readonly simulandoEnvio = signal(false);
  readonly simulacionCompletada = signal(false);
  readonly analisisOperativo = signal<SolicitudV2AnalisisOperativo | null>(null);
  readonly errorExcel = signal('');
  readonly enProduccion = environment.production;
  readonly confirmandoSolicitud = signal(false);
  readonly segundosProcesando = signal(0);
  private temporizadorProceso: ReturnType<typeof setInterval> | null = null;
  readonly mensajeProgresoEnvio = computed(() => {
    if (!this.enProduccion) return 'Generando tu copia de prueba en Excel…';
    const s = this.segundosProcesando();
    if (s < 6) return 'Validando claves y registrando tu solicitud en el sistema…';
    if (s < 18) return 'Generando tu copia en Excel y el análisis operativo para Abasto…';
    if (s < 35) return 'Enviando la copia institucional al equipo de Abasto…';
    return 'Casi listo, esperando confirmación final del servidor. Este proceso puede tardar alrededor de un minuto…';
  });
  readonly mensajeConfirmacion = signal('');
  readonly errorConfirmacion = signal('');
  readonly modalExitoAbierto = signal(false);
  readonly folioCopiado = signal(false);
  readonly errorDescargaHospital = signal('');
  private readonly archivoHospitalConfirmado = signal<SolicitudV2ResultadoRegistro['archivoHospital'] | null>(null);
  private readonly registroConfirmado = signal<SolicitudV2ResultadoRegistro | null>(null);
  readonly folioConfirmado = computed(() => this.registroConfirmado()?.folio ?? '');
  readonly puedeReintentarDescargaHospital = computed(() =>
    Boolean(this.errorDescargaHospital() && this.archivoHospitalConfirmado()?.contenidoBase64));
  readonly estadoEntregaAbasto = computed(() => {
    const estado = this.registroConfirmado()?.entrega?.estado;
    switch (estado) {
      case 'ACEPTADA_HTTP': return 'El servicio de envío de Abasto aceptó la copia. La recepción final aún no está confirmada.';
      case 'OMITIDA_REGISTRO_REUTILIZADO': return 'Se recuperó el folio. No se volvió a enviar la copia de Abasto.';
      case 'DESTINO_NO_CONFIGURADO': return 'El destino de Abasto no está configurado. El registro se confirmó sin enviar la copia.';
      case 'TIMEOUT':
      case 'INCIERTA': return 'No se pudo confirmar el resultado del envío de la copia de Abasto. No se reintentó automáticamente.';
      case undefined: return '';
      default: return 'La copia de Abasto no se pudo enviar. El registro y su folio se conservaron.';
    }
  });
  readonly puedeConfirmarSolicitud = computed(() => {
    const payload = this.payloadRegistro();
    return !!payload && this.vista() === 'REVISION' && !this.confirmandoSolicitud()
      && !this.generandoExcelInstitucional()
      && (!this.enProduccion || (this.recepcionHabilitada() && !this.registroConfirmado()));
  });
  readonly generandoExcelInstitucional = signal(false);
  readonly errorExcelInstitucional = signal('');
  readonly mostrarClaveExterna = signal(false);
  readonly claveExterna = signal('');
  readonly buscandoClaveExterna = signal(false);
  readonly resultadoClaveExterna = signal<SolicitudV2ClaveInstitucional | null>(null);
  readonly mensajeClaveExterna = signal('');
  private secuenciaClaveExterna = 0;
  private secuenciaPrecarga = 0;
  readonly mostrandoPrecarga = signal(false);
  readonly leyendoPrecarga = signal(false);
  readonly errorPrecarga = signal('');
  readonly avisoPrecarga = signal('');
  readonly vistaPreviaPrecarga = signal<FilaVistaPreviaV2[]>([]);
  readonly reemplazosPrecarga = signal<Set<string>>(new Set());

  readonly busqueda = signal('');
  readonly tipoInsumo = signal('');
  readonly estadoCatalogo = signal<EstadoCatalogoFiltro>('TODAS');
  readonly pagina = signal(1);

  readonly tiposInsumo = computed(() =>
    [...new Set(this.renglones().flatMap(row => row.tipoInsumo ? [row.tipoInsumo] : []))]
      .sort((a, b) => a.localeCompare(b, 'es')),
  );

  readonly renglonesFiltrados = computed(() => {
    const termino = this.normalizarTexto(this.busqueda());
    const tipo = this.tipoInsumo();
    const estado = this.estadoCatalogo();
    const agregadas = new Set(this.miSolicitud().map(row => row.claveNormalizada));

    return this.renglones().filter(row => {
      const coincideTexto = !termino || this.normalizarTexto(
        `${row.clave} ${row.descripcion ?? ''}`,
      ).includes(termino);
      const coincideTipo = !tipo || row.tipoInsumo === tipo;
      const coincideEstado = estado === 'TODAS'
        || (estado === 'DISPONIBLES' && !agregadas.has(row.claveNormalizada))
        || (estado === 'AGREGADAS' && agregadas.has(row.claveNormalizada));
      return coincideTexto && coincideTipo && coincideEstado;
    });
  });

  readonly totalPaginas = computed(() =>
    Math.max(1, Math.ceil(this.renglonesFiltrados().length / this.pageSize)),
  );

  readonly renglonesVisibles = computed(() => {
    const inicio = (this.pagina() - 1) * this.pageSize;
    return this.renglonesFiltrados().slice(inicio, inicio + this.pageSize);
  });

  readonly resumen = computed(() => {
    let pendientes = 0;
    let cero = 0;
    let positivas = 0;
    let piezas = 0;
    for (const row of this.miSolicitud()) {
      if (row.cantidad === null) pendientes++;
      else if (row.cantidad === 0) cero++;
      else {
        positivas++;
        piezas += row.cantidad;
      }
    }
    return {
      disponibles: this.catalogoDiferido() ? this.contexto().unidad?.totalClaves ?? 0 : this.renglones().length,
      seleccionadas: this.miSolicitud().length,
      pendientes,
      cero,
      positivas,
      piezas,
    };
  });

  readonly articulosExportables = computed(() =>
    this.miSolicitud().filter(row => !row.porRevisar && row.cantidad !== null
      && Number.isInteger(row.cantidad) && row.cantidad >= 0 && row.cantidad <= 99999),
  );
  readonly articulosAnalizables = computed(() =>
    this.articulosExportables().filter(row => !row.fueraUniverso && row.cantidad! > 0),
  );
  readonly resumenPrecarga = computed(() => {
    const filas = this.vistaPreviaPrecarga();
    const identificadas = new Map(filas.flatMap(f => f.renglon ? [[f.renglon.claveNormalizada, f.renglon] as const] : []));
    const fuera = [...identificadas.values()].filter(r => r.fueraUniverso).length;
    return {
      filas: filas.length, identificadas: identificadas.size, dentro: identificadas.size - fuera, fuera,
      porRevisar: filas.filter(f => !f.renglon).length,
      duplicadas: filas.filter(f => f.duplicada).length,
      invalidas: filas.filter(f => f.cantidad === null).length,
    };
  });
  readonly aplicablesPrecarga = computed(() => this.vistaPreviaPrecarga().filter(f =>
    f.renglon && !f.duplicada && f.cantidad !== null && (
      f.cantidadActual === undefined || this.reemplazosPrecarga().has(f.renglon.claveNormalizada)
    ),
  ));

  readonly claveExternaAgregada = computed(() => {
    const clave = this.resultadoClaveExterna()?.clave ?? this.claveExterna();
    return this.clavesAgregadas().has(this.normalizarClave(clave));
  });

  readonly clavesAgregadas = computed(() =>
    new Set(this.miSolicitud().map(row => row.claveNormalizada)),
  );

  readonly paginaCompletaSeleccionada = computed(() => {
    const visibles = this.renglonesVisibles();
    return visibles.length > 0 && visibles.every(row =>
      this.estaAgregada(row.claveNormalizada) || this.seleccionCatalogo().has(row.claveNormalizada),
    );
  });

  readonly contextoValido = computed(() => {
    const ctx = this.contexto();
    return !!ctx.unidad && ctx.unidad.cluesimb?.trim().toUpperCase() === this.cluesCapturada();
  });
  readonly recepcionHabilitada = signal(false);
  private readonly cluesInstitucional = computed(() =>
    this.contextoValido() ? this.contexto().unidad?.cluesimb?.trim().toUpperCase() : undefined,
  );

  readonly revisionRegistro = computed(() => {
    const unidadId = this.contexto().unidad?.id;
    const cluesimb = this.cluesInstitucional();
    const capturista = this.contexto().responsableCaptura.trim();
    const errores: string[] = [];
    const claves = new Set<string>();
    const articulos: Array<{ clave: string; cantidad: number }> = [];
    if (!unidadId || !Number.isInteger(unidadId) || unidadId > 2147483647 || unidadId < 1
      || !cluesimb || !/^[A-Z]{5}[0-9]{6}$/.test(cluesimb)) {
      errores.push('Verifica la identificación institucional del hospital.');
    }
    if (capturista.length > 255) errores.push('El nombre de capturista debe tener como máximo 255 caracteres.');
    for (const row of this.miSolicitud()) {
      const clave = this.normalizarClave(row.clave);
      const cantidad = row.cantidad;
      if (claves.has(clave)) errores.push(`La clave ${clave} está duplicada. Revisa Mi solicitud.`);
      claves.add(clave);
      if (row.porRevisar) errores.push(`La clave ${clave} requiere una ficha institucional sin ambigüedad.`);
      if (cantidad === 0) continue;
      if (cantidad === null) {
        errores.push(`Captura una cantidad para la clave ${clave} o quítala de Mi solicitud.`);
        continue;
      }
      if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > 99999) {
        errores.push(`La cantidad de ${clave} debe ser un entero entre 1 y 99,999.`);
      } else if (!/^[0-9]+(?:\.[0-9]+)*$/.test(clave) || clave.length > 50
        || /^080\.[0-9]{3}\.[0-9]{4}\.00$|^080[0-9]{7}00$/.test(clave)) {
        errores.push(`Revisa el formato de la clave ${clave}.`);
      } else if (!row.porRevisar) {
        articulos.push({ clave, cantidad });
      }
    }
    articulos.sort((a, b) => a.clave < b.clave ? -1 : a.clave > b.clave ? 1 : 0);
    const contenido: ContenidoRegistroV2 | null = errores.length || !unidadId || !cluesimb || !articulos.length
      ? null : { unidadId, cluesimb, ...(capturista ? { capturista } : {}), articulos };
    return { contenido, errores, firma: contenido ? JSON.stringify(contenido) : null };
  });

  readonly erroresRegistro = computed(() => {
    const { firma, errores } = this.revisionRegistro();
    const verificacion = this.verificacionRegistro();
    return [
      ...errores,
      ...(firma && verificacion?.contenido === firma ? verificacion.errores : []),
      ...(this.errorPreparacion() ? [this.errorPreparacion()] : []),
    ];
  });

  readonly payloadRegistro = computed(() => {
    const operacion = this.operacionPreparada();
    const verificacion = this.verificacionRegistro();
    if (!operacion || operacion.contenido !== this.revisionRegistro().firma
      || operacion.contenido !== verificacion?.contenido || verificacion.errores.length) return null;
    const contenido = JSON.parse(operacion.contenido) as ContenidoRegistroV2;
    const articulos = Object.freeze(contenido.articulos.map(articulo => Object.freeze(articulo)));
    return Object.freeze({ ...contenido, articulos, operacionId: operacion.operacionId });
  });

  constructor() {
    effect(onCleanup => {
      const clues = this.cluesInstitucional();
      this.recepcionHabilitada.set(false);
      if (!clues) return;
      const consulta = this.featureFlagsApi.consultarRecepcionSolicitudesV2(clues).subscribe({
        next: respuesta => this.recepcionHabilitada.set(
          respuesta?.ok === true && respuesta.flags?.['SEGUNDO_NIVEL_SOLICITUDES_V2_ENABLED'] === true,
        ),
        error: () => this.recepcionHabilitada.set(false),
      });
      onCleanup(() => consulta.unsubscribe());
    });
    effect(onCleanup => {
      this.periodoRevision.set({ estado: 'cargando' });
      if (!this.universoCargado() || this.vista() !== 'REVISION') return;
      const consulta = this.operativoApi.consultarPeriodoActual().subscribe({
        next: respuesta => this.periodoRevision.set(
          typeof respuesta?.periodo === 'string' && respuesta.periodo.trim()
            ? { estado: 'disponible', periodo: respuesta.periodo } : { estado: 'error' },
        ),
        error: () => this.periodoRevision.set({ estado: 'error' }),
      });
      onCleanup(() => consulta.unsubscribe());
    });
    effect(onCleanup => {
      if (!this.universoCargado() || this.vista() !== 'REVISION') return;
      const { contenido, firma } = this.revisionRegistro();
      this.verificacionRegistro.set(null);
      if (!contenido || !firma) return;

      const consulta = this.verificarRevisionPorLotes(contenido).subscribe(errores => {
        if (this.vista() === 'REVISION' && this.universoCargado() && this.revisionRegistro().firma === firma) {
          this.verificacionRegistro.set({ contenido: firma, errores });
        }
      });
      onCleanup(() => consulta.unsubscribe());
    });
    effect(() => {
      if (!this.universoCargado() || this.registroPendiente() || this.registroConfirmado()) return;
      const { firma } = this.revisionRegistro();
      const operacion = this.operacionPreparada();
      const verificacion = this.verificacionRegistro();
      this.errorPreparacion.set('');
      if (operacion && operacion.contenido !== firma) this.operacionPreparada.set(null);
      if (!firma || operacion?.contenido === firma || this.vista() !== 'REVISION'
        || verificacion?.contenido !== firma || verificacion.errores.length) return;
      try {
        this.operacionPreparada.set(Object.freeze({ operacionId: crypto.randomUUID(), contenido: firma }));
      } catch {
        this.errorPreparacion.set('No se pudo generar el identificador de operación en este navegador. Tu borrador se conserva.');
      }
    });
    effect(() => this.persistirSesion());
  }

  ngOnInit(): void {
    void this.restaurarSesion();
  }

  @HostListener('window:pagehide')
  persistirSesion(): void {
    const contexto = this.contexto();
    if (!contexto.unidad || !this.contextoValido() || this.restaurandoSesion()) return;
    if (this.universoCargado()) {
      this.guardarBorrador({
        contexto, operacion: this.operacionPreparada(), solicitud: this.miSolicitud(),
        seleccion: this.seleccionCatalogo(), vista: this.vista(), busqueda: this.busqueda(),
        tipoInsumo: this.tipoInsumo(), estadoCatalogo: this.estadoCatalogo(), pagina: this.pagina(),
      });
    } else {
      const previo = this.leerBorrador();
      if (previo && (previo.unidadId !== contexto.unidad.id || previo.iniciado !== false)) return;
      if (!previo && this.tieneBorradorLocal()) return;
      this.escribirBorrador({
        version: 1, unidadId: contexto.unidad.id, cluesimb: this.cluesCapturada(),
        nombreUnidad: contexto.unidad.nombre, iniciado: false,
        periodo: contexto.periodo, responsableCaptura: contexto.responsableCaptura,
        solicitud: [], seleccionCatalogo: [], vista: 'CATALOGO', busqueda: '',
        tipoInsumo: '', estadoCatalogo: 'TODAS', pagina: 1,
      });
    }
  }

  private tieneBorradorLocal(): boolean {
    try {
      return localStorage.getItem(this.borradorKey) !== null;
    } catch {
      return false;
    }
  }

  async restaurarSesion(): Promise<void> {
    if (this.restaurandoSesion() || this.universoCargado()) return;
    this.avisoRestauracion.set('');
    const borrador = this.leerBorrador();
    if (!borrador) {
      if (this.tieneBorradorLocal()) this.avisoRestauracion.set('El borrador local está incompleto o dañado. Se conservó en este navegador.');
      return;
    }
    this.restaurandoSesion.set(true);
    try {
      const [, unidades] = await this.consultarIdentificacion();
      const candidatas = unidades.filter(unidad => unidad.id === borrador.unidadId);
      const clues = this.normalizarClave(candidatas[0]?.cluesimb ?? '');
      if (candidatas.length !== 1 || !clues || (borrador.cluesimb && borrador.cluesimb !== clues)) {
        this.avisoRestauracion.set('La unidad del borrador ya no coincide con el directorio institucional. Se conservaron sus cantidades.');
        return;
      }
      this.cluesCapturada.set(clues);
      await this.identificarUnidad(borrador.unidadId);
      if (!this.contextoValido()) {
        this.avisoRestauracion.set('No se pudo validar la unidad del borrador. Se conservaron sus cantidades.');
        return;
      }
      this.busquedaUnidad.set(`${this.contexto().unidad?.nombre} · ${clues}`);
      this.contexto.update(ctx => ({ ...ctx, responsableCaptura: borrador.responsableCaptura }));
      if (borrador.iniciado === false) return;

      if (borrador.vista !== 'CATALOGO' && borrador.solicitud.length
        && borrador.solicitud.every(item => item.datos)) {
        this.operacionPreparada.set(borrador.operacion ?? null);
        this.restaurarConfirmacion(borrador.registroConfirmado);
        this.registroPendiente.set(borrador.registroPendiente === true);
        this.renglones.set([]);
        this.catalogoDiferido.set(true);
        await this.restaurarBorrador(borrador, borrador.unidadId);
        this.universoCargado.set(true);
      } else {
        await this.cargarUniverso();
      }
    } catch {
      this.avisoRestauracion.set('No se pudo consultar el directorio para restaurar la sesión. Tu borrador sigue guardado.');
    } finally {
      this.restaurandoSesion.set(false);
    }
  }

  private consultarIdentificacion(): Promise<[Unidadv2[], UniversoUnidad[]]> {
    return this.consultaIdentificacion ??= Promise.all([
      firstValueFrom(this.unidadesApi.load({ skipLoader: true })),
      firstValueFrom(this.universosApi.listarUnidades()).then(respuesta => respuesta.data ?? []),
    ]).catch(error => {
      this.consultaIdentificacion = undefined;
      throw error;
    });
  }

  async abrirSelectorUnidad(): Promise<void> {
    if (this.contextoValido() || this.busquedaUnidad().trim().length < 2) return;
    this.selectorUnidadAbierto.set(true);
    if (this.cargandoSelectorUnidad() || this.unidadesElegibles()) return;
    this.cargandoSelectorUnidad.set(true);
    this.errorUnidades.set('');
    try {
      const [directorio, autorizadas] = await this.consultarIdentificacion();
      const elegibles = autorizadas.flatMap(unidad => {
        const clues = unidad.cluesimb?.trim().toUpperCase();
        if (!clues || !/^[A-Z]{5}[0-9]{6}$/.test(clues)) return [];
        const coincidencias = directorio.filter(u => u.cluesimb.trim().toUpperCase() === clues);
        if (coincidencias.length !== 1 || !this.esUnidadSegundoNivel(coincidencias[0])
          || autorizadas.filter(u => u.cluesimb?.trim().toUpperCase() === clues).length !== 1) return [];
        return [{ unidad, cluesSsa: unidad.cluessa || coincidencias[0].cluesssa || '' }];
      });
      this.unidadesElegibles.set(elegibles.sort((a, b) => a.unidad.nombre.localeCompare(b.unidad.nombre, 'es-MX')));
    } catch {
      this.errorUnidades.set('No fue posible consultar las unidades. Vuelve a intentar la búsqueda.');
    } finally {
      this.cargandoSelectorUnidad.set(false);
    }
  }

  buscarUnidad(termino: string): void {
    this.busquedaUnidad.set(termino);
    this.actualizarClues('');
    this.opcionUnidadActiva.set(-1);
    this.selectorUnidadAbierto.set(false);
    void this.abrirSelectorUnidad();
  }

  cerrarSelectorUnidad(): void {
    this.selectorUnidadAbierto.set(false);
    this.opcionUnidadActiva.set(-1);
  }

  navegarSelectorUnidad(evento: KeyboardEvent): void {
    if (evento.key === 'Escape') {
      this.cerrarSelectorUnidad();
      return;
    }
    const opciones = this.coincidenciasUnidad();
    if (!opciones.length || !this.selectorUnidadAbierto()) return;
    const indice = this.opcionUnidadActiva();
    if (evento.key === 'ArrowDown' || evento.key === 'ArrowUp') {
      evento.preventDefault();
      const siguiente = evento.key === 'ArrowDown'
        ? (indice + 1) % opciones.length : indice <= 0 ? opciones.length - 1 : indice - 1;
      this.opcionUnidadActiva.set(siguiente);
      document.getElementById(`solicitudes-v2-unidad-${siguiente}`)?.scrollIntoView({ block: 'nearest' });
    } else if (evento.key === 'Enter' && indice >= 0) {
      evento.preventDefault();
      void this.seleccionarUnidad(opciones[indice].unidad);
    }
  }

  async seleccionarUnidad(unidad: UniversoUnidad): Promise<void> {
    if (!this.coincidenciasUnidad().some(opcion => opcion.unidad === unidad)) return;
    this.cerrarSelectorUnidad();
    this.actualizarClues(unidad.cluesimb ?? '');
    await this.identificarUnidad();
    if (this.contextoValido()) this.busquedaUnidad.set(`${unidad.nombre} · ${unidad.cluesimb}`);
  }

  private esUnidadSegundoNivel(unidad: Unidadv2): boolean {
    return unidad.esSegundoNivel ?? (unidad.nivelAtencion.trim().toUpperCase() === 'SEGUNDO NIVEL');
  }

  actualizarClues(valor: string): void {
    if (this.cargandoUnidades() || this.cargandoUniverso() || this.universoCargado()) return;
    const clues = valor.trim().toUpperCase();
    if (clues === this.cluesCapturada()) return;
    this.cluesCapturada.set(clues);
    this.contexto.update(ctx => ({ ...ctx, unidad: null, periodo: '' }));
    this.errorUnidades.set('');
    this.errorUniverso.set('');
  }

  async identificarUnidad(unidadEsperada?: number): Promise<void> {
    if (this.cargandoUnidades() || this.cargandoUniverso() || this.universoCargado()) return;
    const clues = this.cluesCapturada();
    if (!/^[A-Z]{5}[0-9]{6}$/.test(clues)) {
      this.errorUnidades.set('Captura una CLUES IMSS-Bienestar válida, por ejemplo BCIMB000010.');
      return;
    }
    this.cargandoUnidades.set(true);
    this.errorUnidades.set('');
    this.errorUniverso.set('');
    this.contexto.update(ctx => ({ ...ctx, unidad: null, periodo: '' }));
    try {
      const [directorio, unidadesConUniverso] = await this.consultarIdentificacion();
      const coincidencias = directorio.filter(u => u.cluesimb.trim().toUpperCase() === clues);
      if (!coincidencias.length) {
        this.errorUnidades.set('No se encontró una unidad institucional con esa CLUES IMSS-Bienestar.');
        return;
      }
      const institucional = coincidencias[0];
      if (coincidencias.length !== 1 || !this.esUnidadSegundoNivel(institucional)) {
        this.errorUnidades.set('La CLUES no corresponde de forma inequívoca a una unidad de Segundo Nivel.');
        return;
      }
      const autorizadas = unidadesConUniverso.filter(u => u.cluesimb?.trim().toUpperCase() === clues);
      if (autorizadas.length !== 1 || (unidadEsperada !== undefined && autorizadas[0].id !== unidadEsperada)) {
        this.errorUnidades.set('La unidad no está habilitada para Solicitudes V2 de Segundo Nivel.');
        return;
      }
      const unidad = autorizadas[0];
      const previo = this.leerBorrador();
      this.contexto.update(ctx => ({
        ...ctx, unidad,
        periodo: previo?.unidadId === unidad.id ? previo.periodo : '',
        responsableCaptura: ctx.responsableCaptura || (previo?.unidadId === unidad.id ? previo.responsableCaptura : ''),
      }));
    } catch {
      this.errorUnidades.set('No fue posible verificar la unidad institucional. Intenta nuevamente.');
    } finally {
      this.cargandoUnidades.set(false);
    }
  }

  volverAIdentificacion(): void {
    if (this.registroPendiente() || this.confirmandoSolicitud() || this.cargandoUniverso() || this.simulandoEnvio() || this.descargandoExcel() || this.descargandoExcelInterno()) return;
    this.persistirSesion();
    this.universoCargado.set(false);
    this.catalogoDiferido.set(false);
    this.cerrarClaveExterna();
    this.cerrarPrecarga();
    this.avisoPrecarga.set('');
    // El borrador local permanece disponible para la misma unidad.
    this.contexto.update(ctx => ({ ...ctx, unidad: null, periodo: '', responsableCaptura: '' }));
    this.cambiosSinGuardar.set(false);
    this.actualizarClues('');
    this.busquedaUnidad.set('');
    this.cerrarSelectorUnidad();
  }

  actualizarResponsable(responsableCaptura: string): void {
    this.contexto.update(ctx => ({ ...ctx, responsableCaptura }));
  }

  async cargarUniverso(): Promise<void> {
    const unidad = this.contexto().unidad;
    if (!unidad || !this.contextoValido() || this.cargandoUniverso()) return;
    if (this.universoCargado()) {
      if (this.catalogoDiferido()) await this.abrirCatalogoDiferido(unidad);
      return;
    }
    const borrador = this.leerBorrador();
    if (borrador?.registroPendiente && borrador.unidadId !== unidad.id) {
      this.avisoRestauracion.set('Primero verifica el resultado del registro pendiente del borrador anterior.');
      return;
    }
    if (((borrador && borrador.unidadId !== unidad.id && (borrador.solicitud.length || borrador.seleccionCatalogo.length))
        || (!borrador && this.tieneBorradorLocal()))
      && !window.confirm('Continuar reemplazará el borrador local. ¿Deseas continuar?')) {
      if (borrador) await this.restaurarSesion();
      return;
    }

    this.operacionPreparada.set(borrador?.unidadId === unidad.id ? borrador.operacion ?? null : null);
    this.restaurarConfirmacion(borrador?.unidadId === unidad.id ? borrador.registroConfirmado : undefined);
    this.registroPendiente.set(borrador?.unidadId === unidad.id && borrador.registroPendiente === true);
    this.verificacionRegistro.set(null);
    this.cargandoUniverso.set(true);
    this.errorUniverso.set('');
    this.errorExcel.set('');
    this.simulacionCompletada.set(false);
    this.universoCargado.set(false);
    this.renglones.set([]);

    try {
      const catalogo = await this.consultarCatalogo(unidad);
      if (this.contexto().unidad !== unidad) return;
      this.renglones.set(catalogo);
      this.catalogoDiferido.set(false);
      this.miSolicitud.set([]);
      this.seleccionCatalogo.set(new Set());
      this.vista.set('CATALOGO');
      this.cambiosSinGuardar.set(false);
      this.limpiarFiltros();
      if (borrador?.unidadId === unidad.id) await this.restaurarBorrador(borrador, unidad.id);
      if (this.contexto().unidad === unidad) this.universoCargado.set(true);
    } catch (error) {
      if (this.contexto().unidad !== unidad) return;
      this.renglones.set([]);
      this.errorUniverso.set(this.mensajeErrorCatalogo(error));
    } finally {
      this.cargandoUniverso.set(false);
    }
  }

  private async consultarCatalogo(unidad: UniversoUnidad): Promise<SolicitudV2Renglon[]> {
    const cluesimb = unidad.cluesimb?.trim().toUpperCase();
    if (!cluesimb) throw new Error('La unidad no tiene una CLUES institucional válida.');
    const catalogo = await firstValueFrom(this.universosApi.obtenerCatalogoV2(unidad.id, cluesimb));
    if (catalogo.unidad?.id !== unidad.id || catalogo.unidad.cluesimb !== cluesimb) {
      throw new Error('El catálogo recibido no corresponde a la unidad identificada.');
    }
    const unicos = new Map<string, SolicitudV2Renglon>();
    for (const row of catalogo.data) {
      const claveNormalizada = this.normalizarClave(row.clave);
      if (!claveNormalizada || unicos.has(claveNormalizada)) continue;
      unicos.set(claveNormalizada, { ...row, claveNormalizada, cantidad: null });
    }
    if (catalogo.data.length !== catalogo.totalActivas || unicos.size !== catalogo.totalActivas) {
      throw new Error('No fue posible validar el universo completo. No se mostrará una carga parcial.');
    }

    return [...unicos.values()];
  }

  private mensajeErrorCatalogo(error: unknown): string {
    if (error instanceof HttpErrorResponse) {
      return typeof error.error?.error === 'string'
        ? error.error.error : 'No fue posible consultar el catálogo hospitalario. Intenta nuevamente.';
    }
    return error instanceof Error ? error.message : 'No fue posible consultar el catálogo hospitalario.';
  }

  private async abrirCatalogoDiferido(unidad: UniversoUnidad): Promise<void> {
    this.cargandoUniverso.set(true);
    this.errorUniverso.set('');
    try {
      const catalogo = await this.consultarCatalogo(unidad);
      if (!this.catalogoDiferido() || this.contexto().unidad !== unidad) return;
      this.renglones.set(catalogo);
      const claves = new Set(catalogo.map(row => row.claveNormalizada));
      this.seleccionCatalogo.update(seleccion => new Set([...seleccion].filter(clave => claves.has(clave))));
      this.pagina.set(Math.min(this.pagina(), this.totalPaginas()));
      this.catalogoDiferido.set(false);
      this.vista.set('CATALOGO');
    } catch (error) {
      if (this.contexto().unidad === unidad) this.errorUniverso.set(this.mensajeErrorCatalogo(error));
    } finally {
      this.cargandoUniverso.set(false);
    }
  }

  actualizarClaveExterna(clave: string): void {
    this.secuenciaClaveExterna++;
    this.claveExterna.set(this.normalizarClave(clave));
    this.resultadoClaveExterna.set(null);
    this.mensajeClaveExterna.set('');
    this.buscandoClaveExterna.set(false);
  }

  cerrarClaveExterna(): void {
    this.mostrarClaveExterna.set(false);
    this.actualizarClaveExterna('');
  }

  async buscarClaveExterna(): Promise<void> {
    const unidad = this.contexto().unidad;
    const clave = this.claveExterna();
    if (!unidad || !this.universoCargado() || this.buscandoClaveExterna()) return;
    if (clave.length > 50 || !/^[0-9]+(?:\.[0-9]+)*$/.test(clave)) {
      this.mensajeClaveExterna.set('Captura una clave completa con números y puntos.');
      return;
    }
    const secuencia = ++this.secuenciaClaveExterna;
    this.resultadoClaveExterna.set(null);
    this.mensajeClaveExterna.set('');
    if (this.claveExternaAgregada()) {
      this.mensajeClaveExterna.set('La clave ya está en Mi solicitud. Puedes editar su cantidad allí.');
      return;
    }
    if (this.renglones().some(row => row.claveNormalizada === clave)) {
      this.mensajeClaveExterna.set('La clave pertenece al universo. Agrégala desde el catálogo.');
      return;
    }
    this.buscandoClaveExterna.set(true);
    try {
      const resultado = await firstValueFrom(this.operativoApi.consultarClave(unidad.id, clave));
      if (secuencia !== this.secuenciaClaveExterna) return;
      this.resultadoClaveExterna.set(resultado);
      if (this.claveExternaAgregada()) {
        this.mensajeClaveExterna.set('La clave ya está en Mi solicitud. Puedes editar su cantidad allí.');
      } else if (resultado.perteneceUniverso) {
        this.mensajeClaveExterna.set('La clave pertenece al universo. Consulta su disponibilidad en el catálogo.');
      } else if (resultado.estado === 'AMBIGUA') {
        this.mensajeClaveExterna.set('Clave por revisar: se encontraron fichas institucionales ambiguas.');
      } else if (resultado.estado !== 'IDENTIFICADA') {
        this.mensajeClaveExterna.set('Clave por revisar: no se encontró una ficha institucional.');
      }
    } catch {
      if (secuencia === this.secuenciaClaveExterna) {
        this.mensajeClaveExterna.set('No fue posible verificar la clave. Intenta nuevamente.');
      }
    } finally {
      if (secuencia === this.secuenciaClaveExterna) this.buscandoClaveExterna.set(false);
    }
  }

  agregarClaveExterna(input: HTMLInputElement): void {
    const resultado = this.resultadoClaveExterna();
    if (!this.universoCargado() || resultado?.estado !== 'IDENTIFICADA'
      || resultado.perteneceUniverso || this.claveExternaAgregada()) return;
    const cantidad = Number(input.value);
    if (!/^\d+$/.test(input.value) || !Number.isSafeInteger(cantidad) || cantidad < 0 || cantidad > 99999) {
      this.mensajeClaveExterna.set('La cantidad debe ser un número entero entre 0 y 99999.');
      return;
    }
    this.miSolicitud.update(rows => [...rows, this.crearRenglonExterno(resultado.clave, cantidad, resultado)]);
    this.simulacionCompletada.set(false);
    this.analisisOperativo.set(null);
    this.errorExcel.set('');
    this.cambiosSinGuardar.set(true);
    this.cerrarClaveExterna();
    this.cambiarVista('SOLICITUD');
  }

  private crearRenglonExterno(clave: string, cantidad: number | null, dato?: SolicitudV2ClaveInstitucional): SolicitudV2Renglon {
    const validado = dato?.estado === 'IDENTIFICADA';
    const canonica = validado ? dato.clave : clave;
    return {
      clave: canonica, claveNormalizada: this.normalizarClave(canonica), cantidad,
      descripcion: validado ? dato.descripcion : null,
      presentacion: validado ? dato.presentacion : null,
      tipoInsumo: validado ? dato.tipoInsumo : null,
      cpm: validado ? dato.cpm : null,
      cpmRegistrado: validado && dato.cpm !== null,
      activo: false,
      correspondenciaArticulo: validado && dato.correspondenciaArticulo,
      fueraUniverso: dato?.perteneceUniverso === false,
      porRevisar: !validado || dato.perteneceUniverso,
    };
  }

  cerrarPrecarga(): void {
    this.secuenciaPrecarga++;
    this.mostrandoPrecarga.set(false);
    this.leyendoPrecarga.set(false);
    this.errorPrecarga.set('');
    this.vistaPreviaPrecarga.set([]);
    this.reemplazosPrecarga.set(new Set());
  }

  async prepararPrecarga(input: HTMLInputElement): Promise<void> {
    const archivo = input.files?.[0];
    input.value = '';
    const unidad = this.contexto().unidad;
    if (!archivo || !unidad || !this.universoCargado()) return;
    const secuencia = ++this.secuenciaPrecarga;
    this.leyendoPrecarga.set(true);
    this.vistaPreviaPrecarga.set([]);
    this.reemplazosPrecarga.set(new Set());
    this.errorPrecarga.set('');
    this.avisoPrecarga.set('');
    try {
      const filas = await leerPrecargaV2(archivo);
      if (secuencia !== this.secuenciaPrecarga) return;
      const catalogo = new Map(this.renglones().map(row => [row.claveNormalizada, row]));
      const claves = [...new Set(filas.map(f => f.clave).filter(Boolean))];
      const resultados = new Map<string, { renglon: SolicitudV2Renglon | null; motivo: string; sugerencia: SolicitudV2Renglon | null }>();
      let siguiente = 0;
      const buscarSugerencia = async (clave: string): Promise<SolicitudV2Renglon | null> => {
        for (const cand of clavesCandidatasSugerencia(clave)) {
          const localCand = catalogo.get(cand);
          if (localCand) return localCand;
          try {
            const datoCand = await firstValueFrom(this.operativoApi.consultarClave(unidad.id, cand));
            const vigenteCand = catalogo.get(this.normalizarClave(datoCand.clave));
            if (vigenteCand) return vigenteCand;
            if (datoCand.estado === 'IDENTIFICADA' && !datoCand.perteneceUniverso) {
              return this.crearRenglonExterno(this.normalizarClave(datoCand.clave), null, datoCand);
            }
          } catch {
            // Ignorar errores en búsqueda de sugerencias
          }
        }
        return null;
      };
      const resolver = async () => {
        while (secuencia === this.secuenciaPrecarga && siguiente < claves.length) {
          const clave = claves[siguiente++];
          const intentos = [clave, ...variantesAlternas040(clave)];
          const local = intentos.map(c => catalogo.get(c)).find(Boolean);
          if (local) {
            resultados.set(clave, { renglon: local, motivo: '', sugerencia: null });
            continue;
          }
          try {
            let resuelto: SolicitudV2Renglon | null = null;
            let ultimoDato: SolicitudV2ClaveInstitucional | null = null;
            for (const intento of intentos) {
              const dato = await firstValueFrom(this.operativoApi.consultarClave(unidad.id, intento));
              ultimoDato = dato;
              const vigente = catalogo.get(this.normalizarClave(dato.clave));
              if (vigente) { resuelto = vigente; break; }
              if (dato.estado === 'IDENTIFICADA' && !dato.perteneceUniverso) {
                resuelto = this.crearRenglonExterno(this.normalizarClave(dato.clave), null, dato);
                break;
              }
            }
            if (resuelto) {
              resultados.set(clave, { renglon: resuelto, motivo: '', sugerencia: null });
            } else {
              const sugerencia = await buscarSugerencia(clave);
              resultados.set(clave, {
                renglon: null,
                motivo: ultimoDato?.estado === 'AMBIGUA' ? 'Ficha institucional ambigua.'
                  : ultimoDato?.perteneceUniverso ? 'La clave pertenece al universo, pero no está disponible en el catálogo activo.'
                  : 'Sin ficha institucional identificable.',
                sugerencia,
              });
            }
          } catch {
            resultados.set(clave, { renglon: null, motivo: 'No fue posible verificar la clave.', sugerencia: null });
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(6, claves.length) }, resolver));
      if (secuencia !== this.secuenciaPrecarga) return;

      const actuales = new Map(this.miSolicitud().map(row => [row.claveNormalizada, row.cantidad]));
      const repeticiones = new Map<string, number>();
      const identidad = (clave: string) => resultados.get(clave)?.renglon?.claveNormalizada ?? clave;
      for (const fila of filas) {
        if (!fila.clave) continue;
        const id = identidad(fila.clave);
        repeticiones.set(id, (repeticiones.get(id) ?? 0) + 1);
      }
      this.vistaPreviaPrecarga.set(filas.map(fila => {
        const sugerencia = resultados.get(fila.clave)?.sugerencia ?? null;
        return {
          ...fila,
          renglon: resultados.get(fila.clave)?.renglon ?? null,
          duplicada: (repeticiones.get(identidad(fila.clave)) ?? 0) > 1,
          motivo: resultados.get(fila.clave)?.motivo ?? 'La clave está vacía o su formato no es válido.',
          cantidadActual: actuales.get(identidad(fila.clave)),
          sugerencia,
          sugerenciaDuplicada: Boolean(sugerencia && (repeticiones.get(sugerencia.claveNormalizada) ?? 0) > 0),
        };
      }));
    } catch (error) {
      if (secuencia === this.secuenciaPrecarga) {
        this.errorPrecarga.set(error instanceof Error ? error.message : 'No fue posible leer la precarga.');
      }
    } finally {
      if (secuencia === this.secuenciaPrecarga) this.leyendoPrecarga.set(false);
    }
  }

  aplicarSugerenciaPrecarga(filaObjetivo: FilaVistaPreviaV2): void {
    const sugerencia = filaObjetivo.sugerencia;
    if (!sugerencia || filaObjetivo.sugerenciaDuplicada) return;
    const actuales = new Map(this.miSolicitud().map(row => [row.claveNormalizada, row.cantidad]));
    const actualizadas = this.vistaPreviaPrecarga().map(f =>
      f.fila === filaObjetivo.fila
        ? {
            ...f,
            clave: sugerencia.clave,
            renglon: sugerencia,
            motivo: '',
            sugerencia: null,
            sugerenciaDuplicada: false,
            cantidadActual: actuales.get(sugerencia.claveNormalizada),
          }
        : f
    );
    const repeticiones = new Map<string, number>();
    for (const f of actualizadas) {
      const id = f.renglon?.claveNormalizada ?? f.clave;
      if (id) repeticiones.set(id, (repeticiones.get(id) ?? 0) + 1);
    }
    this.vistaPreviaPrecarga.set(actualizadas.map(f => ({
      ...f,
      duplicada: (repeticiones.get(f.renglon?.claveNormalizada ?? f.clave) ?? 0) > 1,
      sugerenciaDuplicada: Boolean(f.sugerencia && (repeticiones.get(f.sugerencia.claveNormalizada) ?? 0) > 0),
    })));
  }

  autorizarReemplazoPrecarga(clave: string, autorizado: boolean): void {
    this.reemplazosPrecarga.update(actual => {
      const siguiente = new Set(actual);
      if (autorizado) siguiente.add(clave);
      else siguiente.delete(clave);
      return siguiente;
    });
  }

  aplicarPrecarga(): void {
    if (!this.universoCargado() || this.leyendoPrecarga() || !this.mostrandoPrecarga()) return;
    const actuales = new Map(this.miSolicitud().map(row => [row.claveNormalizada, row]));
    const aplicadas = new Set<string>();
    let cambiaron = 0;
    for (const fila of this.aplicablesPrecarga()) {
      if (!fila.renglon || fila.cantidad === null) continue;
      const clave = fila.renglon.claveNormalizada;
      if (actuales.get(clave)?.cantidad !== fila.cantidadActual) {
        cambiaron++;
        continue;
      }
      actuales.set(clave, { ...fila.renglon, cantidad: fila.cantidad });
      aplicadas.add(clave);
    }
    if (aplicadas.size) {
      this.miSolicitud.set([...actuales.values()]);
      this.seleccionCatalogo.update(seleccion => new Set([...seleccion].filter(clave => !aplicadas.has(clave))));
      this.simulacionCompletada.set(false);
      this.analisisOperativo.set(null);
      this.errorExcel.set('');
      this.cambiosSinGuardar.set(true);
    }
    this.cerrarPrecarga();
    this.avisoPrecarga.set(`Precarga aplicada: ${aplicadas.size} claves. ${cambiaron ? `Se conservaron ${cambiaron} cantidades que cambiaron durante la revisión.` : ''}`.trim());
  }

  actualizarCantidad(row: SolicitudV2Renglon, input: HTMLInputElement): void {
    const valor = input.value.trim();
    if (valor === '') {
      this.asignarCantidad(row.claveNormalizada, null);
      input.setCustomValidity('');
      return;
    }
    if (!/^\d+$/.test(valor)) {
      input.setCustomValidity('Captura un número entero no negativo.');
      input.reportValidity();
      return;
    }
    const cantidad = Number(valor);
    if (!Number.isSafeInteger(cantidad) || cantidad < 0 || cantidad > 99999) {
      input.setCustomValidity('La cantidad debe estar entre 0 y 99999.');
      input.reportValidity();
      return;
    }
    input.setCustomValidity('');
    this.asignarCantidad(row.claveNormalizada, cantidad);
  }

  impedirCaracteresInvalidos(event: KeyboardEvent): void {
    if (['-', '+', 'e', 'E', '.', ','].includes(event.key)) event.preventDefault();
  }

  avanzarCantidad(event: Event, index: number): void {
    event.preventDefault();
    const input = event.target as HTMLInputElement;
    if (!input.checkValidity()) {
      input.reportValidity();
      return;
    }
    const inputs = this.cantidadInputs.toArray();
    if (inputs[index + 1]) {
      inputs[index + 1].nativeElement.focus();
      inputs[index + 1].nativeElement.select();
      return;
    }
  }

  aplicarFiltros(): void {
    this.pagina.set(1);
  }

  limpiarFiltros(): void {
    this.busqueda.set('');
    this.tipoInsumo.set('');
    this.estadoCatalogo.set('TODAS');
    this.pagina.set(1);
  }

  cambiarPagina(pagina: number): void {
    if (pagina < 1 || pagina > this.totalPaginas()) return;
    this.pagina.set(pagina);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  registroInicial(): number {
    return this.renglonesFiltrados().length === 0 ? 0 : (this.pagina() - 1) * this.pageSize + 1;
  }

  registroFinal(): number {
    return Math.min(this.pagina() * this.pageSize, this.renglonesFiltrados().length);
  }

  cambiarVista(vista: VistaSolicitudV2): void {
    if (this.confirmandoSolicitud()) return;
    if (vista === 'CATALOGO' && this.catalogoDiferido()) {
      void this.cargarUniverso();
      return;
    }
    if (vista === 'REVISION') {
      const invalida = this.cantidadInputs?.find(campo => !campo.nativeElement.validity.valid);
      if (invalida) {
        invalida.nativeElement.reportValidity();
        return;
      }
    }
    this.vista.set(vista);
  }

  limpiarCaptura(): void {
    if (this.registroPendiente() || !this.puedeLimpiarCaptura()) return;
    const claves = new Set([...this.miSolicitud().map(row => row.claveNormalizada), ...this.seleccionCatalogo()]);
    if (!window.confirm(`¿Limpiar la captura de ${claves.size} ${claves.size === 1 ? 'clave seleccionada' : 'claves seleccionadas'}? Se perderán las cantidades capturadas.`)) return;
    this.reiniciarCapturaConservandoUnidad();
  }

  @HostListener('document:keydown.escape')
  manejarEscapeModalExito(): void {
    if (this.modalExitoAbierto() && !this.confirmandoSolicitud()) {
      this.finalizarCapturaExitosa();
    }
  }

  finalizarCapturaExitosa(): void {
    if (this.confirmandoSolicitud() || !this.modalExitoAbierto()) return;
    this.modalExitoAbierto.set(false);
    this.folioCopiado.set(false);
    this.errorDescargaHospital.set('');
    this.archivoHospitalConfirmado.set(null);
    this.reiniciarCapturaConservandoUnidad();
  }

  async copiarFolioConfirmado(): Promise<void> {
    const folio = this.folioConfirmado();
    if (!folio) return;
    try {
      await navigator.clipboard?.writeText(folio);
      this.folioCopiado.set(true);
    } catch {
      this.folioCopiado.set(false);
    }
  }

  reintentarDescargaHospital(): void {
    const archivo = this.archivoHospitalConfirmado();
    if (!archivo) return;
    this.errorDescargaHospital.set('');
    this.errorConfirmacion.set('');
    try {
      this.descargarCopiaRegistrada(archivo);
    } catch {
      const msg = 'No se pudo descargar la copia del hospital. El registro y su folio se conservaron.';
      this.errorDescargaHospital.set(msg);
      this.errorConfirmacion.set(msg);
    }
  }

  private reiniciarCapturaConservandoUnidad(): void {
    this.miSolicitud.set([]);
    this.seleccionCatalogo.set(new Set());
    this.operacionPreparada.set(null);
    this.verificacionRegistro.set(null);
    this.restaurarConfirmacion();
    this.errorConfirmacion.set('');
    this.errorExcel.set('');
    this.errorExcelInstitucional.set('');
    this.simulacionCompletada.set(false);
    this.analisisOperativo.set(null);
    this.cambiosSinGuardar.set(false);
    this.cerrarClaveExterna();
    this.cerrarPrecarga();
    this.avisoPrecarga.set('');
    this.cantidadInputs?.forEach(({ nativeElement }) => {
      nativeElement.value = '';
      nativeElement.setCustomValidity('');
    });
    this.limpiarFiltros();
    this.vista.set('CATALOGO');
    this.persistirSesion();
    if (this.catalogoDiferido()) void this.cargarUniverso();
  }

  estaAgregada(claveNormalizada: string): boolean {
    return this.clavesAgregadas().has(claveNormalizada);
  }

  estaSeleccionada(claveNormalizada: string): boolean {
    return this.seleccionCatalogo().has(claveNormalizada);
  }

  cantidadCatalogo(claveNormalizada: string): number | '' {
    return this.miSolicitud().find(row => row.claveNormalizada === claveNormalizada)?.cantidad ?? '';
  }

  alternarSeleccion(row: SolicitudV2Renglon, seleccionada: boolean): void {
    if (!seleccionada && this.estaAgregada(row.claveNormalizada)) {
      const agregada = this.miSolicitud().find(item => item.claveNormalizada === row.claveNormalizada);
      if (agregada) this.quitarDeSolicitud(agregada);
      return;
    }
    if (seleccionada && this.estaAgregada(row.claveNormalizada)) return;
    this.seleccionCatalogo.update(actual => {
      const siguiente = new Set(actual);
      if (seleccionada) siguiente.add(row.claveNormalizada);
      else siguiente.delete(row.claveNormalizada);
      return siguiente;
    });
  }

  alternarPagina(seleccionada: boolean): void {
    if (seleccionada) this.seleccionarConjunto(this.renglonesVisibles(), 'visibles');
    else this.deseleccionarConjunto(this.renglonesVisibles(), 'visibles');
  }

  seleccionarConjuntoVisible(): void {
    this.seleccionarConjunto(this.renglonesVisibles(), 'visibles en esta página');
  }

  seleccionarCoincidencias(): void {
    this.seleccionarConjunto(this.renglonesFiltrados(), 'que coinciden con el filtro');
  }

  deseleccionarCoincidencias(): void {
    this.deseleccionarConjunto(this.renglonesFiltrados(), 'que coinciden con el filtro');
  }

  agregarSeleccionadas(): void {
    const seleccionadas = this.seleccionCatalogo();
    if (seleccionadas.size === 0) return;
    const existentes = new Set(this.miSolicitud().map(row => row.claveNormalizada));
    const nuevas = this.renglones().filter(row =>
      seleccionadas.has(row.claveNormalizada) && !existentes.has(row.claveNormalizada),
    );
    if (nuevas.length === 0) return;
    this.miSolicitud.update(rows => [...rows, ...nuevas.map(row => ({ ...row, cantidad: null }))]);
    this.errorExcel.set('');
    this.simulacionCompletada.set(false);
    this.seleccionCatalogo.update(actual => {
      const siguiente = new Set(actual);
      nuevas.forEach(row => siguiente.delete(row.claveNormalizada));
      return siguiente;
    });
    this.cambiosSinGuardar.set(true);
  }

  quitarDeSolicitud(row: SolicitudV2Renglon): void {
    if (row.cantidad !== null && !window.confirm(
      `La clave ${row.clave} ya tiene una cantidad capturada. ¿Deseas quitarla de Mi solicitud?`,
    )) return;
    this.miSolicitud.update(rows => rows.filter(item => item.claveNormalizada !== row.claveNormalizada));
    this.errorExcel.set('');
    this.simulacionCompletada.set(false);
    this.cambiosSinGuardar.set(true);
  }

  async verExcelInterno(): Promise<void> {
    if (this.descargandoExcelInterno() || !this.simulacionCompletada()) return;
    const articulos = this.articulosExportables();
    if (articulos.length === 0) {
      this.errorExcel.set('Captura al menos una cantidad mayor que cero para generar el Excel interno.');
      return;
    }

    const analisis = this.analisisOperativo();
    if (!analisis) {
      this.errorExcel.set('El análisis operativo ya no está disponible. Ejecuta nuevamente la simulación.');
      return;
    }

    this.descargandoExcelInterno.set(true);
    this.errorExcel.set('');
    try {
      const buffer = await this.excel.generarExcelOperativo(this.contexto(), articulos, analisis);
      if (buffer.byteLength === 0) throw new Error('El libro generado está vacío.');
      this.excel.descargar(buffer, this.contexto(), 'INTERNO');
    } catch {
      this.errorExcel.set('No fue posible generar el Excel interno. Tus cantidades se conservaron; intenta nuevamente.');
    } finally {
      this.descargandoExcelInterno.set(false);
    }
  }

  async simularEnvio(): Promise<void> {
    if (this.simulandoEnvio()) return;
    const exportables = this.articulosExportables();
    const articulos = this.articulosAnalizables();
    if (articulos.length === 0) {
      this.errorExcel.set('Captura al menos una cantidad mayor que cero para simular el envío.');
      return;
    }

    this.simulandoEnvio.set(true);
    this.simulacionCompletada.set(false);
    this.analisisOperativo.set(null);
    this.errorExcel.set('');
    try {
      const unidadId = this.contexto().unidad?.id;
      if (!unidadId) throw new Error('No hay una unidad seleccionada.');
      const analisis = await firstValueFrom(this.operativoApi.obtenerAnalisis(unidadId, articulos));
      const buffer = await this.excel.generarExcelOperativo(this.contexto(), exportables, analisis);
      if (buffer.byteLength === 0) throw new Error('El libro generado está vacío.');
      if (this.articulosExportables() !== exportables) return;
      this.analisisOperativo.set(analisis);
      this.simulacionCompletada.set(true);
    } catch {
      this.errorExcel.set('No fue posible completar la simulación. Tus cantidades se conservaron; intenta nuevamente.');
    } finally {
      this.simulandoEnvio.set(false);
    }
  }

  private verificarRevisionPorLotes({ unidadId, cluesimb, articulos }: ContenidoRegistroV2) {
    const claves = articulos.map(({ clave }) => clave);
    const lotes: string[][] = [];
    for (let i = 0; i < claves.length; i += MAX_CLAVES_VERIFICACION_V2) {
      lotes.push(claves.slice(i, i + MAX_CLAVES_VERIFICACION_V2));
    }
    return from(lotes).pipe(
      concatMap(lote => {
        const erroresConsulta = () => lote.map(clave =>
          `No se pudo verificar la clave ${clave}. Vuelve a abrir Revisión para reintentar.`);
        return this.operativoApi.verificarClaves(unidadId, cluesimb, lote).pipe(
          map(respuesta => {
            if (respuesta?.unidadId !== unidadId || respuesta.cluesimb !== cluesimb || !Array.isArray(respuesta.data)) {
              return erroresConsulta();
            }
            const fichas = new Map(respuesta.data.map(ficha => [ficha.claveSolicitada, ficha]));
            if (fichas.size !== lote.length || respuesta.data.length !== lote.length
              || lote.some(clave => !fichas.has(clave))) return erroresConsulta();
            return lote.flatMap(clave => {
              const ficha = fichas.get(clave);
              if (ficha?.estado === 'AMBIGUA') return [`La clave ${clave} tiene una ficha institucional ambigua.`];
              if (ficha?.estado !== 'IDENTIFICADA' || this.normalizarClave(ficha.clave) !== clave) {
                return [`No se encontró una correspondencia institucional inequívoca para ${clave}.`];
              }
              return [];
            });
          }),
          defaultIfEmpty(erroresConsulta()),
          catchError(() => of(erroresConsulta())),
        );
      }),
      toArray(),
      map(errores => errores.flat()),
    );
  }

  private consultarFichasRegistro(contenido: ContenidoRegistroV2) {
    type Resultado = { error: string } | { ficha: SolicitudV2ClaveInstitucional; clave: string; cantidad: number };
    return from(contenido.articulos).pipe(
      mergeMap(({ clave, cantidad }) => this.operativoApi.consultarClave(contenido.unidadId, clave).pipe(
        map((ficha): Resultado => {
          if (ficha.estado === 'AMBIGUA') return { error: `La clave ${clave} tiene una ficha institucional ambigua.` };
          if (ficha.estado !== 'IDENTIFICADA' || this.normalizarClave(ficha.clave) !== clave) {
            return { error: `No se encontró una correspondencia institucional inequívoca para ${clave}.` };
          }
          return { ficha, clave, cantidad };
        }),
        catchError(() => of({ error: `No se pudo verificar la clave ${clave}. Vuelve a abrir Revisión para reintentar.` })),
      ), 6),
      toArray(),
    );
  }

  async confirmarSolicitud(): Promise<void> {
    const payload = this.payloadRegistro();
    if (!payload || !this.puedeConfirmarSolicitud()) return;
    const confirmacion = this.enProduccion
      ? '¿Confirmas el envío para revisión de las claves y cantidades capturadas?'
      : '¿Descargar una copia de prueba con las claves y cantidades revisadas?';
    if (!window.confirm(confirmacion)) return;

    this.confirmandoSolicitud.set(true);
    this.iniciarTemporizadorProceso();
    this.mensajeConfirmacion.set('');
    this.errorConfirmacion.set('');
    const yaPendiente = this.registroPendiente();
    // Guardar antes de POST conserva la operación si se cierra o recarga la pestaña durante la petición.
    if (this.enProduccion) this.registroPendiente.set(true);
    this.persistirSesion();
    try {
      if (!this.enProduccion) {
        await this.descargarExcelInstitucional(true);
        if (!this.errorExcelInstitucional()) {
          this.mensajeConfirmacion.set('Copia de prueba preparada para descarga. No se registró ni se envió una solicitud.');
        }
        return;
      }

      const resultado = await firstValueFrom(this.operativoApi.registrar(payload));
      if (resultado?.estado !== 'REGISTRADA' || resultado.operacionId !== payload.operacionId
        || typeof resultado.folio !== 'string' || !resultado.folio.trim() || typeof resultado.reutilizada !== 'boolean') {
        this.errorConfirmacion.set('La respuesta no permite confirmar el registro. Se conservó la misma operación.');
        return;
      }
      this.registroPendiente.set(false);
      this.errorDescargaHospital.set('');
      this.folioCopiado.set(false);
      this.archivoHospitalConfirmado.set(resultado.archivoHospital ?? null);
      this.restaurarConfirmacion({ estado: 'REGISTRADA', folio: resultado.folio,
        operacionId: resultado.operacionId, reutilizada: resultado.reutilizada,
        ...(resultado.entrega ? { entrega: { estado: resultado.entrega.estado } } : {}) });
      if (resultado.entrega?.estado === 'ACEPTADA_HTTP') {
        this.modalExitoAbierto.set(true);
      }
      try {
        this.descargarCopiaRegistrada(resultado.archivoHospital);
      } catch {
        const msg = 'No se pudo descargar la copia del hospital. El registro y su folio se conservaron.';
        this.errorDescargaHospital.set(msg);
        this.errorConfirmacion.set(msg);
      }
    } catch (error) {
      if (this.enProduccion && !yaPendiente && this.esRechazoDeRegistro(error)) this.registroPendiente.set(false);
      this.errorConfirmacion.set(this.mensajeErrorRegistro(error));
    } finally {
      this.detenerTemporizadorProceso();
      this.confirmandoSolicitud.set(false);
      this.persistirSesion();
    }
  }

  private iniciarTemporizadorProceso(): void {
    this.detenerTemporizadorProceso();
    this.segundosProcesando.set(0);
    this.temporizadorProceso = setInterval(() => {
      this.segundosProcesando.update(v => v + 1);
    }, 1000);
  }

  private detenerTemporizadorProceso(): void {
    if (this.temporizadorProceso !== null) {
      clearInterval(this.temporizadorProceso);
      this.temporizadorProceso = null;
    }
    this.segundosProcesando.set(0);
  }

  private descargarCopiaRegistrada(archivo: SolicitudV2ResultadoRegistro['archivoHospital']): void {
    if (!archivo?.contenidoBase64 || !/^[a-z0-9-]+\.xlsx$/i.test(archivo.nombreArchivo)) {
      throw new Error('Copia hospitalaria no disponible.');
    }
    const bytes = Uint8Array.from(atob(archivo.contenidoBase64), caracter => caracter.charCodeAt(0));
    if (bytes[0] !== 80 || bytes[1] !== 75) throw new Error('Copia hospitalaria inválida.');
    const enlace = document.createElement('a');
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    enlace.href = url;
    enlace.download = archivo.nombreArchivo;
    try {
      enlace.click();
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 0);
    }
  }

  private restaurarConfirmacion(registro?: SolicitudV2ResultadoRegistro): void {
    this.registroConfirmado.set(registro ?? null);
    this.mensajeConfirmacion.set(registro ? (registro.reutilizada
      ? `Esta operación ya estaba registrada con el folio ${registro.folio}.`
      : `Registro confirmado con el folio ${registro.folio}.`) : '');
  }

  private esRechazoDeRegistro(error: unknown): boolean {
    if (!(error instanceof HttpErrorResponse)) return false;
    const codigo = error.error?.code;
    return [400, 403, 422].includes(error.status)
      || (error.status === 409 && ['RECEPCION_CERRADA', 'OPERACION_EN_CONFLICTO', 'COLISION_BITACORA'].includes(codigo))
      || (error.status === 503 && codigo === 'REGISTRO_V2_NO_DISPONIBLE');
  }

  private mensajeErrorRegistro(error: unknown): string {
    if (!(error instanceof HttpErrorResponse)) return 'No se pudo confirmar el resultado. Tu borrador sigue guardado.';
    const codigo = error.error?.code;
    if (codigo === 'RECEPCION_CERRADA') return 'La recepción de solicitudes está cerrada. Tu borrador sigue guardado.';
    if (codigo === 'OPERACION_EN_CONFLICTO') return 'La operación ya está asociada a un contenido distinto. Tu borrador sigue guardado.';
    if (error.status === 503) return 'El servicio de registro aún no está disponible. Tu borrador sigue guardado.';
    if ([400, 403, 422].includes(error.status)) {
      return 'El registro rechazó la identificación o los datos de la solicitud. Revisa la unidad, las claves y cantidades.';
    }
    if (error.status === 409) return 'El registro encontró un conflicto. Tu borrador sigue guardado.';
    return 'No se pudo confirmar el resultado. Se conservó la misma operación y no se reintentó automáticamente.';
  }

  async descargarExcelInstitucional(soloHospital = false): Promise<void> {
    const payload = this.payloadRegistro();
    const contexto = this.contexto();
    if (!payload || this.vista() !== 'REVISION' || this.generandoExcelInstitucional()) return;
    this.generandoExcelInstitucional.set(true);
    this.errorExcelInstitucional.set('');
    try {
      const { periodo, resultados } = await firstValueFrom(forkJoin({
        periodo: this.operativoApi.consultarPeriodoActual().pipe(
          map(respuesta => respuesta?.periodo?.trim()),
          catchError(() => of(undefined)),
        ),
        resultados: this.consultarFichasRegistro(payload),
      }));
      if (!periodo) {
        this.errorExcelInstitucional.set('No se pudo consultar el periodo de la solicitud. Intenta descargarla nuevamente.');
        return;
      }
      const articulos = [];
      for (const resultado of resultados) {
        if ('error' in resultado) {
          this.errorExcelInstitucional.set(resultado.error);
          return;
        }
        articulos.push(resultado);
      }
      const contextoExcel = { ...contexto, periodo, responsableCaptura: payload.capturista ?? '' };
      const buffer = await this.excel.generarExcelInstitucional(contextoExcel, payload.cluesimb, articulos, soloHospital);
      if (this.vista() !== 'REVISION' || this.payloadRegistro()?.operacionId !== payload.operacionId) {
        this.errorExcelInstitucional.set('La solicitud cambió durante la generación. Vuelve a revisar las cantidades antes de descargar.');
        return;
      }
      this.excel.descargar(buffer, contextoExcel, 'INSTITUCIONAL');
    } catch {
      this.errorExcelInstitucional.set('No fue posible generar la solicitud. Tu borrador se conserva.');
    } finally {
      this.generandoExcelInstitucional.set(false);
    }
  }

  async descargarExcel(): Promise<void> {
    if (!this.contextoValido() || this.descargandoExcel()) return;
    const contexto = this.contexto();
    const articulos = this.articulosExportables();

    this.descargandoExcel.set(true);
    this.errorExcel.set('');
    try {
      const buffer = await this.excel.generarExcelUsuario(contexto, articulos);
      if (buffer.byteLength === 0) throw new Error('El libro generado está vacío.');
      this.excel.descargar(buffer, contexto, 'USUARIO');
    } catch {
      this.errorExcel.set('No fue posible generar el Excel. Tus cantidades se conservaron; intenta nuevamente.');
    } finally {
      this.descargandoExcel.set(false);
    }
  }

  trackByClave(_index: number, row: SolicitudV2Renglon): string {
    return row.claveNormalizada;
  }

  private asignarCantidad(claveNormalizada: string, cantidad: number | null): void {
    let cambio = false;
    this.miSolicitud.update(rows => {
      const indice = rows.findIndex(row => row.claveNormalizada === claveNormalizada);
      if (indice >= 0) {
        if (rows[indice].cantidad === cantidad) return rows;
        cambio = true;
        return rows.map((row, i) => i === indice ? { ...row, cantidad } : row);
      }
      if (cantidad === null) return rows;
      const catalogo = this.renglones().find(row => row.claveNormalizada === claveNormalizada);
      if (!catalogo) return rows;
      cambio = true;
      return [...rows, { ...catalogo, cantidad }];
    });
    if (!cambio) return;
    this.seleccionCatalogo.update(actual => {
      if (!actual.has(claveNormalizada)) return actual;
      const siguiente = new Set(actual);
      siguiente.delete(claveNormalizada);
      return siguiente;
    });
    this.errorExcel.set('');
    this.simulacionCompletada.set(false);
    this.analisisOperativo.set(null);
    this.cambiosSinGuardar.set(true);
  }

  private seleccionarConjunto(rows: SolicitudV2Renglon[], descripcion: string): void {
    const nuevas = rows.filter(row =>
      !this.estaAgregada(row.claveNormalizada) && !this.seleccionCatalogo().has(row.claveNormalizada),
    );
    if (!nuevas.length) return;
    if (!window.confirm(`Se seleccionarán ${nuevas.length} claves ${descripcion}. ¿Deseas continuar?`)) return;
    this.seleccionCatalogo.update(actual => {
      const siguiente = new Set(actual);
      nuevas.forEach(row => siguiente.add(row.claveNormalizada));
      return siguiente;
    });
  }

  private deseleccionarConjunto(rows: SolicitudV2Renglon[], descripcion: string): void {
    const claves = new Set(rows.map(row => row.claveNormalizada));
    const temporales = [...this.seleccionCatalogo()].filter(clave => claves.has(clave));
    const agregadas = this.miSolicitud().filter(row => claves.has(row.claveNormalizada));
    if (!temporales.length && !agregadas.length) return;
    const conCantidad = agregadas.filter(row => row.cantidad !== null).length;
    const detalle = conCantidad ? ` Se descartarán cantidades de ${conCantidad} claves.` : '';
    if (!window.confirm(`Se deseleccionarán ${temporales.length + agregadas.length} claves ${descripcion}.${detalle} ¿Deseas continuar?`)) return;
    this.seleccionCatalogo.update(actual => {
      const siguiente = new Set(actual);
      temporales.forEach(clave => siguiente.delete(clave));
      return siguiente;
    });
    if (agregadas.length) {
      this.miSolicitud.update(actual => actual.filter(row => !claves.has(row.claveNormalizada)));
      this.errorExcel.set('');
      this.simulacionCompletada.set(false);
      this.analisisOperativo.set(null);
      this.cambiosSinGuardar.set(true);
    }
  }

  private normalizarClave(clave: string): string {
    return (clave ?? '').trim().toUpperCase();
  }

  private normalizarTexto(texto: string): string {
    return (texto ?? '').toLocaleLowerCase('es-MX').normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '').trim();
  }

  private guardarBorrador(estado: {
    contexto: SolicitudV2Contexto;
    operacion: OperacionPreparadaV2 | null;
    solicitud: SolicitudV2Renglon[];
    seleccion: Set<string>;
    vista: VistaSolicitudV2;
    busqueda: string;
    tipoInsumo: string;
    estadoCatalogo: EstadoCatalogoFiltro;
    pagina: number;
  }): void {
    const unidadId = estado.contexto.unidad?.id;
    if (!unidadId) return;
    const registroConfirmado = this.registroConfirmado();
    const borrador: BorradorSolicitudV2 = {
      version: 1,
      unidadId,
      cluesimb: this.cluesCapturada(),
      nombreUnidad: estado.contexto.unidad?.nombre,
      iniciado: true,
      ...(estado.operacion ? { operacion: estado.operacion } : {}),
      ...(this.registroPendiente() ? { registroPendiente: true } : {}),
      ...(registroConfirmado ? { registroConfirmado } : {}),
      periodo: estado.contexto.periodo,
      responsableCaptura: estado.contexto.responsableCaptura,
      solicitud: estado.solicitud.map(row => ({
        claveNormalizada: row.claveNormalizada,
        cantidad: row.cantidad,
        ...(row.fueraUniverso || row.porRevisar ? { excepcion: true } : {}),
        datos: {
          descripcion: row.descripcion, presentacion: row.presentacion, tipoInsumo: row.tipoInsumo,
          cpm: row.cpm, cpmRegistrado: row.cpmRegistrado, activo: row.activo,
          correspondenciaArticulo: row.correspondenciaArticulo,
          fueraUniverso: row.fueraUniverso, porRevisar: row.porRevisar,
        },
      })),
      seleccionCatalogo: [...estado.seleccion],
      vista: estado.vista,
      busqueda: estado.busqueda,
      tipoInsumo: estado.tipoInsumo,
      estadoCatalogo: estado.estadoCatalogo,
      pagina: estado.pagina,
    };
    this.escribirBorrador(borrador);
  }

  private escribirBorrador(borrador: BorradorSolicitudV2): void {
    try {
      localStorage.setItem(this.borradorKey, JSON.stringify(borrador));
    } catch {
      // La captura sigue disponible en memoria aunque el navegador rechace el almacenamiento local.
    }
  }

  private async restaurarBorrador(borrador: BorradorSolicitudV2, unidadId: number): Promise<void> {
    const unidad = this.contexto().unidad;
    const catalogo = new Map(this.renglones().map(row => [row.claveNormalizada, row]));
    const filas: SolicitudV2Renglon[] = [];
    for (const item of borrador.solicitud) {
      const row = catalogo.get(item.claveNormalizada);
      if (row) {
        filas.push({ ...row, cantidad: item.cantidad });
      } else if (item.datos && (this.catalogoDiferido() || item.excepcion)) {
        filas.push({ ...item.datos, clave: item.claveNormalizada, claveNormalizada: item.claveNormalizada, cantidad: item.cantidad });
      } else {
        let dato: SolicitudV2ClaveInstitucional | undefined;
        try {
          dato = await firstValueFrom(this.operativoApi.consultarClave(unidadId, item.claveNormalizada));
        } catch {
          // Se conserva la cantidad local para que pueda revisarse más adelante.
        }
        const externo = this.crearRenglonExterno(item.claveNormalizada, item.cantidad, dato);
        filas.push(externo);
      }
    }
    if (this.contexto().unidad !== unidad) return;
    this.miSolicitud.set(filas);
    this.seleccionCatalogo.set(new Set(
      borrador.seleccionCatalogo.filter(clave => this.catalogoDiferido() || catalogo.has(clave)),
    ));
    this.busqueda.set(borrador.busqueda);
    this.tipoInsumo.set(borrador.tipoInsumo);
    this.estadoCatalogo.set(borrador.estadoCatalogo);
    this.pagina.set(this.catalogoDiferido() ? borrador.pagina : Math.min(borrador.pagina, this.totalPaginas()));
    this.vista.set(borrador.vista === 'REVISION' && this.miSolicitud().length === 0
      ? 'CATALOGO' : borrador.vista);
    this.cambiosSinGuardar.set(this.miSolicitud().length > 0 || this.seleccionCatalogo().size > 0);
  }

  private leerBorrador(): BorradorSolicitudV2 | null {
    try {
      const raw = localStorage.getItem(this.borradorKey);
      if (!raw) return null;
      const value = JSON.parse(raw) as Partial<BorradorSolicitudV2>;
      if (value.version !== 1 || !Number.isInteger(value.unidadId)
        || !/^(?:2027-(0[1-9]|1[0-2]))?$/.test(value.periodo ?? '')
        || !Array.isArray(value.solicitud) || !Array.isArray(value.seleccionCatalogo)) return null;
      if (!value.solicitud.every(item =>
        typeof item?.claveNormalizada === 'string'
        && !!item.claveNormalizada.trim() && (item.cantidad === null || Number.isFinite(item.cantidad)),
      )) return null;
      const solicitud = value.solicitud.map(item => {
        const { datos, ...resto } = item;
        const datosValidos = datos && [datos.descripcion, datos.presentacion, datos.tipoInsumo]
          .every(texto => texto == null || typeof texto === 'string')
          && (datos.cpm == null || Number.isFinite(datos.cpm))
          && (datos.fueraUniverso === undefined || typeof datos.fueraUniverso === 'boolean')
          && (datos.porRevisar === undefined || typeof datos.porRevisar === 'boolean');
        return datosValidos ? { ...resto, datos } : resto;
      });
      const registro = value.registroConfirmado;
      return {
        version: 1,
        unidadId: value.unidadId!,
        cluesimb: typeof value.cluesimb === 'string' ? this.normalizarClave(value.cluesimb) : undefined,
        nombreUnidad: typeof value.nombreUnidad === 'string' ? value.nombreUnidad : undefined,
        iniciado: value.iniciado !== false || solicitud.length > 0 || value.seleccionCatalogo.length > 0,
        registroPendiente: value.registroPendiente === true,
        ...(registro?.estado === 'REGISTRADA' && typeof registro.folio === 'string' && registro.folio.trim()
          && typeof registro.reutilizada === 'boolean' && typeof registro.operacionId === 'string'
          && registro.operacionId === value.operacion?.operacionId ? { registroConfirmado: registro } : {}),
        ...(typeof value.operacion?.contenido === 'string'
          && typeof value.operacion.operacionId === 'string'
          && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value.operacion.operacionId)
          ? { operacion: Object.freeze(value.operacion) } : {}),
        periodo: value.periodo ?? '',
        responsableCaptura: typeof value.responsableCaptura === 'string' ? value.responsableCaptura : '',
        solicitud,
        seleccionCatalogo: value.seleccionCatalogo.filter((clave): clave is string => typeof clave === 'string'),
        vista: ['CATALOGO', 'SOLICITUD', 'REVISION'].includes(value.vista ?? '')
          ? value.vista as VistaSolicitudV2 : 'CATALOGO',
        busqueda: typeof value.busqueda === 'string' ? value.busqueda : '',
        tipoInsumo: typeof value.tipoInsumo === 'string' ? value.tipoInsumo : '',
        estadoCatalogo: ['TODAS', 'DISPONIBLES', 'AGREGADAS'].includes(value.estadoCatalogo ?? '')
          ? value.estadoCatalogo as EstadoCatalogoFiltro : 'TODAS',
        pagina: Number.isInteger(value.pagina) && value.pagina! > 0 ? value.pagina! : 1,
      };
    } catch {
      return null;
    }
  }
}

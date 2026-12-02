import { CommonModule } from '@angular/common';
import { Component, ElementRef, QueryList, ViewChildren, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { UnidadesService } from '../../services/unidades.service';
import { FeatureFlagsService } from '../../services/feature-flags.service';
import { UniversosAbastoService } from '../../services/universos-abasto.service';
import { EstadoCatalogoFiltro, SolicitudV2AnalisisOperativo, SolicitudV2ClaveInstitucional, SolicitudV2Contexto, SolicitudV2Renglon, VistaSolicitudV2 } from './solicitudes-v2.model';
import { SolicitudesV2ExcelService } from './solicitudes-v2-excel.service';
import { SolicitudesV2OperativoService } from './solicitudes-v2-operativo.service';
import { SolicitudesV2PresentacionComponent } from './solicitudes-v2-presentacion.component';
import { FilaVistaPreviaV2, leerPrecargaV2 } from './solicitudes-v2-precarga';

type BorradorSolicitudV2 = {
  version: 1;
  unidadId: number;
  periodo: string;
  responsableCaptura: string;
  solicitud: Array<{ claveNormalizada: string; cantidad: number | null; excepcion?: boolean }>;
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
  imports: [CommonModule, FormsModule, SolicitudesV2PresentacionComponent],
  templateUrl: './solicitudes-v2-page.component.html',
  styleUrl: './solicitudes-v2-page.component.css',
})
export class SolicitudesV2PageComponent {
  private readonly featureFlagsApi = inject(FeatureFlagsService);
  private readonly universosApi = inject(UniversosAbastoService);
  private readonly unidadesApi = inject(UnidadesService);
  private readonly operativoApi = inject(SolicitudesV2OperativoService);
  private readonly excel = new SolicitudesV2ExcelService();
  private readonly pageSize = 100;
  private readonly borradorKey = 'solicitudes-v2:borrador:2027:v1';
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
  private readonly intentoPeriodoRevision = signal(0);
  readonly cargandoUnidades = signal(false);
  readonly cargandoUniverso = signal(false);
  readonly universoCargado = signal(false);
  readonly errorUnidades = signal('');
  readonly errorUniverso = signal('');
  readonly cambiosSinGuardar = signal(false);
  readonly descargandoExcel = signal(false);
  readonly descargandoExcelInterno = signal(false);
  readonly simulandoEnvio = signal(false);
  readonly simulacionCompletada = signal(false);
  readonly analisisOperativo = signal<SolicitudV2AnalisisOperativo | null>(null);
  readonly errorExcel = signal('');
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
      disponibles: this.renglones().length,
      seleccionadas: this.miSolicitud().length,
      pendientes,
      cero,
      positivas,
      piezas,
    };
  });

  readonly articulosExportables = computed(() =>
    this.miSolicitud().filter(row => !row.porRevisar && row.cantidad !== null),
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

  readonly excepcionesSolicitud = computed(() => this.miSolicitud().filter(row => row.fueraUniverso || row.porRevisar));
  readonly claveExternaAgregada = computed(() => {
    const clave = this.resultadoClaveExterna()?.clave ?? this.claveExterna();
    return this.clavesAgregadas().has(this.normalizarClave(clave));
  });

  readonly clavesAgregadas = computed(() =>
    new Set(this.miSolicitud().map(row => row.claveNormalizada)),
  );

  readonly omitidasExcel = computed(() =>
    this.miSolicitud().length - this.articulosExportables().length,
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
      this.intentoPeriodoRevision();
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
    effect(() => {
      const estado = {
        universoCargado: this.universoCargado(),
        contexto: this.contexto(),
        solicitud: this.miSolicitud(),
        seleccion: this.seleccionCatalogo(),
        vista: this.vista(),
        busqueda: this.busqueda(),
        tipoInsumo: this.tipoInsumo(),
        estadoCatalogo: this.estadoCatalogo(),
        pagina: this.pagina(),
      };
      if (estado.universoCargado) this.guardarBorrador(estado);
    });
  }

  reintentarPeriodoRevision(): void {
    this.intentoPeriodoRevision.update(intento => intento + 1);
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

  async identificarUnidad(): Promise<void> {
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
      const directorio = await firstValueFrom(this.unidadesApi.load({ skipLoader: true }));
      const coincidencias = directorio.filter(u => u.cluesimb.trim().toUpperCase() === clues);
      if (!coincidencias.length) {
        this.errorUnidades.set('No se encontró una unidad institucional con esa CLUES IMSS-Bienestar.');
        return;
      }
      const institucional = coincidencias[0];
      if (coincidencias.length !== 1 || !(institucional.esSegundoNivel
        ?? (institucional.nivelAtencion.trim().toUpperCase() === 'SEGUNDO NIVEL'))) {
        this.errorUnidades.set('La CLUES no corresponde de forma inequívoca a una unidad de Segundo Nivel.');
        return;
      }
      const response = await firstValueFrom(this.universosApi.listarUnidades());
      const autorizadas = (response.data ?? []).filter(u => u.cluesimb?.trim().toUpperCase() === clues);
      if (autorizadas.length !== 1) {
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
    if (this.simulandoEnvio() || this.descargandoExcel() || this.descargandoExcelInterno()) return;
    this.universoCargado.set(false);
    this.cerrarClaveExterna();
    this.cerrarPrecarga();
    this.avisoPrecarga.set('');
    // El borrador local permanece disponible para la misma unidad.
    this.contexto.update(ctx => ({ ...ctx, unidad: null, periodo: '', responsableCaptura: '' }));
    this.cambiosSinGuardar.set(false);
    this.actualizarClues('');
  }

  actualizarResponsable(responsableCaptura: string): void {
    this.contexto.update(ctx => ({ ...ctx, responsableCaptura }));
  }

  async cargarUniverso(): Promise<void> {
    const unidad = this.contexto().unidad;
    if (!unidad || !this.contextoValido() || this.cargandoUniverso() || this.universoCargado()) return;
    const borrador = this.leerBorrador();
    if (borrador && borrador.unidadId !== unidad.id
      && (borrador.solicitud.length || borrador.seleccionCatalogo.length)
      && !window.confirm('Iniciar con otra unidad reemplazará el borrador local y sus cantidades. ¿Deseas continuar?')) return;

    this.cargandoUniverso.set(true);
    this.errorUniverso.set('');
    this.errorExcel.set('');
    this.simulacionCompletada.set(false);
    this.universoCargado.set(false);
    this.renglones.set([]);

    try {
      const primera = await firstValueFrom(this.universosApi.listarClaves(unidad.id, {
        page: 1,
        pageSize: this.pageSize,
        activo: true,
      }));
      const totalEsperado = primera.pagination.total;
      const recuperados = [...primera.data];

      for (let page = 2; page <= primera.pagination.totalPages; page++) {
        const response = await firstValueFrom(this.universosApi.listarClaves(unidad.id, {
          page,
          pageSize: this.pageSize,
          activo: true,
        }));
        if (response.pagination.total !== totalEsperado) {
          throw new Error('El universo cambió durante la consulta. Vuelve a intentarlo.');
        }
        recuperados.push(...response.data);
      }

      const unicos = new Map<string, SolicitudV2Renglon>();
      for (const row of recuperados) {
        const claveNormalizada = this.normalizarClave(row.clave);
        if (!claveNormalizada || unicos.has(claveNormalizada)) continue;
        unicos.set(claveNormalizada, { ...row, claveNormalizada, cantidad: null });
      }
      if (recuperados.length !== totalEsperado || unicos.size !== totalEsperado) {
        throw new Error('No fue posible validar el universo completo. No se mostrará una carga parcial.');
      }

      this.renglones.set([...unicos.values()]);
      this.miSolicitud.set([]);
      this.seleccionCatalogo.set(new Set());
      this.vista.set('CATALOGO');
      this.cambiosSinGuardar.set(false);
      this.limpiarFiltros();
      if (borrador?.unidadId === unidad.id) await this.restaurarBorrador(borrador, unidad.id);
      this.universoCargado.set(true);
    } catch (error) {
      this.renglones.set([]);
      this.errorUniverso.set(
        error instanceof Error ? error.message : 'No fue posible cargar el universo completo.',
      );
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
      const resultados = new Map<string, { renglon: SolicitudV2Renglon | null; motivo: string }>();
      let siguiente = 0;
      const resolver = async () => {
        while (secuencia === this.secuenciaPrecarga && siguiente < claves.length) {
          const clave = claves[siguiente++];
          const local = catalogo.get(clave);
          if (local) {
            resultados.set(clave, { renglon: local, motivo: '' });
            continue;
          }
          try {
            const dato = await firstValueFrom(this.operativoApi.consultarClave(unidad.id, clave));
            const vigente = catalogo.get(this.normalizarClave(dato.clave));
            if (vigente) resultados.set(clave, { renglon: vigente, motivo: '' });
            else if (dato.estado === 'IDENTIFICADA' && !dato.perteneceUniverso) {
              resultados.set(clave, { renglon: this.crearRenglonExterno(clave, null, dato), motivo: '' });
            } else resultados.set(clave, {
              renglon: null,
              motivo: dato.estado === 'AMBIGUA' ? 'Ficha institucional ambigua.'
                : dato.perteneceUniverso ? 'La clave pertenece al universo, pero no está disponible en el catálogo activo.'
                : 'Sin ficha institucional identificable.',
            });
          } catch {
            resultados.set(clave, { renglon: null, motivo: 'No fue posible verificar la clave.' });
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
      this.vistaPreviaPrecarga.set(filas.map(fila => ({
        ...fila,
        renglon: resultados.get(fila.clave)?.renglon ?? null,
        duplicada: (repeticiones.get(identidad(fila.clave)) ?? 0) > 1,
        motivo: resultados.get(fila.clave)?.motivo ?? 'La clave está vacía o su formato no es válido.',
        cantidadActual: actuales.get(identidad(fila.clave)),
      })));
    } catch (error) {
      if (secuencia === this.secuenciaPrecarga) {
        this.errorPrecarga.set(error instanceof Error ? error.message : 'No fue posible leer la precarga.');
      }
    } finally {
      if (secuencia === this.secuenciaPrecarga) this.leyendoPrecarga.set(false);
    }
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
    this.vista.set(vista);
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

  async descargarExcel(): Promise<void> {
    if (this.descargandoExcel()) return;
    const articulos = this.articulosExportables();
    if (articulos.length === 0) {
      this.errorExcel.set('Captura al menos una cantidad en una clave identificada para descargar el Excel.');
      return;
    }

    this.descargandoExcel.set(true);
    this.errorExcel.set('');
    try {
      const buffer = await this.excel.generarExcelUsuario(this.contexto(), articulos);
      if (buffer.byteLength === 0) throw new Error('El libro generado está vacío.');
      this.excel.descargar(buffer, this.contexto(), 'USUARIO');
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
    const borrador: BorradorSolicitudV2 = {
      version: 1,
      unidadId,
      periodo: estado.contexto.periodo,
      responsableCaptura: estado.contexto.responsableCaptura,
      solicitud: estado.solicitud.map(row => ({
        claveNormalizada: row.claveNormalizada,
        cantidad: row.cantidad,
        ...(row.fueraUniverso || row.porRevisar ? { excepcion: true } : {}),
      })),
      seleccionCatalogo: [...estado.seleccion],
      vista: estado.vista,
      busqueda: estado.busqueda,
      tipoInsumo: estado.tipoInsumo,
      estadoCatalogo: estado.estadoCatalogo,
      pagina: estado.pagina,
    };
    try {
      localStorage.setItem(this.borradorKey, JSON.stringify(borrador));
    } catch {
      // La captura sigue disponible en memoria aunque el navegador rechace el almacenamiento local.
    }
  }

  private async restaurarBorrador(borrador: BorradorSolicitudV2, unidadId: number): Promise<void> {
    const catalogo = new Map(this.renglones().map(row => [row.claveNormalizada, row]));
    const filas = new Map<string, SolicitudV2Renglon>();
    for (const item of borrador.solicitud) {
      const row = catalogo.get(item.claveNormalizada);
      if (row) {
        filas.set(row.claveNormalizada, { ...row, cantidad: item.cantidad });
      } else if (item.excepcion === true) {
        let dato: SolicitudV2ClaveInstitucional | undefined;
        try {
          dato = await firstValueFrom(this.operativoApi.consultarClave(unidadId, item.claveNormalizada));
        } catch {
          // Se conserva la cantidad local para que pueda revisarse más adelante.
        }
        const externo = this.crearRenglonExterno(item.claveNormalizada, item.cantidad, dato);
        if (!filas.has(externo.claveNormalizada)) filas.set(externo.claveNormalizada, externo);
      }
    }
    this.miSolicitud.set([...filas.values()]);
    this.seleccionCatalogo.set(new Set(
      borrador.seleccionCatalogo.filter(clave => catalogo.has(clave)),
    ));
    this.busqueda.set(borrador.busqueda);
    this.tipoInsumo.set(borrador.tipoInsumo);
    this.estadoCatalogo.set(borrador.estadoCatalogo);
    this.pagina.set(Math.min(Math.max(1, borrador.pagina), this.totalPaginas()));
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
      const solicitud = value.solicitud.filter(item =>
        typeof item?.claveNormalizada === 'string'
        && (item.cantidad === null || (Number.isSafeInteger(item.cantidad) && item.cantidad! >= 0 && item.cantidad! <= 99999)),
      );
      return {
        version: 1,
        unidadId: value.unidadId!,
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

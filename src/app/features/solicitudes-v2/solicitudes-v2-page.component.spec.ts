import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import * as XLSX from 'xlsx';
import { UnidadesService } from '../../services/unidades.service';
import { FeatureFlagsService } from '../../services/feature-flags.service';
import { UniversosAbastoService } from '../../services/universos-abasto.service';
import { SolicitudesV2OperativoService } from './solicitudes-v2-operativo.service';
import { SolicitudesV2PageComponent } from './solicitudes-v2-page.component';
import { SolicitudesV2ExcelService } from './solicitudes-v2-excel.service';
import { leerPrecargaV2 } from './solicitudes-v2-precarga';

describe('Identificación en Solicitudes V2', () => {
  const borradorKey = 'solicitudes-v2:borrador:2027:v1';
  const unidad = { id: 173, nombre: 'Hospital General de Ensenada', cluesimb: 'BCIMB000010' };
  const clave = {
    clave: '010.000.0022.00', descripcion: 'Insumo de prueba', tipoInsumo: 'Medicamento',
    presentacion: 'FRASCO 10.5 ML / 5 ML.',
  };
  const directorio = [
    { ...unidad, esSegundoNivel: true },
    { cluesimb: 'BCIMB000011', esSegundoNivel: false },
    { cluesimb: 'BCIMB000012', esSegundoNivel: true },
  ];
  let fixture: ComponentFixture<SolicitudesV2PageComponent>;
  let componente: SolicitudesV2PageComponent;
  let listarClaves: jasmine.Spy;
  let consultarClave: jasmine.Spy;
  let consultarPeriodoActual: jasmine.Spy;
  let consultarRecepcionSolicitudesV2: jasmine.Spy;

  beforeEach(() => {
    localStorage.removeItem(borradorKey);
    listarClaves = jasmine.createSpy().and.returnValue(of({
      unidad, data: [clave], pagination: { total: 1, totalPages: 1 },
    }));
    consultarClave = jasmine.createSpy();
    consultarPeriodoActual = jasmine.createSpy().and.returnValue(of({ periodo: 'Diciembre 2026' }));
    consultarRecepcionSolicitudesV2 = jasmine.createSpy().and.returnValue(of({ ok: true, flags: {} }));
    TestBed.configureTestingModule({
      imports: [SolicitudesV2PageComponent],
      providers: [
        { provide: UnidadesService, useValue: { load: () => of(directorio) } },
        { provide: FeatureFlagsService, useValue: { consultarRecepcionSolicitudesV2 } },
        { provide: UniversosAbastoService, useValue: { listarUnidades: () => of({ data: [unidad] }), listarClaves } },
        { provide: SolicitudesV2OperativoService, useValue: { consultarClave, consultarPeriodoActual } },
      ],
    });
    fixture = TestBed.createComponent(SolicitudesV2PageComponent);
    componente = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => localStorage.removeItem(borradorKey));

  it('resuelve el nombre y el ID del backend y conserva cantidades entre las tres vistas', async () => {
    expect(fixture.nativeElement.querySelector('.context-grid select')).toBeNull();
    componente.actualizarClues(' bcimb000010 ');
    await componente.identificarUnidad();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('input[readonly]').value).toBe(unidad.nombre);
    expect(componente.contexto().responsableCaptura).toBe('');
    expect(componente.contexto().periodo).toBe('');

    await componente.cargarUniverso();
    expect(listarClaves).toHaveBeenCalledWith(173, { page: 1, pageSize: 100, activo: true });
    const cantidad = document.createElement('input');
    cantidad.value = '17';
    componente.actualizarCantidad(componente.renglones()[0], cantidad);
    for (const vista of ['SOLICITUD', 'REVISION', 'CATALOGO'] as const) {
      componente.cambiarVista(vista);
      fixture.detectChanges();
      expect(componente.vista()).toBe(vista);
      expect(componente.miSolicitud()[0].cantidad).toBe(17);
    }
    expect(fixture.nativeElement.querySelector('.context-grid')).toBeNull();
  });

  it('rechaza CLUES inexistentes, de Primer Nivel o sin universo habilitado', async () => {
    for (const [clues, mensaje] of [
      ['BCIMB999999', 'No se encontró'],
      ['BCIMB000011', 'Segundo Nivel'],
      ['BCIMB000012', 'no está habilitada'],
    ]) {
      componente.actualizarClues(clues);
      await componente.identificarUnidad();
      expect(componente.errorUnidades()).toContain(mensaje);
      expect(componente.contextoValido()).toBeFalse();
      await componente.cargarUniverso();
    }
    expect(listarClaves).not.toHaveBeenCalled();
  });

  it('invalida la unidad resuelta al editar la CLUES y restaura el borrador tras verificar la misma unidad', async () => {
    localStorage.setItem(borradorKey, JSON.stringify({
      version: 1, unidadId: 173, periodo: '2027-03', responsableCaptura: 'Ana',
      solicitud: [{ claveNormalizada: clave.clave, cantidad: 12 }], seleccionCatalogo: [],
    }));
    componente.actualizarClues(unidad.cluesimb);
    await componente.identificarUnidad();
    componente.actualizarClues('BCIMB000011');
    expect(componente.contextoValido()).toBeFalse();
    componente.actualizarClues(unidad.cluesimb);
    await componente.identificarUnidad();
    await componente.cargarUniverso();
    expect(componente.contexto().responsableCaptura).toBe('Ana');
    expect(componente.miSolicitud()[0].cantidad).toBe(12);
  });

  async function abrirCatalogo(): Promise<void> {
    componente.actualizarClues(unidad.cluesimb);
    await componente.identificarUnidad();
    await componente.cargarUniverso();
  }

  it('muestra el periodo de Express y el tipo Ordinaria en Revisión sin controles editables', async () => {
    localStorage.setItem(borradorKey, JSON.stringify({
      version: 1, unidadId: 173, periodo: '2027-03',
      solicitud: [{ claveNormalizada: clave.clave, cantidad: 12 }], seleccionCatalogo: [], vista: 'REVISION',
    }));
    expect(consultarPeriodoActual).not.toHaveBeenCalled();
    await abrirCatalogo();
    fixture.detectChanges();
    const contexto = fixture.nativeElement.querySelector('.review-context');
    expect(consultarPeriodoActual).toHaveBeenCalledTimes(1);
    expect(contexto.textContent).toContain('Diciembre 2026');
    expect(contexto.textContent).toContain('Ordinaria');
    expect(contexto.textContent).not.toContain('2027-03');
    expect(contexto.querySelector('input, select, textarea')).toBeNull();
    expect(componente.miSolicitud()[0].cantidad).toBe(12);
  });

  it('muestra un error sin usar el periodo del borrador y permite reintentar', async () => {
    consultarPeriodoActual.and.returnValue(throwError(() => new Error('Sin conexión')));
    await abrirCatalogo();
    componente.actualizarCantidad(componente.renglones()[0], cantidad('4'));
    componente.cambiarVista('REVISION');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.review-summary [role="alert"]').textContent)
      .toContain('No fue posible consultar el periodo automático');
    expect(fixture.nativeElement.querySelector('.review-context').textContent).toContain('No disponible');
    consultarPeriodoActual.and.returnValue(of({ periodo: 'Enero 2027' }));
    componente.reintentarPeriodoRevision();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.review-context').textContent).toContain('Enero 2027');
    expect(componente.miSolicitud()[0].cantidad).toBe(4);
  });

  it('muestra recepción habilitada sólo con respuesta afirmativa para la CLUES institucional', async () => {
    consultarRecepcionSolicitudesV2.and.returnValue(of({
      ok: true, flags: { SEGUNDO_NIVEL_SOLICITUDES_V2_ENABLED: true },
    }));
    await abrirCatalogo();
    fixture.detectChanges();
    expect(consultarRecepcionSolicitudesV2).toHaveBeenCalledOnceWith(unidad.cluesimb);
    expect(fixture.nativeElement.querySelector('[data-estado-recepcion]').textContent)
      .toContain('Recepción de solicitudes habilitada');
  });

  it('al fallar la consulta conserva el borrador y permite importar y exportar Excel', async () => {
    consultarRecepcionSolicitudesV2.and.returnValue(throwError(() => new Error('Sin conexión')));
    localStorage.setItem(borradorKey, JSON.stringify({
      version: 1, unidadId: 173, periodo: '',
      solicitud: [{ claveNormalizada: clave.clave, cantidad: 12 }], seleccionCatalogo: [],
    }));
    await abrirCatalogo();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-estado-recepcion]').textContent)
      .toContain('Recepción de solicitudes cerrada');
    expect(componente.miSolicitud()[0].cantidad).toBe(12);
    await previsualizar(excel([['Clave', 'Cantidad'], [clave.clave, 18]]));
    componente.autorizarReemplazoPrecarga(clave.clave, true);
    componente.aplicarPrecarga();
    fixture.detectChanges();
    expect(componente.miSolicitud()[0].cantidad).toBe(18);
    expect(localStorage.getItem(borradorKey)).toContain('"cantidad":18');
    const descarga = spyOn(SolicitudesV2ExcelService.prototype, 'descargar');
    await componente.descargarExcel();
    expect(descarga).toHaveBeenCalledTimes(1);
  });

  function consultarComo(codigo: string, datos: Record<string, unknown> = {}): void {
    consultarClave.and.returnValue(of({
      clave: codigo, estado: 'IDENTIFICADA', descripcion: 'Ficha institucional',
      presentacion: 'Caja', tipoInsumo: 'Medicamento', cpm: null,
      perteneceUniverso: false, correspondenciaArticulo: true, ...datos,
    }));
    componente.actualizarClaveExterna(codigo);
  }

  function cantidad(valor: string): HTMLInputElement {
    const input = document.createElement('input');
    input.value = valor;
    return input;
  }

  it('mantiene las claves del universo en su flujo y rechaza fichas inexistentes o ambiguas', async () => {
    await abrirCatalogo();
    componente.actualizarClaveExterna(clave.clave);
    await componente.buscarClaveExterna();
    expect(componente.mensajeClaveExterna()).toContain('pertenece al universo');
    expect(consultarClave).not.toHaveBeenCalled();

    for (const estado of ['NO_IDENTIFICADA', 'AMBIGUA']) {
      consultarComo('010.000.9999', { estado });
      await componente.buscarClaveExterna();
      expect(componente.mensajeClaveExterna()).toContain('Clave por revisar');
      componente.agregarClaveExterna(cantidad('3'));
    }
    expect(componente.miSolicitud()).toEqual([]);
    expect(componente.articulosExportables()).toEqual([]);
  });

  it('agrega una clave estatal identificada sin inferir clasificación ni CPM', async () => {
    await abrirCatalogo();
    consultarComo('160.000.0001', { tipoInsumo: null });
    await componente.buscarClaveExterna();
    componente.agregarClaveExterna(cantidad('25'));
    fixture.detectChanges();
    const fila = componente.miSolicitud()[0];
    expect(fila).toEqual(jasmine.objectContaining({
      clave: '160.000.0001', cantidad: 25, tipoInsumo: null, cpm: null, fueraUniverso: true,
    }));
    expect(fixture.nativeElement.textContent).toContain('Sin CPM registrado');
    expect(fixture.nativeElement.textContent).toContain('Fuera del universo');
    expect(componente.articulosExportables()).toEqual([fila]);
    expect(componente.articulosAnalizables()).toEqual([]);
  });

  it('conserva el CPM registrado como referencia y la excepción en Revisión y al restaurar el borrador', async () => {
    await abrirCatalogo();
    consultarComo('010.000.9000', { cpm: 2 });
    await componente.buscarClaveExterna();
    componente.agregarClaveExterna(cantidad('250'));
    expect(componente.miSolicitud()[0].cpmRegistrado).toBeTrue();

    componente.cambiarVista('CATALOGO');
    componente.actualizarClaveExterna('010.000.9000');
    await componente.buscarClaveExterna();
    expect(componente.mensajeClaveExterna()).toContain('ya está en Mi solicitud');
    componente.agregarClaveExterna(cantidad('500'));
    expect(componente.miSolicitud().length).toBe(1);
    expect(componente.miSolicitud()[0].cantidad).toBe(250);
    componente.actualizarCantidad(componente.miSolicitud()[0], cantidad('300'));

    componente.cambiarVista('REVISION');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Fuera del universo');
    expect(fixture.nativeElement.textContent).toContain('CPM registrado: 2');
    expect(localStorage.getItem(borradorKey)).toContain('"excepcion":true');
    componente.volverAIdentificacion();
    await abrirCatalogo();
    expect(componente.miSolicitud()[0]).toEqual(jasmine.objectContaining({ cantidad: 300, fueraUniverso: true }));
    expect(componente.vista()).toBe('REVISION');
  });

  function excel(filas: unknown[][], formato: 'xlsx' | 'xls' = 'xlsx', hoja = 'Solicitudes'): File {
    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet(filas), hoja);
    return new File([XLSX.write(libro, { bookType: formato === 'xls' ? 'biff8' : 'xlsx', type: 'array' })], `precarga.${formato}`);
  }

  async function previsualizar(archivo: File): Promise<void> {
    const input = document.createElement('input');
    input.type = 'file';
    Object.defineProperty(input, 'files', { value: [archivo] });
    componente.mostrandoPrecarga.set(true);
    await componente.prepararPrecarga(input);
    fixture.detectChanges();
  }

  it('lee la precarga antigua en XLSX, XLS y CSV y acepta encabezados tras un preámbulo', async () => {
    const datos = [['clave', 'ven', 'descripcion', 'unidadMedida', 'cantidad'], [clave.clave, 'V', 'Ficha', 'Pieza', 8]];
    for (const archivo of [
      excel(datos), excel(datos, 'xls'),
      new File([`clave,cantidad\n${clave.clave},8\n`], 'precarga.csv'),
      excel([['SOLICITUD DE INSUMOS'], [], ['No.', 'Clave CNIS', 'Descripción', 'Cantidad solicitada'], [1, clave.clave, 'Ficha', 8]]),
    ]) {
      const [fila] = await leerPrecargaV2(archivo);
      expect(fila).toEqual(jasmine.objectContaining({ clave: clave.clave, cantidad: 8 }));
    }
  });

  it('bloquea duplicados, desconocidas, ambiguas y cantidades inválidas y permite cancelar sin cambiar el borrador', async () => {
    await abrirCatalogo();
    componente.actualizarCantidad(componente.renglones()[0], cantidad('10'));
    consultarClave.and.callFake((_unidad, codigo: string) => of({
      clave: codigo, estado: codigo.endsWith('0002') ? 'AMBIGUA'
        : codigo.endsWith('0003') ? 'NO_IDENTIFICADA' : 'IDENTIFICADA',
      descripcion: 'Ficha', presentacion: null, tipoInsumo: null, cpm: null,
      perteneceUniverso: false, correspondenciaArticulo: true,
    }));
    await previsualizar(excel([
      ['Clave', 'Cantidad'], [clave.clave, 12], ['160.000.0001', 5], ['160.000.0001', 6],
      ['160.000.0002', 7], ['160.000.0003', 8], ['160.000.0004', '4 piezas'],
    ]));
    expect(componente.resumenPrecarga()).toEqual({
      filas: 6, identificadas: 3, dentro: 1, fuera: 2, porRevisar: 2, duplicadas: 2, invalidas: 1,
    });
    expect(componente.aplicablesPrecarga()).toEqual([]);
    expect(fixture.nativeElement.textContent).toContain('Actual: 10');
    componente.cerrarPrecarga();
    expect(componente.miSolicitud()[0].cantidad).toBe(10);
    expect(componente.vistaPreviaPrecarga()).toEqual([]);
  });

  it('sólo reemplaza cantidades autorizadas e incorpora excepciones verificadas al borrador', async () => {
    await abrirCatalogo();
    componente.actualizarCantidad(componente.renglones()[0], cantidad('10'));
    consultarComo('160.000.0001', { tipoInsumo: null, cpm: null });
    const archivo = excel([['Clave', 'Cantidad', 'Condición en el universo'],
      [clave.clave, 11, 'Fuera del universo'], ['160.000.0001', 0, 'Dentro del universo']]);
    await previsualizar(archivo);
    componente.aplicarPrecarga();
    expect(componente.miSolicitud().map(row => row.cantidad)).toEqual([10, 0]);
    expect(componente.miSolicitud()[1].fueraUniverso).toBeTrue();

    await previsualizar(archivo);
    componente.autorizarReemplazoPrecarga(clave.clave, true);
    componente.aplicarPrecarga();
    fixture.detectChanges();
    expect(componente.miSolicitud().map(row => row.cantidad)).toEqual([11, 0]);
    expect(localStorage.getItem(borradorKey)).toContain('"excepcion":true');
  });

  it('reimporta el Excel real de V2 con CLUES, excepciones y cantidades intactas', async () => {
    await abrirCatalogo();
    componente.actualizarCantidad(componente.renglones()[0], cantidad('10'));
    consultarComo('160.000.0001');
    await componente.buscarClaveExterna();
    componente.agregarClaveExterna(cantidad('0'));
    const buffer = await new SolicitudesV2ExcelService().generarExcelUsuario(
      componente.contexto(), componente.articulosExportables(),
    );
    const hoja = XLSX.read(buffer, { type: 'array' }).Sheets['Lista de necesidades'];
    expect(hoja['B4'].v).toBe(unidad.cluesimb);
    expect(hoja['C11'].v).toBe(clave.presentacion);
    expect(hoja['E12'].v).toBe('Fuera del universo');
    const filas = await leerPrecargaV2(new File([buffer], 'v2.xlsx'));
    expect(filas.map(({ clave, cantidad }) => [clave, cantidad])).toEqual([[clave.clave, 10], ['160.000.0001', 0]]);
  });

  it('conserva el cero numérico y rechaza decimales, fechas, fórmulas y cantidades fuera de rango', async () => {
    const filas = await leerPrecargaV2(excel([
      ['Clave', 'Cantidad'], [clave.clave, 0], [clave.clave, 1.5], [clave.clave, 100000],
      [clave.clave, '1,200'], [clave.clave, -1], [clave.clave, new Date(2026, 4, 2)],
      [clave.clave, { t: 'n', f: '2+2', v: 4 }],
    ]));
    expect(filas.map(f => f.cantidad)).toEqual([0, null, null, null, null, null, null]);
    await expectAsync(leerPrecargaV2(excel([['Clave', 'Cantidad', 'Total'], [clave.clave, 1, 2]])))
      .toBeRejectedWithError(/varias columnas/);
  });
});

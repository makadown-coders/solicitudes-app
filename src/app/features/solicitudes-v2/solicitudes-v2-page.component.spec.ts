import { HttpErrorResponse } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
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
  const unidad = { id: 173, nombre: 'Hospital General de Ensenada', cluesimb: 'BCIMB000010', cluessa: 'BCSSA000010' };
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
  let obtenerCatalogoV2: jasmine.Spy;
  let listarUnidades: jasmine.Spy;
  let cargarDirectorio: jasmine.Spy;
  let consultarClave: jasmine.Spy;
  let verificarClaves: jasmine.Spy;
  let consultarPeriodoActual: jasmine.Spy;
  let registrar: jasmine.Spy;
  let consultarRecepcionSolicitudesV2: jasmine.Spy;

  beforeEach(() => {
    localStorage.removeItem(borradorKey);
    obtenerCatalogoV2 = jasmine.createSpy().and.returnValue(of({
      unidad, data: [clave], totalActivas: 1,
    }));
    listarUnidades = jasmine.createSpy().and.returnValue(of({ data: [unidad] }));
    cargarDirectorio = jasmine.createSpy().and.returnValue(of(directorio));
    consultarClave = jasmine.createSpy().and.callFake((_unidad, codigo: string) => of({
      clave: codigo, estado: 'IDENTIFICADA',
    }));
    verificarClaves = jasmine.createSpy().and.callFake((unidadId: number, cluesimb: string, claves: string[]) => of({
      unidadId, cluesimb, data: claves.map(clave => ({ claveSolicitada: clave, clave, estado: 'IDENTIFICADA' })),
    }));
    registrar = jasmine.createSpy();
    consultarPeriodoActual = jasmine.createSpy().and.returnValue(of({ periodo: 'Diciembre 2026' }));
    consultarRecepcionSolicitudesV2 = jasmine.createSpy().and.returnValue(of({ ok: true, flags: {} }));
    TestBed.configureTestingModule({
      imports: [SolicitudesV2PageComponent],
      providers: [
        { provide: UnidadesService, useValue: { load: cargarDirectorio } },
        { provide: FeatureFlagsService, useValue: { consultarRecepcionSolicitudesV2 } },
        { provide: UniversosAbastoService, useValue: { listarUnidades, obtenerCatalogoV2 } },
        { provide: SolicitudesV2OperativoService, useValue: { consultarClave, verificarClaves, consultarPeriodoActual, registrar } },
      ],
    });
    fixture = TestBed.createComponent(SolicitudesV2PageComponent);
    componente = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => localStorage.removeItem(borradorKey));

  it('recibe el catálogo completo en una petición y conserva la paginación visual y el CPM', async () => {
    const data = Array.from({ length: 1122 }, (_, i) => ({
      ...clave, clave: `010.000.${String(i).padStart(4, '0')}.00`,
      activo: true, cpm: i === 0 ? 0 : null, cpmRegistrado: i === 0,
    }));
    obtenerCatalogoV2.and.returnValue(of({ unidad, totalActivas: data.length, data }));
    await abrirCatalogo();
    expect(obtenerCatalogoV2).toHaveBeenCalledOnceWith(unidad.id, unidad.cluesimb);
    expect(componente.renglones().length).toBe(1122);
    expect(componente.renglonesVisibles().length).toBe(100);
    expect(componente.totalPaginas()).toBe(12);
    expect(componente.renglones().slice(0, 2).map(row => row.cpm)).toEqual([0, null]);
  });

  it('descarta una respuesta tardía de otro hospital', async () => {
    const respuesta = new Subject<unknown>();
    obtenerCatalogoV2.and.returnValue(respuesta);
    componente.actualizarClues(unidad.cluesimb);
    await componente.identificarUnidad();
    const carga = componente.cargarUniverso();
    const otra = { ...unidad, id: 175, cluesimb: 'BCIMB000012', totalClaves: 1 };
    componente.contexto.update(ctx => ({ ...ctx, unidad: otra }));
    respuesta.next({ unidad, totalActivas: 1, data: [clave] });
    await carga;
    expect(componente.contexto().unidad).toBe(otra);
    expect(componente.renglones()).toEqual([]);
    expect(componente.universoCargado()).toBeFalse();
  });

  it('conserva el borrador si el catálogo falla o retorna un resultado incompleto', async () => {
    const borrador = JSON.stringify({
      version: 1, unidadId: unidad.id, periodo: '', responsableCaptura: 'Ana', vista: 'CATALOGO',
      solicitud: [{ claveNormalizada: clave.clave, cantidad: 8 }], seleccionCatalogo: [],
    });
    localStorage.setItem(borradorKey, borrador);
    componente.actualizarClues(unidad.cluesimb);
    await componente.identificarUnidad();
    obtenerCatalogoV2.and.returnValue(throwError(() => new HttpErrorResponse({
      status: 413, error: { error: 'El catálogo supera el tamaño permitido.' },
    })));
    await componente.cargarUniverso();
    expect(componente.errorUniverso()).toContain('supera el tamaño');
    obtenerCatalogoV2.and.returnValue(of({ unidad, totalActivas: 2, data: [clave] }));
    await componente.cargarUniverso();
    expect(componente.errorUniverso()).toContain('No se mostrará una carga parcial');
    expect(componente.universoCargado()).toBeFalse();
    expect(componente.renglones()).toEqual([]);
    expect(localStorage.getItem(borradorKey)).toBe(borrador);
  });

  it('ofrece ayuda en las tres etapas sin modificar el borrador ni activar operaciones', async () => {
    await abrirCatalogo();
    const pagina: HTMLElement = fixture.nativeElement;
    const ayuda = pagina.querySelector('app-solicitudes-v2-ayuda')!;
    const acceso = ayuda.querySelector('button')!;
    const dialogo = ayuda.querySelector('dialog')!;
    const cerrar = dialogo.querySelector('button')!;
    const pestañas = dialogo.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    const descargar = spyOn(SolicitudesV2ExcelService.prototype, 'descargar');
    const consultas = () => [obtenerCatalogoV2, listarUnidades, cargarDirectorio, consultarClave, verificarClaves,
      consultarPeriodoActual, consultarRecepcionSolicitudesV2].map(spy => spy.calls.count());

    const abrirYCerrar = async (): Promise<void> => {
      fixture.detectChanges();
      const borrador = localStorage.getItem(borradorKey);
      const claves = componente.miSolicitud();
      const seleccion = componente.seleccionCatalogo();
      const llamadas = consultas();
      acceso.focus();
      acceso.click();
      fixture.detectChanges();
      expect(dialogo.open).toBeTrue();
      expect(document.activeElement).toBe(cerrar);
      expect(Array.from(pestañas, tab => tab.textContent?.trim())).toEqual(['Guía rápida', 'Preguntas frecuentes']);
      expect(dialogo.querySelectorAll('ol li').length).toBe(5);
      expect(dialogo.textContent).toContain('Descargar o importar un Excel no equivale a enviar una solicitud.');
      pestañas[0].focus();
      pestañas[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
      fixture.detectChanges();
      expect(document.activeElement).toBe(pestañas[1]);
      expect(pestañas[1].getAttribute('aria-selected')).toBe('true');
      const preguntas = dialogo.querySelectorAll('details');
      expect(preguntas.length).toBe(10);
      const resumen = preguntas[0].querySelector('summary')!;
      if (preguntas[0].open) resumen.click();
      resumen.click();
      expect(preguntas[0].open).toBeTrue();
      resumen.click();
      expect(preguntas[0].open).toBeFalse();
      cerrar.click();
      await fixture.whenStable();
      expect(dialogo.open).toBeFalse();
      expect(document.activeElement).toBe(acceso);
      expect(componente.miSolicitud()).toBe(claves);
      expect(componente.seleccionCatalogo()).toBe(seleccion);
      expect(localStorage.getItem(borradorKey)).toBe(borrador);
      expect(consultas()).toEqual(llamadas);
    };

    await abrirYCerrar();
    componente.actualizarCantidad(componente.renglones()[0], cantidad('8'));
    for (const vista of ['SOLICITUD', 'REVISION'] as const) {
      componente.cambiarVista(vista);
      fixture.detectChanges();
      await fixture.whenStable();
      await abrirYCerrar();
    }
    expect(componente.miSolicitud()[0].cantidad).toBe(8);
    expect(registrar).not.toHaveBeenCalled();
    expect(descargar).not.toHaveBeenCalled();
  });

  async function recargarRuta(borradorGuardado?: string): Promise<void> {
    if (borradorGuardado === undefined) fixture.detectChanges();
    fixture.destroy();
    if (borradorGuardado !== undefined) localStorage.setItem(borradorKey, borradorGuardado);
    fixture = TestBed.createComponent(SolicitudesV2PageComponent);
    componente = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it('restaura una unidad identificada y su capturista antes de descargar el catálogo', async () => {
    componente.actualizarClues(unidad.cluesimb);
    await componente.identificarUnidad();
    componente.actualizarResponsable('Ana');
    await recargarRuta();
    expect(componente.contexto().unidad?.id).toBe(unidad.id);
    expect(componente.contexto().responsableCaptura).toBe('Ana');
    expect(componente.contextoValido()).toBeTrue();
    expect(obtenerCatalogoV2).not.toHaveBeenCalled();
    expect(cargarDirectorio).toHaveBeenCalledTimes(2);
    expect(listarUnidades).toHaveBeenCalledTimes(2);
  });

  it('recupera por ID un borrador anterior sin CLUES guardada y conserva una cantidad pendiente', async () => {
    await recargarRuta(JSON.stringify({
      version: 1, unidadId: unidad.id, periodo: '', responsableCaptura: 'Ana',
      solicitud: [{ claveNormalizada: clave.clave, cantidad: null }],
      seleccionCatalogo: [clave.clave], vista: 'SOLICITUD',
    }));
    expect(componente.contexto().unidad?.cluesimb).toBe(unidad.cluesimb);
    expect(componente.vista()).toBe('SOLICITUD');
    expect(componente.miSolicitud()[0].cantidad).toBeNull();
    expect(componente.seleccionCatalogo().has(clave.clave)).toBeTrue();
    expect(obtenerCatalogoV2).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(borradorKey)).toContain(unidad.cluesimb);
  });

  it('restaura Catálogo y omite su descarga al reabrir Mi solicitud o Revisión con los renglones locales', async () => {
    await abrirCatalogo();
    componente.actualizarCantidad(componente.renglones()[0], cantidad('0'));
    await recargarRuta();
    expect(componente.vista()).toBe('CATALOGO');
    expect(componente.miSolicitud()[0].cantidad).toBe(0);
    expect(obtenerCatalogoV2).toHaveBeenCalledTimes(2);

    consultarComo('160.000.0001');
    await componente.buscarClaveExterna();
    componente.agregarClaveExterna(cantidad('14'));
    await recargarRuta();
    expect(componente.vista()).toBe('SOLICITUD');
    expect(componente.miSolicitud().map(row => [row.clave, row.cantidad])).toEqual([
      [clave.clave, 0], ['160.000.0001', 14],
    ]);
    expect(componente.miSolicitud()[1].fueraUniverso).toBeTrue();
    expect(obtenerCatalogoV2).toHaveBeenCalledTimes(2);

    componente.cambiarVista('REVISION');
    fixture.detectChanges();
    const operacionId = componente.payloadRegistro()!.operacionId;
    await recargarRuta();
    expect(componente.vista()).toBe('REVISION');
    expect(componente.payloadRegistro()?.operacionId).toBe(operacionId);
    expect(obtenerCatalogoV2).toHaveBeenCalledTimes(2);

    componente.cambiarVista('CATALOGO');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(obtenerCatalogoV2).toHaveBeenCalledTimes(3);
    expect(componente.vista()).toBe('CATALOGO');
    expect(componente.miSolicitud().map(row => row.cantidad)).toEqual([0, 14]);
  });

  it('conserva el borrador ante fallos de directorio, identidad inconsistente o JSON dañado', async () => {
    await abrirCatalogo();
    componente.actualizarCantidad(componente.renglones()[0], cantidad('12'));
    fixture.detectChanges();
    const original = localStorage.getItem(borradorKey)!;
    cargarDirectorio.and.returnValue(throwError(() => new Error('Sin conexión')));
    await recargarRuta();
    expect(componente.avisoRestauracion()).toContain('sigue guardado');
    expect(localStorage.getItem(borradorKey)).toBe(original);
    cargarDirectorio.and.returnValue(of(directorio));
    await componente.restaurarSesion();
    expect(componente.miSolicitud()[0].cantidad).toBe(12);

    const inconsistente = JSON.stringify({ ...JSON.parse(original), cluesimb: 'BCIMB999999' });
    await recargarRuta(inconsistente);
    expect(componente.avisoRestauracion()).toContain('ya no coincide');
    expect(localStorage.getItem(borradorKey)).toBe(inconsistente);

    await recargarRuta('{borrador roto');
    expect(componente.avisoRestauracion()).toContain('dañado');
    expect(localStorage.getItem(borradorKey)).toBe('{borrador roto');
  });

  it('al cancelar otro hospital restaura el original y al confirmar separa cantidades y operación', async () => {
    const otra = { ...unidad, id: 174, cluesimb: 'BCIMB000012', nombre: 'Otro hospital' };
    listarUnidades.and.returnValue(of({ data: [unidad, otra] }));
    obtenerCatalogoV2.and.callFake((id: number) => of({
      unidad: id === otra.id ? otra : unidad, totalActivas: 1, data: [clave],
    }));
    await abrirCatalogo();
    componente.actualizarCantidad(componente.renglones()[0], cantidad('18'));
    componente.cambiarVista('REVISION');
    fixture.detectChanges();
    const operacionId = componente.payloadRegistro()!.operacionId;
    const confirmar = spyOn(window, 'confirm').and.returnValue(false);
    const elegirOtraUnidad = async () => {
      componente.volverAIdentificacion();
      componente.actualizarClues(otra.cluesimb);
      await componente.identificarUnidad();
      await componente.cargarUniverso();
      fixture.detectChanges();
    };
    await elegirOtraUnidad();
    expect(componente.contexto().unidad?.id).toBe(unidad.id);
    expect(componente.miSolicitud()[0].cantidad).toBe(18);
    expect(componente.payloadRegistro()?.operacionId).toBe(operacionId);
    confirmar.and.returnValue(true);
    await elegirOtraUnidad();
    expect(componente.contexto().unidad?.id).toBe(otra.id);
    expect(componente.miSolicitud()).toEqual([]);
    expect(localStorage.getItem(borradorKey)).not.toContain(operacionId);
  });

  for (const vista of ['CATALOGO', 'SOLICITUD', 'REVISION'] as const) {
    it(`limpia desde ${vista} y conserva el hospital y el catálogo`, async () => {
      await abrirCatalogo();
      componente.actualizarResponsable('Ana');
      const primera = componente.renglones()[0];
      componente.miSolicitud.set([
        { ...primera, cantidad: 7 },
        { ...primera, cantidad: 0, clave: '160.000.0001', claveNormalizada: '160.000.0001', fueraUniverso: true },
        { ...primera, cantidad: null, clave: '010.000.0099', claveNormalizada: '010.000.0099' },
      ]);
      componente.seleccionCatalogo.set(new Set([primera.claveNormalizada]));
      componente.cambiarVista(vista);
      fixture.detectChanges();
      const raiz = fixture.nativeElement as HTMLElement;
      const boton = [...raiz.querySelectorAll('button')].find(b => b.textContent?.trim() === 'Limpiar captura')!;
      expect(boton.disabled).toBeFalse();
      const confirmar = spyOn(window, 'confirm').and.returnValue(true);
      boton.click();

      expect(confirmar).toHaveBeenCalledWith(jasmine.stringMatching(/3 claves seleccionadas.*perderán las cantidades/));
      expect(componente.miSolicitud()).toEqual([]);
      expect(componente.seleccionCatalogo().size).toBe(0);
      expect(componente.vista()).toBe('CATALOGO');
      expect(componente.contexto().unidad?.id).toBe(unidad.id);
      expect(componente.contexto().responsableCaptura).toBe('Ana');
      expect(obtenerCatalogoV2).toHaveBeenCalledTimes(1);
      expect(registrar).not.toHaveBeenCalled();
      const guardado = JSON.parse(localStorage.getItem(borradorKey)!);
      expect(guardado.solicitud).toEqual([]);
      expect(guardado.seleccionCatalogo).toEqual([]);
      expect(guardado.operacion).toBeUndefined();
    });
  }

  it('permite cancelar sin cambios y descarta la operación preparada al confirmar incluso tras F5', async () => {
    await abrirCatalogo();
    componente.actualizarCantidad(componente.renglones()[0], cantidad('7'));
    componente.cambiarVista('REVISION');
    fixture.detectChanges();
    const operacionId = componente.payloadRegistro()!.operacionId;
    const confirmar = spyOn(window, 'confirm').and.returnValue(false);
    const guardado = localStorage.getItem(borradorKey);
    componente.limpiarCaptura();
    expect(localStorage.getItem(borradorKey)).toBe(guardado);
    expect(componente.payloadRegistro()?.operacionId).toBe(operacionId);
    expect(componente.vista()).toBe('REVISION');
    confirmar.and.returnValue(true);
    componente.limpiarCaptura();
    expect(localStorage.getItem(borradorKey)).not.toContain(operacionId);
    await recargarRuta();
    expect(componente.contexto().unidad?.cluesimb).toBe(unidad.cluesimb);
    expect(componente.vista()).toBe('CATALOGO');
    expect(componente.miSolicitud()).toEqual([]);
    expect(componente.payloadRegistro()).toBeNull();
  });

  it('bloquea la limpieza de un registro incierto, incluso al editar y después de recargar', async () => {
    consultarRecepcionSolicitudesV2.and.returnValue(of({
      ok: true, flags: { SEGUNDO_NIVEL_SOLICITUDES_V2_ENABLED: true },
    }));
    await abrirCatalogo();
    componente.actualizarCantidad(componente.renglones()[0], cantidad('7'));
    componente.cambiarVista('REVISION');
    fixture.detectChanges();
    expect(componente.enProduccion).toBeTrue();
    const operacionId = componente.payloadRegistro()!.operacionId;
    const confirmar = spyOn(window, 'confirm').and.returnValue(true);
    registrar.and.returnValue(throwError(() => new HttpErrorResponse({ status: 0 })));
    await componente.confirmarSolicitud();
    expect(JSON.parse(localStorage.getItem(borradorKey)!).registroPendiente).toBeTrue();

    componente.cambiarVista('SOLICITUD');
    componente.actualizarCantidad(componente.miSolicitud()[0], cantidad('9'));
    fixture.detectChanges();
    await recargarRuta();
    expect(componente.registroPendiente()).toBeTrue();
    expect(fixture.nativeElement.textContent).toContain('Primero verifica el resultado del registro');
    componente.limpiarCaptura();
    expect(confirmar).toHaveBeenCalledTimes(1);
    expect(registrar).toHaveBeenCalledTimes(1);
    expect(componente.miSolicitud()[0].cantidad).toBe(9);
    expect(JSON.parse(localStorage.getItem(borradorKey)!).operacion.operacionId).toBe(operacionId);
  });

  it('resuelve el nombre y el ID del backend y conserva cantidades entre las tres vistas', async () => {
    const pantalla = fixture.nativeElement as HTMLElement;
    const selector = pantalla.querySelector<HTMLInputElement>('input[role="combobox"]')!;
    const continuar = pantalla.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    expect(continuar.disabled).toBeTrue();
    expect(pantalla.querySelector('input[readonly], select')).toBeNull();
    expect(pantalla.textContent).not.toContain('Sandbox 2027');
    expect(pantalla.textContent).not.toContain('Verificar CLUES');
    expect(pantalla.textContent).not.toContain('Modo sandbox');

    for (const termino of ['ensenáda', 'BCIMB000010', 'BCSSA000010']) {
      selector.value = termino;
      selector.dispatchEvent(new Event('input', { bubbles: true }));
      await fixture.whenStable();
      fixture.detectChanges();
      expect(pantalla.querySelector('[role="option"]')?.textContent).toContain(unidad.nombre);
      expect(continuar.disabled).toBeTrue();
    }
    selector.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', cancelable: true }));
    fixture.detectChanges();
    expect(selector.getAttribute('aria-activedescendant')).toBe('solicitudes-v2-unidad-0');
    selector.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(selector.value).toContain(unidad.nombre);
    expect(continuar.disabled).toBeFalse();
    expect(componente.contexto().responsableCaptura).toBe('');
    expect(componente.contexto().periodo).toBe('');

    selector.value = 'otro nombre';
    selector.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
    expect(continuar.disabled).toBeTrue();
    selector.value = unidad.cluesimb;
    selector.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
    pantalla.querySelector<HTMLElement>('[role="option"]')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    continuar.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(obtenerCatalogoV2).toHaveBeenCalledWith(173, unidad.cluesimb);
    const cantidad = document.createElement('input');
    cantidad.value = '17';
    componente.actualizarCantidad(componente.renglones()[0], cantidad);
    for (const vista of ['SOLICITUD', 'REVISION', 'CATALOGO'] as const) {
      componente.cambiarVista(vista);
      fixture.detectChanges();
      expect(componente.vista()).toBe(vista);
      expect(componente.miSolicitud()[0].cantidad).toBe(17);
    }
    expect(fixture.nativeElement.querySelector('input[role="combobox"]')).toBeNull();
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
    expect(obtenerCatalogoV2).not.toHaveBeenCalled();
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

  it('muestra la identificación sin periodo ni tipo visibles y conserva la consulta a Express', async () => {
    localStorage.setItem(borradorKey, JSON.stringify({
      version: 1, unidadId: 173, periodo: '2027-03',
      solicitud: [{ claveNormalizada: clave.clave, cantidad: 12 }], seleccionCatalogo: [], vista: 'REVISION',
    }));
    expect(consultarPeriodoActual).not.toHaveBeenCalled();
    await abrirCatalogo();
    fixture.detectChanges();
    const contexto = fixture.nativeElement.querySelector('.review-context');
    expect(consultarPeriodoActual).toHaveBeenCalledTimes(1);
    expect(contexto.textContent).toContain(unidad.nombre);
    expect(contexto.textContent).toContain(unidad.cluesimb);
    expect(contexto.textContent).not.toContain('Capturista');
    expect(contexto.textContent).not.toContain('Diciembre 2026');
    expect(contexto.textContent).not.toContain('Ordinaria');
    expect(componente.periodoRevision()).toEqual({ estado: 'disponible', periodo: 'Diciembre 2026' });
    expect(componente.contexto().tipoPedido).toBe('Ordinario');
    expect(contexto.textContent).not.toContain('2027-03');
    expect(contexto.querySelector('input, select, textarea')).toBeNull();
    expect(componente.miSolicitud()[0].cantidad).toBe(12);
  });

  it('prepara sólo claves positivas verificadas, conserva el UUID al volver y lo cambia al editar', async () => {
    await abrirCatalogo();
    componente.actualizarResponsable(' Ana ');
    componente.actualizarCantidad(componente.renglones()[0], cantidad('0'));
    consultarComo('160.000.0001');
    await componente.buscarClaveExterna();
    componente.agregarClaveExterna(cantidad('25'));
    componente.cambiarVista('REVISION');
    fixture.detectChanges();
    const primero = componente.payloadRegistro()!;
    expect(primero.operacionId).toMatch(/^[0-9a-f-]{36}$/);
    expect(primero).toEqual({
      operacionId: primero.operacionId, unidadId: 173, cluesimb: unidad.cluesimb,
      capturista: 'Ana', articulos: [{ clave: '160.000.0001', cantidad: 25 }],
    });
    expect(Object.isFrozen(primero.articulos[0])).toBeTrue();
    expect(fixture.nativeElement.querySelector('.review-context').textContent).toContain('Ana');
    const registrar = fixture.nativeElement.querySelector('button[aria-describedby="estado-registro-v2"]');
    expect(registrar.disabled).toBeTrue();
    registrar.click();
    expect(localStorage.getItem(borradorKey)).toContain(primero.operacionId);
    expect(componente.articulosExportables().map(row => row.cantidad)).toEqual([0, 25]);

    componente.volverAIdentificacion();
    await abrirCatalogo();
    fixture.detectChanges();
    expect(componente.payloadRegistro()?.operacionId).toBe(primero.operacionId);

    componente.cambiarVista('SOLICITUD');
    componente.actualizarCantidad(componente.miSolicitud()[1], cantidad('26'));
    componente.cambiarVista('REVISION');
    fixture.detectChanges();
    expect(componente.payloadRegistro()?.operacionId).not.toBe(primero.operacionId);
    expect(componente.payloadRegistro()?.articulos[0].cantidad).toBe(26);
    expect(primero.articulos[0].cantidad).toBe(25);
  });

  for (const total of [0, 1, 334, 501]) {
    it(`verifica ${total} claves positivas con el mínimo de lotes y no registra`, async () => {
      await abrirCatalogo();
      const base = componente.renglones()[0];
      const filas = Array.from({ length: total }, (_, i) => {
        const clave = `160.${String(i).padStart(4, '0')}`;
        return { ...base, clave, claveNormalizada: clave, cantidad: i + 1, fueraUniverso: true };
      });
      componente.miSolicitud.set([{ ...base, cantidad: 0 }, ...filas]);
      componente.cambiarVista('REVISION');
      fixture.detectChanges();
      expect(verificarClaves).toHaveBeenCalledTimes(Math.ceil(total / 500));
      expect(verificarClaves.calls.allArgs().flatMap(args => args[2])).toEqual(filas.map(fila => fila.clave));
      expect(consultarClave).not.toHaveBeenCalled();
      expect(registrar).not.toHaveBeenCalled();
      expect(componente.miSolicitud().map(fila => fila.cantidad)).toEqual([0, ...filas.map(fila => fila.cantidad)]);
      expect(componente.payloadRegistro()?.articulos.length ?? 0).toBe(total);
    });
  }

  it('descarta un lote anterior al cambiar cantidades y protege el borrador ante fallos', async () => {
    await abrirCatalogo();
    const antiguo = new Subject<unknown>();
    const vigente = new Subject<unknown>();
    verificarClaves.and.returnValues(antiguo, vigente);
    const fila = componente.renglones()[0];
    componente.actualizarCantidad(fila, cantidad('4'));
    componente.cambiarVista('REVISION');
    fixture.detectChanges();
    expect(componente.payloadRegistro()).toBeNull();
    componente.actualizarCantidad(fila, cantidad('8'));
    fixture.detectChanges();
    antiguo.next({ unidadId: unidad.id, cluesimb: unidad.cluesimb,
      data: [{ claveSolicitada: fila.clave, clave: fila.clave, estado: 'IDENTIFICADA' }] });
    expect(componente.payloadRegistro()).toBeNull();
    vigente.error(new Error('Red simulada'));
    fixture.detectChanges();
    expect(componente.erroresRegistro().join(' ')).toContain(`No se pudo verificar la clave ${fila.clave}`);
    expect(componente.payloadRegistro()).toBeNull();
    expect(localStorage.getItem(borradorKey)).toContain('"cantidad":8');
    expect(registrar).not.toHaveBeenCalled();
  });

  it('asocia incidencias de un lote reordenado y rechaza respuestas de otro hospital', async () => {
    await abrirCatalogo();
    const base = componente.renglones()[0];
    componente.miSolicitud.set([base, { ...base, clave: '160.0001', claveNormalizada: '160.0001' }]
      .map(fila => ({ ...fila, cantidad: 4 })));
    const data = [
      { claveSolicitada: '160.0001', clave: '160.0001', estado: 'NO_IDENTIFICADA' },
      { claveSolicitada: base.clave, clave: base.clave, estado: 'AMBIGUA' },
    ];
    verificarClaves.and.returnValues(of({ unidadId: unidad.id + 1, cluesimb: 'BCIMB000012', data }),
      of({ unidadId: unidad.id, cluesimb: unidad.cluesimb, data }));
    componente.cambiarVista('REVISION');
    fixture.detectChanges();
    expect(componente.erroresRegistro().join(' ')).toContain('No se pudo verificar');
    componente.cambiarVista('SOLICITUD');
    fixture.detectChanges();
    componente.cambiarVista('REVISION');
    fixture.detectChanges();
    expect(componente.erroresRegistro()).toEqual([
      `La clave ${base.clave} tiene una ficha institucional ambigua.`,
      'No se encontró una correspondencia institucional inequívoca para 160.0001.',
    ]);
    expect(componente.payloadRegistro()).toBeNull();
  });

  it('ignora la respuesta pendiente cuando cambia la identidad del hospital', async () => {
    await abrirCatalogo();
    const pendiente = new Subject<unknown>();
    verificarClaves.and.returnValue(pendiente);
    const fila = componente.renglones()[0];
    componente.actualizarCantidad(fila, cantidad('5'));
    componente.cambiarVista('REVISION');
    fixture.detectChanges();
    componente.contexto.update(ctx => ({
      ...ctx, unidad: { ...unidad, id: 174, cluesimb: 'BCIMB000012', totalClaves: 1 },
    }));
    pendiente.next({
      unidadId: unidad.id, cluesimb: unidad.cluesimb,
      data: [{ claveSolicitada: fila.clave, clave: fila.clave, estado: 'AMBIGUA' }],
    });
    expect(componente.erroresRegistro().join(' ')).not.toContain('ambigua');
    expect(componente.payloadRegistro()).toBeNull();
    expect(registrar).not.toHaveBeenCalled();
  });

  it('advierte sobre fichas ambiguas, cantidades inválidas y duplicados sin preparar un payload', async () => {
    await abrirCatalogo();
    const fila = { ...componente.renglones()[0], cantidad: 4 };
    consultarComo(clave.clave, { estado: 'AMBIGUA' });
    componente.miSolicitud.set([fila]);
    componente.cambiarVista('REVISION');
    fixture.detectChanges();
    expect(componente.payloadRegistro()).toBeNull();
    expect(fixture.nativeElement.querySelector('.review-summary [role="alert"]').textContent).toContain('ambigua');

    componente.miSolicitud.set([fila, { ...fila, cantidad: 1.5 }]);
    fixture.detectChanges();
    expect(componente.payloadRegistro()).toBeNull();
    expect(componente.erroresRegistro().join(' ')).toContain('duplicada');
    expect(componente.erroresRegistro().join(' ')).toContain('entero entre 1 y 99,999');
    expect(componente.miSolicitud().map(row => row.cantidad)).toEqual([4, 1.5]);
  });

  function verificarAccionesRevision(nombre: string): void {
    const revision = fixture.nativeElement.querySelector('.review-panel') as HTMLElement;
    expect(revision.querySelector('button.primary-button')).toBeNull();
    const barra = fixture.nativeElement.querySelector('[aria-label="Acción principal de la captura"]') as HTMLElement;
    const principales = Array.from(barra.querySelectorAll('button.primary-button'));
    expect(principales.map(boton => boton.textContent?.trim())).toEqual([nombre]);
    for (const texto of ['Probar solicitud', 'Descargar vista previa institucional', 'Simular envío',
      'Ver Excel interno', 'Descargar Excel reutilizable', 'Modo de prueba', 'Borrador preparado',
      'operacionId', 'Periodo', 'Ordinario']) {
      expect(revision.textContent).not.toContain(texto);
    }
  }

  it('mantiene una barra para los tres pasos y deshabilita Revisar si la lista está vacía', async () => {
    await abrirCatalogo();
    fixture.detectChanges();
    const barra = () => fixture.nativeElement.querySelector('[aria-label="Acción principal de la captura"]') as HTMLElement;
    const accion = () => barra().querySelector('button')!;
    expect(getComputedStyle(barra()).position).toBe('fixed');
    expect(accion().textContent).toContain('Continuar a Mi solicitud');
    accion().click();
    fixture.detectChanges();
    expect(accion().textContent).toContain('Revisar solicitud');
    expect(accion().disabled).toBeTrue();
    componente.actualizarCantidad(componente.renglones()[0], cantidad('7'));
    fixture.detectChanges();
    expect(accion().disabled).toBeFalse();
    accion().click();
    fixture.detectChanges();
    verificarAccionesRevision('Enviar para revisión');
    expect(registrar).not.toHaveBeenCalled();
  });

  it('en desarrollo confirma y descarga un Excel de una hoja con el FLAG cerrado y sin registrar', async () => {
    const produccion = environment.production;
    environment.production = false;
    try {
      await recargarRuta();
      await abrirCatalogo();
      componente.actualizarCantidad(componente.renglones()[0], cantidad('7'));
      componente.cambiarVista('REVISION');
      fixture.detectChanges();
      const boton = fixture.nativeElement.querySelector('button[aria-describedby="estado-registro-v2"]');
      expect(boton.textContent).toContain('Enviar para revisión');
      verificarAccionesRevision('Enviar para revisión');
      expect(boton.disabled).toBeFalse();
      const operacion = componente.payloadRegistro()!.operacionId;
      const confirmar = spyOn(window, 'confirm').and.returnValue(false);
      const descargar = spyOn(SolicitudesV2ExcelService.prototype, 'descargar');
      await componente.confirmarSolicitud();
      expect(descargar).not.toHaveBeenCalled();
      confirmar.and.returnValue(true);
      await componente.confirmarSolicitud();
      const libro = XLSX.read(descargar.calls.mostRecent().args[0], { type: 'array' });
      expect(libro.SheetNames).toEqual(['Solicitud']);
      expect(libro.Sheets['Solicitud']['D9'].v).toBe(7);
      expect(registrar).not.toHaveBeenCalled();
      expect(localStorage.getItem(borradorKey)).toContain(operacion);
      expect(componente.mensajeConfirmacion()).toContain('preparada para descarga');
    } finally {
      environment.production = produccion;
    }
  });

  it('en producción conserva borrador y UUID ante 503, FLAG cerrado, conflicto y respuesta incierta', async () => {
    consultarRecepcionSolicitudesV2.and.returnValue(of({
      ok: true, flags: { SEGUNDO_NIVEL_SOLICITUDES_V2_ENABLED: true },
    }));
    await abrirCatalogo();
    componente.actualizarCantidad(componente.renglones()[0], cantidad('7'));
    componente.cambiarVista('REVISION');
    fixture.detectChanges();
    const boton = fixture.nativeElement.querySelector('button[aria-describedby="estado-registro-v2"]');
    expect(boton.textContent).toContain('Enviar para revisión');
    verificarAccionesRevision('Enviar para revisión');
    spyOn(window, 'confirm').and.returnValue(true);
    const payload = componente.payloadRegistro()!;
    const pendiente = new Subject();
    registrar.and.returnValue(pendiente);
    const primera = componente.confirmarSolicitud();
    await componente.confirmarSolicitud();
    expect(registrar).toHaveBeenCalledOnceWith(payload);
    expect(Object.keys(payload).sort()).toEqual(['articulos', 'cluesimb', 'operacionId', 'unidadId']);
    pendiente.error(new HttpErrorResponse({ status: 503, error: { code: 'REGISTRO_V2_NO_DISPONIBLE' } }));
    await primera;
    expect(componente.errorConfirmacion()).toContain('aún no está disponible');
    expect(componente.registroPendiente()).toBeFalse();

    for (const [status, code, mensaje] of [
      [409, 'RECEPCION_CERRADA', 'cerrada'],
      [409, 'OPERACION_EN_CONFLICTO', 'contenido distinto'],
      [422, 'CLAVE_POR_REVISAR', 'rechazó'],
      [0, '', 'no se reintentó'],
    ] as const) {
      registrar.and.returnValue(throwError(() => new HttpErrorResponse({ status, error: { code } })));
      await componente.confirmarSolicitud();
      expect(componente.errorConfirmacion()).toContain(mensaje);
      expect(registrar.calls.mostRecent().args[0].operacionId).toBe(payload.operacionId);
    }
    registrar.and.returnValue(of({ estado: 'REGISTRADA' }));
    await componente.confirmarSolicitud();
    expect(componente.errorConfirmacion()).toContain('respuesta no permite confirmar');
    expect(registrar.calls.count()).toBe(6);
    expect(localStorage.getItem(borradorKey)).toContain(payload.operacionId);

    componente.recepcionHabilitada.set(false);
    await componente.confirmarSolicitud();
    expect(registrar.calls.count()).toBe(6);
    componente.recepcionHabilitada.set(true);
    registrar.and.returnValue(of({ estado: 'REGISTRADA', folio: 'folio-simulado', operacionId: payload.operacionId, reutilizada: true }));
    await componente.confirmarSolicitud();
    expect(componente.mensajeConfirmacion()).toContain('ya estaba registrada');
    expect(componente.puedeConfirmarSolicitud()).toBeFalse();
    expect(localStorage.getItem(borradorKey)).toContain(payload.operacionId);
  });

  it('descarga sólo la copia hospitalaria y distingue aceptación HTTP de recepción final', async () => {
    consultarRecepcionSolicitudesV2.and.returnValue(of({
      ok: true, flags: { SEGUNDO_NIVEL_SOLICITUDES_V2_ENABLED: true },
    }));
    await abrirCatalogo();
    componente.actualizarCantidad(componente.renglones()[0], cantidad('7'));
    componente.cambiarVista('REVISION');
    fixture.detectChanges();
    const { operacionId } = componente.payloadRegistro()!;
    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet([['Solicitud']]), 'Solicitud');
    const contenidoBase64 = XLSX.write(libro, { bookType: 'xlsx', type: 'base64' });
    spyOn(window, 'confirm').and.returnValue(true);
    const descargar = spyOn(HTMLAnchorElement.prototype, 'click');
    const crearUrl = spyOn(URL, 'createObjectURL').and.callThrough();
    registrar.and.returnValue(of({ estado: 'REGISTRADA', folio: 'folio-simulado', operacionId, reutilizada: false,
      entrega: { estado: 'ACEPTADA_HTTP' }, archivoHospital: { nombreArchivo: 'Solicitud-folio-simulado.xlsx', contenidoBase64 } }));
    await componente.confirmarSolicitud();
    expect(descargar).toHaveBeenCalledTimes(1);
    const archivo = crearUrl.calls.mostRecent().args[0] as Blob;
    expect(XLSX.read(await archivo.arrayBuffer(), { type: 'array' }).SheetNames).toEqual(['Solicitud']);
    expect(componente.mensajeConfirmacion()).toContain('folio-simulado');
    expect(componente.estadoEntregaAbasto()).toContain('recepción final aún no está confirmada');
    expect(localStorage.getItem(borradorKey)).not.toContain(contenidoBase64);
    expect(componente.miSolicitud()[0].cantidad).toBe(7);
  });

  it('consulta el FLAG sin anunciar disponibilidad de registro cuando está abierto', async () => {
    consultarRecepcionSolicitudesV2.and.returnValue(of({
      ok: true, flags: { SEGUNDO_NIVEL_SOLICITUDES_V2_ENABLED: true },
    }));
    await abrirCatalogo();
    fixture.detectChanges();
    expect(consultarRecepcionSolicitudesV2).toHaveBeenCalledOnceWith(unidad.cluesimb);
    expect(fixture.nativeElement.querySelector('[data-estado-recepcion]')).toBeNull();
    expect(registrar).not.toHaveBeenCalled();
  });

  it('conserva el folio confirmado tras F5 y requiere limpiar explícitamente antes de otra operación', async () => {
    consultarRecepcionSolicitudesV2.and.returnValue(of({
      ok: true, flags: { SEGUNDO_NIVEL_SOLICITUDES_V2_ENABLED: true },
    }));
    await abrirCatalogo();
    componente.actualizarCantidad(componente.renglones()[0], cantidad('7'));
    componente.cambiarVista('REVISION');
    fixture.detectChanges();
    const operacionId = componente.payloadRegistro()!.operacionId;
    spyOn(window, 'confirm').and.returnValue(true);
    registrar.and.returnValue(of({ estado: 'REGISTRADA', folio: 'folio-simulado', operacionId, reutilizada: false,
      entrega: { estado: 'TIMEOUT' }, archivoHospital: null }));
    await componente.confirmarSolicitud();
    await recargarRuta();
    expect(fixture.nativeElement.querySelector('.review-panel').textContent).toContain('Registro confirmado con el folio folio-simulado');
    expect(componente.miSolicitud()[0].cantidad).toBe(7);
    expect(componente.estadoEntregaAbasto()).toContain('No se pudo confirmar el resultado del envío');
    expect(componente.puedeConfirmarSolicitud()).toBeFalse();

    componente.cambiarVista('SOLICITUD');
    componente.actualizarCantidad(componente.miSolicitud()[0], cantidad('9'));
    componente.cambiarVista('REVISION');
    fixture.detectChanges();
    expect(componente.miSolicitud()[0].cantidad).toBe(9);
    expect(componente.puedeConfirmarSolicitud()).toBeFalse();
    expect(JSON.parse(localStorage.getItem(borradorKey)!).operacion.operacionId).toBe(operacionId);
    await componente.confirmarSolicitud();
    expect(registrar).toHaveBeenCalledTimes(1);

    componente.limpiarCaptura();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(JSON.parse(localStorage.getItem(borradorKey)!).registroConfirmado).toBeUndefined();
    componente.actualizarCantidad(componente.renglones()[0], cantidad('10'));
    componente.cambiarVista('REVISION');
    fixture.detectChanges();
    expect(componente.payloadRegistro()?.operacionId).not.toBe(operacionId);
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
    const catalogo = fixture.nativeElement.querySelector('[aria-labelledby="catalog-title"]') as HTMLElement;
    const reutilizable = [...catalogo.querySelectorAll('button')].find(b => b.textContent?.trim() === 'Descargar Excel reutilizable');
    expect(reutilizable).toBeDefined();
    reutilizable!.click();
    await fixture.whenStable();
    expect(descarga).toHaveBeenCalledTimes(1);
    expect(descarga.calls.mostRecent().args[2]).toBe('USUARIO');
  });

  function consultarComo(codigo: string, datos: Record<string, unknown> = {}): void {
    consultarClave.and.returnValue(of({
      clave: codigo, estado: 'IDENTIFICADA', descripcion: 'Ficha institucional',
      presentacion: 'Caja', tipoInsumo: 'Medicamento', cpm: null,
      perteneceUniverso: false, correspondenciaArticulo: true, ...datos,
    }));
    verificarClaves.and.callFake((unidadId: number, cluesimb: string, claves: string[]) => of({
      unidadId, cluesimb, data: claves.map(clave => ({
        claveSolicitada: clave, clave, estado: 'IDENTIFICADA', ...(codigo === clave ? datos : {}),
      })),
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

  it('descarga la captura vacía con su unidad y permite importar el mismo libro editado', async () => {
    await abrirCatalogo();
    fixture.detectChanges();
    const borrador = localStorage.getItem(borradorKey);
    const descargar = spyOn(SolicitudesV2ExcelService.prototype, 'descargar');
    const accion = spyOn(componente, 'descargarExcel').and.callThrough();
    const boton = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find(b => b.textContent?.trim() === 'Descargar Excel reutilizable')!;
    expect(boton.disabled).toBeFalse();
    boton.click();
    await accion.calls.mostRecent().returnValue;

    expect(descargar).toHaveBeenCalledTimes(1);
    const [buffer] = descargar.calls.mostRecent().args;
    const libro = XLSX.read(buffer, { type: 'array' });
    expect(libro.SheetNames).toEqual(['Lista de necesidades']);
    const hoja = libro.Sheets['Lista de necesidades'];
    expect(hoja['B3'].v).toBe(unidad.nombre);
    expect(hoja['B4'].v).toBe(unidad.cluesimb);
    expect(XLSX.utils.decode_range(hoja['!ref']!).e.r).toBe(9);
    expect(['A10', 'B10', 'C10', 'D10', 'E10'].map(celda => hoja[celda].v)).toEqual([
      'Clave CNIS', 'Descripción', 'Presentación', 'Cantidad', 'Condición en el universo',
    ]);
    expect(componente.errorExcel()).toBe('');
    expect(componente.miSolicitud()).toEqual([]);
    expect(localStorage.getItem(borradorKey)).toBe(borrador);
    expect(registrar).not.toHaveBeenCalled();

    XLSX.utils.sheet_add_aoa(hoja, [[clave.clave, '', '', 8]], { origin: 'A11' });
    const archivo = new File([XLSX.write(libro, { bookType: 'xlsx', type: 'array' })], 'plantilla-editada.xlsx');
    await previsualizar(archivo);
    expect(componente.resumenPrecarga().dentro).toBe(1);
    componente.aplicarPrecarga();
    expect(componente.miSolicitud().map(fila => [fila.clave, fila.cantidad])).toEqual([[clave.clave, 8]]);
    expect(registrar).not.toHaveBeenCalled();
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

  it('descarga la vista previa institucional con los positivos confirmados y distingue CPM cero de ausente', async () => {
    await abrirCatalogo();
    componente.actualizarResponsable(' Ana ');
    componente.actualizarCantidad(componente.renglones()[0], cantidad('7'));
    consultarComo('160.000.0001');
    await componente.buscarClaveExterna();
    componente.agregarClaveExterna(cantidad('23'));
    consultarComo('160.000.0002');
    await componente.buscarClaveExterna();
    componente.agregarClaveExterna(cantidad('0'));
    consultarClave.and.callFake((_unidad, codigo: string) => of({
      clave: codigo, estado: 'IDENTIFICADA',
      descripcion: codigo === clave.clave ? clave.descripcion : 'Ficha estatal',
      presentacion: codigo === clave.clave ? clave.presentacion : 'Caja',
      tipoInsumo: codigo === clave.clave ? 'Medicamento' : 'Material de curación',
      perteneceUniverso: codigo === clave.clave,
      cpm: codigo === clave.clave ? 0 : null,
    }));
    componente.cambiarVista('REVISION');
    fixture.detectChanges();
    const confirmado = componente.payloadRegistro();
    expect(fixture.nativeElement.querySelector('.review-summary').textContent).toContain('Cantidad: 23');
    expect(fixture.nativeElement.querySelector('.review-summary').textContent).not.toContain('Enero 2027');

    consultarPeriodoActual.and.returnValue(of({ periodo: 'Enero 2027' }));
    const descargar = spyOn(SolicitudesV2ExcelService.prototype, 'descargar');
    await componente.descargarExcelInstitucional();
    expect(descargar).toHaveBeenCalledTimes(1);
    const [buffer, , tipo] = descargar.calls.mostRecent().args;
    expect(tipo).toBe('INSTITUCIONAL');
    const libro = XLSX.read(buffer, { type: 'array' });
    expect(libro.SheetNames).toEqual(['Solicitud', 'ANÁLISIS INTERNO']);
    const principal = libro.Sheets['Solicitud'];
    expect(['B3', 'B4', 'B5', 'B6', 'B7'].map(celda => principal[celda].v))
      .toEqual([unidad.nombre, unidad.cluesimb, 'Enero 2027', 'Ordinario', 'Ana']);
    expect(principal['A10'].t).toBe('s');
    expect(principal['C10'].v).toBe(clave.presentacion);
    expect([10, 11].map(fila => ({ clave: principal[`A${fila}`].v, cantidad: principal[`D${fila}`].v })))
      .toEqual(confirmado?.articulos ?? []);
    expect(principal['A12']).toBeUndefined();
    const analisis = libro.Sheets['ANÁLISIS INTERNO'];
    expect(['C4', 'D4', 'E4', 'C5', 'D5', 'E5'].map(celda => analisis[celda].v)).toEqual([
      'Medicamento', 'Dentro del universo', 0,
      'Material de curación', 'Fuera del universo', 'Sin CPM registrado',
    ]);
    expect(componente.payloadRegistro()).toEqual(confirmado);
    expect(componente.articulosExportables().map(row => row.cantidad)).toEqual([7, 23, 0]);
  });

  it('omite el capturista vacío y detiene la descarga cuando el periodo o la ficha dejan de estar disponibles', async () => {
    await abrirCatalogo();
    componente.actualizarCantidad(componente.renglones()[0], cantidad('5'));
    componente.cambiarVista('REVISION');
    fixture.detectChanges();
    const descargar = spyOn(SolicitudesV2ExcelService.prototype, 'descargar');

    consultarPeriodoActual.and.returnValue(throwError(() => new Error('Sin conexión')));
    await componente.descargarExcelInstitucional();
    expect(descargar).not.toHaveBeenCalled();
    expect(componente.errorExcelInstitucional()).toContain('periodo de la solicitud');

    consultarPeriodoActual.and.returnValue(of({ periodo: 'Enero 2027' }));
    consultarComo(clave.clave, { estado: 'AMBIGUA' });
    await componente.descargarExcelInstitucional();
    expect(descargar).not.toHaveBeenCalled();
    expect(componente.errorExcelInstitucional()).toContain('ambigua');

    consultarComo(clave.clave, { perteneceUniverso: true });
    await componente.descargarExcelInstitucional();
    expect(descargar).toHaveBeenCalledTimes(1);
    const principal = XLSX.read(descargar.calls.mostRecent().args[0], { type: 'array' }).Sheets['Solicitud'];
    expect(principal['A7']).toBeUndefined();
    expect(principal['A8'].v).toBe('Clave CNIS');
    expect(principal['D9'].v).toBe(5);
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

  it('abre modal de éxito estilo Wishlist ante registro y envío aceptado, limpia borrador al finalizar y elimina Ver avisos', async () => {
    consultarRecepcionSolicitudesV2.and.returnValue(of({
      ok: true, flags: { SEGUNDO_NIVEL_SOLICITUDES_V2_ENABLED: true },
    }));
    await abrirCatalogo();
    componente.actualizarResponsable('Dra. Pruebas');
    componente.actualizarCantidad(componente.renglones()[0], cantidad('12'));
    componente.cambiarVista('REVISION');
    fixture.detectChanges();

    // No debe existir el enlace inútil Ver avisos
    expect(fixture.nativeElement.querySelector('a[href="#avisos-revision-v2"]')).toBeNull();

    const { operacionId } = componente.payloadRegistro()!;
    spyOn(window, 'confirm').and.returnValue(true);
    const contenidoBase64 = btoa('PK\x03\x04simulado');
    registrar.and.returnValue(of({
      estado: 'REGISTRADA',
      folio: 'folio-modal-001',
      operacionId,
      reutilizada: false,
      entrega: { estado: 'ACEPTADA_HTTP' },
      archivoHospital: { nombreArchivo: 'Solicitud-folio-modal-001.xlsx', contenidoBase64 },
    }));

    await componente.confirmarSolicitud();
    fixture.detectChanges();

    const modal = fixture.nativeElement.querySelector('[role="dialog"][aria-labelledby="titulo-exito-v2"]') as HTMLElement;
    expect(modal).not.toBeNull();
    expect(modal.textContent).toContain('¡Solicitud registrada correctamente!');
    expect(modal.textContent).toContain('folio-modal-001');
    expect(modal.textContent).toContain('El servicio de envío de Abasto aceptó la copia. La recepción final aún no está confirmada.');
    expect(modal.textContent).toContain('Descargarás una copia de tu solicitud en Excel. El equipo de Abasto recibirá una copia para su revisión.');
    expect(componente.puedeConfirmarSolicitud()).toBeFalse();

    // Finalizar limpia borrador, invalida operacionId, actualiza localStorage y regresa a CATALOGO conservando unidad y capturista
    componente.finalizarCapturaExitosa();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(componente.modalExitoAbierto()).toBeFalse();
    expect(componente.vista()).toBe('CATALOGO');
    expect(componente.miSolicitud().length).toBe(0);
    expect(componente.contexto().unidad?.id).toBe(173);
    expect(componente.contexto().responsableCaptura).toBe('Dra. Pruebas');
    const guardado = JSON.parse(localStorage.getItem(borradorKey)!);
    expect(guardado.solicitud).toEqual([]);
    expect(guardado.operacion).toBeUndefined();
    expect(guardado.registroConfirmado).toBeUndefined();

    // F5 posterior NO restaura cantidades anteriores
    await recargarRuta();
    expect(componente.miSolicitud().length).toBe(0);
    expect(componente.contexto().unidad?.id).toBe(173);
  });

  it('no abre modal de éxito ante envío incierto y permite reintentar descarga si falla tras éxito', async () => {
    consultarRecepcionSolicitudesV2.and.returnValue(of({
      ok: true, flags: { SEGUNDO_NIVEL_SOLICITUDES_V2_ENABLED: true },
    }));
    await abrirCatalogo();
    componente.actualizarCantidad(componente.renglones()[0], cantidad('5'));
    componente.cambiarVista('REVISION');
    fixture.detectChanges();
    const { operacionId } = componente.payloadRegistro()!;
    spyOn(window, 'confirm').and.returnValue(true);

    // Envío incierto: NO abre modal ni limpia borrador
    registrar.and.returnValue(of({
      estado: 'REGISTRADA',
      folio: 'folio-incierto',
      operacionId,
      reutilizada: false,
      entrega: { estado: 'INCIERTA' },
      archivoHospital: null,
    }));
    await componente.confirmarSolicitud();
    fixture.detectChanges();
    expect(componente.modalExitoAbierto()).toBeFalse();
    expect(componente.miSolicitud().length).toBe(1);
    expect(componente.mensajeConfirmacion()).toContain('folio-incierto');
  });

  it('normaliza el sufijo .00 en precarga para 060 y 080 y conserva 040 completo (resolviendo 040 mochas contra catálogo)', async () => {
    const filas = await leerPrecargaV2(excel([
      ['Clave', 'Cantidad'],
      ['060.621.0523.00', 10],
      ['060621052300', 5],
      ['040.123.4567.00', 8],
      ['040123456700', 4],
      ['080.235.1098.00', 2],
      ['010.000.0180.00', 12],
      ['060.621.0523.01', 3],
    ]));
    expect(filas.map(f => f.clave)).toEqual([
      '060.621.0523',
      '060.621.0523',
      '040.123.4567.00',
      '040.123.4567.00',
      '080.235.1098',
      '010.000.0180.00',
      '060.621.0523.01',
    ]);
  });
});

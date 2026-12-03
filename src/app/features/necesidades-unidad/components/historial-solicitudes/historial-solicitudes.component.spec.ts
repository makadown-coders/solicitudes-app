import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import * as XLSX from 'xlsx';
import { HistorialSolicitudesComponent } from './historial-solicitudes.component';
import {
  construirNombreArchivoHistorico,
  construirWorkbookSolicitudHistorica,
  NOMBRE_HOJA_HISTORICO,
  NOTA_INTEGRIDAD_HISTORICA,
} from './historial-solicitud-excel.util';

describe('Historial de Wishlist', () => {
  const clues = 'BCIMB000010';
  const folio = '00000000-0000-4000-8000-000000000001';
  const periodo = 'Diciembre 2026';
  const fila = { folio, periodo, fechaRegistro: '2026-12-02T18:00:00Z', totalClaves: 1, totalPiezas: '18' };

  function crear() {
    TestBed.configureTestingModule({ imports: [HistorialSolicitudesComponent], providers: [provideHttpClient(), provideHttpClientTesting()] });
    const fixture = TestBed.createComponent(HistorialSolicitudesComponent);
    fixture.componentRef.setInput('clues', clues);
    fixture.componentRef.setInput('unidad', 'Unidad sintética');
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const raiz = fixture.nativeElement as HTMLElement;
    return { fixture, http, raiz, dialogo: raiz.querySelector('dialog')! };
  }

  it('abre el modal, filtra por periodo y muestra dos folios separados y el detalle de la CLUES', () => {
    const { fixture, http, raiz, dialogo } = crear();
    raiz.querySelector('button')!.click();
    fixture.detectChanges();
    expect(dialogo.open).toBeTrue();
    expect(dialogo.textContent).toContain('Cargando solicitudes');
    const inicial = http.expectOne(r => r.url.endsWith('/primer-nivel/historial'));
    expect(inicial.request.method).toBe('GET');
    expect(inicial.request.params.get('cluesimb')).toBe(clues);
    inicial.flush({ items: [fila, { ...fila, folio: 'otro-folio' }], periodos: [periodo], total: 2, page: 1, pageSize: 10, totalPages: 1 });
    fixture.detectChanges();
    expect(dialogo.textContent).toContain('otro-folio');
    const selector = dialogo.querySelector('select')!;
    selector.value = periodo;
    selector.dispatchEvent(new Event('change'));
    http.expectOne(r => r.params.get('periodo') === periodo).flush({ items: [fila], periodos: [periodo], total: 1, page: 1, pageSize: 10, totalPages: 1 });
    fixture.detectChanges();
    dialogo.querySelector<HTMLButtonElement>('li button')!.click();
    const detalle = http.expectOne(r => r.url.endsWith(`/historial/${folio}`));
    expect(detalle.request.method).toBe('GET');
    expect(detalle.request.params.get('cluesimb')).toBe(clues);
    detalle.flush({ ...fila, articulos: [{ id: '1', clave: '010.000.0022.00', cantidad: '18', origenes: ['APS'] }] });
    fixture.detectChanges();
    expect(dialogo.textContent).toContain('Cantidad: 18');
    expect(dialogo.textContent).toContain('Medicamento APS');
    expect(dialogo.querySelector('a[download]')).toBeNull();
    dialogo.querySelector<HTMLButtonElement>('header button')!.click();
    expect(dialogo.open).toBeFalse();
    http.verify();
  });

  it('muestra sólo la página recibida y vuelve a la primera al filtrar mientras descarta una consulta anterior', () => {
    const { fixture, http, raiz, dialogo } = crear();
    raiz.querySelector('button')!.click();
    const pagina = (page: number) => http.expectOne(r => r.url.endsWith('/historial') && r.params.get('page') === String(page));
    const items = Array.from({ length: 10 }, (_, i) => ({ ...fila, folio: `folio-${i}` }));
    const respuesta = { items, periodos: [periodo], total: 23, page: 1, pageSize: 10, totalPages: 3 };
    pagina(1).flush(respuesta);
    fixture.detectChanges();
    expect(dialogo.querySelectorAll('li')).toHaveSize(10);
    http.expectNone(r => r.url.includes('/historial/'));

    const boton = (nombre: string) => [...dialogo.querySelectorAll('button')].find(b => b.textContent?.trim() === nombre)!;
    boton('Siguiente').click();
    const segunda = pagina(2);
    fixture.componentInstance.filtrar(periodo);
    expect(segunda.cancelled).toBeTrue();
    const filtrada = pagina(1);
    expect(filtrada.request.params.get('periodo')).toBe(periodo);
    filtrada.flush(respuesta);
    fixture.detectChanges();
    boton('Último').click();
    pagina(3).flush({ ...respuesta, page: 3, items: items.slice(0, 3) });
    fixture.detectChanges();
    expect(dialogo.querySelectorAll('li')).toHaveSize(3);
    expect(boton('Siguiente').disabled).toBeTrue();
    boton('Anterior').click();
    const pendiente = pagina(2);
    boton('Cerrar').click();
    expect(pendiente.cancelled).toBeTrue();
    expect(dialogo.open).toBeFalse();
    http.verify();
  });

  it('mantiene abierto el modal ante fallos y distingue un periodo sin resultados', () => {
    const { fixture, http, raiz, dialogo } = crear();
    raiz.querySelector('button')!.click();
    http.expectOne(r => r.url.endsWith('/historial')).flush({}, { status: 500, statusText: 'Error simulado' });
    fixture.detectChanges();
    expect(dialogo.open).toBeTrue();
    expect(dialogo.querySelector('[role="alert"]')?.textContent).toContain('No se pudieron consultar');
    fixture.componentInstance.reintentar();
    http.expectOne(r => r.url.endsWith('/historial')).flush({ items: [], periodos: [periodo], total: 0, page: 1, pageSize: 10, totalPages: 1 });
    fixture.detectChanges();
    expect(dialogo.textContent).toContain('No existen solicitudes');
    http.verify();
  });

  it('construye workbook con una sola hoja Solicitud, datos históricos exactos, nota y nombre sanitizado', () => {
    const wb = construirWorkbookSolicitudHistorica('CS Zona Centro', clues, {
      folio,
      periodo,
      fechaRegistro: '2026-12-02T18:00:00Z',
      articulos: [
        { id: '1', clave: '010.000.0022.00', descripcion: 'Paracetamol 500 mg', presentacion: 'Caja c/10', cantidad: '18', origenes: ['APS'] },
        { id: '2', clave: '060.125.0001.00', descripcion: null, presentacion: null, cantidad: '7', origenes: ['CLAVE'] },
      ],
    });

    expect(wb.SheetNames).toEqual([NOMBRE_HOJA_HISTORICO]);
    const filas = XLSX.utils.sheet_to_json<Array<string | number>>(wb.Sheets[NOMBRE_HOJA_HISTORICO], { header: 1 });
    expect(filas[1]).toEqual(['Unidad', 'CS Zona Centro']);
    expect(filas[2]).toEqual(['CLUES', clues]);
    expect(filas[3]).toEqual(['Folio', folio]);
    expect(filas[5]).toEqual(['Periodo registrado', periodo]);
    expect(filas[6]).toEqual(['Nota', NOTA_INTEGRIDAD_HISTORICA]);
    expect(filas[8]).toEqual(['Clave CNIS', 'Descripción', 'Presentación', 'Cantidad solicitada']);
    expect(filas[9]).toEqual(['010.000.0022.00', 'Paracetamol 500 mg', 'Caja c/10', 18]);
    expect(filas[10]).toEqual(['060.125.0001.00', '', '', 7]);

    const nombre = construirNombreArchivoHistorico('BCIMB000010', 'Diciembre 2026 / Extra', 'fol/01..#2');
    expect(nombre).toBe('Wishlist_Historico_BCIMB000010_Diciembre_2026_Extra_fol_01_2.xlsx');
    expect(construirNombreArchivoHistorico(clues, null, '')).toBe(`Wishlist_Historico_${clues}_SIN_PERIODO_SIN_FOLIO.xlsx`);
  });

  it('descarga Excel individual bajo demanda sin escrituras, evita duplicados y conserva el estado del modal', () => {
    const { fixture, http, raiz, dialogo } = crear();
    const descargados: string[] = [];
    spyOn<any>(fixture.componentInstance, 'ejecutarDescargaArchivo').and.callFake((d: { folio: string }) => {
      descargados.push(d.folio);
      return `Wishlist_Historico_${clues}_Diciembre_2026_${d.folio}.xlsx`;
    });

    raiz.querySelector('button')!.click();
    const otroFolio = '00000000-0000-4000-8000-000000000002';
    http.expectOne(r => r.url.endsWith('/primer-nivel/historial')).flush({
      items: [fila, { ...fila, folio: otroFolio }],
      periodos: [periodo],
      total: 2,
      page: 1,
      pageSize: 10,
      totalPages: 1,
    });
    fixture.detectChanges();

    const btnDescargar1 = dialogo.querySelector<HTMLButtonElement>(`button[aria-label="Descargar Excel del folio ${folio}"]`)!;
    const btnDescargar2 = dialogo.querySelector<HTMLButtonElement>(`button[aria-label="Descargar Excel del folio ${otroFolio}"]`)!;
    btnDescargar1.click();
    fixture.detectChanges();

    expect(btnDescargar1.disabled).toBeTrue();
    expect(btnDescargar1.textContent?.trim()).toBe('Preparando Excel...');
    expect(btnDescargar2.disabled).toBeFalse();

    // Segundo clic mientras carga no dispara otra petición
    fixture.componentInstance.descargarExcel(fila);
    const reqDetalle = http.expectOne(r => r.url.endsWith(`/historial/${folio}`));
    expect(reqDetalle.request.method).toBe('GET');
    reqDetalle.flush({
      ...fila,
      articulos: [{ id: '1', clave: '010.000.0022.00', descripcion: 'Paracetamol', presentacion: null, cantidad: '18', origenes: ['APS'] }],
    });
    fixture.detectChanges();

    expect(descargados).toEqual([folio]);
    expect(dialogo.open).toBeTrue();
    expect(btnDescargar1.disabled).toBeFalse();
    expect(fixture.componentInstance.lista()?.page).toBe(1);

    // Descarga desde la vista de detalle reutiliza el detalle ya cargado sin nuevo GET
    dialogo.querySelector<HTMLButtonElement>(`button[aria-label="Ver detalle del folio ${otroFolio}"]`)!.click();
    http.expectOne(r => r.url.endsWith(`/historial/${otroFolio}`)).flush({
      ...fila,
      folio: otroFolio,
      articulos: [{ id: '2', clave: '010.000.0104.00', descripcion: 'Ibuprofeno', presentacion: 'Caja', cantidad: '5', origenes: ['CLAVE'] }],
    });
    fixture.detectChanges();
    dialogo.querySelector<HTMLButtonElement>(`button[aria-label="Descargar Excel del folio ${otroFolio}"]`)!.click();
    http.expectNone(r => r.url.includes(`/historial/${otroFolio}`));
    expect(descargados).toEqual([folio, otroFolio]);
    expect(dialogo.open).toBeTrue();
    expect(fixture.componentInstance.detalle()?.folio).toBe(otroFolio);
    http.verify();
  });

  it('muestra error comprensible si falla la descarga y permite reintentar', () => {
    const { fixture, http, raiz, dialogo } = crear();
    spyOn<any>(fixture.componentInstance, 'ejecutarDescargaArchivo').and.returnValue('ok.xlsx');
    raiz.querySelector('button')!.click();
    http.expectOne(r => r.url.endsWith('/primer-nivel/historial')).flush({
      items: [fila],
      periodos: [periodo],
      total: 1,
      page: 1,
      pageSize: 10,
      totalPages: 1,
    });
    fixture.detectChanges();

    const btnDescargar = dialogo.querySelector<HTMLButtonElement>(`button[aria-label="Descargar Excel del folio ${folio}"]`)!;
    btnDescargar.click();
    http.expectOne(r => r.url.endsWith(`/historial/${folio}`)).flush({}, { status: 500, statusText: 'Error' });
    fixture.detectChanges();

    expect(dialogo.open).toBeTrue();
    expect(dialogo.querySelector('[role="alert"]')?.textContent).toContain('No se pudo preparar el Excel');
    expect(btnDescargar.disabled).toBeFalse();

    // Reintentar descarga
    btnDescargar.click();
    http.expectOne(r => r.url.endsWith(`/historial/${folio}`)).flush({
      ...fila,
      articulos: [{ id: '1', clave: '010.000.0022.00', descripcion: null, presentacion: null, cantidad: '18', origenes: ['CLAVE'] }],
    });
    fixture.detectChanges();
    expect(dialogo.querySelector('[role="alert"]')).toBeNull();
    http.verify();
  });
});

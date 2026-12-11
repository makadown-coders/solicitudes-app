import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../environments/environment';
import { TrazabilidadService } from './trazabilidad.service';

describe('TrazabilidadService · carga global de factores', () => {
  const URL = `${environment.apiUrl}/trazabilidad/all-factores-conversion-v2`;
  const STORAGE_KEY = 'TRAZA_FACTOR_CACHE_V2';

  let service: TrazabilidadService;
  let httpMock: HttpTestingController;

  function initService() {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), TrazabilidadService],
    });
    service = TestBed.inject(TrazabilidadService);
    httpMock = TestBed.inject(HttpTestingController);
  }

  beforeEach(() => {
    localStorage.removeItem(STORAGE_KEY);
  });

  afterEach(() => {
    httpMock?.verify();
    localStorage.removeItem(STORAGE_KEY);
    TestBed.resetTestingModule();
  });

  it('reporta estado pending mientras la carga global está en curso y success al recibir factores', async () => {
    initService();
    expect(service.getEstadoCargaGlobalFactores()).toEqual({
      estado: 'pending',
      tieneCacheRestaurada: false,
      totalEnMemoria: 0,
    });

    const promesa = service.esperarCargaGlobalFactores();
    const req = httpMock.expectOne(URL);
    req.flush({
      success: true,
      data: [{ clave: '010.000.0101.00', cluesimb: 'BCIMB0001', factor: 10 }],
    });

    const diag = await promesa;
    expect(diag).toEqual({
      estado: 'success',
      tieneCacheRestaurada: false,
      totalEnMemoria: 1,
    });

    const factor = await service.getFactorConversionPorUnidad('010.000.0101.00', 'BCIMB0001');
    expect(factor.cantidad_fc).toBe(10);

    const ausente = await service.getFactorConversionPorUnidad('010.000.9999.00', 'BCIMB0001');
    expect(ausente.cantidad_fc).toBe(1);

    const sinClues = await service.getFactorConversionPorUnidad('010.000.0101.00', '');
    expect(sinClues.cantidad_fc).toBe(1);
  });

  it('distingue carga exitosa vacía de error HTTP o respuesta inválida absorbida', async () => {
    initService();
    const req = httpMock.expectOne(URL);
    req.flush({ success: true, data: [] });

    const diag = await service.esperarCargaGlobalFactores();
    expect(diag.estado).toBe('success');
    expect(diag.totalEnMemoria).toBe(0);
  });

  it('reporta estado error ante fallo HTTP sin lanzar excepción a consumidores y lo mantiene en segunda consulta', async () => {
    initService();
    const p1 = service.esperarCargaGlobalFactores();
    const p2 = service.esperarCargaGlobalFactores();

    const req = httpMock.expectOne(URL);
    req.flush('Server Error', { status: 500, statusText: 'Internal Server Error' });

    const [d1, d2] = await Promise.all([p1, p2]);
    expect(d1.estado).toBe('error');
    expect(d2.estado).toBe('error');

    const d3 = await service.esperarCargaGlobalFactores();
    expect(d3.estado).toBe('error');

    const fallback = await service.getFactorConversionPorUnidad('010.000.0101.00', 'BCIMB0001');
    expect(fallback.cantidad_fc).toBe(1);
  });

  it('reporta estado error cuando success es false y limpia caché', async () => {
    initService();
    const req = httpMock.expectOne(URL);
    req.flush({ success: false, data: null });

    const diag = await service.esperarCargaGlobalFactores();
    expect(diag.estado).toBe('error');
    expect(diag.totalEnMemoria).toBe(0);
  });

  it('distingue caché restaurada vigente de caché caducada', async () => {
    const now = Date.now();
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        '010.000.0101.00|BCIMB0001': { en_dispensacion: 1, cantidad_fc: 5, ts: now - 1000 },
        '010.000.0202.00|BCIMB0001': { en_dispensacion: 1, cantidad_fc: 8, ts: now - 25 * 60 * 60 * 1000 },
      })
    );

    initService();
    expect(service.getEstadoCargaGlobalFactores().tieneCacheRestaurada).toBeTrue();
    expect(service.getEstadoCargaGlobalFactores().totalEnMemoria).toBe(1);

    const req = httpMock.expectOne(URL);
    req.flush('Error', { status: 503, statusText: 'Service Unavailable' });

    const diag = await service.esperarCargaGlobalFactores();
    expect(diag.estado).toBe('error');
    expect(diag.tieneCacheRestaurada).toBeTrue();
    expect(diag.totalEnMemoria).toBe(1);
  });

  it('reintentarCargaGlobalFactores reinicia solo desde error, comparte promesa simultánea y no repite si ya es success', async () => {
    initService();
    const req1 = httpMock.expectOne(URL);
    req1.flush('Error', { status: 500, statusText: 'Server Error' });
    expect((await service.esperarCargaGlobalFactores()).estado).toBe('error');

    const p1 = service.reintentarCargaGlobalFactores();
    const p2 = service.reintentarCargaGlobalFactores();
    expect(service.getEstadoCargaGlobalFactores().estado).toBe('pending');

    const req2 = httpMock.expectOne(URL);
    req2.flush({
      success: true,
      data: [{ clave: '010.000.0101.00', cluesimb: 'BCIMB0001', factor: 4 }],
    });

    const [d1, d2] = await Promise.all([p1, p2]);
    expect(d1.estado).toBe('success');
    expect(d2.estado).toBe('success');
    expect(d1.totalEnMemoria).toBe(1);

    const d3 = await service.reintentarCargaGlobalFactores();
    expect(d3.estado).toBe('success');
    httpMock.expectNone(URL);
  });
});

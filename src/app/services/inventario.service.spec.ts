import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { of } from 'rxjs';
import * as LZString from 'lz-string';
import * as XLSX from 'xlsx';
import { environment } from '../../environments/environment';
import { DashboardShellComponent } from '../features/dashboard-abasto/dashboard-shell.component';
import { InventarioTabComponent } from '../features/dashboard-abasto/inventario-tab/inventario-tab.component';
import { hospitalesData } from '../models';
import { Inventario } from '../models/Inventario';
import { TemporalExistenciaRow } from '../models/temporal-existencia-row.model';
import { PeriodoFechasService } from '../shared/periodo-fechas.service';
import { Existencias } from '../shared/storage-variables';
import { ExcelService } from './excel.service';
import { CitasService } from './citas.service';
import { ArticulosService } from './articulos.service';
import { BalanceoService } from './balanceo.service';
import { GruposClavesService } from './grupo-clases.service';
import { InventarioService } from './inventario.service';
import { KitsService } from './kits.service';
import { ProveedoresService } from './proveedores.service';
import { StorageSolicitudService } from './storage-solicitud.service';
import { TrazabilidadService } from './trazabilidad.service';
import { UnidadesService } from './unidades.service';

describe('InventarioService · procedencia original', () => {
    let service: InventarioService;
    let http: HttpTestingController;
    const configurados = Object.values(Existencias).map(key => ({
        key, cluesimb: hospitalesData.find(h => h.key === key)!.cluesimb,
    }));
    let flagAnterior: boolean;
    const fila = (campos: Partial<TemporalExistenciaRow>): TemporalExistenciaRow => ({
        clave_cnis: '010.000.0101.00', lote: 'L1', fecha_caducidad: '2027-01-01',
        fuente: 'SAS', existencia: 10, ...campos,
    });

    beforeEach(() => {
        flagAnterior = environment.lecturaConsolidadaExistencias;
        TestBed.configureTestingModule({ imports: [DashboardShellComponent, InventarioTabComponent], providers: [
            provideHttpClient(), provideHttpClientTesting(),
            { provide: PeriodoFechasService, useValue: {} },
            { provide: ExcelService, useValue: {} },
            { provide: UnidadesService, useValue: {
                load: () => of([]), getCluesimbFor: (nombre: string) => nombre,
                getCluesSSAFor: () => '', findByCluesimb: (nombre: string) => ({ nombre }),
            } },
            { provide: CitasService, useValue: { clearCache: jasmine.createSpy() } },
            { provide: ActivatedRoute, useValue: { snapshot: { url: [] } } },
            { provide: ArticulosService, useValue: { getArticulosMapa: () => of({}) } },
            { provide: GruposClavesService, useValue: { load: () => of(new Map()) } },
            { provide: ProveedoresService, useValue: { load: () => of([]), findByNombre: () => undefined } },
            { provide: KitsService, useValue: {} },
            { provide: BalanceoService, useValue: { obtenerClavesRutasSalud: () => of({ claves: ['010.000.0101.00'] }) } },
            { provide: StorageSolicitudService, useValue: { getInventarioFromLocalStorage: () => [] } },
            { provide: TrazabilidadService, useValue: {
                getFactorConversionPorUnidad: (clave: string, cluesimb: string) =>
                    cluesimb === 'PENDIENTE' ? new Promise(() => {}) : Promise.resolve({
                        clave, cluesimb, en_dispensacion: 1, cantidad_fc: 3,
                    }),
            } },
        ] }).overrideComponent(DashboardShellComponent, { set: { template: '', imports: [] } })
            .overrideComponent(InventarioTabComponent, { set: { template: '', imports: [] } });
        spyOn(Storage.prototype, 'setItem');
        spyOn(Storage.prototype, 'removeItem');
        spyOn(Storage.prototype, 'getItem').and.returnValue(null);
        service = TestBed.inject(InventarioService);
        http = TestBed.inject(HttpTestingController);
    });

    afterEach(() => {
        environment.lecturaConsolidadaExistencias = flagAnterior;
        http.verify();
    });

    const esConsolidada = (req: { url: string }) => req.url.endsWith('/lectura-consolidada');
    const almacenes = [fila({ alias_sas: 'almacén adicional', fuente: 'SAS', existencia: 4 })];
    const respuesta = (cantidad = 10) => ({
        hospitales: configurados.map(({ cluesimb }, i) => ({
            cluesimb,
            rows: i === 0 ? [
                fila({ cluesimb, existencia: cantidad }), fila({ cluesimb, existencia: cantidad }),
                fila({ cluesimb, fuente: 'SALUS', existencia: 0 }),
                fila({ cluesimb, fuente: 'FARMACIAS', existencia: -3 }),
                fila({ cluesimb, fuente: 'sacia-onco', fecha_caducidad: null }),
            ] : [],
        })),
        almacenes: { rows: almacenes },
    });

    it('compara los streams del shell con el flag apagado y con lectura consolidada fría', () => {
        const capturar = () => {
            const hospitales = new Map<Existencias, Inventario[]>();
            let alm: Inventario[] = [];
            const subs = configurados.map(({ key }) => service.existencias$.get(key)!.subscribe(r => hospitales.set(key, r)));
            subs.push(service.inventario$.subscribe(r => alm = r));
            return { leer: () => [configurados.map(({ key }) => hospitales.get(key)), alm], cerrar: () => subs.forEach(s => s.unsubscribe()) };
        };
        const consulta = respuesta();
        const streams = capturar();
        environment.lecturaConsolidadaExistencias = false;
        const anterior = TestBed.createComponent(DashboardShellComponent);
        anterior.detectChanges();
        http.expectNone(esConsolidada);
        http.expectOne(req => req.url.endsWith('/almacenes-full')).flush(consulta.almacenes);
        const individuales = http.match(req => req.url.includes('/by-unidad-full?cluesimb='));
        expect(individuales.length).toBe(10);
        individuales.forEach((req, i) => req.flush({ rows: consulta.hospitales[i].rows }));
        const esperado = streams.leer();
        anterior.destroy();

        environment.lecturaConsolidadaExistencias = true;
        const actual = TestBed.createComponent(DashboardShellComponent);
        actual.detectChanges();
        const inicial = http.expectOne(esConsolidada);
        expect(inicial.request.params.get('incluirAlmacenes')).toBe('false');
        expect(inicial.request.params.get('hospitales')).toBe(configurados.map(h => h.cluesimb).join(','));
        actual.componentInstance.onRefresh();
        expect(inicial.cancelled).toBeTrue();
        const manual = http.expectOne(esConsolidada);
        expect(manual.request.params.get('incluirAlmacenes')).toBe('true');
        manual.flush(consulta);
        expect(streams.leer()).toEqual(esperado);
        actual.componentInstance.onRefresh();
        http.expectOne(esConsolidada).flush({
            ...consulta,
            hospitales: consulta.hospitales.map(h => ({ ...h, rows: [...h.rows].reverse() })),
        });
        const anteriorHospital = (esperado[0] as Inventario[][])[0];
        const nuevoHospital = (streams.leer()[0] as Inventario[][])[0];
        expect(nuevoHospital).toEqual([...anteriorHospital].reverse());
        expect(nuevoHospital).not.toEqual(anteriorHospital);
        streams.cerrar();
        actual.destroy();
    });

    it('usa cero HTTP con caché caliente y solo solicita el grupo vencido con caché mixta', () => {
        let vencido: Existencias | undefined;
        const cache = LZString.compress(JSON.stringify([{ clave: 'CACHE', disponible: 1 }]));
        (localStorage.getItem as jasmine.Spy).and.callFake((key: string) => key.startsWith('TS_')
            ? (key === `TS_${vencido}` ? '2000-01-01' : new Date().toISOString()) : cache);
        service.refrescarExistenciaAlmacenesDesdePostgres();
        http.expectOne(req => req.url.endsWith('/almacenes-full')).flush({ rows: almacenes });
        service.leerExistenciasConsolidadas().subscribe();
        http.expectNone(esConsolidada);
        vencido = configurados[0].key;
        service.leerExistenciasConsolidadas().subscribe();
        const req = http.expectOne(esConsolidada);
        expect(req.request.params.get('hospitales')).toBe(configurados[0].cluesimb);
        expect(req.request.params.get('incluirAlmacenes')).toBe('false');
        req.flush({ hospitales: [{ cluesimb: configurados[0].cluesimb, rows: [] }], almacenes: null });
        const emisiones: Inventario[][] = [];
        const subs = configurados.slice(0, 2).map(({ key }) => service.existencias$.get(key)!.subscribe(rows => emisiones.push(rows)));
        expect(emisiones[0]).toEqual([]);
        expect(emisiones[1][0].clave).toBe('CACHE');
        subs.forEach(s => s.unsubscribe());
    });

    it('conserva datos ante HTTP 500 o contrato incompleto y cancela al salir y volver', () => {
        environment.lecturaConsolidadaExistencias = true;
        spyOn(console, 'error');
        const fixture = TestBed.createComponent(DashboardShellComponent);
        fixture.detectChanges();
        const fria = http.expectOne(esConsolidada);
        expect(fria.request.params.get('incluirAlmacenes')).toBe('true');
        fria.flush(respuesta());
        let hospital: Inventario[] = [], almacen: Inventario[] = [];
        const h = service.existencias$.get(configurados[0].key)!.subscribe(rows => hospital = rows);
        const a = service.inventario$.subscribe(rows => almacen = rows);
        fixture.componentInstance.onRefresh();
        http.expectOne(esConsolidada).flush({ error: 'lectura_consolidada_failed' }, { status: 500, statusText: 'Error SQL simulado' });
        expect(hospital[0].disponible).toBe(10);
        expect(almacen.length).toBe(1);
        fixture.componentInstance.onRefresh();
        http.expectOne(esConsolidada).flush({ ...respuesta(99), hospitales: respuesta(99).hospitales.slice(0, -1) });
        expect(hospital[0].disponible).toBe(10);
        expect(console.error).toHaveBeenCalledTimes(2);
        fixture.componentInstance.onRefresh();
        const pendiente = http.expectOne(esConsolidada);
        fixture.destroy();
        expect(pendiente.cancelled).toBeTrue();
        const regreso = TestBed.createComponent(DashboardShellComponent);
        regreso.detectChanges();
        http.expectOne(esConsolidada).flush({ ...respuesta(20), almacenes: null });
        expect(hospital[0].disponible).toBe(20);
        regreso.componentInstance.onRefresh();
        http.expectOne(esConsolidada).flush({ ...respuesta(20), almacenes: { rows: [] } });
        expect(almacen).toEqual([]);
        regreso.destroy();
        h.unsubscribe();
        a.unsubscribe();
    });

    function verificar(input: TemporalExistenciaRow[], resultado: Inventario[]) {
        expect(resultado.map(r => r.procedencia)).toEqual(input.map(r => ({
            cluesimb: r.cluesimb, cluessa: r.cluessa, alias_sas: r.alias_sas, fuente: r.fuente,
        })));
        expect(resultado.map(r => [r.disponible, r.lote, r.caducidad, r.fuente])).toEqual(
            input.map(r => [r.existencia, r.lote ?? '', r.fecha_caducidad ?? null, '']));
    }

    function generarFixture(n: number) {
        const hospitales = configurados.map(({ cluesimb }) => ({ cluesimb, rows: [] as TemporalExistenciaRow[] }));
        const almacenes: TemporalExistenciaRow[] = [];
        const fuentes = ['SAS', 'SALUS', 'FARMACIAS', 'sacia-onco', null];
        for (let i = 0; i < n; i++) {
            const hospital = hospitales[i % hospitales.length];
            const esAlmacen = i % 7 === 0;
            const rows = esAlmacen ? almacenes : hospital.rows;
            rows.push(i % 13 === 0 && rows.length ? { ...rows.at(-1)! } : fila({
                cluesimb: esAlmacen ? 'ALM-' + (i % 3) : hospital.cluesimb,
                alias_sas: esAlmacen ? 'ALM-' + (i % 3) : i % 2 ? 'PENDIENTE' : hospital.cluesimb,
                fuente: fuentes[i % fuentes.length],
                existencia: esAlmacen ? 12 : i % 19 - 4,
                clave_cnis: i % 3 ? '010.000.0101.00' : '010.000.0102.00',
                lote: 'L' + i,
                fecha_caducidad: i % 2 ? '2029-01-01T00:00:00.000Z' : null,
            }));
        }
        return { hospitales, almacenes: { rows: almacenes } };
    }

    function descargarFixture(datos: ReturnType<typeof generarFixture>, consolidar: boolean) {
        if (consolidar) {
            service.leerExistenciasConsolidadas(true).subscribe();
            http.expectOne(esConsolidada).flush(datos);
        } else {
            service.refrescarExistenciaAlmacenesDesdePostgres();
            configurados.forEach(({ key }) => service.refrescarDatosExistencias(key));
            http.expectOne(req => req.url.endsWith('/almacenes-full')).flush(datos.almacenes);
            for (const h of datos.hospitales) {
                http.expectOne(req => req.url.endsWith('/by-unidad-full?cluesimb=' + h.cluesimb)).flush({ rows: h.rows });
            }
        }
    }

    it('PERF-11E · compara filtros, páginas, factores y Excel en ambos caminos y con orden invertido', async () => {
        spyOn(service, 'loadCitasSlimIfNeeded');
        const fixture = TestBed.createComponent(InventarioTabComponent);
        const c = fixture.componentInstance;
        const datos = generarFixture(420);
        const factores = new Map();
        for (const row of [...datos.hospitales.flatMap(h => h.rows), ...datos.almacenes.rows]) {
            const cluesimb = row.cluesimb === configurados.at(-1)!.cluesimb
                ? 'HOSPITAL COMUNITARIO SAN FELIPE' : row.alias_sas!;
            if (cluesimb !== 'PENDIENTE') {
                factores.set(`${row.clave_cnis}__${cluesimb}`, {
                    clave: row.clave_cnis, cluesimb, en_dispensacion: 1, cantidad_fc: 3,
                });
            }
        }
        c['factoresMap'].set(factores);
        const blobs: Blob[] = [];
        spyOn(URL, 'createObjectURL').and.callFake(blob => { blobs.push(blob as Blob); return 'blob:fixture'; });
        spyOn(URL, 'revokeObjectURL');
        const click = spyOn(HTMLAnchorElement.prototype, 'click');
        async function capturar() {
            c.fuente.set('ALL');
            c.onRdlSModeChange('INV_ALL');
            c.query.set('');
            fixture.detectChanges();
            await fixture.whenStable();
            fixture.detectChanges();
            const total = c.filtered().slice();
            c.fuente.set('HOSPITAL');
            c.query.set('l');
            c.onRdlSModeChange('KIT');
            fixture.detectChanges();
            const filtrado = c.filtered().slice();
            const paginas = [25, 50, 100, 200].map(size => {
                c.pageSize.set(size);
                c.page.set(2);
                return c.pageSlice().slice();
            });
            c.pageSize.set(25);
            c.page.set(1);
            expect(c.totalItems()).toBeGreaterThan(c.pageSlice().length);
            c.exportarExcel();
            return { total, filtrado, paginas };
        }
        descargarFixture(datos, false);
        const individual = await capturar();
        descargarFixture(datos, true);
        const consolidado = await capturar();
        expect(consolidado).toEqual(individual);
        expect(individual.total.some(r => r.inventarioDisponible % 1 !== 0)).toBeTrue();
        expect(c.presentacionPagina().some(r => r.conversion === 'Conversión pendiente')).toBeTrue();
        descargarFixture({
            hospitales: datos.hospitales.map(h => ({ ...h, rows: [...h.rows].reverse() })),
            almacenes: { rows: [...datos.almacenes.rows].reverse() },
        }, true);
        const invertido = await capturar();
        const multiconjunto = (rows: unknown[]) => rows.map(row => JSON.stringify(row)).sort();
        expect(multiconjunto(invertido.total)).toEqual(multiconjunto(individual.total));
        expect(multiconjunto(invertido.filtrado)).toEqual(multiconjunto(individual.filtrado));
        expect(invertido.paginas).not.toEqual(individual.paginas);
        expect(click).toHaveBeenCalledTimes(3);
        const bytes = await Promise.all(blobs.map(blob => blob.arrayBuffer()));
        expect(new Uint8Array(bytes[1])).toEqual(new Uint8Array(bytes[0]));
        const libros = bytes.map(buffer => XLSX.read(buffer, { cellStyles: true, cellNF: true }));
        expect(libros[2].SheetNames).toEqual(libros[0].SheetNames);
        expect(libros[0].SheetNames).toEqual(['Existencias']);
        const hojas = libros.map(libro => libro.Sheets['Existencias']);
        const contenido = hojas.map(hoja => XLSX.utils.sheet_to_json<unknown[]>(hoja, { header: 1 }));
        expect(contenido[2][0]).toEqual(contenido[0][0]);
        expect(multiconjunto(contenido[2].slice(1))).toEqual(multiconjunto(contenido[0].slice(1)));
        expect(contenido[2]).not.toEqual(contenido[0]);
        expect(contenido[0].length - 1).toBe(individual.filtrado.length);
        fixture.destroy();
    });

    it('PERF-11E · mide publicación Angular con HTTP simulado, sin DOM', () => {
        for (const n of [1000, 5000, 9000, 18000]) {
            const datos = generarFixture(n);
            const muestras: number[][] = [[], []];
            for (let i = 0; i < 7; i++) {
                for (const modo of i % 2 ? [1, 0] : [0, 1]) {
                    const inicio = performance.now();
                    descargarFixture(datos, modo === 1);
                    if (i >= 2) muestras[modo].push(performance.now() - inicio);
                }
            }
            const resumen = muestras.map(m => m.sort((a, b) => a - b)).map(m => [m[0], m[2], m[4]].map(v => v.toFixed(2)));
            console.info('PERF11E_ANGULAR', n, JSON.stringify(resumen));
        }
    });

    it('conserva hospitales, FARMACIAS, sacia-onco, ausencias y filas repetidas en orden', () => {
        const sas = fila({ cluesimb: 'BCIMB-A', cluessa: 'BCSSA-A', alias_sas: 'Hospital A' });
        const rows = [sas, fila({ cluesimb: 'BCIMB-B', alias_sas: null, fuente: 'FARMACIAS', existencia: 0 }),
            fila({ cluesimb: 'BCIMB-A', fuente: 'sacia-onco', existencia: -2 }),
            fila({ cluesimb: null, fuente: null, alias_sas: 'Nombre ambiguo' }), sas];
        let resultado: Inventario[] = [];
        const sub = service.existencias$.get(Existencias.HGENS)!.subscribe(r => resultado = r);
        service.refrescarDatosExistencias(Existencias.HGENS);
        http.expectOne(req => req.url.includes('/existencias-temp/by-unidad-full?cluesimb=')).flush({ rows });
        verificar(rows, resultado);
        expect<unknown[]>(resultado.map(r => r.almacen)).toEqual(rows.map(r => r.alias_sas));
        sub.unsubscribe();
    });

    it('conserva AZM, AZT, AZE y valores vacíos sin inferir fuente desde el alias', () => {
        const rows = ['azm', 'azt', 'aze'].map(alias_sas => fila({ alias_sas, cluesimb: 'CLUES-' + alias_sas }));
        rows.push(fila({ alias_sas: '', cluesimb: '', fuente: '' }));
        let resultado: Inventario[] = [];
        const sub = service.inventario$.subscribe(r => resultado = r);
        service.refrescarExistenciaAlmacenesDesdePostgres();
        http.expectOne(req => req.url.endsWith('/existencias-temp/almacenes-full')).flush({ rows });
        verificar(rows, resultado);
        expect(resultado.map(r => r.almacen)).toEqual(['AZM', 'AZT', 'AZE', '']);
        sub.unsubscribe();
    });
});

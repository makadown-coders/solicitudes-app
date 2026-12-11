import { signal } from '@angular/core';
import { ComponentFixture, fakeAsync, flushMicrotasks, TestBed, tick } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { BehaviorSubject, of, Subject } from 'rxjs';
import * as XLSX from 'xlsx';
import { FactorUnidad } from '../../../models/factor-unidad';
import { Inventario } from '../../../models/Inventario';
import { ArticulosService } from '../../../services/articulos.service';
import { BalanceoService } from '../../../services/balanceo.service';
import { GruposClavesService } from '../../../services/grupo-clases.service';
import { InventarioService } from '../../../services/inventario.service';
import { ExistenciasTempService } from '../../../services/existencias-temp.service';
import { CitasService } from '../../../services/citas.service';
import { KitsService } from '../../../services/kits.service';
import { ProveedoresService } from '../../../services/proveedores.service';
import { StorageSolicitudService } from '../../../services/storage-solicitud.service';
import { TrazabilidadService } from '../../../services/trazabilidad.service';
import { UnidadesService } from '../../../services/unidades.service';
import { caducidadParaTabla, InventarioTabComponent } from './inventario-tab.component';

describe('InventarioTabComponent · ciclo de vida y concurrencia', () => {
    const clave = '010.000.0101.00';
    const fila = (almacen: string, lote = 'L1'): Inventario => ({
        clave, lote, almacen, partida: '', descripcion: '', disponible: 10,
        comprometidos: 0, fuente: '', caducidad: null, fecha_entrada: null,
    });
    let almacenes: BehaviorSubject<Inventario[]>;
    let hospitales: BehaviorSubject<Inventario[]>;
    let catalogoUnidades: Subject<unknown>;
    let kits: jasmine.Spy;
    let peticiones: Map<string, Subject<{ claves: string[] }>>;
    let factores: Map<string, (factor: FactorUnidad | undefined) => void>;
    let fallosFactor: Map<string, (error: Error) => void>;
    let buscarFactor: jasmine.Spy;
    let getCitasPorClaveXClave: jasmine.Spy;

    beforeEach(() => {
        almacenes = new BehaviorSubject<Inventario[]>([]);
        hospitales = new BehaviorSubject<Inventario[]>([]);
        catalogoUnidades = new Subject();
        peticiones = new Map();
        factores = new Map();
        fallosFactor = new Map();
        kits = jasmine.createSpy().and.returnValue(of([{ codigo: 'A' }, { codigo: 'B' }]));
        getCitasPorClaveXClave = jasmine.createSpy().and.returnValue(of({ ok: true, rows: [], ref: null }));
        buscarFactor = jasmine.createSpy().and.callFake((_clave: string, unidad: string) =>
            new Promise<FactorUnidad | undefined>((resolve, reject) => {
                factores.set(unidad, resolve);
                fallosFactor.set(unidad, reject);
            }));
        TestBed.configureTestingModule({
            imports: [InventarioTabComponent],
            providers: [
                { provide: ActivatedRoute, useValue: { snapshot: { url: [{ path: 'existencias' }] } } },
                { provide: InventarioService, useValue: {
                    inventario$: almacenes, existencias$: new Map([['H', hospitales]]),
                    normalizarClave: (value: string) => value, citasByClaveLote: signal(new Map()),
                    loadCitasSlimIfNeeded: jasmine.createSpy(),
                } },
                { provide: StorageSolicitudService, useValue: { getInventarioFromLocalStorage: () => [] } },
                { provide: UnidadesService, useValue: {
                    load: () => catalogoUnidades, getCluesimbFor: (name: string) => name,
                    getCluesSSAFor: () => '', findByCluesimb: (name: string) => ({ nombre: name }),
                } },
                { provide: ArticulosService, useValue: { getArticulosMapa: () => of({}) } },
                { provide: GruposClavesService, useValue: { load: () => of(new Map()) } },
                { provide: ProveedoresService, useValue: { load: () => of([]), findByNombre: () => undefined } },
                { provide: KitsService, useValue: { list: kits } },
                { provide: BalanceoService, useValue: { obtenerClavesRutasSalud: (kit?: string) => {
                    const response = new Subject<{ claves: string[] }>();
                    peticiones.set(kit ?? 'ALL', response);
                    return response;
                } } },
                { provide: TrazabilidadService, useValue: {
                    getFactorConversionPorUnidad: buscarFactor,
                    esperarCargaGlobalFactores: () => Promise.resolve({ estado: 'success', tieneCacheRestaurada: false, totalEnMemoria: 0 }),
                } },
                { provide: CitasService, useValue: { getCitasPorClaveXClave } },
                { provide: ExistenciasTempService, useValue: { snapshotInfo: () => of({ cargado_en: '2026-12-10T18:30:00.000Z' }) } },
            ],
        });
    });

    function entrar(): ComponentFixture<InventarioTabComponent> {
        const fixture = TestBed.createComponent(InventarioTabComponent);
        fixture.detectChanges();
        tick(100);
        fixture.detectChanges();
        return fixture;
    }

    it('inicia una vez, cancela suscripciones al salir y vuelve a iniciar al regresar', fakeAsync(() => {
        const primero = entrar();
        expect(kits).toHaveBeenCalledTimes(1);
        expect(primero.componentInstance.rdlsMode()).toBe('INV_ALL');
        hospitales.next([fila('H')]);
        primero.detectChanges();
        primero.componentInstance.onRdlSModeChange('A');
        const solicitud = peticiones.get('A')!;
        primero.destroy();
        expect(almacenes.observed || hospitales.observed || catalogoUnidades.observed || solicitud.observed).toBeFalse();
        solicitud.next({ claves: [clave] });
        factores.get('H')!({ clave, cluesimb: 'H', en_dispensacion: 1, cantidad_fc: 2 });
        flushMicrotasks();
        expect(primero.componentInstance.clavesRutasSalud()).toBeNull();
        expect(primero.componentInstance.pageSlice()[0].inventarioDisponible).toBe(10);
        const segundo = entrar();
        expect(kits).toHaveBeenCalledTimes(2);
        expect(segundo.componentInstance.rdlsMode()).toBe('INV_ALL');
        segundo.destroy();
    }));

    it('cancela la inicialización diferida si sale antes de que se ejecute', fakeAsync(() => {
        const fixture = TestBed.createComponent(InventarioTabComponent);
        fixture.detectChanges();
        fixture.destroy();
        tick(100);
        expect(kits).not.toHaveBeenCalled();
    }));

    it('aplica el último kit y descarta respuestas después de volver a inventario completo', fakeAsync(() => {
        const fixture = entrar();
        const c = fixture.componentInstance;
        c.onRdlSModeChange('A');
        c.onRdlSModeChange('B');
        expect(peticiones.get('A')!.observed).toBeFalse();
        peticiones.get('B')!.next({ claves: [clave] });
        peticiones.get('A')!.next({ claves: ['anterior'] });
        expect([...c.clavesRutasSalud()!]).toEqual([clave]);
        c.onRdlSModeChange('RDLS_ALL');
        c.onRdlSModeChange('INV_ALL');
        expect(peticiones.get('ALL')!.observed).toBeFalse();
        peticiones.get('ALL')!.next({ claves: ['anterior'] });
        expect(c.clavesRutasSalud()).toBeNull();
        fixture.destroy();
    }));

    it('vuelve a inventario completo cuando falla el kit vigente', fakeAsync(() => {
        spyOn(console, 'error');
        const fixture = entrar();
        const c = fixture.componentInstance;
        c.onRdlSModeChange('A');
        peticiones.get('A')!.error(new Error('fallo simulado'));
        expect(c.rdlsMode()).toBe('INV_ALL');
        expect(c.clavesRutasSalud()).toBeNull();
        fixture.destroy();
    }));

    for (const orden of [['H', 'A'], ['A', 'H']]) {
        it(`conserva ambos lotes de factores en orden ${orden.join(', ')} y preserva las filas`, fakeAsync(() => {
            const fixture = entrar();
            hospitales.next([fila('H'), fila('H', 'L2')]);
            fixture.detectChanges();
            almacenes.next([fila('A')]);
            fixture.detectChanges();
            hospitales.next([fila('H'), fila('H', 'L2')]);
            fixture.detectChanges();
            expect(buscarFactor.calls.allArgs()).toEqual([[clave, 'H'], [clave, 'A']]);
            for (const unidad of orden) {
                factores.get(unidad)!({ clave, cluesimb: unidad, en_dispensacion: 1, cantidad_fc: unidad === 'H' ? 3 : 2 });
                flushMicrotasks();
                fixture.detectChanges();
            }
            expect(fixture.componentInstance.pageSlice().map(r => [r.clues, r.lote, r.inventarioDisponible]))
                .toEqual([['H', 'L1', 3.33], ['H', 'L2', 3.33], ['A', 'L1', 5]]);
            fixture.destroy();
        }));
    }

    it('reutiliza la proyección al buscar, paginar y recibir factores sin colapsar filas iguales', fakeAsync(() => {
        const normalizar = spyOn(TestBed.inject(InventarioService), 'normalizarClave').and.callThrough();
        const mismoRegistro = fila('H');
        hospitales.next([mismoRegistro, mismoRegistro, { ...fila('H', 'L2'), descripcion: 'Ácido' }]);
        almacenes.next([fila('A')]);
        const fixture = entrar();
        const c = fixture.componentInstance;
        expect(c.totalItems()).toBe(4);
        const proyecciones = normalizar.calls.count();
        const primerasFilas = Array.from(fixture.nativeElement.querySelectorAll('tbody tr'));
        expect(c.trackByFila(0)).not.toBe(c.trackByFila(1));

        factores.get('H')!({ clave, cluesimb: 'H', en_dispensacion: 1, cantidad_fc: 3 });
        factores.get('A')!(undefined);
        flushMicrotasks();
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('tbody tr')).toBe(primerasFilas[0]);
        expect(c.pageSlice().map(r => r.inventarioDisponible)).toEqual([3.33, 3.33, 3.33, 10]);

        c.fuente.set('HOSPITAL');
        c.query.set('  ÁCIDO  ');
        expect(c.filtered().map(r => r.lote)).toEqual(['L2']);
        c.query.set('acido');
        expect(c.totalItems()).toBe(0);
        c.query.set('l1');
        expect(c.totalItems()).toBe(2);
        for (const size of [25, 50, 100, 200]) {
            c.pageSize.set(size);
            expect(c.pageSlice().map(r => r.lote)).toEqual(['L1', 'L1']);
        }
        expect(normalizar.calls.count()).toBe(proyecciones);
        fixture.destroy();
    }));

    it('permite buscar el CLUES original sin cambiar el CLUES operativo ni el origen financiero', fakeAsync(() => {
        const procedencia = { cluesimb: 'CLUES-ORIGINAL', alias_sas: null, fuente: 'FARMACIAS' };
        const sinAlias = { ...fila(''), procedencia };
        hospitales.next([sinAlias, sinAlias, { ...fila('Nombre ambiguo'), procedencia: { cluesimb: null, fuente: null } }]);
        const fixture = entrar();
        const c = fixture.componentInstance;
        c.query.set('clues-original');
        expect(c.filtered().map(r => [r.clues, r.procedencia, r.inventarioDisponible, r.fuenteFinanciamiento]))
            .toEqual([['', procedencia, 10, ''], ['', procedencia, 10, '']]);
        expect(buscarFactor).not.toHaveBeenCalledWith(clave, 'CLUES-ORIGINAL');
        c.query.set('nombre ambiguo');
        expect(c.filtered()[0].procedencia).toEqual({ cluesimb: null, fuente: null });
        fixture.destroy();
    }));

    it('muestra el CLUES operativo y revela el estado de conversión solo al expandir el detalle', fakeAsync(() => {
        const repetida = { ...fila('H'), caducidad: '2025-01-01', fecha_entrada: '2025-01-01',
            procedencia: { fuente: 'SAS', cluesimb: 'ORIGINAL-H' } };
        hospitales.next([repetida, repetida,
            { ...fila('J'), caducidad: '2025-02-30', procedencia: { fuente: 'SALUS' } },
            { ...fila('K'), procedencia: { fuente: 'FARMACIAS', cluesimb: 'K' } }, fila('')]);
        almacenes.next([{ ...fila('A'), procedencia: { fuente: 'sacia-onco' } },
            { ...fila('B'), disponible: 0, procedencia: { fuente: null } }]);
        const fixture = entrar();
        const c = fixture.componentInstance;
        const celda = (filaIndice: number, col: number) =>
            (fixture.nativeElement.querySelectorAll('tbody tr')[filaIndice].cells[col].textContent as string).trim();
        expect(fixture.nativeElement.textContent).toContain('Última actualización de existencias:');
        expect(c.totalItems()).toBe(7);
        expect([0, 1, 2, 3, 4, 5, 6].map(i => celda(i, 1))).toEqual(['H', 'H', 'J', 'K', 'Sin dato', 'A', 'B']);
        expect(c.pageSlice()[0].procedencia).toEqual(repetida.procedencia);
        const detalles = fixture.nativeElement.querySelectorAll('tbody details') as NodeListOf<HTMLDetailsElement>;
        expect(Array.from(detalles).every(d => !d.open)).toBeTrue();
        const numero = (i: number) => detalles[i].querySelector('summary')?.firstChild?.textContent?.trim();
        expect(numero(0)).toBe('10');
        expect(numero(6)).toBe('0');
        detalles[0].querySelector('summary')!.click();
        expect(detalles[0].open).toBeTrue();
        expect(celda(0, 15)).toBe('2025-01-01');
        expect(celda(2, 15)).toBe('Sin dato');
        expect(celda(0, 12)).toContain('Conversión pendiente');
        expect(buscarFactor.calls.count()).toBe(5);
        factores.get('H')!({ clave, cluesimb: 'H', en_dispensacion: 1, cantidad_fc: 2 });
        factores.get('J')!({ clave, cluesimb: 'J', en_dispensacion: 0, cantidad_fc: 1 });
        fallosFactor.get('K')!(new Error('fallo simulado'));
        flushMicrotasks();
        fixture.detectChanges();
        expect(celda(2, 12)).toContain('Cantidad base · conversión sin verificar');
        expect(celda(3, 12)).toContain('Cantidad base · conversión sin verificar');
        expect(celda(5, 12)).toContain('Conversión pendiente');
        factores.get('A')!(undefined);
        factores.get('B')!(undefined);
        flushMicrotasks();
        fixture.detectChanges();
        expect(celda(0, 12)).toContain('Convertida');
        expect(numero(0)).toBe('5');
        expect(c.pageSlice().map(r => r.inventarioDisponible)).toEqual([5, 5, 10, 10, 10, 10, 0]);
        // El efecto existente vuelve a consultar el par rechazado al publicarse el lote.
        expect(buscarFactor.calls.allArgs().map(args => args[1])).toEqual(['H', 'J', 'K', 'A', 'B', 'K']);
        fixture.destroy();
    }));

    it('muestra la caducidad civil sin convertirla a la zona horaria local', fakeAsync(() => {
        const casos: [Inventario['caducidad'], string][] = [
            ['2029-01-01T00:00:00.000Z', '2029-01-01'],
            ['2027-06-15T00:00:00.000Z', '2027-06-15'],
            ['2028-12-31', '2028-12-31'],
            ['2028-03-01T00:00:00.000Z', '2028-03-01'],
            ['2028-02-29T00:00:00.000Z', '2028-02-29'],
            ['2027-02-29T00:00:00.000Z', 'Sin dato'],
            ['2028-13-01', 'Sin dato'],
            ['2028-04-31', 'Sin dato'],
            [null, 'Sin dato'],
            ['', 'Sin dato'],
            ['desconocida', 'Sin dato'],
            ['2029-01-01T10:30:00.000Z', '2029-01-01T10:30:00.000Z'],
            ['2028-09-30T07:00:00.000Z', '2028-09-30'],
            ['2028-05-01T07:00:00.000Z', '2028-05-01'],
            ['2029-01-01T00:00:00.000-08:00', '2029-01-01T00:00:00.000-08:00'],
        ];
        const filas = casos.map(([caducidad]) => ({ ...fila('H'), caducidad }));
        hospitales.next(filas);
        const fixture = entrar();
        const celdas = fixture.nativeElement.querySelectorAll('tbody tr') as NodeListOf<HTMLTableRowElement>;
        expect(Array.from(celdas, tr => tr.cells[15].textContent?.trim())).toEqual(casos.map(caso => caso[1]));

        const tijuana = new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Tijuana', day: 'numeric' });
        expect(tijuana.format(new Date('2029-01-01T00:00:00.000Z'))).toBe('31');
        expect(celdas[0].cells[15].textContent?.trim()).toBe('2029-01-01');
        expect(filas.map(r => r.caducidad)).toEqual(casos.map(caso => caso[0]));
        fixture.destroy();
    }));

    it('usa la terminología de Existencias sin cambiar los valores del selector', fakeAsync(() => {
        const fixture = entrar();
        const tabla = fixture.nativeElement as HTMLElement;
        expect(tabla.querySelector('h1')?.textContent?.trim()).toBe('Existencias');
        expect(tabla.querySelector('option[value="INV_ALL"]')?.textContent?.trim()).toBe('Existencias · todas las claves');
        expect(tabla.textContent).toContain('Orden de suministro');
        expect(tabla.textContent).toContain('Exportar existencias');
        expect(tabla.textContent).not.toMatch(/\b(Inventario|Citas)\b/i);
        expect(fixture.componentInstance.rdlsMode()).toBe('INV_ALL');
        fixture.destroy();
    }));

    it('preserva la base si falta el factor y exporta el conjunto filtrado completo', async () => {
        const blobs: Blob[] = [];
        const nombres: string[] = [];
        let valoresPreservados: (string | number | null)[][] = [];
        fakeAsync(() => {
            const fixture = entrar();
            const c = fixture.componentInstance;
            const repetida = { ...fila('H', 'L2'), caducidad: '2029-01-01T00:00:00.000Z', fecha_entrada: '2025-01-01' };
            hospitales.next([
                { ...fila('H'), disponible: 0 }, repetida, repetida,
                { ...fila('H', 'L3'), caducidad: '2027-02-29', fecha_entrada: '' },
                { ...fila('H', 'L4'), caducidad: '2028-02-29', fecha_entrada: '2029-01-01T00:00:00.000-08:00' },
            ]);
            fixture.detectChanges();
            factores.get('H')!({ clave, cluesimb: 'H', en_dispensacion: 1, cantidad_fc: 3 });
            flushMicrotasks();
            fixture.detectChanges();
            hospitales.next([...hospitales.value, { ...fila('P', 'L5'), caducidad: '2029-01-01T12:30:00.000Z' },
                { ...fila('J', 'L6'), caducidad: '' }]);
            fixture.detectChanges();
            c.fuente.set('HOSPITAL');
            c.pageSize.set(1);
            c.onRdlSModeChange('A');
            peticiones.get('A')!.next({ claves: [clave] });
            fixture.detectChanges();
            expect(c.pageSlice().length).toBe(1);
            valoresPreservados = c.filtered().map(r => [
                'BAJA CALIFORNIA', r.clues, r.clues, r.ordenDeSuministro ?? '', r.rfcProveedor ?? '',
                r.fuenteFinanciamiento ?? '', r.partidaPresupuestal ?? '', r.clave, r.categoria ?? '', '',
                r.descripcion ?? '', r.precioUnitario, r.valorTotal, r.inventarioDisponible, r.unidadMedida ?? '', r.lote,
            ]);
            spyOn(URL, 'createObjectURL').and.callFake(value => { blobs.push(value as Blob); return 'blob:test'; });
            spyOn(HTMLAnchorElement.prototype, 'click').and.callFake(function (this: HTMLAnchorElement) {
                nombres.push(this.download);
            });
            spyOn(URL, 'revokeObjectURL');
            buscarFactor.and.callFake((_c: string, u: string) =>
                Promise.resolve(u === 'H' ? { clave, cluesimb: 'H', en_dispensacion: 1, cantidad_fc: 3 } : undefined)
            );
            c.exportarExcel();
            flushMicrotasks();
            hospitales.next(hospitales.value.map(r => ({
                ...r, procedencia: { cluesimb: 'ORIGINAL-H', fuente: 'sacia-onco' },
            })));
            c.exportarExcel();
            flushMicrotasks();
            expect(blobs.length).toBe(2);
            tick(60000);
            fixture.destroy();
        })();
        const [anterior, conProcedencia] = await Promise.all(blobs.map(blob => blob.arrayBuffer()));
        expect(new Uint8Array(conProcedencia)).toEqual(new Uint8Array(anterior));
        const libro = XLSX.read(conProcedencia, { cellStyles: true });
        expect(nombres.length).toBe(2);
        nombres.forEach(nombre => expect(nombre).toMatch(/^Existencias_IMSSB_\d{8}_\d{6}\.xlsx$/));
        expect(libro.SheetNames).toEqual(['Existencias']);
        const hoja = libro.Sheets['Existencias'];
        expect(hoja['!ref']).toBe('A1:U8');
        expect(XLSX.utils.sheet_to_json<string[]>(hoja, { header: 1 })[0]).toEqual([
            'ENTIDAD FEDERATIVA', 'CLUES', 'UNIDAD', 'ORDEN DE SUMINISTRO', 'RFC PROVEEDOR',
            'FUENTE DE FINANCIAMIENTO', 'PARTIDA PRESUPUESTAL', 'CLAVE/CNIS', 'CATEGORÍA', 'GRUPO / INSUMO',
            'DESCRIPCIÓN', 'PRECIO UNITARIO', 'VALOR TOTAL', 'INSUMO EN CPM', 'ESTADO DEL INSUMO',
            'INVENTARIO DISPONIBLE', 'UNIDAD DE MEDIDA', 'LOTE', 'FECHA DE CADUCIDAD', 'FECHA DE FABRICACIÓN', 'FECHA DE RECEPCIÓN',
        ]);
        expect(hoja['!cols']?.map(col => col.wch)).toEqual([18, 16, 30, 18, 26, 12, 18, 18, 24, 60, 14, 16, 12, 8, 16, 18, 18, 20, 20, 20]);
        const columnasPreservadas = 'ABCDEFGHIJKLMPQR';
        valoresPreservados.forEach((valores, i) => valores.forEach((valor, j) => {
            const celda = hoja[columnasPreservadas[j] + (i + 2)];
            if (valor === null) expect(celda).toBeUndefined();
            else {
                expect(celda.v).toBe(valor);
                expect(celda.t).toBe(typeof valor === 'number' ? 'n' : 's');
            }
        }));
        for (let i = 2; i <= 8; i++) {
            for (const columna of ['N', 'O', 'T']) expect(hoja[columna + i]).toBeUndefined();
        }
        expect(hoja['P2']).toEqual(jasmine.objectContaining({ t: 'n', v: 0 }));
        expect(hoja['P3'].v).toBe(3.33);
        expect(hoja['P7'].v).toBe(10);
        expect(hoja['S2']).toBeUndefined();
        expect(hoja['U2']).toBeUndefined();
        expect(hoja['S3']).toEqual(jasmine.objectContaining({ t: 's', v: '01/01/2029 00:00:00' }));
        expect(hoja['S4'].v).toBe(hoja['S3'].v);
        expect(hoja['U3'].v).toBe('01/01/2025 00:00:00');
        expect(hoja['S5']).toBeUndefined();
        expect(hoja['U5']).toBeUndefined();
        expect(hoja['S6'].v).toBe('29/02/2028 00:00:00');
        expect(hoja['U6'].v).toBe('2029-01-01T00:00:00.000-08:00');
        expect(hoja['S7'].v).toBe('2029-01-01T12:30:00.000Z');
        expect(hoja['S8']).toBeUndefined();
    });

    it('consulta órdenes de suministro solo por acción del usuario y muestra múltiples órdenes/recepciones, periodo y límite', fakeAsync(() => {
        hospitales.next([fila('H')]);
        const fixture = entrar();
        expect(getCitasPorClaveXClave).not.toHaveBeenCalled();

        getCitasPorClaveXClave.and.returnValue(of({
            ok: true,
            ref: null,
            rows: [
                {
                    id: 1,
                    orden_de_suministro: 'OS-100',
                    unidad: 'HOSPITAL GENERAL',
                    fecha_emision: '2026-01-10T08:00:00.000Z',
                    fecha_recepcion_lista: ['2026-01-15', '2026-01-20'],
                    proveedor: 'PROVEEDOR A',
                    estatus: 'RECIBIDA',
                    no_de_piezas_emitidas: 100,
                    pzas_recibidas_por_la_entidad: 80,
                },
                {
                    id: 2,
                    orden_de_suministro: 'OS-101',
                    unidad: 'ALMACEN TIJUANA',
                    fecha_emision: '2026-01-12',
                    fecha_recepcion_lista: [],
                    proveedor: 'PROVEEDOR B',
                    estatus: 'PENDIENTE',
                    no_de_piezas_emitidas: 50,
                    pzas_recibidas_por_la_entidad: 0,
                },
            ],
        }));

        const btnClave = fixture.nativeElement.querySelector('tbody tr td:nth-child(7) button') as HTMLButtonElement;
        btnClave.click();
        fixture.detectChanges();

        expect(getCitasPorClaveXClave).toHaveBeenCalledWith({
            clave,
            windowDays: 30,
            incluyeNoRecibidas: true,
            limit: 200,
        });

        const dialog = fixture.nativeElement.querySelector('[role="dialog"]') as HTMLElement;
        expect(dialog).toBeTruthy();
        expect(dialog.getAttribute('aria-modal')).toBe('true');
        expect(dialog.textContent).toContain('OS-100');
        expect(dialog.textContent).toContain('OS-101');
        expect(dialog.textContent).toContain('2026-01-10');
        expect(dialog.textContent).toContain('2026-01-15, 2026-01-20');
        expect(dialog.textContent).toContain('últimos 30 días');
        expect(dialog.textContent).toContain('Límite: 200 registros');

        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('[role="dialog"]')).toBeNull();
        fixture.destroy();
    }));

    it('maneja estado vacío, error con reintento, cambio rápido de clave y cierre durante consulta', fakeAsync(() => {
        const fixture = entrar();
        const c = fixture.componentInstance;

        const respA = new Subject<{ ok: boolean; rows: any[]; ref: any }>();
        const respB = new Subject<{ ok: boolean; rows: any[]; ref: any }>();
        getCitasPorClaveXClave.and.returnValues(respA, respB);

        c.consultarOrdenesDeClave('010.000.0001.00');
        c.consultarOrdenesDeClave('010.000.0002.00');
        expect(respA.observed).toBeFalse();

        respB.next({ ok: true, rows: [], ref: null });
        fixture.detectChanges();
        expect(c.ordenesModalEstado()).toBe('empty');

        const respErr = new Subject<{ ok: boolean; rows: any[]; ref: any }>();
        const respRetry = new Subject<{ ok: boolean; rows: any[]; ref: any }>();
        getCitasPorClaveXClave.and.returnValues(respErr, respRetry);

        c.consultarOrdenesDeClave('010.000.0003.00');
        respErr.error(new Error('Network error'));
        fixture.detectChanges();
        expect(c.ordenesModalEstado()).toBe('error');

        c.reintentarOrdenesModal();
        expect(c.ordenesModalEstado()).toBe('loading');
        c.cerrarOrdenesModal();
        expect(respRetry.observed).toBeFalse();
        expect(c.ordenesModalVisible()).toBeFalse();
        fixture.destroy();
    }));

    it('muestra exactamente 16 columnas visibles sin Partida, Insumo en CPM ni Estado y conserva Caducidad', fakeAsync(() => {
        hospitales.next([{ ...fila('H'), caducidad: '2028-09-30T07:00:00.000Z' }]);
        const fixture = entrar();

        const ths = Array.from(
            fixture.nativeElement.querySelectorAll('thead th') as NodeListOf<HTMLTableCellElement>,
            th => th.textContent?.trim()
        );
        expect(ths.length).toBe(16);
        expect(ths).not.toContain('Partida');
        expect(ths).not.toContain('Insumo en CPM');
        expect(ths).not.toContain('Estado');
        expect(ths).not.toContain('Fabricación');
        expect(ths).not.toContain('Recepción');
        expect(ths[15]).toBe('Caducidad');

        const tr = fixture.nativeElement.querySelector('tbody tr') as HTMLTableRowElement;
        expect(tr.cells.length).toBe(16);
        expect(tr.cells[15].textContent?.trim()).toBe('2028-09-30');
        fixture.destroy();
    }));

    it('exportarExcel captura snapshot, espera factores globales, deduplica pares y bloquea descargas simultáneas', fakeAsync(() => {
        let resolverCarga!: (v: { estado: 'success' | 'error'; tieneCacheRestaurada: boolean; totalEnMemoria: number }) => void;
        const trazaSrv = TestBed.inject(TrazabilidadService) as any;
        spyOn(trazaSrv, 'esperarCargaGlobalFactores').and.returnValue(
            new Promise(resolve => { resolverCarga = resolve; })
        );
        buscarFactor.and.callFake((_clave: string, unidad: string) =>
            Promise.resolve(unidad === 'H' ? { clave, cluesimb: 'H', en_dispensacion: 1, cantidad_fc: 2 } : undefined)
        );

        hospitales.next([
            fila('H', 'L1'),
            fila('H', 'L2'),
            fila('', 'L3'),
        ]);
        const fixture = entrar();
        const c = fixture.componentInstance;

        const libros: XLSX.WorkBook[] = [];
        spyOn(XLSX.utils, 'book_append_sheet').and.callFake((wb: XLSX.WorkBook, ws: XLSX.WorkSheet, name?: string) => {
            const sheetName = name ?? 'Existencias';
            wb.SheetNames.push(sheetName);
            wb.Sheets[sheetName] = ws;
            libros.push(wb);
            return sheetName;
        });
        spyOn(URL, 'createObjectURL').and.returnValue('blob:test');
        spyOn(HTMLAnchorElement.prototype, 'click');
        spyOn(URL, 'revokeObjectURL');

        c.exportarExcel();
        c.exportarExcel(); // simultánea ignorada
        expect(c.exportandoExcel()).toBeTrue();

        // Cambio de filtro durante la espera no debe alterar el snapshot capturado
        c.query.set('L3');
        fixture.detectChanges();

        resolverCarga({ estado: 'success', tieneCacheRestaurada: false, totalEnMemoria: 1 });
        flushMicrotasks();
        fixture.detectChanges();

        expect(c.exportandoExcel()).toBeFalse();
        expect(libros.length).toBe(1);
        const hoja = libros[0].Sheets['Existencias'];
        expect(hoja['P2'].v).toBe(5); // H L1: 10 / 2
        expect(hoja['P3'].v).toBe(5); // H L2: 10 / 2
        expect(hoja['P4'].v).toBe(10); // sin CLUES: base 10
        fixture.destroy();
    }));

    it('exportarExcel no genera archivo y muestra aviso cuando esperarCargaGlobalFactores falla', fakeAsync(() => {
        const trazaSrv = TestBed.inject(TrazabilidadService) as any;
        spyOn(trazaSrv, 'esperarCargaGlobalFactores').and.returnValue(
            Promise.resolve({ estado: 'error', tieneCacheRestaurada: false, totalEnMemoria: 0 })
        );
        hospitales.next([fila('H')]);
        const fixture = entrar();
        const c = fixture.componentInstance;
        const appendSpy = spyOn(XLSX.utils, 'book_append_sheet');

        c.exportarExcel();
        flushMicrotasks();
        fixture.detectChanges();

        expect(appendSpy).not.toHaveBeenCalled();
        expect(c.exportError()).toContain('No fue posible obtener los factores de conversión. Puedes reintentar la exportación.');
        expect(c.exportandoExcel()).toBeFalse();
        fixture.destroy();
    }));

    it('exportarExcel permite recuperar la descarga en el segundo clic tras un fallo inicial', fakeAsync(() => {
        const trazaSrv = TestBed.inject(TrazabilidadService) as any;
        let estadoActual: 'error' | 'success' = 'error';
        trazaSrv.getEstadoCargaGlobalFactores = () => ({
            estado: estadoActual,
            tieneCacheRestaurada: false,
            totalEnMemoria: 0,
        });
        trazaSrv.esperarCargaGlobalFactores = jasmine.createSpy().and.callFake(() =>
            Promise.resolve({ estado: estadoActual, tieneCacheRestaurada: false, totalEnMemoria: 0 })
        );
        trazaSrv.reintentarCargaGlobalFactores = jasmine.createSpy().and.returnValues(
            Promise.resolve({ estado: 'error', tieneCacheRestaurada: false, totalEnMemoria: 0 }),
            Promise.resolve({ estado: 'success', tieneCacheRestaurada: false, totalEnMemoria: 1 })
        );
        buscarFactor.and.returnValue(Promise.resolve({ clave, cluesimb: 'H', en_dispensacion: 1, cantidad_fc: 2 }));

        hospitales.next([fila('H')]);
        const fixture = entrar();
        const c = fixture.componentInstance;

        const libros: XLSX.WorkBook[] = [];
        spyOn(XLSX.utils, 'book_append_sheet').and.callFake((wb: XLSX.WorkBook, ws: XLSX.WorkSheet, name?: string) => {
            const sheetName = name ?? 'Existencias';
            wb.SheetNames.push(sheetName);
            wb.Sheets[sheetName] = ws;
            libros.push(wb);
            return sheetName;
        });
        spyOn(URL, 'createObjectURL').and.returnValue('blob:test');
        spyOn(HTMLAnchorElement.prototype, 'click');
        spyOn(URL, 'revokeObjectURL');

        // Primer clic: falla
        c.exportarExcel();
        flushMicrotasks();
        expect(libros.length).toBe(0);
        expect(c.exportError()).toContain('No fue posible obtener los factores de conversión');

        // Segundo clic: reintenta y descarga
        c.exportarExcel();
        flushMicrotasks();
        expect(trazaSrv.reintentarCargaGlobalFactores).toHaveBeenCalledTimes(2);
        expect(c.exportError()).toBe('');
        expect(libros.length).toBe(1);
        expect(libros[0].Sheets['Existencias']['P2'].v).toBe(5);
        fixture.destroy();
    }));
});

describe('caducidadParaTabla · presentación de fechas civiles', () => {
    it('formatea fechas civiles y medianoche UTC / America/Tijuana sin desplazar el día', () => {
        expect(caducidadParaTabla('2028-09-30T07:00:00.000Z', '2028-09-30T07:00:00.000Z')).toBe('2028-09-30');
        expect(caducidadParaTabla('2030-02-28T08:00:00.000Z', '2030-02-28T08:00:00.000Z')).toBe('2030-02-28');
        expect(caducidadParaTabla('2028-09-30T00:00:00.000Z', '2028-09-30T00:00:00.000Z')).toBe('2028-09-30');
        expect(caducidadParaTabla('2028-09-30', '2028-09-30')).toBe('2028-09-30');
    });

    it('maneja correctamente cambio estacional en America/Tijuana y fecha bisiesta', () => {
        // En 2028-11-05 termina el horario de verano en America/Tijuana (a las 02:00 local).
        // La medianoche local 2028-11-05 00:00:00 aún es PDT (UTC-7 -> 07:00Z).
        expect(caducidadParaTabla('2028-11-05T07:00:00.000Z', '2028-11-05T07:00:00.000Z')).toBe('2028-11-05');
        // El 2028-11-06 la medianoche local ya es PST (UTC-8 -> 08:00Z).
        expect(caducidadParaTabla('2028-11-06T08:00:00.000Z', '2028-11-06T08:00:00.000Z')).toBe('2028-11-06');
        // Si llega 07:00Z en invierno (2028-11-06), en Tijuana es 23:00 del día anterior -> no es fecha civil.
        expect(caducidadParaTabla('2028-11-06T07:00:00.000Z', '2028-11-06T07:00:00.000Z')).toBe('2028-11-06T07:00:00.000Z');
        // Fecha bisiesta válida
        expect(caducidadParaTabla('2028-02-29T08:00:00.000Z', '2028-02-29T08:00:00.000Z')).toBe('2028-02-29');
    });

    it('conserva timestamps con hora significativa o desplazamiento explícito y devuelve null en inválidos/vacíos', () => {
        expect(caducidadParaTabla('2029-01-01T12:30:00.000Z', '2029-01-01T12:30:00.000Z')).toBe('2029-01-01T12:30:00.000Z');
        expect(caducidadParaTabla('2029-01-01T00:00:00.000-08:00', '2029-01-01T00:00:00.000-08:00')).toBe('2029-01-01T00:00:00.000-08:00');
        expect(caducidadParaTabla('2029-02-29', '2029-02-29')).toBeNull(); // fecha imposible
        expect(caducidadParaTabla(null, '2025-01-01')).toBeNull();
        expect(caducidadParaTabla('', '2025-01-01')).toBeNull();
    });
});

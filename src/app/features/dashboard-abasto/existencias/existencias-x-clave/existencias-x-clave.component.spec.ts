import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { of, throwError } from 'rxjs';
import { ArticulosService } from '../../../../services/articulos.service';
import { CitasService } from '../../../../services/citas.service';
import { CpmService } from '../../../../services/cpm.service';
import { ExistenciasTempService } from '../../../../services/existencias-temp.service';
import { InventarioService } from '../../../../services/inventario.service';
import { StorageSolicitudService } from '../../../../services/storage-solicitud.service';
import { TrazabilidadService } from '../../../../services/trazabilidad.service';
import { ExistenciasXClaveComponent } from './existencias-x-clave.component';

describe('Análisis por clave con existencias actuales', () => {
    it('ignora el resumen guardado, relee Materno Tijuana y distingue un fallo de un saldo cero', async () => {
        const clave = '010.000.0104.00';
        const clues = 'BCIMB001352';
        const detalleUnidadActual = jasmine.createSpy('detalleUnidadActual').and.returnValue(of([]));
        const detalleAlmacenesActual = jasmine.createSpy('detalleAlmacenesActual').and.returnValue(of([]));
        TestBed.configureTestingModule({
            imports: [ExistenciasXClaveComponent],
            providers: [
                { provide: ActivatedRoute, useValue: { snapshot: { url: [{ path: 'xclave' }] } } },
                { provide: ArticulosService, useValue: {} },
                { provide: CitasService, useValue: { getCitasPorClaveXClave: () => of({ rows: [] }) } },
                { provide: CpmService, useValue: { cpmsFor: () => of([]) } },
                { provide: ExistenciasTempService, useValue: {
                    detalleUnidadActual, detalleAlmacenesActual, snapshotInfo: () => of({ cargado_en: null }),
                } },
                { provide: InventarioService, useValue: { normalizarClave: (valor: string) => valor } },
                { provide: StorageSolicitudService, useValue: {} },
                { provide: TrazabilidadService, useValue: { getFactorConversionPorUnidad: async () => null } },
            ],
        });
        const componente = TestBed.createComponent(ExistenciasXClaveComponent).componentInstance;
        const leerGuardado = spyOn(Storage.prototype, 'getItem').and.returnValue(
            JSON.stringify({ clave, existencia: 44301 }),
        );
        const escribirGuardado = spyOn(Storage.prototype, 'setItem');
        spyOn(console, 'log');
        componente.cargaOnTabActivated();
        const seleccionar = () => componente.selectClave({ clave, descripcion: 'Paracetamol' });
        const materno = () => componente.datosAgrupados.flatMap(g => g.unidades).find(u => u.cluesimb === clues);

        await seleccionar();
        expect(materno()?.clave.existencia).toBe(0);
        expect(componente.errorExistencias()).toBe('');

        detalleUnidadActual.and.callFake((unidad: string) =>
            of(unidad === clues ? [{ clave_cnis: clave, existencia: '4' }] : []));
        detalleAlmacenesActual.and.returnValue(of([
            { clave_cnis: clave, existencia: '7', alias_sas: 'ALMACEN IMSS BIENESTAR TIJUANA' },
        ]));
        await seleccionar();
        expect(materno()?.clave.existencia).toBe(4);
        expect(componente.totalExistenciaEnAlmacen('Tijuana')).toBe(7);
        expect(detalleUnidadActual.calls.allArgs().filter(args => args[0] === clues).length).toBe(2);
        expect(leerGuardado).not.toHaveBeenCalled();
        expect(escribirGuardado).not.toHaveBeenCalled();

        detalleUnidadActual.and.returnValue(throwError(() => new Error('Fallo simulado')));
        await seleccionar();
        expect(componente.errorExistencias()).toContain('No se pudo consultar');
        expect(componente.datosAgrupados).toEqual([]);
        expect(componente.loadingClave()).toBeFalse();
    });
});

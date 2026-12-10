import { CoberturaClavesComponent } from './cobertura-claves';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import * as xlsx from 'xlsx';
import { SurtimientoPrimerNivelService } from '../../services/surtimiento-primer-nivel.service';
import { SurtimientoSegundoNivelService } from '../../services/surtimiento-segundo-nivel.service';
import { SurtimientoComponent } from './solicitado-vs-surtido/surtimiento.component';
import { SurtimientoSegundoNivelComponent } from './solicitado-vs-surtido-segundo-nivel/surtimiento-segundo-nivel.component';

describe('Presentación de Solicitado vs. Surtido', () => {
  const contexto = {
    corte: '2026-12-10', zonas: ['AZT' as const], almacenes: [],
    ventanaSolicitudes: { desde: '2026-12-01', hasta: '2026-12-03' },
    ventanaSalidas: { desde: '2026-12-04', hasta: '2026-12-10' },
    incidencias: [], sinSolicitud: [], sustituciones: [], limitacionesTemporales: [],
  };
  const filas = [
    { clues: 'A', clave: '001', surtido: 12, cobertura: 100, movimiento: true, estado: 'Excedente' },
    { clues: 'B', clave: '001', surtido: 3, cobertura: 30, movimiento: true, estado: 'Parcial' },
    { clues: 'B', clave: '002', surtido: 0, cobertura: 0, movimiento: false, estado: 'Sin registro' },
    { clues: 'B', clave: '003', surtido: -5, cobertura: 0, movimiento: true, estado: 'Surtido neto negativo' },
    { clues: 'C', clave: '001', surtido: 0, cobertura: null, movimiento: false, estado: 'CLUES ambigua' },
  ].map(fila => ({
    ...fila, nombre: 'Unidad ' + fila.clues, municipio: 'Tijuana', jurisdiccion: fila.clues === 'C' ? 'Mexicali' : 'Tijuana',
    solicitado: 10, descripcion: 'Descripción', solicitudIds: ['1'], solicitudes: [],
    relacion: fila.cobertura, pendiente: fila.cobertura === null ? null : Math.max(0, 10 - fila.surtido),
    excedente: fila.cobertura === null ? null : Math.max(0, fila.surtido - 10),
  }));

  beforeEach(() => TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: SurtimientoPrimerNivelService, useValue: {} },
      { provide: SurtimientoSegundoNivelService, useValue: {} },
    ],
  }));

  async function exportar(componente: { excel(): Promise<void> }) {
    const guardar = spyOn(URL, 'createObjectURL').and.returnValue('blob:simulado');
    spyOn(HTMLAnchorElement.prototype, 'click');
    await componente.excel();
    expect(guardar).toHaveBeenCalledTimes(1);
    const blob = guardar.calls.mostRecent().args[0] as Blob;
    return xlsx.read(await blob.arrayBuffer(), { cellNF: true, cellStyles: true });
  }

  it('mantiene el porcentaje por unidad de Primer Nivel y exporta estados y cantidades', async () => {
    const fixture = TestBed.createComponent(SurtimientoComponent);
    const comp = fixture.componentInstance;
    comp.informe.set({
      ...contexto, solicitudesDesde: '', solicitudesHasta: '', ventanas: [],
      filas: filas.map(f => ({ ...f, tieneMovimiento: f.movimiento })),
      desgloseProgramatico: [{
        clues: 'A', clave: '001', vertiente: 'APS', programa: null, programaNombre: null, cantidad: 10,
        evidencia: 'REGISTRADA', condicion: 'EXCLUSIVO', ramificaciones: ['General'],
        surtido: 12, pendiente: 0, excedente: 2, cobertura: 100, relacion: 120,
      }],
    });
    fixture.detectChanges();
    expect(comp.unidades().map(u => u.porClaves)).toEqual([100, 0, null]);
    expect(comp.resumen()).toEqual({ solicitadas: 5, evaluables: 4, cubiertas: 1, parciales: 1, sinSalida: 2, noEvaluables: 1, porClaves: 25 });
    expect(fixture.nativeElement.textContent).toContain('Surtido neto negativo');
    expect(comp.distribucion()).toEqual({ ...comp.resumen(), sinSalida: 1, sinCoberturaConMovimiento: 1 });
    const distribucion = fixture.nativeElement.querySelector('[aria-label="Distribución consolidada de estados"]');
    expect(distribucion.textContent).toContain('1 sin salida registrada');
    expect(distribucion.textContent).toContain('1 no evaluables');
    expect(distribucion.querySelectorAll('app-distribucion-claves').length).toBe(1);
    comp.unidad.set('Unidad C');
    fixture.detectChanges();
    expect(comp.distribucion().evaluables).toBe(0);
    expect(distribucion.textContent).toContain('N/D');
    comp.unidad.set('');
    const libro = await exportar(comp);
    expect(libro.SheetNames).toEqual(['RESUMEN_EJECUTIVO', 'COBERTURA_POR_UNIDAD', 'Conciliación', 'Sin solicitud', 'Incidencias', 'SUSTITUCIONES_POTENCIALES', 'ABASTO_APS', 'ABASTO_PREVENTIVOS', 'COBERTURA_POR_PROGRAMA', 'Corte']);
    expect(libro.Sheets['Conciliación']['H5'].v).toBe(-5);
    expect(libro.Sheets['Conciliación']['K5'].v).toBe('Surtido neto negativo');
    const cobertura = libro.Sheets['COBERTURA_POR_UNIDAD'];
    expect(cobertura['J2']).toEqual(jasmine.objectContaining({ t: 'n', v: 1, z: '0.00%' }));
    expect(cobertura['J3']).toEqual(jasmine.objectContaining({ t: 'n', v: 0, z: '0.00%' }));
    expect(cobertura['J4']).toEqual(jasmine.objectContaining({ t: 's', v: 'N/D' }));
    expect(libro.Sheets['Conciliación']['E2']).toEqual(jasmine.objectContaining({ t: 's', v: '001' }));
    const resumen = libro.Sheets['RESUMEN_EJECUTIVO'];
    expect(resumen['B3']).toEqual(jasmine.objectContaining({ t: 'n', v: 0.25, z: '0.00%' }));
    const filasResumen = xlsx.utils.sheet_to_json<unknown[]>(resumen, { header: 1 });
    expect(filasResumen.find(fila => fila[0] === 'Tijuana')?.slice(1, 5)).toEqual([2, 4, 1, 0.25]);
    expect(filasResumen.find(fila => fila[0] === 'Mexicali')?.slice(1, 5)).toEqual([1, 0, 0, 'N/D']);
    expect(libro.Workbook?.Names?.some(n => n.Name === '_xlnm.Print_Area' && n.Sheet === 0)).toBeTrue();
    expect(cobertura['!autofilter']?.ref).toBe('A1:N4');
    const celdas = xlsx.utils.sheet_to_csv(libro.Sheets['ABASTO_APS']);
    expect(celdas).toContain('Surtido atribuible,Pendiente,Excedente,Condición de atribución');
    expect(celdas).toContain('12,0,2,EXCLUSIVO');
  });

  it('conserva cobertura, fuentes y filtros de Segundo Nivel y separa los estados evaluables', async () => {
    const fixture = TestBed.createComponent(SurtimientoSegundoNivelComponent);
    const comp = fixture.componentInstance;
    comp.informe.set({
      ...contexto,
      filas: filas.map(f => ({
        ...f, tieneMovimientoSas: f.movimiento, tieneMovimientoCita: f.clues === 'A',
        surtidoSas: f.clues === 'A' ? 8 : f.surtido, recibidoCita: f.clues === 'A' ? 4 : 0,
        surtidoTotal: f.surtido, cubierto: f.cobertura === null ? null : f.cobertura / 10, tipoInsumo: 'Medicamento',
      })),
    });
    fixture.detectChanges();
    expect(comp.hospitales().map(h => h.porClaves)).toEqual([100, 0, null]);
    expect(comp.resumen()).toEqual({ solicitadas: 5, evaluables: 4, cubiertas: 1, parciales: 1, sinSalida: 1, noEvaluables: 1, porClaves: 25 });
    expect(comp.hospitales()[1].sinCoberturaConMovimiento).toBe(1);
    expect(fixture.nativeElement.textContent).toContain('1 con movimiento y sin cobertura');
    expect(fixture.nativeElement.textContent).toContain('1 no evaluables');
    const libro = await exportar(comp);
    expect(libro.SheetNames).toEqual(['Resumen ejecutivo', 'Cobertura por hospital', 'Conciliación', 'Sin solicitud', 'Incidencias', 'Sustituciones potenciales', 'Corte']);
    const detalle = libro.Sheets['Conciliación'];
    expect([detalle['I2'].v, detalle['J2'].v, detalle['K2'].v, detalle['O2'].v]).toEqual([8, 4, 12, 'Excedente']);
    const resumen = libro.Sheets['Resumen ejecutivo'];
    expect(resumen['B3']).toEqual(jasmine.objectContaining({ t: 'n', v: 0.25, z: '0.00%' }));
    expect(libro.Sheets['Cobertura por hospital']['I3']).toEqual(jasmine.objectContaining({ t: 'n', v: 0, z: '0.00%' }));
    const filasResumen = xlsx.utils.sheet_to_json<unknown[]>(resumen, { header: 1 });
    expect(filasResumen.find(fila => fila[0] === 'Unidad B')?.[7]).toBe('0 / 1 / 1 / 1');
    expect(filasResumen.find(fila => fila[0] === 'Unidad C')?.[4]).toBe('N/D');
    comp.unidad.set('Unidad C');
    fixture.detectChanges();
    expect(comp.resumen().porClaves).toBeNull();
    expect(comp.hospitales().map(h => h.clues)).toEqual(['C']);
  });
  it('exporta un resultado vacío conservando N/D y las hojas operativas', async () => {
    const comp = TestBed.createComponent(SurtimientoSegundoNivelComponent).componentInstance;
    comp.informe.set({ ...contexto, filas: [] });
    const libro = await exportar(comp);
    expect(libro.SheetNames.length).toBe(7);
    expect(libro.SheetNames.at(-1)).toBe('Corte');
    expect(libro.Sheets['Resumen ejecutivo']['B3']).toEqual(jasmine.objectContaining({ t: 's', v: 'N/D' }));
    expect(xlsx.utils.sheet_to_csv(libro.Sheets['Resumen ejecutivo'])).toContain('Sin solicitudes para los filtros aplicados.');
  });

  it('alinea todas las pistas con nombres largos y cifras de distinto ancho', () => {
    const fixture = TestBed.createComponent(CoberturaClavesComponent);
    fixture.componentRef.setInput('unidades', Array.from({ length: 120 }, (_, i) => ({
      nombre: i % 2 === 0 ? 'Unidad breve' : 'Hospital con un nombre institucional suficientemente largo para ocupar varias líneas',
      clues: 'BCIMB' + String(i).padStart(6, '0'),
      cubiertas: i === 2 ? 25000 : 0,
      evaluables: i === 0 ? 0 : i === 2 ? 25000 : 1,
      porClaves: i === 0 ? null : i === 2 ? 100 : 0,
      parciales: 0,
      sinSalida: i === 1 ? 1 : 0,
    })));
    const host = fixture.nativeElement as HTMLElement;
    for (const ancho of [1024, 375]) {
      host.style.width = ancho + 'px';
      fixture.detectChanges();
      const pistas = Array.from(host.querySelectorAll<HTMLElement>('.cobertura-pista'));
      const valores = Array.from(host.querySelectorAll<HTMLElement>('.cobertura-valor'));
      expect(pistas.length).toBe(120);
      expect(pistas[0].getBoundingClientRect().width).toBeGreaterThan(0);
      expect(new Set(pistas.map(p => p.getBoundingClientRect().left)).size).toBe(1);
      expect(new Set(pistas.map(p => p.getBoundingClientRect().width)).size).toBe(1);
      expect(new Set(valores.map(v => v.getBoundingClientRect().width)).size).toBe(1);
      expect(valores.slice(0, 3).map(v => v.querySelector('strong')?.textContent?.trim())).toEqual(['N/D', '0%', '100%']);
      expect(host.scrollWidth).toBeLessThanOrEqual(ancho);
    }
  });

});

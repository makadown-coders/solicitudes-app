import { ComponentFixture, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { BehaviorSubject, of, Subject, throwError } from 'rxjs';
import { ArticulosService } from '../../services/articulos.service';
import { FeatureFlagsService } from '../../services/feature-flags.service';
import { NecesidadesPrimerNivelApsService } from '../../services/necesidades-primer-nivel-aps.service';
import { NecesidadesPrimerNivelService } from '../../services/necesidades-primer-nivel.service';
import { NecesidadesPrimerNivelProgramasPreventivosService, ProgramaPreventivoDetalle } from '../../services/necesidades-primer-nivel-programas-preventivos.service';
import { StorageSolicitudService } from '../../services/storage-solicitud.service';
import { UnidadesService } from '../../services/unidades.service';
import { NecesidadesUnidadComponent } from './necesidades-unidad.component';

describe('Rendimiento de captura Wishlist', () => {
  const claveBorrador = 'necesidades_unidad_v1';
  const unidadA = 'BCIMB000010';
  const unidadB = 'BCIMB000012';
  const resumen = { codigo: 'A', nombre: 'Programa A', descripcion: null, orden: 1, totalInsumos: 2 };
  const programa = (codigo = 'A'): ProgramaPreventivoDetalle => ({
    codigo, nombre: `Programa ${codigo}`, descripcion: null,
    insumos: ['160.0001', '160.0002'].map((clave, orden) => ({
      clave, nombre: clave, descripcion: 'Descripción', presentacion: 'Caja', orden, obligatorio: false,
    })),
  });
  let fixture: ComponentFixture<NecesidadesUnidadComponent>;
  let pagina: NecesidadesUnidadComponent;
  let ruta: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  let listar: jasmine.Spy, detalle: jasmine.Spy, resolver: jasmine.Spy, aps: jasmine.Spy, buscar: jasmine.Spy;

  beforeEach(() => {
    localStorage.removeItem(claveBorrador);
    ruta = new BehaviorSubject(convertToParamMap({ cluesimb: unidadA }));
    listar = jasmine.createSpy().and.returnValue(of({ items: [resumen] }));
    detalle = jasmine.createSpy().and.returnValue(of(programa()));
    resolver = jasmine.createSpy();
    aps = jasmine.createSpy();
    buscar = jasmine.createSpy().and.returnValue(of({ resultados: [] }));
    TestBed.configureTestingModule({
      imports: [NecesidadesUnidadComponent],
      providers: [
        { provide: ActivatedRoute, useValue: { paramMap: ruta } },
        { provide: Router, useValue: { navigate: jasmine.createSpy() } },
        { provide: NecesidadesPrimerNivelService, useValue: {} },
        { provide: UnidadesService, useValue: {
          load: () => of([]),
          findByCluesimb: (cluesimb: string) => ({ cluesimb, nombre: cluesimb, esSegundoNivel: false }),
        } },
        { provide: StorageSolicitudService, useValue: { getModoCapturaSolicitud: () => null } },
        { provide: FeatureFlagsService, useValue: { getEffective: async () => ({}) } },
        { provide: NecesidadesPrimerNivelApsService, useValue: { obtenerEstructura: () => of([]), buscar: aps } },
        { provide: NecesidadesPrimerNivelProgramasPreventivosService, useValue: { listar, obtenerDetalle: detalle, resolver } },
        { provide: ArticulosService, useValue: { buscarArticulosNecesidadesPrimerNivel: buscar } },
      ],
    });
    fixture = TestBed.createComponent(NecesidadesUnidadComponent);
    pagina = fixture.componentInstance;
  });

  afterEach(() => localStorage.removeItem(claveBorrador));

  it('conserva la búsqueda por clave y texto, el estado vacío y el reintento del mismo término', fakeAsync(() => {
    pagina.cambiarModoBusqueda('clave');
    buscar.and.returnValues(of({ resultados: [{ clave: '160.0001', nombre: 'Material', presentacion: 'Caja' }] }),
      throwError(() => new Error('red simulada')), of({ resultados: [] }));
    pagina.buscar('160.0001');
    tick(350);
    expect(pagina.resultadosBusqueda()[0]).toEqual(jasmine.objectContaining({ clave: '160.0001', descripcion: 'Material' }));
    pagina.buscar('Material');
    tick(350);
    expect(pagina.estadoBusqueda()).toBe('error');
    pagina.reintentarBusqueda();
    tick(350);
    expect(pagina.estadoBusqueda()).toBe('vacio');
    expect(buscar.calls.allArgs()).toEqual([['160.0001'], ['Material'], ['Material']]);
  }));

  it('ignora resultados y errores de programas, grupos APS o unidades anteriores', fakeAsync(() => {
    tick();
    const viejo = new Subject<ProgramaPreventivoDetalle>();
    const nuevo = new Subject<ProgramaPreventivoDetalle>();
    detalle.and.returnValues(viejo, nuevo);
    pagina.cambiarModoBusqueda('programa');
    pagina.seleccionarProgramaPreventivo(resumen);
    pagina.seleccionarProgramaPreventivo({ ...resumen, codigo: 'B' });
    nuevo.next(programa('B'));
    viejo.error(new Error('anterior'));
    expect(pagina.programaPreventivoDetalle()?.codigo).toBe('B');
    expect(pagina.errorProgramaPreventivo()).toBe('');

    const grupoViejo = new Subject<unknown>(), grupoNuevo = new Subject<unknown>();
    aps.and.returnValues(grupoViejo, grupoNuevo);
    pagina.cambiarModoBusqueda('aps');
    pagina.seleccionarGrupoAps(1);
    pagina.seleccionarGrupoAps(2);
    grupoNuevo.next({ items: [{ codigo: 'G2' }], total: 7 });
    grupoViejo.next({ items: [{ codigo: 'G1' }], total: 1 });
    expect(pagina.resultadosAps()[0].codigo).toBe('G2');
    expect(pagina.totalResultadosAps()).toBe(7);

    const detalleViejo = new Subject<ProgramaPreventivoDetalle>();
    detalle.and.returnValue(detalleViejo);
    pagina.cambiarModoBusqueda('programa');
    pagina.seleccionarProgramaPreventivo(resumen);
    ruta.next(convertToParamMap({ cluesimb: unidadB }));
    tick();
    detalleViejo.next(programa());
    expect(pagina.contexto()?.clues).toBe(unidadB);
    expect(pagina.programaPreventivoDetalle()).toBeNull();
    expect(listar).toHaveBeenCalledWith(unidadB);
  }));

  it('agrega un lote en una escritura, conserva procedencia y restaura tras recrear la página', async () => {
    await fixture.whenStable();
    pagina.agregar({ articulo: { clave: '160.0001', descripcion: 'Existente', presentacion: '', origen: 'CLAVE' }, cantidad: 99998 });
    pagina.cambiarModoBusqueda('programa');
    pagina.seleccionarProgramaPreventivo(resumen);
    pagina.cambiarCantidadProgramaPreventivo('160.0001', 7);
    pagina.cambiarCantidadProgramaPreventivo('160.0002', 3);
    resolver.and.returnValue(of({ articulos: [
      { clave: '160.0001', cantidad: 7 }, { clave: '160.0002', cantidad: 2 }, { clave: '160.0002', cantidad: 1 },
    ] }));
    const escritura = spyOn(Storage.prototype, 'setItem').and.callThrough();
    await pagina.agregarProgramaPreventivo();
    expect(resolver).toHaveBeenCalledOnceWith({
      cluesimb: unidadA, programa: 'A', insumos: [{ clave: '160.0001', cantidad: 7 }, { clave: '160.0002', cantidad: 3 }],
    });
    expect(escritura.calls.allArgs().filter(args => args[0] === claveBorrador).length).toBe(1);
    expect(pagina.solicitud()).toEqual([
      jasmine.objectContaining({ clave: '160.0001', cantidad: 99999, origen: 'CLAVE' }),
      jasmine.objectContaining({ clave: '160.0002', cantidad: 3, origen: 'PROGRAMA', codigoPrograma: 'A' }),
    ]);
    const anterior = pagina.solicitud();
    fixture.destroy();
    fixture = TestBed.createComponent(NecesidadesUnidadComponent);
    expect(fixture.componentInstance.solicitud()).toEqual(anterior.map(item => ({
      ...item, descripcionCnis: item.descripcionCnis || undefined, codigoMedicamento: undefined, codigoPrograma: item.codigoPrograma,
    })));
  });

  it('no escribe ni aplica un agregado fallido o resuelto después de cambiar de unidad', fakeAsync(() => {
    tick();
    pagina.cambiarModoBusqueda('programa');
    pagina.seleccionarProgramaPreventivo(resumen);
    pagina.cambiarCantidadProgramaPreventivo('160.0001', 3);
    const escritura = spyOn(Storage.prototype, 'setItem').and.callThrough();
    const pendiente = new Subject<unknown>();
    resolver.and.returnValues(throwError(() => ({ error: { error: 'fallo simulado' } })), pendiente);
    void pagina.agregarProgramaPreventivo();
    tick();
    expect(pagina.errorProgramaPreventivo()).toBe('fallo simulado');
    expect(pagina.cantidadProgramaPreventivo('160.0001')).toBe(3);
    void pagina.agregarProgramaPreventivo();
    ruta.next(convertToParamMap({ cluesimb: unidadB }));
    pendiente.next({ articulos: [{ clave: '160.0001', cantidad: 3 }] });
    tick();
    expect(escritura).not.toHaveBeenCalled();
    expect(pagina.solicitud()).toEqual([]);
  }));
});

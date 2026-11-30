import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, fakeAsync, flushMicrotasks, TestBed } from '@angular/core/testing';
import { RhFirmantesVacacionesResponse } from '../../../services/rh.service';
import { RhMisVacacionesComponent } from './rh-mis-vacaciones.component';
import { RhJustificacionVacacionesXlsxService } from './rh-justificacion-vacaciones-xlsx.service';

describe('RhMisVacacionesComponent (RH-VAC-07B)', () => {
  let fixture: ComponentFixture<RhMisVacacionesComponent>;
  let component: RhMisVacacionesComponent;
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [RhMisVacacionesComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();

    fixture = TestBed.createComponent(RhMisVacacionesComponent);
    component = fixture.componentInstance;
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  const endpoint = '/api/rh/mi-vacaciones/firmantes';
  const adscripcion = { unidad_medica_id: 177, activo: true, es_vigente: true };
  const participante = (rol_tecnico: RhFirmantesVacacionesResponse['participantes'][number]['rol_tecnico'],
    persona_id: number, cargo: string | null = 'Cargo de prueba') =>
    ({ rol_tecnico, persona_id, nombre_completo: `Persona ${persona_id}`, cargo });
  const respuesta = (estado: RhFirmantesVacacionesResponse['estado'], nivel: number,
    participantes: RhFirmantesVacacionesResponse['participantes'],
    motivos: RhFirmantesVacacionesResponse['motivos'] = []): RhFirmantesVacacionesResponse =>
    ({ unidad_medica_id: 177, estado, nivel_jerarquico: nivel, participantes, motivos });

  it('revalida la bolsa y usa el saldo actualizado antes de descargar', fakeAsync(() => {
    const servicio = TestBed.inject(RhJustificacionVacacionesXlsxService);
    const descarga = spyOn(servicio, 'descargar').and.resolveTo();
    const periodo = { id: 24, anio: 2024, nombre: 'Segundo periodo 2024' };
    const bolsa = (id: number, saldo: number) => ({
      periodos: [periodo, { ...periodo, id: 25 }],
      kardex: { periodo: { ...periodo, id }, resumen: { saldo_administrativo: saldo }, movimientos: [{
        id: 1, estado: 'REGISTRADO', modo_registro: 'FECHAS_DETALLADAS', fecha_inicio: '2026-12-09',
        fecha_fin: '2026-12-09', fechas: [{ id: 1, fecha: '2026-12-09', activo: true, computable: true }],
      }] },
    });
    const consulta = (id?: number) => httpMock.expectOne(r => r.url.endsWith('/api/rh/mi-vacaciones') &&
      r.params.get('periodoId') === (id === undefined ? null : String(id)));
    fixture.componentRef.setInput('adscripciones', [{ ...adscripcion, horario: '08:00 a 17:00',
      unidad: { nombre: 'Coordinación Estatal' } }]);
    fixture.detectChanges();
    consulta().flush(bolsa(24, 5));
    flushMicrotasks();
    component.firmantes.set(respuesta('COMPLETO', 2, [participante('SOLICITANTE', 1), participante('JEFE_MAXIMO', 2)]));
    component.mesCalendario.set('2026-12');
    component.diasSolicitados.set(2);
    fixture.detectChanges();
    const calendario = fixture.nativeElement.querySelector('[aria-label="Calendario de fechas solicitadas"]') as HTMLElement;
    (fixture.nativeElement as HTMLElement).style.width = '343px';
    calendario.closest('details')!.open = true;
    expect(calendario.scrollWidth).toBeLessThanOrEqual(calendario.clientWidth);
    const dia = (nombre: string) => calendario.querySelector<HTMLButtonElement>(`button[aria-label^="${nombre}"]`)!;
    expect(dia('Miércoles 9 de diciembre').disabled).toBeTrue();
    expect(dia('Miércoles 9 de diciembre').getAttribute('aria-label')).toContain('ya registradas');
    dia('Lunes 7 de diciembre').click();
    fixture.detectChanges();
    expect(dia('Lunes 7 de diciembre').getAttribute('aria-pressed')).toBe('true');
    dia('Lunes 7 de diciembre').click();
    fixture.detectChanges();
    expect(dia('Lunes 7 de diciembre').getAttribute('aria-pressed')).toBe('false');
    dia('Lunes 7 de diciembre').click();
    dia('Mes siguiente').click();
    fixture.detectChanges();
    expect(component.mesCalendario()).toBe('2027-01');
    dia('Viernes 1 de enero').click();
    fixture.detectChanges();
    expect(dia('Sábado 2 de enero').disabled).toBeTrue();
    expect(component.fechasSolicitadas()).toEqual(['2026-12-07', '2027-01-01']);
    dia('Viernes 1 de enero').click();
    dia('Mes anterior').click();
    fixture.detectChanges();
    dia('Martes 8 de diciembre').click();
    expect(component.fechasSolicitadas()).toEqual(['2026-12-07', '2026-12-08']);

    component.onPeriodoChange(25);
    expect(component.cantidadValida()).toBeFalse();
    consulta(25).flush(bolsa(25, 5));
    flushMicrotasks();
    void component.descargarJustificacion();
    const req = consulta(25);
    expect(req.request.method).toBe('GET');
    req.flush(bolsa(25, 1));
    flushMicrotasks();
    expect(component.saldoJustificacion()).toBe(1);
    expect(descarga).not.toHaveBeenCalled();

    component.diasSolicitados.set(1);
    expect(component.diferenciaFechas()).toBe(-1);
    component.quitarFechaSolicitada('2026-12-08');
    expect(component.diferenciaFechas()).toBe(0);
    void component.descargarJustificacion();
    consulta(25).flush(bolsa(25, 3));
    flushMicrotasks();
    expect(descarga).toHaveBeenCalledOnceWith(jasmine.objectContaining({
      diasSolicitados: 1, saldoAdministrativo: 3, fechas: ['2026-12-07'],
    }));
  }));

  it('bloquea descansos confirmados para jornada ordinaria y conserva excepciones de jornada', fakeAsync(() => {
    const periodo = { id: 24, anio: 2026, nombre: 'Segundo periodo 2026' };
    fixture.componentRef.setInput('adscripciones', [{ ...adscripcion, jornada: ' lunes  a viernes ' }]);
    fixture.detectChanges();
    httpMock.expectOne(r => r.url.endsWith('/api/rh/mi-vacaciones')).flush({
      periodos: [periodo], kardex: { periodo, resumen: { saldo_administrativo: 5 }, movimientos: [] },
    });
    flushMicrotasks();
    component.diasSolicitados.set(1);
    component.mesCalendario.set('2026-12');
    expect(component.puedeElegirFecha('2026-12-21')).toBeTrue();
    expect(component.puedeElegirFecha('2026-12-24')).toBeTrue();
    for (const fecha of ['2026-12-25', '2026-12-26', '2026-12-27']) {
      expect(component.puedeElegirFecha(fecha)).toBeFalse();
      component.alternarFechaSolicitada(fecha);
    }
    expect(component.fechasSolicitadas()).toEqual([]);
    expect(component.diasInhabiles().get('2026-12-25')?.motivo).toContain('Navidad');
    component.cambiarMesCalendario(1);
    expect(component.mesCalendario()).toBe('2027-01');
    expect(component.puedeElegirFecha('2027-01-01')).toBeTrue();
    expect(component.puedeElegirFecha('2027-01-02')).toBeFalse();

    component.cambiarMesCalendario(-1);
    fixture.componentRef.setInput('adscripciones', [{ ...adscripcion, jornada: 'SÁBADOS Y DOMINGOS' }]);
    fixture.detectChanges();
    component.alternarFechaSolicitada('2026-12-26');
    expect(component.fechasSolicitadas()).toEqual(['2026-12-26']);
    fixture.componentRef.setInput('adscripciones', [{ ...adscripcion, jornada: 'LUNES A VIERNES' }]);
    component.firmantes.set(respuesta('COMPLETO', 2, [participante('SOLICITANTE', 1), participante('JEFE_MAXIMO', 2)]));
    fixture.detectChanges();
    expect(component.fechasInhabilesEnSeleccion()).toEqual(['2026-12-26']);
    expect(fixture.nativeElement.textContent).toContain('Quita las fechas inhábiles');
    const descargar = spyOn(TestBed.inject(RhJustificacionVacacionesXlsxService), 'descargar');
    void component.descargarJustificacion();
    httpMock.expectNone(r => r.url.endsWith('/api/rh/mi-vacaciones'));
    expect(descargar).not.toHaveBeenCalled();
    component.alternarFechaSolicitada('2026-12-26');
    component.alternarFechaSolicitada('2026-12-24');
    expect(component.fechasSolicitadas()).toEqual(['2026-12-24']);
  }));

  function abrirVista() {
    fixture.componentRef.setInput('adscripciones', [adscripcion]);
    fixture.detectChanges();
    httpMock.expectOne((r) => r.url.endsWith('/api/rh/mi-vacaciones')).flush({ periodos: [], kardex: null });
    httpMock.expectNone((r) => r.url.endsWith(endpoint));
    const vista = fixture.nativeElement.querySelector('details') as HTMLDetailsElement;
    vista.open = true;
    vista.dispatchEvent(new Event('toggle'));
    fixture.detectChanges();
    return vista;
  }

  for (const [nivel, participantes, texto] of [
    [2, [participante('SOLICITANTE', 1), participante('JEFE_MAXIMO', 2)], ['Solicitante', 'Jefe máximo']],
    [4, [participante('SOLICITANTE', 1), participante('JEFE_DIRECTO', 2), participante('SEGUNDO_SUPERIOR', 3)],
      ['Solicitante', 'Jefe directo', 'Segundo superior']],
  ] as const) {
    it(`muestra ${participantes.length} firmantes de nivel ${nivel} en el orden recibido`, fakeAsync(() => {
      const vista = abrirVista();
      const req = httpMock.expectOne((r) => r.url.endsWith(endpoint));
      expect(req.request.method).toBe('GET');
      expect(req.request.params.keys()).toEqual([]);
      expect(req.request.body).toBeNull();
      expect(vista.querySelector('[role=status]')?.textContent).toContain('Consultando firmantes');
      req.flush(respuesta('COMPLETO', nivel, [...participantes]));
      flushMicrotasks();
      fixture.detectChanges();
      expect(vista.textContent).toContain(`Nivel estructural ${nivel}`);
      const tarjetas = [...vista.querySelectorAll('li')];
      expect(tarjetas.map((li) => li.querySelector('p')?.textContent?.trim())).toEqual([...texto]);
      expect(vista.textContent).toContain('Cargo de prueba');
      (fixture.nativeElement as HTMLElement).style.width = '343px';
      expect(tarjetas.every((li) => li.getBoundingClientRect().right <= vista.getBoundingClientRect().right)).toBeTrue();
    }));
  }

  it('conserva datos parciales y explica los motivos sin inventar el cargo', fakeAsync(() => {
    const vista = abrirVista();
    httpMock.expectOne((r) => r.url.endsWith(endpoint)).flush(respuesta('INCOMPLETO', 3,
      [participante('SOLICITANTE', 1), participante('JEFE_DIRECTO', 2, null)],
      [{ rol_tecnico: 'JEFE_DIRECTO', codigo: 'CARGO_ESTRUCTURAL_FALTANTE' }]));
    flushMicrotasks();
    fixture.detectChanges();
    expect(vista.textContent).toContain('Persona 2');
    expect(vista.textContent).toContain('Falta el cargo estructural');
    expect(vista.textContent).toContain('Cargo estructural pendiente de confirmar');
  }));

  it('presenta la regla pendiente de nivel 1 como información', fakeAsync(() => {
    const vista = abrirVista();
    httpMock.expectOne((r) => r.url.endsWith(endpoint)).flush(respuesta('NO_AUTOMATIZADO', 1, []));
    flushMicrotasks();
    fixture.detectChanges();
    expect(vista.textContent).toContain('pendientes de definición institucional');
    expect(vista.querySelector('[role=alert]')).toBeNull();
    expect(vista.querySelector('li')).toBeNull();
  }));

  it('separa el error HTTP del kardex, permite reintentar y oculta la sección tras 403', fakeAsync(() => {
    const vista = abrirVista();
    httpMock.expectOne((r) => r.url.endsWith(endpoint)).flush({}, { status: 500, statusText: 'Error' });
    flushMicrotasks();
    fixture.detectChanges();
    expect(vista.querySelector('[role=alert]')?.textContent).toContain('No se pudieron consultar tus firmantes');
    expect(component.error()).toBeNull();
    vista.querySelector('button')!.click();
    httpMock.expectOne((r) => r.url.endsWith(endpoint)).flush({}, { status: 403, statusText: 'Forbidden' });
    flushMicrotasks();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('details')).toBeNull();
  }));

  it('omite sección y consulta sin adscripción activa y vigente inequívoca en 177', fakeAsync(() => {
    fixture.componentRef.setInput('adscripciones', [{ ...adscripcion, unidad_medica_id: 10 }]);
    fixture.detectChanges();
    httpMock.expectOne((r) => r.url.endsWith('/api/rh/mi-vacaciones')).flush({ periodos: [], kardex: null });
    for (const ads of [[{ ...adscripcion, es_vigente: false }], [adscripcion, adscripcion]]) {
      fixture.componentRef.setInput('adscripciones', ads);
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('details')).toBeNull();
    }
    void component.cargarFirmantes();
    httpMock.expectNone((r) => r.url.endsWith(endpoint));
    flushMicrotasks();
  }));

  it('muestra consulta personal de solo lectura con día de la semana y sin controles administrativos', async () => {
    fixture.detectChanges();

    const req = httpMock.expectOne((r) => r.url.endsWith('/api/rh/mi-vacaciones'));
    expect(req.request.method).toBe('GET');
    req.flush({
      periodos: [
        {
          id: 24,
          anio: 2024,
          numero_periodo: 2,
          clave: '2024-P2',
          nombre: 'Segundo periodo 2024',
          fecha_inicio: '2024-07-01',
          fecha_fin: '2024-12-31',
          dias_base_provisionales: 10,
          activo: true,
          observaciones: null,
        },
      ],
      kardex: {
        persona_id: 42,
        periodo: {
          id: 24,
          anio: 2024,
          numero_periodo: 2,
          clave: '2024-P2',
          nombre: 'Segundo periodo 2024',
          fecha_inicio: '2024-07-01',
          fecha_fin: '2024-12-31',
          dias_base_provisionales: 10,
          activo: true,
          observaciones: null,
        },
        resumen: {
          estado_bolsa: 'PROVISIONAL',
          es_provisional: true,
          dias_asignados: 10,
          dias_computables_registrados: 1,
          saldo_administrativo: 9,
          justificacion_ajuste: null,
        },
        movimientos: [
          {
            id: 1,
            persona_id: 42,
            adscripcion_id: null,
            periodo_id: 24,
            modo_registro: 'FECHAS_DETALLADAS',
            fecha_inicio: '2026-10-07',
            fecha_fin: '2026-10-07',
            dias_registrados: 1,
            documento_referencia: null,
            observaciones: '[EXCEPCIÓN FUERA DE PERIODO]: Pendientes 2024',
            estado: 'REGISTRADO',
            motivo_anulacion: null,
            anulado_en: null,
            creado_en: '2026-10-01T00:00:00Z',
            actualizado_en: '2026-10-01T00:00:00Z',
            fechas: [{ id: 1, fecha: '2026-10-07', computable: true, motivo_exclusion: null, activo: true }],
          },
        ],
      },
    });
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Mis vacaciones');
    expect(text).toContain('Miércoles 7 de octubre de 2026');
    expect(text).toContain('Disfrute fuera de periodo de origen');
    expect(text).toContain('Información del registro de Recursos Humanos, sujeta a validación administrativa');
    expect(text).not.toContain('PROVISIONAL');
    expect(text).not.toContain('Provisional');
    expect(text).not.toContain('CONFIRMADA');
    expect(text).not.toContain('AJUSTADA');
    expect(text).not.toContain('Registrar vacaciones');
    expect(text).not.toContain('Ajustar días asignados');
    expect(text).not.toContain('Anular');
  });

  it('muestra mensaje controlado cuando el usuario no tiene vinculación institucional (403)', async () => {
    fixture.detectChanges();
    const req = httpMock.expectOne((r) => r.url.endsWith('/api/rh/mi-vacaciones'));
    req.flush(
      { error: 'Tu cuenta no está vinculada a una persona institucional activa' },
      { status: 403, statusText: 'Forbidden' }
    );
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('#rh-mis-vacaciones-error')).not.toBeNull();
  });
});

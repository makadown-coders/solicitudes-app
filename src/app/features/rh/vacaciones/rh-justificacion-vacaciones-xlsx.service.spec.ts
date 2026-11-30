import JSZip from 'jszip';
import { RhFirmantesVacacionesResponse } from '../../../services/rh.service';
import { RhJustificacionVacacionesXlsxService } from './rh-justificacion-vacaciones-xlsx.service';

describe('RhJustificacionVacacionesXlsxService', () => {
  const service = new RhJustificacionVacacionesXlsxService();
  let machote: ArrayBuffer;
  let original: JSZip;
  const datos = (nivel: number): Parameters<typeof service.generar>[1] => {
    const roles: RhFirmantesVacacionesResponse['participantes'][number]['rol_tecnico'][] =
      ['SOLICITANTE', nivel === 2 ? 'JEFE_MAXIMO' : 'JEFE_DIRECTO'];
    if (nivel >= 4) roles.push('SEGUNDO_SUPERIOR');
    return {
      firmantes: {
        unidad_medica_id: 177, estado: 'COMPLETO', nivel_jerarquico: nivel, motivos: [],
        participantes: roles.map((rol_tecnico, i) => ({
          rol_tecnico, persona_id: i + 1, nombre_completo: `Nombre sintético de prueba & <Ñ> ${i}`,
          cargo: 'Responsable de coordinación administrativa y control documental',
        })),
      },
      periodo: 'Segundo periodo 2025', fechas: ['2026-07-31', '2026-07-01', '2026-07-01'],
      diasSolicitados: 2, saldoAdministrativo: nivel === 2 ? 2 : 5,
      horario: '08:00 a 17:00', unidad: 'Coordinación Estatal',
    };
  };

  beforeAll(async () => {
    const res = await fetch('/rh/justificacion-vacaciones.xlsx');
    expect(res.ok).toBeTrue();
    machote = await res.arrayBuffer();
    original = await JSZip.loadAsync(machote);
  });

  for (const nivel of [2, 3, 4, 10]) {
    it(`respeta las firmas de nivel ${nivel} y modifica exclusivamente la hoja`, async () => {
      const resultado = await service.generar(machote, datos(nivel), new Date('2026-08-01T02:00:00Z'));
      const zip = await JSZip.loadAsync(await resultado.arrayBuffer());
      const ruta = 'xl/worksheets/sheet1.xml';
      const xml = new DOMParser().parseFromString(await zip.file(ruta)!.async('string'), 'application/xml');
      const celda = (r: string) => xml.querySelector(`c[r="${r}"]`)!;
      expect(celda('H29').textContent).toBe('1, 31 JULIO 2026');
      expect(celda('L26').textContent).toBe('Segundo periodo 2025');
      expect(celda('M9').textContent).toBe('31');
      expect(celda('O9').textContent).toBe('JULIO');
      expect(celda('E11').textContent).toBe(datos(nivel).firmantes.participantes[0].nombre_completo!);
      expect(celda('J47').textContent).toBe(datos(nivel).firmantes.participantes[nivel >= 4 ? 2 : 1].nombre_completo!);
      expect(celda('P39').textContent).toBe(nivel >= 4 ? 'Vo. Bo.' : 'SOLICITA');
      expect(celda('M50').textContent).toBe(nivel >= 4 ? 'SOLICITA' : '');
      const originalXml = new DOMParser().parseFromString(await original.file(ruta)!.async('string'), 'application/xml');
      expect(celda('M58').getAttribute('s')).toBe(nivel >= 4 ? originalXml.querySelector('c[r=M58]')!.getAttribute('s')! : '102');
      expect(celda('R19').textContent).toBe('MANDO MEDIO');
      expect(celda('R19').getAttribute('s')).toBe(originalXml.querySelector('c[r=R19]')!.getAttribute('s'));
      expect(xml.querySelector('dataValidations')?.outerHTML)
        .toBe(originalXml.querySelector('dataValidations')?.outerHTML);
      expect(celda('H24').querySelector('v')?.textContent).toBe('2');
      expect(celda('P24').querySelector('v')?.textContent).toBe(nivel === 2 ? '0' : '3');
      for (const ref of ['M51','M58']) {
        expect(Boolean(celda(ref).textContent)).toBe(nivel >= 4);
      }
      expect(Object.keys(zip.files).filter(n => !zip.files[n].dir))
        .toEqual(Object.keys(original.files).filter(n => !original.files[n].dir));
      for (const name of Object.keys(original.files)) {
        if (name === ruta || original.files[name].dir) continue;
        expect(await zip.file(name)!.async('base64')).toBe(await original.file(name)!.async('base64'));
      }
    });
  }

  it('rechaza nivel 1, firmas incompletas, otra unidad y fechas inválidas', async () => {
    for (const input of [datos(1), datos(4), datos(4), datos(4)].map((d, i) => {
      if (i === 1) d.firmantes.estado = 'INCOMPLETO';
      if (i === 2) d.firmantes.unidad_medica_id = 178;
      if (i === 3) d.fechas = ['2026-02-29', '2026-03-01'];
      return d;
    })) {
      await expectAsync(service.generar(machote, input)).toBeRejected();
    }
  });

  it('rechaza cantidades inválidas, insuficiencia de saldo y diferencias con las fechas únicas', async () => {
    for (const [diasSolicitados, saldoAdministrativo] of [[0, 5], [-1, 5], [1.5, 5], [2, 0], [2, 1], [1, 5], [3, 5]]) {
      await expectAsync(service.generar(machote, { ...datos(2), diasSolicitados, saldoAdministrativo })).toBeRejected();
    }
  });

  it('descarga con GET del machote y sin solicitudes adicionales', async () => {
    const get = spyOn(window, 'fetch').and.resolveTo(new Response(machote));
    const input = datos(2);
    const nombre = '  Ana María / Núñez: <Gómez>?  ';
    input.firmantes.participantes[0].nombre_completo = nombre;
    const anio = new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Tijuana', year: 'numeric' })
      .format(new Date());
    const click = spyOn(HTMLAnchorElement.prototype, 'click').and.callFake(function (this: HTMLAnchorElement) {
      expect(this.download).toBe(`Justificacion-Vacaciones-ANA-MARÍA-NÚÑEZ-GÓMEZ-${anio}.xlsx`);
      expect(this.href).toMatch(/^blob:/);
    });
    await service.descargar(input);
    expect(input.firmantes.participantes[0].nombre_completo).toBe(nombre);
    expect(get).toHaveBeenCalledOnceWith(new URL('rh/justificacion-vacaciones.xlsx', document.baseURI));
    expect(click).toHaveBeenCalledTimes(1);
  });
});



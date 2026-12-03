import { normalizarBusqueda } from './normalizar-busqueda';

describe('normalizarBusqueda', () => {
  it('equipara mayúsculas, tildes, diéresis y marcas descompuestas', () => {
    expect(normalizarBusqueda('  PINGÜINO  NÚÑEZ ')).toBe(normalizarBusqueda('pingüino nu\u0301n\u0303ez'));
    expect(normalizarBusqueda('PINGÜINO NÚÑEZ')).toBe('pinguino nunez');
  });
});

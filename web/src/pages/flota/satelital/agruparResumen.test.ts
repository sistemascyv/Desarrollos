import { describe, expect, it } from 'vitest';
import { agruparResumen, type FilaResumenDiario } from './agruparResumen';

function fila(f: Partial<FilaResumenDiario> & { fecha: string }): FilaResumenDiario {
  return {
    alias: 'T100', proveedor: 'pressa', km: 0, horas_uso: 0,
    hora_inicio_actividad: '', hora_fin_actividad: '',
    paradas_cantidad: 0, paradas_duracion_minutos: 0,
    velocidad_maxima: 0, minutos_exceso_velocidad: 0, puntos_recibidos: 0,
    ...f,
  };
}

describe('agruparResumen', () => {
  it('modo dia devuelve una fila por cada fila de entrada, sin modificar los valores', () => {
    const filas = [fila({ fecha: '2026-12-01', km: 100, velocidad_maxima: 80 }), fila({ fecha: '2026-12-02', km: 50, velocidad_maxima: 110 })];
    const resultado = agruparResumen(filas, 'dia');
    expect(resultado).toHaveLength(2);
    expect(resultado[0]).toMatchObject({ periodo: '2026-12-01', km: 100, velocidad_maxima: 80 });
    expect(resultado[1]).toMatchObject({ periodo: '2026-12-02', km: 50, velocidad_maxima: 110 });
  });

  it('modo semana suma km/horas_uso/paradas/minutos_exceso y toma el maximo de velocidad_maxima dentro de la misma semana ISO', () => {
    // 2026-12-01 es martes, 2026-12-03 es jueves -- misma semana ISO.
    const filas = [
      fila({ fecha: '2026-12-01', km: 100, horas_uso: 5, paradas_cantidad: 2, paradas_duracion_minutos: 30, velocidad_maxima: 80, minutos_exceso_velocidad: 0 }),
      fila({ fecha: '2026-12-03', km: 50, horas_uso: 3, paradas_cantidad: 1, paradas_duracion_minutos: 10, velocidad_maxima: 110, minutos_exceso_velocidad: 4 }),
    ];
    const resultado = agruparResumen(filas, 'semana');
    expect(resultado).toHaveLength(1);
    expect(resultado[0]).toMatchObject({ km: 150, horas_uso: 8, paradas_cantidad: 3, paradas_duracion_minutos: 40, velocidad_maxima: 110, minutos_exceso_velocidad: 4 });
  });

  it('modo mes agrupa por año-mes sin importar el dia', () => {
    const filas = [fila({ fecha: '2026-12-01', km: 100 }), fila({ fecha: '2026-12-28', km: 200 }), fila({ fecha: '2027-01-02', km: 10 })];
    const resultado = agruparResumen(filas, 'mes');
    expect(resultado).toHaveLength(2);
    expect(resultado.find((r) => r.periodo === '2026-12')).toMatchObject({ km: 300 });
    expect(resultado.find((r) => r.periodo === '2027-01')).toMatchObject({ km: 10 });
  });

  it('filas vacias devuelven array vacio', () => {
    expect(agruparResumen([], 'dia')).toEqual([]);
    expect(agruparResumen([], 'semana')).toEqual([]);
    expect(agruparResumen([], 'mes')).toEqual([]);
  });
});

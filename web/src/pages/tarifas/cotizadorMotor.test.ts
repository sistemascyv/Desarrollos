import { describe, it, expect } from 'vitest';
import { calcularItem } from './cotizadorMotor';
import type { CuadroTarifarioFila } from '../../types';

function fila(p: Partial<CuadroTarifarioFila> & { id: string }): CuadroTarifarioFila {
  return {
    categoria: 'seco',
    rango_kg_desde: 0,
    rango_kg_hasta: 0,
    collectionId: '', collectionName: '', created: '', updated: '',
    ...p,
  } as CuadroTarifarioFila;
}

// Mismas bandas (y relación ~300 Kg por m3) que el Cuadro Tarifario real,
// recortadas a lo que necesita este test.
const FILAS: CuadroTarifarioFila[] = [
  fila({
    id: 'banda-851-900',
    rango_kg_desde: 851, rango_kg_hasta: 900, rango_m3_desde: 2.834, rango_m3_hasta: 3,
    por_unidad: false,
    valores: { CC: 108549.32, BB: 135686.65 },
  }),
  fila({
    // Ratio Kg/Mts3 redondo (300) a propósito, para que el peso aforado
    // esperado en los tests dé un número limpio.
    id: 'banda-2001-3000-por-kg',
    rango_kg_desde: 2001, rango_kg_hasta: 3000, rango_m3_desde: 6.67, rango_m3_hasta: 10,
    por_unidad: true,
    valores: { CC: 95, BB: 125 },
  }),
];

describe('calcularItem', () => {
  it('tariffa por el peso aforado del volumen cuando cae en una banda "por Kg", no por el peso real', () => {
    // 900 Kg reales + 7.5 Mts3 -- el volumen (7.5 m3) cae en la banda
    // "por Kg" 2001-3000 Kg (6.67-10 m3), que implica un peso aforado de
    // 7.5 * (3000/10) = 2250 Kg, no los 900 Kg reales.
    const r = calcularItem(FILAS, 900, 7.5, 'BB');
    expect(r).not.toBeNull();
    expect(r!.total).toBeCloseTo(125 * 2250, 2);
  });

  it('usa el peso real cuando el volumen no alcanza a empujar a una banda mas cara', () => {
    const r = calcularItem(FILAS, 900, 2.9, 'CC');
    expect(r).not.toBeNull();
    expect(r!.total).toBeCloseTo(108549.32, 2);
  });

  it('tarifa por Kg real cuando el peso real ya cae directo en una banda "por Kg" (sin volumen cargado)', () => {
    const r = calcularItem(FILAS, 2500, 0, 'CC');
    expect(r).not.toBeNull();
    expect(r!.total).toBeCloseTo(95 * 2500, 2);
  });

  it('calcula por el volumen aforado aunque no se cargue ningun Kg', () => {
    const r = calcularItem(FILAS, 0, 7.5, 'BB');
    expect(r).not.toBeNull();
    expect(r!.total).toBeCloseTo(125 * 2250, 2);
  });

  it('devuelve null si ni kilos ni m3 caen en ninguna banda', () => {
    expect(calcularItem(FILAS, 0, 0, 'CC')).toBeNull();
  });
});

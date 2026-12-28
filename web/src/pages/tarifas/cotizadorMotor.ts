import type { CuadroTarifarioFila, CuadroTarifarioMinimos, Sucursal } from '../../types';
import { isoDate } from '../../lib/format';

// Mismo orden/criterio que CuadroTarifarioPage.tsx: C=Cordoba, S=San
// Francisco, R=Rosario, B=Buenos Aires.
const LETRA_SUCURSAL: Record<Sucursal, string> = {
  cordoba: 'C', rosario: 'R', san_francisco: 'S', buenos_aires: 'B',
};

// Las 10 claves no siguen una regla de orden simple (no es alfabetico ni
// por precedencia fija -- ver Global Constraints del plan), asi que se
// prueba ambos ordenes contra este set en vez de intentar derivarlo.
const CLAVES_ZONA_VALIDAS = ['CC', 'CS', 'CR', 'CB', 'RR', 'RS', 'RB', 'SS', 'SB', 'BB'];

export function claveZona(origen: Sucursal, destino: Sucursal): string | null {
  const a = LETRA_SUCURSAL[origen];
  const b = LETRA_SUCURSAL[destino];
  if (CLAVES_ZONA_VALIDAS.includes(a + b)) return a + b;
  if (CLAVES_ZONA_VALIDAS.includes(b + a)) return b + a;
  return null;
}

export function redondear2(n: number): number {
  return Math.round(n * 100) / 100;
}

export interface ItemCalculado {
  precio: number;
  total: number;
  porUnidad: boolean;
}

// Primera banda (ordenadas de menor a mayor) cuyo limite superior cubre
// el valor real -- en vez de pedir desde<=valor<=hasta, que deja afuera
// cualquier valor no entero que caiga justo en el hueco entre el "hasta"
// de una banda entera y el "desde" de la siguiente (las bandas de la
// tabla son en kilos/m3 enteros, pero un peso real de bascula no lo es).
function bandaPorLimiteSuperior(filas: CuadroTarifarioFila[], valor: number, hasta: (f: CuadroTarifarioFila) => number | null | undefined): CuadroTarifarioFila | undefined {
  return filas.find((f) => {
    const h = hasta(f);
    return h != null && valor <= h;
  });
}

function candidatoDesdeFila(fila: CuadroTarifarioFila | undefined, clave: string, pesoParaPorUnidad: number): ItemCalculado | null {
  if (fila == null) return null;
  const precio = fila.valores?.[clave];
  if (precio == null) return null;
  const porUnidad = !!fila.por_unidad;
  // Una fila "por Kg" sin peso para multiplicar (ni real ni aforado) no
  // entra a competir -- no se inventa un precio a partir de nada.
  if (porUnidad && pesoParaPorUnidad <= 0) return null;
  const total = porUnidad ? redondear2(precio * pesoParaPorUnidad) : precio;
  return { precio, total, porUnidad };
}

// null = no se pudo calcular: ni kilos ni m3 cargados, o ninguno cae en
// una banda de la tabla.
export function calcularItem(filasSeco: CuadroTarifarioFila[], kilos: number, m3: number, clave: string): ItemCalculado | null {
  const filaKg = kilos > 0 ? bandaPorLimiteSuperior(filasSeco, kilos, (f) => f.rango_kg_hasta) : undefined;
  const filaM3 = m3 > 0 ? bandaPorLimiteSuperior(filasSeco, m3, (f) => f.rango_m3_hasta) : undefined;

  // La fila matcheada por Kg real se tarifa (si es "por Kg") por ese
  // mismo peso real. La fila matcheada por Mts3 usa en cambio el "peso
  // aforado" que ESA fila implica -- su propia relación Kg/Mts3 (p. ej.
  // 2001-3500 Kg <-> 6,668-11,667 Mts3, ~300 Kg por m3 en el Cuadro
  // Tarifario actual) -- en vez del peso real cargado. Sin esto, un bulto
  // liviano pero voluminoso (pocos kilos, muchos mts3) terminaba
  // tarifado por su kilaje real aunque el volumen cayera en una banda
  // "por Kg" mucho más cara -- el bug reportado por el usuario.
  const pesoAforado = filaM3?.rango_m3_hasta ? m3 * (filaM3.rango_kg_hasta / filaM3.rango_m3_hasta) : 0;
  const candidatos = [
    candidatoDesdeFila(filaKg, clave, kilos),
    candidatoDesdeFila(filaM3, clave, pesoAforado),
  ].filter((c): c is ItemCalculado => c !== null);
  if (candidatos.length === 0) return null;

  // Gana el candidato cuyo TOTAL real es mas caro -- nunca el precio de
  // tabla crudo. Una fila "por Kg" guarda un precio POR KG, no el total
  // de la banda, asi que comparar precio contra precio de una fila de
  // monto fijo compara unidades distintas (ej: 103,18 $/Kg contra
  // $65.790,87 de monto fijo -- el precio crudo es "mas barato" pero el
  // total real para 1500 Kg es $154.770, muy por encima).
  return candidatos.reduce((a, b) => (b.total > a.total ? b : a));
}

// Frio/Congelado: a diferencia de Seco, esas tablas no tienen columna de
// zona ni de m3 -- el precio es un valor fijo por banda de Kg, sin
// comparar candidatos ni zona de trafico.
export function calcularItemFrioCongelado(filas: CuadroTarifarioFila[], kilos: number): ItemCalculado | null {
  if (kilos <= 0) return null;
  const fila = bandaPorLimiteSuperior(filas, kilos, (f) => f.rango_kg_hasta);
  if (!fila || !fila.valor) return null;
  return { precio: fila.valor, total: fila.valor, porUnidad: false };
}

export function minimoDeSucursal(minimos: CuadroTarifarioMinimos, sucursal: Sucursal): number {
  return minimos[sucursal];
}

export interface TotalesCotizacion {
  subTotal: number;
  recargo: number;
  seguro: number;
  cambioZona: number;
  netoGravado: number;
  iva: number;
  total: number;
}

export function calcularTotales(params: {
  totalesItems: number[];
  valorDeclaradoTotal: number;
  minimoAplicable: number;
  seguroActivo: boolean;
  seguroPorcentaje: number;
  cambioZonaActivo: boolean;
  cambioZonaPorcentaje: number;
  contraReembolso: number;
  taxiFlet: number;
}): TotalesCotizacion {
  const subTotal = redondear2(params.totalesItems.reduce((a, b) => a + b, 0));
  const recargo = redondear2(Math.max(0, params.minimoAplicable - subTotal));
  const seguro = redondear2(params.seguroActivo ? params.valorDeclaradoTotal * (params.seguroPorcentaje / 100) : 0);
  const cambioZona = redondear2(params.cambioZonaActivo ? subTotal * (params.cambioZonaPorcentaje / 100) : 0);
  const netoGravado = redondear2(subTotal + recargo + seguro + cambioZona + params.contraReembolso + params.taxiFlet);
  const iva = redondear2(netoGravado * 0.21);
  const total = redondear2(netoGravado + iva);
  return { subTotal, recargo, seguro, cambioZona, netoGravado, iva, total };
}

export function fechaVencimiento(fecha: string): string {
  const d = new Date(fecha + 'T00:00:00');
  d.setDate(d.getDate() + 10);
  return isoDate(d);
}

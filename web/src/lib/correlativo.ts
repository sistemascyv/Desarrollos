import { ClientResponseError } from 'pocketbase';

// El numero correlativo (cotizaciones, vales_caja, recibos) lo asigna un
// hook del servidor leyendo "el ultimo + 1" -- si dos documentos de la
// misma sucursal se guardan en el mismo instante, los dos pueden calcular
// el mismo numero. El indice unico de la base
// (pb_migrations/1789310000_numeros_correlativos_indice_unico.js) rechaza
// al segundo con "validation_not_unique" en vez de dejar un numero
// duplicado; ese caso puntual se reintenta solo (el hook recalcula un
// numero nuevo en cada intento), nunca se le muestra al usuario.
export async function crearConNumeroCorrelativo<T>(crear: () => Promise<T>): Promise<T> {
  for (let intento = 1; ; intento++) {
    try {
      return await crear();
    } catch (e) {
      const esColisionDeNumero =
        e instanceof ClientResponseError &&
        (e.response?.data as Record<string, { code?: string }> | undefined)?.numero?.code === 'validation_not_unique';
      if (!esColisionDeNumero || intento >= 5) throw e;
    }
  }
}

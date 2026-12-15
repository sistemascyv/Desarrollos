import { ClientResponseError } from 'pocketbase';
import { pb } from './pb';
import type { Cliente } from '../types';

export type ConsultaArcaResultado =
  | { estado: 'encontrado'; razonSocial: string }
  | { estado: 'no_encontrado' }
  | { estado: 'no_disponible' };

// Consulta el Padrón A13 de ARCA vía el proxy del backend (pb_hooks/clientes.pb.js)
// -- nunca habla directo con ARCA desde el navegador. 404 = ARCA no tiene
// datos para ese CUIT; cualquier otro error (503, red caída, etc.) se
// trata igual como "no disponible" -- en los dos casos el llamador deja
// completar el nombre a mano, nunca bloquea el alta.
export async function consultarArca(cuit: string): Promise<ConsultaArcaResultado> {
  try {
    const res = await pb.send<{ cuit: string; razonSocial: string }>(`/api/clientes/arca/${cuit}`, { method: 'GET' });
    return { estado: 'encontrado', razonSocial: res.razonSocial };
  } catch (e) {
    if (e instanceof ClientResponseError && e.status === 404) return { estado: 'no_encontrado' };
    return { estado: 'no_disponible' };
  }
}

// Si ya existe un cliente cargado con ese CUIT, lo reutiliza en vez de
// crear uno duplicado (tanto en la pantalla Clientes como en el alta
// rápida del Cotizador).
export async function buscarClienteExistentePorCuit(cuit: string): Promise<Cliente | null> {
  try {
    return await pb.collection('clientes').getFirstListItem<Cliente>(pb.filter('cuit = {:cuit}', { cuit }));
  } catch {
    return null;
  }
}

// Crea un cliente nuevo -- si otro alta con el mismo CUIT ganó la carrera
// justo en el medio (índice único de la base, ver
// 1789790000_clientes_cuit_indice_unico.js), reutiliza ese registro en vez
// de fallar.
export async function crearClienteConCuit(nombre: string, cuit: string): Promise<Cliente> {
  try {
    return await pb.collection('clientes').create<Cliente>({ nombre: nombre.trim(), cuit, activo: true });
  } catch (e) {
    const esCuitDuplicado =
      e instanceof ClientResponseError &&
      (e.response?.data as Record<string, { code?: string }> | undefined)?.cuit?.code === 'validation_not_unique';
    if (!esCuitDuplicado) throw e;
    const existente = await buscarClienteExistentePorCuit(cuit);
    if (!existente) throw e;
    return existente;
  }
}

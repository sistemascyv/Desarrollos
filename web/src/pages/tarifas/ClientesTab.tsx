import { useState } from 'react';
import { ClientResponseError } from 'pocketbase';
import { pb } from '../../lib/pb';
import { useToast } from '../../lib/ToastContext';
import { AdminSimpleTab } from '../admin/AdminSimpleTab';
import type { Cliente } from '../../types';
import { esCuitValido } from '../../lib/cuit';
import { buscarClienteExistentePorCuit, consultarArca } from '../../lib/clientesArca';

export function ClientesTab({ version, onChanged }: { version: number; onChanged: () => void }) {
  const toast = useToast();
  const [cuit, setCuit] = useState('');
  const [nombre, setNombre] = useState('');
  const [buscando, setBuscando] = useState(false);
  const [avisoArca, setAvisoArca] = useState('');

  async function buscarCuit() {
    const limpio = cuit.trim();
    setAvisoArca('');
    // Mismo cuidado que en el Cotizador: no dejar pegado el nombre de un
    // CUIT buscado antes si este nuevo no tiene datos en ARCA.
    setNombre('');
    if (!limpio) return;
    if (!esCuitValido(limpio)) { toast('CUIT inválido (11 dígitos, dígito verificador no coincide).', 'warn'); return; }

    setBuscando(true);
    try {
      const existente = await buscarClienteExistentePorCuit(limpio);
      if (existente) {
        setNombre(existente.nombre);
        setAvisoArca('Ya existe un cliente con ese CUIT -- no se puede agregar de nuevo.');
        return;
      }
      const res = await consultarArca(limpio);
      if (res.estado === 'encontrado') {
        setNombre(res.razonSocial);
      } else if (res.estado === 'no_encontrado') {
        setAvisoArca('ARCA no tiene datos para ese CUIT -- completá el nombre a mano.');
      } else {
        setAvisoArca('No se pudo consultar ARCA en este momento -- completá el nombre a mano.');
      }
    } finally {
      setBuscando(false);
    }
  }

  async function create() {
    const cuitLimpio = cuit.trim();
    if (!nombre.trim()) { toast('Falta el nombre.', 'warn'); return; }
    if (cuitLimpio && !esCuitValido(cuitLimpio)) { toast('CUIT inválido (11 dígitos, dígito verificador no coincide).', 'warn'); return; }
    try {
      if (cuitLimpio) {
        const existente = await buscarClienteExistentePorCuit(cuitLimpio);
        if (existente) { toast('Ya existe un cliente con ese CUIT.', 'warn'); return; }
      }
      await pb.collection('clientes').create({ nombre: nombre.trim(), cuit: cuitLimpio, activo: true });
      setCuit(''); setNombre(''); setAvisoArca('');
      onChanged();
      toast('Cliente agregado.', 'ok');
    } catch (e) {
      // Otra alta con el mismo CUIT gano la carrera justo en el medio
      // (indice unico de la base, ver 1789790000_clientes_cuit_indice_unico.js)
      // -- mismo aviso que el chequeo preventivo de arriba, no un error crudo.
      const esCuitDuplicado =
        e instanceof ClientResponseError &&
        (e.response?.data as Record<string, { code?: string }> | undefined)?.cuit?.code === 'validation_not_unique';
      toast(esCuitDuplicado ? 'Ya existe un cliente con ese CUIT.' : 'Error: ' + (e instanceof Error ? e.message : ''), esCuitDuplicado ? 'warn' : 'err');
    }
  }

  return (
    <AdminSimpleTab<Cliente>
      title="Clientes"
      collection="clientes"
      columns={[{ field: 'nombre', label: 'Nombre' }, { field: 'cuit', label: 'CUIT' }]}
      searchFields={['nombre', 'cuit']}
      version={version}
      onChanged={onChanged}
      form={
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <div className="field">
            <label>CUIT</label>
            <input value={cuit} onChange={(e) => setCuit(e.target.value.replace(/\D/g, '').slice(0, 11))} onBlur={buscarCuit} placeholder="Sin guiones" />
          </div>
          <div className="field" style={{ flex: 1 }}>
            <label>Nombre del cliente</label>
            <input value={nombre} onChange={(e) => setNombre(e.target.value)} />
          </div>
          <button onClick={create} disabled={buscando}>+ Agregar</button>
          {buscando && <span className="hint">Buscando en ARCA...</span>}
          {avisoArca && <div className="hint" style={{ color: 'var(--warn)' }}>{avisoArca}</div>}
        </div>
      }
    />
  );
}

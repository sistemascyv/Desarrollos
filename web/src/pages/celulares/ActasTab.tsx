import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { pb } from '../../lib/pb';
import { useToast } from '../../lib/ToastContext';
import { fechaSola } from '../../lib/format';
import type { CelularMovimiento, CelularPersona } from '../../types';

export function ActasTab() {
  const toast = useToast();
  const navigate = useNavigate();
  const [pendientes, setPendientes] = useState<CelularMovimiento[]>([]);
  const [personaPorId, setPersonaPorId] = useState<Record<string, CelularPersona>>({});

  useEffect(() => { cargar(); }, []);

  async function cargar() {
    try {
      const [pe, movs] = await Promise.all([
        pb.send<CelularPersona[]>('/api/celulares/personas', { method: 'GET' }),
        pb.collection('celulares_movimientos').getFullList<CelularMovimiento>({
          filter: "tipo = 'entrega' && acta_firmada = false && anulado = false",
          sort: '-fecha',
          expand: 'equipo',
        }),
      ]);
      const mapa: Record<string, CelularPersona> = {};
      pe.forEach((p) => { mapa[p.id] = p; });
      setPersonaPorId(mapa);
      setPendientes(movs);
    } catch (e) {
      toast('No se pudieron cargar las actas pendientes: ' + (e instanceof Error ? e.message : ''), 'err');
    }
  }

  async function marcarFirmada(id: string) {
    try {
      await pb.send(`/api/celulares/movimientos/${id}/firmar`, { method: 'POST' });
      toast('Acta marcada como firmada.', 'ok');
      cargar();
    } catch (e) {
      toast('No se pudo marcar como firmada: ' + (e instanceof Error ? e.message : ''), 'err');
    }
  }

  return (
    <div className="card">
      <h3 style={{ marginTop: 0 }}>Actas por firmar</h3>
      {pendientes.length === 0 && <div className="hint">No hay actas pendientes.</div>}
      <table>
        <thead><tr><th>Fecha</th><th>Equipo</th><th>Persona</th><th></th></tr></thead>
        <tbody>
          {pendientes.map((m) => (
            <tr key={m.id}>
              <td>{fechaSola(m.fecha)}</td>
              <td>{m.expand?.equipo?.codigo}</td>
              <td>{(m.persona && personaPorId[m.persona]?.nombre) || m.responsable_externo || '—'}</td>
              <td>
                <button className="small secondary" onClick={() => navigate(`/rrhh/celulares/acta/${m.id}`)}>Ver/Imprimir</button>
                {' '}
                <button className="small secondary" onClick={() => marcarFirmada(m.id)}>Ya firmó</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

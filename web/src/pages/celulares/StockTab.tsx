import { useEffect, useState } from 'react';
import { pb } from '../../lib/pb';
import { useToast } from '../../lib/ToastContext';
import type { CelularEquipo, CelularLinea, CelularMovimiento } from '../../types';

const ESTADO_LABEL: Record<string, string> = {
  disponible: 'Disponible',
  entregado: 'Entregado',
  en_reparacion: 'En reparación',
  perdido_robado: 'Perdido/robado',
  baja: 'Baja',
};

const ESTADO_LINEA_LABEL: Record<string, string> = {
  en_uso: 'En uso',
  libre: 'Libre',
  alarma: 'Alarma',
  suspendida: 'Suspendida',
  baja: 'Baja',
};

export function StockTab() {
  const toast = useToast();
  const [equipos, setEquipos] = useState<CelularEquipo[]>([]);
  const [lineas, setLineas] = useState<CelularLinea[]>([]);
  const [personaPorEquipo, setPersonaPorEquipo] = useState<Record<string, string>>({});
  const [busqueda, setBusqueda] = useState('');

  useEffect(() => { cargar(); }, []);

  async function cargar() {
    try {
      const [eq, ln, movs] = await Promise.all([
        pb.collection('celulares_equipos').getFullList<CelularEquipo>({ sort: 'codigo' }),
        pb.collection('celulares_lineas').getFullList<CelularLinea>({ sort: 'numero' }),
        pb.collection('celulares_movimientos').getFullList<CelularMovimiento>({
          filter: "tipo = 'entrega' && anulado = false",
          sort: '-fecha,-created',
          expand: 'persona',
        }),
      ]);
      setEquipos(eq);
      setLineas(ln);
      const mapa: Record<string, string> = {};
      movs.forEach((m) => {
        if (!mapa[m.equipo]) mapa[m.equipo] = m.expand?.persona?.nombre || m.responsable_externo || '—';
      });
      setPersonaPorEquipo(mapa);
    } catch (e) {
      toast('No se pudo cargar el stock: ' + (e instanceof Error ? e.message : ''), 'err');
    }
  }

  const filtro = busqueda.trim().toLowerCase();
  const equiposFiltrados = equipos.filter((e) =>
    !filtro || e.codigo.toLowerCase().includes(filtro) || e.imei.includes(filtro) ||
    e.marca_modelo.toLowerCase().includes(filtro) || (personaPorEquipo[e.id] || '').toLowerCase().includes(filtro)
  );

  return (
    <div className="card">
      <input
        type="text"
        placeholder="Buscar por código, IMEI, modelo o persona…"
        value={busqueda}
        onChange={(e) => setBusqueda(e.target.value)}
        style={{ width: 320 }}
      />
      <table style={{ marginTop: 12 }}>
        <thead>
          <tr><th>Código</th><th>Marca/Modelo</th><th>IMEI</th><th>Condición</th><th>Estado</th><th>Con quién</th></tr>
        </thead>
        <tbody>
          {equiposFiltrados.map((e) => (
            <tr key={e.id}>
              <td>{e.codigo}</td>
              <td>{e.marca_modelo}</td>
              <td>{e.imei}</td>
              <td>{e.condicion}</td>
              <td>{ESTADO_LABEL[e.estado] || e.estado}</td>
              <td>{e.estado === 'entregado' ? (personaPorEquipo[e.id] || '—') : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3 style={{ marginTop: 24 }}>Líneas</h3>
      <table>
        <thead><tr><th>Número</th><th>SIM</th><th>Abono</th><th>Estado</th></tr></thead>
        <tbody>
          {lineas.map((l) => (
            <tr key={l.id}>
              <td>{l.numero}</td>
              <td>{l.sim || '—'}</td>
              <td>{l.abono || '—'}</td>
              <td>{ESTADO_LINEA_LABEL[l.estado] || l.estado}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

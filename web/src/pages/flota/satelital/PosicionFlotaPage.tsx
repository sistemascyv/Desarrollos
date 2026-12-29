import { useEffect, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { pb } from '../../../lib/pb';
import { useToast } from '../../../lib/ToastContext';
import { type VehiculoPressa } from './types';
import { MapaTab } from './MapaTab';
import { RecorridoTab } from './RecorridoTab';
import { KmRealTab } from './KmRealTab';
import { ReportesTab } from './ReportesTab';

const ACTUALIZACION_MS = 60000; // 1 minuto

const TABS = [
  { id: 'mapa', label: 'Mapa en vivo' },
  { id: 'recorrido', label: 'Recorrido histórico' },
  { id: 'km', label: 'Km real' },
  { id: 'reportes', label: 'Reportes' },
];

export function PosicionFlotaPage() {
  const { tab } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [vehiculos, setVehiculos] = useState<VehiculoPressa[]>([]);
  const [megatransFallidos, setMegatransFallidos] = useState(0);
  const [pressaFallo, setPressaFallo] = useState(false);
  const [loading, setLoading] = useState(false);
  const [cargado, setCargado] = useState(false);

  async function buscar() {
    setLoading(true);
    try {
      const res = await pb.send<{ total: number; vehiculos: VehiculoPressa[]; megatransFallidos?: number; pressaFallo?: boolean }>('/api/flota/pressa/monitor', { method: 'GET' });
      setVehiculos(res.vehiculos || []);
      setMegatransFallidos(res.megatransFallidos || 0);
      setPressaFallo(!!res.pressaFallo);
      setCargado(true);
    } catch (e) {
      toast('No se pudo obtener datos de ningún proveedor satelital. ' + (e instanceof Error ? e.message : ''), 'err');
    } finally {
      setLoading(false);
    }
  }

  // "Km real" y "Reportes" no usan la lista de vehículos en vivo (arman
  // su propio reporte por separado, leyendo datos guardados): no tiene
  // sentido pedirle nada a Pressa/Megatrans por esas pestañas. "Recorrido
  // histórico" solo necesita la lista una vez (para el selector de
  // unidad), no hace falta que se actualice sola cada 1 minuto. El
  // auto-refresco de verdad solo importa en "Mapa en vivo", la única
  // pestaña que muestra datos en vivo.
  useEffect(() => {
    if (tab === 'km' || tab === 'reportes') return;
    buscar();
    if (tab === 'mapa') {
      const id = setInterval(buscar, ACTUALIZACION_MS);
      return () => clearInterval(id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  if (!tab || !TABS.some((t) => t.id === tab)) {
    return <Navigate to="/flota/posicion/mapa" replace />;
  }

  return (
    <main>
      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <h2 style={{ margin: 0 }}>Posición de Flota</h2>
          {tab !== 'km' && tab !== 'reportes' && <button className="small secondary" onClick={buscar} disabled={loading}>{loading ? 'Actualizando…' : 'Actualizar ahora'}</button>}
        </div>
        {tab !== 'km' && tab !== 'reportes' && (
          <div className="hint">
            Satelital Pressa + Megatrans — {vehiculos.length} unidades
            {tab === 'mapa' ? ', se actualiza solo cada 1 minuto.' : '.'}
            {megatransFallidos > 0 ? ` — ${megatransFallidos} de Megatrans sin datos.` : ''}
            {pressaFallo ? ' — Pressa sin datos ahora mismo.' : ''}
          </div>
        )}
        <div className="row" style={{ marginTop: 14 }}>
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={t.id === tab ? 'small' : 'small secondary'}
              onClick={() => navigate(`/flota/posicion/${t.id}`)}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'km' && <KmRealTab />}
      {tab === 'reportes' && <ReportesTab />}
      {tab !== 'km' && tab !== 'reportes' && cargado && (
        <>
          {tab === 'mapa' && <MapaTab vehiculos={vehiculos} />}
          {tab === 'recorrido' && <RecorridoTab vehiculos={vehiculos} />}
        </>
      )}
    </main>
  );
}

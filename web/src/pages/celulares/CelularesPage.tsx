import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { StockTab } from './StockTab';
import { MovimientosTab } from './MovimientosTab';
import { ActasTab } from './ActasTab';

const TABS = [
  { id: 'stock', label: 'Stock' },
  { id: 'movimientos', label: 'Movimientos' },
  { id: 'actas', label: 'Actas por firmar' },
];

export function CelularesPage() {
  const { tab } = useParams();
  const navigate = useNavigate();

  if (!tab || !TABS.some((t) => t.id === tab)) {
    return <Navigate to="/rrhh/celulares/stock" replace />;
  }

  return (
    <main>
      <div className="card">
        <h2 style={{ margin: 0 }}>Stock de Celulares</h2>
        <div className="row" style={{ marginTop: 14 }}>
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={t.id === tab ? 'small' : 'small secondary'}
              onClick={() => navigate(`/rrhh/celulares/${t.id}`)}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'stock' && <StockTab />}
      {tab === 'movimientos' && <MovimientosTab />}
      {tab === 'actas' && <ActasTab />}
    </main>
  );
}

import { useEffect, useState } from 'react';
import { pb } from '../../../lib/pb';
import { useToast } from '../../../lib/ToastContext';
import { isoDate } from '../../../lib/format';
import { type Vehiculo } from '../../../types';
import { num } from './types';
import { agruparResumen, type FilaResumenDiario } from './agruparResumen';

type Modo = 'dia' | 'semana' | 'mes';

interface UnidadReportes {
  id: string;
  alias: string;
  patente: string;
  proveedor: 'pressa' | 'megatrans';
}

const UMBRAL_EXCESO_KMH = 100;

export function ReportesTab() {
  const toast = useToast();
  const now = new Date();

  const [unidades, setUnidades] = useState<UnidadReportes[]>([]);
  const [alias, setAlias] = useState('');
  const [modo, setModo] = useState<Modo>('dia');
  const [desde, setDesde] = useState(isoDate(new Date(now.getFullYear(), now.getMonth(), 1)));
  const [hasta, setHasta] = useState(isoDate(now));
  const [loading, setLoading] = useState(false);
  const [filas, setFilas] = useState<FilaResumenDiario[] | null>(null);

  // A diferencia de Mapa en vivo/Recorrido histórico, esta pestaña no
  // necesita pegarle a Pressa/Megatrans para nada -- el selector sale
  // directo de nuestra propia colección "vehiculos" (igual que Personal,
  // Fichadas y Planilla ya hacen), así que lista TODAS las unidades
  // activas de los dos proveedores aunque alguno esté caído ahora mismo.
  useEffect(() => {
    pb.collection('vehiculos').getFullList<Vehiculo>({ filter: 'activo = true', sort: 'codigo' })
      .then((lista) => {
        const mapeadas: UnidadReportes[] = lista.map((v) => ({
          id: v.id,
          alias: v.codigo,
          patente: v.patente || '',
          proveedor: v.codigo_megatrans ? 'megatrans' : 'pressa',
        }));
        setUnidades(mapeadas);
        if (!alias && mapeadas.length > 0) setAlias(mapeadas[0].alias);
      })
      .catch((e) => toast('No se pudo traer la lista de unidades: ' + (e instanceof Error ? e.message : ''), 'err'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function buscar() {
    if (!alias || !desde || !hasta) { toast('Elegí unidad y fechas.', 'warn'); return; }
    setLoading(true);
    try {
      const lista = await pb.collection('flota_resumen_diario').getFullList<FilaResumenDiario>({
        filter: pb.filter('alias = {:alias} && fecha >= {:desde} && fecha <= {:hasta}', { alias, desde, hasta }),
        sort: 'fecha',
      });
      setFilas(lista);
      if (lista.length === 0) toast('No hay datos guardados para esa unidad en ese rango todavía.', 'warn');
    } catch (e) {
      toast('No se pudo traer el reporte: ' + (e instanceof Error ? e.message : ''), 'err');
    } finally {
      setLoading(false);
    }
  }

  const agrupadas = filas ? agruparResumen(filas, modo) : [];
  const totales = agrupadas.reduce(
    (acc, f) => ({
      km: acc.km + f.km,
      horas_uso: acc.horas_uso + f.horas_uso,
      paradas_cantidad: acc.paradas_cantidad + f.paradas_cantidad,
      velocidad_maxima: Math.max(acc.velocidad_maxima, f.velocidad_maxima),
      minutos_exceso_velocidad: acc.minutos_exceso_velocidad + f.minutos_exceso_velocidad,
    }),
    { km: 0, horas_uso: 0, paradas_cantidad: 0, velocidad_maxima: 0, minutos_exceso_velocidad: 0 },
  );

  return (
    <>
      <div className="card">
        <h2>Reportes</h2>
        <div className="hint">Km, horas de uso, paradas y velocidad por unidad, a partir de los datos guardados cada noche — no depende de pegarle en vivo al proveedor.</div>
        <div className="row" style={{ marginTop: 10 }}>
          <div className="field">
            <label>Unidad</label>
            <select value={alias} onChange={(e) => setAlias(e.target.value)}>
              {unidades.map((v) => <option key={v.id} value={v.alias}>{v.alias} ({v.patente}) · {v.proveedor === 'megatrans' ? 'M' : 'P'}</option>)}
            </select>
          </div>
          <div className="field"><label>Desde</label><input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} /></div>
          <div className="field"><label>Hasta</label><input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} /></div>
          <button onClick={buscar} disabled={loading}>{loading ? 'Buscando…' : 'Buscar'}</button>
        </div>
        <div className="row" style={{ marginTop: 10 }}>
          {(['dia', 'semana', 'mes'] as Modo[]).map((m) => (
            <button key={m} type="button" className={m === modo ? 'small' : 'small secondary'} onClick={() => setModo(m)}>
              {m === 'dia' ? 'Día' : m === 'semana' ? 'Semana' : 'Mes'}
            </button>
          ))}
        </div>
      </div>

      {filas && filas.length > 0 && (
        <div className="card">
          <div className="summary-grid summary-grid-compact" style={{ marginBottom: 14 }}>
            <div className="stat"><div className="lbl">Km totales</div><div className="val">{num(totales.km)}</div></div>
            <div className="stat"><div className="lbl">Horas de uso</div><div className="val">{num(totales.horas_uso, 1)}</div></div>
            <div className="stat"><div className="lbl">Paradas</div><div className="val">{num(totales.paradas_cantidad)}</div></div>
            <div className="stat"><div className="lbl">Velocidad máxima</div><div className="val">{num(totales.velocidad_maxima)} km/h</div></div>
            <div className="stat"><div className="lbl">Minutos excedido</div><div className="val">{num(totales.minutos_exceso_velocidad)}</div></div>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Período</th>
                  <th className="num">Km</th>
                  <th className="num">Horas de uso</th>
                  <th className="num">Paradas</th>
                  <th className="num">Minutos parado</th>
                  <th className="num">Velocidad máxima</th>
                  <th className="num">Minutos excedido</th>
                </tr>
              </thead>
              <tbody>
                {agrupadas.map((f) => (
                  <tr key={f.periodo} style={f.minutos_exceso_velocidad > 0 ? { background: 'color-mix(in srgb, var(--warn) 15%, transparent)' } : undefined}>
                    <td className="admin-name">{f.periodo}</td>
                    <td className="num">{num(f.km)}</td>
                    <td className="num">{num(f.horas_uso, 1)}</td>
                    <td className="num">{num(f.paradas_cantidad)}</td>
                    <td className="num">{num(f.paradas_duracion_minutos)}</td>
                    <td className="num">{num(f.velocidad_maxima)}</td>
                    <td className="num">{num(f.minutos_exceso_velocidad)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="hint" style={{ marginTop: 10 }}>
            Las filas resaltadas tuvieron minutos con velocidad por encima de {UMBRAL_EXCESO_KMH} km/h.
          </div>
        </div>
      )}
      {filas && filas.length === 0 && (
        <div className="card"><div className="hint">No hay datos guardados para esa unidad en ese rango todavía.</div></div>
      )}
    </>
  );
}

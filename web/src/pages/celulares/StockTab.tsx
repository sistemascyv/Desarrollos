import { useEffect, useState } from 'react';
import { pb } from '../../lib/pb';
import { useToast } from '../../lib/ToastContext';
import { isoDate } from '../../lib/format';
import type { CelularEquipo, CelularLinea, CelularMovimiento, CelularPersona } from '../../types';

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

const ESTADOS_LINEA_MANUALES = ['libre', 'alarma', 'suspendida', 'baja'] as const;

export function StockTab() {
  const toast = useToast();
  const [equipos, setEquipos] = useState<CelularEquipo[]>([]);
  const [lineas, setLineas] = useState<CelularLinea[]>([]);
  const [personaPorEquipo, setPersonaPorEquipo] = useState<Record<string, string>>({});
  const [lineaPorEquipo, setLineaPorEquipo] = useState<Record<string, string>>({});
  const [busqueda, setBusqueda] = useState('');

  const [codigo, setCodigo] = useState('');
  const [marcaModelo, setMarcaModelo] = useState('');
  const [imei, setImei] = useState('');
  const [numeroSerie, setNumeroSerie] = useState('');
  const [condicion, setCondicion] = useState<'nuevo' | 'usado'>('nuevo');
  const [fechaAlta, setFechaAlta] = useState(isoDate(new Date()));
  const [guardandoEquipo, setGuardandoEquipo] = useState(false);

  const [numeroLinea, setNumeroLinea] = useState('');
  const [simLinea, setSimLinea] = useState('');
  const [abonoLinea, setAbonoLinea] = useState('');
  const [guardandoLinea, setGuardandoLinea] = useState(false);

  useEffect(() => { cargar(); }, []);

  async function cargar() {
    try {
      const [eq, ln, pe, movs] = await Promise.all([
        pb.collection('celulares_equipos').getFullList<CelularEquipo>({ sort: 'codigo' }),
        pb.collection('celulares_lineas').getFullList<CelularLinea>({ sort: 'numero' }),
        pb.send<CelularPersona[]>('/api/celulares/personas', { method: 'GET' }),
        pb.collection('celulares_movimientos').getFullList<CelularMovimiento>({
          filter: "tipo = 'entrega' && anulado = false",
          sort: '-fecha,-created',
        }),
      ]);
      setEquipos(eq);
      setLineas(ln);
      const personaPorId: Record<string, CelularPersona> = {};
      pe.forEach((p) => { personaPorId[p.id] = p; });
      const personaMapa: Record<string, string> = {};
      const lineaMapa: Record<string, string> = {};
      const vistos = new Set<string>();
      movs.forEach((m) => {
        if (!personaMapa[m.equipo]) personaMapa[m.equipo] = (m.persona && personaPorId[m.persona]?.nombre) || m.responsable_externo || '—';
        // Solo la entrega MÁS RECIENTE de cada equipo cuenta para su línea
        // actual -- si esa entrega no tenía línea, no hay que caer en una
        // entrega anterior (vieja) que sí tenía.
        if (!vistos.has(m.equipo)) {
          vistos.add(m.equipo);
          if (m.linea) lineaMapa[m.equipo] = m.linea;
        }
      });
      setPersonaPorEquipo(personaMapa);
      setLineaPorEquipo(lineaMapa);
    } catch (e) {
      toast('No se pudo cargar el stock: ' + (e instanceof Error ? e.message : ''), 'err');
    }
  }

  async function altaEquipo() {
    if (!codigo.trim() || !marcaModelo.trim() || !imei.trim() || !fechaAlta) {
      toast('Completá código, marca/modelo, IMEI y fecha de alta.', 'err');
      return;
    }
    setGuardandoEquipo(true);
    try {
      await pb.send('/api/celulares/equipos', {
        method: 'POST',
        body: { codigo: codigo.trim(), marca_modelo: marcaModelo.trim(), imei: imei.trim(), numero_serie: numeroSerie.trim(), condicion, fecha_alta: fechaAlta },
      });
      toast('Equipo dado de alta.', 'ok');
      setCodigo(''); setMarcaModelo(''); setImei(''); setNumeroSerie(''); setCondicion('nuevo'); setFechaAlta(isoDate(new Date()));
      cargar();
    } catch (e) {
      toast('No se pudo dar de alta el equipo: ' + (e instanceof Error ? e.message : ''), 'err');
    } finally {
      setGuardandoEquipo(false);
    }
  }

  async function altaLinea() {
    if (!numeroLinea.trim()) {
      toast('Completá el número de línea.', 'err');
      return;
    }
    setGuardandoLinea(true);
    try {
      await pb.send('/api/celulares/lineas', {
        method: 'POST',
        body: { numero: numeroLinea.trim(), sim: simLinea.trim(), abono: abonoLinea.trim(), estado: 'libre' },
      });
      toast('Línea dada de alta.', 'ok');
      setNumeroLinea(''); setSimLinea(''); setAbonoLinea('');
      cargar();
    } catch (e) {
      toast('No se pudo dar de alta la línea: ' + (e instanceof Error ? e.message : ''), 'err');
    } finally {
      setGuardandoLinea(false);
    }
  }

  async function cambiarEstadoLinea(id: string, estado: string) {
    try {
      await pb.send(`/api/celulares/lineas/${id}/estado`, { method: 'POST', body: { estado } });
      toast('Estado de línea actualizado.', 'ok');
      cargar();
    } catch (e) {
      toast('No se pudo cambiar el estado: ' + (e instanceof Error ? e.message : ''), 'err');
    }
  }

  const filtro = busqueda.trim().toLowerCase();
  const equiposFiltrados = equipos.filter((e) =>
    !filtro || e.codigo.toLowerCase().includes(filtro) || e.imei.includes(filtro) ||
    e.marca_modelo.toLowerCase().includes(filtro) || (personaPorEquipo[e.id] || '').toLowerCase().includes(filtro) ||
    (lineas.find((l) => l.id === lineaPorEquipo[e.id])?.numero || '').includes(filtro)
  );
  const lineasFiltradas = lineas.filter((l) =>
    !filtro || l.numero.includes(filtro) || (l.sim || '').includes(filtro)
  );

  return (
    <>
      <div className="card">
        <input
          type="text"
          placeholder="Buscar por código, IMEI, modelo, línea o persona…"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          style={{ width: 320 }}
        />
        <table style={{ marginTop: 12 }}>
          <thead>
            <tr><th>Código</th><th>Marca/Modelo</th><th>IMEI</th><th>Condición</th><th>Estado</th><th>Con quién</th><th>Línea</th></tr>
          </thead>
          <tbody>
            {equiposFiltrados.map((e) => (
              <tr key={e.id}>
                <td>{e.codigo}</td>
                <td>{e.marca_modelo}</td>
                <td>{e.imei || '—'}</td>
                <td>{e.condicion}</td>
                <td>{ESTADO_LABEL[e.estado] || e.estado}</td>
                <td>{e.estado === 'entregado' ? (personaPorEquipo[e.id] || '—') : '—'}</td>
                <td>{e.estado === 'entregado' ? (lineas.find((l) => l.id === lineaPorEquipo[e.id])?.numero || '—') : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <h3 style={{ marginTop: 24 }}>Líneas</h3>
        <table>
          <thead><tr><th>Número</th><th>SIM</th><th>Abono</th><th>Estado</th><th>Cambiar a</th></tr></thead>
          <tbody>
            {lineasFiltradas.map((l) => (
              <tr key={l.id}>
                <td>{l.numero}</td>
                <td>{l.sim || '—'}</td>
                <td>{l.abono || '—'}</td>
                <td>{ESTADO_LINEA_LABEL[l.estado] || l.estado}</td>
                <td>
                  {l.estado === 'en_uso' ? (
                    <span className="hint">devolver/dar de baja el equipo</span>
                  ) : (
                    <select value="" onChange={(e) => e.target.value && cambiarEstadoLinea(l.id, e.target.value)}>
                      <option value="">—</option>
                      {ESTADOS_LINEA_MANUALES.filter((estado) => estado !== l.estado).map((estado) => (
                        <option key={estado} value={estado}>{ESTADO_LINEA_LABEL[estado]}</option>
                      ))}
                    </select>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="row" style={{ gap: 16, marginTop: 16, flexWrap: 'wrap' }}>
        <div className="card" style={{ flex: 1, minWidth: 320 }}>
          <h3 style={{ marginTop: 0 }}>Dar de alta un equipo</h3>
          <div className="row" style={{ flexWrap: 'wrap', gap: 12 }}>
            <div className="field"><label>Código</label><input value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="CEL-001" /></div>
            <div className="field"><label>Marca/Modelo</label><input value={marcaModelo} onChange={(e) => setMarcaModelo(e.target.value)} /></div>
          </div>
          <div className="row" style={{ flexWrap: 'wrap', gap: 12, marginTop: 10 }}>
            <div className="field"><label>IMEI (15 dígitos)</label><input value={imei} onChange={(e) => setImei(e.target.value)} maxLength={15} /></div>
            <div className="field"><label>N° de serie</label><input value={numeroSerie} onChange={(e) => setNumeroSerie(e.target.value)} /></div>
          </div>
          <div className="row" style={{ flexWrap: 'wrap', gap: 12, marginTop: 10 }}>
            <div className="field">
              <label>Condición</label>
              <select value={condicion} onChange={(e) => setCondicion(e.target.value as 'nuevo' | 'usado')}>
                <option value="nuevo">Nuevo</option>
                <option value="usado">Usado</option>
              </select>
            </div>
            <div className="field"><label>Fecha de alta</label><input type="date" value={fechaAlta} onChange={(e) => setFechaAlta(e.target.value)} /></div>
          </div>
          <div style={{ marginTop: 14 }}>
            <button disabled={guardandoEquipo} onClick={altaEquipo}>{guardandoEquipo ? 'Guardando…' : 'Dar de alta'}</button>
          </div>
        </div>

        <div className="card" style={{ flex: 1, minWidth: 320 }}>
          <h3 style={{ marginTop: 0 }}>Dar de alta una línea</h3>
          <div className="row" style={{ flexWrap: 'wrap', gap: 12 }}>
            <div className="field"><label>Número</label><input value={numeroLinea} onChange={(e) => setNumeroLinea(e.target.value)} placeholder="3564-000000" /></div>
            <div className="field"><label>SIM</label><input value={simLinea} onChange={(e) => setSimLinea(e.target.value)} /></div>
            <div className="field"><label>Abono</label><input value={abonoLinea} onChange={(e) => setAbonoLinea(e.target.value)} /></div>
          </div>
          <div className="hint" style={{ marginTop: 10 }}>Arranca como "Libre" — para alarma, suspendida o baja, cambiala después en la tabla de arriba.</div>
          <div style={{ marginTop: 14 }}>
            <button disabled={guardandoLinea} onClick={altaLinea}>{guardandoLinea ? 'Guardando…' : 'Dar de alta'}</button>
          </div>
        </div>
      </div>
    </>
  );
}

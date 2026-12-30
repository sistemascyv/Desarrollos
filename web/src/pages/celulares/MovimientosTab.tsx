import { useEffect, useMemo, useState } from 'react';
import { pb } from '../../lib/pb';
import { useToast } from '../../lib/ToastContext';
import { useConfirm } from '../../lib/ConfirmContext';
import { isoDate, fechaSola } from '../../lib/format';
import type { CelularEquipo, CelularLinea, CelularMovimiento, CelularPersona } from '../../types';

const TIPOS = [
  { id: 'entrega', label: 'Entregar' },
  { id: 'devolucion', label: 'Recibir devolución' },
  { id: 'reparacion', label: 'Mandar a reparar' },
  { id: 'vuelta_reparacion', label: 'Volver de reparación' },
  { id: 'perdido_robado', label: 'Perdido o robado' },
  { id: 'baja', label: 'Dar de baja' },
] as const;

type Tipo = typeof TIPOS[number]['id'];

const ESTADOS_EQUIPO_POR_TIPO: Record<Tipo, string[]> = {
  entrega: ['disponible'],
  reparacion: ['disponible', 'entregado'],
  baja: ['disponible', 'entregado', 'en_reparacion'],
  vuelta_reparacion: ['en_reparacion'],
  devolucion: ['entregado'],
  perdido_robado: ['entregado'],
};

export function MovimientosTab() {
  const toast = useToast();
  const confirm = useConfirm();

  const [equipos, setEquipos] = useState<CelularEquipo[]>([]);
  const [lineas, setLineas] = useState<CelularLinea[]>([]);
  const [personas, setPersonas] = useState<CelularPersona[]>([]);
  const [personaPorId, setPersonaPorId] = useState<Record<string, CelularPersona>>({});
  const [movimientos, setMovimientos] = useState<CelularMovimiento[]>([]);
  const [personaIdPorEquipo, setPersonaIdPorEquipo] = useState<Record<string, string>>({});

  const [tipo, setTipo] = useState<Tipo>('entrega');
  const [fecha, setFecha] = useState(isoDate(new Date()));
  const [equipoId, setEquipoId] = useState('');
  const [personaId, setPersonaId] = useState('');
  const [lineaId, setLineaId] = useState('');
  const [retiraAnterior, setRetiraAnterior] = useState(false);
  const [equipoAnteriorId, setEquipoAnteriorId] = useState('');
  const [costo, setCosto] = useState('');
  const [taller, setTaller] = useState('');
  const [accesorios, setAccesorios] = useState('');
  const [observaciones, setObservaciones] = useState('');
  const [filtroEquipo, setFiltroEquipo] = useState('');
  const [filtroPersona, setFiltroPersona] = useState('');
  const [responsableExterno, setResponsableExterno] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => { cargar(); }, []);

  async function cargar() {
    try {
      const [eq, ln, pe, movs] = await Promise.all([
        pb.collection('celulares_equipos').getFullList<CelularEquipo>({ sort: 'codigo' }),
        pb.collection('celulares_lineas').getFullList<CelularLinea>({ sort: 'numero' }),
        pb.send<CelularPersona[]>('/api/celulares/personas', { method: 'GET' }),
        pb.collection('celulares_movimientos').getFullList<CelularMovimiento>({
          sort: '-fecha,-created',
          expand: 'equipo,linea,equipo_anterior',
        }),
      ]);
      setEquipos(eq);
      setLineas(ln);
      const personasActivas = pe.filter((p) => p.estado).sort((a, b) => a.nombre.localeCompare(b.nombre));
      setPersonas(personasActivas);
      const personaIdMapa: Record<string, CelularPersona> = {};
      pe.forEach((p) => { personaIdMapa[p.id] = p; });
      setPersonaPorId(personaIdMapa);
      setMovimientos(movs);
      const mapa: Record<string, string> = {};
      // movs ya viene ordenado por el servidor (-fecha,-created), no hace
      // falta reordenar -- un sort propio solo por fecha pierde el
      // desempate por created y puede invertir el orden entre empates.
      movs
        .filter((m) => m.tipo === 'entrega' && !m.anulado)
        .forEach((m) => { if (!mapa[m.equipo]) mapa[m.equipo] = m.persona || ''; });
      setPersonaIdPorEquipo(mapa);
    } catch (e) {
      toast('No se pudo cargar los datos: ' + (e instanceof Error ? e.message : ''), 'err');
    }
  }

  const equiposDisponiblesParaTipo = useMemo(() => {
    const estadosOk = ESTADOS_EQUIPO_POR_TIPO[tipo] || [];
    const f = filtroEquipo.trim().toLowerCase();
    return equipos.filter((e) => estadosOk.includes(e.estado) &&
      (!f || e.codigo.toLowerCase().includes(f) || e.imei.includes(f) || e.marca_modelo.toLowerCase().includes(f)));
  }, [equipos, tipo, filtroEquipo]);

  const personasFiltradas = useMemo(() => {
    const f = filtroPersona.trim().toLowerCase();
    if (!f) return personas.slice(0, 30);
    return personas.filter((p) => p.nombre.toLowerCase().includes(f) || (p.dni || '').includes(f));
  }, [personas, filtroPersona]);

  const equiposAnterioresDeLaPersona = useMemo(() => {
    if (!personaId) return [];
    return equipos.filter((e) => e.estado === 'entregado' && personaIdPorEquipo[e.id] === personaId);
  }, [equipos, personaId, personaIdPorEquipo]);

  // Línea que tiene hoy el equipo marcado como "anterior" (según su última
  // entrega vigente) -- el servidor acepta reutilizarla en la entrega nueva
  // (el chip se pasa al equipo nuevo), así que hay que ofrecerla además de
  // las libres.
  const lineaDelEquipoAnterior = useMemo(() => {
    if (!equipoAnteriorId) return null;
    // movimientos ya viene ordenado -fecha,-created desde el servidor.
    const ultima = movimientos
      .filter((m) => m.tipo === 'entrega' && !m.anulado && m.equipo === equipoAnteriorId)[0];
    if (!ultima || !ultima.linea) return null;
    return lineas.find((l) => l.id === ultima.linea) || null;
  }, [movimientos, lineas, equipoAnteriorId]);

  const lineasLibres = useMemo(() => lineas.filter((l) => l.estado === 'libre'), [lineas]);
  const lineasParaElegir = useMemo(() => {
    if (lineaDelEquipoAnterior && !lineasLibres.some((l) => l.id === lineaDelEquipoAnterior.id)) {
      return [lineaDelEquipoAnterior, ...lineasLibres];
    }
    return lineasLibres;
  }, [lineasLibres, lineaDelEquipoAnterior]);

  function limpiarFormulario() {
    setEquipoId(''); setPersonaId(''); setLineaId(''); setRetiraAnterior(false);
    setEquipoAnteriorId(''); setCosto(''); setTaller(''); setAccesorios(''); setObservaciones('');
    setFiltroEquipo(''); setFiltroPersona(''); setResponsableExterno('');
  }

  async function registrar() {
    if (!equipoId) { toast('Elegí un equipo.', 'err'); return; }
    if (tipo === 'entrega' && !personaId && !responsableExterno.trim()) {
      toast('Elegí una persona o escribí un responsable externo.', 'err');
      return;
    }
    if (tipo === 'entrega' && retiraAnterior && !equipoAnteriorId) {
      toast('Marcaste que devuelve un equipo anterior pero no elegiste cuál.', 'err');
      return;
    }
    setGuardando(true);
    try {
      await pb.send('/api/celulares/movimientos', {
        method: 'POST',
        body: {
          tipo,
          fecha,
          equipo: equipoId,
          persona: personaId || undefined,
          responsable_externo: (!personaId && responsableExterno.trim()) ? responsableExterno.trim() : undefined,
          linea: lineaId || undefined,
          equipo_anterior: (tipo === 'entrega' && retiraAnterior) ? equipoAnteriorId : undefined,
          costo: tipo === 'reparacion' ? (Number(costo) || 0) : undefined,
          taller: tipo === 'reparacion' ? taller : undefined,
          accesorios,
          observaciones,
        },
      });
      toast('Movimiento registrado.', 'ok');
      limpiarFormulario();
      cargar();
    } catch (e) {
      toast('No se pudo registrar: ' + (e instanceof Error ? e.message : ''), 'err');
    } finally {
      setGuardando(false);
    }
  }

  async function anular(m: CelularMovimiento) {
    const ok = await confirm(`¿Anular este movimiento de ${m.fecha} (${TIPOS.find((t) => t.id === m.tipo)?.label})? Se recalcula el estado del equipo.`);
    if (!ok) return;
    try {
      await pb.send(`/api/celulares/movimientos/${m.id}/anular`, { method: 'POST' });
      toast('Movimiento anulado.', 'ok');
      cargar();
    } catch (e) {
      toast('No se pudo anular: ' + (e instanceof Error ? e.message : ''), 'err');
    }
  }

  return (
    <>
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Registrar movimiento</h3>
        <div className="row" style={{ flexWrap: 'wrap', gap: 12 }}>
          <div className="field">
            <label>Tipo</label>
            <select value={tipo} onChange={(e) => { setTipo(e.target.value as Tipo); limpiarFormulario(); }}>
              {TIPOS.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </div>
          <div className="field">
            <label>Fecha</label>
            <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
          </div>
        </div>

        <div className="row" style={{ flexWrap: 'wrap', gap: 12, marginTop: 10 }}>
          <div className="field" style={{ minWidth: 260 }}>
            <label>Equipo ({equiposDisponiblesParaTipo.length} para elegir)</label>
            <input type="text" placeholder="Buscar por código, IMEI o modelo…" value={filtroEquipo} onChange={(e) => setFiltroEquipo(e.target.value)} />
            <select value={equipoId} onChange={(e) => setEquipoId(e.target.value)} size={6}>
              {equiposDisponiblesParaTipo.map((e) => (
                <option key={e.id} value={e.id}>{e.codigo} — {e.marca_modelo} ({e.imei})</option>
              ))}
            </select>
          </div>

          {tipo === 'entrega' && (
            <div className="field" style={{ minWidth: 260 }}>
              <label>Persona</label>
              <input type="text" placeholder="Buscar por nombre o DNI…" value={filtroPersona} onChange={(e) => setFiltroPersona(e.target.value)} />
              <select value={personaId} onChange={(e) => { setPersonaId(e.target.value); setRetiraAnterior(false); setEquipoAnteriorId(''); }} size={6}>
                <option value="">— elegir —</option>
                {personasFiltradas.map((p) => (
                  <option key={p.id} value={p.id}>{p.nombre}{p.dni ? ` (DNI ${p.dni})` : ''}</option>
                ))}
              </select>
            </div>
          )}

          {tipo === 'entrega' && (
            <div className="field" style={{ minWidth: 220 }}>
              <label>Responsable externo (si no es un empleado)</label>
              <input
                type="text"
                placeholder="Oficina, departamento, familiar…"
                value={responsableExterno}
                onChange={(e) => setResponsableExterno(e.target.value)}
              />
            </div>
          )}

          {tipo === 'entrega' && (
            <div className="field" style={{ minWidth: 220 }}>
              <label>Línea (opcional)</label>
              <select value={lineaId} onChange={(e) => setLineaId(e.target.value)}>
                <option value="">— sin línea —</option>
                {lineasParaElegir.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.numero}{lineaDelEquipoAnterior?.id === l.id ? ' (mismo chip del equipo anterior)' : ''}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {tipo === 'entrega' && personaId && equiposAnterioresDeLaPersona.length > 0 && (
          <div className="hint" style={{ marginTop: 10 }}>
            <label>
              <input type="checkbox" checked={retiraAnterior} onChange={(e) => {
                setRetiraAnterior(e.target.checked);
                if (!e.target.checked) { setEquipoAnteriorId(''); setLineaId(''); }
              }} />
              {' '}Esta persona ya tiene un equipo entregado — marcar si lo devuelve ahora
            </label>
            {retiraAnterior && (
              <select value={equipoAnteriorId} onChange={(e) => { setEquipoAnteriorId(e.target.value); setLineaId(''); }} style={{ marginLeft: 10 }}>
                <option value="">— elegir cuál devuelve —</option>
                {equiposAnterioresDeLaPersona.map((e) => <option key={e.id} value={e.id}>{e.codigo} — {e.marca_modelo}</option>)}
              </select>
            )}
          </div>
        )}

        {tipo === 'reparacion' && (
          <div className="row" style={{ flexWrap: 'wrap', gap: 12, marginTop: 10 }}>
            <div className="field"><label>Taller</label><input value={taller} onChange={(e) => setTaller(e.target.value)} /></div>
            <div className="field"><label>Costo</label><input type="number" value={costo} onChange={(e) => setCosto(e.target.value)} /></div>
          </div>
        )}

        <div className="row" style={{ flexWrap: 'wrap', gap: 12, marginTop: 10 }}>
          <div className="field" style={{ flex: 1, minWidth: 220 }}><label>Accesorios</label><input value={accesorios} onChange={(e) => setAccesorios(e.target.value)} placeholder="Cargador, funda…" /></div>
          <div className="field" style={{ flex: 1, minWidth: 220 }}><label>Observaciones</label><input value={observaciones} onChange={(e) => setObservaciones(e.target.value)} /></div>
        </div>

        <div style={{ marginTop: 14 }}>
          <button disabled={guardando} onClick={registrar}>{guardando ? 'Registrando…' : 'Registrar'}</button>
        </div>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <h3 style={{ marginTop: 0 }}>Historial</h3>
        <table>
          <thead><tr><th>Fecha</th><th>Tipo</th><th>Equipo</th><th>Persona</th><th>Línea</th><th>Usuario</th><th></th></tr></thead>
          <tbody>
            {movimientos.map((m) => (
              <tr key={m.id} style={m.anulado ? { opacity: 0.5, textDecoration: 'line-through' } : undefined}>
                <td>{fechaSola(m.fecha)}</td>
                <td>{TIPOS.find((t) => t.id === m.tipo)?.label || m.tipo}</td>
                <td>{m.expand?.equipo?.codigo || '—'}</td>
                <td>{(m.persona && personaPorId[m.persona]?.nombre) || m.responsable_externo || '—'}</td>
                <td>{m.expand?.linea?.numero || '—'}</td>
                <td>{m.usuario || '—'}</td>
                <td>{!m.anulado && <button className="small secondary" onClick={() => anular(m)}>Anular</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

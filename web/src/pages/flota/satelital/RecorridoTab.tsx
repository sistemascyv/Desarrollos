import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { pb } from '../../../lib/pb';
import { useToast } from '../../../lib/ToastContext';
import { isoDate } from '../../../lib/format';
import { type VehiculoPressa, type PuntoRuta, num } from './types';

interface Parada {
  inicio: number; // unix seconds
  fin: number; // unix seconds
  duracionSeg: number;
  lat: number;
  lng: number;
  domicilio: string | null;
}

// Corridas de puntos con velocidad baja que duran 15+ minutos entre el
// primero y el último -- mismo criterio para los dos proveedores,
// porque los dos ya traen "velocidad" por punto (no hace falta
// derivarla de la distancia entre puntos consecutivos).
function distanciaMetros(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000; // radio de la Tierra en metros
  const rad = (g: number) => (g * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function detectarParadas(puntos: PuntoRuta[]): Parada[] {
  const UMBRAL_VELOCIDAD_DETENIDO = 3; // km/h -- margen sobre 0 para no perder una parada real por ruido del GPS
  const UMBRAL_DURACION_PARADA_SEGUNDOS = 15 * 60;
  // Un hueco de tiempo o distancia entre dos puntos consecutivos de una
  // misma corrida "detenida" (ej. un tramo de varios días que falló
  // entre medio) no es la misma parada -- sin este corte, dos paradas
  // reales separadas por un hueco así se fusionan en una sola "parada"
  // de días de duración.
  const MAX_GAP_SEGUNDOS = 2 * 3600;
  const MAX_GAP_METROS = 500;

  const ordenados = puntos
    .filter((p) => p.timestamp !== null)
    .sort((a, b) => (a.timestamp as number) - (b.timestamp as number));

  const paradas: Parada[] = [];

  function cerrarCorridaSiAplica(desde: number, hasta: number) {
    const primero = ordenados[desde];
    const ultimo = ordenados[hasta];
    const duracionSeg = (ultimo.timestamp as number) - (primero.timestamp as number);
    if (duracionSeg >= UMBRAL_DURACION_PARADA_SEGUNDOS) {
      paradas.push({
        inicio: primero.timestamp as number,
        fin: ultimo.timestamp as number,
        duracionSeg,
        lat: primero.lat,
        lng: primero.lng,
        domicilio: primero.domicilio ?? null,
      });
    }
  }

  let corridaInicio: number | null = null;
  for (let i = 0; i < ordenados.length; i++) {
    if (corridaInicio !== null) {
      const anterior = ordenados[i - 1];
      const actual = ordenados[i];
      const gapSeg = (actual.timestamp as number) - (anterior.timestamp as number);
      const gapMetros = distanciaMetros(anterior.lat, anterior.lng, actual.lat, actual.lng);
      if (gapSeg > MAX_GAP_SEGUNDOS || gapMetros > MAX_GAP_METROS) {
        cerrarCorridaSiAplica(corridaInicio, i - 1);
        corridaInicio = null;
      }
    }
    const detenido = ordenados[i].velocidad <= UMBRAL_VELOCIDAD_DETENIDO;
    if (detenido && corridaInicio === null) {
      corridaInicio = i;
    } else if (!detenido && corridaInicio !== null) {
      cerrarCorridaSiAplica(corridaInicio, i - 1);
      corridaInicio = null;
    }
  }
  if (corridaInicio !== null) cerrarCorridaSiAplica(corridaInicio, ordenados.length - 1);

  return paradas;
}

// Incluye día y mes -- en una búsqueda de hasta 31 días, solo la hora
// no alcanza para saber de qué día es cada parada.
const formatoHora = (unixSeconds: number) =>
  new Date(unixSeconds * 1000).toLocaleString('es-AR', { hour12: false, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

const formatoDuracion = (segundos: number) => {
  const totalMinutos = Math.round(segundos / 60);
  const horas = Math.floor(totalMinutos / 60);
  const minutos = totalMinutos % 60;
  return horas > 0 ? `${horas}h ${minutos}min` : `${minutos}min`;
};

// Mismo Historic WS que ya usa el mapa para "hoy" (pb_hooks/pressa.pb.js
// ya acepta cualquier rango), acá con selector de unidad y fechas libres
// para poder auditar un viaje puntual, no solo el día en curso.
export function RecorridoTab({ vehiculos }: { vehiculos: VehiculoPressa[] }) {
  const toast = useToast();
  const contenedorRef = useRef<HTMLDivElement>(null);
  const mapaRef = useRef<L.Map | null>(null);
  const capaRef = useRef<L.LayerGroup | null>(null);
  const now = useRef(new Date());

  const [vid, setVid] = useState('');
  const [desde, setDesde] = useState(isoDate(now.current));
  const [hasta, setHasta] = useState(isoDate(now.current));
  const [loading, setLoading] = useState(false);
  const [resumen, setResumen] = useState<{ distanciaKm: number | null; velocidadMax: number | null; velocidadPromedio: number | null; puntos: number | null } | null>(null);
  const [paradas, setParadas] = useState<Parada[]>([]);

  const ordenados = [...vehiculos].sort((a, b) => a.alias.localeCompare(b.alias));

  useEffect(() => {
    // Preferimos arrancar en una unidad que esté en movimiento ahora —
    // si el default es alfabético a secas, suele caer en un
    // semirremolque parado y el primer intento sale "sin recorrido".
    if (!vid && ordenados.length > 0) {
      const enMovimiento = ordenados.find((v) => v.velocidad > 0);
      setVid((enMovimiento || ordenados[0]).id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vehiculos]);

  useEffect(() => {
    if (!contenedorRef.current || mapaRef.current) return;
    const mapa = L.map(contenedorRef.current).setView([-34, -64], 5);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 19,
    }).addTo(mapa);
    mapaRef.current = mapa;
    capaRef.current = L.layerGroup().addTo(mapa);
    return () => { mapa.remove(); mapaRef.current = null; };
  }, []);

  const RANGO_MAXIMO_DIAS = 31; // un mes calendario completo (ej. diciembre)
  const TAMANO_TRAMO_DIAS = 3; // el hook acepta hasta 5 por llamada; 3 deja margen
  const CONCURRENCIA_MAXIMA = 3; // no abrir más de 3 consultas a la vez contra Pressa

  // Pide "items" con "fn", varios en simultáneo pero sin pasarse de
  // CONCURRENCIA_MAXIMA a la vez — más rápido que uno atrás de otro,
  // sin bombardear a Pressa con 10 conexiones juntas.
  async function conConcurrenciaLimitada<T, R>(items: T[], limite: number, fn: (item: T) => Promise<R>): Promise<PromiseSettledResult<R>[]> {
    const resultados: PromiseSettledResult<R>[] = new Array(items.length);
    let siguiente = 0;
    async function trabajador() {
      while (siguiente < items.length) {
        const i = siguiente++;
        try {
          resultados[i] = { status: 'fulfilled', value: await fn(items[i]) };
        } catch (e) {
          resultados[i] = { status: 'rejected', reason: e };
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(limite, items.length) }, trabajador));
    return resultados;
  }

  async function buscar() {
    const mapa = mapaRef.current;
    const capa = capaRef.current;
    if (!mapa || !capa || !vid || !desde || !hasta) { toast('Elegí unidad y fechas.', 'warn'); return; }
    const vSel = ordenados.find((v) => v.id === vid);
    if (!vSel) { toast('Elegí una unidad válida.', 'warn'); return; }
    setLoading(true);
    try {
      const desdeUnix = Math.floor(new Date(desde + 'T00:00:00').getTime() / 1000);
      const hastaUnix = Math.floor(new Date(hasta + 'T23:59:59').getTime() / 1000);
      const diasPedidos = Math.ceil((hastaUnix - desdeUnix) / 86400);
      if (diasPedidos > RANGO_MAXIMO_DIAS) {
        toast(`El rango es de ${diasPedidos} días — probá con ${RANGO_MAXIMO_DIAS} días o menos.`, 'warn');
        return;
      }

      // La "Distancia" ya no sale de sumar tramos (frágil: si un tramo
      // falla, el total queda incompleto sin avisar cuánto falta) -- se
      // pide aparte al mismo endpoint que ya usa Km real, que calcula el
      // total del período con un método confiable para los dos
      // proveedores. Se pide en paralelo con los tramos (cuando
      // corresponde), no uno después del otro.
      const pedidoDistancia = pb
        .send<{ unidades: { patente: string; distanciaKm: number }[] }>(`/api/flota/km-real/${desdeUnix}/${hastaUnix}`, { method: 'GET' })
        .then((res) => {
          const patenteBuscada = vSel.patente.replace(/\s+/g, '').toUpperCase();
          const encontrada = (res.unidades || []).find((u) => u.patente.replace(/\s+/g, '').toUpperCase() === patenteBuscada);
          return encontrada ? encontrada.distanciaKm : null;
        })
        .catch(() => null);

      // El trazado en el mapa y las velocidades se piden a la ruta de
      // historial que corresponda según el proveedor de la unidad --
      // misma forma de respuesta de los dos lados (ver pb_hooks/pressa.pb.js),
      // así que el resto de esta función no necesita casos especiales.
      const nombreProveedor = vSel.proveedor === 'megatrans' ? 'Megatrans' : 'Pressa';
      const baseHistorico = vSel.proveedor === 'megatrans' ? '/api/flota/megatrans/historico' : '/api/flota/pressa/historico';
      const pedidoTramos = (async () => {
        const tramoSegundos = TAMANO_TRAMO_DIAS * 86400;
        const ventanas: [number, number][] = [];
        for (let inicio = desdeUnix; inicio < hastaUnix; inicio += tramoSegundos) {
          ventanas.push([inicio, Math.min(inicio + tramoSegundos - 1, hastaUnix)]);
        }
        const resultados = await conConcurrenciaLimitada(ventanas, CONCURRENCIA_MAXIMA, ([ini, fin]) =>
          pb.send<{ puntos: PuntoRuta[]; resumen: { distanciaKm: number; velocidadMax: number; velocidadPromedio: number } }>(
            `${baseHistorico}/${vid}/${ini}/${fin}/${encodeURIComponent(vSel.alias)}`,
            { method: 'GET' },
          ),
        );
        let puntos: PuntoRuta[] = [];
        let velocidadMax = 0;
        let sumaVelocidadProm = 0;
        let tramosConDatos = 0;
        let tramosOk = 0;
        let tramosFallidos = 0;
        for (const r of resultados) {
          if (r.status === 'fulfilled') {
            puntos = puntos.concat(r.value.puntos);
            if (r.value.resumen.velocidadMax > velocidadMax) velocidadMax = r.value.resumen.velocidadMax;
            if (r.value.puntos.length > 0) {
              sumaVelocidadProm += r.value.resumen.velocidadPromedio;
              tramosConDatos++;
            }
            tramosOk++;
          } else {
            tramosFallidos++;
          }
        }
        return { puntos, velocidadMax, velocidadPromedio: tramosConDatos > 0 ? sumaVelocidadProm / tramosConDatos : 0, tramosOk, tramosFallidos };
      })();

      const [distanciaKm, tramos] = await Promise.all([pedidoDistancia, pedidoTramos]);
      if (distanciaKm === null) toast('No se pudo traer el total de km para esta unidad.', 'warn');

      if (tramos.tramosOk === 0) {
        toast(`${nombreProveedor} no respondió para ningún tramo del rango elegido.`, 'err');
        capa.clearLayers();
        setResumen({ distanciaKm, velocidadMax: null, velocidadPromedio: null, puntos: null });
        setParadas([]);
        return;
      }
      if (tramos.tramosFallidos > 0) {
        toast(`${nombreProveedor} no respondió para ${tramos.tramosFallidos} tramo${tramos.tramosFallidos > 1 ? 's' : ''} de ${TAMANO_TRAMO_DIAS} días — el trazado puede estar incompleto.`, 'warn');
      }

      // Las paradas se calculan sobre los puntos combinados ANTES del
      // recorte por volumen de más abajo (que es index-based y pensado
      // solo para que la línea del mapa no sea pesada de dibujar) --
      // así se evita la pérdida de precisión ADICIONAL de ese recorte.
      // El backend ya aplica su propio recorte por ventana de 3 días
      // (MAX_PUNTOS en pb_hooks/pressa.pb.js, hoy generoso para no
      // perder paradas cortas, pero existe igual).
      const paradasDetectadas = detectarParadas(tramos.puntos);

      let puntos = tramos.puntos;
      const MAX_PUNTOS_TOTAL = 1500;
      if (puntos.length > MAX_PUNTOS_TOTAL) {
        const paso = Math.ceil(puntos.length / MAX_PUNTOS_TOTAL);
        puntos = puntos.filter((_, i) => i % paso === 0);
      }

      capa.clearLayers();
      const latlngs: [number, number][] = puntos.map((p) => [p.lat, p.lng]);
      if (latlngs.length < 2) {
        toast('No hay recorrido registrado para esa unidad en ese rango.', 'warn');
        setResumen({ distanciaKm, velocidadMax: null, velocidadPromedio: null, puntos: null });
        setParadas([]);
        return;
      }
      L.polyline(latlngs, { color: '#185FA5', weight: 4, opacity: 0.8 }).addTo(capa);
      L.circleMarker(latlngs[0], { radius: 7, color: '#3f8f5f', fillColor: '#3f8f5f', fillOpacity: 0.9 }).bindTooltip('Inicio').addTo(capa);
      L.circleMarker(latlngs[latlngs.length - 1], { radius: 7, color: '#b3382c', fillColor: '#b3382c', fillOpacity: 0.9 }).bindTooltip('Fin').addTo(capa);
      paradasDetectadas.forEach((p) => {
        L.circleMarker([p.lat, p.lng], { radius: 6, color: '#d97706', fillColor: '#d97706', fillOpacity: 0.9 })
          .bindTooltip(`${formatoHora(p.inicio)} – ${formatoHora(p.fin)} · ${formatoDuracion(p.duracionSeg)}`)
          .addTo(capa);
      });
      mapa.fitBounds(L.latLngBounds(latlngs), { padding: [30, 30] });
      setResumen({ distanciaKm, velocidadMax: tramos.velocidadMax, velocidadPromedio: tramos.velocidadPromedio, puntos: puntos.length });
      setParadas(paradasDetectadas);
    } catch (e) {
      toast('No se pudo traer el recorrido: ' + (e instanceof Error ? e.message : ''), 'err');
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <div className="card">
        <h2>Recorrido histórico</h2>
        <div className="hint">Trayecto real de una unidad en cualquier rango de fechas — para auditar un viaje puntual.</div>
        <div className="row" style={{ marginTop: 10 }}>
          <div className="field">
            <label>Unidad</label>
            <select value={vid} onChange={(e) => setVid(e.target.value)}>
              {ordenados.map((v) => <option key={v.id} value={v.id}>{v.alias} ({v.patente}) · {v.proveedor === 'megatrans' ? 'M' : 'P'}</option>)}
            </select>
          </div>
          <div className="field"><label>Desde</label><input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} /></div>
          <div className="field"><label>Hasta</label><input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} /></div>
          <button onClick={buscar} disabled={loading}>{loading ? 'Buscando…' : 'Buscar'}</button>
        </div>
        <div className="hint" style={{ marginTop: 6 }}>
          Los días ya guardados por el sistema responden al instante; el resto se pide en vivo en tramos de 3 días, hasta 3 a la vez (máximo 31 días por búsqueda) — si algún tramo puntual no responde, se avisa y se muestra el resto igual. El total de km se calcula aparte y no se ve afectado por esto.
        </div>
      </div>

      <div className="card">
        {resumen && (
          <div className="summary-grid summary-grid-compact" style={{ marginBottom: 14 }}>
            <div className="stat"><div className="lbl">Distancia</div><div className="val">{resumen.distanciaKm !== null ? `${num(resumen.distanciaKm)} km` : '—'}</div></div>
            <div className="stat"><div className="lbl">Velocidad máxima</div><div className="val">{resumen.velocidadMax !== null ? `${num(resumen.velocidadMax)} km/h` : '—'}</div></div>
            <div className="stat"><div className="lbl">Velocidad promedio</div><div className="val">{resumen.velocidadPromedio !== null ? `${num(resumen.velocidadPromedio)} km/h` : '—'}</div></div>
            <div className="stat"><div className="lbl">Puntos GPS</div><div className="val">{resumen.puntos !== null ? num(resumen.puntos) : '—'}</div></div>
          </div>
        )}
        <div ref={contenedorRef} className="flota-map" />
      </div>

      {paradas.length > 0 && (
        <div className="card">
          <h3>Paradas detectadas (15 minutos o más)</h3>
          <table>
            <thead>
              <tr>
                <th>Inicio</th>
                <th>Fin</th>
                <th>Duración</th>
                {paradas.some((p) => p.domicilio) && <th>Dirección</th>}
              </tr>
            </thead>
            <tbody>
              {paradas.map((p, i) => (
                <tr key={i} style={{ cursor: 'pointer' }} onClick={() => mapaRef.current?.setView([p.lat, p.lng], 15)}>
                  <td>{formatoHora(p.inicio)}</td>
                  <td>{formatoHora(p.fin)}</td>
                  <td>{formatoDuracion(p.duracionSeg)}</td>
                  {paradas.some((p) => p.domicilio) && <td>{p.domicilio || '—'}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

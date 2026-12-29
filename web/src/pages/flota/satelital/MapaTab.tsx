import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet.markercluster';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';
import { pb } from '../../../lib/pb';
import { useToast } from '../../../lib/ToastContext';
import { type VehiculoPressa, type PuntoRuta, num, formatoFecha } from './types';

type TipoIconoVehiculo = 'camion' | 'acoplado' | null;

function tipoIconoDeAlias(alias: string): TipoIconoVehiculo {
  const primera = alias.trim().charAt(0).toUpperCase();
  if (primera === 'T') return 'camion';
  if (primera === 'S') return 'acoplado';
  return null;
}

// Íconos truck/trailer: Font Awesome Free 6.7.2 (https://fontawesome.com), CC BY 4.0
function iconoCamion(color: string): L.DivIcon {
  return L.divIcon({
    className: 'flota-icon',
    html: `<svg viewBox="0 0 640 512" width="44" height="44"><path fill="${color}" stroke="#000000" stroke-width="6" stroke-linejoin="round" d="M48 0C21.5 0 0 21.5 0 48L0 368c0 26.5 21.5 48 48 48l16 0c0 53 43 96 96 96s96-43 96-96l128 0c0 53 43 96 96 96s96-43 96-96l32 0c17.7 0 32-14.3 32-32s-14.3-32-32-32l0-64 0-32 0-18.7c0-17-6.7-33.3-18.7-45.3L512 114.7c-12-12-28.3-18.7-45.3-18.7L416 96l0-48c0-26.5-21.5-48-48-48L48 0zM416 160l50.7 0L544 237.3l0 18.7-128 0 0-96zM112 416a48 48 0 1 1 96 0 48 48 0 1 1 -96 0zm368-48a48 48 0 1 1 0 96 48 48 0 1 1 0-96z"/></svg>`,
    iconSize: [44, 44],
    iconAnchor: [22, 22],
  });
}

function iconoAcoplado(color: string): L.DivIcon {
  return L.divIcon({
    className: 'flota-icon',
    html: `<svg viewBox="0 0 640 512" width="44" height="44"><path fill="${color}" stroke="#000000" stroke-width="6" stroke-linejoin="round" d="M48 32C21.5 32 0 53.5 0 80L0 336c0 26.5 21.5 48 48 48l17.1 0c7.8-54.3 54.4-96 110.9-96s103.1 41.7 110.9 96L488 384l8 0 112 0c17.7 0 32-14.3 32-32s-14.3-32-32-32l-64 0 0-240c0-26.5-21.5-48-48-48L48 32zM80 96c8.8 0 16 7.2 16 16l0 131.2c-11.4 5.9-22.2 12.9-32 21L64 112c0-8.8 7.2-16 16-16zm96 128c-5.4 0-10.7 .2-16 .7L160 112c0-8.8 7.2-16 16-16s16 7.2 16 16l0 112.7c-5.3-.5-10.6-.7-16-.7zm80 19.2L256 112c0-8.8 7.2-16 16-16s16 7.2 16 16l0 152.2c-9.8-8.1-20.6-15.2-32-21zM368 96c8.8 0 16 7.2 16 16l0 192c0 8.8-7.2 16-16 16s-16-7.2-16-16l0-192c0-8.8 7.2-16 16-16zm112 16l0 192c0 8.8-7.2 16-16 16s-16-7.2-16-16l0-192c0-8.8 7.2-16 16-16s16 7.2 16 16zM176 480a80 80 0 1 0 0-160 80 80 0 1 0 0 160zm0-112a32 32 0 1 1 0 64 32 32 0 1 1 0-64z"/></svg>`,
    iconSize: [44, 44],
    iconAnchor: [22, 22],
  });
}

function iconoCirculo(color: string): L.DivIcon {
  return L.divIcon({
    className: 'flota-icon',
    html: `<svg viewBox="0 0 20 20" width="20" height="20"><circle cx="10" cy="10" r="8" fill="${color}" fill-opacity="0.85" stroke="${color}" stroke-width="2"/></svg>`,
    iconSize: [20, 20],
    iconAnchor: [10, 10],
  });
}

function iconoParaVehiculo(v: VehiculoPressa): L.DivIcon {
  const tipo = tipoIconoDeAlias(v.alias);
  if (tipo === 'camion') return iconoCamion(v.velocidad > 0 ? 'var(--ok)' : 'var(--err)');
  if (tipo === 'acoplado') return iconoAcoplado(v.temperaturas.length > 0 ? 'var(--frio)' : 'var(--err)');
  return iconoCirculo(v.estadoColor ? '#' + v.estadoColor : '#185FA5');
}

function iconoCluster(cluster: L.MarkerCluster): L.DivIcon {
  const cantidad = cluster.getChildCount();
  const tamano = cantidad < 10 ? 40 : cantidad < 100 ? 44 : 52;
  return L.divIcon({
    className: 'flota-cluster-icon',
    html: `<div style="width:${tamano}px;height:${tamano}px;border-radius:50%;background:var(--brand-dark);border:2px solid var(--brand);display:flex;align-items:center;justify-content:center;color:#ffffff;font-weight:700;font-size:13px;">${cantidad}</div>`,
    iconSize: [tamano, tamano],
  });
}

// Pressa reenvía la ÚLTIMA posición conocida aunque la unidad haya dejado
// de transmitir hace días -- sin esto, un vehículo "fantasma" se dibuja
// igual que uno activo, y la única pista era la fecha chica dentro del
// popup (hay que hacer click para verla).
const HORAS_SIN_REPORTAR_FANTASMA = 3;
function esFantasma(v: VehiculoPressa): boolean {
  if (!v.actualizado) return true;
  return Date.now() / 1000 - v.actualizado > HORAS_SIN_REPORTAR_FANTASMA * 3600;
}

// Mapa en vivo con Leaflet + OpenStreetMap (sin API key). El mapa se crea
// una sola vez; en cada actualización se mueven/crean/borran los
// marcadores en vez de recrear todo, para que no "parpadee" cada minuto.
// Al tocar una unidad se dibuja su recorrido de hoy (Historic WS de
// Pressa) como línea.
function FlotaMapa({ vehiculos }: { vehiculos: VehiculoPressa[] }) {
  const toast = useToast();
  const contenedorRef = useRef<HTMLDivElement>(null);
  const mapaRef = useRef<L.Map | null>(null);
  const marcadoresRef = useRef<Map<string, L.Marker>>(new Map());
  const grupoRef = useRef<L.MarkerClusterGroup | null>(null);
  const primerFitRef = useRef(false);
  const polylineRef = useRef<L.Polyline | null>(null);
  const [ruta, setRuta] = useState<{ alias: string; distanciaKm: number } | null>(null);
  const [cargandoRuta, setCargandoRuta] = useState(false);

  useEffect(() => {
    if (!contenedorRef.current || mapaRef.current) return;
    const mapa = L.map(contenedorRef.current).setView([-34, -64], 5);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 19,
    }).addTo(mapa);
    const grupo = L.markerClusterGroup({ iconCreateFunction: iconoCluster });
    grupo.addTo(mapa);
    grupoRef.current = grupo;
    mapaRef.current = mapa;
    return () => { mapa.remove(); mapaRef.current = null; grupoRef.current = null; };
  }, []);

  function cerrarRecorrido() {
    if (polylineRef.current) { polylineRef.current.remove(); polylineRef.current = null; }
    setRuta(null);
  }

  async function mostrarRecorrido(v: VehiculoPressa) {
    const mapa = mapaRef.current;
    if (!mapa) return;
    if (v.proveedor === 'megatrans') {
      toast('Recorrido en mapa no disponible todavía para unidades Megatrans.', 'warn');
      return;
    }
    setCargandoRuta(true);
    try {
      const ahora = new Date();
      const medianoche = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate());
      const desde = Math.floor(medianoche.getTime() / 1000);
      const hasta = Math.floor(ahora.getTime() / 1000);
      const res = await pb.send<{ puntos: PuntoRuta[]; resumen: { distanciaKm: number } }>(
        `/api/flota/pressa/historico/${v.id}/${desde}/${hasta}/${encodeURIComponent(v.alias)}`,
        { method: 'GET' },
      );
      if (polylineRef.current) { polylineRef.current.remove(); polylineRef.current = null; }
      const latlngs: [number, number][] = res.puntos.map((p) => [p.lat, p.lng]);
      if (latlngs.length < 2) {
        toast(`${v.alias} no tiene recorrido registrado hoy.`, 'warn');
        setRuta(null);
        return;
      }
      const linea = L.polyline(latlngs, { color: '#185FA5', weight: 4, opacity: 0.8 }).addTo(mapa);
      polylineRef.current = linea;
      mapa.fitBounds(linea.getBounds(), { padding: [30, 30] });
      setRuta({ alias: v.alias, distanciaKm: res.resumen?.distanciaKm || 0 });
    } catch (e) {
      toast('No se pudo traer el recorrido: ' + (e instanceof Error ? e.message : ''), 'err');
    } finally {
      setCargandoRuta(false);
    }
  }

  useEffect(() => {
    const mapa = mapaRef.current;
    const grupo = grupoRef.current;
    if (!mapa || !grupo) return;
    const vivos = new Set<string>();
    vehiculos.forEach((v) => {
      if (v.lat === null || v.lng === null) return;
      // Dato GPS corrupto del proveedor (fuera de rango, o "null island"
      // 0,0) -- se descarta en vez de pasarlo a Leaflet, que tira una
      // excepción no capturada con NaN/valores imposibles y puede dejar
      // el mapa roto hasta el próximo refresco (cada 60s).
      const coordenadaValida = Number.isFinite(v.lat) && Number.isFinite(v.lng)
        && Math.abs(v.lat) <= 90 && Math.abs(v.lng) <= 180 && !(v.lat === 0 && v.lng === 0);
      if (!coordenadaValida) return;
      vivos.add(v.id);
      try {
        const fantasma = esFantasma(v);
        const avisoFantasma = fantasma
          ? '<br><strong style="color:var(--err)">⚠ Sin reportar hace más de ' + HORAS_SIN_REPORTAR_FANTASMA + 'h</strong>' : '';
        const popup = `<strong>${v.alias}</strong> (${v.patente})<br>${v.estado || '—'}<br>${num(v.velocidad)} km/h · ${v.direccion || ''}<br><span style="color:#888">${formatoFecha(v.actualizado)}</span>${avisoFantasma}`;
        const tooltip = fantasma ? `${v.alias} (sin reportar)` : v.alias;
        let marcador = marcadoresRef.current.get(v.id);
        if (marcador) {
          marcador.setLatLng([v.lat, v.lng]);
          marcador.setIcon(iconoParaVehiculo(v));
          marcador.setOpacity(fantasma ? 0.4 : 1);
          marcador.setPopupContent(popup);
          marcador.setTooltipContent(tooltip);
        } else {
          marcador = L.marker([v.lat, v.lng], { icon: iconoParaVehiculo(v), opacity: fantasma ? 0.4 : 1 }).addTo(grupo);
          marcador.bindPopup(popup);
          marcador.bindTooltip(tooltip);
          marcador.on('click', () => mostrarRecorrido(v));
          marcadoresRef.current.set(v.id, marcador);
        }
      } catch {
        // un solo vehiculo con datos raros no debe romper el mapa entero
        vivos.delete(v.id);
      }
    });
    // Sacar del grupo (no del mapa directo) las unidades que ya no vinieron
    // en esta respuesta -- un marcador agrupado hay que sacarlo con el
    // método del grupo, si no la librería lo sigue contando en la burbuja
    // aunque el marcador haya desaparecido.
    for (const [id, marcador] of marcadoresRef.current) {
      if (!vivos.has(id)) { grupo.removeLayer(marcador); marcadoresRef.current.delete(id); }
    }
    // Solo la primera vez centramos/encuadramos en todas las unidades —
    // después el usuario puede haber movido el mapa a mano, no se lo pisamos.
    if (!primerFitRef.current && marcadoresRef.current.size > 0) {
      const bounds = L.latLngBounds([...marcadoresRef.current.values()].map((m) => m.getLatLng()));
      mapa.fitBounds(bounds, { padding: [30, 30] });
      primerFitRef.current = true;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vehiculos]);

  return (
    <div>
      {(ruta || cargandoRuta) && (
        <div className="period-bar" style={{ marginBottom: 10 }}>
          <div className="info">
            {cargandoRuta ? 'Cargando recorrido…' : ruta && <>Recorrido de hoy — <strong>{ruta.alias}</strong>: {num(ruta.distanciaKm)} km.</>}
          </div>
          {ruta && <button className="reset" onClick={cerrarRecorrido}>Cerrar recorrido</button>}
        </div>
      )}
      <div ref={contenedorRef} className="flota-map" />
      <div className="hint" style={{ marginTop: 8 }}>Tocá una unidad Pressa para ver el recorrido que hizo hoy (Megatrans todavía no tiene trazado en mapa).</div>
    </div>
  );
}

export function MapaTab({ vehiculos }: { vehiculos: VehiculoPressa[] }) {
  const ordenados = [...vehiculos].sort((a, b) => a.alias.localeCompare(b.alias));

  return (
    <>
      <div className="card">
        <FlotaMapa vehiculos={vehiculos} />
      </div>

      <div className="card">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Unidad</th><th>Patente</th><th>Satelital</th><th>Marca / Modelo</th><th>Estado</th>
                <th className="num">Velocidad</th><th className="num">Km</th><th>Ubicación</th><th>Actualizado</th>
              </tr>
            </thead>
            <tbody>
              {ordenados.map((v) => (
                <tr key={v.id}>
                  <td className="admin-name">{v.alias}</td>
                  <td>{v.patente}</td>
                  <td title={v.proveedor === 'megatrans' ? 'Megatrans' : 'Pressa'}>{v.proveedor === 'megatrans' ? 'M' : 'P'}</td>
                  <td>{[v.marca, v.modelo].filter(Boolean).join(' ')}</td>
                  <td>
                    <span className="badge" style={v.estadoColor ? { color: '#' + v.estadoColor, borderColor: '#' + v.estadoColor } : undefined}>
                      {v.estado || '—'}
                    </span>
                  </td>
                  <td className="num">{num(v.velocidad)} km/h</td>
                  <td className="num">{num(v.km)}</td>
                  <td>
                    {v.lat !== null && v.lng !== null ? (
                      <a href={`https://www.google.com/maps?q=${v.lat},${v.lng}`} target="_blank" rel="noreferrer">
                        {v.direccion || 'Ver en mapa'}
                      </a>
                    ) : (v.direccion || '—')}
                  </td>
                  <td>{formatoFecha(v.actualizado)}</td>
                </tr>
              ))}
              {ordenados.length === 0 && <tr><td className="empty" colSpan={9}>Sin unidades reportadas.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

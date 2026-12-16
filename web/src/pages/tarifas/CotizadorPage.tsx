import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ClientResponseError } from 'pocketbase';
import { pb } from '../../lib/pb';
import { useAuth } from '../../lib/AuthContext';
import { useToast } from '../../lib/ToastContext';
import { money, isoDate, fechaSola } from '../../lib/format';
import type { Cliente, Cotizacion, CotizacionItem, CuadroTarifarioFila, CuadroTarifarioMinimos, Sucursal } from '../../types';
import { claveZona, calcularItem, calcularItemFrioCongelado, calcularTotales, minimoDeSucursal } from './cotizadorMotor';
import { CATEGORIAS, type CategoriaId } from '../../lib/categoriasTarifario';
import { esCuitValido } from '../../lib/cuit';
import { buscarClienteExistentePorCuit, consultarArca, crearClienteConCuit } from '../../lib/clientesArca';

const SUCURSALES: { id: Sucursal; label: string }[] = [
  { id: 'cordoba', label: 'Córdoba' },
  { id: 'san_francisco', label: 'San Francisco' },
  { id: 'rosario', label: 'Rosario' },
  { id: 'buenos_aires', label: 'Buenos Aires' },
];

function labelSucursal(s: Sucursal): string {
  return SUCURSALES.find((x) => x.id === s)?.label || s;
}

interface ItemForm {
  kilos: string;
  m3: string;
  bultos: string;
  valorDeclarado: string;
}

function itemVacio(): ItemForm {
  return { kilos: '', m3: '', bultos: '', valorDeclarado: '' };
}

// Coma como separador decimal (mismo criterio simple que el resto de
// esta app -- sin soporte de punto como separador de miles). Vacío =
// 0 (campo no cargado); no vacío pero no numérico = NaN, para que el
// llamador lo trate como dato inválido en vez de 0 en silencio (ej:
// "2.000.000" tipeado por costumbre no debe convertirse en Seguro $0).
function parseNum(s: string): number {
  const limpio = s.trim();
  if (!limpio) return 0;
  return Number(limpio.replace(',', '.'));
}

interface ItemParseado {
  kilos: number;
  m3: number;
  bultos: number;
  valorDeclarado: number;
  invalido: boolean; // algun campo no vacio no es un numero valido
  tieneCarga: boolean; // kilos>0 o m3>0 (y todo valido)
}

function parsearItem(it: ItemForm): ItemParseado {
  const kilos = parseNum(it.kilos);
  const m3 = parseNum(it.m3);
  const bultos = parseNum(it.bultos);
  const valorDeclarado = parseNum(it.valorDeclarado);
  const invalido = [kilos, m3, bultos, valorDeclarado].some((n) => Number.isNaN(n) || n < 0);
  const tieneCarga = !invalido && (kilos > 0 || m3 > 0);
  return { kilos, m3, bultos, valorDeclarado, invalido, tieneCarga };
}

// Fila de un total calculado (solo lectura) -- mismo estilo "casillero
// gris" que el sistema de ventas de terceros usa para sus campos
// calculados, para que FilaTotal/FilaTotalEditable se distingan a
// simple vista (gris = calculado, blanco = lo cargás vos).
function FilaTotal({ label, valor, info, grande }: { label: string; valor: string; info?: string; grande?: boolean }) {
  return (
    <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', marginTop: 6 }}>
      <span style={{ fontWeight: grande ? 700 : 400, fontSize: grande ? 15 : 13 }}>
        {label}
        {info && <span title={info} style={{ marginLeft: 4, cursor: 'help', color: 'var(--muted)' }}>ⓘ</span>}
      </span>
      <span className="readonly-box" style={{ fontWeight: grande ? 700 : 400 }}>{valor}</span>
    </div>
  );
}

function FilaTotalEditable({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', marginTop: 6 }}>
      <span>{label}</span>
      <input inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} style={{ width: 130, textAlign: 'right' }} />
    </div>
  );
}

export function CotizadorPage() {
  const { usuario } = useAuth();
  const toast = useToast();

  const [vista, setVista] = useState<'lista' | 'form'>('lista');
  const [cotizaciones, setCotizaciones] = useState<Cotizacion[]>([]);
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [filas, setFilas] = useState<CuadroTarifarioFila[]>([]);
  const [categoria, setCategoria] = useState<CategoriaId>('seco');
  const [minimos, setMinimos] = useState<CuadroTarifarioMinimos | null>(null);

  const [fecha, setFecha] = useState(() => isoDate(new Date()));
  const [traficoOrigen, setTraficoOrigen] = useState<Sucursal>('san_francisco');
  const [traficoDestino, setTraficoDestino] = useState<Sucursal>('san_francisco');
  const [pagaEn, setPagaEn] = useState<'origen' | 'destino'>('origen');
  const [cliente, setCliente] = useState('');
  const [clienteEsNuevo, setClienteEsNuevo] = useState(false);
  const [clienteNuevoCuit, setClienteNuevoCuit] = useState('');
  const [clienteNombreNuevo, setClienteNombreNuevo] = useState('');
  const [clienteNuevoBuscando, setClienteNuevoBuscando] = useState(false);
  const [clienteNuevoAviso, setClienteNuevoAviso] = useState('');
  const [clienteNuevoCoincide, setClienteNuevoCoincide] = useState(false);
  const [solicitadoPor, setSolicitadoPor] = useState('');
  const [telefono, setTelefono] = useState('');
  const [email, setEmail] = useState('');
  const [lugarCarga, setLugarCarga] = useState('');
  const [lugarDescarga, setLugarDescarga] = useState('');
  const [tipoMercaderia, setTipoMercaderia] = useState('');
  const [observacion, setObservacion] = useState('');
  const [items, setItems] = useState<ItemForm[]>([itemVacio()]);
  const [seguroActivo, setSeguroActivo] = useState(true);
  const [seguroPorcentaje, setSeguroPorcentaje] = useState('0.7');
  const [cambioZonaActivo, setCambioZonaActivo] = useState(false);
  const [cambioZonaPorcentaje, setCambioZonaPorcentaje] = useState('30');
  const [contraReembolso, setContraReembolso] = useState('0');
  const [taxiFlet, setTaxiFlet] = useState('0');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => { cargarListaYDatos(); }, []);

  async function cargarListaYDatos() {
    try {
      const [cots, clis, cuadro, mins] = await Promise.all([
        pb.collection('cotizaciones').getFullList<Cotizacion>({ sort: '-created' }),
        pb.collection('clientes').getFullList<Cliente>({ filter: 'activo = true', sort: 'nombre' }),
        pb.collection('cuadro_tarifario').getFullList<CuadroTarifarioFila>({ sort: 'rango_kg_desde' }),
        pb.collection('cuadro_tarifario_minimos').getFullList<CuadroTarifarioMinimos>(),
      ]);
      setCotizaciones(cots);
      setClientes(clis);
      setFilas(cuadro);
      setMinimos(mins[0] || null);
    } catch (e) {
      toast('No se pudo cargar: ' + (e instanceof Error ? e.message : ''), 'err');
    }
  }

  function abrirNueva() {
    setFecha(isoDate(new Date()));
    setTraficoOrigen('san_francisco'); setTraficoDestino('san_francisco'); setPagaEn('origen'); setCategoria('seco');
    setCliente(''); setClienteEsNuevo(false); setClienteNuevoCuit(''); setClienteNombreNuevo(''); setClienteNuevoAviso(''); setClienteNuevoCoincide(false); setSolicitadoPor(''); setTelefono(''); setEmail('');
    setLugarCarga(''); setLugarDescarga(''); setTipoMercaderia(''); setObservacion('');
    setItems([itemVacio()]);
    setSeguroActivo(true); setSeguroPorcentaje('0.7');
    setCambioZonaActivo(false); setCambioZonaPorcentaje('30');
    setContraReembolso('0'); setTaxiFlet('0');
    setVista('form');
  }

  async function buscarClienteNuevo() {
    const limpio = clienteNuevoCuit.trim();
    setClienteNuevoAviso('');
    setClienteNuevoCoincide(false);
    // Si el CUIT anterior ya había autocompletado un nombre, no dejarlo
    // pegado: sin este reseteo, buscar un CUIT sin datos en ARCA guarda el
    // nombre del cliente anterior con el CUIT nuevo.
    setClienteNombreNuevo('');
    if (!limpio) return;
    if (!esCuitValido(limpio)) { toast('CUIT inválido (11 dígitos, dígito verificador no coincide).', 'warn'); return; }
    setClienteNuevoBuscando(true);
    try {
      const existente = await buscarClienteExistentePorCuit(limpio);
      if (existente) {
        setClienteNombreNuevo(existente.nombre);
        setClienteNuevoCoincide(true);
        setClienteNuevoAviso('Ya existe un cliente con ese CUIT -- se va a reutilizar ese registro.');
        return;
      }
      const res = await consultarArca(limpio);
      if (res.estado === 'encontrado') {
        setClienteNombreNuevo(res.razonSocial);
      } else if (res.estado === 'no_encontrado') {
        setClienteNuevoAviso('ARCA no tiene datos para ese CUIT -- completá el nombre a mano.');
      } else {
        setClienteNuevoAviso('No se pudo consultar ARCA en este momento -- completá el nombre a mano.');
      }
    } finally {
      setClienteNuevoBuscando(false);
    }
  }

  function actualizarItem(idx: number, campo: keyof ItemForm, valor: string) {
    setItems((cur) => cur.map((it, i) => (i === idx ? { ...it, [campo]: valor } : it)));
  }

  function agregarItem() {
    setItems((cur) => [...cur, itemVacio()]);
  }

  function quitarItem(idx: number) {
    setItems((cur) => (cur.length > 1 ? cur.filter((_, i) => i !== idx) : cur));
  }

  const clave = claveZona(traficoOrigen, traficoDestino);
  const filasCategoria = filas.filter((f) => f.categoria === categoria);
  const itemsParseados = items.map(parsearItem);
  const itemsCalculados = itemsParseados.map((p) => {
    if (p.invalido || !p.tieneCarga) return null;
    if (categoria === 'seco') {
      if (!clave) return null;
      return calcularItem(filasCategoria, p.kilos, p.m3, clave);
    }
    return calcularItemFrioCongelado(filasCategoria, p.kilos);
  });
  // Invalido por 4 motivos distintos: un numero mal escrito, un Valor
  // Declarado o Bultos cargado sin Kilos/Mts3 (probable error de carga --
  // no hay nada que asegurar ni que tarifar si no hay peso/volumen), o que
  // no matchea ninguna banda del Cuadro Tarifario (incluye "Por Kg" sin
  // Kilos). Una fila vacia (sin nada cargado) nunca cuenta como invalida,
  // se ignora.
  const hayItemInvalido = itemsParseados.some((p, i) => {
    if (p.invalido) return true;
    if (!p.tieneCarga) return p.valorDeclarado > 0 || p.bultos > 0;
    return itemsCalculados[i] === null;
  });
  const itemsValidos = itemsParseados
    .map((p, i) => ({ p, calc: itemsCalculados[i] }))
    .filter((x): x is { p: ItemParseado; calc: NonNullable<typeof x.calc> } => x.calc !== null);
  const valorDeclaradoTotal = itemsValidos.reduce((a, { p }) => a + p.valorDeclarado, 0);
  const seguroPorcentajeNum = parseNum(seguroPorcentaje);
  const cambioZonaPorcentajeNum = parseNum(cambioZonaPorcentaje);
  const contraReembolsoNum = parseNum(contraReembolso);
  const taxiFletNum = parseNum(taxiFlet);
  const hayNumeroInvalido = [seguroPorcentajeNum, cambioZonaPorcentajeNum, contraReembolsoNum, taxiFletNum].some((n) => Number.isNaN(n));
  const sucursalQuePaga = pagaEn === 'origen' ? traficoOrigen : traficoDestino;
  const totales = minimos && !hayItemInvalido && !hayNumeroInvalido
    ? calcularTotales({
        totalesItems: itemsValidos.map(({ calc }) => calc.total),
        valorDeclaradoTotal,
        minimoAplicable: minimoDeSucursal(minimos, sucursalQuePaga),
        seguroActivo,
        seguroPorcentaje: seguroPorcentajeNum,
        cambioZonaActivo,
        cambioZonaPorcentaje: cambioZonaPorcentajeNum,
        contraReembolso: contraReembolsoNum,
        taxiFlet: taxiFletNum,
      })
    : null;

  async function guardar() {
    if (!usuario?.sucursal) {
      toast('Tu usuario no tiene sucursal asignada -- pedile a un administrador que te la cargue en Administración → Usuarios.', 'err');
      return;
    }
    if (!clave) { toast('Ese tráfico no tiene una combinación de zona válida.', 'warn'); return; }
    if (clienteEsNuevo && !clienteNombreNuevo.trim()) { toast('Completá el nombre del cliente nuevo.', 'warn'); return; }
    if (hayItemInvalido) {
      toast('Hay un ítem con un dato inválido: un número mal escrito, un Valor Declarado sin Kilos/Mts³ cargados, o que no cae en ninguna banda del Cuadro Tarifario (si es "Por Kg", le falta el peso real).', 'warn');
      return;
    }
    if (hayNumeroInvalido) { toast('Revisá que el % de Seguro, Cambio de Zona, Contra Reembolso y Taxi-Flet sean números válidos.', 'warn'); return; }
    if (itemsValidos.length === 0) { toast('Cargá al menos un ítem con Kilos o Mts³.', 'warn'); return; }
    if (!totales) { toast('No se pudieron cargar los mínimos por sucursal -- recargá la página e intentá de nuevo.', 'err'); return; }

    // El Cuadro Tarifario cargado al abrir esta pantalla puede haber
    // quedado viejo si un admin aplicó un aumento mientras la pestaña
    // seguía abierta (es una SPA, no hay remount). Antes de guardar, se
    // compara contra el servidor -- si cambió, se recarga y se pide
    // revisar el total de nuevo en vez de guardar con precios desactualizados.
    try {
      const [cuadroFresco, minimosFrescos] = await Promise.all([
        pb.collection('cuadro_tarifario').getFullList<CuadroTarifarioFila>({ sort: 'rango_kg_desde' }),
        pb.collection('cuadro_tarifario_minimos').getFullList<CuadroTarifarioMinimos>(),
      ]);
      const cambioPrecios = JSON.stringify(cuadroFresco) !== JSON.stringify(filas) || JSON.stringify(minimosFrescos[0] || null) !== JSON.stringify(minimos);
      if (cambioPrecios) {
        setFilas(cuadroFresco);
        setMinimos(minimosFrescos[0] || null);
        toast('El Cuadro Tarifario se actualizó mientras tenías esta pantalla abierta -- se recargaron los precios. Revisá el total antes de volver a guardar.', 'warn');
        return;
      }
    } catch (e) {
      toast('No se pudo verificar el Cuadro Tarifario: ' + (e instanceof Error ? e.message : ''), 'err');
      return;
    }

    setGuardando(true);
    let cot: Cotizacion | null = null;
    try {
      let clienteIdFinal: string | null = clienteEsNuevo ? null : (cliente || null);
      if (clienteEsNuevo) {
        const cuitLimpio = clienteNuevoCuit.trim();
        if (cuitLimpio && !esCuitValido(cuitLimpio)) {
          toast('CUIT inválido (11 dígitos, dígito verificador no coincide).', 'warn');
          return;
        }
        const existente = cuitLimpio ? await buscarClienteExistentePorCuit(cuitLimpio) : null;
        clienteIdFinal = existente
          ? existente.id
          : (await crearClienteConCuit(clienteNombreNuevo.trim(), cuitLimpio)).id;
      }

      // El numero correlativo lo asigna el hook del servidor leyendo "el
      // ultimo + 1" -- si dos personas de la misma sucursal guardan en el
      // mismo instante, las dos pueden calcular el mismo numero. El indice
      // unico de la base (pb_migrations/1789310000_...) rechaza al segundo
      // con "validation_not_unique" en vez de dejar un numero duplicado;
      // ese caso puntual se reintenta solo (el hook recalcula un numero
      // nuevo en cada intento), nunca se le muestra al usuario.
      for (let intento = 1; ; intento++) {
        try {
          cot = await pb.collection('cotizaciones').create<Cotizacion>({
            fecha, categoria, trafico_origen: traficoOrigen, trafico_destino: traficoDestino, paga_en: pagaEn,
            cliente: clienteIdFinal,
            cliente_nombre: '',
            solicitado_por: solicitadoPor.trim(), telefono: telefono.trim(), email: email.trim(),
            lugar_carga: lugarCarga.trim(), lugar_descarga: lugarDescarga.trim(),
            tipo_mercaderia: tipoMercaderia.trim(), observacion: observacion.trim(),
            seguro_activo: seguroActivo, seguro_porcentaje: seguroPorcentajeNum,
            cambio_zona_activo: cambioZonaActivo, cambio_zona_porcentaje: cambioZonaPorcentajeNum,
            contra_reembolso: contraReembolsoNum, taxi_flet: taxiFletNum,
            sub_total: totales.subTotal, recargo: totales.recargo, seguro: totales.seguro,
            cambio_zona: totales.cambioZona,
            neto_gravado: totales.netoGravado, iva: totales.iva, total: totales.total,
          });
          break;
        } catch (e) {
          const esColisionDeNumero =
            e instanceof ClientResponseError &&
            (e.response?.data as Record<string, { code?: string }> | undefined)?.numero?.code === 'validation_not_unique';
          if (!esColisionDeNumero || intento >= 5) throw e;
        }
      }
      // ponytail: si un item falla a mitad de este loop (red, etc.), la
      // cotizacion ya creada arriba queda "fantasma" (numero real
      // asignado, sin items) -- no se intenta borrarla aca porque
      // deleteRule es admin-only (la mayoria de quien carga cotizaciones
      // es operador), asi que un intento de limpieza fallaria en
      // silencio igual para el caso mas comun. Riesgo bajo (requiere una
      // falla justo entre el create del encabezado y el de un item) y
      // aceptado por ahora -- subir de nivel a un endpoint server-side
      // que cree todo atomico via Dao si esto llega a pasar en la
      // practica. El catch de abajo avisa el numero fantasma para que se
      // pueda pedir que lo borren, en vez de dejarlo sin rastro.
      for (const { p, calc } of itemsValidos) {
        await pb.collection('cotizacion_items').create<CotizacionItem>({
          cotizacion: cot.id,
          kilos: p.kilos, m3: p.m3, bultos: p.bultos, valor_declarado: p.valorDeclarado,
          precio: calc.precio, total: calc.total,
        });
      }
      toast(`Cotización ${cot.numero} guardada.`, 'ok');
      setVista('lista');
      cargarListaYDatos();
    } catch (e) {
      const mensaje = e instanceof Error ? e.message : '';
      toast(
        cot
          ? `La cotización ${cot.numero} quedó incompleta (error al guardar un ítem: ${mensaje}) -- pedile a un administrador que la borre y volvé a cargarla entera.`
          : 'Error al guardar: ' + mensaje,
        'err',
      );
    } finally {
      setGuardando(false);
    }
  }

  if (vista === 'lista') {
    return (
      <main>
        <div className="card">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div>
              <h2>Cotizador</h2>
            </div>
            <button onClick={abrirNueva}>+ Nueva Cotización</button>
          </div>
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table>
              <thead><tr><th>Número</th><th>Fecha</th><th>Cliente</th><th>Tráfico</th><th>Tipo de carga</th><th className="num">Total</th><th></th></tr></thead>
              <tbody>
                {cotizaciones.map((c) => (
                  <tr key={c.id}>
                    <td>{c.numero}</td>
                    <td>{fechaSola(c.fecha)}</td>
                    <td>{clientes.find((cl) => cl.id === c.cliente)?.nombre || c.cliente_nombre || '—'}</td>
                    <td>{labelSucursal(c.trafico_origen)} → {labelSucursal(c.trafico_destino)}</td>
                    <td>{CATEGORIAS.find((cat) => cat.id === c.categoria)?.label || 'Seco'}</td>
                    <td className="num">{money(c.total)}</td>
                    <td><Link className="boton small secondary" to={`/comercial/cotizador/${c.id}/imprimir`}>Imprimir</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {cotizaciones.length === 0 && <div className="empty">Todavía no se cargó ninguna cotización.</div>}
          </div>
        </div>
      </main>
    );
  }

  return (
    <main>
      <div className="card">
        <h2>Nueva Cotización</h2>
        <div className="row">
          <div className="field"><label>Fecha</label><input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} /></div>
          <div className="field">
            <label>Tráfico Origen</label>
            <select value={traficoOrigen} onChange={(e) => setTraficoOrigen(e.target.value as Sucursal)}>
              {SUCURSALES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </div>
          <div className="field">
            <label>Tráfico Destino</label>
            <select value={traficoDestino} onChange={(e) => setTraficoDestino(e.target.value as Sucursal)}>
              {SUCURSALES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </div>
          <div className="field">
            <label>Paga en</label>
            <select value={pagaEn} onChange={(e) => setPagaEn(e.target.value as 'origen' | 'destino')}>
              <option value="origen">Origen</option>
              <option value="destino">Destino</option>
            </select>
          </div>
          <div className="field">
            <label>Categoría</label>
            <select value={categoria} onChange={(e) => {
              const c = e.target.value as CategoriaId;
              setCategoria(c);
              if (c !== 'seco') setItems((cur) => cur.map((it) => ({ ...it, m3: '' })));
            }}>
              {CATEGORIAS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </div>
        </div>
        <div className="row" style={{ marginTop: 10 }}>
          <div className="field" style={{ flex: 1 }}>
            <label>Cliente</label>
            {clienteEsNuevo ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div className="row" style={{ gap: 4 }}>
                  <input
                    value={clienteNuevoCuit}
                    onChange={(e) => setClienteNuevoCuit(e.target.value.replace(/\D/g, '').slice(0, 11))}
                    onBlur={buscarClienteNuevo}
                    placeholder="CUIT (sin guiones)"
                    style={{ width: 130 }}
                  />
                  <input
                    value={clienteNombreNuevo}
                    onChange={(e) => setClienteNombreNuevo(e.target.value)}
                    placeholder="Nombre del cliente nuevo"
                    style={{ flex: 1 }}
                    disabled={clienteNuevoCoincide}
                    title={clienteNuevoCoincide ? 'Se va a reutilizar el cliente existente -- el nombre no se puede editar desde aquí.' : undefined}
                  />
                </div>
                {clienteNuevoBuscando && <span className="hint">Buscando en ARCA...</span>}
                {clienteNuevoAviso && <div className="hint" style={{ color: 'var(--warn)' }}>{clienteNuevoAviso}</div>}
              </div>
            ) : (
              <select value={cliente} onChange={(e) => setCliente(e.target.value)}>
                <option value="">Seleccione…</option>
                {clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
            )}
            <label style={{ marginTop: 4, flexDirection: 'row', alignItems: 'center', gap: 4, fontSize: 11 }}>
              <input type="checkbox" checked={clienteEsNuevo} onChange={(e) => { setClienteEsNuevo(e.target.checked); setCliente(''); setClienteNuevoCuit(''); setClienteNombreNuevo(''); setClienteNuevoAviso(''); setClienteNuevoCoincide(false); }} />
              {' '}Cliente nuevo (no está en la lista)
            </label>
          </div>
        </div>
        <div className="row" style={{ marginTop: 10 }}>
          <div className="field"><label>Solicitado Por</label><input value={solicitadoPor} onChange={(e) => setSolicitadoPor(e.target.value)} /></div>
          <div className="field"><label>Teléfono</label><input value={telefono} onChange={(e) => setTelefono(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label>Email</label><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        </div>
        <div className="row" style={{ marginTop: 10 }}>
          <div className="field" style={{ flex: 1 }}><label>Lugar de Carga</label><input value={lugarCarga} onChange={(e) => setLugarCarga(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label>Lugar de Descarga</label><input value={lugarDescarga} onChange={(e) => setLugarDescarga(e.target.value)} /></div>
          <div className="field"><label>Tipo de Mercadería</label><input value={tipoMercaderia} onChange={(e) => setTipoMercaderia(e.target.value)} /></div>
        </div>
        <div className="row" style={{ marginTop: 10 }}>
          <div className="field" style={{ flex: 1 }}><label>Observación</label><textarea value={observacion} onChange={(e) => setObservacion(e.target.value)} /></div>
        </div>

        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', marginTop: 28, borderBottom: '1px solid var(--border)', paddingBottom: 6 }}>
          <h3 style={{ margin: 0 }}>Items</h3>
          <button className="small secondary" onClick={agregarItem} title="Agregar ítem" style={{ fontSize: 16, lineHeight: 1, padding: '2px 11px' }}>+</button>
        </div>
        <div className="table-wrap" style={{ marginTop: 10 }}>
          <table className="items-table">
            <thead><tr><th>Kilos</th>{categoria === 'seco' && <th>Mts³</th>}<th>Bultos</th><th>Valor Declarado</th><th className="num">Precio</th><th className="num">Total</th><th>Opciones</th></tr></thead>
            <tbody>
              {items.map((it, i) => {
                const calc = itemsCalculados[i];
                const p = itemsParseados[i];
                const tieneAlgo = p.invalido || p.kilos > 0 || p.m3 > 0 || p.bultos > 0;
                return (
                  <tr key={i}>
                    <td><input inputMode="decimal" value={it.kilos} onChange={(e) => actualizarItem(i, 'kilos', e.target.value)} style={{ width: 100 }} /></td>
                    {categoria === 'seco' && <td><input inputMode="decimal" value={it.m3} onChange={(e) => actualizarItem(i, 'm3', e.target.value)} style={{ width: 90 }} /></td>}
                    <td><input inputMode="decimal" value={it.bultos} onChange={(e) => actualizarItem(i, 'bultos', e.target.value)} style={{ width: 80 }} /></td>
                    <td><input inputMode="decimal" value={it.valorDeclarado} onChange={(e) => actualizarItem(i, 'valorDeclarado', e.target.value)} style={{ width: 130 }} /></td>
                    <td className="num">{calc ? money(calc.precio) : (tieneAlgo ? '—' : '')}</td>
                    <td className="num">{calc ? money(calc.total) : (tieneAlgo ? '—' : '')}</td>
                    <td><button className="small danger" onClick={() => quitarItem(i)} disabled={items.length === 1}>Quitar</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="row" style={{ marginTop: 20, alignItems: 'flex-start', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 4, minWidth: 140 }}>
                <input type="checkbox" checked={seguroActivo} onChange={(e) => setSeguroActivo(e.target.checked)} /> Seguro
              </label>
              <input inputMode="decimal" value={seguroPorcentaje} onChange={(e) => setSeguroPorcentaje(e.target.value)} style={{ width: 70 }} disabled={!seguroActivo} /> %
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 4, minWidth: 140 }}>
                <input type="checkbox" checked={cambioZonaActivo} onChange={(e) => setCambioZonaActivo(e.target.checked)} /> Cambio de Zona
              </label>
              <input inputMode="decimal" value={cambioZonaPorcentaje} onChange={(e) => setCambioZonaPorcentaje(e.target.value)} style={{ width: 70 }} disabled={!cambioZonaActivo} /> %
            </div>
          </div>

          {totales && (
            <div style={{ minWidth: 320 }}>
              <FilaTotal label="Sub-Total" valor={money(totales.subTotal)} />
              <FilaTotal label="Seguro" valor={money(totales.seguro)} />
              <FilaTotal label="Cambio de Zona" valor={money(totales.cambioZona)} />
              <FilaTotalEditable label="Contra Reembolso" value={contraReembolso} onChange={setContraReembolso} />
              <FilaTotalEditable label="Taxi-Flet" value={taxiFlet} onChange={setTaxiFlet} />
              <FilaTotal label="Recargo" valor={money(totales.recargo)} info="Se suma cuando el flete queda por debajo del mínimo de la sucursal que paga." />
              <hr style={{ margin: '8px 0', border: 0, borderTop: '1px solid var(--border)' }} />
              <FilaTotal label="Neto Gravado" valor={money(totales.netoGravado)} />
              <FilaTotal label="IVA 21%" valor={money(totales.iva)} />
              <hr style={{ margin: '8px 0', border: 0, borderTop: '1px solid var(--border)' }} />
              <FilaTotal label="Total" valor={money(totales.total)} grande />
            </div>
          )}
        </div>

        <div className="row" style={{ marginTop: 16 }}>
          <button onClick={guardar} disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar'}</button>
          <button className="secondary" onClick={() => setVista('lista')}>Cancelar</button>
        </div>
      </div>
    </main>
  );
}

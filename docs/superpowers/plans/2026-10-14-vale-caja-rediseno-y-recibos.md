# Vale de Caja fiel al papel + módulo Recibos Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rediseñar el impreso de Vale de Caja para que sea fiel al talonario de papel real de la empresa (logo, N°, fecha en 3 casilleros, "A favor de", "Por $", "CONCEPTO", dos firmas en blanco, sin monto en letras ni marca de agua), volver Vale de Caja a ser solo en pesos, y crear un módulo nuevo "Recibos" (Tesorería) para cuando la empresa recibe plata de un tercero, con el mismo estilo de impreso pero "Recibí de" editable y moneda ARS/USD.

**Architecture:** Dos páginas hermanas en `web/src/pages/tesoreria/` (`ValeCajaPage.tsx` ya existente, `RecibosPage.tsx` nuevo) que comparten el mismo patrón de carga + historial + impresión de media hoja A4, cada una con su propia colección de PocketBase, su propio hook de numeración, y sus propias clases CSS de impresión (sin compartir IDs/clases entre sí, para no repetir el bug ya visto en este proyecto de reglas de impresión que se pisan entre pantallas).

**Tech Stack:** React + TypeScript (Vite), PocketBase (JSVM hooks + migraciones), CSS con media queries de impresión.

## Global Constraints

- Vale de Caja pasa a crear siempre en `moneda: 'ARS'` — no se ofrece otra opción al cargar un vale nuevo. El campo sigue aceptando `ARS`/`BRL`/`USD` a nivel de schema (no se tocan los vales viejos).
- Ningún impreso (Vale de Caja ni Recibos) muestra el monto en letras, ni un nombre impreso debajo de ninguna línea de firma — ambas firmas quedan en blanco.
- El impreso nuevo usa el logo real de la empresa (`logo.jpg` en la raíz del repo, copiado a `web/public/vale-logo.jpg`) en el encabezado, y **no** usa ninguna marca de agua de fondo.
- Recibos es una colección y un permiso completamente separados de `vales_caja` — no comparten numeración, no comparten el módulo de permisos, no comparten clases CSS de impresión.
- `numero` en cualquier colección nueva se crea con `required: false` desde el principio (bug ya conocido en este proyecto: PocketBase valida los campos "required" antes de correr `onRecordBeforeCreateRequest`, así que un `numero` required rechaza cualquier create que no lo mande, que es exactamente el flujo real del formulario).
- Cualquier hook nuevo en `pb_hooks/*.pb.js` va autocontenido dentro de su propio callback de `routerAdd`/`onRecordBeforeCreateRequest` — nunca funciones compartidas a nivel de módulo (bug ya visto en este proyecto).

---

## Task 1: Vale de Caja — `nombre_firma` deja de ser obligatorio

**Files:**
- Create: `pb_migrations/1789120000_vales_caja_nombre_firma_opcional.js`

**Interfaces:**
- Produces: el campo `nombre_firma` de `vales_caja` pasa de `required: true` a `required: false` — Task 2 va a dejar de enviarlo desde el formulario.

- [ ] **Step 1: Escribir la migración**

```javascript
/// <reference path="../pb_data/types.d.ts" />
// El papel real de Vale de Caja no tiene ningún nombre impreso debajo de
// las firmas -- el campo "nombre de quien firma" deja de pedirse en el
// formulario (Task 2). Mismo criterio que la migración 1789070000 para
// "numero": se saca el required, no se borra el dato de los vales viejos.
migrate((db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId('vales_caja');
  const campo = collection.schema.getFieldById('vlc0nomfirm1');
  campo.required = false;
  return dao.saveCollection(collection);
}, (db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId('vales_caja');
  const campo = collection.schema.getFieldById('vlc0nomfirm1');
  campo.required = true;
  return dao.saveCollection(collection);
})
```

- [ ] **Step 2: Probar contra una PocketBase local real**

Descargar PocketBase 0.22.55 (misma versión que usa este proyecto) si no está ya disponible:

```bash
mkdir -p /tmp/pb-test && cd /tmp/pb-test
curl -sL -o pb.zip "https://github.com/pocketbase/pocketbase/releases/download/v0.22.55/pocketbase_0.22.55_linux_amd64.zip"
unzip -o pb.zip
mkdir -p mig hooks
cp /ruta/al/repo/pb_migrations/*.js mig/
cp /ruta/al/repo/pb_hooks/*.js hooks/
./pocketbase migrate up --migrationsDir mig --hooksDir hooks --dir data
```

(En Windows, usar el .zip `pocketbase_0.22.55_windows_amd64.zip` y `pocketbase.exe` en vez de `pocketbase`.)

Expected: `Applied 1789120000_vales_caja_nombre_firma_opcional.js` sin errores, y todas las migraciones anteriores también aplican limpio.

- [ ] **Step 3: Verificar el campo quedó opcional**

```bash
python3 -c "
import sqlite3, json
con = sqlite3.connect('data/data.db')
row = con.execute(\"SELECT schema FROM _collections WHERE name='vales_caja'\").fetchone()
data = json.loads(row[0])
campo = [f for f in data if f['id']=='vlc0nomfirm1'][0]
print('required:', campo['required'])
"
```

Expected: `required: False`

- [ ] **Step 4: Commit**

```bash
git add pb_migrations/1789120000_vales_caja_nombre_firma_opcional.js
git commit -m "Vale de Caja: nombre_firma deja de ser obligatorio"
```

---

## Task 2: Vale de Caja — rediseño del formulario y del impreso

**Files:**
- Modify: `web/src/pages/tesoreria/ValeCajaPage.tsx`
- Modify: `web/src/index.css`
- Modify: `web/src/types.ts` (campo `nombre_firma` pasa a opcional en el tipo)
- Create: `web/public/vale-logo.jpg` (copiado desde `logo.jpg` en la raíz del repo)

**Interfaces:**
- Consumes: migración de Task 1 (campo `nombre_firma` ya no required).
- Produces: `ValeCajaPage` sin selector de moneda, sin campo de firma, con "Concepto" en vez de "Observación 1"/"Observación 2", e impreso con el layout del papel real.

- [ ] **Step 1: Copiar el logo al build público**

```bash
cp logo.jpg web/public/vale-logo.jpg
```

- [ ] **Step 2: Actualizar el tipo `ValeCaja` en `web/src/types.ts`**

Buscar:

```typescript
export interface ValeCaja extends BaseRecord {
  numero: number;
  fecha: string;
  chofer: string;
  nombre_firma: string;
  importe: number;
  moneda: 'ARS' | 'BRL' | 'USD';
  observacion1?: string;
  observacion2?: string;
  usado: boolean;
  creado_por?: string;
}
```

Reemplazar por:

```typescript
export interface ValeCaja extends BaseRecord {
  numero: number;
  fecha: string;
  chofer: string;
  nombre_firma?: string;
  importe: number;
  moneda: 'ARS' | 'BRL' | 'USD';
  observacion1?: string;
  observacion2?: string;
  usado: boolean;
  creado_por?: string;
}
```

(Único cambio: `nombre_firma` pasa de obligatorio a opcional, reflejando la migración de Task 1. `observacion2` queda igual que estaba — opcional — se deja de pedir en el formulario nuevo pero el tipo no cambia.)

- [ ] **Step 3: Reescribir `web/src/pages/tesoreria/ValeCajaPage.tsx` completo**

```tsx
import { useEffect, useState } from 'react';
import { pb } from '../../lib/pb';
import { useToast } from '../../lib/ToastContext';
import { isoDate, fechaSola } from '../../lib/format';
import { useAuth } from '../../lib/AuthContext';
import { useConfirm } from '../../lib/ConfirmContext';
import type { Chofer, ValeCaja } from '../../types';

type ValeConChofer = ValeCaja & { expand?: { chofer?: Chofer } };

function CasillasFecha({ fecha }: { fecha: string }) {
  const [anio, mes, dia] = (fecha || '').slice(0, 10).split('-');
  const casillas = [
    { etiqueta: 'DÍA', valor: dia },
    { etiqueta: 'MES', valor: mes },
    { etiqueta: 'AÑO', valor: anio?.slice(-2) },
  ];
  return (
    <div style={{ display: 'flex', gap: 4 }}>
      {casillas.map((c) => (
        <div key={c.etiqueta} style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 9 }}>{c.etiqueta}</div>
          <div style={{ border: '1px solid #000', width: 28, height: 22, lineHeight: '22px' }}>{c.valor}</div>
        </div>
      ))}
    </div>
  );
}

function MembreteImpreso() {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      <img src="/vale-logo.jpg" alt="" style={{ height: 50 }} />
      <div>
        <div style={{ fontSize: 11, letterSpacing: 1 }}>transporte</div>
        <div style={{ fontSize: 10, color: '#333' }}>SAN LORENZO 31<br />2400 SAN FRANCISCO (Cba.)</div>
      </div>
    </div>
  );
}

export function ValeCajaPage() {
  const toast = useToast();
  const { isAdmin } = useAuth();
  const confirm = useConfirm();
  const [historial, setHistorial] = useState<ValeConChofer[]>([]);
  const [filtroChofer, setFiltroChofer] = useState('');

  const [choferes, setChoferes] = useState<Chofer[]>([]);
  const [choferId, setChoferId] = useState('');
  const [fecha, setFecha] = useState(() => isoDate(new Date()));
  const [importe, setImporte] = useState('');
  const [concepto, setConcepto] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [ultimoCreado, setUltimoCreado] = useState<ValeConChofer | null>(null);
  const [paraImprimir, setParaImprimir] = useState<ValeConChofer | null>(null);

  function imprimir(v: ValeConChofer) {
    setParaImprimir(v);
    document.body.classList.add('imprimiendo-vale');
    const estiloPagina = document.createElement('style');
    estiloPagina.textContent = '@media print { @page { size: A4; margin: 0; } }';
    document.head.appendChild(estiloPagina);
    setTimeout(() => {
      try {
        window.print();
      } finally {
        document.body.classList.remove('imprimiendo-vale');
        document.head.removeChild(estiloPagina);
      }
    }, 50);
  }

  useEffect(() => {
    pb.collection('choferes').getFullList<Chofer>({ filter: 'activo=true', sort: 'nombre' })
      .then(setChoferes)
      .catch((e) => toast('No se pudieron cargar los choferes: ' + (e instanceof Error ? e.message : ''), 'err'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function cargarHistorial() {
    try {
      const filtro = filtroChofer ? pb.filter('chofer = {:c}', { c: filtroChofer }) : '';
      const items = await pb.collection('vales_caja').getList<ValeConChofer>(1, 50, {
        filter: filtro, sort: '-numero', expand: 'chofer',
      });
      setHistorial(items.items);
    } catch (e) {
      toast('No se pudo cargar el historial: ' + (e instanceof Error ? e.message : ''), 'err');
    }
  }

  useEffect(() => {
    cargarHistorial();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtroChofer]);

  function limpiar() {
    setChoferId('');
    setFecha(isoDate(new Date()));
    setImporte('');
    setConcepto('');
    setUltimoCreado(null);
  }

  async function eliminar(id: string, numero: number) {
    const ok = await confirm(`¿Eliminar el Vale de Caja N° ${numero}? No se puede deshacer.`, 'Eliminar vale');
    if (!ok) return;
    try {
      await pb.collection('vales_caja').delete(id);
      toast('Vale eliminado.', 'ok');
      cargarHistorial();
    } catch (e) {
      toast('No se pudo eliminar: ' + (e instanceof Error ? e.message : ''), 'err');
    }
  }

  async function liberar(id: string) {
    try {
      await pb.send(`/api/vales-caja/${id}/liberar`, { method: 'POST' });
      toast('Vale liberado.', 'ok');
      cargarHistorial();
    } catch (e) {
      toast('No se pudo liberar el vale: ' + (e instanceof Error ? e.message : ''), 'err');
    }
  }

  async function guardar() {
    const valor = Number(importe.replace(',', '.'));
    if (!choferId) { toast('Elegí un chofer.', 'warn'); return; }
    if (!fecha) { toast('Elegí una fecha.', 'warn'); return; }
    if (!valor || valor <= 0) { toast('El importe tiene que ser mayor a cero.', 'warn'); return; }

    setGuardando(true);
    try {
      const creado = await pb.collection('vales_caja').create<ValeCaja>({
        fecha, chofer: choferId, importe: valor, moneda: 'ARS',
        observacion1: concepto.trim() || undefined,
      });
      const choferElegido = choferes.find((c) => c.id === choferId);
      setUltimoCreado({ ...creado, expand: { chofer: choferElegido } });
      toast(`Vale de Caja N° ${creado.numero} guardado.`, 'ok');
      cargarHistorial();
    } catch (e) {
      toast('No se pudo guardar el vale: ' + (e instanceof Error ? e.message : ''), 'err');
    } finally {
      setGuardando(false);
    }
  }

  return (
    <main>
      <div className="card">
        <h2 style={{ margin: 0 }}>Vale de Caja</h2>
        <div className="hint">Pago en efectivo a un chofer.</div>

        <div className="row" style={{ marginTop: 14, flexWrap: 'wrap' }}>
          <div className="field">
            <label>Chofer</label>
            <select value={choferId} onChange={(e) => setChoferId(e.target.value)} disabled={!!ultimoCreado}>
              <option value="">Elegir...</option>
              {choferes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
          </div>
          <div className="field">
            <label>Fecha</label>
            <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} disabled={!!ultimoCreado} />
          </div>
          <div className="field">
            <label>Importe</label>
            <input inputMode="decimal" placeholder="ej: 50000" value={importe} onChange={(e) => setImporte(e.target.value)} disabled={!!ultimoCreado} style={{ width: 120 }} />
          </div>
        </div>

        <div className="row" style={{ marginTop: 10 }}>
          <div className="field" style={{ flex: 1, minWidth: 260 }}>
            <label>Concepto</label>
            <input value={concepto} onChange={(e) => setConcepto(e.target.value)} disabled={!!ultimoCreado} placeholder="ej: Gastos de viaje a Uruguay" />
          </div>
        </div>

        <div className="row" style={{ marginTop: 14 }}>
          {!ultimoCreado ? (
            <button onClick={guardar} disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar'}</button>
          ) : (
            <>
              <span className="hint">Vale N° {ultimoCreado.numero} guardado.</span>
              <button onClick={() => imprimir(ultimoCreado)}>Imprimir</button>
              <button onClick={limpiar} className="secondary">Cargar otro</button>
            </>
          )}
        </div>
      </div>
      <div className="card" style={{ marginTop: 16 }}>
        <h2 style={{ margin: 0 }}>Historial</h2>
        <div className="row" style={{ marginTop: 10 }}>
          <div className="field">
            <label>Filtrar por chofer</label>
            <select value={filtroChofer} onChange={(e) => setFiltroChofer(e.target.value)}>
              <option value="">Todos</option>
              {choferes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
          </div>
        </div>
        <div className="table-wrap" style={{ marginTop: 10 }}>
          <table>
            <thead>
              <tr>
                <th className="num">N°</th><th>Fecha</th><th>Chofer</th><th className="num">Importe</th>
                <th>Moneda</th><th>Usado</th><th>Emitido por</th><th></th>
              </tr>
            </thead>
            <tbody>
              {historial.map((v) => (
                <tr key={v.id}>
                  <td className="num">{v.numero}</td>
                  <td>{fechaSola(v.fecha)}</td>
                  <td>{v.expand?.chofer?.nombre || '—'}</td>
                  <td className="num">{v.importe.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                  <td>{v.moneda}</td>
                  <td>{v.usado ? 'Sí' : 'No'}</td>
                  <td>{v.creado_por || '—'}</td>
                  <td>
                    <button className="small" onClick={() => imprimir(v)}>Reimprimir</button>
                    {' '}
                    {v.usado && <button className="small secondary" onClick={() => liberar(v.id)}>Liberar</button>}
                    {' '}
                    {isAdmin && <button className="small danger" onClick={() => eliminar(v.id, v.numero)}>Eliminar</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {historial.length === 0 && <div className="empty">Todavía no se cargó ningún vale.</div>}
        </div>
      </div>
      {paraImprimir && (
        <div id="vale-imprimible">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <MembreteImpreso />
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontWeight: 700, marginBottom: 6 }}>N° {String(paraImprimir.numero).padStart(4, '0')}</div>
              <CasillasFecha fecha={paraImprimir.fecha} />
            </div>
          </div>

          <div style={{ textAlign: 'center', fontWeight: 700, fontSize: 22, textDecoration: 'underline', marginTop: 20, marginBottom: 20 }}>
            VALE DE CAJA
          </div>

          <div style={{ marginTop: 14 }}>
            A favor de <span style={{ borderBottom: '1px dotted #000', paddingBottom: 2 }}>&nbsp;{paraImprimir.expand?.chofer?.nombre}&nbsp;</span>
          </div>
          <div style={{ marginTop: 14 }}>
            Por $ <span style={{ borderBottom: '1px dotted #000', paddingBottom: 2 }}>&nbsp;{paraImprimir.importe.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}&nbsp;</span>
          </div>
          <div style={{ marginTop: 14 }}>
            CONCEPTO: <span style={{ borderBottom: '1px dotted #000', paddingBottom: 2 }}>&nbsp;{paraImprimir.observacion1}&nbsp;</span>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-around', marginTop: 50 }}>
            <div style={{ textAlign: 'center' }}>
              <div style={{ borderBottom: '1px solid #000', width: 180 }}>&nbsp;</div>
              Firma
            </div>
            <div style={{ textAlign: 'center' }}>
              <div style={{ borderBottom: '1px solid #000', width: 180 }}>&nbsp;</div>
              Firma Autorizada
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
```

- [ ] **Step 4: Actualizar `web/src/index.css`**

Buscar el bloque (al final del archivo):

```css
body.imprimiendo-vale #vale-imprimible {
  display: block !important;
  position: absolute;
  top: 0;
  left: 0;
  width: 210mm;
  height: 148mm;
  padding: 14mm;
  box-sizing: border-box;
  font-family: Arial, sans-serif;
  font-size: 13px;
  background-image: url('/vale-marca-agua.png');
  background-repeat: no-repeat;
  background-position: center;
  background-size: 65% auto;
  print-color-adjust: exact;
  -webkit-print-color-adjust: exact;
}
```

Reemplazar por:

```css
body.imprimiendo-vale #vale-imprimible {
  display: block !important;
  position: absolute;
  top: 0;
  left: 0;
  width: 210mm;
  height: 148mm;
  padding: 14mm;
  box-sizing: border-box;
  font-family: Arial, sans-serif;
  font-size: 17px;
  print-color-adjust: exact;
  -webkit-print-color-adjust: exact;
}
```

(Dos cambios: `font-size: 13px` → `17px`, y se sacan las 4 líneas de `background-image`/`background-repeat`/`background-position`/`background-size` — el papel real no tiene marca de agua de fondo.)

- [ ] **Step 5: Build**

Run: `cd web && npm run build`
Expected: build exitoso, sin errores de TypeScript.

- [ ] **Step 6: Verificar visualmente en el navegador**

Levantar el servidor de desarrollo (`npm run dev` dentro de `web/`), entrar a Vale de Caja, cargar un vale de prueba con un chofer, un importe y un concepto, apretar "Imprimir", y mirar la vista previa de impresión del navegador (Ctrl+P, sin confirmar la impresión real). Confirmar: aparece el logo, el N° y la fecha en 3 casillas arriba a la derecha, el título "VALE DE CAJA", "A favor de [nombre del chofer]", "Por $ [importe]", "CONCEPTO: [lo que se haya escrito]", y las dos líneas de firma en blanco sin ningún texto debajo. Si algo se ve mal alineado o cortado, ajustar los estilos inline antes de continuar.

- [ ] **Step 7: Commit**

```bash
git add web/src/pages/tesoreria/ValeCajaPage.tsx web/src/index.css web/src/types.ts web/public/vale-logo.jpg
git commit -m "Vale de Caja: rediseño del impreso fiel al papel real, solo pesos"
```

---

## Task 3: Recibos — colección y hook en PocketBase

**Files:**
- Create: `pb_migrations/1789130000_created_recibos.js`
- Create: `pb_hooks/recibos.pb.js`

**Interfaces:**
- Produces: colección `recibos` (campos: `numero`, `fecha`, `recibido_de`, `importe`, `moneda` [`ARS`|`USD`], `concepto`, `creado_por`), con numeración correlativa propia vía hook, permiso separado `recibos` en `modulos`.

- [ ] **Step 1: Escribir la migración de la colección**

```javascript
/// <reference path="../pb_data/types.d.ts" />
// Recibos: registro de plata que la empresa RECIBE de un tercero (ej:
// venta de un camión) -- separado de vales_caja (que es plata que la
// empresa DA a un chofer). Ver
// docs/superpowers/specs/2026-10-14-vale-caja-rediseno-y-recibos-design.md.
// numero ya arranca con required:false (bug ya conocido en este proyecto
// con vales_caja -- PocketBase valida "required" antes de que corra el
// hook que lo asigna).
migrate((db) => {
  const collection = new Collection({
    "id": "recibos0001reg",
    "name": "recibos",
    "type": "base",
    "system": false,
    "schema": [
      {
        "system": false, "id": "rcb0numero001", "name": "numero", "type": "number",
        "required": false, "presentable": true, "unique": true,
        "options": { "min": 1, "max": null, "noDecimal": true },
      },
      {
        "system": false, "id": "rcb0fecha0001", "name": "fecha", "type": "date",
        "required": true, "presentable": true, "unique": false,
        "options": { "min": "", "max": "" },
      },
      {
        "system": false, "id": "rcb0recibide1", "name": "recibido_de", "type": "text",
        "required": true, "presentable": true, "unique": false,
        "options": { "min": null, "max": null, "pattern": "" },
      },
      {
        "system": false, "id": "rcb0importe01", "name": "importe", "type": "number",
        "required": true, "presentable": true, "unique": false,
        "options": { "min": 0, "max": null, "noDecimal": false },
      },
      {
        "system": false, "id": "rcb0moneda001", "name": "moneda", "type": "select",
        "required": true, "presentable": false, "unique": false,
        "options": { "maxSelect": 1, "values": ["ARS", "USD"] },
      },
      {
        "system": false, "id": "rcb0concepto1", "name": "concepto", "type": "text",
        "required": false, "presentable": false, "unique": false,
        "options": { "min": null, "max": null, "pattern": "" },
      },
      {
        "system": false, "id": "rcb0creapor01", "name": "creado_por", "type": "text",
        "required": false, "presentable": true, "unique": false,
        "options": { "min": null, "max": null, "pattern": "" },
      },
    ],
    "indexes": [],
    "listRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"recibos\")",
    "viewRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"recibos\")",
    "createRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"recibos\")",
    "updateRule": null,
    "deleteRule": "@request.auth.rol = \"admin\"",
    "options": {},
  });
  return Dao(db).saveCollection(collection);
}, (db) => {
  const dao = new Dao(db);
  return dao.deleteCollection(dao.findCollectionByNameOrId("recibos0001reg"));
})
```

- [ ] **Step 2: Escribir el hook de numeración**

```javascript
/// <reference path="../pb_data/types.d.ts" />
// Recibos: numeración correlativa asignada por el servidor (nunca por el
// cliente) y creado_por desde el usuario autenticado -- mismo patrón que
// pb_hooks/vales_caja.pb.js. Sin /usar ni /liberar: un recibo no se
// consume, solo se registra.
onRecordBeforeCreateRequest((e) => {
  const dao = e.dao || $app.dao();
  // Filtro real, no vacío -- un filtro "" rompe findRecordsByFilter en
  // esta versión de PocketBase (ya confirmado varias veces en este
  // proyecto).
  const ultimos = dao.findRecordsByFilter("recibos", "numero >= 0", "-numero", 1, 0);
  const siguiente = ultimos.length ? ultimos[0].getInt("numero") + 1 : 1;
  e.record.set("numero", siguiente);

  const auth = $apis.requestInfo(e.httpContext).authRecord;
  if (auth) {
    e.record.set("creado_por", auth.get("nombre") || auth.get("username") || auth.id);
  }
}, "recibos");
```

- [ ] **Step 3: Probar contra una PocketBase local real**

Mismo mecanismo que Task 1 (descargar/reusar el PocketBase local, copiar `pb_migrations`/`pb_hooks` actualizados, `migrate up`). Expected: `Applied 1789130000_created_recibos.js` sin errores.

Levantar el servidor (`./pocketbase serve --http=127.0.0.1:8090` desde la carpeta de prueba) y, con un token de un usuario admin (crear uno si hace falta con `./pocketbase admin create`), probar crear 2 recibos seguidos vía curl:

```bash
curl -X POST http://127.0.0.1:8090/api/collections/recibos/records \
  -H "Authorization: Bearer <token>" -H "Content-Type: application/json" \
  -d '{"fecha":"2026-10-14","recibido_de":"Pepito","importe":1000,"moneda":"ARS"}'
```

Expected: el primero devuelve `numero: 1`, el segundo (con los mismos datos) devuelve `numero: 2`, y ambos traen `creado_por` completado con el usuario autenticado.

- [ ] **Step 4: Commit**

```bash
git add pb_migrations/1789130000_created_recibos.js pb_hooks/recibos.pb.js
git commit -m "Recibos: colección y hook de numeración"
```

---

## Task 4: Recibos — página, tipo, ruta y módulo

**Files:**
- Create: `web/src/pages/tesoreria/RecibosPage.tsx`
- Modify: `web/src/types.ts` (tipo `Recibo` + entrada en `MODULES`)
- Modify: `web/src/App.tsx` (ruta nueva)
- Modify: `web/src/index.css` (clases de impresión para Recibos)

**Interfaces:**
- Consumes: colección `recibos` y hook de Task 3.
- Produces: módulo "Recibos" visible en el menú (grupo TESORERIA), en `/finanzas/recibos`, con permiso `recibos` independiente.

- [ ] **Step 1: Agregar el tipo `Recibo` y el módulo en `web/src/types.ts`**

Buscar la interfaz `ValeCaja` (ya con el cambio de Task 2) y agregar justo después:

```typescript
export interface Recibo extends BaseRecord {
  numero: number;
  fecha: string;
  recibido_de: string;
  importe: number;
  moneda: 'ARS' | 'USD';
  concepto?: string;
  creado_por?: string;
}
```

Buscar en `MODULES`:

```typescript
  { id: 'vale_caja', label: 'Vale de Caja', group: 'TESORERIA', path: 'finanzas/vale-de-caja' },
```

Agregar justo después:

```typescript
  { id: 'vale_caja', label: 'Vale de Caja', group: 'TESORERIA', path: 'finanzas/vale-de-caja' },
  { id: 'recibos', label: 'Recibos', group: 'TESORERIA', path: 'finanzas/recibos' },
```

- [ ] **Step 2: Escribir `web/src/pages/tesoreria/RecibosPage.tsx`**

```tsx
import { useEffect, useState } from 'react';
import { pb } from '../../lib/pb';
import { useToast } from '../../lib/ToastContext';
import { isoDate, fechaSola } from '../../lib/format';
import { useAuth } from '../../lib/AuthContext';
import { useConfirm } from '../../lib/ConfirmContext';
import type { Recibo } from '../../types';

const RECIBIDO_DE_DEFAULT = 'Carossio Vairolatti y Cía SRL';

function CasillasFecha({ fecha }: { fecha: string }) {
  const [anio, mes, dia] = (fecha || '').slice(0, 10).split('-');
  const casillas = [
    { etiqueta: 'DÍA', valor: dia },
    { etiqueta: 'MES', valor: mes },
    { etiqueta: 'AÑO', valor: anio?.slice(-2) },
  ];
  return (
    <div style={{ display: 'flex', gap: 4 }}>
      {casillas.map((c) => (
        <div key={c.etiqueta} style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 9 }}>{c.etiqueta}</div>
          <div style={{ border: '1px solid #000', width: 28, height: 22, lineHeight: '22px' }}>{c.valor}</div>
        </div>
      ))}
    </div>
  );
}

function MembreteImpreso() {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      <img src="/vale-logo.jpg" alt="" style={{ height: 50 }} />
      <div>
        <div style={{ fontSize: 11, letterSpacing: 1 }}>transporte</div>
        <div style={{ fontSize: 10, color: '#333' }}>SAN LORENZO 31<br />2400 SAN FRANCISCO (Cba.)</div>
      </div>
    </div>
  );
}

export function RecibosPage() {
  const toast = useToast();
  const { isAdmin } = useAuth();
  const confirm = useConfirm();
  const [historial, setHistorial] = useState<Recibo[]>([]);

  const [fecha, setFecha] = useState(() => isoDate(new Date()));
  const [recibidoDe, setRecibidoDe] = useState(RECIBIDO_DE_DEFAULT);
  const [importe, setImporte] = useState('');
  const [moneda, setMoneda] = useState<Recibo['moneda']>('ARS');
  const [concepto, setConcepto] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [ultimoCreado, setUltimoCreado] = useState<Recibo | null>(null);
  const [paraImprimir, setParaImprimir] = useState<Recibo | null>(null);

  function imprimir(r: Recibo) {
    setParaImprimir(r);
    document.body.classList.add('imprimiendo-recibo');
    const estiloPagina = document.createElement('style');
    estiloPagina.textContent = '@media print { @page { size: A4; margin: 0; } }';
    document.head.appendChild(estiloPagina);
    setTimeout(() => {
      try {
        window.print();
      } finally {
        document.body.classList.remove('imprimiendo-recibo');
        document.head.removeChild(estiloPagina);
      }
    }, 50);
  }

  async function cargarHistorial() {
    try {
      const items = await pb.collection('recibos').getList<Recibo>(1, 50, { sort: '-numero' });
      setHistorial(items.items);
    } catch (e) {
      toast('No se pudo cargar el historial: ' + (e instanceof Error ? e.message : ''), 'err');
    }
  }

  useEffect(() => {
    cargarHistorial();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function limpiar() {
    setFecha(isoDate(new Date()));
    setRecibidoDe(RECIBIDO_DE_DEFAULT);
    setImporte('');
    setMoneda('ARS');
    setConcepto('');
    setUltimoCreado(null);
  }

  async function eliminar(id: string, numero: number) {
    const ok = await confirm(`¿Eliminar el Recibo N° ${numero}? No se puede deshacer.`, 'Eliminar recibo');
    if (!ok) return;
    try {
      await pb.collection('recibos').delete(id);
      toast('Recibo eliminado.', 'ok');
      cargarHistorial();
    } catch (e) {
      toast('No se pudo eliminar: ' + (e instanceof Error ? e.message : ''), 'err');
    }
  }

  async function guardar() {
    const valor = Number(importe.replace(',', '.'));
    if (!recibidoDe.trim()) { toast('Falta "Recibí de".', 'warn'); return; }
    if (!fecha) { toast('Elegí una fecha.', 'warn'); return; }
    if (!valor || valor <= 0) { toast('El importe tiene que ser mayor a cero.', 'warn'); return; }

    setGuardando(true);
    try {
      const creado = await pb.collection('recibos').create<Recibo>({
        fecha, recibido_de: recibidoDe.trim(), importe: valor, moneda,
        concepto: concepto.trim() || undefined,
      });
      setUltimoCreado(creado);
      toast(`Recibo N° ${creado.numero} guardado.`, 'ok');
      cargarHistorial();
    } catch (e) {
      toast('No se pudo guardar el recibo: ' + (e instanceof Error ? e.message : ''), 'err');
    } finally {
      setGuardando(false);
    }
  }

  return (
    <main>
      <div className="card">
        <h2 style={{ margin: 0 }}>Recibos</h2>
        <div className="hint">Registro de plata que recibe la empresa de un tercero (ej: venta de un camión).</div>

        <div className="row" style={{ marginTop: 14, flexWrap: 'wrap' }}>
          <div className="field" style={{ flex: 1, minWidth: 260 }}>
            <label>Recibí de</label>
            <input value={recibidoDe} onChange={(e) => setRecibidoDe(e.target.value)} disabled={!!ultimoCreado} />
          </div>
          <div className="field">
            <label>Fecha</label>
            <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} disabled={!!ultimoCreado} />
          </div>
          <div className="field">
            <label>Importe</label>
            <input inputMode="decimal" placeholder="ej: 50000" value={importe} onChange={(e) => setImporte(e.target.value)} disabled={!!ultimoCreado} style={{ width: 120 }} />
          </div>
          <div className="field">
            <label>Moneda</label>
            <select value={moneda} onChange={(e) => setMoneda(e.target.value as Recibo['moneda'])} disabled={!!ultimoCreado}>
              <option value="ARS">Pesos Argentinos</option>
              <option value="USD">Dólares</option>
            </select>
          </div>
        </div>

        <div className="row" style={{ marginTop: 10 }}>
          <div className="field" style={{ flex: 1, minWidth: 260 }}>
            <label>Concepto</label>
            <input value={concepto} onChange={(e) => setConcepto(e.target.value)} disabled={!!ultimoCreado} placeholder="ej: Venta de camión" />
          </div>
        </div>

        <div className="row" style={{ marginTop: 14 }}>
          {!ultimoCreado ? (
            <button onClick={guardar} disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar'}</button>
          ) : (
            <>
              <span className="hint">Recibo N° {ultimoCreado.numero} guardado.</span>
              <button onClick={() => imprimir(ultimoCreado)}>Imprimir</button>
              <button onClick={limpiar} className="secondary">Cargar otro</button>
            </>
          )}
        </div>
      </div>
      <div className="card" style={{ marginTop: 16 }}>
        <h2 style={{ margin: 0 }}>Historial</h2>
        <div className="table-wrap" style={{ marginTop: 10 }}>
          <table>
            <thead>
              <tr>
                <th className="num">N°</th><th>Fecha</th><th>Recibí de</th><th className="num">Importe</th>
                <th>Moneda</th><th>Emitido por</th><th></th>
              </tr>
            </thead>
            <tbody>
              {historial.map((r) => (
                <tr key={r.id}>
                  <td className="num">{r.numero}</td>
                  <td>{fechaSola(r.fecha)}</td>
                  <td>{r.recibido_de}</td>
                  <td className="num">{r.importe.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                  <td>{r.moneda}</td>
                  <td>{r.creado_por || '—'}</td>
                  <td>
                    <button className="small" onClick={() => imprimir(r)}>Reimprimir</button>
                    {' '}
                    {isAdmin && <button className="small danger" onClick={() => eliminar(r.id, r.numero)}>Eliminar</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {historial.length === 0 && <div className="empty">Todavía no se cargó ningún recibo.</div>}
        </div>
      </div>
      {paraImprimir && (
        <div id="recibo-imprimible">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <MembreteImpreso />
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontWeight: 700, marginBottom: 6 }}>N° {String(paraImprimir.numero).padStart(4, '0')}</div>
              <CasillasFecha fecha={paraImprimir.fecha} />
            </div>
          </div>

          <div style={{ textAlign: 'center', fontWeight: 700, fontSize: 22, textDecoration: 'underline', marginTop: 20, marginBottom: 20 }}>
            RECIBO
          </div>

          <div style={{ marginTop: 14 }}>
            Recibí de <span style={{ borderBottom: '1px dotted #000', paddingBottom: 2 }}>&nbsp;{paraImprimir.recibido_de}&nbsp;</span>
          </div>
          <div style={{ marginTop: 14 }}>
            Por {paraImprimir.moneda === 'USD' ? 'U$S' : '$'} <span style={{ borderBottom: '1px dotted #000', paddingBottom: 2 }}>&nbsp;{paraImprimir.importe.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}&nbsp;</span>
          </div>
          <div style={{ marginTop: 14 }}>
            CONCEPTO: <span style={{ borderBottom: '1px dotted #000', paddingBottom: 2 }}>&nbsp;{paraImprimir.concepto}&nbsp;</span>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-around', marginTop: 50 }}>
            <div style={{ textAlign: 'center' }}>
              <div style={{ borderBottom: '1px solid #000', width: 180 }}>&nbsp;</div>
              Firma
            </div>
            <div style={{ textAlign: 'center' }}>
              <div style={{ borderBottom: '1px solid #000', width: 180 }}>&nbsp;</div>
              Firma Autorizada
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
```

- [ ] **Step 3: Agregar la ruta en `web/src/App.tsx`**

Buscar el import de `ValeCajaPage`:

```typescript
import { ValeCajaPage } from './pages/tesoreria/ValeCajaPage';
```

Agregar justo después:

```typescript
import { ValeCajaPage } from './pages/tesoreria/ValeCajaPage';
import { RecibosPage } from './pages/tesoreria/RecibosPage';
```

Buscar la ruta de Vale de Caja:

```tsx
        <Route
          path="/finanzas/vale-de-caja"
          element={
            <RequireModule moduleId="vale_caja">
              <ValeCajaPage />
            </RequireModule>
          }
        />
```

Agregar justo después:

```tsx
        <Route
          path="/finanzas/vale-de-caja"
          element={
            <RequireModule moduleId="vale_caja">
              <ValeCajaPage />
            </RequireModule>
          }
        />
        <Route
          path="/finanzas/recibos"
          element={
            <RequireModule moduleId="recibos">
              <RecibosPage />
            </RequireModule>
          }
        />
```

- [ ] **Step 4: Agregar las clases de impresión en `web/src/index.css`**

Agregar al final del archivo (después del bloque de `#vale-imprimible` ya actualizado en Task 2):

```css

#recibo-imprimible {
  display: none;
}

body.imprimiendo-recibo * {
  visibility: hidden;
}
body.imprimiendo-recibo #recibo-imprimible,
body.imprimiendo-recibo #recibo-imprimible * {
  visibility: visible;
}
body.imprimiendo-recibo #recibo-imprimible {
  display: block !important;
  position: absolute;
  top: 0;
  left: 0;
  width: 210mm;
  height: 148mm;
  padding: 14mm;
  box-sizing: border-box;
  font-family: Arial, sans-serif;
  font-size: 17px;
  print-color-adjust: exact;
  -webkit-print-color-adjust: exact;
}
```

- [ ] **Step 5: Build**

Run: `cd web && npm run build`
Expected: build exitoso, sin errores de TypeScript.

- [ ] **Step 6: Verificar visualmente en el navegador**

Con el servidor de desarrollo corriendo, entrar a `/finanzas/recibos` (hace falta que el usuario con el que se prueba tenga `rol=admin` o el módulo `recibos` asignado), cargar un recibo de prueba cambiando "Recibí de" a un nombre distinto al de la empresa, elegir Dólares, apretar Imprimir, y confirmar en la vista previa de impresión (Ctrl+P) que se ve igual de prolijo que Vale de Caja, con "Recibí de [lo que se haya escrito]", "Por U$S [importe]", "CONCEPTO: [...]", y las dos firmas en blanco.

- [ ] **Step 7: Commit**

```bash
git add web/src/pages/tesoreria/RecibosPage.tsx web/src/types.ts web/src/App.tsx web/src/index.css
git commit -m "Recibos: página, módulo y ruta nuevos"
```

---

## Task 5: Desplegar y verificar en producción

**Files:** (ninguno nuevo — solo push y verificación)

- [ ] **Step 1: Push**

```bash
git push origin claude/cyv-driver-renditions-form-h4l5fu
```

- [ ] **Step 2: Esperar el deploy y confirmar**

Sondear `https://api.github.com/repos/sistemascyv/Desarrollos/actions/runs?branch=claude/cyv-driver-renditions-form-h4l5fu&per_page=1` hasta `status: completed` (o, si la API da rate limit, confirmar directamente contra `https://app.carossiovairolatti.com.ar/` que el hash del bundle JS cambió respecto al que estaba antes del push).

- [ ] **Step 3: Verificación final en producción**

Entrar a Vale de Caja en producción, cargar un vale real o de prueba, confirmar que el impreso se ve como se espera (logo, sin marca de agua, letra grande, sin monto en letras). Entrar a Recibos, confirmar que aparece en el menú de Tesorería y que el permiso nuevo (`recibos`) existe como opción al editar un usuario en Administración → Usuarios (si esa pantalla lista los módulos desde `MODULES`, debería aparecer solo).

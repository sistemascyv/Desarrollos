# Historial de Rendiciones de Chofer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** En Liquidación → Planilla Choferes, agregar un botón "Guardar rendición" que persiste una foto completa de la rendición confirmada (tramos, vales tildados, totales) en una colección nueva, y una sección "Rendiciones guardadas" que lista el historial del chofer elegido con un detalle completo por fila — hoy el Excel exportado es el único rastro que queda de cada rendición.

**Architecture:** Colección nueva `rendiciones_choferes` (una fila = un chofer + un rango de fechas exacto). A diferencia de `sueldos_liquidaciones` (sin índice único), el guardado "pisa pero avisa": al guardar se busca en código si ya existe una fila para ese chofer+rango exactos, y si existe se pide confirmación explícita antes de pisarla. No se toca el mecanismo de `usado`/`periodo_desde`/`periodo_hasta` de `vales_caja` — esta colección es puramente aditiva.

**Tech Stack:** PocketBase 0.28 (migraciones JS a mano), React 19 + TypeScript + Vite, xlsx (ya usado para el Excel existente).

## Global Constraints

- Sin tests automatizados de frontend — cada tarea termina con `cd web && npm run build` limpio + verificación manual paso a paso.
- Migraciones PocketBase a mano en `pb_migrations/*.js`, patrón Dao/Collection/Record.
- `rendiciones_choferes` NO tiene índice único — el guardado "pisa pero avisa" se resuelve en código (buscar existente, `useConfirm()`, `update` en vez de `create` solo si confirma). Esto es deliberadamente distinto del patrón de `sueldos_liquidaciones` (upsert silencioso por índice único).
- `detalle` en `rendiciones_choferes` es `type: "json"` sin tipar en `types.ts` (mismo patrón que `SueldosLiquidacion.detalle` / `ReporteArchivo.datos: unknown`) — se castea al tipo real (`RendicionDetalle`, definido en `PlanillaChoferesPage.tsx`) solo donde se lee.
- No se toca `pb_hooks/vales_caja.pb.js` ni las rutas `/api/vales-caja/:id/usar`/`/liberar` — el mecanismo de vales sigue exactamente igual que hoy.
- No se integra esto a ninguna página de perfil de chofer — fuera de alcance de este plan.
- Reusar clases CSS ya existentes (`card`, `table-wrap`, `summary-grid summary-grid-compact`, `stat`/`lbl`/`val`, `row`, `hint`, `small secondary`, `modal-bg`/`modal`) — no se agrega CSS nuevo.

---

### Task 1: Migración `rendiciones_choferes`

**Files:**
- Create: `pb_migrations/1789640000_rendiciones_choferes.js`

**Interfaces:**
- Produces: colección PocketBase `rendiciones_choferes` con campos `chofer` (relation → `choferes`, id de colección `henbj40l3bk5gl8`), `periodo_desde`/`periodo_hasta` (text, `"YYYY-MM-DD"`), `total_a_liquidar` (number), `detalle` (json), `guardado_por` (text, opcional). Sin índice único.

- [ ] **Step 1: Verificar que `1789640000` sigue siendo el próximo timestamp libre**

```bash
cd "C:/Users/SISTEMAS/Desarrollos" && ls pb_migrations/ | sort | tail -5
```

Expected: el último archivo listado es `1789630000_perfil_empleado_permiso_personal.js` (o uno con timestamp menor a `1789640000`). Si ya existe un archivo `1789640000_*` u otro más nuevo, usar el siguiente múltiplo de 10000 libre en vez de `1789640000` en todo este task.

- [ ] **Step 2: Escribir la migración**

```js
/// <reference path="../pb_data/types.d.ts" />
// Historial de rendiciones de chofer -- hasta ahora Liquidacion > Planilla
// Choferes (PlanillaChoferesPage.tsx) no guardaba ningun registro de la
// rendicion en si: el Excel exportado era el unico rastro permanente. Esta
// coleccion guarda una "foto" completa de cada rendicion cuando se confirma
// con el boton "Guardar rendicion" (ver
// docs/superpowers/specs/2026-12-02-rendiciones-choferes-historial-design.md).
// Una fila = un chofer + un rango de fechas exacto. A diferencia de
// sueldos_liquidaciones, el guardado "pisa pero avisa" se resuelve en
// codigo (buscar si ya existe una fila para ese chofer+rango, confirmar con
// el usuario, update en vez de create solo si confirma) -- por eso esta
// coleccion NO tiene indice unico. "detalle" guarda
// { choferNombre, tramos, vales, summary, generadoPor } (mismo patron que
// sueldos_liquidaciones.detalle / reportes_archivo.datos: json sin tipar en
// el front, se castea al leer). No toca vales_caja ni su mecanismo de
// usado/periodo_desde/periodo_hasta.
migrate((db) => {
  const dao = new Dao(db);

  dao.saveCollection(new Collection({
    "id": "rnd0choferes01",
    "name": "rendiciones_choferes",
    "type": "base",
    "system": false,
    "schema": [
      {
        "system": false, "id": "rnd0chofer001", "name": "chofer", "type": "relation",
        "required": true, "presentable": true, "unique": false,
        "options": {
          "collectionId": "henbj40l3bk5gl8", "cascadeDelete": false,
          "minSelect": null, "maxSelect": 1, "displayFields": ["nombre"]
        }
      },
      {
        "system": false, "id": "rnd0pdesde001", "name": "periodo_desde", "type": "text",
        "required": true, "presentable": true, "unique": false,
        "options": { "min": 10, "max": 10, "pattern": "^[0-9]{4}-[0-9]{2}-[0-9]{2}$" }
      },
      {
        "system": false, "id": "rnd0phasta001", "name": "periodo_hasta", "type": "text",
        "required": true, "presentable": true, "unique": false,
        "options": { "min": 10, "max": 10, "pattern": "^[0-9]{4}-[0-9]{2}-[0-9]{2}$" }
      },
      {
        "system": false, "id": "rnd0total0001", "name": "total_a_liquidar", "type": "number",
        "required": false, "presentable": false, "unique": false,
        "options": { "min": null, "max": null, "noDecimal": false }
      },
      {
        "system": false, "id": "rnd0detalle01", "name": "detalle", "type": "json",
        "required": false, "presentable": false, "unique": false,
        "options": { "maxSize": 2000000 }
      },
      {
        "system": false, "id": "rnd0guardpor1", "name": "guardado_por", "type": "text",
        "required": false, "presentable": false, "unique": false,
        "options": { "min": null, "max": null, "pattern": "" }
      }
    ],
    "indexes": [],
    "listRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"planilla_choferes\")",
    "viewRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"planilla_choferes\")",
    "createRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"planilla_choferes\")",
    "updateRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"planilla_choferes\")",
    "deleteRule": "@request.auth.rol = \"admin\"",
    "options": {}
  }));

  return null;
}, (db) => {
  const dao = new Dao(db);
  try { dao.deleteCollection(dao.findCollectionByNameOrId('rendiciones_choferes')); } catch (e) { /* no existía */ }
  return null;
})
```

- [ ] **Step 3: Verificar en vivo contra una instancia de PocketBase de prueba**

```bash
mkdir -p /tmp/pb-rendiciones-verify && cp /tmp/pb-test/pocketbase.exe /tmp/pb-rendiciones-verify/ \
  && cp -r "C:/Users/SISTEMAS/Desarrollos/pb_migrations" /tmp/pb-rendiciones-verify/ \
  && cp -r "C:/Users/SISTEMAS/Desarrollos/pb_hooks" /tmp/pb-rendiciones-verify/ \
  && cd /tmp/pb-rendiciones-verify && ./pocketbase.exe migrate up
```

Si `/tmp/pb-test/pocketbase.exe` no existe, bajar el binario de PocketBase 0.28.x para windows_amd64 desde `https://github.com/pocketbase/pocketbase/releases` y usar esa ruta en vez de `/tmp/pb-test/pocketbase.exe`.

Expected: la salida lista todas las migraciones aplicadas sin error, terminando con algo como `Applied 1789640000_rendiciones_choferes.js`.

```bash
cd /tmp/pb-rendiciones-verify && python3 -I -c "
import sqlite3
con = sqlite3.connect('pb_data/data.db')
cur = con.cursor()
cur.execute(\"SELECT id, name, listRule, createRule, deleteRule FROM _collections WHERE name = 'rendiciones_choferes'\")
print('coleccion:', cur.fetchall())
cur.execute(\"PRAGMA table_info('rendiciones_choferes')\")
print('columnas:', [c[1] for c in cur.fetchall()])
con.close()
"
```

Expected: `coleccion:` muestra una fila con `id='rnd0choferes01'`, `listRule`/`createRule` conteniendo `planilla_choferes`, `deleteRule='@request.auth.rol = "admin"'`; `columnas:` incluye `id, created, updated, chofer, periodo_desde, periodo_hasta, total_a_liquidar, detalle, guardado_por`.

- [ ] **Step 4: Limpiar el directorio de verificación**

```bash
rm -rf /tmp/pb-rendiciones-verify
```

- [ ] **Step 5: Commit**

```bash
cd "C:/Users/SISTEMAS/Desarrollos" && git add pb_migrations/1789640000_rendiciones_choferes.js && git commit -m "$(cat <<'EOF'
feat(planilla-choferes): migracion rendiciones_choferes

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 2: Tipo `RendicionChofer` en `types.ts`

**Files:**
- Modify: `web/src/types.ts` (agregar después de la interfaz `SueldosLiquidacion`, línea ~402)

**Interfaces:**
- Consumes: ninguna (solo agrega un tipo).
- Produces: `RendicionChofer` — usado por `PlanillaChoferesPage.tsx` (Tasks 3 y 4) para tipar los registros de `rendiciones_choferes`.

- [ ] **Step 1: Agregar la interfaz**

En `web/src/types.ts`, inmediatamente después del cierre de la interfaz `SueldosLiquidacion` (después de la línea `}` que sigue a `expand?: { legajo?: FichadasLegajo };`, antes de `export interface ModuleDef {`), agregar:

```ts
export interface RendicionChofer extends BaseRecord {
  chofer: string;
  periodo_desde: string; // "YYYY-MM-DD"
  periodo_hasta: string; // "YYYY-MM-DD"
  total_a_liquidar: number;
  // { choferNombre, tramos, vales, summary, generadoPor } -- ver RendicionDetalle
  // en PlanillaChoferesPage.tsx. Mismo patrón que SueldosLiquidacion.detalle /
  // ReporteArchivo.datos: json sin tipar, se castea al tipo real donde se lee.
  detalle: unknown;
  guardado_por?: string;
  expand?: { chofer?: Chofer };
}
```

- [ ] **Step 2: Verificar que compila**

```bash
cd "C:/Users/SISTEMAS/Desarrollos/web" && npm run build
```

Expected: build limpio, sin errores de TypeScript (la interfaz nueva no se usa todavía en ningún otro archivo, así que no debería haber warnings de "unused").

- [ ] **Step 3: Commit**

```bash
cd "C:/Users/SISTEMAS/Desarrollos" && git add web/src/types.ts && git commit -m "$(cat <<'EOF'
feat(planilla-choferes): tipo RendicionChofer

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 3: Botón "Guardar rendición" en `PlanillaChoferesPage.tsx`

**Files:**
- Modify: `web/src/pages/planilla/PlanillaChoferesPage.tsx`

**Interfaces:**
- Consumes: `RendicionChofer` (Task 2, `../../types`); `confirm` (ya disponible vía `useConfirm()` en este archivo, firma `(message: string, title?: string) => Promise<boolean>`); `fechaHora` (`../../lib/format`, no importado todavía en este archivo); `summary` (useMemo ya existente en este archivo, línea 462); `choferNombre`, `desde`, `hasta`, `choferId`, `tramos`, `valesDisponibles`, `valesTildados`, `usuario` (todas ya existentes en este componente).
- Produces: interfaces locales `RendicionChoferVale`, `RendicionSummary`, `RendicionDetalle` (no exportadas — solo las usa este archivo, Tasks 3 y 4); función `loadRendiciones()`; función `guardarRendicion()`; estado `rendicionesGuardadas: RendicionChofer[]`, `guardandoRendicion: boolean` — todos consumidos por Task 4.

- [ ] **Step 1: Agregar los imports que faltan**

En `web/src/pages/planilla/PlanillaChoferesPage.tsx`, reemplazar la línea 8-9:

```ts
import type { Chofer, Cliente, PeriodoCerrado, Ruta, Tarifa, Tramo, Vehiculo, ValeCaja } from '../../types';
import { money, monthLabel, NOMBRES_MESES, isoDate, uid, fechaSola } from '../../lib/format';
```

por:

```ts
import type { Chofer, Cliente, PeriodoCerrado, RendicionChofer, Ruta, Tarifa, Tramo, Vehiculo, ValeCaja } from '../../types';
import { money, monthLabel, NOMBRES_MESES, isoDate, uid, fechaSola, fechaHora } from '../../lib/format';
```

- [ ] **Step 2: Agregar las interfaces locales de la foto de rendición**

Inmediatamente después del cierre de la interfaz `CruceUnidad` (después de la línea `}` que sigue a `kmSatelital: number | null; // null = sin dato del satelital para esta unidad`, antes de `export function PlanillaChoferesPage() {`), agregar:

```ts
interface RendicionChoferVale {
  numero: number;
  fecha: string;
  importe: number;
  observacion: string;
}

interface RendicionSummary {
  totalVales: number;
  totalKmAlargue: number;
  totalGastos: number;
  totalPermanencia: number;
  saldo: number;
  montoAlargue: number;
  viaticos: number;
  avisoAlargue: string;
  avisoViaticos: string;
  incompleto: boolean;
  totalALiquidar: number;
}

interface RendicionDetalle {
  choferNombre: string;
  tramos: Tramo[];
  vales: RendicionChoferVale[];
  summary: RendicionSummary;
  generadoPor: string;
}
```

- [ ] **Step 3: Agregar el estado nuevo**

Reemplazar la línea:

```ts
  const [cruceSatelital, setCruceSatelital] = useState<CruceUnidad[] | null>(null);
```

por:

```ts
  const [cruceSatelital, setCruceSatelital] = useState<CruceUnidad[] | null>(null);
  const [rendicionesGuardadas, setRendicionesGuardadas] = useState<RendicionChofer[]>([]);
  const [guardandoRendicion, setGuardandoRendicion] = useState(false);
```

- [ ] **Step 4: Cargar las rendiciones guardadas junto con tramos y vales**

Reemplazar:

```ts
  useEffect(() => {
    if (choferId) { loadTramos(); loadValesDisponibles(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [choferId]);
```

por:

```ts
  useEffect(() => {
    if (choferId) { loadTramos(); loadValesDisponibles(); loadRendiciones(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [choferId]);
```

- [ ] **Step 5: Agregar `loadRendiciones()` y `guardarRendicion()`**

Inmediatamente después del cierre de la función `toggleVale` (después de la línea `}` que sigue a `toast('No se pudo actualizar el vale: ' + mensajeDeError(e), 'err');`, antes de `function toggleExpand(id: string) {`), agregar:

```ts
  async function loadRendiciones() {
    if (!choferId) { setRendicionesGuardadas([]); return; }
    try {
      const items = await pb.collection('rendiciones_choferes').getFullList<RendicionChofer>({
        filter: pb.filter('chofer = {:c}', { c: choferId }),
        sort: '-periodo_desde',
      });
      setRendicionesGuardadas(items);
    } catch (e) {
      toast('No se pudieron cargar las rendiciones guardadas: ' + mensajeDeError(e), 'err');
    }
  }

  async function guardarRendicion() {
    if (!choferId || tramos.length === 0) { toast('No hay tramos para guardar en esta rendición.', 'warn'); return; }
    setGuardandoRendicion(true);
    try {
      let existente: RendicionChofer | null = null;
      try {
        existente = await pb.collection('rendiciones_choferes').getFirstListItem<RendicionChofer>(
          pb.filter('chofer = {:c} && periodo_desde = {:d} && periodo_hasta = {:h}', { c: choferId, d: desde, h: hasta })
        );
      } catch {
        existente = null;
      }
      if (existente) {
        const detalleExistente = existente.detalle as { generadoPor?: string } | null;
        const ok = await confirm(
          `Ya hay una rendición guardada para este chofer en este período (guardada el ${fechaHora(existente.updated)}` +
            `${detalleExistente?.generadoPor ? ` por ${detalleExistente.generadoPor}` : ''}, total ${money(existente.total_a_liquidar)}). ` +
            `¿Reemplazarla con esta nueva versión?`,
          'Reemplazar rendición',
        );
        if (!ok) return;
      }
      const valesUsados = valesDisponibles.filter((v) => valesTildados.has(v.id));
      const generadoPor = usuario?.nombre || usuario?.username || '';
      const detalle: RendicionDetalle = {
        choferNombre,
        tramos,
        vales: valesUsados.map((v) => ({ numero: v.numero, fecha: v.fecha, importe: v.importe, observacion: v.observacion1 || '' })),
        summary,
        generadoPor,
      };
      const datos = {
        chofer: choferId,
        periodo_desde: desde,
        periodo_hasta: hasta,
        total_a_liquidar: summary.totalALiquidar,
        guardado_por: generadoPor,
        detalle,
      };
      if (existente) {
        await pb.collection('rendiciones_choferes').update(existente.id, datos);
      } else {
        await pb.collection('rendiciones_choferes').create(datos);
      }
      toast('Rendición guardada.', 'ok');
      await loadRendiciones();
    } catch (e) {
      toast('No se pudo guardar la rendición: ' + mensajeDeError(e), 'err');
    } finally {
      setGuardandoRendicion(false);
    }
  }
```

- [ ] **Step 6: Agregar el botón "Guardar rendición" en la toolbar**

Reemplazar:

```tsx
          <button className="secondary" onClick={exportExcel}>Exportar Excel</button>
```

por:

```tsx
          <button className="secondary" onClick={exportExcel}>Exportar Excel</button>
          <button className="secondary" onClick={guardarRendicion} disabled={guardandoRendicion || !choferId || tramos.length === 0}>
            {guardandoRendicion ? 'Guardando…' : 'Guardar rendición'}
          </button>
```

- [ ] **Step 7: Verificar que compila**

```bash
cd "C:/Users/SISTEMAS/Desarrollos/web" && npm run build
```

Expected: build limpio. Si `tsc` marca `rendicionesGuardadas` o alguna interfaz como no usada todavía: no debería pasar, porque `rendicionesGuardadas` ya se lee en `loadRendiciones`/JSX del botón de abajo — si pasa, revisar que el Step 3 y Step 6 se aplicaron correctamente.

- [ ] **Step 8: Verificación manual contra staging**

Desplegar esta rama a staging (o levantar el front localmente contra la base de staging) y:
1. Entrar a Liquidación → Planilla Choferes, elegir un chofer con tramos cargados en el rango de fechas por defecto (o ajustar el rango a uno que tenga tramos).
2. Click en "Guardar rendición". Verificar el toast "Rendición guardada." y que en el admin de PocketBase aparece una fila nueva en `rendiciones_choferes` con `chofer`, `periodo_desde`, `periodo_hasta`, `total_a_liquidar` y `detalle` correctos.
3. Sin cambiar chofer ni fechas, click en "Guardar rendición" de nuevo. Verificar que aparece el diálogo de confirmación con la fecha/usuario/monto de la rendición ya guardada, y que:
   - Si se cancela: no se crea ni modifica ninguna fila.
   - Si se confirma: se actualiza la MISMA fila (no se crea una segunda) y sus datos quedan igual a los recién calculados.
4. Click en "Guardar rendición" sin tramos cargados (chofer sin tramos en el rango): verificar el toast de advertencia "No hay tramos para guardar en esta rendición." y que no se crea nada.

- [ ] **Step 9: Commit**

```bash
cd "C:/Users/SISTEMAS/Desarrollos" && git add web/src/pages/planilla/PlanillaChoferesPage.tsx && git commit -m "$(cat <<'EOF'
feat(planilla-choferes): boton guardar rendicion con aviso de reemplazo

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 4: Sección "Rendiciones guardadas" y modal de detalle

**Files:**
- Modify: `web/src/pages/planilla/PlanillaChoferesPage.tsx`

**Interfaces:**
- Consumes: `rendicionesGuardadas`, `RendicionChofer`, `RendicionDetalle`, `money`, `fechaSola`, `fechaHora` (todos de Task 3 o ya existentes en el archivo).
- Produces: estado `detalleRendicion: RendicionChofer | null`; componente `DetalleRendicion` (no exportado, solo usado en este archivo).

- [ ] **Step 1: Agregar el estado del modal de detalle**

Reemplazar (texto agregado en Task 3, Step 3):

```ts
  const [rendicionesGuardadas, setRendicionesGuardadas] = useState<RendicionChofer[]>([]);
  const [guardandoRendicion, setGuardandoRendicion] = useState(false);
```

por:

```ts
  const [rendicionesGuardadas, setRendicionesGuardadas] = useState<RendicionChofer[]>([]);
  const [guardandoRendicion, setGuardandoRendicion] = useState(false);
  const [detalleRendicion, setDetalleRendicion] = useState<RendicionChofer | null>(null);
```

- [ ] **Step 2: Agregar la sección "Rendiciones guardadas" y el modal de detalle**

Reemplazar (el cierre de la card de "Tramos" seguido de la apertura del modal de `TramoModal`):

```tsx
        </div>
      </div>

      {modalOpen && (
```

por:

```tsx
        </div>
      </div>

      <div className="card">
        <h2>Rendiciones guardadas</h2>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Período</th><th className="num">Total a liquidar</th><th>Guardado por</th><th></th></tr></thead>
            <tbody>
              {rendicionesGuardadas.map((r) => (
                <tr key={r.id}>
                  <td>{fechaSola(r.periodo_desde)} a {fechaSola(r.periodo_hasta)}</td>
                  <td className="num">{money(r.total_a_liquidar)}</td>
                  <td>{r.guardado_por || '—'} · {fechaHora(r.updated)}</td>
                  <td><button className="small secondary" onClick={() => setDetalleRendicion(r)}>Ver detalle</button></td>
                </tr>
              ))}
              {!rendicionesGuardadas.length && <tr><td className="empty" colSpan={4}>Sin rendiciones guardadas todavía.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {detalleRendicion && (
        <div className="modal-bg" onClick={() => setDetalleRendicion(null)}>
          <div className="modal" style={{ maxWidth: 720 }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: '0 0 10px' }}>Rendición — {fechaSola(detalleRendicion.periodo_desde)} a {fechaSola(detalleRendicion.periodo_hasta)}</h3>
            <DetalleRendicion d={detalleRendicion.detalle as RendicionDetalle} />
            <div className="row" style={{ justifyContent: 'flex-end', marginTop: 14 }}>
              <button className="secondary" onClick={() => setDetalleRendicion(null)}>Cerrar</button>
            </div>
          </div>
        </div>
      )}

      {modalOpen && (
```

- [ ] **Step 3: Agregar el componente `DetalleRendicion`**

Al final del archivo, inmediatamente después del cierre de la función `PlanillaChoferesPage` (después de la línea `}` final de esa función), agregar:

```tsx
function DetalleRendicion({ d }: { d: RendicionDetalle }) {
  return (
    <>
      <div className="summary-grid summary-grid-compact" style={{ marginBottom: 14 }}>
        <div className="stat"><div className="lbl">Total vales</div><div className="val">{money(d.summary.totalVales)}</div></div>
        <div className="stat"><div className="lbl">Total gastos</div><div className="val">{money(d.summary.totalGastos)}</div></div>
        <div className="stat"><div className="lbl">Monto alargue</div><div className="val">{money(d.summary.montoAlargue)}</div></div>
        <div className="stat"><div className="lbl">Viáticos</div><div className="val">{money(d.summary.viaticos)}</div></div>
        <div className={`stat ${d.summary.totalALiquidar >= 0 ? 'saldo-pos' : 'saldo-neg'}`}>
          <div className="lbl">Total a liquidar</div>
          <div className="val">{money(d.summary.totalALiquidar)}</div>
        </div>
      </div>
      <h3 style={{ fontSize: 13, color: 'var(--accent)' }}>Tramos incluidos ({d.tramos.length})</h3>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Salida</th><th>Origen → Destino</th><th className="num">Km alargue</th><th className="num">Total gastos</th><th className="num">Permanencia</th></tr></thead>
          <tbody>
            {d.tramos.map((t) => (
              <tr key={t.id}>
                <td>{fechaSola(t.dia_salida)}</td>
                <td>{t.origen || ''} → {t.destino || ''}</td>
                <td className="num">{t.km_alargue || 0}</td>
                <td className="num">{money(t.total_gastos)}</td>
                <td className="num">{t.permanencia || 0}</td>
              </tr>
            ))}
            {!d.tramos.length && <tr><td className="empty" colSpan={5}>Sin tramos incluidos.</td></tr>}
          </tbody>
        </table>
      </div>
      <h3 style={{ fontSize: 13, color: 'var(--accent)', marginTop: 14 }}>Vales incluidos ({d.vales.length})</h3>
      <div className="table-wrap">
        <table>
          <thead><tr><th>N° Vale</th><th>Fecha</th><th className="num">Importe</th><th>Observación</th></tr></thead>
          <tbody>
            {d.vales.map((v, i) => (
              <tr key={v.numero + '_' + i}>
                <td>{v.numero}</td>
                <td>{fechaSola(v.fecha)}</td>
                <td className="num">{money(v.importe)}</td>
                <td>{v.observacion || '—'}</td>
              </tr>
            ))}
            {!d.vales.length && <tr><td className="empty" colSpan={4}>Sin vales incluidos.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
```

- [ ] **Step 4: Verificar que compila**

```bash
cd "C:/Users/SISTEMAS/Desarrollos/web" && npm run build
```

Expected: build limpio.

- [ ] **Step 5: Verificación manual contra staging**

Siguiendo desde el estado dejado por la Task 3, Step 8:
1. Recargar la pantalla de Planilla Choferes con el mismo chofer. Verificar que la sección "Rendiciones guardadas" lista la rendición guardada, con período, total a liquidar y "guardado por" correctos.
2. Click en "Ver detalle". Verificar que el modal muestra los totales, la lista de tramos y la lista de vales incluidos, coincidiendo con lo que ya mostraba el Excel exportado para esa misma rendición.
3. Elegir un chofer sin rendiciones guardadas. Verificar el mensaje "Sin rendiciones guardadas todavía."
4. Guardar una segunda rendición (otro rango de fechas, mismo chofer) y verificar que aparecen ambas filas en la lista, ordenadas por período descendente.

- [ ] **Step 6: Commit**

```bash
cd "C:/Users/SISTEMAS/Desarrollos" && git add web/src/pages/planilla/PlanillaChoferesPage.tsx && git commit -m "$(cat <<'EOF'
feat(planilla-choferes): seccion rendiciones guardadas con detalle

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```

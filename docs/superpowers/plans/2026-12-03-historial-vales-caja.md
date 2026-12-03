# Historial de Uso de Vales de Caja Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dejar un rastro permanente de cada vez que un Vale de Caja se marca "usado" o se "libera", sin agregar ningún botón de guardado nuevo — el registro se escribe solo, dentro de las rutas del servidor que ya existen.

**Architecture:** Colección nueva `vales_caja_historial` (append-only, una fila por evento), escrita server-side en `pb_hooks/vales_caja.pb.js` justo después de que `/usar` y `/liberar` guardan el vale. En el frontend, un botón "Ver historial" por fila en la tabla de Vale de Caja abre un modal de solo lectura con esos eventos.

**Tech Stack:** PocketBase 0.28 (migraciones JS a mano, hooks JS), React + TypeScript + Vite.

## Global Constraints

- Colección `vales_caja_historial`: campos `vale` (relation → `vales_caja`, requerido), `accion` (select `usar`|`liberar`, requerido), `periodo_desde` (text, opcional, solo cuando `accion="usar"`), `periodo_hasta` (text, opcional, idem), `usuario` (text, opcional). La fecha/hora del evento es el `created` que PocketBase ya pone — no hay campo propio para eso.
- Permisos de lectura: mismo criterio que `vales_caja` tiene HOY (`@request.auth.rol = "admin" || @request.auth.modulos ~ "vale_caja" || @request.auth.modulos ~ "planilla_choferes"`). Permisos de escritura: `createRule`/`updateRule`/`deleteRule` = `null` — nadie escribe una fila vía API, solo las rutas del servidor (que usan `$app.dao()` y no pasan por las reglas de colección).
- `usuario` se deriva exactamente como `creado_por` en el hook de creación de vales (`pb_hooks/vales_caja.pb.js:26`): `auth.get("nombre") || auth.get("username") || auth.id`.
- Si guardar la fila de historial falla, la acción principal (usar/liberar, ya guardada) NO debe fallar ni devolver error — el historial es secundario.
- Fuera de alcance (no tocar en ningún task): registrar creación/eliminación de un vale, cambiar la lógica de negocio de usar/liberar, cruzar con `rendiciones_choferes`.
- Sin tests automatizados de frontend ni de pb_hooks en este proyecto (patrón ya establecido) — cada task de frontend termina con `cd web && npm run build` limpio; el task de pb_hooks termina con `node --check` (solo sintaxis, no hay PocketBase local en este entorno) + revisión manual; el task de migración termina con verificación en vivo contra una copia temporal de PocketBase.

---

### Task 1: Migración — colección `vales_caja_historial`

**Files:**
- Create: `pb_migrations/1789650000_vales_caja_historial.js`

**Interfaces:**
- Produces: colección PocketBase `vales_caja_historial` con id `valcajahist0001`, campos `vale` (relation id, requerido), `accion` (`"usar"` | `"liberar"`, requerido), `periodo_desde` (string, opcional), `periodo_hasta` (string, opcional), `usuario` (string, opcional). La relación `vale` apunta a la colección `vales_caja` (`collectionId: "valcaja0001reg"`, confirmado en `pb_migrations/1789060000_created_vales_caja.js:7`).

- [ ] **Step 1: Escribir la migración**

```javascript
/// <reference path="../pb_data/types.d.ts" />
// Historial de uso de vales de caja -- hasta ahora /api/vales-caja/:id/usar y
// /api/vales-caja/:id/liberar (pb_hooks/vales_caja.pb.js) pisaban los campos
// usado/periodo_desde/periodo_hasta del mismo registro cada vez, sin dejar
// ningun rastro de quien hizo cada paso ni cuando. Esta coleccion guarda una
// fila por cada evento, escrita automaticamente por esas mismas rutas (no
// hay boton de guardado nuevo). Ver
// docs/superpowers/specs/2026-12-03-historial-vales-caja-design.md.
// Append-only: createRule/updateRule/deleteRule = null porque solo las
// rutas del servidor (via $app.dao(), que no pasa por reglas de coleccion)
// escriben filas -- nadie puede crear/editar/borrar una fila a mano por API.
migrate((db) => {
  const dao = new Dao(db);

  dao.saveCollection(new Collection({
    "id": "valcajahist0001",
    "name": "vales_caja_historial",
    "type": "base",
    "system": false,
    "schema": [
      {
        "system": false, "id": "vch0vale0001", "name": "vale", "type": "relation",
        "required": true, "presentable": true, "unique": false,
        "options": {
          "collectionId": "valcaja0001reg", "cascadeDelete": false,
          "minSelect": null, "maxSelect": 1, "displayFields": ["numero"]
        }
      },
      {
        "system": false, "id": "vch0accion01", "name": "accion", "type": "select",
        "required": true, "presentable": true, "unique": false,
        "options": { "maxSelect": 1, "values": ["usar", "liberar"] }
      },
      {
        "system": false, "id": "vch0pdesde01", "name": "periodo_desde", "type": "text",
        "required": false, "presentable": false, "unique": false,
        "options": { "min": null, "max": null, "pattern": "" }
      },
      {
        "system": false, "id": "vch0phasta01", "name": "periodo_hasta", "type": "text",
        "required": false, "presentable": false, "unique": false,
        "options": { "min": null, "max": null, "pattern": "" }
      },
      {
        "system": false, "id": "vch0usuario1", "name": "usuario", "type": "text",
        "required": false, "presentable": false, "unique": false,
        "options": { "min": null, "max": null, "pattern": "" }
      }
    ],
    "indexes": [],
    "listRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"vale_caja\" || @request.auth.modulos ~ \"planilla_choferes\")",
    "viewRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"vale_caja\" || @request.auth.modulos ~ \"planilla_choferes\")",
    "createRule": null,
    "updateRule": null,
    "deleteRule": null,
    "options": {}
  }));

  return null;
}, (db) => {
  const dao = new Dao(db);
  try { dao.deleteCollection(dao.findCollectionByNameOrId('vales_caja_historial')); } catch (e) { /* no existía */ }
  return null;
})
```

- [ ] **Step 2: Verificar en vivo contra una copia temporal de PocketBase**

Este proyecto no tiene PocketBase local persistente. Si hay un `pocketbase.exe` cacheado de una sesión anterior, reusarlo; si no, descargarlo (misma versión que producción — revisar `go.mod` o el binario desplegado si hace falta confirmar versión exacta).

```bash
mkdir -p /tmp/pb-verif-vales-hist/pb_migrations
cp pb_migrations/*.js /tmp/pb-verif-vales-hist/pb_migrations/
cp -r pb_hooks /tmp/pb-verif-vales-hist/pb_hooks
cd /tmp/pb-verif-vales-hist
./pocketbase.exe migrate up
```

Expected: todas las migraciones corren sin error, incluyendo `1789650000_vales_caja_historial.js`.

Confirmar con sqlite3 (nunca node) que la colección y los campos quedaron bien:

```bash
python3 -I -c "
import sqlite3
con = sqlite3.connect('/tmp/pb-verif-vales-hist/pb_data/data.db')
row = con.execute(\"select id, name, listRule, viewRule, createRule, updateRule, deleteRule from _collections where name='vales_caja_historial'\").fetchone()
print(row)
"
```

Expected: una fila con `id='valcajahist0001'`, `listRule`/`viewRule` con el criterio de 3 módulos, `createRule`/`updateRule`/`deleteRule` en `None`.

- [ ] **Step 3: Commit**

```bash
git add pb_migrations/1789650000_vales_caja_historial.js
git commit -m "feat(vale-caja): coleccion vales_caja_historial

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```

---

### Task 2: `web/src/types.ts` — interfaz `ValeCajaHistorial`

**Files:**
- Modify: `web/src/types.ts` (agregar después de la interfaz `RendicionChofer`, que termina en la línea 415 al momento de escribir este plan — confirmar línea real antes de editar)

**Interfaces:**
- Consumes: `BaseRecord` (`web/src/types.ts:3-7`), `ValeCaja` (`web/src/types.ts:17`).
- Produces: `export interface ValeCajaHistorial extends BaseRecord { vale: string; accion: 'usar' | 'liberar'; periodo_desde?: string; periodo_hasta?: string; usuario?: string; expand?: { vale?: ValeCaja }; }` — usada en el Task 4 (frontend).

- [ ] **Step 1: Agregar la interfaz**

Insertar inmediatamente después del cierre de `RendicionChofer` (la línea con `}` seguida de línea en blanco, antes de cualquier interfaz siguiente):

```typescript
export interface ValeCajaHistorial extends BaseRecord {
  vale: string; // id del vale (relation a vales_caja)
  accion: 'usar' | 'liberar';
  periodo_desde?: string; // "YYYY-MM-DD" -- solo presente cuando accion="usar"
  periodo_hasta?: string;
  usuario?: string;
  expand?: { vale?: ValeCaja };
}
```

- [ ] **Step 2: Verificar que compila**

Run: `cd web && npm run build`
Expected: build limpio, sin errores de TypeScript (la interfaz nueva no es consumida todavía por ningún archivo, eso pasa en el Task 4).

- [ ] **Step 3: Commit**

```bash
git add web/src/types.ts
git commit -m "feat(vale-caja): tipo ValeCajaHistorial

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```

---

### Task 3: `pb_hooks/vales_caja.pb.js` — escribir el historial en `/usar` y `/liberar`

**Files:**
- Modify: `pb_hooks/vales_caja.pb.js:53` (dentro de la ruta `/api/vales-caja/:id/usar`) y `pb_hooks/vales_caja.pb.js:80` (dentro de la ruta `/api/vales-caja/:id/liberar`) — confirmar números de línea reales antes de editar, pueden haber cambiado.

**Interfaces:**
- Consumes: colección `vales_caja_historial` (Task 1) con campos `vale`/`accion`/`periodo_desde`/`periodo_hasta`/`usuario`. Patrón ya usado en este mismo proyecto para crear un registro nuevo dentro de un hook (no vía `onRecordBeforeCreateRequest`): `pb_hooks/fichadas.pb.js:141` (`new Record(coleccion, {...})`) y `pb_hooks/pressa.pb.js:148-154` (try/catch envolviendo todo el guardado para no bloquear la respuesta principal si falla).

- [ ] **Step 1: Agregar el guardado de historial en `/usar`**

En la ruta `/api/vales-caja/:id/usar`, el código actual termina así:

```javascript
  record.set("usado", true);
  record.set("periodo_desde", body.desde || "");
  record.set("periodo_hasta", body.hasta || "");
  dao.saveRecord(record);
  return c.json(200, { usado: true });
});
```

Insertar un bloque try/catch entre `dao.saveRecord(record);` y el `return`, quedando así:

```javascript
  record.set("usado", true);
  record.set("periodo_desde", body.desde || "");
  record.set("periodo_hasta", body.hasta || "");
  dao.saveRecord(record);
  try {
    const coleccionHistorial = dao.findCollectionByNameOrId("vales_caja_historial");
    dao.saveRecord(new Record(coleccionHistorial, {
      vale: id,
      accion: "usar",
      periodo_desde: body.desde || "",
      periodo_hasta: body.hasta || "",
      usuario: auth.get("nombre") || auth.get("username") || auth.id,
    }));
  } catch (histErr) { /* no bloqueamos la respuesta si falla el historial */ }
  return c.json(200, { usado: true });
});
```

- [ ] **Step 2: Agregar el guardado de historial en `/liberar`**

En la ruta `/api/vales-caja/:id/liberar`, el código actual termina así:

```javascript
  record.set("usado", false);
  record.set("periodo_desde", "");
  record.set("periodo_hasta", "");
  dao.saveRecord(record);
  return c.json(200, { usado: false });
});
```

Insertar el mismo tipo de bloque, con `accion: "liberar"` y sin rango:

```javascript
  record.set("usado", false);
  record.set("periodo_desde", "");
  record.set("periodo_hasta", "");
  dao.saveRecord(record);
  try {
    const coleccionHistorial = dao.findCollectionByNameOrId("vales_caja_historial");
    dao.saveRecord(new Record(coleccionHistorial, {
      vale: id,
      accion: "liberar",
      periodo_desde: "",
      periodo_hasta: "",
      usuario: auth.get("nombre") || auth.get("username") || auth.id,
    }));
  } catch (histErr) { /* no bloqueamos la respuesta si falla el historial */ }
  return c.json(200, { usado: false });
});
```

- [ ] **Step 3: Verificar sintaxis**

Run: `node --check pb_hooks/vales_caja.pb.js`
Expected: sin output (exit code 0). `routerAdd`/`$apis`/`$app`/`Record`/`Dao`/`ForbiddenError`/`NotFoundError` son globals de PocketBase que no existen en Node — este check solo valida sintaxis JS, no ejecuta el hook (no hay PocketBase local persistente en este entorno).

- [ ] **Step 4: Revisión manual**

Leer el archivo completo una vez más y confirmar:
- Los dos `try/catch` quedaron exactamente después de su `dao.saveRecord(record)` correspondiente y antes del `return c.json(...)`.
- `usuario` usa el mismo fallback exacto que `creado_por` en la línea 26 de este archivo: `auth.get("nombre") || auth.get("username") || auth.id`.
- No se tocó ninguna otra línea de las rutas (los campos que se pisan en `vales_caja`, los chequeos de permiso `tieneAcceso`, los mensajes de error) — este task es puramente aditivo.

- [ ] **Step 5: Commit**

```bash
git add pb_hooks/vales_caja.pb.js
git commit -m "feat(vale-caja): registrar historial de uso/liberacion

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```

---

### Task 4: `ValeCajaPage.tsx` — botón "Ver historial" + modal

**Files:**
- Modify: `web/src/pages/tesoreria/ValeCajaPage.tsx`

**Interfaces:**
- Consumes: `ValeCajaHistorial` (Task 2, `web/src/types.ts`), colección `vales_caja_historial` (Task 1), `fechaHora()` (`web/src/lib/format.ts:31`, ya usado en otras pantallas para mostrar fecha+hora de un `created` de PocketBase).
- No modifica `cargarHistorial()` (la función que ya existe, que trae la lista de vales — nombre que coincide con la card "Historial" que ya existe en la pantalla, NO es el historial de uso nuevo).

- [ ] **Step 1: Importar el tipo nuevo y `fechaHora`**

En `web/src/pages/tesoreria/ValeCajaPage.tsx:5`, el import actual es:

```typescript
import { isoDate, fechaSola } from '../../lib/format';
```

Cambiarlo a:

```typescript
import { isoDate, fechaSola, fechaHora } from '../../lib/format';
```

En `web/src/pages/tesoreria/ValeCajaPage.tsx:8`, el import actual es:

```typescript
import type { Chofer, ValeCaja } from '../../types';
```

Cambiarlo a:

```typescript
import type { Chofer, ValeCaja, ValeCajaHistorial } from '../../types';
```

- [ ] **Step 2: Agregar estado para el modal**

En `web/src/pages/tesoreria/ValeCajaPage.tsx:85-86`, el estado actual es:

```typescript
  const [ultimoCreado, setUltimoCreado] = useState<ValeConChofer | null>(null);
  const [paraImprimir, setParaImprimir] = useState<ValeConChofer | null>(null);
```

Agregar debajo:

```typescript
  const [ultimoCreado, setUltimoCreado] = useState<ValeConChofer | null>(null);
  const [paraImprimir, setParaImprimir] = useState<ValeConChofer | null>(null);
  const [valeHistorialAbierto, setValeHistorialAbierto] = useState<ValeConChofer | null>(null);
  const [eventosHistorial, setEventosHistorial] = useState<ValeCajaHistorial[]>([]);
  const [cargandoEventos, setCargandoEventos] = useState(false);
```

- [ ] **Step 3: Agregar la función que carga los eventos de un vale**

Agregar esta función nueva inmediatamente después de `cargarHistorial()` (que termina en `web/src/pages/tesoreria/ValeCajaPage.tsx:121`, justo antes del `useEffect` de la línea 123):

```typescript
  async function verHistorialDeUso(v: ValeConChofer) {
    setValeHistorialAbierto(v);
    setCargandoEventos(true);
    try {
      const items = await pb.collection('vales_caja_historial').getFullList<ValeCajaHistorial>({
        filter: pb.filter('vale = {:v}', { v: v.id }), sort: '-created',
      });
      setEventosHistorial(items);
    } catch (e) {
      toast('No se pudo cargar el historial de uso: ' + (e instanceof Error ? e.message : ''), 'err');
      setEventosHistorial([]);
    } finally {
      setCargandoEventos(false);
    }
  }
```

- [ ] **Step 4: Agregar el botón "Ver historial" en la tabla**

En `web/src/pages/tesoreria/ValeCajaPage.tsx:271-277`, la celda de botones actual es:

```typescript
                  <td>
                    <button className="small" onClick={() => imprimir(v)}>Reimprimir</button>
                    {' '}
                    {v.usado && <button className="small secondary" onClick={() => liberar(v.id)}>Liberar</button>}
                    {' '}
                    {isAdmin && <button className="small danger" onClick={() => eliminar(v.id, v.numero)}>Eliminar</button>}
                  </td>
```

Cambiarla a:

```typescript
                  <td>
                    <button className="small" onClick={() => imprimir(v)}>Reimprimir</button>
                    {' '}
                    {v.usado && <button className="small secondary" onClick={() => liberar(v.id)}>Liberar</button>}
                    {' '}
                    <button className="small secondary" onClick={() => verHistorialDeUso(v)}>Ver historial</button>
                    {' '}
                    {isAdmin && <button className="small danger" onClick={() => eliminar(v.id, v.numero)}>Eliminar</button>}
                  </td>
```

- [ ] **Step 5: Agregar el modal**

El archivo termina así (`web/src/pages/tesoreria/ValeCajaPage.tsx:285-293`):

```typescript
      {paraImprimir && (
        <div id="vale-imprimible">
          <CopiaVale v={paraImprimir} etiqueta="ORIGINAL" />
          <CopiaVale v={paraImprimir} etiqueta="DUPLICADO" />
        </div>
      )}
    </main>
  );
}
```

Cambiarlo a (agregando el modal antes del cierre de `</main>`):

```typescript
      {paraImprimir && (
        <div id="vale-imprimible">
          <CopiaVale v={paraImprimir} etiqueta="ORIGINAL" />
          <CopiaVale v={paraImprimir} etiqueta="DUPLICADO" />
        </div>
      )}
      {valeHistorialAbierto && (
        <div className="modal-bg" onClick={() => setValeHistorialAbierto(null)}>
          <div className="modal" style={{ maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: '0 0 10px' }}>Historial de uso — Vale N° {valeHistorialAbierto.numero}</h3>
            {cargandoEventos ? (
              <div className="hint">Cargando...</div>
            ) : eventosHistorial.length === 0 ? (
              <div className="empty">Sin uso registrado todavía.</div>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Acción</th><th>Fecha y hora</th><th>Usuario</th><th>Rango asignado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {eventosHistorial.map((ev) => (
                      <tr key={ev.id}>
                        <td>{ev.accion === 'usar' ? 'Usado' : 'Liberado'}</td>
                        <td>{fechaHora(ev.created)}</td>
                        <td>{ev.usuario || '—'}</td>
                        <td>{ev.accion === 'usar' ? `${fechaSola(ev.periodo_desde)} a ${fechaSola(ev.periodo_hasta)}` : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="row" style={{ justifyContent: 'flex-end', marginTop: 14 }}>
              <button className="secondary" onClick={() => setValeHistorialAbierto(null)}>Cerrar</button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
```

- [ ] **Step 6: Verificar que compila**

Run: `cd web && npm run build`
Expected: build limpio, sin errores de TypeScript.

- [ ] **Step 7: Verificación manual contra staging**

Requiere que Task 1 y Task 3 ya estén desplegados en staging (la migración y el hook deben existir ahí antes de poder probar esto de punta a punta):

1. Abrir Tesorería → Vale de Caja en staging.
2. Elegir un vale que todavía no esté usado, usarlo desde Liquidación → Planilla Choferes (tildarlo en una rendición) con un rango de fechas cualquiera.
3. Volver a Vale de Caja, tocar "Ver historial" en la fila de ese vale → debe aparecer una fila "Usado", con fecha/hora actual, el usuario logueado, y el rango elegido.
4. Tocar "Liberar" sobre el mismo vale.
5. Tocar "Ver historial" de nuevo → debe aparecer una segunda fila arriba, "Liberado", mismo usuario, fecha/hora más reciente, sin rango ("—").
6. Tocar "Ver historial" sobre un vale que nunca se usó → debe mostrar "Sin uso registrado todavía."

- [ ] **Step 8: Commit**

```bash
git add web/src/pages/tesoreria/ValeCajaPage.tsx
git commit -m "feat(vale-caja): boton Ver historial con modal de eventos

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```

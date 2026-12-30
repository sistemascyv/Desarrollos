# Stock de Celulares Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reemplazar la planilla Excel de stock de celulares por un módulo nuevo (PocketBase + React/TS) con una sola pantalla de carga de movimientos (entrega/devolución/reparación/perdido-robado/baja), estado de equipos y líneas calculado por el servidor, y acta de entrega imprimible.

**Architecture:** 3 colecciones nuevas de PocketBase (`celulares_equipos`, `celulares_lineas`, `celulares_movimientos`, esta última nunca se borra, se anula). Toda la lógica de negocio vive en rutas custom de `pb_hooks/celulares.pb.js` (crear/anular/firmar movimiento, alta de equipo/línea) -- las colecciones no tienen `createRule`/`updateRule`/`deleteRule` para la API REST normal, solo las rutas custom escriben vía `$app.dao()`. El frontend agrega `/rrhh/celulares` con 3 pestañas (Stock, Movimientos, Actas por firmar) más una página de acta imprimible.

**Tech Stack:** PocketBase (JSVM, `pb_hooks/`, `pb_migrations/`), React + TypeScript + Vite (`web/src/`), vitest para tests de frontend.

## Global Constraints

- Rama de trabajo: `feature/stock-celulares` (ya creada desde `production`). No tocar `production` ni `staging` directo.
- Spec aprobado: `docs/superpowers/specs/2026-12-30-stock-celulares-design.md` -- cualquier duda sobre el "por qué" de una regla está ahí.
- Patrón de permiso por módulo (igual en las 3 colecciones nuevas): `@request.auth.id != "" && (@request.auth.rol = "admin" || @request.auth.modulos ~ "celulares")` para `listRule`/`viewRule`. `createRule`/`updateRule`/`deleteRule` = `null` en las 3 -- solo escriben las rutas custom de `pb_hooks/celulares.pb.js` vía `$app.dao()`, nunca la API REST directa.
- `persona` en `celulares_movimientos` es una relación a **`fichadas_legajos`** (no a `choferes`) -- así entran choferes y administrativos por igual.
- `usuario` en `celulares_movimientos` es **texto** (nombre de quien cargó), **no** una relación -- mismo patrón que `vales_caja_historial.usuario`.
- IMEI: exactamente 15 dígitos, validado con el algoritmo de Luhn completo sobre los 15 dígitos (el dígito verificador ya está incluido en esa validación, no se calcula aparte).
- `celulares_movimientos` nunca se borra: se anula (`anulado = true`) y se recalcula el estado del equipo/línea afectados.
- El acta de entrega es una página HTML que se **auto-imprime al cargar** (sin botón manual), mismo patrón que `web/src/pages/tarifas/CotizacionImprimirPage.tsx`.
- Convención de `pb_hooks/`: cada `routerAdd` es autocontenido -- nada de funciones compartidas arriba del archivo entre distintos `routerAdd` (se duplica lo que haga falta).
- No hay test runner para `pb_hooks/` (JSVM de PocketBase): la verificación ahí es `node --check <archivo>` más verificación manual documentada como pendiente.
- El frontend sí tiene test runner real: cada tarea de frontend debe terminar con `npx tsc -b`, `npm run lint` y `npm run test -- --run` limpios (corridos desde `web/`).
- `HomePage.tsx` y el menú lateral (`AppLayout.tsx`) arman sus accesos automáticamente a partir de `MODULES` en `web/src/types.ts` -- no hace falta tocarlos a mano.

---

## File Structure

- `pb_migrations/1789840000_created_celulares.js` -- las 3 colecciones nuevas + permiso extendido en `fichadas_legajos`.
- `pb_hooks/celulares.pb.js` -- toda la lógica de negocio (alta de equipo, alta de línea, cambio de estado manual de línea, crear movimiento, anular movimiento, firmar acta).
- `web/src/types.ts` -- entrada nueva en `MODULES` + interfaces `CelularEquipo`, `CelularLinea`, `CelularMovimiento`.
- `web/src/pages/celulares/CelularesPage.tsx` -- esqueleto de pestañas.
- `web/src/pages/celulares/StockTab.tsx` -- listado de equipos y líneas.
- `web/src/pages/celulares/MovimientosTab.tsx` -- formulario único de carga + historial + anular.
- `web/src/pages/celulares/ActasTab.tsx` -- actas pendientes de firmar.
- `web/src/pages/celulares/ActaEntregaPage.tsx` -- acta imprimible.
- `web/src/App.tsx` -- rutas nuevas.
- `pb_migrations/1789850000_seed_celulares.js` -- carga inicial (Task 7, condicionada al export del usuario).

---

### Task 1: Migraciones de colecciones + permisos + tipos de frontend

**Files:**
- Create: `pb_migrations/1789840000_created_celulares.js`
- Modify: `web/src/types.ts`

**Interfaces:**
- Produces: colecciones `celulares_equipos` (id `celequipos0001`), `celulares_lineas` (id `cellineas0001`), `celulares_movimientos` (id `celmovimien001`), con los campos exactos que usan las Tasks 2-6. Tipos TS `CelularEquipo`, `CelularLinea`, `CelularMovimiento`.

- [ ] **Step 1: Escribir la migración**

```js
/// <reference path="../pb_data/types.d.ts" />
// Stock de Celulares: reemplaza la planilla de Excel que controla entrega
// de celulares a choferes y administrativos, lineas de Claro e IMEIs. Ver
// docs/superpowers/specs/2026-12-30-stock-celulares-design.md.
//
// estado de celulares_equipos/celulares_lineas NO se edita a mano (salvo
// alarma/suspendida/baja de linea, que son estados manuales) -- lo
// recalcula pb_hooks/celulares.pb.js a partir del ultimo movimiento no
// anulado, mismo patron que choferes.activo <-> fichadas_legajos.estado.
// Por eso create/update/delete de las 3 colecciones quedan en null: solo
// escribe el servidor via $app.dao() desde las rutas custom, nunca la API
// REST directa (mismo patron que cuadro_tarifario/cuadro_tarifario_minimos).
//
// "usuario" en celulares_movimientos es texto (nombre), no relacion a
// "usuarios" -- mismo patron que vales_caja_historial.usuario.
migrate((db) => {
  const dao = new Dao(db);

  const equipos = new Collection({
    "id": "celequipos0001",
    "name": "celulares_equipos",
    "type": "base",
    "system": false,
    "schema": [
      { "system": false, "id": "ceq0codigo01", "name": "codigo", "type": "text", "required": true, "presentable": true, "unique": true, "options": { "min": null, "max": null, "pattern": "" } },
      { "system": false, "id": "ceq0marca001", "name": "marca_modelo", "type": "text", "required": true, "presentable": true, "unique": false, "options": { "min": null, "max": null, "pattern": "" } },
      { "system": false, "id": "ceq0imei0001", "name": "imei", "type": "text", "required": true, "presentable": true, "unique": true, "options": { "min": 15, "max": 15, "pattern": "^[0-9]{15}$" } },
      { "system": false, "id": "ceq0numser01", "name": "numero_serie", "type": "text", "required": false, "presentable": false, "unique": false, "options": { "min": null, "max": null, "pattern": "" } },
      { "system": false, "id": "ceq0condic01", "name": "condicion", "type": "select", "required": true, "presentable": false, "unique": false, "options": { "maxSelect": 1, "values": ["nuevo", "usado"] } },
      { "system": false, "id": "ceq0fecalt01", "name": "fecha_alta", "type": "text", "required": true, "presentable": false, "unique": false, "options": { "min": null, "max": null, "pattern": "" } },
      { "system": false, "id": "ceq0estado01", "name": "estado", "type": "select", "required": true, "presentable": true, "unique": false, "options": { "maxSelect": 1, "values": ["disponible", "entregado", "en_reparacion", "perdido_robado", "baja"] } }
    ],
    "indexes": [],
    "listRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"celulares\")",
    "viewRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"celulares\")",
    "createRule": null,
    "updateRule": null,
    "deleteRule": null,
    "options": {}
  });
  dao.saveCollection(equipos);

  const lineas = new Collection({
    "id": "cellineas0001",
    "name": "celulares_lineas",
    "type": "base",
    "system": false,
    "schema": [
      { "system": false, "id": "cln0numero01", "name": "numero", "type": "text", "required": true, "presentable": true, "unique": true, "options": { "min": null, "max": null, "pattern": "" } },
      { "system": false, "id": "cln0sim00001", "name": "sim", "type": "text", "required": false, "presentable": false, "unique": false, "options": { "min": null, "max": null, "pattern": "" } },
      { "system": false, "id": "cln0abono001", "name": "abono", "type": "text", "required": false, "presentable": false, "unique": false, "options": { "min": null, "max": null, "pattern": "" } },
      { "system": false, "id": "cln0estado01", "name": "estado", "type": "select", "required": true, "presentable": true, "unique": false, "options": { "maxSelect": 1, "values": ["en_uso", "libre", "alarma", "suspendida", "baja"] } }
    ],
    "indexes": [],
    "listRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"celulares\")",
    "viewRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"celulares\")",
    "createRule": null,
    "updateRule": null,
    "deleteRule": null,
    "options": {}
  });
  dao.saveCollection(lineas);

  const movimientos = new Collection({
    "id": "celmovimien001",
    "name": "celulares_movimientos",
    "type": "base",
    "system": false,
    "schema": [
      { "system": false, "id": "cmv0fecha001", "name": "fecha", "type": "text", "required": true, "presentable": true, "unique": false, "options": { "min": null, "max": null, "pattern": "" } },
      { "system": false, "id": "cmv0tipo0001", "name": "tipo", "type": "select", "required": true, "presentable": true, "unique": false, "options": { "maxSelect": 1, "values": ["entrega", "devolucion", "reparacion", "vuelta_reparacion", "perdido_robado", "baja"] } },
      { "system": false, "id": "cmv0equipo01", "name": "equipo", "type": "relation", "required": true, "presentable": false, "unique": false, "options": { "collectionId": "celequipos0001", "cascadeDelete": false, "minSelect": null, "maxSelect": 1, "displayFields": ["codigo"] } },
      { "system": false, "id": "cmv0person01", "name": "persona", "type": "relation", "required": false, "presentable": false, "unique": false, "options": { "collectionId": dao.findCollectionByNameOrId("fichadas_legajos").id, "cascadeDelete": false, "minSelect": null, "maxSelect": 1, "displayFields": ["nombre"] } },
      { "system": false, "id": "cmv0linea001", "name": "linea", "type": "relation", "required": false, "presentable": false, "unique": false, "options": { "collectionId": "cellineas0001", "cascadeDelete": false, "minSelect": null, "maxSelect": 1, "displayFields": ["numero"] } },
      { "system": false, "id": "cmv0equipan01", "name": "equipo_anterior", "type": "relation", "required": false, "presentable": false, "unique": false, "options": { "collectionId": "celequipos0001", "cascadeDelete": false, "minSelect": null, "maxSelect": 1, "displayFields": ["codigo"] } },
      { "system": false, "id": "cmv0costo001", "name": "costo", "type": "number", "required": false, "presentable": false, "unique": false, "options": { "min": 0, "max": null, "noDecimal": false } },
      { "system": false, "id": "cmv0taller01", "name": "taller", "type": "text", "required": false, "presentable": false, "unique": false, "options": { "min": null, "max": null, "pattern": "" } },
      { "system": false, "id": "cmv0accesor01", "name": "accesorios", "type": "text", "required": false, "presentable": false, "unique": false, "options": { "min": null, "max": null, "pattern": "" } },
      { "system": false, "id": "cmv0actafir01", "name": "acta_firmada", "type": "bool", "required": false, "presentable": true, "unique": false, "options": {} },
      { "system": false, "id": "cmv0observa01", "name": "observaciones", "type": "text", "required": false, "presentable": false, "unique": false, "options": { "min": null, "max": null, "pattern": "" } },
      { "system": false, "id": "cmv0anulado01", "name": "anulado", "type": "bool", "required": false, "presentable": true, "unique": false, "options": {} },
      { "system": false, "id": "cmv0usuario01", "name": "usuario", "type": "text", "required": false, "presentable": false, "unique": false, "options": { "min": null, "max": null, "pattern": "" } }
    ],
    "indexes": [],
    "listRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"celulares\")",
    "viewRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"celulares\")",
    "createRule": null,
    "updateRule": null,
    "deleteRule": null,
    "options": {}
  });
  dao.saveCollection(movimientos);

  // --- Sumar "celulares" a los modulos que pueden leer fichadas_legajos ---
  const legajos = dao.findCollectionByNameOrId("fichadas_legajos");
  const reglaLegajosConCelulares = '@request.auth.id != "" && (@request.auth.rol = "admin" || @request.auth.modulos ~ "fichadas" || @request.auth.modulos ~ "reportes" || @request.auth.modulos ~ "vacaciones" || @request.auth.modulos ~ "personal" || @request.auth.modulos ~ "sueldos" || @request.auth.modulos ~ "celulares")';
  legajos.listRule = reglaLegajosConCelulares;
  legajos.viewRule = reglaLegajosConCelulares;
  dao.saveCollection(legajos);

  return null;
}, (db) => {
  const dao = new Dao(db);

  const legajos = dao.findCollectionByNameOrId("fichadas_legajos");
  const reglaLegajosOriginal = '@request.auth.id != "" && (@request.auth.rol = "admin" || @request.auth.modulos ~ "fichadas" || @request.auth.modulos ~ "reportes" || @request.auth.modulos ~ "vacaciones" || @request.auth.modulos ~ "personal" || @request.auth.modulos ~ "sueldos")';
  legajos.listRule = reglaLegajosOriginal;
  legajos.viewRule = reglaLegajosOriginal;
  dao.saveCollection(legajos);

  dao.deleteCollection(dao.findCollectionByNameOrId("celmovimien001"));
  dao.deleteCollection(dao.findCollectionByNameOrId("cellineas0001"));
  dao.deleteCollection(dao.findCollectionByNameOrId("celequipos0001"));
  return null;
})
```

- [ ] **Step 2: Verificar sintaxis**

Run: `node --check pb_migrations/1789840000_created_celulares.js`
Expected: sin salida (sintaxis válida).

- [ ] **Step 3: Agregar el módulo y los tipos en el frontend**

En `web/src/types.ts`, agregar al array `MODULES` (después de la entrada `reportes`, dentro del grupo `RRHH`):

```ts
  { id: 'celulares', label: 'Stock de Celulares', group: 'RRHH', path: 'rrhh/celulares' },
```

Y agregar estas 3 interfaces nuevas (después de `export interface Chofer ... }`, cerca de las demás interfaces de registros):

```ts
export interface CelularEquipo extends BaseRecord {
  codigo: string;
  marca_modelo: string;
  imei: string;
  numero_serie?: string;
  condicion: 'nuevo' | 'usado';
  fecha_alta: string; // "YYYY-MM-DD"
  estado: 'disponible' | 'entregado' | 'en_reparacion' | 'perdido_robado' | 'baja';
}

export interface CelularLinea extends BaseRecord {
  numero: string;
  sim?: string;
  abono?: string;
  estado: 'en_uso' | 'libre' | 'alarma' | 'suspendida' | 'baja';
}

export interface CelularMovimiento extends BaseRecord {
  fecha: string; // "YYYY-MM-DD"
  tipo: 'entrega' | 'devolucion' | 'reparacion' | 'vuelta_reparacion' | 'perdido_robado' | 'baja';
  equipo: string;
  persona?: string;
  linea?: string;
  equipo_anterior?: string;
  costo?: number;
  taller?: string;
  accesorios?: string;
  acta_firmada?: boolean;
  observaciones?: string;
  anulado?: boolean;
  usuario?: string;
  expand?: {
    equipo?: CelularEquipo;
    persona?: FichadasLegajo;
    linea?: CelularLinea;
    equipo_anterior?: CelularEquipo;
  };
}
```

- [ ] **Step 4: Verificar el frontend**

Run (desde `web/`): `npx tsc -b && npm run lint && npm run test -- --run`
Expected: typecheck y lint limpios, 57/57 tests (o los que haya en ese momento) pasando -- esta tarea no agrega tests nuevos, solo tipos y config.

- [ ] **Step 5: Commit**

```bash
git add pb_migrations/1789840000_created_celulares.js web/src/types.ts
git commit -m "feat: colecciones y permisos del modulo Stock de Celulares"
```

---

### Task 2: `pb_hooks/celulares.pb.js` — alta de equipo y de línea

**Files:**
- Create: `pb_hooks/celulares.pb.js`

**Interfaces:**
- Consumes: colecciones `celulares_equipos`/`celulares_lineas` de Task 1.
- Produces: `POST /api/celulares/equipos` (body `{codigo, marca_modelo, imei, numero_serie, condicion, fecha_alta}` → `{id, codigo}`), `POST /api/celulares/lineas` (body `{numero, sim, abono, estado?}` → `{id, numero}`), `POST /api/celulares/lineas/:id/estado` (body `{estado}` → `{id, estado}`). Todas requieren el módulo `celulares` (o rol admin).

- [ ] **Step 1: Escribir el archivo**

```js
/// <reference path="../pb_data/types.d.ts" />
// Stock de Celulares: toda la logica de negocio vive en estas rutas, no en
// el frontend ni en reglas de coleccion (celulares_equipos/celulares_lineas/
// celulares_movimientos tienen create/update/delete en null a proposito).
// Cada routerAdd es autocontenido (sin funciones compartidas arriba del
// archivo), mismo criterio que el resto de pb_hooks/.
routerAdd("POST", "/api/celulares/equipos", (c) => {
  function esImeiValido(imei) {
    if (!/^[0-9]{15}$/.test(imei)) return false;
    let suma = 0;
    for (let i = 0; i < imei.length; i++) {
      let digito = parseInt(imei[i], 10);
      const posicionDesdeDerecha = imei.length - i;
      if (posicionDesdeDerecha % 2 === 0) {
        digito *= 2;
        if (digito > 9) digito -= 9;
      }
      suma += digito;
    }
    return suma % 10 === 0;
  }

  const info = $apis.requestInfo(c);
  const auth = info.authRecord;
  const tieneAcceso = require(`${__hooks}/_lib_modulos.js`).tieneModulo(auth, ["celulares"]);
  if (!tieneAcceso) {
    throw new ForbiddenError("No tenés permiso para esto.");
  }

  const body = info.data || {};
  const codigo = (body.codigo || "").trim();
  const marcaModelo = (body.marca_modelo || "").trim();
  const imei = (body.imei || "").trim();
  const numeroSerie = (body.numero_serie || "").trim();
  const condicion = body.condicion;
  const fechaAlta = body.fecha_alta || "";

  if (!codigo || !marcaModelo || !imei || !fechaAlta) {
    return c.json(400, { message: "Faltan datos obligatorios (código, marca/modelo, IMEI o fecha de alta)." });
  }
  if (condicion !== "nuevo" && condicion !== "usado") {
    return c.json(400, { message: "La condición debe ser 'nuevo' o 'usado'." });
  }
  if (!esImeiValido(imei)) {
    return c.json(400, { message: "El IMEI debe tener 15 dígitos y un dígito verificador válido." });
  }

  const dao = $app.dao();
  try {
    dao.findFirstRecordByFilter("celulares_equipos", "codigo = {:c}", { c: codigo });
    return c.json(400, { message: `Ya existe un equipo con el código ${codigo}.` });
  } catch (e) { /* no existe, sigue */ }
  try {
    dao.findFirstRecordByFilter("celulares_equipos", "imei = {:i}", { i: imei });
    return c.json(400, { message: `Ya existe un equipo con el IMEI ${imei}.` });
  } catch (e) { /* no existe, sigue */ }

  const coleccion = dao.findCollectionByNameOrId("celulares_equipos");
  const registro = new Record(coleccion, {
    codigo: codigo,
    marca_modelo: marcaModelo,
    imei: imei,
    numero_serie: numeroSerie,
    condicion: condicion,
    fecha_alta: fechaAlta,
    estado: "disponible",
  });
  dao.saveRecord(registro);
  return c.json(200, { id: registro.id, codigo: codigo });
});

routerAdd("POST", "/api/celulares/lineas", (c) => {
  const info = $apis.requestInfo(c);
  const auth = info.authRecord;
  const tieneAcceso = require(`${__hooks}/_lib_modulos.js`).tieneModulo(auth, ["celulares"]);
  if (!tieneAcceso) {
    throw new ForbiddenError("No tenés permiso para esto.");
  }

  const body = info.data || {};
  const numero = (body.numero || "").trim();
  const sim = (body.sim || "").trim();
  const abono = (body.abono || "").trim();
  const estado = body.estado || "libre";
  const ESTADOS_INICIALES_VALIDOS = ["libre", "alarma", "suspendida", "baja"];

  if (!numero) {
    return c.json(400, { message: "Falta el número de línea." });
  }
  if (ESTADOS_INICIALES_VALIDOS.indexOf(estado) === -1) {
    return c.json(400, { message: "El estado inicial de una línea debe ser libre, alarma, suspendida o baja." });
  }

  const dao = $app.dao();
  try {
    dao.findFirstRecordByFilter("celulares_lineas", "numero = {:n}", { n: numero });
    return c.json(400, { message: `Ya existe una línea con el número ${numero}.` });
  } catch (e) { /* no existe, sigue */ }

  const coleccion = dao.findCollectionByNameOrId("celulares_lineas");
  const registro = new Record(coleccion, { numero: numero, sim: sim, abono: abono, estado: estado });
  dao.saveRecord(registro);
  return c.json(200, { id: registro.id, numero: numero });
});

routerAdd("POST", "/api/celulares/lineas/:id/estado", (c) => {
  const info = $apis.requestInfo(c);
  const auth = info.authRecord;
  const tieneAcceso = require(`${__hooks}/_lib_modulos.js`).tieneModulo(auth, ["celulares"]);
  if (!tieneAcceso) {
    throw new ForbiddenError("No tenés permiso para esto.");
  }

  const ESTADOS_MANUALES_VALIDOS = ["libre", "alarma", "suspendida", "baja"];
  const info2 = $apis.requestInfo(c);
  const body = info2.data || {};
  const nuevoEstado = body.estado;
  if (ESTADOS_MANUALES_VALIDOS.indexOf(nuevoEstado) === -1) {
    return c.json(400, { message: "Estado inválido: solo se puede poner a mano libre, alarma, suspendida o baja (en_uso lo pone el sistema al entregar un equipo)." });
  }

  const dao = $app.dao();
  const id = c.pathParam("id");
  let registro;
  try {
    registro = dao.findRecordById("celulares_lineas", id);
  } catch (e) {
    throw new NotFoundError("Línea no encontrada.");
  }
  if (registro.get("estado") === "en_uso") {
    return c.json(400, { message: "Esta línea está asignada a un equipo entregado: hay que devolver o dar de baja ese equipo antes de cambiarle el estado a mano." });
  }

  registro.set("estado", nuevoEstado);
  dao.saveRecord(registro);
  return c.json(200, { id: registro.id, estado: nuevoEstado });
});
```

- [ ] **Step 2: Verificar sintaxis**

Run: `node --check pb_hooks/celulares.pb.js`
Expected: sin salida.

- [ ] **Step 3: Documentar verificación manual pendiente**

Agregar al final del archivo, como comentario, la lista de lo que hay que probar a mano una vez desplegado en test (no hay servidor PocketBase local para probarlo ahora):
```js
// Verificación manual pendiente en test:
// - POST /api/celulares/equipos con un IMEI inválido (14 dígitos, o dígito
//   verificador incorrecto) debe devolver 400.
// - Alta de equipo con código o IMEI repetido debe devolver 400 con el
//   mensaje de "ya existe".
// - Alta de línea con numero repetido debe devolver 400.
// - POST /api/celulares/lineas/:id/estado sobre una línea en_uso debe
//   rechazarse con 400.
```

- [ ] **Step 4: Commit**

```bash
git add pb_hooks/celulares.pb.js
git commit -m "feat: alta de equipos y lineas del modulo Stock de Celulares"
```

---

### Task 3: `pb_hooks/celulares.pb.js` — crear/anular/firmar movimiento

**Files:**
- Modify: `pb_hooks/celulares.pb.js` (agregar 3 `routerAdd` nuevos al final del archivo)

**Interfaces:**
- Consumes: `celulares_equipos`, `celulares_lineas`, `celulares_movimientos` de Task 1.
- Produces: `POST /api/celulares/movimientos` (body `{tipo, fecha, equipo, persona?, linea?, equipo_anterior?, costo?, taller?, accesorios?, observaciones?}` → `{id}`), `POST /api/celulares/movimientos/:id/anular` (→ `{id, anulado:true}`), `POST /api/celulares/movimientos/:id/firmar` (→ `{id, acta_firmada:true}`). Estos son los que consume `MovimientosTab.tsx` (Task 5) y `ActasTab.tsx` (Task 6).

- [ ] **Step 1: Agregar las 3 rutas al final de `pb_hooks/celulares.pb.js`**

```js
routerAdd("POST", "/api/celulares/movimientos", (c) => {
  function recalcularEstadoEquipo(dao, equipoId) {
    const movs = dao.findRecordsByFilter("celulares_movimientos", "equipo = {:e} && anulado = false", "-fecha,-created", 1, 0, { e: equipoId });
    const equipo = dao.findRecordById("celulares_equipos", equipoId);
    const ESTADO_POR_TIPO = { entrega: "entregado", devolucion: "disponible", reparacion: "en_reparacion", vuelta_reparacion: "disponible", perdido_robado: "perdido_robado", baja: "baja" };
    equipo.set("estado", movs.length ? (ESTADO_POR_TIPO[movs[0].get("tipo")] || "disponible") : "disponible");
    dao.saveRecord(equipo);
  }
  function recalcularEstadoLinea(dao, lineaId) {
    if (!lineaId) return;
    const movs = dao.findRecordsByFilter("celulares_movimientos", "linea = {:l} && anulado = false && (tipo = 'entrega' || tipo = 'devolucion')", "-fecha,-created", 1, 0, { l: lineaId });
    if (movs.length === 0) return;
    const linea = dao.findRecordById("celulares_lineas", lineaId);
    linea.set("estado", movs[0].get("tipo") === "entrega" ? "en_uso" : "libre");
    dao.saveRecord(linea);
  }

  const info = $apis.requestInfo(c);
  const auth = info.authRecord;
  const tieneAcceso = require(`${__hooks}/_lib_modulos.js`).tieneModulo(auth, ["celulares"]);
  if (!tieneAcceso) {
    throw new ForbiddenError("No tenés permiso para esto.");
  }

  const body = info.data || {};
  const tipo = body.tipo;
  const equipoId = body.equipo;
  const TIPOS_VALIDOS = ["entrega", "devolucion", "reparacion", "vuelta_reparacion", "perdido_robado", "baja"];
  if (TIPOS_VALIDOS.indexOf(tipo) === -1) {
    return c.json(400, { message: "Tipo de movimiento inválido." });
  }
  if (!equipoId) {
    return c.json(400, { message: "Falta el equipo." });
  }
  if (tipo === "entrega" && !body.persona) {
    return c.json(400, { message: "Una entrega necesita una persona." });
  }
  if (body.equipo_anterior && tipo !== "entrega") {
    return c.json(400, { message: "Solo una entrega puede marcar un equipo anterior como devuelto." });
  }

  const dao = $app.dao();
  let equipo;
  try {
    equipo = dao.findRecordById("celulares_equipos", equipoId);
  } catch (e) {
    throw new NotFoundError("Equipo no encontrado.");
  }
  const estadoActual = equipo.get("estado");

  const ESTADOS_REQUERIDOS = {
    entrega: ["disponible"],
    reparacion: ["disponible", "entregado"],
    baja: ["disponible", "entregado", "en_reparacion"],
    vuelta_reparacion: ["en_reparacion"],
    devolucion: ["entregado"],
    perdido_robado: ["entregado"],
  };
  if (ESTADOS_REQUERIDOS[tipo].indexOf(estadoActual) === -1) {
    return c.json(400, { message: `No se puede registrar "${tipo}" para un equipo en estado "${estadoActual}".` });
  }

  if (body.linea) {
    let linea;
    try {
      linea = dao.findRecordById("celulares_lineas", body.linea);
    } catch (e) {
      throw new NotFoundError("Línea no encontrada.");
    }
    if (tipo === "entrega" && linea.get("estado") !== "libre") {
      return c.json(400, { message: `La línea ${linea.get("numero")} no está libre (estado actual: ${linea.get("estado")}).` });
    }
  }

  let equipoAnterior = null;
  if (body.equipo_anterior) {
    try {
      equipoAnterior = dao.findRecordById("celulares_equipos", body.equipo_anterior);
    } catch (e) {
      throw new NotFoundError("Equipo anterior no encontrado.");
    }
    if (equipoAnterior.get("estado") !== "entregado") {
      return c.json(400, { message: "El equipo anterior marcado como devuelto no está entregado actualmente." });
    }
  }

  let movimientoId;
  dao.runInTransaction((txDao) => {
    const coleccion = txDao.findCollectionByNameOrId("celulares_movimientos");
    const nombreUsuario = auth.get("nombre") || auth.get("username") || auth.id;
    const movimiento = new Record(coleccion, {
      fecha: body.fecha || "",
      tipo: tipo,
      equipo: equipoId,
      persona: body.persona || "",
      linea: body.linea || "",
      equipo_anterior: body.equipo_anterior || "",
      costo: tipo === "reparacion" ? (Number(body.costo) || 0) : null,
      taller: tipo === "reparacion" ? (body.taller || "") : "",
      accesorios: body.accesorios || "",
      acta_firmada: false,
      observaciones: body.observaciones || "",
      anulado: false,
      usuario: nombreUsuario,
    });
    txDao.saveRecord(movimiento);
    movimientoId = movimiento.id;

    recalcularEstadoEquipo(txDao, equipoId);
    if (body.linea) recalcularEstadoLinea(txDao, body.linea);

    // Entrega que retira un equipo anterior: se registra como un movimiento
    // de devolucion aparte (acta_firmada=true porque no requiere firma
    // propia) -- asi el estado del equipo anterior sigue derivandose SOLO
    // de sus propios movimientos, sin excepciones al invariante.
    if (equipoAnterior) {
      const movimientoDevolucion = new Record(coleccion, {
        fecha: body.fecha || "",
        tipo: "devolucion",
        equipo: equipoAnterior.id,
        persona: body.persona || "",
        linea: "",
        equipo_anterior: "",
        costo: null,
        taller: "",
        accesorios: "",
        acta_firmada: true,
        observaciones: `Devuelto al recibir ${equipo.get("codigo")}.`,
        anulado: false,
        usuario: nombreUsuario,
      });
      txDao.saveRecord(movimientoDevolucion);
      recalcularEstadoEquipo(txDao, equipoAnterior.id);
    }
    return null;
  });

  return c.json(200, { id: movimientoId });
});

routerAdd("POST", "/api/celulares/movimientos/:id/anular", (c) => {
  function recalcularEstadoEquipo(dao, equipoId) {
    const movs = dao.findRecordsByFilter("celulares_movimientos", "equipo = {:e} && anulado = false", "-fecha,-created", 1, 0, { e: equipoId });
    const equipo = dao.findRecordById("celulares_equipos", equipoId);
    const ESTADO_POR_TIPO = { entrega: "entregado", devolucion: "disponible", reparacion: "en_reparacion", vuelta_reparacion: "disponible", perdido_robado: "perdido_robado", baja: "baja" };
    equipo.set("estado", movs.length ? (ESTADO_POR_TIPO[movs[0].get("tipo")] || "disponible") : "disponible");
    dao.saveRecord(equipo);
  }
  function recalcularEstadoLinea(dao, lineaId) {
    if (!lineaId) return;
    const movs = dao.findRecordsByFilter("celulares_movimientos", "linea = {:l} && anulado = false && (tipo = 'entrega' || tipo = 'devolucion')", "-fecha,-created", 1, 0, { l: lineaId });
    if (movs.length === 0) return;
    const linea = dao.findRecordById("celulares_lineas", lineaId);
    linea.set("estado", movs[0].get("tipo") === "entrega" ? "en_uso" : "libre");
    dao.saveRecord(linea);
  }

  const info = $apis.requestInfo(c);
  const auth = info.authRecord;
  const tieneAcceso = require(`${__hooks}/_lib_modulos.js`).tieneModulo(auth, ["celulares"]);
  if (!tieneAcceso) {
    throw new ForbiddenError("No tenés permiso para esto.");
  }

  const dao = $app.dao();
  const id = c.pathParam("id");
  let movimiento;
  try {
    movimiento = dao.findRecordById("celulares_movimientos", id);
  } catch (e) {
    throw new NotFoundError("Movimiento no encontrado.");
  }
  if (movimiento.get("anulado")) {
    return c.json(400, { message: "Este movimiento ya está anulado." });
  }

  dao.runInTransaction((txDao) => {
    movimiento.set("anulado", true);
    txDao.saveRecord(movimiento);
    recalcularEstadoEquipo(txDao, movimiento.get("equipo"));
    if (movimiento.get("linea")) recalcularEstadoLinea(txDao, movimiento.get("linea"));
    return null;
  });

  return c.json(200, { id: movimiento.id, anulado: true });
});

routerAdd("POST", "/api/celulares/movimientos/:id/firmar", (c) => {
  const info = $apis.requestInfo(c);
  const auth = info.authRecord;
  const tieneAcceso = require(`${__hooks}/_lib_modulos.js`).tieneModulo(auth, ["celulares"]);
  if (!tieneAcceso) {
    throw new ForbiddenError("No tenés permiso para esto.");
  }

  const dao = $app.dao();
  const id = c.pathParam("id");
  let movimiento;
  try {
    movimiento = dao.findRecordById("celulares_movimientos", id);
  } catch (e) {
    throw new NotFoundError("Movimiento no encontrado.");
  }
  if (movimiento.get("tipo") !== "entrega") {
    return c.json(400, { message: "Solo las entregas tienen acta para firmar." });
  }
  movimiento.set("acta_firmada", true);
  dao.saveRecord(movimiento);
  return c.json(200, { id: movimiento.id, acta_firmada: true });
});
```

- [ ] **Step 2: Verificar sintaxis**

Run: `node --check pb_hooks/celulares.pb.js`
Expected: sin salida.

- [ ] **Step 3: Actualizar el comentario de verificación manual pendiente**

Agregar a la lista del final del archivo (la que escribió Task 2):
```js
// - Entregar un equipo que no está "disponible" debe devolver 400.
// - Entregar con una línea que no está "libre" debe devolver 400.
// - Entrega con equipo_anterior: debe quedar un movimiento de devolucion
//   aparte para ese equipo, y su estado debe pasar a "disponible".
// - Anular una entrega debe devolver el equipo (y su línea, si tenía) al
//   estado anterior real, no siempre a "disponible" (probar con una unidad
//   que tuvo 2 entregas y se anula la segunda -- debe volver a "entregado").
// - Firmar un acta de un movimiento que no es "entrega" debe devolver 400.
```

- [ ] **Step 4: Commit**

```bash
git add pb_hooks/celulares.pb.js
git commit -m "feat: crear, anular y firmar movimientos del modulo Stock de Celulares"
```

---

### Task 4: Frontend — esqueleto de pestañas + pestaña Stock

**Files:**
- Create: `web/src/pages/celulares/CelularesPage.tsx`
- Create: `web/src/pages/celulares/StockTab.tsx`
- Modify: `web/src/App.tsx`

**Interfaces:**
- Consumes: `CelularEquipo`, `CelularLinea`, `FichadasLegajo` (Task 1), `celulares_equipos`/`celulares_lineas`/`celulares_movimientos` vía `pb.collection(...).getFullList(...)`.
- Produces: ruta `/rrhh/celulares/:tab` con `tab` ∈ `{stock, movimientos, actas}` (las pestañas `movimientos`/`actas` las agregan las Tasks 5 y 6, pero el esqueleto ya las referencia).

- [ ] **Step 1: Crear `StockTab.tsx`**

```tsx
import { useEffect, useState } from 'react';
import { pb } from '../../lib/pb';
import { useToast } from '../../lib/ToastContext';
import type { CelularEquipo, CelularLinea, CelularMovimiento } from '../../types';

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

export function StockTab() {
  const toast = useToast();
  const [equipos, setEquipos] = useState<CelularEquipo[]>([]);
  const [lineas, setLineas] = useState<CelularLinea[]>([]);
  const [personaPorEquipo, setPersonaPorEquipo] = useState<Record<string, string>>({});
  const [busqueda, setBusqueda] = useState('');

  useEffect(() => { cargar(); }, []);

  async function cargar() {
    try {
      const [eq, ln, movs] = await Promise.all([
        pb.collection('celulares_equipos').getFullList<CelularEquipo>({ sort: 'codigo' }),
        pb.collection('celulares_lineas').getFullList<CelularLinea>({ sort: 'numero' }),
        pb.collection('celulares_movimientos').getFullList<CelularMovimiento>({
          filter: "tipo = 'entrega' && anulado = false",
          sort: '-fecha,-created',
          expand: 'persona',
        }),
      ]);
      setEquipos(eq);
      setLineas(ln);
      const mapa: Record<string, string> = {};
      movs.forEach((m) => {
        if (!mapa[m.equipo]) mapa[m.equipo] = m.expand?.persona?.nombre || '—';
      });
      setPersonaPorEquipo(mapa);
    } catch (e) {
      toast('No se pudo cargar el stock: ' + (e instanceof Error ? e.message : ''), 'err');
    }
  }

  const filtro = busqueda.trim().toLowerCase();
  const equiposFiltrados = equipos.filter((e) =>
    !filtro || e.codigo.toLowerCase().includes(filtro) || e.imei.includes(filtro) ||
    e.marca_modelo.toLowerCase().includes(filtro) || (personaPorEquipo[e.id] || '').toLowerCase().includes(filtro)
  );

  return (
    <div className="card">
      <input
        type="text"
        placeholder="Buscar por código, IMEI, modelo o persona…"
        value={busqueda}
        onChange={(e) => setBusqueda(e.target.value)}
        style={{ width: 320 }}
      />
      <table style={{ marginTop: 12 }}>
        <thead>
          <tr><th>Código</th><th>Marca/Modelo</th><th>IMEI</th><th>Condición</th><th>Estado</th><th>Con quién</th></tr>
        </thead>
        <tbody>
          {equiposFiltrados.map((e) => (
            <tr key={e.id}>
              <td>{e.codigo}</td>
              <td>{e.marca_modelo}</td>
              <td>{e.imei}</td>
              <td>{e.condicion}</td>
              <td>{ESTADO_LABEL[e.estado] || e.estado}</td>
              <td>{e.estado === 'entregado' ? (personaPorEquipo[e.id] || '—') : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3 style={{ marginTop: 24 }}>Líneas</h3>
      <table>
        <thead><tr><th>Número</th><th>SIM</th><th>Abono</th><th>Estado</th></tr></thead>
        <tbody>
          {lineas.map((l) => (
            <tr key={l.id}>
              <td>{l.numero}</td>
              <td>{l.sim || '—'}</td>
              <td>{l.abono || '—'}</td>
              <td>{ESTADO_LINEA_LABEL[l.estado] || l.estado}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
```

- [ ] **Step 2: Crear `CelularesPage.tsx`**

```tsx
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
```

Nota: este archivo importa `MovimientosTab` y `ActasTab`, que recién existen después de las Tasks 5 y 6 -- `tsc -b` va a fallar hasta que esas tareas creen esos archivos. Es intencional (mismo esqueleto final para las 3 pestañas); el Step 4 de esta tarea usa stubs temporales para no bloquear la verificación de Task 4.

- [ ] **Step 3: Agregar las rutas en `web/src/App.tsx`**

Agregar el lazy import, junto a los demás de `./pages/...` (cerca del de `ClientesPage`):

```tsx
const CelularesPage = lazy(() =>
  import('./pages/celulares/CelularesPage').then((m) => ({ default: m.CelularesPage }))
);
```

Y la ruta, junto al bloque de `/rrhh/...` (después de la ruta `/rrhh/reportes`):

```tsx
        <Route path="/rrhh/celulares" element={<Navigate to="/rrhh/celulares/stock" replace />} />
        <Route
          path="/rrhh/celulares/:tab"
          element={
            <RequireModule moduleId="celulares">
              <CelularesPage />
            </RequireModule>
          }
        />
```

- [ ] **Step 4: Crear stubs temporales para que compile**

Crear `web/src/pages/celulares/MovimientosTab.tsx` y `web/src/pages/celulares/ActasTab.tsx` con un placeholder mínimo, que las Tasks 5 y 6 van a reemplazar por completo:

```tsx
// web/src/pages/celulares/MovimientosTab.tsx (stub -- Task 5 lo reemplaza entero)
export function MovimientosTab() {
  return <div className="card">Movimientos (en construcción).</div>;
}
```

```tsx
// web/src/pages/celulares/ActasTab.tsx (stub -- Task 6 lo reemplaza entero)
export function ActasTab() {
  return <div className="card">Actas por firmar (en construcción).</div>;
}
```

- [ ] **Step 5: Verificar el frontend**

Run (desde `web/`): `npx tsc -b && npm run lint && npm run test -- --run`
Expected: typecheck y lint limpios, tests existentes pasando.

- [ ] **Step 6: Commit**

```bash
git add web/src/pages/celulares/CelularesPage.tsx web/src/pages/celulares/StockTab.tsx web/src/pages/celulares/MovimientosTab.tsx web/src/pages/celulares/ActasTab.tsx web/src/App.tsx
git commit -m "feat: esqueleto y pestana Stock del modulo Stock de Celulares"
```

---

### Task 5: Frontend — pestaña Movimientos (formulario único + historial + anular)

**Files:**
- Modify: `web/src/pages/celulares/MovimientosTab.tsx` (reemplaza el stub de Task 4 por completo)

**Interfaces:**
- Consumes: `/api/celulares/movimientos` y `/api/celulares/movimientos/:id/anular` (Task 3); `CelularEquipo`/`CelularLinea`/`CelularMovimiento`/`FichadasLegajo` (Task 1).

- [ ] **Step 1: Reemplazar `MovimientosTab.tsx` entero**

```tsx
import { useEffect, useMemo, useState } from 'react';
import { pb } from '../../lib/pb';
import { useToast } from '../../lib/ToastContext';
import { useConfirm } from '../../lib/ConfirmContext';
import { isoDate, fechaSola } from '../../lib/format';
import type { CelularEquipo, CelularLinea, CelularMovimiento, FichadasLegajo } from '../../types';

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
  const [personas, setPersonas] = useState<FichadasLegajo[]>([]);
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
  const [guardando, setGuardando] = useState(false);

  useEffect(() => { cargar(); }, []);

  async function cargar() {
    try {
      const [eq, ln, pe, movs] = await Promise.all([
        pb.collection('celulares_equipos').getFullList<CelularEquipo>({ sort: 'codigo' }),
        pb.collection('celulares_lineas').getFullList<CelularLinea>({ sort: 'numero' }),
        pb.collection('fichadas_legajos').getFullList<FichadasLegajo>({ filter: 'estado = true', sort: 'nombre' }),
        pb.collection('celulares_movimientos').getFullList<CelularMovimiento>({
          sort: '-fecha,-created',
          expand: 'equipo,persona,linea,equipo_anterior',
        }),
      ]);
      setEquipos(eq);
      setLineas(ln);
      setPersonas(pe);
      setMovimientos(movs);
      const mapa: Record<string, string> = {};
      movs
        .filter((m) => m.tipo === 'entrega' && !m.anulado)
        .sort((a, b) => (a.fecha < b.fecha ? 1 : -1))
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

  const lineasLibres = useMemo(() => lineas.filter((l) => l.estado === 'libre'), [lineas]);

  function limpiarFormulario() {
    setEquipoId(''); setPersonaId(''); setLineaId(''); setRetiraAnterior(false);
    setEquipoAnteriorId(''); setCosto(''); setTaller(''); setAccesorios(''); setObservaciones('');
    setFiltroEquipo(''); setFiltroPersona('');
  }

  async function registrar() {
    if (!equipoId) { toast('Elegí un equipo.', 'err'); return; }
    if (tipo === 'entrega' && !personaId) { toast('Elegí una persona.', 'err'); return; }
    setGuardando(true);
    try {
      await pb.send('/api/celulares/movimientos', {
        method: 'POST',
        body: {
          tipo,
          fecha,
          equipo: equipoId,
          persona: personaId || undefined,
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
              <label>Línea (opcional)</label>
              <select value={lineaId} onChange={(e) => setLineaId(e.target.value)}>
                <option value="">— sin línea —</option>
                {lineasLibres.map((l) => <option key={l.id} value={l.id}>{l.numero}</option>)}
              </select>
            </div>
          )}
        </div>

        {tipo === 'entrega' && personaId && equiposAnterioresDeLaPersona.length > 0 && (
          <div className="hint" style={{ marginTop: 10 }}>
            <label>
              <input type="checkbox" checked={retiraAnterior} onChange={(e) => setRetiraAnterior(e.target.checked)} />
              {' '}Esta persona ya tiene un equipo entregado — marcar si lo devuelve ahora
            </label>
            {retiraAnterior && (
              <select value={equipoAnteriorId} onChange={(e) => setEquipoAnteriorId(e.target.value)} style={{ marginLeft: 10 }}>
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
                <td>{m.expand?.persona?.nombre || '—'}</td>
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
```

- [ ] **Step 2: Verificar el frontend**

Run (desde `web/`): `npx tsc -b && npm run lint && npm run test -- --run`
Expected: typecheck y lint limpios, tests existentes pasando.

- [ ] **Step 3: Documentar verificación manual pendiente**

No hay forma de probar esta pantalla sin datos reales en test. Dejar anotado para probar a mano una vez desplegado: registrar una entrega completa (con y sin línea, con y sin equipo anterior), ver que el equipo pase a "Entregado" en Stock, anular esa entrega y ver que vuelva a "Disponible".

- [ ] **Step 4: Commit**

```bash
git add web/src/pages/celulares/MovimientosTab.tsx
git commit -m "feat: pestana Movimientos del modulo Stock de Celulares"
```

---

### Task 6: Frontend — acta de entrega imprimible + pestaña Actas por firmar

**Files:**
- Create: `web/src/pages/celulares/ActaEntregaPage.tsx`
- Modify: `web/src/pages/celulares/ActasTab.tsx` (reemplaza el stub de Task 4)
- Modify: `web/src/App.tsx`

**Interfaces:**
- Consumes: `/api/celulares/movimientos/:id/firmar` (Task 3); `CelularMovimiento`, `FichadasLegajo`, `FichadasEmpresa` (ya existe en `types.ts`).

- [ ] **Step 1: Crear `ActaEntregaPage.tsx`**

```tsx
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { pb } from '../../lib/pb';
import { useToast } from '../../lib/ToastContext';
import { fechaSola } from '../../lib/format';
import type { CelularMovimiento, FichadasEmpresa, FichadasLegajo } from '../../types';

const CONDICIONES_USO = 'El equipo entregado es propiedad de la empresa y debe usarse exclusivamente para fines laborales. Ante pérdida, robo o rotura por mal uso, el costo de reposición o reparación puede ser descontado de haberes, según corresponda. El equipo debe devolverse al momento de desvincularse de la empresa o al ser reemplazado por otro.';

type PersonaConEmpresa = FichadasLegajo & { expand?: { empresa?: FichadasEmpresa } };

export function ActaEntregaPage() {
  const { movimientoId } = useParams<{ movimientoId: string }>();
  const navigate = useNavigate();
  const toast = useToast();
  const [mov, setMov] = useState<CelularMovimiento | null>(null);
  const yaImprimio = useRef(false);

  useEffect(() => { cargar(); }, [movimientoId]);

  useEffect(() => {
    if (!mov || yaImprimio.current) return;
    yaImprimio.current = true;
    const estiloPagina = document.createElement('style');
    estiloPagina.textContent = '@media print { @page { size: A4 portrait; margin: 20mm; } }';
    document.head.appendChild(estiloPagina);
    setTimeout(() => {
      try {
        window.print();
      } finally {
        document.head.removeChild(estiloPagina);
        navigate('/rrhh/celulares/actas');
      }
    }, 50);
  }, [mov, navigate]);

  async function cargar() {
    if (!movimientoId) return;
    try {
      const m = await pb.collection('celulares_movimientos').getOne<CelularMovimiento>(movimientoId, {
        expand: 'equipo,persona,persona.empresa,linea,equipo_anterior',
      });
      setMov(m);
    } catch (e) {
      toast('No se pudo cargar el acta: ' + (e instanceof Error ? e.message : ''), 'err');
    }
  }

  if (!mov) return <main><div className="card">Cargando…</div></main>;

  const persona = mov.expand?.persona as PersonaConEmpresa | undefined;
  const empresa = persona?.expand?.empresa?.nombre || '—';

  return (
    <main>
      <div style={{ maxWidth: 650, margin: '0 auto' }}>
        <h2>Acta de entrega de celular</h2>
        <hr />
        <div>Fecha: {fechaSola(mov.fecha)}</div>
        <div>Nombre: {persona?.nombre || '—'}</div>
        <div>Legajo: {persona?.nro_legajo || '—'}</div>
        <div>DNI: {persona?.dni || '—'}</div>
        <div>Sucursal/Área: {empresa}</div>
        <hr />
        <div>Equipo: {mov.expand?.equipo?.codigo} — {mov.expand?.equipo?.marca_modelo} ({mov.expand?.equipo?.condicion})</div>
        <div>IMEI: {mov.expand?.equipo?.imei}</div>
        <div>Línea: {mov.expand?.linea?.numero || '—'}</div>
        {mov.equipo_anterior && (
          <div>Equipo anterior devuelto: {mov.expand?.equipo_anterior?.codigo} — {mov.expand?.equipo_anterior?.marca_modelo}</div>
        )}
        <div>Accesorios: {mov.accesorios || '—'}</div>
        <div>Observaciones: {mov.observaciones || '—'}</div>
        <hr />
        <p style={{ fontSize: 11, fontStyle: 'italic' }}>{CONDICIONES_USO}</p>
        <div className="row" style={{ justifyContent: 'space-between', marginTop: 60 }}>
          <div>_____________________<br />Firma del empleado</div>
          <div>_____________________<br />Firma de Sistemas</div>
        </div>
      </div>
    </main>
  );
}
```

- [ ] **Step 2: Reemplazar `ActasTab.tsx` entero**

```tsx
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { pb } from '../../lib/pb';
import { useToast } from '../../lib/ToastContext';
import { fechaSola } from '../../lib/format';
import type { CelularMovimiento } from '../../types';

export function ActasTab() {
  const toast = useToast();
  const navigate = useNavigate();
  const [pendientes, setPendientes] = useState<CelularMovimiento[]>([]);

  useEffect(() => { cargar(); }, []);

  async function cargar() {
    try {
      const movs = await pb.collection('celulares_movimientos').getFullList<CelularMovimiento>({
        filter: "tipo = 'entrega' && acta_firmada = false && anulado = false",
        sort: '-fecha',
        expand: 'equipo,persona',
      });
      setPendientes(movs);
    } catch (e) {
      toast('No se pudieron cargar las actas pendientes: ' + (e instanceof Error ? e.message : ''), 'err');
    }
  }

  async function marcarFirmada(id: string) {
    try {
      await pb.send(`/api/celulares/movimientos/${id}/firmar`, { method: 'POST' });
      toast('Acta marcada como firmada.', 'ok');
      cargar();
    } catch (e) {
      toast('No se pudo marcar como firmada: ' + (e instanceof Error ? e.message : ''), 'err');
    }
  }

  return (
    <div className="card">
      <h3 style={{ marginTop: 0 }}>Actas por firmar</h3>
      {pendientes.length === 0 && <div className="hint">No hay actas pendientes.</div>}
      <table>
        <thead><tr><th>Fecha</th><th>Equipo</th><th>Persona</th><th></th></tr></thead>
        <tbody>
          {pendientes.map((m) => (
            <tr key={m.id}>
              <td>{fechaSola(m.fecha)}</td>
              <td>{m.expand?.equipo?.codigo}</td>
              <td>{m.expand?.persona?.nombre || '—'}</td>
              <td>
                <button className="small secondary" onClick={() => navigate(`/rrhh/celulares/acta/${m.id}`)}>Ver/Imprimir</button>
                {' '}
                <button className="small secondary" onClick={() => marcarFirmada(m.id)}>Ya firmó</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
```

- [ ] **Step 3: Agregar la ruta del acta en `web/src/App.tsx`**

Lazy import, junto al de `CelularesPage`:

```tsx
const ActaEntregaPage = lazy(() =>
  import('./pages/celulares/ActaEntregaPage').then((m) => ({ default: m.ActaEntregaPage }))
);
```

Ruta, junto a la de `/rrhh/celulares/:tab`:

```tsx
        <Route
          path="/rrhh/celulares/acta/:movimientoId"
          element={
            <RequireModule moduleId="celulares">
              <ActaEntregaPage />
            </RequireModule>
          }
        />
```

- [ ] **Step 4: Verificar el frontend**

Run (desde `web/`): `npx tsc -b && npm run lint && npm run test -- --run`
Expected: typecheck y lint limpios, tests existentes pasando.

- [ ] **Step 5: Commit**

```bash
git add web/src/pages/celulares/ActaEntregaPage.tsx web/src/pages/celulares/ActasTab.tsx web/src/App.tsx
git commit -m "feat: acta de entrega imprimible y pestana Actas por firmar"
```

---

### Task 7: Carga inicial (condicionada al export del usuario)

**Files:**
- Create: `pb_migrations/1789850000_seed_celulares.js`

**Interfaces:**
- Consumes: `celulares_equipos`/`celulares_lineas`/`celulares_movimientos` (Task 1), `fichadas_legajos` (ya existe).

- [ ] **Step 0: Preguntar antes de escribir nada**

Antes de tocar esta tarea, preguntarle al usuario si ya tiene el archivo exportado de la planilla de Sheets ya depurada (con los puntos pendientes del spec resueltos: 11 IMEI faltantes, 2 duplicados, CUIT de Costantino, líneas que no coinciden con Claro, si "Fernandez" es una o dos personas). **Si todavía no lo tiene, dejar esta tarea pendiente y no escribir la migración** -- las Tasks 1-6 ya dejan el sistema funcional para cargar todo a mano desde Movimientos, así que no bloquea nada.

- [ ] **Step 1: Escribir la migración de seed con los datos reales**

Mismo patrón que `pb_migrations/1789590000_choferes_legajos_reales.js` (un array de datos hardcodeado, cruzado contra `fichadas_legajos` por DNI). Reemplazar los 3 arrays de ejemplo (`DATOS_EQUIPOS`, `DATOS_LINEAS`, `DATOS_MOVIMIENTOS`) por el contenido real del archivo que entregue el usuario, fila por fila -- no dejar el array vacío de ejemplo en el commit final.

```js
/// <reference path="../pb_data/types.d.ts" />
// Carga inicial del Stock de Celulares: equipos y lineas ya en uso al
// momento de lanzar el modulo, mas un movimiento de "entrega" por cada
// equipo ya asignado (para que el stock arranque reflejando la realidad,
// no vacio). Fuente: planilla "Stock de Celulares" depurada en una sesion
// de Claude Sheets (fuera de este repo) -- ver
// docs/superpowers/specs/2026-12-30-stock-celulares-design.md, seccion
// "Carga inicial". Migracion puntual, no reutilizable (mismo criterio que
// 1789590000_choferes_legajos_reales.js).
migrate((db) => {
  const dao = new Dao(db);

  // Reemplazar por el contenido real exportado -- ejemplo de forma:
  const DATOS_EQUIPOS = [
    // { codigo: "CEL-001", marca_modelo: "Samsung A05", imei: "123456789012345", numero_serie: "", condicion: "nuevo", fecha_alta: "2026-12-01" },
  ];
  const DATOS_LINEAS = [
    // { numero: "3564-225272", sim: "", abono: "", estado: "en_uso" },
  ];
  // dni: para resolver la relacion "persona" contra fichadas_legajos.
  const DATOS_MOVIMIENTOS = [
    // { fecha: "2026-11-15", codigo_equipo: "CEL-041", dni: "25217162", numero_linea: "3564-644468" },
  ];

  const equiposColl = dao.findCollectionByNameOrId("celulares_equipos");
  const equipoPorCodigo = new Map();
  DATOS_EQUIPOS.forEach((d) => {
    const r = new Record(equiposColl, {
      codigo: d.codigo, marca_modelo: d.marca_modelo, imei: d.imei,
      numero_serie: d.numero_serie || "", condicion: d.condicion,
      fecha_alta: d.fecha_alta, estado: "disponible",
    });
    dao.saveRecord(r);
    equipoPorCodigo.set(d.codigo, r);
  });

  const lineasColl = dao.findCollectionByNameOrId("celulares_lineas");
  const lineaPorNumero = new Map();
  DATOS_LINEAS.forEach((d) => {
    const r = new Record(lineasColl, { numero: d.numero, sim: d.sim || "", abono: d.abono || "", estado: d.estado || "libre" });
    dao.saveRecord(r);
    lineaPorNumero.set(d.numero, r);
  });

  const movimientosColl = dao.findCollectionByNameOrId("celulares_movimientos");
  let sinPersona = 0;
  DATOS_MOVIMIENTOS.forEach((d) => {
    const equipo = equipoPorCodigo.get(d.codigo_equipo);
    if (!equipo) { console.log("seed_celulares: equipo no encontrado " + d.codigo_equipo); return; }
    let persona = null;
    try { persona = dao.findFirstRecordByFilter("fichadas_legajos", "dni = {:d}", { d: d.dni }); } catch (e) { persona = null; }
    if (!persona) { sinPersona++; console.log("seed_celulares: no se encontró persona con DNI " + d.dni + " para " + d.codigo_equipo); return; }
    const linea = d.numero_linea ? lineaPorNumero.get(d.numero_linea) : null;

    const movimiento = new Record(movimientosColl, {
      fecha: d.fecha, tipo: "entrega", equipo: equipo.id, persona: persona.id,
      linea: linea ? linea.id : "", equipo_anterior: "", costo: null, taller: "",
      accesorios: "", acta_firmada: true, observaciones: "Carga inicial desde planilla depurada.",
      anulado: false, usuario: "Carga inicial",
    });
    dao.saveRecord(movimiento);
    equipo.set("estado", "entregado");
    dao.saveRecord(equipo);
    if (linea) { linea.set("estado", "en_uso"); dao.saveRecord(linea); }
  });
  console.log("seed_celulares: " + DATOS_EQUIPOS.length + " equipos, " + DATOS_LINEAS.length + " líneas, " + DATOS_MOVIMIENTOS.length + " movimientos de entrega (" + sinPersona + " sin persona encontrada).");

  return null;
}, (db) => {
  // No se revierte: es una carga inicial de datos reales, igual que el
  // resto de los seeds de este repo (ej. 1789590000) -- no hay un "estado
  // anterior" al que volver.
  return null;
})
```

- [ ] **Step 2: Verificar sintaxis**

Run: `node --check pb_migrations/1789850000_seed_celulares.js`
Expected: sin salida.

- [ ] **Step 3: Commit**

```bash
git add pb_migrations/1789850000_seed_celulares.js
git commit -m "feat: carga inicial del stock de celulares desde la planilla depurada"
```

---

## Verificación manual pendiente (post-deploy, documentar al terminar)

- Confirmar que las 3 colecciones nuevas aparecen en PocketBase tras el deploy a test, con los permisos correctos (un usuario sin el módulo `celulares` no debe poder ver nada del módulo).
- Probar el ciclo completo en test: alta de equipo (IMEI inválido rechazado), alta de línea, una entrega con línea, una devolución, una reparación con costo, anular una entrega y confirmar que el estado vuelve atrás correctamente, imprimir un acta.
- Confirmar que `fichadas_legajos` sigue siendo legible desde los módulos que ya la usaban (`fichadas`, `reportes`, `vacaciones`, `personal`, `sueldos`) después de extender su `listRule`/`viewRule`.
- Si se llegó a ejecutar Task 7: confirmar contra la planilla que el stock inicial importado coincide (cantidad de equipos "entregado" vs "disponible", líneas "en_uso" vs "libre").

---

**Plan complete and saved to `docs/superpowers/plans/2026-12-30-stock-celulares.md`. Two execution options:**

**1. Subagent-Driven (recommended)** - I dispatch a fresh subagent per task, review between tasks, fast iteration

**2. Inline Execution** - Execute tasks in this session using executing-plans, batch execution with checkpoints

**Which approach?**

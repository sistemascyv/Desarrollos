# Datos nocturnos propios de Posición de Flota + pantalla de Reportes — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dejar de depender de pegarle en vivo a Pressa/Megatrans para consultar historia vieja: un job nocturno guarda los datos propios de cada unidad (crudo + agregado), Recorrido histórico pasa a leer lo guardado, y una pantalla nueva "Reportes" muestra km/horas de uso/paradas/velocidad por unidad agrupado por día/semana/mes.

**Architecture:** Dos colecciones nuevas de PocketBase (`flota_trazado_diario` crudo con purga a 3 meses, `flota_resumen_diario` agregado permanente), un `cronAdd` a las 4 AM que recorre Pressa y Megatrans en bloques independientes pidiendo el trazado de ayer por unidad y calculando los agregados (puerto de `detectarParadas` de `RecorridoTab.tsx`), un segundo `cronAdd` a las 6 AM que reintenta solo lo que faltó, un endpoint existente (`/api/flota/pressa/historico` y `/api/flota/megatrans/historico`) que ahora usa lo guardado para los días ya procesados y solo pega en vivo para huecos, y una pestaña frontend nueva que lee `flota_resumen_diario` directo con el SDK de PocketBase.

**Tech Stack:** PocketBase JSVM (`pb_hooks/*.pb.js`, sin test runner — verificación manual), migraciones PocketBase (`pb_migrations/*.js`), React + TypeScript + Vite (`web/src/pages/flota/satelital/`), vitest para la única pieza de lógica pura que se extrae al frontend.

## Global Constraints

- Todo callback de `routerAdd`/`cronAdd` en `pb_hooks/` debe ser autocontenido: nada de funciones o variables compartidas arriba del archivo entre distintos `routerAdd`/`cronAdd` (el JSVM de PocketBase en producción no siempre ve lo declarado afuera de un callback — ver el comentario al inicio de `pb_hooks/pressa.pb.js`). Esto implica duplicar lógica (login, helpers de fecha, etc.) dentro de cada callback nuevo en vez de extraerla a una función compartida.
- La identidad de unidad en las colecciones nuevas es `alias` = `vehiculos.codigo` (ej. "T136") — no se usa ninguna relación PocketBase nueva hacia `vehiculos`.
- Proveedor de una unidad: Megatrans si `vehiculos.codigo_megatrans != ''`, Pressa en caso contrario (mismo criterio que ya usa `pb_hooks/km_real.pb.js`).
- `flota_resumen_diario` nunca se borra. `flota_trazado_diario` se purga a los 3 meses, dentro del propio job de las 4 AM.
- Umbral de exceso de velocidad fijo en 100 km/h (no configurable). Umbral de "detenido" para paradas: velocidad <= 3 km/h durante 15+ minutos, con corte de corrida por huecos >2h o >500m entre puntos consecutivos — mismo algoritmo que `detectarParadas` en `web/src/pages/flota/satelital/RecorridoTab.tsx:31-87`.
- Sin gráficos en la pantalla de Reportes (tarjetas KPI + tabla únicamente — variante aprobada por el usuario).
- No se toca el Mapa en vivo (`MapaTab.tsx`, `/api/flota/pressa/monitor`) ni la mecánica de Km real (`/api/flota/km-real`) tal como existen hoy — solo se reutiliza la lógica de odómetro de Km real, sin modificar ese endpoint.
- No hay test runner para `pb_hooks/` (JSVM de PocketBase) — la verificación de las tareas de backend es manual, documentada en cada tarea. El frontend sí usa `vitest` (ver `web/src/pages/tarifas/cotizadorMotor.test.ts` como precedente de estilo) para la única función pura que se extrae (agrupado semana/mes de Reportes).
- Formato de fecha en las colecciones nuevas: texto `YYYY-MM-DD`, hora local Argentina (UTC-3) — mismo criterio que `fechaHoraArgentina()` ya usada en `pb_hooks/km_real.pb.js` y `pb_hooks/pressa.pb.js`.
- Trabajar directo sobre la rama `staging` actual (no worktree nuevo).

---

## File Structure

- `pb_migrations/1789820000_created_flota_resumen_diario.js` (nuevo) — colección `flota_resumen_diario`.
- `pb_migrations/1789830000_created_flota_trazado_diario.js` (nuevo) — colección `flota_trazado_diario`.
- `pb_hooks/flota_datos_nocturnos.pb.js` (nuevo) — los dos `cronAdd` (4 AM y 6 AM).
- `pb_hooks/pressa.pb.js` (modificar) — las dos rutas de historico reciben `alias` y leen `flota_trazado_diario` primero.
- `web/src/pages/flota/satelital/agruparResumen.ts` (nuevo) — función pura de agrupado día/semana/mes, con su test.
- `web/src/pages/flota/satelital/agruparResumen.test.ts` (nuevo).
- `web/src/pages/flota/satelital/ReportesTab.tsx` (nuevo) — la pestaña.
- `web/src/pages/flota/satelital/PosicionFlotaPage.tsx` (modificar) — 4ta pestaña.
- `web/src/pages/flota/satelital/RecorridoTab.tsx` (modificar) — manda `alias` a los dos endpoints de historico.
- `web/src/lib/ayudaContenido.ts` (modificar) — actualiza la entrada `flota_posicion` para mencionar la pestaña nueva.

---

## Task 1: Colecciones `flota_resumen_diario` y `flota_trazado_diario`

**Files:**
- Create: `pb_migrations/1789820000_created_flota_resumen_diario.js`
- Create: `pb_migrations/1789830000_created_flota_trazado_diario.js`

**Interfaces:**
- Produces: colección `flota_resumen_diario` con campos `alias` (text), `proveedor` (text), `fecha` (text), `km` (number), `horas_uso` (number), `hora_inicio_actividad` (text), `hora_fin_actividad` (text), `paradas_cantidad` (number), `paradas_duracion_minutos` (number), `velocidad_maxima` (number), `minutos_exceso_velocidad` (number), `puntos_recibidos` (number); índice único `(alias, fecha)`; `listRule`/`viewRule` exigiendo el módulo `flota_posicion`.
- Produces: colección `flota_trazado_diario` con campos `alias` (text), `proveedor` (text), `fecha` (text), `puntos` (json, maxSize 3000000); índice único `(alias, fecha)`; sin `listRule`/`viewRule` (null, server-side only).
- Tareas posteriores (2, 3, 5) consumen estas dos colecciones por nombre (`flota_resumen_diario`, `flota_trazado_diario`) y por los nombres de campo exactos de arriba.

- [ ] **Step 1: Crear la migración de `flota_resumen_diario`**

```js
/// <reference path="../pb_data/types.d.ts" />
// Agregado diario por unidad (km, horas de uso, paradas, velocidad) --
// nunca se borra, incluso después de que el crudo en flota_trazado_diario
// se purgue a los 3 meses. Alimentado por el job nocturno (ver
// pb_hooks/flota_datos_nocturnos.pb.js). Ver
// docs/superpowers/specs/2026-12-29-flota-datos-nocturnos-reportes-design.md.
migrate((db) => {
  const collection = new Collection({
    "id": "flotaresumen01",
    "name": "flota_resumen_diario",
    "type": "base",
    "system": false,
    "schema": [
      { "system": false, "id": "frd0alias001", "name": "alias", "type": "text", "required": true, "presentable": true, "unique": false, "options": { "min": null, "max": null, "pattern": "" } },
      { "system": false, "id": "frd0prove001", "name": "proveedor", "type": "text", "required": true, "presentable": true, "unique": false, "options": { "min": null, "max": null, "pattern": "" } },
      { "system": false, "id": "frd0fecha001", "name": "fecha", "type": "text", "required": true, "presentable": true, "unique": false, "options": { "min": null, "max": null, "pattern": "" } },
      { "system": false, "id": "frd0km000001", "name": "km", "type": "number", "required": false, "presentable": false, "unique": false, "options": { "min": 0, "max": null, "noDecimal": false } },
      { "system": false, "id": "frd0horas001", "name": "horas_uso", "type": "number", "required": false, "presentable": false, "unique": false, "options": { "min": 0, "max": null, "noDecimal": false } },
      { "system": false, "id": "frd0hinic001", "name": "hora_inicio_actividad", "type": "text", "required": false, "presentable": false, "unique": false, "options": { "min": null, "max": null, "pattern": "" } },
      { "system": false, "id": "frd0hfin0001", "name": "hora_fin_actividad", "type": "text", "required": false, "presentable": false, "unique": false, "options": { "min": null, "max": null, "pattern": "" } },
      { "system": false, "id": "frd0pcant001", "name": "paradas_cantidad", "type": "number", "required": false, "presentable": false, "unique": false, "options": { "min": 0, "max": null, "noDecimal": true } },
      { "system": false, "id": "frd0pdur0001", "name": "paradas_duracion_minutos", "type": "number", "required": false, "presentable": false, "unique": false, "options": { "min": 0, "max": null, "noDecimal": false } },
      { "system": false, "id": "frd0vmax0001", "name": "velocidad_maxima", "type": "number", "required": false, "presentable": false, "unique": false, "options": { "min": 0, "max": null, "noDecimal": false } },
      { "system": false, "id": "frd0mexc0001", "name": "minutos_exceso_velocidad", "type": "number", "required": false, "presentable": false, "unique": false, "options": { "min": 0, "max": null, "noDecimal": false } },
      { "system": false, "id": "frd0prec0001", "name": "puntos_recibidos", "type": "number", "required": false, "presentable": false, "unique": false, "options": { "min": 0, "max": null, "noDecimal": true } }
    ],
    "indexes": [
      "CREATE UNIQUE INDEX `idx_flota_resumen_diario_alias_fecha` ON `flota_resumen_diario` (`alias`, `fecha`)"
    ],
    "listRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"flota_posicion\")",
    "viewRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"flota_posicion\")",
    "createRule": null,
    "updateRule": null,
    "deleteRule": "@request.auth.rol = \"admin\"",
    "options": {}
  });
  return Dao(db).saveCollection(collection);
}, (db) => {
  const dao = new Dao(db);
  return dao.deleteCollection(dao.findCollectionByNameOrId("flotaresumen01"));
})
```

- [ ] **Step 2: Crear la migración de `flota_trazado_diario`**

```js
/// <reference path="../pb_data/types.d.ts" />
// Trazado GPS crudo por unidad y día -- se purga a los 3 meses (parte
// del job nocturno, ver pb_hooks/flota_datos_nocturnos.pb.js). Un día de
// una unidad activa de Megatrans (~1284 puntos) pesa unos pocos cientos
// de KB en JSON, bien lejos del límite de este campo. Sin listRule --
// no se consulta directo desde el frontend, solo server-side.
migrate((db) => {
  const collection = new Collection({
    "id": "flotatrazad01",
    "name": "flota_trazado_diario",
    "type": "base",
    "system": false,
    "schema": [
      { "system": false, "id": "ftd0alias001", "name": "alias", "type": "text", "required": true, "presentable": true, "unique": false, "options": { "min": null, "max": null, "pattern": "" } },
      { "system": false, "id": "ftd0prove001", "name": "proveedor", "type": "text", "required": true, "presentable": true, "unique": false, "options": { "min": null, "max": null, "pattern": "" } },
      { "system": false, "id": "ftd0fecha001", "name": "fecha", "type": "text", "required": true, "presentable": true, "unique": false, "options": { "min": null, "max": null, "pattern": "" } },
      { "system": false, "id": "ftd0puntos01", "name": "puntos", "type": "json", "required": false, "presentable": false, "unique": false, "options": { "maxSize": 3000000 } }
    ],
    "indexes": [
      "CREATE UNIQUE INDEX `idx_flota_trazado_diario_alias_fecha` ON `flota_trazado_diario` (`alias`, `fecha`)"
    ],
    "listRule": null,
    "viewRule": null,
    "createRule": null,
    "updateRule": null,
    "deleteRule": null,
    "options": {}
  });
  return Dao(db).saveCollection(collection);
}, (db) => {
  const dao = new Dao(db);
  return dao.deleteCollection(dao.findCollectionByNameOrId("flotatrazad01"));
})
```

- [ ] **Step 3: Verificar que las migraciones son válidas JS**

Run: `node --check pb_migrations/1789820000_created_flota_resumen_diario.js && node --check pb_migrations/1789830000_created_flota_trazado_diario.js`
Expected: sin salida (sintaxis válida). Esto NO ejecuta la migración (necesita el runtime de PocketBase, que no corre en este chequeo) — solo confirma que el archivo es JS válido, mismo nivel de verificación disponible para cualquier archivo de `pb_migrations/` en este repo sin levantar un servidor.

- [ ] **Step 4: Commit**

```bash
git add pb_migrations/1789820000_created_flota_resumen_diario.js pb_migrations/1789830000_created_flota_trazado_diario.js
git commit -m "feat: colecciones flota_resumen_diario y flota_trazado_diario"
```

**Verificación manual pendiente (no automatizable sin servidor):** una vez desplegado a `pocketbase-test`, confirmar en el admin de PocketBase que ambas colecciones existen con los campos e índices de arriba, y que un admin puede ver `flota_resumen_diario` en el Admin UI pero que `flota_trazado_diario` solo es visible para el superusuario de PocketBase (no tiene `listRule`).

---

## Task 2: Job nocturno de las 4 AM

**Files:**
- Create: `pb_hooks/flota_datos_nocturnos.pb.js`

**Interfaces:**
- Consumes: colecciones `vehiculos` (campos `codigo`, `codigo_megatrans`, `activo`), `flota_resumen_diario`, `flota_trazado_diario` (Task 1), `pressa_cache` (cache de token/flota Megatrans, ya existente).
- Consumes (variables de entorno): `PRESSA_USERNAME`, `PRESSA_CLIENT_HASH`, `PRESSA_PASSWORD_HASH`, `MEGATRANS_APIKEY`, `MEGATRANS_USERNAME`, `MEGATRANS_PASSWORD` (ya configuradas en el servidor, ver `.github/workflows/deploy.yml`).
- Produces: función de procesamiento (duplicada en este archivo, sin exportar nada — `cronAdd` autocontenido) que guarda filas en `flota_trazado_diario` y `flota_resumen_diario` para el `alias`+`fecha` dado. Task 3 (cron de las 6 AM) repite este mismo patrón de código en su propio callback autocontenido (no importa esta función — no se puede compartir entre `cronAdd`s, mismo motivo que el resto del archivo).

- [ ] **Step 1: Escribir `pb_hooks/flota_datos_nocturnos.pb.js` completo**

```js
/// <reference path="../pb_data/types.d.ts" />

// Job nocturno que guarda datos propios de cada unidad de la flota (Pressa
// y Megatrans) en vez de depender de pegarle en vivo a los proveedores
// para consultar historia vieja. Corre a las 4:00 AM hora Argentina
// (cronAdd corre en la zona horaria del SO del servidor -- confirmado que
// el servidor corre en UTC, por eso "0 7 * * *" = 07:00 UTC = 04:00
// Argentina). Procesa el día de AYER completo (00:00 a 23:59 hora
// Argentina). Ver
// docs/superpowers/specs/2026-12-29-flota-datos-nocturnos-reportes-design.md.
//
// Autocontenido como el resto de pb_hooks/ (ver el comentario al inicio
// de pressa.pb.js): nada de funciones compartidas arriba del archivo
// entre los dos cronAdd de este archivo -- cada uno duplica lo que
// necesita.
cronAdd("flota_datos_nocturnos_4am", "0 7 * * *", () => {
  const dao = $app.dao();
  const ahoraUnix = Math.floor(Date.now() / 1000);

  // Día de ayer, hora Argentina (UTC-3): medianoche a medianoche.
  const hoyArg = new Date(ahoraUnix * 1000 - 3 * 3600 * 1000);
  const ayerArg = new Date(Date.UTC(hoyArg.getUTCFullYear(), hoyArg.getUTCMonth(), hoyArg.getUTCDate() - 1));
  const pad = (n) => String(n).padStart(2, "0");
  const fechaAyer = ayerArg.getUTCFullYear() + "-" + pad(ayerArg.getUTCMonth() + 1) + "-" + pad(ayerArg.getUTCDate());
  // Unix seconds del rango (medianoche a medianoche hora Argentina = +3hs en UTC).
  const desdeUnix = Math.floor(Date.UTC(ayerArg.getUTCFullYear(), ayerArg.getUTCMonth(), ayerArg.getUTCDate(), 3, 0, 0) / 1000);
  const hastaUnix = desdeUnix + 86400 - 1;

  const UMBRAL_VELOCIDAD_DETENIDO = 3;
  const UMBRAL_DURACION_PARADA_SEGUNDOS = 15 * 60;
  const MAX_GAP_SEGUNDOS = 2 * 3600;
  const MAX_GAP_METROS = 500;
  const UMBRAL_EXCESO_KMH = 100;

  function distanciaMetros(lat1, lng1, lat2, lng2) {
    const R = 6371000;
    const rad = (g) => (g * Math.PI) / 180;
    const dLat = rad(lat2 - lat1);
    const dLng = rad(lng2 - lng1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  }

  // Puerto de detectarParadas() de web/src/pages/flota/satelital/RecorridoTab.tsx
  // -- mismo algoritmo, mismos umbrales. Devuelve también horas_uso,
  // hora_inicio/fin de actividad, velocidad máxima y minutos de exceso,
  // que el frontend no necesita calcular (son propios de este job).
  function calcularAgregados(puntos) {
    const ordenados = puntos
      .filter((p) => p.timestamp !== null && p.timestamp !== undefined)
      .sort((a, b) => a.timestamp - b.timestamp);

    if (ordenados.length === 0) {
      return {
        horas_uso: 0, hora_inicio_actividad: "", hora_fin_actividad: "",
        paradas_cantidad: 0, paradas_duracion_minutos: 0,
        velocidad_maxima: 0, minutos_exceso_velocidad: 0, puntos_recibidos: 0,
      };
    }

    let paradasCantidad = 0;
    let paradasDuracionSeg = 0;
    function cerrarCorridaSiAplica(desde, hasta) {
      const primero = ordenados[desde];
      const ultimo = ordenados[hasta];
      const duracionSeg = ultimo.timestamp - primero.timestamp;
      if (duracionSeg >= UMBRAL_DURACION_PARADA_SEGUNDOS) {
        paradasCantidad++;
        paradasDuracionSeg += duracionSeg;
      }
    }
    let corridaInicio = null;
    for (let i = 0; i < ordenados.length; i++) {
      if (corridaInicio !== null) {
        const anterior = ordenados[i - 1];
        const actual = ordenados[i];
        const gapSeg = actual.timestamp - anterior.timestamp;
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

    // Horas de uso: suma de los intervalos entre puntos consecutivos
    // (dentro de la misma corrida, mismo corte de hueco que arriba)
    // donde el punto de ARRANQUE del intervalo tiene velocidad > 0.
    let segundosUso = 0;
    let horaInicioActividad = "";
    let horaFinActividad = "";
    let velocidadMaxima = 0;
    let segundosExceso = 0;
    const horaLocal = (unixSeconds) => {
      const d = new Date((unixSeconds - 3 * 3600) * 1000);
      return String(d.getUTCHours()).padStart(2, "0") + ":" + String(d.getUTCMinutes()).padStart(2, "0");
    };
    for (let i = 0; i < ordenados.length; i++) {
      const p = ordenados[i];
      if (p.velocidad > velocidadMaxima) velocidadMaxima = p.velocidad;
      if (p.velocidad > 0) {
        if (!horaInicioActividad) horaInicioActividad = horaLocal(p.timestamp);
        horaFinActividad = horaLocal(p.timestamp);
      }
      if (i > 0) {
        const anterior = ordenados[i - 1];
        const gapSeg = p.timestamp - anterior.timestamp;
        const gapMetros = distanciaMetros(anterior.lat, anterior.lng, p.lat, p.lng);
        if (gapSeg <= MAX_GAP_SEGUNDOS && gapMetros <= MAX_GAP_METROS) {
          if (anterior.velocidad > 0) segundosUso += gapSeg;
          if (anterior.velocidad > UMBRAL_EXCESO_KMH) segundosExceso += gapSeg;
        }
      }
    }

    return {
      horas_uso: Math.round((segundosUso / 3600) * 100) / 100,
      hora_inicio_actividad: horaInicioActividad,
      hora_fin_actividad: horaFinActividad,
      paradas_cantidad: paradasCantidad,
      paradas_duracion_minutos: Math.round(paradasDuracionSeg / 60),
      velocidad_maxima: velocidadMaxima,
      minutos_exceso_velocidad: Math.round(segundosExceso / 60),
      puntos_recibidos: puntos.length,
    };
  }

  function guardarFilas(alias, proveedor, puntos, km) {
    const agregados = calcularAgregados(puntos);
    try {
      const colTrazado = dao.findCollectionByNameOrId("flota_trazado_diario");
      let filaTrazado = null;
      try { filaTrazado = dao.findFirstRecordByFilter("flota_trazado_diario", "alias = {:a} && fecha = {:f}", { a: alias, f: fechaAyer }); } catch (e) { filaTrazado = null; }
      const registroTrazado = filaTrazado || new Record(colTrazado);
      registroTrazado.set("alias", alias);
      registroTrazado.set("proveedor", proveedor);
      registroTrazado.set("fecha", fechaAyer);
      registroTrazado.set("puntos", puntos);
      dao.saveRecord(registroTrazado);
    } catch (e) {
      console.log("flota_datos_nocturnos: no se pudo guardar trazado de " + alias + ": " + (e && e.message ? e.message : String(e)));
    }
    try {
      const colResumen = dao.findCollectionByNameOrId("flota_resumen_diario");
      let filaResumen = null;
      try { filaResumen = dao.findFirstRecordByFilter("flota_resumen_diario", "alias = {:a} && fecha = {:f}", { a: alias, f: fechaAyer }); } catch (e) { filaResumen = null; }
      const registroResumen = filaResumen || new Record(colResumen);
      registroResumen.set("alias", alias);
      registroResumen.set("proveedor", proveedor);
      registroResumen.set("fecha", fechaAyer);
      registroResumen.set("km", km || 0);
      registroResumen.set("horas_uso", agregados.horas_uso);
      registroResumen.set("hora_inicio_actividad", agregados.hora_inicio_actividad);
      registroResumen.set("hora_fin_actividad", agregados.hora_fin_actividad);
      registroResumen.set("paradas_cantidad", agregados.paradas_cantidad);
      registroResumen.set("paradas_duracion_minutos", agregados.paradas_duracion_minutos);
      registroResumen.set("velocidad_maxima", agregados.velocidad_maxima);
      registroResumen.set("minutos_exceso_velocidad", agregados.minutos_exceso_velocidad);
      registroResumen.set("puntos_recibidos", agregados.puntos_recibidos);
      dao.saveRecord(registroResumen);
    } catch (e) {
      console.log("flota_datos_nocturnos: no se pudo guardar resumen de " + alias + ": " + (e && e.message ? e.message : String(e)));
    }
  }

  // --- Bloque Pressa (autocontenido, no aborta si falla) ---
  try {
    const base = "https://interno.pressacloud.com/pressa_external_backend/";
    const username = $os.getenv("PRESSA_USERNAME");
    const clientHash = $os.getenv("PRESSA_CLIENT_HASH");
    const passwordHash = $os.getenv("PRESSA_PASSWORD_HASH");
    if (!username || !clientHash || !passwordHash) {
      throw new Error("Faltan las variables de entorno de Pressa.");
    }

    let loginRes;
    for (let intento = 1; intento <= 2 && !loginRes; intento++) {
      try {
        loginRes = $http.send({
          url: base + "ws_user_login.php", method: "POST", headers: { "Content-Type": "application/json" },
          timeout: intento === 1 ? 20 : 35,
          body: JSON.stringify({ clientHash: clientHash, password: passwordHash, timestamp: Math.floor(Date.now() / 1000), username: username }),
        });
      } catch (e) {
        if (intento === 2) throw new Error("No se pudo conectar con Pressa (login): " + (e && e.message ? e.message : String(e)));
      }
    }
    const loginBody = loginRes.json || {};
    if (loginRes.statusCode !== 200 || loginBody.errorCode !== 0) {
      throw new Error("Login a Pressa falló: " + (loginBody.displayMsg || ("HTTP " + loginRes.statusCode)));
    }
    const sessionKey = loginBody.data.sessionKey;

    // Odómetro de toda la flota Pressa: una sola llamada al rango completo
    // (mismo método que /api/flota/km-real), mapeado por patente.
    let distRes;
    try {
      distRes = $http.send({
        url: base + "ws_report_fleet_distance.php", method: "POST", headers: { "Content-Type": "application/json" }, timeout: 60,
        body: JSON.stringify({ clientHash: clientHash, sessionKey: sessionKey, timestamp: Math.floor(Date.now() / 1000), startDate: desdeUnix, endDate: hastaUnix }),
      });
    } catch (e) {
      throw new Error("No se pudo conectar con Pressa (distancia): " + (e && e.message ? e.message : String(e)));
    }
    const distBody = distRes.json || {};
    const kmPorAliasPressa = new Map();
    if (distRes.statusCode === 200 && distBody.errorCode === 0) {
      ((distBody.data && distBody.data.vehicles) || []).forEach((v) => {
        kmPorAliasPressa.set(v.alias || v.name || "", v.distance || 0);
      });
    }

    // vid de Pressa: el mismo "id" que ya usa /api/flota/pressa/monitor para
    // cada unidad -- se busca en los datos de ws_monitor_search.php por
    // alias, ya que ws_report_fleet_distance.php no trae "vid" (solo
    // alias) y el trazado se pide por "vid". Una sola llamada para TODAS
    // las unidades Pressa de este bloque, no una por unidad.
    let monitorRes;
    try {
      monitorRes = $http.send({
        url: base + "ws_monitor_search.php", method: "POST", headers: { "Content-Type": "application/json" }, timeout: 20,
        body: JSON.stringify({ clientHash: clientHash, sessionKey: sessionKey, timestamp: Math.floor(Date.now() / 1000) }),
      });
    } catch (e) { monitorRes = null; }
    const monitorBody = (monitorRes && monitorRes.json) || {};
    const vidPorAliasPressa = new Map();
    ((monitorBody.data && monitorBody.data.vehicles) || []).forEach((v) => {
      const a = v.vehicle && (v.vehicle.alias || v.vehicle.name);
      if (a && v.vehicle && v.vehicle.id) vidPorAliasPressa.set(a, v.vehicle.id);
    });

    const vehiculosPressa = dao.findRecordsByFilter("vehiculos", "activo = true && codigo_megatrans = ''", "", 500, 0);
    vehiculosPressa.forEach((veh) => {
      const alias = veh.getString("codigo");
      try {
        const vid = vidPorAliasPressa.get(alias) || null;
        if (!vid) {
          console.log("flota_datos_nocturnos: no se pudo resolver el vid de Pressa para " + alias);
          guardarFilas(alias, "pressa", [], kmPorAliasPressa.get(alias) || 0);
          return;
        }

        let histRes;
        try {
          histRes = $http.send({
            url: base + "ws_report_historic.php", method: "POST", headers: { "Content-Type": "application/json" }, timeout: 40,
            body: JSON.stringify({ clientHash: clientHash, sessionKey: sessionKey, timestamp: Math.floor(Date.now() / 1000), vid: vid, startDate: desdeUnix, endDate: hastaUnix, minSpeed: 0, maxSpeed: 250, skip: "0" }),
          });
        } catch (e) {
          console.log("flota_datos_nocturnos: falló el histórico Pressa de " + alias + ": " + (e && e.message ? e.message : String(e)));
          guardarFilas(alias, "pressa", [], kmPorAliasPressa.get(alias) || 0);
          return;
        }
        const histBody = histRes.json || {};
        if (histRes.statusCode !== 200 || histBody.errorCode !== 0) {
          console.log("flota_datos_nocturnos: Pressa devolvió un error para " + alias);
          guardarFilas(alias, "pressa", [], kmPorAliasPressa.get(alias) || 0);
          return;
        }
        const eventos = (histBody.data && histBody.data.events) || [];
        const puntos = eventos
          .map((e) => ({
            lat: e.location && typeof e.location.lat === "number" ? e.location.lat : null,
            lng: e.location && typeof e.location.lng === "number" ? e.location.lng : null,
            timestamp: e.datetime || null,
            velocidad: e.speed || 0,
          }))
          .filter((p) => p.lat !== null && p.lng !== null && !(p.lat === 0 && p.lng === 0));
        guardarFilas(alias, "pressa", puntos, kmPorAliasPressa.get(alias) || 0);
      } catch (e) {
        console.log("flota_datos_nocturnos: falló la unidad Pressa " + alias + ": " + (e && e.message ? e.message : String(e)));
      }
    });
  } catch (e) {
    console.log("flota_datos_nocturnos: bloque Pressa falló entero: " + (e && e.message ? e.message : String(e)));
  }

  // --- Bloque Megatrans (autocontenido, no aborta si falla) ---
  try {
    const mtApikey = $os.getenv("MEGATRANS_APIKEY");
    const mtUsername = $os.getenv("MEGATRANS_USERNAME");
    const mtPassword = $os.getenv("MEGATRANS_PASSWORD");
    if (!mtApikey || !mtUsername || !mtPassword) {
      throw new Error("Faltan las variables de entorno de Megatrans.");
    }
    const mtApiBase = "https://api.service24gps.com/api/v1/";
    const formBody = (campos) => Object.keys(campos).map((k) => k + "=" + encodeURIComponent(campos[k])).join("&");

    const leerDatosCache = (row) => {
      try { return JSON.parse(row.getString("datos") || "{}"); } catch (e) { return {}; }
    };
    const TOKEN_VIDA_SEGUNDOS = 6 * 3600;
    const TOKEN_MARGEN_SEGUNDOS = 600;
    let tokenRow = null;
    try { tokenRow = dao.findFirstRecordByFilter("pressa_cache", "clave = 'megatrans_token'"); } catch (e) { tokenRow = null; }
    let mtToken = (tokenRow && (ahoraUnix - tokenRow.getInt("actualizado")) < (TOKEN_VIDA_SEGUNDOS - TOKEN_MARGEN_SEGUNDOS)) ? leerDatosCache(tokenRow).token : null;

    if (!mtToken) {
      const tokenRes = $http.send({
        url: mtApiBase + "gettoken", method: "POST", timeout: 20, headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: formBody({ apikey: mtApikey, token: "", username: mtUsername, password: mtPassword }),
      });
      const tokenBody = tokenRes.json || {};
      if (tokenRes.statusCode === 200 && tokenBody.status === 200 && tokenBody.data) {
        mtToken = tokenBody.data;
        const coleccionCache = dao.findCollectionByNameOrId("pressa_cache");
        const registro = tokenRow || new Record(coleccionCache);
        registro.set("clave", "megatrans_token");
        registro.set("datos", { token: mtToken });
        registro.set("actualizado", ahoraUnix);
        dao.saveRecord(registro);
      }
    }
    if (!mtToken) throw new Error("No se pudo autenticar con Megatrans.");

    let vehRow = null;
    try { vehRow = dao.findFirstRecordByFilter("pressa_cache", "clave = 'megatrans_vehiculos_v2'"); } catch (e) { vehRow = null; }
    let flotaMegatrans = (vehRow && (ahoraUnix - vehRow.getInt("actualizado")) < 3600) ? leerDatosCache(vehRow).lista : null;
    if (!flotaMegatrans) {
      const flotaRes = $http.send({
        url: mtApiBase + "vehicleGetAllComplete", method: "POST", timeout: 30, headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: formBody({ apikey: mtApikey, token: mtToken }),
      });
      const flotaBody = flotaRes.json || {};
      if (flotaRes.statusCode === 200 && flotaBody.status === 200 && Array.isArray(flotaBody.data)) {
        flotaMegatrans = flotaBody.data;
        const coleccionCache = dao.findCollectionByNameOrId("pressa_cache");
        const registro = vehRow || new Record(coleccionCache);
        registro.set("clave", "megatrans_vehiculos_v2");
        registro.set("datos", { lista: flotaMegatrans });
        registro.set("actualizado", ahoraUnix);
        dao.saveRecord(registro);
      }
    }
    if (!flotaMegatrans) throw new Error("No se pudo traer la flota de Megatrans.");

    const normalizarPatente = (p) => (p || "").replace(/\s+/g, "").toUpperCase();
    const idgpsPorPatente = new Map();
    flotaMegatrans.forEach((v) => { const p = normalizarPatente(v.patente); if (p && v.idgps) idgpsPorPatente.set(p, v.idgps); });

    const vehiculosMegatrans = dao.findRecordsByFilter("vehiculos", "activo = true && codigo_megatrans != ''", "", 500, 0);
    const resueltos = [];
    vehiculosMegatrans.forEach((veh) => {
      const alias = veh.getString("codigo");
      const idgps = idgpsPorPatente.get(normalizarPatente(veh.getString("patente")));
      if (!idgps) {
        console.log("flota_datos_nocturnos: no se pudo resolver idgps de Megatrans para " + alias);
        guardarFilas(alias, "megatrans", [], 0);
        return;
      }
      resueltos.push({ alias: alias, idgps: idgps });
    });

    // Odómetro de toda la flota Megatrans: 2 llamadas bulk (inicio/fin
    // del rango, todos los equipos juntos) -- mismo método que
    // /api/flota/km-real, no una llamada por unidad.
    function fechaHoraArgentina(unixSeconds) {
      const d = new Date((unixSeconds - 3 * 3600) * 1000);
      const p2 = (n) => String(n).padStart(2, "0");
      return { fecha: d.getUTCFullYear() + "-" + p2(d.getUTCMonth() + 1) + "-" + p2(d.getUTCDate()), hora: p2(d.getUTCHours()) + ":" + p2(d.getUTCMinutes()) + ":" + p2(d.getUTCSeconds()) };
    }
    const equiposCsv = resueltos.map((r) => r.idgps).join(",");
    const pedirOdometros = (fecha, hora) => {
      try {
        const res = $http.send({
          url: mtApiBase + "getOdometer", method: "POST", timeout: 30, headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: formBody({ apikey: mtApikey, token: mtToken, equipo: equiposCsv, fecha: fecha, hora: hora, odometro_gps: "1" }),
        });
        const body = res.json || {};
        const porEquipo = new Map();
        if (res.statusCode === 200 && body.status === 200 && Array.isArray(body.data)) {
          body.data.forEach((entrada) => {
            Object.keys(entrada).forEach((idgps) => {
              const datoEquipo = entrada[idgps];
              if (datoEquipo && datoEquipo.Odometro !== undefined) {
                porEquipo.set(idgps, parseFloat(String(datoEquipo.Odometro).replace(/,/g, "")) / 1000);
              }
            });
          });
        }
        return porEquipo;
      } catch (e) { return new Map(); }
    };
    const { fecha: fechaDesde, hora: horaDesde } = fechaHoraArgentina(desdeUnix);
    const { fecha: fechaHasta, hora: horaHasta } = fechaHoraArgentina(hastaUnix);
    const odometroInicio = resueltos.length > 0 ? pedirOdometros(fechaDesde, horaDesde) : new Map();
    const odometroFin = resueltos.length > 0 ? pedirOdometros(fechaHasta, horaHasta) : new Map();
    const kmPorIdgps = new Map();
    resueltos.forEach((r) => {
      const inicio = odometroInicio.get(r.idgps);
      const fin = odometroFin.get(r.idgps);
      if (inicio !== undefined && fin !== undefined && !isNaN(inicio) && !isNaN(fin) && fin >= inicio) {
        kmPorIdgps.set(r.idgps, fin - inicio);
      }
    });

    // Trazado: de a una unidad por vez (history/get no acepta varios
    // equipos juntos), con una pequeña pausa entre llamadas -- no hay
    // apuro a las 4 AM, aunque tarde 30-40 minutos para 84 unidades.
    const PAUSA_ENTRE_UNIDADES_MS = 1500;
    resueltos.forEach((r) => {
      try {
        const histRes = $http.send({
          url: mtApiBase + "history/get", method: "POST", timeout: 40, headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: formBody({ apikey: mtApikey, token: mtToken, equipo: r.idgps, fechaIni: fechaDesde + " " + horaDesde, fechaFin: fechaHasta + " " + horaHasta, format: "DateTime" }),
        });
        const histBody = histRes.json || {};
        if (histRes.statusCode !== 200 || histBody.status !== 200 || !Array.isArray(histBody.data)) {
          console.log("flota_datos_nocturnos: histórico Megatrans sin datos válidos para " + r.alias);
          guardarFilas(r.alias, "megatrans", [], kmPorIdgps.get(r.idgps) || 0);
          return;
        }
        let puntos = histBody.data
          .map((d) => {
            const lat = parseFloat(d.latitud);
            const lng = parseFloat(d.longitud);
            const fechaHoraTexto = (d.fecha && d.hora) ? (d.fecha + " " + d.hora) : null;
            const m = fechaHoraTexto ? /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(fechaHoraTexto) : null;
            const timestamp = m ? (Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) / 1000 + 3 * 3600) : null;
            return { lat: isNaN(lat) ? null : lat, lng: isNaN(lng) ? null : lng, timestamp: timestamp, velocidad: parseFloat(d.velocidad) || 0 };
          })
          .filter((p) => p.lat !== null && p.lng !== null && !(p.lat === 0 && p.lng === 0));
        puntos.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
        guardarFilas(r.alias, "megatrans", puntos, kmPorIdgps.get(r.idgps) || 0);
      } catch (e) {
        console.log("flota_datos_nocturnos: falló la unidad Megatrans " + r.alias + ": " + (e && e.message ? e.message : String(e)));
        guardarFilas(r.alias, "megatrans", [], kmPorIdgps.get(r.idgps) || 0);
      }
      // Pausa síncrona simple entre llamadas (no hay setTimeout en el JSVM
      // de PocketBase) -- un busy-wait acotado es aceptable acá porque
      // este cron corre solo, sin otros requests esperando esta goroutine.
      const hastaEspera = Date.now() + PAUSA_ENTRE_UNIDADES_MS;
      while (Date.now() < hastaEspera) { /* espera activa breve */ }
    });
  } catch (e) {
    console.log("flota_datos_nocturnos: bloque Megatrans falló entero: " + (e && e.message ? e.message : String(e)));
  }

  // --- Purga de flota_trazado_diario: filas con fecha de hace más de 3 meses ---
  try {
    const hoyArgParaPurga = new Date(ahoraUnix * 1000 - 3 * 3600 * 1000);
    const limitePurga = new Date(Date.UTC(hoyArgParaPurga.getUTCFullYear(), hoyArgParaPurga.getUTCMonth() - 3, hoyArgParaPurga.getUTCDate()));
    const fechaLimite = limitePurga.getUTCFullYear() + "-" + pad(limitePurga.getUTCMonth() + 1) + "-" + pad(limitePurga.getUTCDate());
    const viejos = dao.findRecordsByFilter("flota_trazado_diario", "fecha < {:f}", "", 2000, 0, { f: fechaLimite });
    viejos.forEach((r) => { try { dao.deleteRecord(r); } catch (e) { /* no bloquear la purga del resto por una fila puntual */ } });
    console.log("flota_datos_nocturnos: purgados " + viejos.length + " trazados anteriores a " + fechaLimite);
  } catch (e) {
    console.log("flota_datos_nocturnos: falló la purga de flota_trazado_diario: " + (e && e.message ? e.message : String(e)));
  }
});
```

- [ ] **Step 2: Verificar que el archivo es JS válido**

Run: `node --check pb_hooks/flota_datos_nocturnos.pb.js`
Expected: sin salida.

- [ ] **Step 3: Commit**

```bash
git add pb_hooks/flota_datos_nocturnos.pb.js
git commit -m "feat: job nocturno de las 4 AM que guarda trazado y resumen diario de la flota"
```

**Verificación manual pendiente (no automatizable sin servidor):** desplegar a `pocketbase-test`, confirmar que el servidor corre en UTC (`timedatectl` o `date -u` vs `date` por SSH) — si no es UTC, ajustar la cron expression `"0 7 * * *"` antes de desplegar a producción. Reiniciar PocketBase (los `cronAdd` se registran al bootear) y, para no esperar hasta las 4 AM reales, ejecutar el job manualmente contra staging (ej. un script de un solo uso que llame a la misma lógica, o esperar al disparo real una noche) y confirmar que aparecen filas nuevas en `flota_trazado_diario` y `flota_resumen_diario` para el día anterior, para unidades de los dos proveedores (punto 1 de "Verificación manual" del spec).

---

## Task 3: Cron de reintento de las 6 AM

**Files:**
- Modify: `pb_hooks/flota_datos_nocturnos.pb.js`

**Interfaces:**
- Consumes: mismas colecciones y variables de entorno que Task 2. No importa ninguna función del `cronAdd` de las 4 AM (autocontenido, mismo motivo).
- Produces: un segundo `cronAdd("flota_datos_nocturnos_6am", ...)` en el mismo archivo.

- [ ] **Step 1: Agregar el segundo `cronAdd` al final de `pb_hooks/flota_datos_nocturnos.pb.js`**

Agregar, después del cierre del primer `cronAdd` (después del `});` final del Task 2):

```js

// Reintento único a las 6:00 AM hora Argentina ("0 9 * * *" = 09:00 UTC)
// para las unidades activas que no quedaron con fila en
// flota_resumen_diario para el día de ayer -- sin un tercer intento si
// esto también falla. Duplica la misma lógica de cálculo y de pedido a
// cada proveedor que el cron de las 4 AM (autocontenido, mismo motivo que
// el resto de pb_hooks/ -- no se puede compartir entre cronAdd).
cronAdd("flota_datos_nocturnos_6am", "0 9 * * *", () => {
  const dao = $app.dao();
  const ahoraUnix = Math.floor(Date.now() / 1000);
  const hoyArg = new Date(ahoraUnix * 1000 - 3 * 3600 * 1000);
  const ayerArg = new Date(Date.UTC(hoyArg.getUTCFullYear(), hoyArg.getUTCMonth(), hoyArg.getUTCDate() - 1));
  const pad = (n) => String(n).padStart(2, "0");
  const fechaAyer = ayerArg.getUTCFullYear() + "-" + pad(ayerArg.getUTCMonth() + 1) + "-" + pad(ayerArg.getUTCDate());
  const desdeUnix = Math.floor(Date.UTC(ayerArg.getUTCFullYear(), ayerArg.getUTCMonth(), ayerArg.getUTCDate(), 3, 0, 0) / 1000);
  const hastaUnix = desdeUnix + 86400 - 1;

  const todosActivos = dao.findRecordsByFilter("vehiculos", "activo = true", "", 500, 0);
  const faltantes = [];
  todosActivos.forEach((veh) => {
    const alias = veh.getString("codigo");
    let yaProcesado = null;
    try { yaProcesado = dao.findFirstRecordByFilter("flota_resumen_diario", "alias = {:a} && fecha = {:f}", { a: alias, f: fechaAyer }); } catch (e) { yaProcesado = null; }
    if (!yaProcesado) faltantes.push(veh);
  });
  if (faltantes.length === 0) {
    console.log("flota_datos_nocturnos (6am): no hay unidades pendientes para " + fechaAyer);
    return;
  }
  console.log("flota_datos_nocturnos (6am): reintentando " + faltantes.length + " unidad(es) para " + fechaAyer);

  const UMBRAL_VELOCIDAD_DETENIDO = 3;
  const UMBRAL_DURACION_PARADA_SEGUNDOS = 15 * 60;
  const MAX_GAP_SEGUNDOS = 2 * 3600;
  const MAX_GAP_METROS = 500;
  const UMBRAL_EXCESO_KMH = 100;

  function distanciaMetros(lat1, lng1, lat2, lng2) {
    const R = 6371000;
    const rad = (g) => (g * Math.PI) / 180;
    const dLat = rad(lat2 - lat1);
    const dLng = rad(lng2 - lng1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  }

  function calcularAgregados(puntos) {
    const ordenados = puntos.filter((p) => p.timestamp !== null && p.timestamp !== undefined).sort((a, b) => a.timestamp - b.timestamp);
    if (ordenados.length === 0) {
      return { horas_uso: 0, hora_inicio_actividad: "", hora_fin_actividad: "", paradas_cantidad: 0, paradas_duracion_minutos: 0, velocidad_maxima: 0, minutos_exceso_velocidad: 0, puntos_recibidos: 0 };
    }
    let paradasCantidad = 0;
    let paradasDuracionSeg = 0;
    function cerrarCorridaSiAplica(desde, hasta) {
      const primero = ordenados[desde];
      const ultimo = ordenados[hasta];
      const duracionSeg = ultimo.timestamp - primero.timestamp;
      if (duracionSeg >= UMBRAL_DURACION_PARADA_SEGUNDOS) { paradasCantidad++; paradasDuracionSeg += duracionSeg; }
    }
    let corridaInicio = null;
    for (let i = 0; i < ordenados.length; i++) {
      if (corridaInicio !== null) {
        const anterior = ordenados[i - 1];
        const actual = ordenados[i];
        const gapSeg = actual.timestamp - anterior.timestamp;
        const gapMetros = distanciaMetros(anterior.lat, anterior.lng, actual.lat, actual.lng);
        if (gapSeg > MAX_GAP_SEGUNDOS || gapMetros > MAX_GAP_METROS) { cerrarCorridaSiAplica(corridaInicio, i - 1); corridaInicio = null; }
      }
      const detenido = ordenados[i].velocidad <= UMBRAL_VELOCIDAD_DETENIDO;
      if (detenido && corridaInicio === null) corridaInicio = i;
      else if (!detenido && corridaInicio !== null) { cerrarCorridaSiAplica(corridaInicio, i - 1); corridaInicio = null; }
    }
    if (corridaInicio !== null) cerrarCorridaSiAplica(corridaInicio, ordenados.length - 1);

    let segundosUso = 0;
    let horaInicioActividad = "";
    let horaFinActividad = "";
    let velocidadMaxima = 0;
    let segundosExceso = 0;
    const horaLocal = (unixSeconds) => {
      const d = new Date((unixSeconds - 3 * 3600) * 1000);
      return String(d.getUTCHours()).padStart(2, "0") + ":" + String(d.getUTCMinutes()).padStart(2, "0");
    };
    for (let i = 0; i < ordenados.length; i++) {
      const p = ordenados[i];
      if (p.velocidad > velocidadMaxima) velocidadMaxima = p.velocidad;
      if (p.velocidad > 0) { if (!horaInicioActividad) horaInicioActividad = horaLocal(p.timestamp); horaFinActividad = horaLocal(p.timestamp); }
      if (i > 0) {
        const anterior = ordenados[i - 1];
        const gapSeg = p.timestamp - anterior.timestamp;
        const gapMetros = distanciaMetros(anterior.lat, anterior.lng, p.lat, p.lng);
        if (gapSeg <= MAX_GAP_SEGUNDOS && gapMetros <= MAX_GAP_METROS) {
          if (anterior.velocidad > 0) segundosUso += gapSeg;
          if (anterior.velocidad > UMBRAL_EXCESO_KMH) segundosExceso += gapSeg;
        }
      }
    }
    return {
      horas_uso: Math.round((segundosUso / 3600) * 100) / 100,
      hora_inicio_actividad: horaInicioActividad, hora_fin_actividad: horaFinActividad,
      paradas_cantidad: paradasCantidad, paradas_duracion_minutos: Math.round(paradasDuracionSeg / 60),
      velocidad_maxima: velocidadMaxima, minutos_exceso_velocidad: Math.round(segundosExceso / 60), puntos_recibidos: puntos.length,
    };
  }

  function guardarFilas(alias, proveedor, puntos, km) {
    const agregados = calcularAgregados(puntos);
    try {
      const colTrazado = dao.findCollectionByNameOrId("flota_trazado_diario");
      let filaTrazado = null;
      try { filaTrazado = dao.findFirstRecordByFilter("flota_trazado_diario", "alias = {:a} && fecha = {:f}", { a: alias, f: fechaAyer }); } catch (e) { filaTrazado = null; }
      const registroTrazado = filaTrazado || new Record(colTrazado);
      registroTrazado.set("alias", alias);
      registroTrazado.set("proveedor", proveedor);
      registroTrazado.set("fecha", fechaAyer);
      registroTrazado.set("puntos", puntos);
      dao.saveRecord(registroTrazado);
    } catch (e) { console.log("flota_datos_nocturnos (6am): no se pudo guardar trazado de " + alias); }
    try {
      const colResumen = dao.findCollectionByNameOrId("flota_resumen_diario");
      const registroResumen = new Record(colResumen);
      registroResumen.set("alias", alias);
      registroResumen.set("proveedor", proveedor);
      registroResumen.set("fecha", fechaAyer);
      registroResumen.set("km", km || 0);
      registroResumen.set("horas_uso", agregados.horas_uso);
      registroResumen.set("hora_inicio_actividad", agregados.hora_inicio_actividad);
      registroResumen.set("hora_fin_actividad", agregados.hora_fin_actividad);
      registroResumen.set("paradas_cantidad", agregados.paradas_cantidad);
      registroResumen.set("paradas_duracion_minutos", agregados.paradas_duracion_minutos);
      registroResumen.set("velocidad_maxima", agregados.velocidad_maxima);
      registroResumen.set("minutos_exceso_velocidad", agregados.minutos_exceso_velocidad);
      registroResumen.set("puntos_recibidos", agregados.puntos_recibidos);
      dao.saveRecord(registroResumen);
    } catch (e) { console.log("flota_datos_nocturnos (6am): no se pudo guardar resumen de " + alias); }
  }

  const mtApikey = $os.getenv("MEGATRANS_APIKEY");
  const mtUsername = $os.getenv("MEGATRANS_USERNAME");
  const mtPassword = $os.getenv("MEGATRANS_PASSWORD");
  const mtApiBase = "https://api.service24gps.com/api/v1/";
  const formBody = (campos) => Object.keys(campos).map((k) => k + "=" + encodeURIComponent(campos[k])).join("&");
  const normalizarPatente = (p) => (p || "").replace(/\s+/g, "").toUpperCase();
  function fechaHoraArgentina(unixSeconds) {
    const d = new Date((unixSeconds - 3 * 3600) * 1000);
    const p2 = (n) => String(n).padStart(2, "0");
    return { fecha: d.getUTCFullYear() + "-" + p2(d.getUTCMonth() + 1) + "-" + p2(d.getUTCDate()), hora: p2(d.getUTCHours()) + ":" + p2(d.getUTCMinutes()) + ":" + p2(d.getUTCSeconds()) };
  }
  const leerDatosCache = (row) => { try { return JSON.parse(row.getString("datos") || "{}"); } catch (e) { return {}; } };

  faltantes.forEach((veh) => {
    const alias = veh.getString("codigo");
    const esMegatrans = veh.getString("codigo_megatrans") !== "";
    try {
      if (!esMegatrans) {
        // --- Pressa, una unidad puntual ---
        const base = "https://interno.pressacloud.com/pressa_external_backend/";
        const username = $os.getenv("PRESSA_USERNAME");
        const clientHash = $os.getenv("PRESSA_CLIENT_HASH");
        const passwordHash = $os.getenv("PRESSA_PASSWORD_HASH");
        if (!username || !clientHash || !passwordHash) throw new Error("Faltan variables de entorno de Pressa.");
        const loginRes = $http.send({
          url: base + "ws_user_login.php", method: "POST", headers: { "Content-Type": "application/json" }, timeout: 20,
          body: JSON.stringify({ clientHash: clientHash, password: passwordHash, timestamp: Math.floor(Date.now() / 1000), username: username }),
        });
        const loginBody = loginRes.json || {};
        if (loginRes.statusCode !== 200 || loginBody.errorCode !== 0) throw new Error("Login a Pressa falló.");
        const sessionKey = loginBody.data.sessionKey;

        const distRes = $http.send({
          url: base + "ws_report_fleet_distance.php", method: "POST", headers: { "Content-Type": "application/json" }, timeout: 60,
          body: JSON.stringify({ clientHash: clientHash, sessionKey: sessionKey, timestamp: Math.floor(Date.now() / 1000), startDate: desdeUnix, endDate: hastaUnix }),
        });
        const distBody = distRes.json || {};
        const km = ((distBody.data && distBody.data.vehicles) || []).find((v) => (v.alias || v.name) === alias);

        const monitorRes = $http.send({
          url: base + "ws_monitor_search.php", method: "POST", headers: { "Content-Type": "application/json" }, timeout: 20,
          body: JSON.stringify({ clientHash: clientHash, sessionKey: sessionKey, timestamp: Math.floor(Date.now() / 1000) }),
        });
        const monitorBody = monitorRes.json || {};
        const vehiculoPressa = ((monitorBody.data && monitorBody.data.vehicles) || []).find((v) => (v.vehicle && (v.vehicle.alias || v.vehicle.name)) === alias);
        const vid = vehiculoPressa && vehiculoPressa.vehicle ? vehiculoPressa.vehicle.id : null;
        if (!vid) { guardarFilas(alias, "pressa", [], km ? km.distance : 0); return; }

        const histRes = $http.send({
          url: base + "ws_report_historic.php", method: "POST", headers: { "Content-Type": "application/json" }, timeout: 40,
          body: JSON.stringify({ clientHash: clientHash, sessionKey: sessionKey, timestamp: Math.floor(Date.now() / 1000), vid: vid, startDate: desdeUnix, endDate: hastaUnix, minSpeed: 0, maxSpeed: 250, skip: "0" }),
        });
        const histBody = histRes.json || {};
        const eventos = (histBody.statusCode !== 200 && 0) || (histBody.data && histBody.data.events) || [];
        const puntos = eventos
          .map((e) => ({ lat: e.location && typeof e.location.lat === "number" ? e.location.lat : null, lng: e.location && typeof e.location.lng === "number" ? e.location.lng : null, timestamp: e.datetime || null, velocidad: e.speed || 0 }))
          .filter((p) => p.lat !== null && p.lng !== null && !(p.lat === 0 && p.lng === 0));
        guardarFilas(alias, "pressa", puntos, km ? km.distance : 0);
      } else {
        // --- Megatrans, una unidad puntual ---
        if (!mtApikey || !mtUsername || !mtPassword) throw new Error("Faltan variables de entorno de Megatrans.");
        let tokenRow = null;
        try { tokenRow = dao.findFirstRecordByFilter("pressa_cache", "clave = 'megatrans_token'"); } catch (e) { tokenRow = null; }
        let mtToken = (tokenRow && (ahoraUnix - tokenRow.getInt("actualizado")) < (6 * 3600 - 600)) ? leerDatosCache(tokenRow).token : null;
        if (!mtToken) {
          const tokenRes = $http.send({ url: mtApiBase + "gettoken", method: "POST", timeout: 20, headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: formBody({ apikey: mtApikey, token: "", username: mtUsername, password: mtPassword }) });
          const tokenBody = tokenRes.json || {};
          if (tokenRes.statusCode === 200 && tokenBody.status === 200 && tokenBody.data) {
            mtToken = tokenBody.data;
            const coleccionCache = dao.findCollectionByNameOrId("pressa_cache");
            const registro = tokenRow || new Record(coleccionCache);
            registro.set("clave", "megatrans_token"); registro.set("datos", { token: mtToken }); registro.set("actualizado", ahoraUnix);
            dao.saveRecord(registro);
          }
        }
        if (!mtToken) throw new Error("No se pudo autenticar con Megatrans.");

        let vehRow = null;
        try { vehRow = dao.findFirstRecordByFilter("pressa_cache", "clave = 'megatrans_vehiculos_v2'"); } catch (e) { vehRow = null; }
        const flotaMegatrans = vehRow ? leerDatosCache(vehRow).lista : null;
        const idgps = flotaMegatrans ? (flotaMegatrans.find((v) => normalizarPatente(v.patente) === normalizarPatente(veh.getString("patente"))) || {}).idgps : null;
        if (!idgps) { guardarFilas(alias, "megatrans", [], 0); return; }

        const { fecha: fechaDesde, hora: horaDesde } = fechaHoraArgentina(desdeUnix);
        const { fecha: fechaHasta, hora: horaHasta } = fechaHoraArgentina(hastaUnix);
        const pedirOdometro = (fecha, hora) => {
          try {
            const res = $http.send({ url: mtApiBase + "getOdometer", method: "POST", timeout: 30, headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: formBody({ apikey: mtApikey, token: mtToken, equipo: idgps, fecha: fecha, hora: hora, odometro_gps: "1" }) });
            const body = res.json || {};
            if (res.statusCode === 200 && body.status === 200 && Array.isArray(body.data) && body.data[0] && body.data[0][idgps]) {
              return parseFloat(String(body.data[0][idgps].Odometro).replace(/,/g, "")) / 1000;
            }
            return null;
          } catch (e) { return null; }
        };
        const odoInicio = pedirOdometro(fechaDesde, horaDesde);
        const odoFin = pedirOdometro(fechaHasta, horaHasta);
        const km = (odoInicio !== null && odoFin !== null && odoFin >= odoInicio) ? (odoFin - odoInicio) : 0;

        const histRes = $http.send({ url: mtApiBase + "history/get", method: "POST", timeout: 40, headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: formBody({ apikey: mtApikey, token: mtToken, equipo: idgps, fechaIni: fechaDesde + " " + horaDesde, fechaFin: fechaHasta + " " + horaHasta, format: "DateTime" }) });
        const histBody = histRes.json || {};
        let puntos = [];
        if (histRes.statusCode === 200 && histBody.status === 200 && Array.isArray(histBody.data)) {
          puntos = histBody.data
            .map((d) => {
              const lat = parseFloat(d.latitud);
              const lng = parseFloat(d.longitud);
              const fechaHoraTexto = (d.fecha && d.hora) ? (d.fecha + " " + d.hora) : null;
              const m = fechaHoraTexto ? /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(fechaHoraTexto) : null;
              const timestamp = m ? (Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) / 1000 + 3 * 3600) : null;
              return { lat: isNaN(lat) ? null : lat, lng: isNaN(lng) ? null : lng, timestamp: timestamp, velocidad: parseFloat(d.velocidad) || 0 };
            })
            .filter((p) => p.lat !== null && p.lng !== null && !(p.lat === 0 && p.lng === 0));
          puntos.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
        }
        guardarFilas(alias, "megatrans", puntos, km);
      }
    } catch (e) {
      console.log("flota_datos_nocturnos (6am): reintento de " + alias + " falló de nuevo, queda como hueco: " + (e && e.message ? e.message : String(e)));
    }
  });
});
```

- [ ] **Step 2: Verificar que el archivo completo sigue siendo JS válido**

Run: `node --check pb_hooks/flota_datos_nocturnos.pb.js`
Expected: sin salida.

- [ ] **Step 3: Commit**

```bash
git add pb_hooks/flota_datos_nocturnos.pb.js
git commit -m "feat: cron de reintento a las 6 AM para unidades que fallaron a las 4 AM"
```

**Verificación manual pendiente:** apagar/simular la falla de una unidad puntual durante la corrida de las 4 AM (ej. comentar momentáneamente sus credenciales, o esperar una falla real) y confirmar que a las 6 AM esa unidad queda con su fila de resumen completada, sin que el resto se haya vuelto a procesar (punto 2 de "Verificación manual" del spec).

---

## Task 4: Pantalla "Reportes"

**Files:**
- Create: `web/src/pages/flota/satelital/agruparResumen.ts`
- Test: `web/src/pages/flota/satelital/agruparResumen.test.ts`
- Create: `web/src/pages/flota/satelital/ReportesTab.tsx`
- Modify: `web/src/pages/flota/satelital/PosicionFlotaPage.tsx`
- Modify: `web/src/lib/ayudaContenido.ts`

**Interfaces:**
- Consumes: colección `flota_resumen_diario` (Task 1) vía `pb.collection('flota_resumen_diario').getFullList<FilaResumenDiario>(...)`, con los campos exactos definidos en Task 1 (`alias`, `proveedor`, `fecha`, `km`, `horas_uso`, `hora_inicio_actividad`, `hora_fin_actividad`, `paradas_cantidad`, `paradas_duracion_minutos`, `velocidad_maxima`, `minutos_exceso_velocidad`, `puntos_recibidos`).
- Consumes: `VehiculoPressa` de `web/src/pages/flota/satelital/types.ts` (para el selector de unidad, mismo patrón que `RecorridoTab.tsx:111,118`).
- Produces: `agruparResumen(filas: FilaResumenDiario[], modo: 'dia' | 'semana' | 'mes'): FilaAgrupada[]` exportado de `agruparResumen.ts` — ninguna otra tarea lo consume, pero queda como función pura testeable.
- Produces: componente `ReportesTab({ vehiculos }: { vehiculos: VehiculoPressa[] })`, mismo patrón de props que `RecorridoTab` (`RecorridoTab.tsx:104`).

- [ ] **Step 1: Escribir el test de `agruparResumen` (falla primero)**

Crear `web/src/pages/flota/satelital/agruparResumen.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { agruparResumen, type FilaResumenDiario } from './agruparResumen';

function fila(f: Partial<FilaResumenDiario> & { fecha: string }): FilaResumenDiario {
  return {
    alias: 'T100', proveedor: 'pressa', km: 0, horas_uso: 0,
    hora_inicio_actividad: '', hora_fin_actividad: '',
    paradas_cantidad: 0, paradas_duracion_minutos: 0,
    velocidad_maxima: 0, minutos_exceso_velocidad: 0, puntos_recibidos: 0,
    ...f,
  };
}

describe('agruparResumen', () => {
  it('modo dia devuelve una fila por cada fila de entrada, sin modificar los valores', () => {
    const filas = [fila({ fecha: '2026-12-01', km: 100, velocidad_maxima: 80 }), fila({ fecha: '2026-12-02', km: 50, velocidad_maxima: 110 })];
    const resultado = agruparResumen(filas, 'dia');
    expect(resultado).toHaveLength(2);
    expect(resultado[0]).toMatchObject({ periodo: '2026-12-01', km: 100, velocidad_maxima: 80 });
    expect(resultado[1]).toMatchObject({ periodo: '2026-12-02', km: 50, velocidad_maxima: 110 });
  });

  it('modo semana suma km/horas_uso/paradas/minutos_exceso y toma el maximo de velocidad_maxima dentro de la misma semana ISO', () => {
    // 2026-12-01 es martes, 2026-12-03 es jueves -- misma semana ISO.
    const filas = [
      fila({ fecha: '2026-12-01', km: 100, horas_uso: 5, paradas_cantidad: 2, paradas_duracion_minutos: 30, velocidad_maxima: 80, minutos_exceso_velocidad: 0 }),
      fila({ fecha: '2026-12-03', km: 50, horas_uso: 3, paradas_cantidad: 1, paradas_duracion_minutos: 10, velocidad_maxima: 110, minutos_exceso_velocidad: 4 }),
    ];
    const resultado = agruparResumen(filas, 'semana');
    expect(resultado).toHaveLength(1);
    expect(resultado[0]).toMatchObject({ km: 150, horas_uso: 8, paradas_cantidad: 3, paradas_duracion_minutos: 40, velocidad_maxima: 110, minutos_exceso_velocidad: 4 });
  });

  it('modo mes agrupa por año-mes sin importar el dia', () => {
    const filas = [fila({ fecha: '2026-12-01', km: 100 }), fila({ fecha: '2026-12-28', km: 200 }), fila({ fecha: '2027-01-02', km: 10 })];
    const resultado = agruparResumen(filas, 'mes');
    expect(resultado).toHaveLength(2);
    expect(resultado.find((r) => r.periodo === '2026-12')).toMatchObject({ km: 300 });
    expect(resultado.find((r) => r.periodo === '2027-01')).toMatchObject({ km: 10 });
  });

  it('filas vacias devuelven array vacio', () => {
    expect(agruparResumen([], 'dia')).toEqual([]);
    expect(agruparResumen([], 'semana')).toEqual([]);
    expect(agruparResumen([], 'mes')).toEqual([]);
  });
});
```

- [ ] **Step 2: Correr el test para confirmar que falla**

Run (desde `web/`): `npx vitest run src/pages/flota/satelital/agruparResumen.test.ts`
Expected: FAIL — `Cannot find module './agruparResumen'` (el archivo todavía no existe).

- [ ] **Step 3: Escribir `web/src/pages/flota/satelital/agruparResumen.ts`**

```ts
export interface FilaResumenDiario {
  alias: string;
  proveedor: 'pressa' | 'megatrans';
  fecha: string; // YYYY-MM-DD
  km: number;
  horas_uso: number;
  hora_inicio_actividad: string;
  hora_fin_actividad: string;
  paradas_cantidad: number;
  paradas_duracion_minutos: number;
  velocidad_maxima: number;
  minutos_exceso_velocidad: number;
  puntos_recibidos: number;
}

export interface FilaAgrupada {
  periodo: string; // "YYYY-MM-DD" (día), "YYYY-Www" (semana) o "YYYY-MM" (mes)
  km: number;
  horas_uso: number;
  paradas_cantidad: number;
  paradas_duracion_minutos: number;
  velocidad_maxima: number;
  minutos_exceso_velocidad: number;
}

// Semana ISO-8601 (lunes a domingo), identificada como "YYYY-Www" -- mismo
// criterio estándar que evita que una semana quede repartida de forma
// ambigua entre dos años en el cambio de año.
function claveSemanaISO(fecha: string): string {
  const [y, m, d] = fecha.split('-').map(Number);
  const fechaUtc = new Date(Date.UTC(y, m - 1, d));
  const diaIso = (fechaUtc.getUTCDay() + 6) % 7; // 0 = lunes
  fechaUtc.setUTCDate(fechaUtc.getUTCDate() - diaIso + 3); // jueves de esa semana
  const primerJueves = new Date(Date.UTC(fechaUtc.getUTCFullYear(), 0, 4));
  const numeroSemana = 1 + Math.round(((fechaUtc.getTime() - primerJueves.getTime()) / 86400000 - 3 + ((primerJueves.getUTCDay() + 6) % 7)) / 7);
  return `${fechaUtc.getUTCFullYear()}-W${String(numeroSemana).padStart(2, '0')}`;
}

// Agrupa filas diarias de flota_resumen_diario por día/semana/mes: la
// mayoría de los campos se SUMAN entre los días del período, y
// velocidad_maxima se queda con el PICO más alto -- criterio aprobado en
// docs/superpowers/specs/2026-12-29-flota-datos-nocturnos-reportes-design.md.
export function agruparResumen(filas: FilaResumenDiario[], modo: 'dia' | 'semana' | 'mes'): FilaAgrupada[] {
  if (modo === 'dia') {
    return [...filas]
      .sort((a, b) => a.fecha.localeCompare(b.fecha))
      .map((f) => ({
        periodo: f.fecha,
        km: f.km,
        horas_uso: f.horas_uso,
        paradas_cantidad: f.paradas_cantidad,
        paradas_duracion_minutos: f.paradas_duracion_minutos,
        velocidad_maxima: f.velocidad_maxima,
        minutos_exceso_velocidad: f.minutos_exceso_velocidad,
      }));
  }

  const claveDe = modo === 'semana' ? claveSemanaISO : (fecha: string) => fecha.slice(0, 7);
  const porPeriodo = new Map<string, FilaAgrupada>();
  for (const f of filas) {
    const periodo = claveDe(f.fecha);
    const acumulado = porPeriodo.get(periodo);
    if (!acumulado) {
      porPeriodo.set(periodo, {
        periodo,
        km: f.km,
        horas_uso: f.horas_uso,
        paradas_cantidad: f.paradas_cantidad,
        paradas_duracion_minutos: f.paradas_duracion_minutos,
        velocidad_maxima: f.velocidad_maxima,
        minutos_exceso_velocidad: f.minutos_exceso_velocidad,
      });
    } else {
      acumulado.km += f.km;
      acumulado.horas_uso += f.horas_uso;
      acumulado.paradas_cantidad += f.paradas_cantidad;
      acumulado.paradas_duracion_minutos += f.paradas_duracion_minutos;
      acumulado.minutos_exceso_velocidad += f.minutos_exceso_velocidad;
      if (f.velocidad_maxima > acumulado.velocidad_maxima) acumulado.velocidad_maxima = f.velocidad_maxima;
    }
  }
  return [...porPeriodo.values()].sort((a, b) => a.periodo.localeCompare(b.periodo));
}
```

- [ ] **Step 4: Correr el test para confirmar que pasa**

Run (desde `web/`): `npx vitest run src/pages/flota/satelital/agruparResumen.test.ts`
Expected: 4 tests PASS.

- [ ] **Step 5: Escribir `web/src/pages/flota/satelital/ReportesTab.tsx`**

```tsx
import { useEffect, useState } from 'react';
import { pb } from '../../../lib/pb';
import { useToast } from '../../../lib/ToastContext';
import { isoDate } from '../../../lib/format';
import { type VehiculoPressa, num } from './types';
import { agruparResumen, type FilaResumenDiario } from './agruparResumen';

type Modo = 'dia' | 'semana' | 'mes';

const UMBRAL_EXCESO_KMH = 100;

export function ReportesTab({ vehiculos }: { vehiculos: VehiculoPressa[] }) {
  const toast = useToast();
  const now = new Date();

  const [alias, setAlias] = useState('');
  const [modo, setModo] = useState<Modo>('dia');
  const [desde, setDesde] = useState(isoDate(new Date(now.getFullYear(), now.getMonth(), 1)));
  const [hasta, setHasta] = useState(isoDate(now));
  const [loading, setLoading] = useState(false);
  const [filas, setFilas] = useState<FilaResumenDiario[] | null>(null);

  const ordenados = [...vehiculos].sort((a, b) => a.alias.localeCompare(b.alias));

  useEffect(() => {
    if (!alias && ordenados.length > 0) setAlias(ordenados[0].alias);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vehiculos]);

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
              {ordenados.map((v) => <option key={v.id} value={v.alias}>{v.alias} ({v.patente}) · {v.proveedor === 'megatrans' ? 'M' : 'P'}</option>)}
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
```

- [ ] **Step 6: Registrar la pestaña en `PosicionFlotaPage.tsx`**

En `web/src/pages/flota/satelital/PosicionFlotaPage.tsx`, reemplazar el import de `KmRealTab` y el array `TABS`:

```tsx
import { KmRealTab } from './KmRealTab';
import { ReportesTab } from './ReportesTab';
```

```tsx
const TABS = [
  { id: 'mapa', label: 'Mapa en vivo' },
  { id: 'recorrido', label: 'Recorrido histórico' },
  { id: 'km', label: 'Km real' },
  { id: 'reportes', label: 'Reportes' },
];
```

Y en el bloque final del componente (línea 92-98 actual), agregar el render de la pestaña nueva:

```tsx
      {tab === 'km' && <KmRealTab />}
      {tab !== 'km' && cargado && (
        <>
          {tab === 'mapa' && <MapaTab vehiculos={vehiculos} />}
          {tab === 'recorrido' && <RecorridoTab vehiculos={vehiculos} />}
          {tab === 'reportes' && <ReportesTab vehiculos={vehiculos} />}
        </>
      )}
```

`ReportesTab` no necesita datos en vivo de `/api/flota/pressa/monitor` para funcionar (lee `flota_resumen_diario` directo), pero recibe `vehiculos` igual que `RecorridoTab` porque ya está disponible en el componente padre y sirve para armar el selector de unidad con alias+patente+proveedor sin pedir nada más. Como "reportes" no es `'km'`, el `useEffect` existente en `PosicionFlotaPage.tsx:49-57` ya dispara `buscar()` una vez al entrar a esta pestaña (sin intervalo, igual que "recorrido") — no hace falta tocar ese `useEffect`.

- [ ] **Step 7: Actualizar la ayuda contextual de `flota_posicion`**

En `web/src/lib/ayudaContenido.ts`, reemplazar el bloque `flota_posicion` (líneas 183-196 actuales):

```ts
  flota_posicion: {
    titulo: 'Posición de Flota',
    resumen: 'Monitoreo satelital de los camiones en vivo, conectado con los sistemas externos Pressa y Megatrans.',
    pasos: [
      'Tiene 4 pestañas: Mapa en vivo, Recorrido histórico, Km real y Reportes.',
      '"Mapa en vivo" se actualiza sola cada 1 minuto mientras estás en esa pestaña — no hace falta refrescar la página.',
      '"Recorrido histórico" te deja elegir un vehículo y ver por dónde anduvo.',
      '"Km real" arma un reporte de kilómetros recorridos, independiente de las otras pestañas.',
      '"Reportes" muestra, por unidad, km/horas de uso/paradas/velocidad agrupados por día, semana o mes — sale de los datos que el sistema guarda solo todas las noches, no de una consulta en vivo.',
    ],
    tips: [
      'La actualización automática solo corre en la pestaña que tenés abierta — al cambiar de pestaña se corta la de antes y arranca la nueva.',
      'En "Reportes", si una unidad no tiene datos para un día puntual, es porque el guardado nocturno de esa noche falló para esa unidad — se reintenta una vez a las 6 AM, pero puede quedar un hueco real si vuelve a fallar.',
    ],
  },
```

- [ ] **Step 8: Correr lint, typecheck y la suite completa de tests**

Run (desde `web/`): `npm run lint && npx tsc -b && npm run test`
Expected: lint sin errores nuevos, `tsc -b` sin errores, todos los tests (incluidos los 4 nuevos de `agruparResumen.test.ts`) en PASS.

- [ ] **Step 9: Commit**

```bash
git add web/src/pages/flota/satelital/agruparResumen.ts web/src/pages/flota/satelital/agruparResumen.test.ts web/src/pages/flota/satelital/ReportesTab.tsx web/src/pages/flota/satelital/PosicionFlotaPage.tsx web/src/lib/ayudaContenido.ts
git commit -m "feat: pestaña Reportes de Posición de Flota (KPIs + tabla por día/semana/mes)"
```

**Verificación manual pendiente:** una vez que Task 2/3 ya hayan guardado datos reales en staging, abrir la pestaña Reportes, elegir una unidad con datos ya guardados, cambiar entre Día/Semana/Mes y confirmar que los números y el agrupado tienen sentido (punto 3 de "Verificación manual" del spec).

---

## Task 5: Recorrido histórico lee de lo guardado

**Files:**
- Modify: `pb_hooks/pressa.pb.js`
- Modify: `web/src/pages/flota/satelital/RecorridoTab.tsx`

**Interfaces:**
- Consumes: colección `flota_trazado_diario` (Task 1).
- Consumes: `VehiculoPressa.alias` (ya existe en `types.ts:5`) para mandar el parámetro `alias` nuevo.
- No cambia el shape de la respuesta de `/api/flota/pressa/historico/:vid/:desde/:hasta` ni de `/api/flota/megatrans/historico/:idgps/:desde/:hasta` (siguen devolviendo `{ total, puntos, resumen }`) — solo agregan de dónde sale `puntos`.

- [ ] **Step 1: Cambiar la firma de la ruta de Pressa en `pb_hooks/pressa.pb.js`**

Reemplazar la firma de la ruta para aceptar el parámetro `alias` (línea 462 actual: `routerAdd("GET", "/api/flota/pressa/historico/:vid/:desde/:hasta", (c) => {`) por:

```js
routerAdd("GET", "/api/flota/pressa/historico/:vid/:desde/:hasta/:alias", (c) => {
```

El resto del cuerpo de la función se reemplaza entero en el Step 2 siguiente.

- [ ] **Step 2: Reescribir el cuerpo completo de la ruta de Pressa para combinar guardado + en vivo**

Reemplazar TODO el cuerpo de la función (desde `const vid = c.pathParam("vid");` hasta el `}, $apis.requireRecordAuth("usuarios"));` de cierre de esta ruta) por:

```js
  const vid = c.pathParam("vid");
  const startDate = parseInt(c.pathParam("desde"), 10);
  const endDate = parseInt(c.pathParam("hasta"), 10);
  const alias = c.pathParam("alias") || "";
  if (!vid || !startDate || !endDate) {
    return c.json(400, { message: "Faltan vid/desde/hasta." });
  }
  const RANGO_MAXIMO_DIAS_POR_LLAMADA = 5;
  const diasPedidos = Math.ceil((endDate - startDate) / 86400);
  if (diasPedidos > RANGO_MAXIMO_DIAS_POR_LLAMADA) {
    return c.json(400, { message: "Este tramo es de " + diasPedidos + " días — cada llamada acepta hasta " + RANGO_MAXIMO_DIAS_POR_LLAMADA + " días." });
  }

  const dao = $app.dao();
  const pad = (n) => String(n).padStart(2, "0");

  // Días (hora Argentina) ya guardados por el job nocturno para este
  // alias, dentro del rango pedido. El resto del rango (huecos puntuales,
  // o el día de hoy, que el job nocturno todavía no corrió) se pide en
  // vivo a Pressa, como ya hacía esta ruta antes de este cambio.
  const puntosGuardados = [];
  const diasSinGuardar = []; // array de "YYYY-MM-DD" que faltan
  if (alias) {
    const d = new Date((startDate - 3 * 3600) * 1000);
    const finArg = new Date((endDate - 3 * 3600) * 1000);
    while (d.getTime() <= finArg.getTime()) {
      const fechaDia = d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate());
      try {
        const fila = dao.findFirstRecordByFilter("flota_trazado_diario", "alias = {:a} && fecha = {:f}", { a: alias, f: fechaDia });
        // record.get("puntos") en un record RELEÍDO de la base no
        // devuelve el array ya interpretado, devuelve los bytes crudos
        // del JSON guardado -- mismo problema ya documentado en el resto
        // de este archivo (ver el bloque Megatrans de /monitor), resuelto
        // igual con getString()+JSON.parse().
        let guardados = [];
        try { guardados = JSON.parse(fila.getString("puntos") || "[]"); } catch (e) { guardados = []; }
        guardados.forEach((p) => puntosGuardados.push(p));
      } catch (e) {
        diasSinGuardar.push(fechaDia);
      }
      d.setUTCDate(d.getUTCDate() + 1);
    }
  } else {
    // Sin alias (llamada vieja, o frontend desactualizado): se pide todo
    // en vivo, mismo comportamiento que antes de este cambio.
    diasSinGuardar.push("__todo_en_vivo__");
  }

  let puntosEnVivo = [];
  let resumenEnVivo = { distanciaKm: 0, velocidadMax: 0, velocidadPromedio: 0 };
  if (diasSinGuardar.length > 0) {
    // Rango en vivo a pedir: si falta algún día, se pide TODO el rango
    // pedido en vivo igual (más simple y robusto que pedir sub-tramos
    // salteados) -- los puntos ya guardados de los días que sí estaban se
    // usan de todas formas, y al combinar con dedup por timestamp no se
    // duplican entre sí.
    const base = "https://interno.pressacloud.com/pressa_external_backend/";
    const username = $os.getenv("PRESSA_USERNAME");
    const clientHash = $os.getenv("PRESSA_CLIENT_HASH");
    const passwordHash = $os.getenv("PRESSA_PASSWORD_HASH");
    if (!username || !clientHash || !passwordHash) {
      return c.json(502, { message: "Faltan las variables de entorno PRESSA_USERNAME / PRESSA_CLIENT_HASH / PRESSA_PASSWORD_HASH en el servidor." });
    }
    let loginRes;
    for (let intento = 1; intento <= 2 && !loginRes; intento++) {
      try {
        loginRes = $http.send({
          url: base + "ws_user_login.php", method: "POST", headers: { "Content-Type": "application/json" },
          timeout: intento === 1 ? 20 : 35,
          body: JSON.stringify({ clientHash: clientHash, password: passwordHash, timestamp: Math.floor(Date.now() / 1000), username: username }),
        });
      } catch (e) {
        if (intento === 2) return c.json(502, { message: "No se pudo conectar con Pressa (login): " + (e && e.message ? e.message : String(e)) });
      }
    }
    const loginBody = loginRes.json || {};
    if (loginRes.statusCode !== 200 || loginBody.errorCode !== 0) {
      return c.json(502, { message: "Login a Pressa falló: " + (loginBody.displayMsg || ("HTTP " + loginRes.statusCode)) });
    }
    const sessionKey = loginBody.data.sessionKey;

    let histRes;
    try {
      histRes = $http.send({
        url: base + "ws_report_historic.php", method: "POST", headers: { "Content-Type": "application/json" }, timeout: 40,
        body: JSON.stringify({ clientHash: clientHash, sessionKey: sessionKey, timestamp: Math.floor(Date.now() / 1000), vid: vid, startDate: startDate, endDate: endDate, minSpeed: 0, maxSpeed: 250, skip: "0" }),
      });
    } catch (e) {
      return c.json(502, { message: "No se pudo conectar con Pressa (histórico): " + (e && e.message ? e.message : String(e)) });
    }
    const histBody = histRes.json || {};
    if (histRes.statusCode !== 200 || histBody.errorCode !== 0) {
      return c.json(502, { message: "Pressa devolvió un error: " + (histBody.displayMsg || ("HTTP " + histRes.statusCode)) });
    }
    const data = histBody.data || {};
    const eventos = data.events || [];
    puntosEnVivo = eventos
      .map((e) => ({ lat: e.location && typeof e.location.lat === "number" ? e.location.lat : null, lng: e.location && typeof e.location.lng === "number" ? e.location.lng : null, timestamp: e.datetime || null, velocidad: e.speed || 0 }))
      .filter((p) => p.lat !== null && p.lng !== null && !(p.lat === 0 && p.lng === 0));
    const general = data.general || {};
    resumenEnVivo = { distanciaKm: general.totalDist || 0, velocidadMax: general.maxSpeed || 0, velocidadPromedio: general.midSpeed || 0 };
  }

  // Combinar guardado + en vivo, dedup por timestamp (si un día estaba
  // tanto guardado como en el rango en vivo pedido de más arriba, no se
  // duplica) y orden ascendente por tiempo.
  const vistos = new Set();
  let puntos = [...puntosGuardados, ...puntosEnVivo].filter((p) => {
    const clave = p.timestamp + "|" + p.lat + "|" + p.lng;
    if (vistos.has(clave)) return false;
    vistos.add(clave);
    return true;
  });
  puntos.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));

  const MAX_PUNTOS = 4000;
  if (puntos.length > MAX_PUNTOS) {
    const paso = Math.ceil(puntos.length / MAX_PUNTOS);
    const afinados = puntos.filter((_, i) => i % paso === 0);
    const ultimo = puntos[puntos.length - 1];
    if (afinados[afinados.length - 1] !== ultimo) afinados.push(ultimo);
    puntos = afinados;
  }

  const velocidadesTodas = puntos.map((p) => p.velocidad).filter((v) => typeof v === "number" && !isNaN(v));
  const resumen = puntosGuardados.length > 0
    ? {
        // Si hubo algo guardado, el resumen se recalcula sobre el total
        // combinado (el resumen que trae Pressa en vivo es solo del
        // tramo en vivo pedido, no del total) -- mismo criterio de
        // cálculo que ya usa la ruta de Megatrans más abajo en este
        // archivo (que siempre calculó su propio resumen, nunca confió
        // en uno ajeno).
        distanciaKm: resumenEnVivo.distanciaKm, // el total de km real sigue saliendo de /api/flota/km-real, no de acá (mismo criterio que antes)
        velocidadMax: velocidadesTodas.length ? Math.max(...velocidadesTodas) : 0,
        velocidadPromedio: velocidadesTodas.length ? (velocidadesTodas.reduce((a, b) => a + b, 0) / velocidadesTodas.length) : 0,
      }
    : resumenEnVivo;

  return c.json(200, { total: puntos.length, puntos: puntos, resumen: resumen });
}, $apis.requireRecordAuth("usuarios"));
```

- [ ] **Step 3: Aplicar el mismo cambio a la ruta de Megatrans**

Reemplazar la firma (línea 615 actual: `routerAdd("GET", "/api/flota/megatrans/historico/:idgps/:desde/:hasta", (c) => {`) por:

```js
routerAdd("GET", "/api/flota/megatrans/historico/:idgps/:desde/:hasta/:alias", (c) => {
```

Y reemplazar el cuerpo completo de esta ruta (desde `const idgps = c.pathParam("idgps");` hasta el `}, $apis.requireRecordAuth("usuarios"));` de cierre) por:

```js
  const idgps = c.pathParam("idgps");
  const startDate = parseInt(c.pathParam("desde"), 10);
  const endDate = parseInt(c.pathParam("hasta"), 10);
  const alias = c.pathParam("alias") || "";
  if (!idgps || !startDate || !endDate) {
    return c.json(400, { message: "Faltan idgps/desde/hasta." });
  }
  const RANGO_MAXIMO_DIAS_POR_LLAMADA = 10;
  const diasPedidos = Math.ceil((endDate - startDate) / 86400);
  if (diasPedidos > RANGO_MAXIMO_DIAS_POR_LLAMADA) {
    return c.json(400, { message: "Este tramo es de " + diasPedidos + " días — cada llamada acepta hasta " + RANGO_MAXIMO_DIAS_POR_LLAMADA + " días." });
  }

  const dao = $app.dao();
  const pad = (n) => String(n).padStart(2, "0");

  const puntosGuardados = [];
  const diasSinGuardar = [];
  if (alias) {
    const d = new Date((startDate - 3 * 3600) * 1000);
    const finArg = new Date((endDate - 3 * 3600) * 1000);
    while (d.getTime() <= finArg.getTime()) {
      const fechaDia = d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate());
      try {
        const fila = dao.findFirstRecordByFilter("flota_trazado_diario", "alias = {:a} && fecha = {:f}", { a: alias, f: fechaDia });
        // record.get("puntos") en un record RELEÍDO de la base no
        // devuelve el array ya interpretado, devuelve los bytes crudos
        // del JSON guardado -- mismo problema ya documentado en el resto
        // de este archivo (ver el bloque Megatrans de /monitor), resuelto
        // igual con getString()+JSON.parse().
        let guardados = [];
        try { guardados = JSON.parse(fila.getString("puntos") || "[]"); } catch (e) { guardados = []; }
        guardados.forEach((p) => puntosGuardados.push(p));
      } catch (e) {
        diasSinGuardar.push(fechaDia);
      }
      d.setUTCDate(d.getUTCDate() + 1);
    }
  } else {
    diasSinGuardar.push("__todo_en_vivo__");
  }

  let puntosEnVivo = [];
  if (diasSinGuardar.length > 0) {
    const mtApikey = $os.getenv("MEGATRANS_APIKEY");
    const mtUsername = $os.getenv("MEGATRANS_USERNAME");
    const mtPassword = $os.getenv("MEGATRANS_PASSWORD");
    if (!mtApikey || !mtUsername || !mtPassword) {
      return c.json(502, { message: "Faltan las variables de entorno MEGATRANS_APIKEY / MEGATRANS_USERNAME / MEGATRANS_PASSWORD en el servidor." });
    }
    const mtApiBase = "https://api.service24gps.com/api/v1/";
    const formBody = (campos) => Object.keys(campos).map((k) => k + "=" + encodeURIComponent(campos[k])).join("&");
    const ahoraUnix = Math.floor(Date.now() / 1000);
    const leerDatosCache = (row) => { try { return JSON.parse(row.getString("datos") || "{}"); } catch (e) { return {}; } };

    const TOKEN_VIDA_SEGUNDOS = 6 * 3600;
    const TOKEN_MARGEN_SEGUNDOS = 600;
    let tokenRow = null;
    try { tokenRow = dao.findFirstRecordByFilter("pressa_cache", "clave = 'megatrans_token'"); } catch (e) { tokenRow = null; }
    let mtToken = (tokenRow && (ahoraUnix - tokenRow.getInt("actualizado")) < (TOKEN_VIDA_SEGUNDOS - TOKEN_MARGEN_SEGUNDOS)) ? leerDatosCache(tokenRow).token : null;
    const invalidarTokenMegatransCache = () => {
      try {
        const filaVieja = tokenRow || dao.findFirstRecordByFilter("pressa_cache", "clave = 'megatrans_token'");
        if (filaVieja) { filaVieja.set("actualizado", 0); dao.saveRecord(filaVieja); }
      } catch (e) { /* no bloquear el flujo principal por esto */ }
    };
    if (!mtToken) {
      try {
        const tokenRes = $http.send({ url: mtApiBase + "gettoken", method: "POST", timeout: 20, headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: formBody({ apikey: mtApikey, token: "", username: mtUsername, password: mtPassword }) });
        const tokenBody = tokenRes.json || {};
        if (tokenRes.statusCode === 200 && tokenBody.status === 200 && tokenBody.data) {
          mtToken = tokenBody.data;
          const coleccionCache = dao.findCollectionByNameOrId("pressa_cache");
          const registro = tokenRow || new Record(coleccionCache);
          registro.set("clave", "megatrans_token"); registro.set("datos", { token: mtToken }); registro.set("actualizado", ahoraUnix);
          dao.saveRecord(registro);
        }
      } catch (e) { mtToken = null; }
    }
    if (!mtToken) return c.json(502, { message: "No se pudo autenticar con Megatrans." });

    function fechaHoraArgentina(unixSeconds) {
      const d = new Date((unixSeconds - 3 * 3600) * 1000);
      return { fecha: d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate()), hora: pad(d.getUTCHours()) + ":" + pad(d.getUTCMinutes()) + ":" + pad(d.getUTCSeconds()) };
    }
    const { fecha: fechaDesde, hora: horaDesde } = fechaHoraArgentina(startDate);
    const { fecha: fechaHasta, hora: horaHasta } = fechaHoraArgentina(endDate);

    let histRes;
    try {
      histRes = $http.send({
        url: mtApiBase + "history/get", method: "POST", timeout: 40, headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: formBody({ apikey: mtApikey, token: mtToken, equipo: idgps, fechaIni: fechaDesde + " " + horaDesde, fechaFin: fechaHasta + " " + horaHasta, format: "DateTime" }),
      });
    } catch (e) {
      return c.json(502, { message: "No se pudo conectar con Megatrans (histórico): " + (e && e.message ? e.message : String(e)) });
    }
    const histBody = histRes.json || {};
    if (histRes.statusCode !== 200 || histBody.status !== 200) {
      invalidarTokenMegatransCache();
      return c.json(502, { message: "Megatrans devolvió un error: HTTP " + histRes.statusCode });
    }
    if (!Array.isArray(histBody.data)) {
      const mensaje = (histBody.data && histBody.data.error) || "formato de respuesta inesperado";
      return c.json(502, { message: "Megatrans no pudo traer el histórico: " + mensaje });
    }
    const decodificarEntidadesHtml = (s) => String(s || "")
      .replace(/&aacute;/g, "á").replace(/&eacute;/g, "é").replace(/&iacute;/g, "í")
      .replace(/&oacute;/g, "ó").replace(/&uacute;/g, "ú").replace(/&ntilde;/g, "ñ")
      .replace(/&Aacute;/g, "Á").replace(/&Eacute;/g, "É").replace(/&Iacute;/g, "Í")
      .replace(/&Oacute;/g, "Ó").replace(/&Uacute;/g, "Ú").replace(/&Ntilde;/g, "Ñ")
      .replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"');
    puntosEnVivo = histBody.data
      .map((d) => {
        const lat = parseFloat(d.latitud);
        const lng = parseFloat(d.longitud);
        const fechaHoraTexto = (d.fecha && d.hora) ? (d.fecha + " " + d.hora) : null;
        const m = fechaHoraTexto ? /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(fechaHoraTexto) : null;
        const timestamp = m ? (Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) / 1000 + 3 * 3600) : null;
        return { lat: isNaN(lat) ? null : lat, lng: isNaN(lng) ? null : lng, timestamp: timestamp, velocidad: parseFloat(d.velocidad) || 0, domicilio: d.domicilio ? decodificarEntidadesHtml(d.domicilio) : null };
      })
      .filter((p) => p.lat !== null && p.lng !== null && !(p.lat === 0 && p.lng === 0));
  }

  const vistos = new Set();
  let puntos = [...puntosGuardados, ...puntosEnVivo].filter((p) => {
    const clave = p.timestamp + "|" + p.lat + "|" + p.lng;
    if (vistos.has(clave)) return false;
    vistos.add(clave);
    return true;
  });
  puntos.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));

  const velocidades = puntos.map((p) => p.velocidad).filter((v) => typeof v === "number" && !isNaN(v));
  const velocidadMax = velocidades.length ? Math.max(...velocidades) : 0;
  const velocidadPromedio = velocidades.length ? (velocidades.reduce((a, b) => a + b, 0) / velocidades.length) : 0;

  const MAX_PUNTOS = 4000;
  if (puntos.length > MAX_PUNTOS) {
    const paso = Math.ceil(puntos.length / MAX_PUNTOS);
    const afinados = puntos.filter((_, i) => i % paso === 0);
    const ultimo = puntos[puntos.length - 1];
    if (afinados[afinados.length - 1] !== ultimo) afinados.push(ultimo);
    puntos = afinados;
  }

  return c.json(200, { total: puntos.length, puntos: puntos, resumen: { distanciaKm: 0, velocidadMax: velocidadMax, velocidadPromedio: velocidadPromedio } });
}, $apis.requireRecordAuth("usuarios"));
```

- [ ] **Step 4: Verificar que `pb_hooks/pressa.pb.js` es JS válido**

Run: `node --check pb_hooks/pressa.pb.js`
Expected: sin salida.

- [ ] **Step 5: Actualizar `RecorridoTab.tsx` para mandar `alias`**

En `web/src/pages/flota/satelital/RecorridoTab.tsx`, dentro de `buscar()`, reemplazar:

```ts
        const resultados = await conConcurrenciaLimitada(ventanas, CONCURRENCIA_MAXIMA, ([ini, fin]) =>
          pb.send<{ puntos: PuntoRuta[]; resumen: { distanciaKm: number; velocidadMax: number; velocidadPromedio: number } }>(
            `${baseHistorico}/${vid}/${ini}/${fin}`,
            { method: 'GET' },
          ),
        );
```

por:

```ts
        const resultados = await conConcurrenciaLimitada(ventanas, CONCURRENCIA_MAXIMA, ([ini, fin]) =>
          pb.send<{ puntos: PuntoRuta[]; resumen: { distanciaKm: number; velocidadMax: number; velocidadPromedio: number } }>(
            `${baseHistorico}/${vid}/${ini}/${fin}/${encodeURIComponent(vSel.alias)}`,
            { method: 'GET' },
          ),
        );
```

- [ ] **Step 6: Actualizar el hint de texto bajo el buscador en `RecorridoTab.tsx`**

Reemplazar:

```tsx
        <div className="hint" style={{ marginTop: 6 }}>
          El trazado en el mapa se arma en tramos de 3 días, hasta 3 a la vez (máximo 31 días por búsqueda) — si algún tramo puntual no responde, se avisa y se muestra el resto igual. El total de km se calcula aparte y no se ve afectado por esto.
        </div>
```

por:

```tsx
        <div className="hint" style={{ marginTop: 6 }}>
          Los días ya guardados por el sistema responden al instante; el resto se pide en vivo en tramos de 3 días, hasta 3 a la vez (máximo 31 días por búsqueda) — si algún tramo puntual no responde, se avisa y se muestra el resto igual. El total de km se calcula aparte y no se ve afectado por esto.
        </div>
```

- [ ] **Step 7: Correr lint, typecheck y la suite completa de tests del frontend**

Run (desde `web/`): `npm run lint && npx tsc -b && npm run test`
Expected: sin errores nuevos, todos los tests en PASS (esta tarea no agrega tests nuevos — no hay lógica pura nueva que extraer en el frontend, el cambio es solo la URL que arma `buscar()`).

- [ ] **Step 8: Commit**

```bash
git add pb_hooks/pressa.pb.js web/src/pages/flota/satelital/RecorridoTab.tsx
git commit -m "feat: Recorrido histórico lee de flota_trazado_diario para los días ya guardados"
```

**Verificación manual pendiente:** una vez que Task 2/3 ya hayan guardado datos reales en staging, abrir Recorrido histórico para un rango que incluya días ya guardados + el día de hoy, y confirmar que responde rápido para los días guardados y que el trazado combinado (guardado + en vivo) se ve continuo en el mapa, sin cortes (punto 4 de "Verificación manual" del spec). Pasados los 3 meses (o simulando una fecha vieja a mano en la base de test), confirmar que `flota_trazado_diario` se purga pero `flota_resumen_diario` sigue intacto (punto 5 del spec).

---

## Orden de ejecución

Tasks 1 → 2 → 3 → 4 → 5, en ese orden (Task 2 y 3 dependen de las colecciones de Task 1; Task 4 depende de que `flota_resumen_diario` exista con sus campos exactos; Task 5 depende de que `flota_trazado_diario` exista). Task 4 y Task 5 no dependen entre sí y podrían reordenarse, pero no conviene paralelizarlas en el mismo working directory (ambas tocan `web/src/pages/flota/satelital/`, aunque archivos distintos — más simple en secuencia).

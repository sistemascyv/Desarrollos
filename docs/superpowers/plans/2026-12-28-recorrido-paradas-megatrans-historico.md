# Paradas en Recorrido histórico + trazado histórico de Megatrans — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Marcar en el mapa de Recorrido histórico los puntos donde una unidad se detuvo 15+ minutos (para distinguir viajes dentro de una búsqueda larga), y llevar el trazado histórico también a las unidades Megatrans, que hoy no tienen ninguno.

**Architecture:** Nueva ruta backend en `pb_hooks/pressa.pb.js` que trae puntos GPS históricos de Megatrans vía `history/get` (API externa, recién probada en vivo esta sesión), con la misma forma de respuesta que ya usa la ruta equivalente de Pressa. El frontend (`RecorridoTab.tsx`) deja de saltear el pedido de tramos para Megatrans, y agrega una función de detección de paradas (corridas de velocidad baja que duran 15+ minutos) sobre los puntos ya combinados, con marcador en el mapa + lista debajo.

**Tech Stack:** PocketBase JSVM hooks (`pb_hooks/*.pb.js`, sin test runner propio), React + TypeScript + Leaflet (`web/src/pages/flota/satelital/`).

## Global Constraints

- No hay tests automatizados para esta pantalla ni para los hooks de `pb_hooks/` — la verificación es `npm run lint && npm run build` (desde `web/`) + revisión manual de código para el hook + verificación manual contra `staging` ya desplegado (no hay Playwright disponible en el entorno de implementación).
- Toda la lógica de un hook de PocketBase vive DENTRO del callback de `routerAdd` — nada de funciones/variables sueltas arriba del archivo (ver el comentario de cabecera de `pb_hooks/pressa.pb.js`: PocketBase corre cada callback en un contexto que en producción no siempre ve lo declarado afuera). Cada ruta nueva duplica sus propios helpers (login, cacheo de token, formateo de fecha) en vez de compartir código entre `routerAdd` distintos — mismo criterio ya usado en todo este archivo.
- Umbral de parada: velocidad `<= 3` km/h sostenida durante `>= 15 minutos` (900 segundos) entre el primer y el último punto de la corrida — valores exactos, ya confirmados con el usuario.
- Color del marcador de parada en el mapa: naranja (`#d97706`), distinto del verde (`#3f8f5f`, "Inicio") y el rojo (`#b3382c`, "Fin") ya existentes.
- El campo `domicilio` (dirección) en la lista de paradas se muestra SOLO para unidades Megatrans (es gratis ahí, viene en la misma respuesta de `history/get`); Pressa no lo tiene y no se le agrega.
- El límite duro de Megatrans para `history/get` es 15 días por llamada — la ruta nueva debe rechazar con 400 cualquier pedido de más de 10 días (margen de seguridad), y el frontend sigue pidiendo en ventanas de 3 días (`TAMANO_TRAMO_DIAS`, ya existente) para los dos proveedores por igual.
- `history/get` de Megatrans devuelve, para un pedido fuera de rango, `status: 200` con `data: {"error": "..."}` en vez de un array — esa forma de respuesta hay que detectarla explícitamente (no asumir que `status: 200` siempre significa éxito), y NO debe invalidar el token cacheado (no es un problema de autenticación).
- `domicilio` viene con entidades HTML en español (ej. `"Jos&eacute;"`) — hay que decodificar las más comunes antes de mostrarlo.

---

### Task 1: Backend — ruta de historial Megatrans

**Files:**
- Modify: `pb_hooks/pressa.pb.js` (agregar una ruta nueva al final del archivo, después de la línea 591 donde termina la ruta `/api/flota/pressa/historico/...`)

**Interfaces:**
- Produces: `GET /api/flota/megatrans/historico/:idgps/:desde/:hasta` → `200 { total: number, puntos: Array<{ lat: number, lng: number, timestamp: number | null, velocidad: number, domicilio: string | null }>, resumen: { distanciaKm: number, velocidadMax: number, velocidadPromedio: number } }` (misma forma que ya devuelve `/api/flota/pressa/historico/...`, para que el frontend combine tramos de los dos proveedores sin casos especiales). `:idgps` es el mismo valor que ya resuelve `/api/flota/pressa/monitor` como campo `id` de una unidad Megatrans (ver el bloque Megatrans existente en este mismo archivo, líneas 157-425) — no hace falta resolver nada nuevo, el frontend ya lo tiene en memoria (Task 2 lo usa tal cual).

- [ ] **Step 1: Agregar la ruta nueva al final de `pb_hooks/pressa.pb.js`**

Agregar este bloque completo al final del archivo (después de la línea 591, el `}, $apis.requireRecordAuth("usuarios"));` que cierra la ruta `/api/flota/pressa/historico/:vid/:desde/:hasta`):

```js

// GET /api/flota/megatrans/historico/:idgps/:desde/:hasta -> recorrido
// (puntos GPS) de una unidad Megatrans entre dos fechas (unix seconds),
// mismo formato de respuesta que /api/flota/pressa/historico (arriba)
// para que el frontend no necesite casos especiales al combinar tramos
// de los dos proveedores. "idgps" es el mismo valor que ya resuelve
// /api/flota/pressa/monitor para el campo "id" de una unidad Megatrans
// (ver el bloque Megatrans más arriba en este archivo) -- el frontend ya
// lo tiene en memoria, no hace falta resolver nada de nuevo acá.
//
// Usa history/get de Megatrans (apikey+token+equipo+fechaIni+fechaFin,
// ver megatrans_api_uso.txt y webservice.txt) -- probado en vivo contra
// la API real: límite DURO de 15 días por llamada (pedir más no da un
// error HTTP normal, devuelve status:200 con
// data:{"error":"Cannot query more than 15 days"} -- hay que detectar
// esa forma particular, no asumir que status:200 es siempre éxito), y
// los puntos vienen ordenados del más nuevo al más viejo (al revés que
// el resto de este archivo, se reordenan antes de responder).
routerAdd("GET", "/api/flota/megatrans/historico/:idgps/:desde/:hasta", (c) => {
  const info = $apis.requestInfo(c);
  const auth = info.authRecord;

  const tieneAcceso = require(`${__hooks}/_lib_modulos.js`).tieneModulo(auth, "flota_posicion");
  if (!tieneAcceso) {
    return c.json(403, { message: "No tenés acceso al módulo de Posición de Flota." });
  }

  const idgps = c.pathParam("idgps");
  const startDate = parseInt(c.pathParam("desde"), 10);
  const endDate = parseInt(c.pathParam("hasta"), 10);
  if (!idgps || !startDate || !endDate) {
    return c.json(400, { message: "Faltan idgps/desde/hasta." });
  }
  // Megatrans rechaza de plano más de 15 días por llamada -- este tope,
  // más chico, es una salvaguarda para que un pedido directo a este
  // hook no le pida a Megatrans un tramo que ya se sabe que va a
  // rechazar (el frontend, en RecorridoTab.tsx, pide de a 3 días).
  const RANGO_MAXIMO_DIAS_POR_LLAMADA = 10;
  const diasPedidos = Math.ceil((endDate - startDate) / 86400);
  if (diasPedidos > RANGO_MAXIMO_DIAS_POR_LLAMADA) {
    return c.json(400, { message: "Este tramo es de " + diasPedidos + " días — cada llamada acepta hasta " + RANGO_MAXIMO_DIAS_POR_LLAMADA + " días." });
  }

  const mtApikey = $os.getenv("MEGATRANS_APIKEY");
  const mtUsername = $os.getenv("MEGATRANS_USERNAME");
  const mtPassword = $os.getenv("MEGATRANS_PASSWORD");
  if (!mtApikey || !mtUsername || !mtPassword) {
    return c.json(502, { message: "Faltan las variables de entorno MEGATRANS_APIKEY / MEGATRANS_USERNAME / MEGATRANS_PASSWORD en el servidor." });
  }

  const mtApiBase = "https://api.service24gps.com/api/v1/";
  const formBody = (campos) => Object.keys(campos).map((k) => k + "=" + encodeURIComponent(campos[k])).join("&");
  const dao = $app.dao();
  const ahoraUnix = Math.floor(Date.now() / 1000);

  // record.get("campoJson") en un record RELEÍDO de la base no devuelve
  // el objeto interpretado: devuelve los bytes crudos del JSON guardado
  // -- mismo problema ya resuelto en el resto de este archivo y en
  // km_real.pb.js, decodificando con getString()+JSON.parse().
  const leerDatosCache = (row) => {
    try { return JSON.parse(row.getString("datos") || "{}"); } catch (e) { return {}; }
  };

  const TOKEN_VIDA_SEGUNDOS = 6 * 3600;
  const TOKEN_MARGEN_SEGUNDOS = 600;
  let tokenRow = null;
  try { tokenRow = dao.findFirstRecordByFilter("pressa_cache", "clave = 'megatrans_token'"); } catch (e) { tokenRow = null; }
  let mtToken = (tokenRow && (ahoraUnix - tokenRow.getInt("actualizado")) < (TOKEN_VIDA_SEGUNDOS - TOKEN_MARGEN_SEGUNDOS))
    ? leerDatosCache(tokenRow).token
    : null;

  const invalidarTokenMegatransCache = () => {
    try {
      const filaVieja = tokenRow || dao.findFirstRecordByFilter("pressa_cache", "clave = 'megatrans_token'");
      if (filaVieja) {
        filaVieja.set("actualizado", 0);
        dao.saveRecord(filaVieja);
      }
    } catch (e) { /* no bloquear el flujo principal por esto */ }
  };

  if (!mtToken) {
    try {
      const tokenRes = $http.send({
        url: mtApiBase + "gettoken",
        method: "POST",
        timeout: 20,
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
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
    } catch (e) { mtToken = null; }
  }
  if (!mtToken) {
    return c.json(502, { message: "No se pudo autenticar con Megatrans." });
  }

  // "aaaa-mm-dd hh:mm:ss" en hora local Argentina -- mismo criterio que
  // fechaHoraArgentina() de km_real.pb.js (no se puede importar entre
  // hooks, PocketBase corre cada routerAdd en su propio contexto -- ver
  // el comentario al inicio de este archivo).
  function fechaHoraArgentina(unixSeconds) {
    const d = new Date((unixSeconds - 3 * 3600) * 1000);
    const pad = (n) => String(n).padStart(2, "0");
    return {
      fecha: d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate()),
      hora: pad(d.getUTCHours()) + ":" + pad(d.getUTCMinutes()) + ":" + pad(d.getUTCSeconds()),
    };
  }
  const { fecha: fechaDesde, hora: horaDesde } = fechaHoraArgentina(startDate);
  const { fecha: fechaHasta, hora: horaHasta } = fechaHoraArgentina(endDate);

  let histRes;
  try {
    histRes = $http.send({
      url: mtApiBase + "history/get",
      method: "POST",
      timeout: 40,
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({
        apikey: mtApikey,
        token: mtToken,
        equipo: idgps,
        fechaIni: fechaDesde + " " + horaDesde,
        fechaFin: fechaHasta + " " + horaHasta,
        format: "DateTime",
      }),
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
    // Respuesta "blanda" de error -- status 200 pero data no es la lista
    // esperada (ej. {"error":"Cannot query more than 15 days"}). No es
    // un problema de token, así que NO se invalida el cache acá.
    const mensaje = (histBody.data && histBody.data.error) || "formato de respuesta inesperado";
    return c.json(502, { message: "Megatrans no pudo traer el histórico: " + mensaje });
  }

  // Domicilio viene con entidades HTML (ej. "Jos&eacute;") -- se
  // decodifican las más comunes en español antes de mostrarlo.
  const decodificarEntidadesHtml = (s) => String(s || "")
    .replace(/&aacute;/g, "á").replace(/&eacute;/g, "é").replace(/&iacute;/g, "í")
    .replace(/&oacute;/g, "ó").replace(/&uacute;/g, "ú").replace(/&ntilde;/g, "ñ")
    .replace(/&Aacute;/g, "Á").replace(/&Eacute;/g, "É").replace(/&Iacute;/g, "Í")
    .replace(/&Oacute;/g, "Ó").replace(/&Uacute;/g, "Ú").replace(/&Ntilde;/g, "Ñ")
    .replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"');

  let puntos = histBody.data
    .map((d) => {
      const lat = parseFloat(d.latitud);
      const lng = parseFloat(d.longitud);
      const fechaHoraTexto = (d.fecha && d.hora) ? (d.fecha + " " + d.hora) : null;
      const m = fechaHoraTexto ? /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(fechaHoraTexto) : null;
      const timestamp = m ? (Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) / 1000 + 3 * 3600) : null;
      return {
        lat: isNaN(lat) ? null : lat,
        lng: isNaN(lng) ? null : lng,
        timestamp: timestamp,
        velocidad: parseFloat(d.velocidad) || 0,
        domicilio: d.domicilio ? decodificarEntidadesHtml(d.domicilio) : null,
      };
    })
    .filter((p) => p.lat !== null && p.lng !== null);

  // Megatrans devuelve del más nuevo al más viejo -- el resto de este
  // archivo y el frontend asumen orden ascendente por tiempo.
  puntos.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));

  // Mismo criterio de recorte que la ruta de Pressa (ver más arriba en
  // este archivo).
  const MAX_PUNTOS = 800;
  if (puntos.length > MAX_PUNTOS) {
    const paso = Math.ceil(puntos.length / MAX_PUNTOS);
    const afinados = puntos.filter((_, i) => i % paso === 0);
    const ultimo = puntos[puntos.length - 1];
    if (afinados[afinados.length - 1] !== ultimo) afinados.push(ultimo);
    puntos = afinados;
  }

  const velocidades = puntos.map((p) => p.velocidad).filter((v) => typeof v === "number" && !isNaN(v));
  const velocidadMax = velocidades.length ? Math.max(...velocidades) : 0;
  const velocidadPromedio = velocidades.length ? (velocidades.reduce((a, b) => a + b, 0) / velocidades.length) : 0;

  return c.json(200, {
    total: puntos.length,
    puntos: puntos,
    resumen: {
      // No se calcula acá -- el total confiable de km sale de
      // /api/flota/km-real para los dos proveedores por igual, este
      // campo queda sin usar (mismo criterio que ya es cierto hoy para
      // la ruta de Pressa: el frontend nunca lee resumen.distanciaKm).
      distanciaKm: 0,
      velocidadMax: velocidadMax,
      velocidadPromedio: velocidadPromedio,
    },
  });
}, $apis.requireRecordAuth("usuarios"));
```

- [ ] **Step 2: Verificar sintaxis**

Run: `node --check pb_hooks/pressa.pb.js`
Expected: sin output (sintácticamente válido). PocketBase no es Node puro, pero este chequeo mínimo detecta errores de sintaxis obvios antes de desplegar.

- [ ] **Step 3: Commit**

```bash
git add pb_hooks/pressa.pb.js
git commit -m "feat: agregar trazado histórico de Megatrans (history/get)"
```

---

### Task 2: Frontend — pedir el trazado también para Megatrans

**Files:**
- Modify: `web/src/pages/flota/satelital/types.ts` (agregar campo a `PuntoRuta`)
- Modify: `web/src/pages/flota/satelital/RecorridoTab.tsx:106-214` (pedir tramos para los dos proveedores, sacar el branch especial de Megatrans)

**Interfaces:**
- Consumes: `GET /api/flota/megatrans/historico/:idgps/:desde/:hasta` (Task 1) — misma forma de respuesta que la ruta de Pressa, más el campo opcional `domicilio` en cada punto.
- Produces: el `pedidoTramos` de `buscar()` deja de ser `Promise<{...} | null>` y pasa a ser siempre `Promise<{ puntos: PuntoRuta[], velocidadMax: number, velocidadPromedio: number, tramosOk: number, tramosFallidos: number }>` (ya no nullable) — Task 3 asume este tipo no-nullable al agregar la detección de paradas sobre `tramos.puntos`.

- [ ] **Step 1: Agregar el campo `domicilio` a `PuntoRuta`**

En `web/src/pages/flota/satelital/types.ts`, reemplazar:

```ts
export interface PuntoRuta {
  lat: number;
  lng: number;
  timestamp: number | null;
  velocidad: number;
}
```

por:

```ts
export interface PuntoRuta {
  lat: number;
  lng: number;
  timestamp: number | null;
  velocidad: number;
  domicilio?: string | null; // solo viene de Megatrans -- Pressa no lo tiene
}
```

- [ ] **Step 2: `pedidoTramos` deja de ser Pressa-only**

En `web/src/pages/flota/satelital/RecorridoTab.tsx`, reemplazar (líneas 106-143 del archivo actual):

```tsx
      // El trazado en el mapa y las velocidades solo existen para
      // unidades Pressa por ahora -- Megatrans no tiene todavía un
      // método equivalente auditado contra la API real.
      const pedidoTramos = vSel.proveedor === 'pressa'
        ? (async () => {
            const tramoSegundos = TAMANO_TRAMO_DIAS * 86400;
            const ventanas: [number, number][] = [];
            for (let inicio = desdeUnix; inicio < hastaUnix; inicio += tramoSegundos) {
              ventanas.push([inicio, Math.min(inicio + tramoSegundos - 1, hastaUnix)]);
            }
            const resultados = await conConcurrenciaLimitada(ventanas, CONCURRENCIA_MAXIMA, ([ini, fin]) =>
              pb.send<{ puntos: PuntoRuta[]; resumen: { distanciaKm: number; velocidadMax: number; velocidadPromedio: number } }>(
                `/api/flota/pressa/historico/${vid}/${ini}/${fin}`,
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
          })()
        : Promise.resolve(null);

      const [distanciaKm, tramos] = await Promise.all([pedidoDistancia, pedidoTramos]);
      if (distanciaKm === null) toast('No se pudo traer el total de km para esta unidad.', 'warn');

      if (vSel.proveedor !== 'pressa') {
        capa.clearLayers();
        setResumen({ distanciaKm, velocidadMax: null, velocidadPromedio: null, puntos: null });
        return;
      }

      if (!tramos) return;
      if (tramos.tramosOk === 0) {
        toast('Pressa no respondió para ningún tramo del rango elegido.', 'err');
        capa.clearLayers();
        setResumen({ distanciaKm, velocidadMax: null, velocidadPromedio: null, puntos: null });
        return;
      }
      if (tramos.tramosFallidos > 0) {
        toast(`Pressa no respondió para ${tramos.tramosFallidos} tramo${tramos.tramosFallidos > 1 ? 's' : ''} de ${TAMANO_TRAMO_DIAS} días — el trazado puede estar incompleto.`, 'warn');
      }
```

por:

```tsx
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
            `${baseHistorico}/${vid}/${ini}/${fin}`,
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
        return;
      }
      if (tramos.tramosFallidos > 0) {
        toast(`${nombreProveedor} no respondió para ${tramos.tramosFallidos} tramo${tramos.tramosFallidos > 1 ? 's' : ''} de ${TAMANO_TRAMO_DIAS} días — el trazado puede estar incompleto.`, 'warn');
      }
```

- [ ] **Step 3: Sacar el hint de "trazado no disponible para Megatrans" y actualizar el hint general**

En el mismo archivo, reemplazar:

```tsx
        <div className="hint" style={{ marginTop: 6 }}>
          El trazado en el mapa (unidades Pressa) se arma en tramos de 3 días, hasta 3 a la vez (máximo 31 días por búsqueda) — si algún tramo puntual no responde, se avisa y se muestra el resto igual. El total de km se calcula aparte y no se ve afectado por esto.
        </div>
        {unidadSeleccionada?.proveedor === 'megatrans' && (
          <div className="hint" style={{ marginTop: 6 }}>
            El trazado del recorrido en el mapa para unidades Megatrans todavía no está disponible — por ahora se muestra solo el total de km.
          </div>
        )}
```

por:

```tsx
        <div className="hint" style={{ marginTop: 6 }}>
          El trazado en el mapa se arma en tramos de 3 días, hasta 3 a la vez (máximo 31 días por búsqueda) — si algún tramo puntual no responde, se avisa y se muestra el resto igual. El total de km se calcula aparte y no se ve afectado por esto.
        </div>
```

- [ ] **Step 4: Lint y build**

Run: `npm run lint` (desde `web/`)
Expected: sin errores nuevos (pueden quedar warnings preexistentes de otros archivos).

Run: `npm run build` (desde `web/`)
Expected: build exitoso, sin errores de tipos.

- [ ] **Step 5: Commit**

```bash
git add web/src/pages/flota/satelital/types.ts web/src/pages/flota/satelital/RecorridoTab.tsx
git commit -m "feat: pedir trazado histórico también para unidades Megatrans"
```

---

### Task 3: Frontend — detección y visualización de paradas

**Files:**
- Modify: `web/src/pages/flota/satelital/RecorridoTab.tsx` (agregar función de detección de paradas, estado, marcadores en el mapa, lista debajo)

**Interfaces:**
- Consumes: `tramos.puntos: PuntoRuta[]` (Task 2, ya no nullable), `unidadSeleccionada.proveedor` (ya existente).
- Produces: ninguna interfaz nueva consumida por otra pantalla — esta es la última tarea del plan.

- [ ] **Step 1: Agregar el tipo `Parada` y la función `detectarParadas`**

En `web/src/pages/flota/satelital/RecorridoTab.tsx`, después del import (línea 7, debajo de `import { type VehiculoPressa, type PuntoRuta, num } from './types';`), agregar:

```tsx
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
function detectarParadas(puntos: PuntoRuta[]): Parada[] {
  const UMBRAL_VELOCIDAD_DETENIDO = 3; // km/h -- margen sobre 0 para no perder una parada real por ruido del GPS
  const UMBRAL_DURACION_PARADA_SEGUNDOS = 15 * 60;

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

const formatoHora = (unixSeconds: number) =>
  new Date(unixSeconds * 1000).toLocaleTimeString('es-AR', { hour12: false, hour: '2-digit', minute: '2-digit' });

const formatoDuracion = (segundos: number) => {
  const horas = Math.floor(segundos / 3600);
  const minutos = Math.round((segundos % 3600) / 60);
  return horas > 0 ? `${horas}h ${minutos}min` : `${minutos}min`;
};
```

- [ ] **Step 2: Agregar el estado `paradas`**

En la misma función `RecorridoTab`, después de la línea (ya existente):

```tsx
  const [resumen, setResumen] = useState<{ distanciaKm: number | null; velocidadMax: number | null; velocidadPromedio: number | null; puntos: number | null } | null>(null);
```

agregar:

```tsx
  const [paradas, setParadas] = useState<Parada[]>([]);
```

- [ ] **Step 3: Calcular y guardar las paradas, y limpiarlas en los caminos de error**

En `buscar()`, reemplazar:

```tsx
      if (tramos.tramosOk === 0) {
        toast(`${nombreProveedor} no respondió para ningún tramo del rango elegido.`, 'err');
        capa.clearLayers();
        setResumen({ distanciaKm, velocidadMax: null, velocidadPromedio: null, puntos: null });
        return;
      }
      if (tramos.tramosFallidos > 0) {
        toast(`${nombreProveedor} no respondió para ${tramos.tramosFallidos} tramo${tramos.tramosFallidos > 1 ? 's' : ''} de ${TAMANO_TRAMO_DIAS} días — el trazado puede estar incompleto.`, 'warn');
      }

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
        return;
      }
      L.polyline(latlngs, { color: '#185FA5', weight: 4, opacity: 0.8 }).addTo(capa);
      L.circleMarker(latlngs[0], { radius: 7, color: '#3f8f5f', fillColor: '#3f8f5f', fillOpacity: 0.9 }).bindTooltip('Inicio').addTo(capa);
      L.circleMarker(latlngs[latlngs.length - 1], { radius: 7, color: '#b3382c', fillColor: '#b3382c', fillOpacity: 0.9 }).bindTooltip('Fin').addTo(capa);
      mapa.fitBounds(L.latLngBounds(latlngs), { padding: [30, 30] });
      setResumen({ distanciaKm, velocidadMax: tramos.velocidadMax, velocidadPromedio: tramos.velocidadPromedio, puntos: puntos.length });
```

por:

```tsx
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
      // así no se pierde precisión en la duración de una parada por el
      // recorte.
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
```

- [ ] **Step 4: Lista de paradas debajo del mapa**

En el mismo archivo, reemplazar el final del JSX:

```tsx
        <div ref={contenedorRef} className="flota-map" />
      </div>
    </>
  );
}
```

por:

```tsx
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
                {unidadSeleccionada?.proveedor === 'megatrans' && <th>Dirección</th>}
              </tr>
            </thead>
            <tbody>
              {paradas.map((p, i) => (
                <tr key={i} style={{ cursor: 'pointer' }} onClick={() => mapaRef.current?.setView([p.lat, p.lng], 15)}>
                  <td>{formatoHora(p.inicio)}</td>
                  <td>{formatoHora(p.fin)}</td>
                  <td>{formatoDuracion(p.duracionSeg)}</td>
                  {unidadSeleccionada?.proveedor === 'megatrans' && <td>{p.domicilio || '—'}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
```

- [ ] **Step 5: Lint y build**

Run: `npm run lint` (desde `web/`)
Expected: sin errores nuevos.

Run: `npm run build` (desde `web/`)
Expected: build exitoso.

- [ ] **Step 6: Commit**

```bash
git add web/src/pages/flota/satelital/RecorridoTab.tsx
git commit -m "feat: marcar paradas de 15+ minutos en Recorrido histórico"
```

---

## Verificación manual en staging (después de desplegar)

- Buscar un rango largo (2-3 semanas) para una unidad Megatrans que se sepa que hizo más de un viaje — confirmar que aparece el trazado en el mapa (antes no existía) y que los marcadores naranjas de parada caen en lugares razonables (destino, depósito, etc.), con la dirección visible en la lista.
- Confirmar que una unidad Pressa sigue funcionando igual que antes, ahora con marcadores de parada también.
- Probar un rango de 31 días completos para una unidad Megatrans — confirmar que no se dispara el error de "más de 15 días" de Megatrans (las ventanas de 3 días deberían evitarlo siempre).
- Click en una fila de la lista de paradas y confirmar que el mapa se centra ahí.
- Romper temporalmente las credenciales de Megatrans (o pedir un rango que sepamos que falla) y confirmar que el toast de aviso menciona "Megatrans" en vez de siempre decir "Pressa".

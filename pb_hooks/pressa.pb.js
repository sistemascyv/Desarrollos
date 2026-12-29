/// <reference path="../pb_data/types.d.ts" />

// Integración con la API de PRESSA y Megatrans (los dos satelitales de
// la flota) — mismo patrón que cheques.pb.js/deudores.pb.js: el
// navegador nunca habla directo con estos proveedores (evita CORS, y
// no expone las credenciales en el bundle del frontend), este hook
// hace de proxy server-side.
//   GET /api/flota/pressa/monitor -> posición y estado actual de toda
//       la flota, de los dos proveedores (ws_monitor_search.php de
//       Pressa + gettoken/vehicleGetAllComplete/getEventTypes/getData
//       de Megatrans).
//
// Toda la lógica vive DENTRO del callback de routerAdd (nada de
// funciones/variables sueltas arriba del archivo): PocketBase corre
// ese callback en un contexto que en producción no siempre ve lo
// declarado afuera ("ReferenceError: ... is not defined" — ver el
// mismo comentario en cheques.pb.js, ya nos pasó una vez con este hook
// nuevo). Como consecuencia no se cachea la sessionKey en una variable
// JS entre requests (se resuelve un login por consulta a Pressa) — lo
// que sí se cachea, en la colección pressa_cache, es la RESPUESTA de
// /monitor por unos segundos: como el mapa consulta solo cada 1
// minuto y puede haber varias personas mirándolo a la vez, esto evita
// pegarle a Pressa (con su login de por medio) en cada request de
// cada usuario.
//
// Credenciales: Pressa pide el SHA1 del usuario como "clientHash" y el
// SHA1 de la contraseña como "password" — nunca la contraseña en texto
// plano. Se leen de variables de entorno (cargadas server-side por el
// deploy, ver .github/workflows/deploy.yml), no quedan escritas acá.
// Usuario Pressa: "carossiows", provisto por Pressa el 2026-09-11, con
// las 4 unidades que tenemos con ellos ya asignadas de su lado.

routerAdd("GET", "/api/flota/pressa/monitor", (c) => {
  const info = $apis.requestInfo(c);
  const auth = info.authRecord;

  const tieneAcceso = require(`${__hooks}/_lib_modulos.js`).tieneModulo(auth, "flota_posicion");
  if (!tieneAcceso) {
    return c.json(403, { message: "No tenés acceso al módulo de Posición de Flota." });
  }

  const CACHE_SEGUNDOS = 30;
  const ahoraUnix = Math.floor(Date.now() / 1000);
  const dao = $app.dao();
  let cacheRow = null;
  try {
    cacheRow = dao.findFirstRecordByFilter("pressa_cache", "clave = 'monitor'");
  } catch (e) {
    cacheRow = null; // todavía no existe, primera consulta desde el deploy
  }
  if (cacheRow && (ahoraUnix - cacheRow.getInt("actualizado")) < CACHE_SEGUNDOS) {
    return c.json(200, cacheRow.get("datos"));
  }

  // Pressa y Megatrans se consultan en bloques independientes: si uno de
  // los dos proveedores está caído (variables de entorno faltantes, login
  // roto, servicio caído), eso NO debe esconder al otro proveedor -- cada
  // bloque atrapa sus propios errores y deja un array vacío + un flag de
  // falla en vez de cortar toda la respuesta con un return temprano.
  let vehiculos = [];
  let pressaFallo = false;
  let pressaError = "";
  try {
    const base = "https://interno.pressacloud.com/pressa_external_backend/";
    const username = $os.getenv("PRESSA_USERNAME");
    const clientHash = $os.getenv("PRESSA_CLIENT_HASH");
    const passwordHash = $os.getenv("PRESSA_PASSWORD_HASH");
    if (!username || !clientHash || !passwordHash) {
      throw new Error("Faltan las variables de entorno PRESSA_USERNAME / PRESSA_CLIENT_HASH / PRESSA_PASSWORD_HASH en el servidor.");
    }

    // Un handshake TLS que tarda de más suele ser un bache pasajero de
    // Pressa — se reintenta una vez con más margen antes de darse por
    // vencido (si Pressa está realmente caída, esto no la revive, pero
    // cubre el caso de un corte de un instante).
    let loginRes;
    for (let intento = 1; intento <= 2 && !loginRes; intento++) {
      try {
        loginRes = $http.send({
          url: base + "ws_user_login.php",
          method: "POST",
          headers: { "Content-Type": "application/json" },
          timeout: intento === 1 ? 20 : 35,
          body: JSON.stringify({
            clientHash: clientHash,
            password: passwordHash,
            timestamp: Math.floor(Date.now() / 1000),
            username: username,
          }),
        });
      } catch (e) {
        if (intento === 2) {
          throw new Error("No se pudo conectar con Pressa (login): " + (e && e.message ? e.message : String(e)));
        }
      }
    }
    const loginBody = loginRes.json || {};
    if (loginRes.statusCode !== 200 || loginBody.errorCode !== 0) {
      throw new Error("Login a Pressa falló: " + (loginBody.displayMsg || ("HTTP " + loginRes.statusCode)));
    }
    const sessionKey = loginBody.data.sessionKey;

    let monitorRes;
    try {
      monitorRes = $http.send({
        url: base + "ws_monitor_search.php",
        method: "POST",
        headers: { "Content-Type": "application/json" },
        timeout: 20, // segundos — para que un Pressa lento/colgado falle claro en vez de tardar "muchísimo" sin avisar
        body: JSON.stringify({
          clientHash: clientHash,
          sessionKey: sessionKey,
          timestamp: Math.floor(Date.now() / 1000),
        }),
      });
    } catch (e) {
      throw new Error("No se pudo conectar con Pressa (monitor): " + (e && e.message ? e.message : String(e)));
    }
    const monitorBody = monitorRes.json || {};
    if (monitorRes.statusCode !== 200 || monitorBody.errorCode !== 0) {
      throw new Error("Pressa devolvió un error: " + (monitorBody.displayMsg || ("HTTP " + monitorRes.statusCode)));
    }

    vehiculos = ((monitorBody.data && monitorBody.data.vehicles) || []).map((v) => {
      const veh = v.vehicle || {};
      // Pressa manda -999.9 como "sin sensor" en los canales de
      // temperatura que no están cableados — se descartan acá para no
      // mostrarlos como si fueran una lectura real.
      const temperaturas = [veh.currTemperature, veh.currTemperature2, veh.currTemperature3]
        .filter((t) => typeof t === "number" && t > -900);
      return {
        id: veh.id || "",
        alias: veh.alias || veh.name || "(sin alias)",
        patente: veh.licensePlate || "",
        marca: (veh.brand || "").trim(),
        modelo: (veh.model || "").trim(),
        estado: (veh.currEventCode && veh.currEventCode.description) || "",
        estadoColor: (veh.currEventCode && veh.currEventCode.color) || null,
        velocidad: veh.speed || 0,
        km: veh.odometer || 0,
        lat: typeof veh.lat === "number" ? veh.lat : null,
        lng: typeof veh.lng === "number" ? veh.lng : null,
        direccion: veh.address || "",
        actualizado: veh.timestamp || veh.datetime || null,
        temperaturas: temperaturas,
        bateriaAux: typeof veh.auxBatteryVolt === "number" ? veh.auxBatteryVolt : null,
        bateriaPrincipal: typeof veh.mainBatteryVolt === "number" ? veh.mainBatteryVolt : null,
        proveedor: "pressa",
      };
    });
  } catch (e) {
    pressaFallo = true;
    pressaError = e && e.message ? e.message : String(e);
    vehiculos = [];
  }

  // --- Megatrans/RedGPS: mismas cachés de token y flota que ya mantiene
  // pb_hooks/km_real.pb.js (pressa_cache, claves 'megatrans_token' y
  // 'megatrans_vehiculos_v2') -- se reusan tal cual, no se duplican acá.
  // getData(sensores=1) no acepta filtro por equipo: siempre trae TODAS
  // las unidades visibles de la cuenta, así que se matchea por patente
  // contra los vehículos locales marcados con codigo_megatrans, igual
  // que ya hace km_real.pb.js con vehicleGetAllComplete.
  const normalizarPatente = (p) => (p || "").replace(/\s+/g, "").toUpperCase();
  const patentesPressa = new Set(vehiculos.map((u) => normalizarPatente(u.patente)).filter((p) => p));
  const vehiculosMegatrans = dao.findRecordsByFilter("vehiculos", "codigo_megatrans != ''", "", 500, 0);

  let megatransFallidos = 0;

  try {
  const mtApikey = $os.getenv("MEGATRANS_APIKEY");
  const mtUsername = $os.getenv("MEGATRANS_USERNAME");
  const mtPassword = $os.getenv("MEGATRANS_PASSWORD");

  if (!mtApikey || !mtUsername || !mtPassword) {
    megatransFallidos = vehiculosMegatrans.length;
  } else {
    const mtApiBase = "https://api.service24gps.com/api/v1/";
    const formBody = (campos) => Object.keys(campos).map((k) => k + "=" + encodeURIComponent(campos[k])).join("&");

    // record.get("campoJson") en un record RELEÍDO de la base (no el
    // mismo objeto recién .set() en esta misma request) no devuelve el
    // objeto interpretado: devuelve los bytes crudos del JSON guardado
    // -- mismo problema que auth.get("modulos") en _lib_modulos.js, acá
    // resuelto igual, decodificando con getString()+JSON.parse() antes
    // de leer cualquier propiedad.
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

    // Si Megatrans rechaza el token cacheado (status != 200), no alcanza
    // con descartarlo en memoria: hay que invalidar también la fila en
    // pressa_cache, si no la PRÓXIMA request HTTP vuelve a leer el mismo
    // token malo (hasta que venza solo, hasta 6hs).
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
      megatransFallidos = vehiculosMegatrans.length;
    } else {
      let vehRow = null;
      try { vehRow = dao.findFirstRecordByFilter("pressa_cache", "clave = 'megatrans_vehiculos_v2'"); } catch (e) { vehRow = null; }
      let flotaMegatrans = (vehRow && (ahoraUnix - vehRow.getInt("actualizado")) < 3600) ? leerDatosCache(vehRow).lista : null;

      if (!flotaMegatrans) {
        try {
          const flotaRes = $http.send({
            url: mtApiBase + "vehicleGetAllComplete",
            method: "POST",
            timeout: 30,
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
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
          } else {
            mtToken = null; // token cacheado revocado/inválido -- no reusarlo en lo que resta de esta tanda
            invalidarTokenMegatransCache();
          }
        } catch (e) { flotaMegatrans = null; }
      }

      if (!flotaMegatrans) {
        megatransFallidos = vehiculosMegatrans.length;
      } else {
        const idgpsPorPatente = new Map();
        flotaMegatrans.forEach((v) => {
          const p = normalizarPatente(v.patente);
          if (p && v.idgps) idgpsPorPatente.set(p, v.idgps);
        });

        const idgpsVistos = new Set();
        const resueltos = []; // { idgps, alias, patente, marcaModelo }
        vehiculosMegatrans.forEach((veh) => {
          const patenteNormalizada = normalizarPatente(veh.getString("patente"));
          const idgps = patenteNormalizada ? idgpsPorPatente.get(patenteNormalizada) : null;
          if (!idgps) {
            megatransFallidos++; // no se pudo resolver este vehículo en la plataforma nueva
            return;
          }
          if (idgpsVistos.has(idgps) || patentesPressa.has(patenteNormalizada)) {
            return; // duplicado legítimo (mismo equipo o misma unidad con GPS de los dos proveedores), no es una falla
          }
          idgpsVistos.add(idgps);
          resueltos.push({ idgps: idgps, alias: veh.getString("codigo"), patente: veh.getString("patente"), marcaModelo: veh.getString("marca_modelo") });
        });

        if (resueltos.length > 0) {
          // Catálogo de eventos (id -> nombre en texto), cacheado 24hs --
          // no trae color, por eso las unidades Megatrans van con
          // estadoColor null más abajo.
          const EVENTOS_VIDA_SEGUNDOS = 24 * 3600;
          let eventosRow = null;
          try { eventosRow = dao.findFirstRecordByFilter("pressa_cache", "clave = 'megatrans_eventos'"); } catch (e) { eventosRow = null; }
          let catalogoEventos = (eventosRow && (ahoraUnix - eventosRow.getInt("actualizado")) < EVENTOS_VIDA_SEGUNDOS)
            ? leerDatosCache(eventosRow).mapa
            : null;

          if (!catalogoEventos) {
            try {
              const eventosRes = $http.send({
                url: mtApiBase + "getEventTypes",
                method: "POST",
                timeout: 20,
                headers: { "Content-Type": "application/x-www-form-urlencoded" },
                body: formBody({ apikey: mtApikey, token: mtToken }),
              });
              const eventosBody = eventosRes.json || {};
              if (eventosRes.statusCode === 200 && eventosBody.status === 200 && eventosBody.data) {
                catalogoEventos = eventosBody.data;
                const coleccionCache = dao.findCollectionByNameOrId("pressa_cache");
                const registro = eventosRow || new Record(coleccionCache);
                registro.set("clave", "megatrans_eventos");
                registro.set("datos", { mapa: catalogoEventos });
                registro.set("actualizado", ahoraUnix);
                dao.saveRecord(registro);
              }
              // getEventTypes es solo el catálogo de eventos (dato secundario,
              // no crítico) -- si falla, se sigue sin traducir el código de
              // evento (catalogoEventos queda {} más abajo) en vez de descartar
              // el mtToken, que ya se sabe válido y se necesita para getData.
            } catch (e) { catalogoEventos = null; }
          }
          catalogoEventos = catalogoEventos || {};

          let datosRes;
          try {
            datosRes = $http.send({
              url: mtApiBase + "getData",
              method: "POST",
              timeout: 30,
              headers: { "Content-Type": "application/x-www-form-urlencoded" },
              body: formBody({ apikey: mtApikey, token: mtToken, UseUTCDate: "0", sensores: "1" }),
            });
          } catch (e) { datosRes = null; }
          const datosBody = (datosRes && datosRes.json) || {};
          const datosPorPatente = new Map();
          if (datosRes && datosRes.statusCode === 200 && datosBody.status === 200 && Array.isArray(datosBody.data)) {
            datosBody.data.forEach((d) => {
              const p = normalizarPatente(d.UnitPlate);
              if (p) datosPorPatente.set(p, d);
            });
          } else if (datosRes) {
            mtToken = null; // token cacheado revocado/inválido -- no reusarlo en lo que resta de esta tanda
            invalidarTokenMegatransCache();
          }

          // "aaaa-mm-dd hh:mm:ss" en hora local Argentina (UseUTCDate=0,
          // confirmado con el campo Gmt:"-3" de la respuesta real) -> unix
          // seconds. Sentido inverso de fechaHoraArgentina() en
          // km_real.pb.js (esa pasa de unix a texto local; esta pasa de
          // texto local a unix).
          function reportDateAUnix(reportDate) {
            if (!reportDate) return null;
            const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(reportDate);
            if (!m) return null;
            const unixComoUTC = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) / 1000;
            return unixComoUTC + 3 * 3600;
          }

          resueltos.forEach((r) => {
            const patenteNormalizada = normalizarPatente(r.patente);
            const d = datosPorPatente.get(patenteNormalizada);
            if (!d) {
              megatransFallidos++; // la unidad nunca reportó, o getData no la trajo esta vez
              return;
            }

            // La batería real NO está en los campos BateriaGps/BateriaVeh
            // de primer nivel (casi siempre "-1") -- está adentro del
            // JSON-string Sensores, en los canales "82" y "83. La
            // temperatura sale del mismo lugar, canal "8", buscando por
            // NOMBRE ("Temperatura...") y no por número de canal fijo
            // (varía según el equipo instalado).
            let sensores = {};
            try { sensores = (d.Sensores && JSON.parse(d.Sensores)) || {}; } catch (e) { sensores = {}; }
            const temperaturas = [];
            let bateriaAux = null;
            let bateriaPrincipal = null;
            Object.keys(sensores).forEach((canal) => {
              const entradas = sensores[canal] || {};
              Object.keys(entradas).forEach((clave) => {
                const entrada = entradas[clave] || {};
                const nombre = String(entrada.nombre || "");
                const valorNumerico = parseFloat(entrada.valor);
                if (/temperatura/i.test(nombre) && !isNaN(valorNumerico)) temperaturas.push(valorNumerico);
                if (canal === "82" && !isNaN(valorNumerico)) bateriaAux = valorNumerico;
                if (canal === "83" && !isNaN(valorNumerico)) bateriaPrincipal = valorNumerico;
              });
            });

            const lat = parseFloat(d.Latitude);
            const lng = parseFloat(d.Longitude);

            vehiculos.push({
              id: r.idgps,
              alias: r.alias,
              patente: r.patente,
              marca: r.marcaModelo || "",
              modelo: "",
              estado: catalogoEventos[String(d.IdEvento)] || "",
              estadoColor: null,
              velocidad: parseFloat(d.GpsSpeed) || 0,
              // Odometer de getData SÍ está bien documentado en metros
              // (a diferencia de getOdometer, que decía "Kilómetros" y
              // mentía) -- dividir por 1000 igual, mismo criterio.
              km: (parseFloat(d.Odometer) || 0) / 1000,
              lat: isNaN(lat) ? null : lat,
              lng: isNaN(lng) ? null : lng,
              direccion: d.Domicilio || "",
              actualizado: reportDateAUnix(d.ReportDate),
              temperaturas: temperaturas,
              bateriaAux: bateriaAux,
              bateriaPrincipal: bateriaPrincipal,
              proveedor: "megatrans",
            });
          });
        }
      }
    }
  }
  } catch (e) {
    // Un dato malformado de Megatrans (ej. un elemento inválido en el
    // array de getData) no debe tapar los datos de Pressa ya conseguidos.
    megatransFallidos = vehiculosMegatrans.length;
  }

  // Si Pressa falló Y no se pudo rescatar ninguna unidad de Megatrans
  // tampoco, ahí sí no hay nada que mostrar -- recién ahí es un error de
  // verdad. Si al menos uno de los dos proveedores trajo algo, se
  // responde 200 con lo que se pudo conseguir (más los flags de falla,
  // para que el frontend avise qué faltó).
  if (pressaFallo && vehiculos.length === 0) {
    return c.json(502, { message: "No se pudo obtener datos de ningún proveedor. Pressa: " + pressaError + (megatransFallidos > 0 ? ". Megatrans: " + megatransFallidos + " unidades sin datos." : "") });
  }

  const payload = { total: vehiculos.length, vehiculos: vehiculos, megatransFallidos: megatransFallidos, pressaFallo: pressaFallo };

  // Guardar en cache no debe romper la respuesta si falla por algún
  // motivo — el dato ya está armado, se devuelve igual.
  try {
    const coleccion = dao.findCollectionByNameOrId("pressa_cache");
    const registro = cacheRow || new Record(coleccion);
    registro.set("clave", "monitor");
    registro.set("datos", payload);
    registro.set("actualizado", ahoraUnix);
    dao.saveRecord(registro);
  } catch (e) { /* no bloqueamos la respuesta si falla el guardado del cache */ }

  return c.json(200, payload);
}, $apis.requireRecordAuth("usuarios"));

// GET /api/flota/pressa/historico/:vid/:desde/:hasta -> recorrido (puntos
// GPS) de una unidad entre dos fechas (unix seconds), para dibujar como
// línea en el mapa. "desde"/"hasta" van como segmento de path (no query
// string) para reusar el mismo mecanismo ya probado en producción
// (c.pathParam, ver cheques.pb.js) en vez de arriesgar uno sin probar.
routerAdd("GET", "/api/flota/pressa/historico/:vid/:desde/:hasta/:alias", (c) => {
  const info = $apis.requestInfo(c);
  const auth = info.authRecord;

  const tieneAcceso = require(`${__hooks}/_lib_modulos.js`).tieneModulo(auth, "flota_posicion");
  if (!tieneAcceso) {
    return c.json(403, { message: "No tenés acceso al módulo de Posición de Flota." });
  }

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
routerAdd("GET", "/api/flota/megatrans/historico/:idgps/:desde/:hasta/:alias", (c) => {
  const info = $apis.requestInfo(c);
  const auth = info.authRecord;

  const tieneAcceso = require(`${__hooks}/_lib_modulos.js`).tieneModulo(auth, "flota_posicion");
  if (!tieneAcceso) {
    return c.json(403, { message: "No tenés acceso al módulo de Posición de Flota." });
  }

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

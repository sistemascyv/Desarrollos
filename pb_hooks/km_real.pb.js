/// <reference path="../pb_data/types.d.ts" />
// Km real de toda la flota, combinando los dos proveedores de GPS:
// Pressa (toda la flota en una sola llamada, misma lógica que tenía
// pb_hooks/pressa.pb.js antes) y Megatrans/RedGPS (la plataforma nueva,
// apikey pedido a soporte -- ticket #73655 -- tras el hackeo que tumbó
// la plataforma vieja admws.megatrans.com.ar). Ver
// docs/superpowers/specs/2026-09-24-megatrans-km-real-design.md.
//
// Toda la lógica vive DENTRO del callback de routerAdd (nada de
// funciones/variables sueltas arriba del archivo) -- mismo motivo que
// pb_hooks/pressa.pb.js: PocketBase corre este callback en un contexto
// que en producción no siempre ve lo declarado afuera.
routerAdd("GET", "/api/flota/km-real/:desde/:hasta", (c) => {
  const info = $apis.requestInfo(c);
  const auth = info.authRecord;

  const tieneAcceso = require(`${__hooks}/_lib_modulos.js`).tieneModulo(auth, "flota_posicion");
  if (!tieneAcceso) {
    return c.json(403, { message: "No tenés acceso al módulo de Posición de Flota." });
  }

  const startDate = parseInt(c.pathParam("desde"), 10);
  const endDate = parseInt(c.pathParam("hasta"), 10);
  if (!startDate || !endDate) {
    return c.json(400, { message: "Faltan desde/hasta." });
  }

  const unidades = [];

  // --- Pressa: toda la flota en una sola llamada ---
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
        return c.json(502, { message: "No se pudo conectar con Pressa (login): " + (e && e.message ? e.message : String(e)) });
      }
    }
  }
  const loginBody = loginRes.json || {};
  if (loginRes.statusCode !== 200 || loginBody.errorCode !== 0) {
    return c.json(502, { message: "Login a Pressa falló: " + (loginBody.displayMsg || ("HTTP " + loginRes.statusCode)) });
  }
  const sessionKey = loginBody.data.sessionKey;

  let distRes;
  try {
    distRes = $http.send({
      url: base + "ws_report_fleet_distance.php",
      method: "POST",
      headers: { "Content-Type": "application/json" },
      timeout: 60,
      body: JSON.stringify({
        clientHash: clientHash,
        sessionKey: sessionKey,
        timestamp: Math.floor(Date.now() / 1000),
        startDate: startDate,
        endDate: endDate,
      }),
    });
  } catch (e) {
    return c.json(502, { message: "No se pudo conectar con Pressa (distancia): " + (e && e.message ? e.message : String(e)) });
  }
  const distBody = distRes.json || {};
  if (distRes.statusCode !== 200 || distBody.errorCode !== 0) {
    return c.json(502, { message: "Pressa devolvió un error: " + (distBody.displayMsg || ("HTTP " + distRes.statusCode)) });
  }
  ((distBody.data && distBody.data.vehicles) || []).forEach((v) => {
    unidades.push({
      alias: v.alias || v.name || "(sin alias)",
      patente: v.licensePlate || "",
      distanciaKm: v.distance || 0,
      proveedor: "pressa",
    });
  });

  // --- Megatrans/RedGPS: plataforma nueva, WebService documentado en
  // docs.redgps.com/books/webservice (apikey de cuenta, ticket de soporte
  // #73655). Ya no hay 1 llamada por vehículo: es login (token cacheado
  // 6hs) + 1 llamada bulk a vehicleGetAllComplete (patente -> idgps; el
  // viejo codigo_megatrans guardaba un id de la plataforma ANTERIOR, ya
  // no sirve como id de la API, solo se sigue usando como bandera de
  // "este vehículo está en Megatrans") + 2 llamadas bulk a getOdometer
  // (un extremo del rango cada una, para TODOS los equipos juntos) --
  // nada de loop por vehículo ni circuit breaker, son 4 llamadas fijas
  // no importa el tamaño de la flota.
  const dao = $app.dao();
  const normalizarPatente = (p) => (p || "").replace(/\s+/g, "").toUpperCase();
  const patentesPressa = new Set(unidades.map((u) => normalizarPatente(u.patente)).filter((p) => p));
  const vehiculosMegatrans = dao.findRecordsByFilter("vehiculos", "codigo_megatrans != ''", "", 500, 0);

  let megatransFallidos = 0;
  let megatransOmitidos = 0; // duplicados legítimos (no son fallas de Megatrans)

  const mtApikey = $os.getenv("MEGATRANS_APIKEY");
  const mtUsername = $os.getenv("MEGATRANS_USERNAME");
  const mtPassword = $os.getenv("MEGATRANS_PASSWORD");
  let debugMt = null; // TEMPORAL: diagnóstico del 38/38 en test, sacar una vez resuelto

  if (!mtApikey || !mtUsername || !mtPassword) {
    // Todavía no configurado en este entorno (p.ej. test, hasta que se
    // carguen los secrets) -- se sigue respondiendo con lo que trajo
    // Pressa en vez de romper el endpoint entero.
    megatransFallidos = vehiculosMegatrans.length;
  } else {
    debugMt = {};
    const mtApiBase = "https://api.service24gps.com/api/v1/";
    const ahoraUnix = Math.floor(Date.now() / 1000);
    const formBody = (campos) => Object.keys(campos).map((k) => k + "=" + encodeURIComponent(campos[k])).join("&");
    // aaaa-mm-dd / hh:mm:ss en hora LOCAL ARGENTINA (UTC-3), que es lo
    // que pide getOdometer -- mismo ajuste de huso horario que ya se
    // hacía para el endpoint viejo.
    function fechaHoraArgentina(unixSeconds) {
      const d = new Date((unixSeconds - 3 * 3600) * 1000);
      const pad = (n) => String(n).padStart(2, "0");
      return {
        fecha: d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate()),
        hora: pad(d.getUTCHours()) + ":" + pad(d.getUTCMinutes()) + ":" + pad(d.getUTCSeconds()),
      };
    }

    // Token: cacheado en pressa_cache (misma colección genérica
    // clave/datos/actualizado que ya existía para Pressa, no hace falta
    // una colección nueva solo para esto) -- dura 6hs, no tiene sentido
    // pedir uno nuevo en cada consulta de Km real.
    const TOKEN_VIDA_SEGUNDOS = 6 * 3600;
    const TOKEN_MARGEN_SEGUNDOS = 600; // renovar 10 min antes de que venza, no al filo
    let tokenRow = null;
    try { tokenRow = dao.findFirstRecordByFilter("pressa_cache", "clave = 'megatrans_token'"); } catch (e) { tokenRow = null; }
    let mtToken = (tokenRow && (ahoraUnix - tokenRow.getInt("actualizado")) < (TOKEN_VIDA_SEGUNDOS - TOKEN_MARGEN_SEGUNDOS))
      ? (tokenRow.get("datos") || {}).token
      : null;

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
        debugMt.tokenHttp = tokenRes.statusCode;
        debugMt.tokenBody = tokenBody;
        if (tokenRes.statusCode === 200 && tokenBody.status === 200 && tokenBody.data) {
          mtToken = tokenBody.data;
          const coleccionCache = dao.findCollectionByNameOrId("pressa_cache");
          const registro = tokenRow || new Record(coleccionCache);
          registro.set("clave", "megatrans_token");
          registro.set("datos", { token: mtToken });
          registro.set("actualizado", ahoraUnix);
          dao.saveRecord(registro);
        }
      } catch (e) { mtToken = null; debugMt.tokenError = String(e); }
    } else {
      debugMt.tokenDesdeCache = true;
    }

    if (!mtToken) {
      megatransFallidos = vehiculosMegatrans.length;
    } else {
      // Flota completa (patente -> idgps), cacheada 1h -- no cambia seguido.
      // Se guarda envuelta en un objeto ({ lista: [...] }), no como array
      // suelto: un array guardado directo en un campo json de PocketBase
      // volvió mal al releerlo (se iteraba como bytes/caracteres sueltos,
      // no como los objetos originales) -- mismo motivo por el que el
      // token ya se guardaba envuelto en { token: ... } y ese sí volvía bien.
      let vehRow = null;
      try { vehRow = dao.findFirstRecordByFilter("pressa_cache", "clave = 'megatrans_vehiculos_v2'"); } catch (e) { vehRow = null; }
      let flotaMegatrans = (vehRow && (ahoraUnix - vehRow.getInt("actualizado")) < 3600) ? (vehRow.get("datos") || {}).lista : null;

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
          debugMt.flotaHttp = flotaRes.statusCode;
          debugMt.flotaStatus = flotaBody.status;
          debugMt.flotaCantidad = Array.isArray(flotaBody.data) ? flotaBody.data.length : null;
          if (flotaRes.statusCode === 200 && flotaBody.status === 200 && Array.isArray(flotaBody.data)) {
            flotaMegatrans = flotaBody.data;
            const coleccionCache = dao.findCollectionByNameOrId("pressa_cache");
            const registro = vehRow || new Record(coleccionCache);
            registro.set("clave", "megatrans_vehiculos_v2");
            registro.set("datos", { lista: flotaMegatrans });
            registro.set("actualizado", ahoraUnix);
            dao.saveRecord(registro);
          }
        } catch (e) { flotaMegatrans = null; debugMt.flotaError = String(e); }
      } else {
        debugMt.flotaDesdeCache = true;
        debugMt.flotaCantidad = flotaMegatrans.length;
      }

      if (!flotaMegatrans) {
        megatransFallidos = vehiculosMegatrans.length;
      } else {
        const idgpsPorPatente = new Map();
        flotaMegatrans.forEach((v) => {
          const p = normalizarPatente(v.patente);
          if (p && v.idgps) idgpsPorPatente.set(p, v.idgps);
        });

        // Resolver cada vehículo nuestro a un idgps real por patente, con
        // dedup (mismo criterio que antes): por idgps repetido (dos
        // vehiculos nuestros apuntando al mismo equipo) y por patente ya
        // puesta por Pressa (misma unidad con GPS de los dos proveedores).
        const idgpsVistos = new Set();
        const resueltos = []; // { idgps, alias, patente }
        vehiculosMegatrans.forEach((veh) => {
          const patenteNormalizada = normalizarPatente(veh.getString("patente"));
          const idgps = patenteNormalizada ? idgpsPorPatente.get(patenteNormalizada) : null;
          if (!idgps) {
            megatransFallidos++; // no se pudo resolver este vehículo en la plataforma nueva
            return;
          }
          if (idgpsVistos.has(idgps) || patentesPressa.has(patenteNormalizada)) {
            megatransOmitidos++;
            return;
          }
          idgpsVistos.add(idgps);
          resueltos.push({ idgps: idgps, alias: veh.getString("codigo"), patente: veh.getString("patente") });
        });
        debugMt.resueltos = resueltos.length;

        if (resueltos.length > 0) {
          const equiposCsv = resueltos.map((r) => r.idgps).join(",");
          const { fecha: fechaDesde, hora: horaDesde } = fechaHoraArgentina(startDate);
          const { fecha: fechaHasta, hora: horaHasta } = fechaHoraArgentina(endDate);

          const pedirOdometros = (fecha, hora) => {
            try {
              const res = $http.send({
                url: mtApiBase + "getOdometer",
                method: "POST",
                timeout: 30,
                headers: { "Content-Type": "application/x-www-form-urlencoded" },
                body: formBody({ apikey: mtApikey, token: mtToken, equipo: equiposCsv, fecha: fecha, hora: hora, odometro_gps: "1" }),
              });
              const body = res.json || {};
              const porEquipo = new Map();
              if (res.statusCode === 200 && body.status === 200 && Array.isArray(body.data)) {
                body.data.forEach((entrada) => {
                  Object.keys(entrada).forEach((idgps) => {
                    const datoEquipo = entrada[idgps];
                    if (datoEquipo && datoEquipo.Odometro !== undefined) {
                      porEquipo.set(idgps, parseFloat(String(datoEquipo.Odometro).replace(/,/g, "")));
                    }
                  });
                });
              }
              return { porEquipo: porEquipo, http: res.statusCode, apiStatus: body.status, cantidad: Array.isArray(body.data) ? body.data.length : null, muestra: JSON.stringify(body.data).slice(0, 1500) };
            } catch (e) {
              return { porEquipo: new Map(), error: String(e) };
            }
          };

          const r1 = pedirOdometros(fechaDesde, horaDesde);
          const r2 = pedirOdometros(fechaHasta, horaHasta);
          const odometroInicio = r1.porEquipo;
          const odometroFin = r2.porEquipo;
          debugMt.odometroInicio = { http: r1.http, apiStatus: r1.apiStatus, cantidad: r1.cantidad, error: r1.error, fecha: fechaDesde, hora: horaDesde, muestra: r1.muestra };
          debugMt.odometroFin = { http: r2.http, apiStatus: r2.apiStatus, cantidad: r2.cantidad, error: r2.error, fecha: fechaHasta, hora: horaHasta, muestra: r2.muestra };

          // Techo generoso (muy por encima de lo que puede recorrer
          // legítimamente un camión en el rango pedido) para descartar
          // contadores de odómetro rotos/desbordados del lado de
          // Megatrans (ya se vio un caso real con un valor de más de mil
          // millones de km) en vez de sumarlos como si fueran reales.
          const MAX_KM_RAZONABLE = 50000;

          resueltos.forEach((r) => {
            const inicio = odometroInicio.get(r.idgps);
            const fin = odometroFin.get(r.idgps);
            if (inicio === undefined || fin === undefined || isNaN(inicio) || isNaN(fin)) {
              megatransFallidos++;
              return;
            }
            const distanciaKm = fin - inicio;
            if (distanciaKm < 0 || distanciaKm > MAX_KM_RAZONABLE) {
              megatransFallidos++;
              return;
            }
            unidades.push({ alias: r.alias, patente: r.patente, distanciaKm: distanciaKm, proveedor: "megatrans" });
          });
        }
      }
    }
  }

  return c.json(200, { total: unidades.length, unidades: unidades, megatransFallidos: megatransFallidos, megatransOmitidos: megatransOmitidos, _debugMegatrans: debugMt });
}, $apis.requireRecordAuth("usuarios"));

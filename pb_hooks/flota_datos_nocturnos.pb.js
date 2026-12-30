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
  // Fecha del día anterior a ayer -- se usa como contexto para no cortar por
  // la mitad una parada que arrancó antes de medianoche (ver calcularAgregados).
  const anteayerArg = new Date(Date.UTC(hoyArg.getUTCFullYear(), hoyArg.getUTCMonth(), hoyArg.getUTCDate() - 2));
  const fechaAnteayer = anteayerArg.getUTCFullYear() + "-" + pad(anteayerArg.getUTCMonth() + 1) + "-" + pad(anteayerArg.getUTCDate());
  // Unix seconds del rango (medianoche a medianoche hora Argentina = +3hs en UTC).
  const desdeUnix = Math.floor(Date.UTC(ayerArg.getUTCFullYear(), ayerArg.getUTCMonth(), ayerArg.getUTCDate(), 3, 0, 0) / 1000);
  const hastaUnix = desdeUnix + 86400 - 1;

  const UMBRAL_VELOCIDAD_DETENIDO = 3;
  const UMBRAL_DURACION_PARADA_SEGUNDOS = 15 * 60;
  const MAX_GAP_SEGUNDOS = 2 * 3600;
  const MAX_GAP_METROS = 500;
  const UMBRAL_EXCESO_KMH = 90;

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
  function calcularAgregados(puntos, puntosContexto) {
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

    // Para detectar una parada que arrancó antes de medianoche y sigue hoy,
    // se antepone la cola del día anterior (ya guardada anoche) solo como
    // contexto para esta detección -- la parada se atribuye completa al día
    // en que TERMINA, así que cerrarCorridaSiAplica descarta cualquier
    // corrida que termine antes del primer punto de hoy (esa ya se contó en
    // el resumen de ayer).
    const contexto = (puntosContexto || [])
      .filter((p) => p.timestamp !== null && p.timestamp !== undefined)
      .sort((a, b) => a.timestamp - b.timestamp);
    const conContexto = contexto.concat(ordenados);

    let paradasCantidad = 0;
    let paradasDuracionSeg = 0;
    function cerrarCorridaSiAplica(desde, hasta) {
      const primero = conContexto[desde];
      const ultimo = conContexto[hasta];
      if (ultimo.timestamp < ordenados[0].timestamp) return;
      const duracionSeg = ultimo.timestamp - primero.timestamp;
      if (duracionSeg >= UMBRAL_DURACION_PARADA_SEGUNDOS) {
        paradasCantidad++;
        paradasDuracionSeg += duracionSeg;
      }
    }
    let corridaInicio = null;
    for (let i = 0; i < conContexto.length; i++) {
      if (corridaInicio !== null) {
        const anterior = conContexto[i - 1];
        const actual = conContexto[i];
        const gapSeg = actual.timestamp - anterior.timestamp;
        const gapMetros = distanciaMetros(anterior.lat, anterior.lng, actual.lat, actual.lng);
        if (gapSeg > MAX_GAP_SEGUNDOS || gapMetros > MAX_GAP_METROS) {
          cerrarCorridaSiAplica(corridaInicio, i - 1);
          corridaInicio = null;
        }
      }
      const detenido = conContexto[i].velocidad <= UMBRAL_VELOCIDAD_DETENIDO;
      if (detenido && corridaInicio === null) {
        corridaInicio = i;
      } else if (!detenido && corridaInicio !== null) {
        cerrarCorridaSiAplica(corridaInicio, i - 1);
        corridaInicio = null;
      }
    }
    if (corridaInicio !== null) cerrarCorridaSiAplica(corridaInicio, conContexto.length - 1);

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
        // Corte solo por tiempo acá (sin el tope de distancia que sí usa el
        // corte de paradas de arriba): a velocidad de ruta, dos puntos GPS
        // consecutivos están rutinariamente a más de 500m, así que exigir
        // ese tope acá dejaba horas_uso/minutos_exceso_velocidad en casi
        // cero para cualquier unidad circulando.
        if (gapSeg <= MAX_GAP_SEGUNDOS) {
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
    let puntosContexto = [];
    try {
      const filaAnterior = dao.findFirstRecordByFilter("flota_trazado_diario", "alias = {:a} && fecha = {:f}", { a: alias, f: fechaAnteayer });
      if (filaAnterior) puntosContexto = JSON.parse(filaAnterior.getString("puntos") || "[]");
    } catch (e) { puntosContexto = []; }
    const agregados = calcularAgregados(puntos, puntosContexto);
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
    // Techo generoso (muy por encima de lo que puede recorrer legítimamente
    // un camión en un día) para descartar lecturas inconsistentes del lado
    // del proveedor en vez de guardarlas como si fueran reales (mismo
    // criterio que MAX_KM_RAZONABLE en pb_hooks/km_real.pb.js).
    const MAX_KM_RAZONABLE = 50000;
    const distBody = distRes.json || {};
    const kmPorAliasPressa = new Map();
    if (distRes.statusCode === 200 && distBody.errorCode === 0) {
      ((distBody.data && distBody.data.vehicles) || []).forEach((v) => {
        const d = v.distance || 0;
        kmPorAliasPressa.set(v.alias || v.name || "", (d >= 0 && d <= MAX_KM_RAZONABLE) ? d : 0);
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
          console.log("flota_datos_nocturnos: no se pudo resolver el vid de Pressa para " + alias + " -- no se guarda nada, queda para el reintento de las 6am");
          return;
        }

        let histRes;
        try {
          histRes = $http.send({
            url: base + "ws_report_historic.php", method: "POST", headers: { "Content-Type": "application/json" }, timeout: 40,
            body: JSON.stringify({ clientHash: clientHash, sessionKey: sessionKey, timestamp: Math.floor(Date.now() / 1000), vid: vid, startDate: desdeUnix, endDate: hastaUnix, minSpeed: 0, maxSpeed: 250, skip: "0" }),
          });
        } catch (e) {
          console.log("flota_datos_nocturnos: falló el histórico Pressa de " + alias + ": " + (e && e.message ? e.message : String(e)) + " -- no se guarda nada, queda para el reintento de las 6am");
          return;
        }
        const histBody = histRes.json || {};
        if (histRes.statusCode !== 200 || histBody.errorCode !== 0) {
          console.log("flota_datos_nocturnos: Pressa devolvió un error para " + alias + " -- no se guarda nada, queda para el reintento de las 6am");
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
    // Margen generoso (no los 10 min que usan las rutas en vivo): esta
    // tanda puede tardar 30-40 min en procesar las 84 unidades de
    // Megatrans, así que un token "fresco" al arrancar debe seguir
    // vigente hasta el final.
    const TOKEN_MARGEN_SEGUNDOS = 2 * 3600;
    let tokenRow = null;
    try { tokenRow = dao.findFirstRecordByFilter("pressa_cache", "clave = 'megatrans_token'"); } catch (e) { tokenRow = null; }
    let mtToken = (tokenRow && (ahoraUnix - tokenRow.getInt("actualizado")) < (TOKEN_VIDA_SEGUNDOS - TOKEN_MARGEN_SEGUNDOS)) ? leerDatosCache(tokenRow).token : null;

    // Si Megatrans rechaza el token cacheado, invalidar la fila en
    // pressa_cache -- si no, la PRÓXIMA tanda (6am o la noche siguiente)
    // vuelve a leer el mismo token malo (mismo patrón que pressa.pb.js/km_real.pb.js).
    const invalidarTokenMegatransCache = () => {
      try {
        const filaVieja = tokenRow || dao.findFirstRecordByFilter("pressa_cache", "clave = 'megatrans_token'");
        if (filaVieja) { filaVieja.set("actualizado", 0); dao.saveRecord(filaVieja); }
      } catch (e) { /* no bloquear el flujo principal por esto */ }
    };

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
      } else {
        invalidarTokenMegatransCache(); // token cacheado revocado/inválido -- no reusarlo en la próxima tanda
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
        console.log("flota_datos_nocturnos: no se pudo resolver idgps de Megatrans para " + alias + " -- no se guarda nada, queda para el reintento de las 6am");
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
    // Mismo techo que en el bloque Pressa de este cron (try/catch separado,
    // sin variables compartidas entre bloques -- hay que redeclararlo acá).
    const MAX_KM_RAZONABLE = 50000;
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
    // getOdometer de Megatrans parece devolver un único valor por FECHA (la
    // "hora" no cambia el resultado): pedirlo con fecha=ayer para el inicio
    // Y fecha=ayer para el fin (aunque con horas distintas) da el mismo
    // valor para los dos y la resta siempre da 0 -- confirmado en test
    // (2026-12-29): las 38 unidades Megatrans dieron km=0 con este rango de
    // un solo día, pero "Km real" con un rango que cruza dos fechas
    // distintas sí trae valores reales. Para medir lo recorrido EN el día
    // de ayer hay que comparar el cierre del día anterior a ayer contra el
    // cierre de ayer (dos fechas distintas), no el inicio y el fin de ayer.
    const fechaCierreAnteayer = fechaHoraArgentina(desdeUnix - 86400).fecha;
    const odometroInicio = resueltos.length > 0 ? pedirOdometros(fechaCierreAnteayer, horaHasta) : new Map();
    const odometroFin = resueltos.length > 0 ? pedirOdometros(fechaHasta, horaHasta) : new Map();
    const kmPorIdgps = new Map();
    resueltos.forEach((r) => {
      const inicio = odometroInicio.get(r.idgps);
      const fin = odometroFin.get(r.idgps);
      if (inicio !== undefined && fin !== undefined && !isNaN(inicio) && !isNaN(fin) && fin >= inicio) {
        const distanciaKm = fin - inicio;
        if (distanciaKm <= MAX_KM_RAZONABLE) kmPorIdgps.set(r.idgps, distanciaKm);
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
          console.log("flota_datos_nocturnos: histórico Megatrans sin datos válidos para " + r.alias + " -- no se guarda nada, queda para el reintento de las 6am");
          return;
        }
        let puntos = histBody.data
          .map((d) => {
            const lat = parseFloat(d.latitud);
            const lng = parseFloat(d.longitud);
            const fechaHoraTexto = (d.fecha && d.hora) ? (d.fecha + " " + d.hora) : null;
            const m = fechaHoraTexto ? /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(fechaHoraTexto) : null;
            const timestamp = m ? (Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) / 1000 + 3 * 3600) : null;
            const decodificarEntidadesHtml = (s) => String(s || "")
              .replace(/&aacute;/g, "á").replace(/&eacute;/g, "é").replace(/&iacute;/g, "í")
              .replace(/&oacute;/g, "ó").replace(/&uacute;/g, "ú").replace(/&ntilde;/g, "ñ")
              .replace(/&Aacute;/g, "Á").replace(/&Eacute;/g, "É").replace(/&Iacute;/g, "Í")
              .replace(/&Oacute;/g, "Ó").replace(/&Uacute;/g, "Ú").replace(/&Ntilde;/g, "Ñ")
              .replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"');
            return { lat: isNaN(lat) ? null : lat, lng: isNaN(lng) ? null : lng, timestamp: timestamp, velocidad: parseFloat(d.velocidad) || 0, domicilio: d.domicilio ? decodificarEntidadesHtml(d.domicilio) : null };
          })
          .filter((p) => p.lat !== null && p.lng !== null && !(p.lat === 0 && p.lng === 0));
        puntos.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
        guardarFilas(r.alias, "megatrans", puntos, kmPorIdgps.get(r.idgps) || 0);
      } catch (e) {
        console.log("flota_datos_nocturnos: falló la unidad Megatrans " + r.alias + ": " + (e && e.message ? e.message : String(e)) + " -- no se guarda nada, queda para el reintento de las 6am");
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
  // Fecha del día anterior a ayer -- contexto para no cortar paradas que
  // cruzan medianoche (ver calcularAgregados, mismo criterio que el cron de las 4am).
  const anteayerArg = new Date(Date.UTC(hoyArg.getUTCFullYear(), hoyArg.getUTCMonth(), hoyArg.getUTCDate() - 2));
  const fechaAnteayer = anteayerArg.getUTCFullYear() + "-" + pad(anteayerArg.getUTCMonth() + 1) + "-" + pad(anteayerArg.getUTCDate());
  const desdeUnix = Math.floor(Date.UTC(ayerArg.getUTCFullYear(), ayerArg.getUTCMonth(), ayerArg.getUTCDate(), 3, 0, 0) / 1000);
  const hastaUnix = desdeUnix + 86400 - 1;
  // Techo generoso para descartar lecturas de odómetro inconsistentes del
  // proveedor en vez de guardarlas como si fueran reales (mismo criterio
  // que MAX_KM_RAZONABLE en pb_hooks/km_real.pb.js).
  const MAX_KM_RAZONABLE = 50000;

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
  const UMBRAL_EXCESO_KMH = 90;

  function distanciaMetros(lat1, lng1, lat2, lng2) {
    const R = 6371000;
    const rad = (g) => (g * Math.PI) / 180;
    const dLat = rad(lat2 - lat1);
    const dLng = rad(lng2 - lng1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  }

  function calcularAgregados(puntos, puntosContexto) {
    const ordenados = puntos.filter((p) => p.timestamp !== null && p.timestamp !== undefined).sort((a, b) => a.timestamp - b.timestamp);
    if (ordenados.length === 0) {
      return { horas_uso: 0, hora_inicio_actividad: "", hora_fin_actividad: "", paradas_cantidad: 0, paradas_duracion_minutos: 0, velocidad_maxima: 0, minutos_exceso_velocidad: 0, puntos_recibidos: 0 };
    }
    // Contexto del día anterior (ver el cron de las 4am para la explicación
    // completa): se antepone solo para la detección de paradas, y
    // cerrarCorridaSiAplica descarta las que terminan antes del primer
    // punto de hoy (atribución: la parada completa va al día en que termina).
    const contexto = (puntosContexto || []).filter((p) => p.timestamp !== null && p.timestamp !== undefined).sort((a, b) => a.timestamp - b.timestamp);
    const conContexto = contexto.concat(ordenados);
    let paradasCantidad = 0;
    let paradasDuracionSeg = 0;
    function cerrarCorridaSiAplica(desde, hasta) {
      const primero = conContexto[desde];
      const ultimo = conContexto[hasta];
      if (ultimo.timestamp < ordenados[0].timestamp) return;
      const duracionSeg = ultimo.timestamp - primero.timestamp;
      if (duracionSeg >= UMBRAL_DURACION_PARADA_SEGUNDOS) { paradasCantidad++; paradasDuracionSeg += duracionSeg; }
    }
    let corridaInicio = null;
    for (let i = 0; i < conContexto.length; i++) {
      if (corridaInicio !== null) {
        const anterior = conContexto[i - 1];
        const actual = conContexto[i];
        const gapSeg = actual.timestamp - anterior.timestamp;
        const gapMetros = distanciaMetros(anterior.lat, anterior.lng, actual.lat, actual.lng);
        if (gapSeg > MAX_GAP_SEGUNDOS || gapMetros > MAX_GAP_METROS) { cerrarCorridaSiAplica(corridaInicio, i - 1); corridaInicio = null; }
      }
      const detenido = conContexto[i].velocidad <= UMBRAL_VELOCIDAD_DETENIDO;
      if (detenido && corridaInicio === null) corridaInicio = i;
      else if (!detenido && corridaInicio !== null) { cerrarCorridaSiAplica(corridaInicio, i - 1); corridaInicio = null; }
    }
    if (corridaInicio !== null) cerrarCorridaSiAplica(corridaInicio, conContexto.length - 1);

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
        // Corte solo por tiempo acá (sin el tope de distancia del corte de
        // paradas de arriba): a velocidad de ruta, dos puntos GPS
        // consecutivos están rutinariamente a más de 500m.
        if (gapSeg <= MAX_GAP_SEGUNDOS) {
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
    let puntosContexto = [];
    try {
      const filaAnterior = dao.findFirstRecordByFilter("flota_trazado_diario", "alias = {:a} && fecha = {:f}", { a: alias, f: fechaAnteayer });
      if (filaAnterior) puntosContexto = JSON.parse(filaAnterior.getString("puntos") || "[]");
    } catch (e) { puntosContexto = []; }
    const agregados = calcularAgregados(puntos, puntosContexto);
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
        const kmHallado = ((distBody.data && distBody.data.vehicles) || []).find((v) => (v.alias || v.name) === alias);
        const kmPressa = (kmHallado && kmHallado.distance >= 0 && kmHallado.distance <= MAX_KM_RAZONABLE) ? kmHallado.distance : 0;

        const monitorRes = $http.send({
          url: base + "ws_monitor_search.php", method: "POST", headers: { "Content-Type": "application/json" }, timeout: 20,
          body: JSON.stringify({ clientHash: clientHash, sessionKey: sessionKey, timestamp: Math.floor(Date.now() / 1000) }),
        });
        const monitorBody = monitorRes.json || {};
        const vehiculoPressa = ((monitorBody.data && monitorBody.data.vehicles) || []).find((v) => (v.vehicle && (v.vehicle.alias || v.vehicle.name)) === alias);
        const vid = vehiculoPressa && vehiculoPressa.vehicle ? vehiculoPressa.vehicle.id : null;
        if (!vid) { console.log("flota_datos_nocturnos (6am): no se pudo resolver el vid de Pressa para " + alias + " -- sigue como hueco"); return; }

        const histRes = $http.send({
          url: base + "ws_report_historic.php", method: "POST", headers: { "Content-Type": "application/json" }, timeout: 40,
          body: JSON.stringify({ clientHash: clientHash, sessionKey: sessionKey, timestamp: Math.floor(Date.now() / 1000), vid: vid, startDate: desdeUnix, endDate: hastaUnix, minSpeed: 0, maxSpeed: 250, skip: "0" }),
        });
        const histBody = histRes.json || {};
        if (histRes.statusCode !== 200 || histBody.errorCode !== 0) {
          console.log("flota_datos_nocturnos (6am): Pressa devolvió un error para " + alias + " -- sigue como hueco");
          return;
        }
        const eventos = (histBody.data && histBody.data.events) || [];
        const puntos = eventos
          .map((e) => ({ lat: e.location && typeof e.location.lat === "number" ? e.location.lat : null, lng: e.location && typeof e.location.lng === "number" ? e.location.lng : null, timestamp: e.datetime || null, velocidad: e.speed || 0 }))
          .filter((p) => p.lat !== null && p.lng !== null && !(p.lat === 0 && p.lng === 0));
        guardarFilas(alias, "pressa", puntos, kmPressa);
      } else {
        // --- Megatrans, una unidad puntual ---
        if (!mtApikey || !mtUsername || !mtPassword) throw new Error("Faltan variables de entorno de Megatrans.");
        let tokenRow = null;
        try { tokenRow = dao.findFirstRecordByFilter("pressa_cache", "clave = 'megatrans_token'"); } catch (e) { tokenRow = null; }
        let mtToken = (tokenRow && (ahoraUnix - tokenRow.getInt("actualizado")) < (6 * 3600 - 2 * 3600)) ? leerDatosCache(tokenRow).token : null;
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
        if (!idgps) { console.log("flota_datos_nocturnos (6am): no se pudo resolver idgps de Megatrans para " + alias + " -- sigue como hueco"); return; }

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
        // Mismo ajuste que en el cron de las 4am: getOdometer de Megatrans
        // devuelve un único valor por FECHA (la "hora" no cambia nada), así
        // que pedir inicio y fin con fecha=ayer para los dos da el mismo
        // valor y la resta siempre da 0 -- comparar el cierre del día
        // anterior a ayer contra el cierre de ayer en cambio.
        const fechaCierreAnteayer = fechaHoraArgentina(desdeUnix - 86400).fecha;
        const odoInicio = pedirOdometro(fechaCierreAnteayer, horaHasta);
        const odoFin = pedirOdometro(fechaHasta, horaHasta);
        const kmCalculado = (odoInicio !== null && odoFin !== null && odoFin >= odoInicio) ? (odoFin - odoInicio) : 0;
        const km = kmCalculado <= MAX_KM_RAZONABLE ? kmCalculado : 0;

        const histRes = $http.send({ url: mtApiBase + "history/get", method: "POST", timeout: 40, headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: formBody({ apikey: mtApikey, token: mtToken, equipo: idgps, fechaIni: fechaDesde + " " + horaDesde, fechaFin: fechaHasta + " " + horaHasta, format: "DateTime" }) });
        const histBody = histRes.json || {};
        if (!(histRes.statusCode === 200 && histBody.status === 200 && Array.isArray(histBody.data))) {
          console.log("flota_datos_nocturnos (6am): histórico Megatrans sin datos válidos para " + alias + " -- sigue como hueco");
          return;
        }
        const puntos = histBody.data
          .map((d) => {
            const lat = parseFloat(d.latitud);
            const lng = parseFloat(d.longitud);
            const fechaHoraTexto = (d.fecha && d.hora) ? (d.fecha + " " + d.hora) : null;
            const m = fechaHoraTexto ? /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(fechaHoraTexto) : null;
            const timestamp = m ? (Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) / 1000 + 3 * 3600) : null;
            const decodificarEntidadesHtml = (s) => String(s || "")
              .replace(/&aacute;/g, "á").replace(/&eacute;/g, "é").replace(/&iacute;/g, "í")
              .replace(/&oacute;/g, "ó").replace(/&uacute;/g, "ú").replace(/&ntilde;/g, "ñ")
              .replace(/&Aacute;/g, "Á").replace(/&Eacute;/g, "É").replace(/&Iacute;/g, "Í")
              .replace(/&Oacute;/g, "Ó").replace(/&Uacute;/g, "Ú").replace(/&Ntilde;/g, "Ñ")
              .replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"');
            return { lat: isNaN(lat) ? null : lat, lng: isNaN(lng) ? null : lng, timestamp: timestamp, velocidad: parseFloat(d.velocidad) || 0, domicilio: d.domicilio ? decodificarEntidadesHtml(d.domicilio) : null };
          })
          .filter((p) => p.lat !== null && p.lng !== null && !(p.lat === 0 && p.lng === 0));
        puntos.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
        guardarFilas(alias, "megatrans", puntos, km);
      }
    } catch (e) {
      console.log("flota_datos_nocturnos (6am): reintento de " + alias + " falló de nuevo, queda como hueco: " + (e && e.message ? e.message : String(e)));
    }
  });
});

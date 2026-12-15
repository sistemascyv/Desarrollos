/// <reference path="../pb_data/types.d.ts" />

// Módulo Fichadas (RRHH) — análisis del reloj biométrico.
//   GET/CRUD de empresas/horarios/legajos/novedades/feriados van directo
//   por las reglas nativas de la colección (pb.collection(...) desde el
//   cliente, ver pb_migrations/1788900000_created_fichadas.js) — no hace
//   falta hook para eso.
//   Este archivo SOLO tiene el import masivo de marcas del reloj, porque
//   necesita deduplicar contra lo que ya está cargado (evitar duplicar si
//   se vuelve a subir un período que se solapa) y eso conviene resolverlo
//   server-side con el dao en vez de N chequeos desde el cliente.
//
// Ver pb_hooks/cheques.pb.js para la explicación de por qué acá adentro
// se decodifican a mano los bytes de auth.get("modulos") en vez de usar
// el array ya interpretado.

// Guardia de consistencia: estado se deriva de fecha_baja (activo = sin
// fecha de baja cargada) -- la pantalla de Personal ya lo mantiene
// así (ver PersonalPage.tsx, "Dar de baja"/"Reactivar"), esto es
// defensa en profundidad por si alguien edita el registro directo por la
// API o el admin de PocketBase sin pasar por esos botones.
onRecordBeforeCreateRequest((e) => {
  e.record.set("estado", !e.record.get("fecha_baja"));
}, "fichadas_legajos");

onRecordBeforeUpdateRequest((e) => {
  e.record.set("estado", !e.record.get("fecha_baja"));
}, "fichadas_legajos");

// Choferes vinculados a Personal (ver
// docs/superpowers/specs/2026-11-25-choferes-vinculo-legajo-design.md): el
// "activo" de un chofer deja de ser un dato propio y pasa a ser un espejo
// del estado del legajo vinculado -- un solo lugar (Personal) para dar de
// alta/baja. Dos direcciones:
// 1) cuando se actualiza un legajo, empuja su estado al chofer vinculado
//    (si hay uno) -- se calcula directo desde fecha_baja, no desde
//    e.record.get("estado"), para no depender del orden en que corran los
//    hooks de "fichadas_legajos" entre sí.
// 2) cuando se crea/edita un chofer (por ej. al vincularlo a un legajo por
//    primera vez, o al cambiarle el legajo), trae el estado actual de ESE
//    legajo -- así vincular o revincular refleja la realidad al instante,
//    y de paso es defensa en profundidad por si alguien edita "activo" a
//    mano por la API sin pasar por la UI.
// Un chofer sin legajo vinculado no se toca en ningún lado -- queda con su
// activo manual (caso legado, ver spec).
onRecordBeforeUpdateRequest((e) => {
  try {
    const dao = $app.dao();
    // findRecordsByFilter (no findFirstRecordByFilter): si por algún motivo
    // hubiera más de un chofer vinculado al mismo legajo (nada en el schema
    // lo impide todavía), sincroniza a todos, no solo al primero que
    // encuentra el filtro.
    const choferesVinculados = dao.findRecordsByFilter("choferes", "legajo = {:legajo}", "", 0, 0, { legajo: e.record.id });
    const estadoNuevo = !e.record.get("fecha_baja");
    choferesVinculados.forEach((chofer) => {
      if (chofer.get("activo") !== estadoNuevo) {
        chofer.set("activo", estadoNuevo);
        dao.saveRecord(chofer);
      }
    });
  } catch (err) { /* ningún chofer vinculado a este legajo */ }
}, "fichadas_legajos");

function sincronizarActivoDesdeLegajo(e) {
  const legajoId = e.record.get("legajo");
  if (!legajoId) return;
  try {
    const dao = $app.dao();
    const legajo = dao.findRecordById("fichadas_legajos", legajoId);
    e.record.set("activo", !!legajo.get("estado"));
  } catch (err) { /* legajo no encontrado */ }
}
onRecordBeforeCreateRequest(sincronizarActivoDesdeLegajo, "choferes");
onRecordBeforeUpdateRequest(sincronizarActivoDesdeLegajo, "choferes");

// Auditoria (2026-12-15): editar una marca ya importada del reloj (fecha/
// hora/tarjeta) no dejaba ningun rastro de quien lo hizo -- editado_por lo
// pone el servidor con el usuario logueado, mismo patron que
// pb_hooks/planilla.pb.js.
onRecordBeforeUpdateRequest((e) => {
  const auth = $apis.requestInfo(e.httpContext).authRecord;
  const quien = auth ? (auth.get("nombre") || auth.get("username") || auth.id) : "";
  e.record.set("editado_por", quien);
}, "fichadas_marcas");

routerAdd("POST", "/api/fichadas/marcas/importar", (c) => {
  const info = $apis.requestInfo(c);
  const auth = info.authRecord;

  const rawModulos = auth.get("modulos");
  const modulosTexto = (Array.isArray(rawModulos) ? String.fromCharCode.apply(null, rawModulos) : JSON.stringify(rawModulos || [])).toLowerCase();
  const tieneAcceso = auth.get("rol") === "admin" || modulosTexto.indexOf("fichadas") !== -1;
  if (!tieneAcceso) {
    return c.json(403, { message: "No tenés acceso al módulo de Fichadas." });
  }

  const body = info.data || {};
  const marcas = Array.isArray(body.marcas) ? body.marcas : [];
  if (!marcas.length) {
    return c.json(400, { message: "No se recibieron marcas para importar." });
  }

  const dao = $app.dao();
  const coleccionMarcas = dao.findCollectionByNameOrId("fichadas_marcas");
  const coleccionLegajos = dao.findCollectionByNameOrId("fichadas_legajos");

  // mapa tarjeta -> id de legajo, una sola consulta (son ~250 legajos, no
  // vale la pena una consulta por marca)
  const legajoPorTarjeta = {};
  dao.findRecordsByFilter(coleccionLegajos.id, "nro_tarjeta != ''", "", 2000, 0).forEach((r) => {
    const t = (r.get("nro_tarjeta") || "").trim();
    if (t) legajoPorTarjeta[t] = r.id;
  });

  // set de "tarjeta|fecha|hora" ya cargadas, para no duplicar si se
  // vuelve a subir un rango de fechas que se solapa con uno anterior.
  let desde = null, hasta = null;
  marcas.forEach((m) => {
    if (!m || !m.fecha) return;
    if (desde === null || m.fecha < desde) desde = m.fecha;
    if (hasta === null || m.fecha > hasta) hasta = m.fecha;
  });
  const existentes = new Set();
  if (desde && hasta) {
    dao.findRecordsByFilter(
      coleccionMarcas.id,
      "fecha >= {:desde} && fecha <= {:hasta}",
      "",
      200000,
      0,
      { desde, hasta }
    ).forEach((r) => {
      existentes.add(r.get("tarjeta") + "|" + r.get("fecha") + "|" + r.get("hora"));
    });
  }

  let importadas = 0, duplicadas = 0, sinLegajo = 0, invalidas = 0;
  marcas.forEach((m) => {
    if (!m || !m.tarjeta || !m.fecha || !m.hora || typeof m.minutos !== "number") {
      invalidas++;
      return;
    }
    const clave = m.tarjeta + "|" + m.fecha + "|" + m.hora;
    if (existentes.has(clave)) {
      duplicadas++;
      return;
    }
    existentes.add(clave); // por si el mismo archivo trae la línea repetida
    const legajoId = legajoPorTarjeta[m.tarjeta] || "";
    if (!legajoId) sinLegajo++;
    const record = new Record(coleccionMarcas, {
      legajo: legajoId,
      tarjeta: m.tarjeta,
      fecha: m.fecha,
      hora: m.hora,
      minutos: m.minutos,
      deposito: m.deposito || "",
      reloj: m.reloj || "",
      archivo_origen: m.archivo || "",
    });
    try {
      dao.saveRecord(record);
      importadas++;
    } catch (e) {
      invalidas++;
    }
  });

  return c.json(200, { importadas, duplicadas, sinLegajo, invalidas, total: marcas.length });
}, $apis.requireRecordAuth("usuarios"));

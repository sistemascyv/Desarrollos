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
  const body = info.data || {};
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

// Verificación manual pendiente en test:
// - POST /api/celulares/equipos con un IMEI inválido (14 dígitos, o dígito
//   verificador incorrecto) debe devolver 400.
// - Alta de equipo con código o IMEI repetido debe devolver 400 con el
//   mensaje de "ya existe".
// - Alta de línea con numero repetido debe devolver 400.
// - POST /api/celulares/lineas/:id/estado sobre una línea en_uso debe
//   rechazarse con 400.
// - Entregar un equipo que no está "disponible" debe devolver 400.
// - Entregar con una línea que no está "libre" debe devolver 400.
// - Entrega con equipo_anterior: debe quedar un movimiento de devolucion
//   aparte para ese equipo, y su estado debe pasar a "disponible".
// - Anular una entrega debe devolver el equipo (y su línea, si tenía) al
//   estado anterior real, no siempre a "disponible" (probar con una unidad
//   que tuvo 2 entregas y se anula la segunda -- debe volver a "entregado").
// - Firmar un acta de un movimiento que no es "entrega" debe devolver 400.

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
  const responsableExterno = (body.responsable_externo || "").trim();
  if (tipo === "entrega" && !body.persona && !responsableExterno) {
    return c.json(400, { message: "Una entrega necesita una persona o un responsable externo." });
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
      responsable_externo: responsableExterno,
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

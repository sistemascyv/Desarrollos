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

// Personas elegibles para una entrega, con campos restringidos: el módulo
// "celulares" NO tiene acceso directo a fichadas_legajos (expondría
// sueldo básico, categoría y motivo de baja a cualquiera con este
// módulo) -- esta ruta es la única forma en que el frontend ve personas,
// y solo devuelve lo necesario para elegir/mostrar a alguien.
routerAdd("GET", "/api/celulares/personas", (c) => {
  const info = $apis.requestInfo(c);
  const auth = info.authRecord;
  const tieneAcceso = require(`${__hooks}/_lib_modulos.js`).tieneModulo(auth, ["celulares"]);
  if (!tieneAcceso) {
    throw new ForbiddenError("No tenés permiso para esto.");
  }

  const dao = $app.dao();
  // Filtro vacio ("") hace que PocketBase 0.22.55 devuelva 400 "invalid or
  // empty filter expression" -- hay que pasar algo siempre-verdadero.
  const personas = dao.findRecordsByFilter("fichadas_legajos", "id != ''", "nombre", 2000, 0);
  return c.json(200, personas.map((p) => ({
    id: p.id,
    nombre: p.get("nombre"),
    dni: p.get("dni"),
    nro_legajo: p.get("nro_legajo"),
    empresa: p.get("empresa"),
    estado: p.get("estado"),
  })));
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
// - Firmar un acta de un movimiento que no es "entrega", o que está
//   anulado, debe devolver 400.
// - Devolución/pérdida-robo/baja de un equipo con línea asignada: la línea
//   debe volver a "libre" sin mandarla en el body.
// - Anular la única entrega de una línea (sin otro movimiento después)
//   debe dejarla "libre", no "en_uso".
// - Entrega con equipo_anterior reutilizando la MISMA línea que tenía el
//   equipo anterior ("se pasa el chip"): debe aceptarse aunque la línea
//   esté "en_uso", y debe seguir "en_uso" después (no pasar por "libre").
// - Entrega con equipo_anterior usando una línea DISTINTA (o ninguna): la
//   línea vieja del equipo anterior debe quedar "libre".
// - Anular una entrega con equipo_anterior debe anular también la
//   devolución automática del equipo viejo y devolverle su línea si tenía.
// - Traspaso de chip y baja del equipo viejo: entregar E1 con L1, entregar
//   E2 con equipo_anterior=E1 reutilizando L1 (el chip pasa), después dar
//   de baja E1. L1 debe seguir "en_uso" (la tiene E2), NO volver a "libre".
// - Reparación y vuelta: entregar con línea, mandar a reparar, volver de
//   reparación -- la línea debe quedar "libre" al volver (el equipo queda
//   "disponible", ya no está con nadie).
// - Anular una línea manual: si una línea quedó "alarma"/"suspendida"/
//   "baja" a mano después de su última devolución, anular un movimiento
//   viejo de esa línea no debe tocarle el estado (solo se auto-libera si
//   hoy está "en_uso").

routerAdd("POST", "/api/celulares/movimientos", (c) => {
  function recalcularEstadoEquipo(dao, equipoId) {
    const movs = dao.findRecordsByFilter("celulares_movimientos", "equipo = {:e} && anulado = false", "-fecha,-created", 1, 0, { e: equipoId });
    const equipo = dao.findRecordById("celulares_equipos", equipoId);
    const ESTADO_POR_TIPO = { entrega: "entregado", devolucion: "disponible", reparacion: "en_reparacion", vuelta_reparacion: "disponible", perdido_robado: "perdido_robado", baja: "baja" };
    equipo.set("estado", movs.length ? (ESTADO_POR_TIPO[movs[0].get("tipo")] || "disponible") : "disponible");
    dao.saveRecord(equipo);
  }
  const TIPOS_QUE_AFECTAN_LINEA = "(tipo = 'entrega' || tipo = 'devolucion' || tipo = 'perdido_robado' || tipo = 'baja' || tipo = 'vuelta_reparacion')";
  // Una linea queda libre no solo con una devolucion: perdido_robado, baja
  // y vuelta_reparacion tambien terminan su uso (el equipo vuelve a estar
  // disponible, ya no esta con nadie). Si no queda ningun movimiento
  // relevante (p.ej. se anulo la unica entrega), tambien debe quedar
  // libre. Excepcion: si alguien ya puso la linea a mano en alarma/
  // suspendida/baja despues de la ultima devolucion, no la pisamos de
  // vuelta a "libre" solo por recalcular (una entrega real SI gana
  // siempre, porque significa que alguien la esta usando de verdad).
  function recalcularEstadoLinea(dao, lineaId) {
    if (!lineaId) return;
    const movs = dao.findRecordsByFilter("celulares_movimientos", "linea = {:l} && anulado = false && " + TIPOS_QUE_AFECTAN_LINEA, "-fecha,-created", 1, 0, { l: lineaId });
    const linea = dao.findRecordById("celulares_lineas", lineaId);
    const nuevoEstado = (movs.length && movs[0].get("tipo") === "entrega") ? "en_uso" : "libre";
    if (nuevoEstado === "libre" && linea.get("estado") !== "en_uso") return;
    linea.set("estado", nuevoEstado);
    dao.saveRecord(linea);
  }
  // Linea actualmente asociada a un equipo (segun su ultima entrega
  // vigente) -- se usa para liberar la linea en devolucion/perdido_robado/
  // baja/vuelta_reparacion, que no la piden en el body porque el
  // frontend solo la pide en "entrega". Verifica que esa linea no haya
  // pasado a otro equipo despues (traspaso de chip): si el movimiento mas
  // reciente de la propia linea no es esa misma entrega, ya no es suya.
  function lineaActualDelEquipo(dao, equipoId) {
    const ultimaEntrega = dao.findRecordsByFilter("celulares_movimientos", "equipo = {:e} && anulado = false && tipo = 'entrega'", "-fecha,-created", 1, 0, { e: equipoId });
    if (!ultimaEntrega.length) return "";
    const lineaId = ultimaEntrega[0].get("linea");
    if (!lineaId) return "";
    const ultimoMovDeLaLinea = dao.findRecordsByFilter("celulares_movimientos", "linea = {:l} && anulado = false && " + TIPOS_QUE_AFECTAN_LINEA, "-fecha,-created", 1, 0, { l: lineaId });
    return (ultimoMovDeLaLinea.length && ultimoMovDeLaLinea[0].id === ultimaEntrega[0].id) ? lineaId : "";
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
  if (!/^\d{4}-\d{2}-\d{2}$/.test(body.fecha || "")) {
    return c.json(400, { message: "Falta la fecha o no tiene el formato correcto (AAAA-MM-DD)." });
  }
  const fechaComoDate = new Date(body.fecha + "T00:00:00Z");
  if (isNaN(fechaComoDate.getTime()) || fechaComoDate.toISOString().slice(0, 10) !== body.fecha) {
    return c.json(400, { message: "La fecha no es válida." });
  }
  const hoy = new Date().toISOString().slice(0, 10);
  if (body.fecha > hoy) {
    return c.json(400, { message: "La fecha no puede ser futura." });
  }
  const responsableExterno = body.persona ? "" : (body.responsable_externo || "").trim();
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

  // Invariante cronologico: el estado siempre se recalcula tomando el
  // movimiento vigente mas reciente por fecha/created, asi que registrar
  // uno con fecha anterior a un movimiento ya vigente del mismo equipo, de
  // la misma linea o del equipo anterior queda directamente ignorado por
  // ese recalculo y deja el estado inconsistente (ej.: una linea termina
  // "en_uso" por dos equipos a la vez). Se valida contra los 3 por igual.
  function fechaUltimoMovimiento(filtro, params) {
    const movs = dao.findRecordsByFilter("celulares_movimientos", filtro, "-fecha,-created", 1, 0, params);
    return movs.length ? movs[0].get("fecha") : "";
  }
  const fechaMinEquipo = fechaUltimoMovimiento("equipo = {:e} && anulado = false", { e: equipoId });
  if (fechaMinEquipo && body.fecha < fechaMinEquipo) {
    return c.json(400, { message: `La fecha no puede ser anterior al último movimiento de este equipo (${fechaMinEquipo}).` });
  }
  const lineaAValidar = body.linea || lineaActualDelEquipo(dao, equipoId);
  if (lineaAValidar) {
    const fechaMinLinea = fechaUltimoMovimiento("linea = {:l} && anulado = false && " + TIPOS_QUE_AFECTAN_LINEA, { l: lineaAValidar });
    if (fechaMinLinea && body.fecha < fechaMinLinea) {
      return c.json(400, { message: `La fecha no puede ser anterior al último movimiento de esa línea (${fechaMinLinea}).` });
    }
  }
  if (body.equipo_anterior) {
    const fechaMinAnterior = fechaUltimoMovimiento("equipo = {:e} && anulado = false", { e: body.equipo_anterior });
    if (fechaMinAnterior && body.fecha < fechaMinAnterior) {
      return c.json(400, { message: `La fecha no puede ser anterior al último movimiento del equipo anterior (${fechaMinAnterior}).` });
    }
  }

  if (body.linea) {
    let linea;
    try {
      linea = dao.findRecordById("celulares_lineas", body.linea);
    } catch (e) {
      throw new NotFoundError("Línea no encontrada.");
    }
    if (tipo === "entrega" && linea.get("estado") !== "libre") {
      // Excepcion: la linea esta "en_uso" porque la tiene el equipo_anterior
      // que se esta devolviendo en esta misma entrega -- el chip se pasa al
      // equipo nuevo, no hace falta que pase por "libre".
      let laTieneElEquipoAnterior = false;
      if (body.equipo_anterior && linea.get("estado") === "en_uso") {
        laTieneElEquipoAnterior = lineaActualDelEquipo(dao, body.equipo_anterior) === body.linea;
      }
      if (!laTieneElEquipoAnterior) {
        return c.json(400, { message: `La línea ${linea.get("numero")} no está libre (estado actual: ${linea.get("estado")}).` });
      }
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

    // devolucion/perdido_robado/baja/vuelta_reparacion no piden la linea
    // en el body (el formulario solo la pide en "entrega"), pero igual hay
    // que liberar la que el equipo tenia asociada por su ultima entrega
    // vigente -- vuelta_reparacion tambien libera porque el equipo queda
    // "disponible" (ya no esta con nadie).
    let lineaAfectada = body.linea || "";
    if (!lineaAfectada && (tipo === "devolucion" || tipo === "perdido_robado" || tipo === "baja" || tipo === "vuelta_reparacion")) {
      lineaAfectada = lineaActualDelEquipo(txDao, equipoId);
    }

    const movimiento = new Record(coleccion, {
      fecha: body.fecha || "",
      tipo: tipo,
      equipo: equipoId,
      persona: body.persona || "",
      responsable_externo: responsableExterno,
      linea: lineaAfectada,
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
    if (lineaAfectada) recalcularEstadoLinea(txDao, lineaAfectada);

    // Entrega que retira un equipo anterior: se registra como un movimiento
    // de devolucion aparte (acta_firmada=true porque no requiere firma
    // propia) -- asi el estado del equipo anterior sigue derivandose SOLO
    // de sus propios movimientos, sin excepciones al invariante.
    if (equipoAnterior) {
      // Si el equipo anterior tenia linea propia y NO es la misma que se
      // esta entregando ahora, hay que liberarla. Si es la misma, el chip
      // se pasa al equipo nuevo: no se toca aca, ya quedo "en_uso" por la
      // entrega de arriba.
      const lineaDelAnterior = lineaActualDelEquipo(txDao, equipoAnterior.id);
      const lineaALiberar = (lineaDelAnterior && lineaDelAnterior !== lineaAfectada) ? lineaDelAnterior : "";

      const movimientoDevolucion = new Record(coleccion, {
        fecha: body.fecha || "",
        tipo: "devolucion",
        equipo: equipoAnterior.id,
        persona: body.persona || "",
        linea: lineaALiberar,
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
      if (lineaALiberar) recalcularEstadoLinea(txDao, lineaALiberar);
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
  // Una linea queda libre no solo con una devolucion: perdido_robado, baja
  // y vuelta_reparacion tambien terminan su uso. Si no queda ningun
  // movimiento relevante (p.ej. se anulo la unica entrega), tambien debe
  // quedar libre. No pisamos un estado manual (alarma/suspendida/baja)
  // puesto a mano despues de la ultima devolucion -- solo bajamos a
  // "libre" si hoy esta "en_uso" (la transicion real que corresponde).
  function recalcularEstadoLinea(dao, lineaId) {
    if (!lineaId) return;
    const movs = dao.findRecordsByFilter("celulares_movimientos", "linea = {:l} && anulado = false && (tipo = 'entrega' || tipo = 'devolucion' || tipo = 'perdido_robado' || tipo = 'baja' || tipo = 'vuelta_reparacion')", "-fecha,-created", 1, 0, { l: lineaId });
    const linea = dao.findRecordById("celulares_lineas", lineaId);
    const nuevoEstado = (movs.length && movs[0].get("tipo") === "entrega") ? "en_uso" : "libre";
    if (nuevoEstado === "libre" && linea.get("estado") !== "en_uso") return;
    linea.set("estado", nuevoEstado);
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

  // Si es una entrega que retiró un equipo anterior, también hay que
  // anular la devolución automática que se generó para ese equipo viejo
  // (si no, queda "disponible" para siempre aunque la persona lo siga
  // teniendo). Se identifica por la observación que generó esa misma
  // ruta al crearla más la misma fecha -- no hay un vínculo real entre
  // ambos movimientos. Si hay más de una candidata (el mismo par de
  // equipos se intercambió el mismo día más de una vez), se toma la que
  // se creó en el mismo momento que esta entrega o después.
  let devolucionAnteriorVinculada = null;
  if (movimiento.get("tipo") === "entrega" && movimiento.get("equipo_anterior")) {
    try {
      const equipoActual = dao.findRecordById("celulares_equipos", movimiento.get("equipo"));
      const candidatas = dao.findRecordsByFilter(
        "celulares_movimientos",
        "equipo = {:ea} && tipo = 'devolucion' && anulado = false && observaciones = {:obs} && fecha = {:f}",
        "+created", 50, 0,
        { ea: movimiento.get("equipo_anterior"), obs: `Devuelto al recibir ${equipoActual.get("codigo")}.`, f: movimiento.get("fecha") }
      );
      devolucionAnteriorVinculada = candidatas.find((r) => r.get("created") >= movimiento.get("created")) || null;
    } catch (e) { devolucionAnteriorVinculada = null; }
  }

  dao.runInTransaction((txDao) => {
    movimiento.set("anulado", true);
    txDao.saveRecord(movimiento);
    recalcularEstadoEquipo(txDao, movimiento.get("equipo"));
    if (movimiento.get("linea")) recalcularEstadoLinea(txDao, movimiento.get("linea"));

    if (devolucionAnteriorVinculada) {
      devolucionAnteriorVinculada.set("anulado", true);
      txDao.saveRecord(devolucionAnteriorVinculada);
      recalcularEstadoEquipo(txDao, devolucionAnteriorVinculada.get("equipo"));
      if (devolucionAnteriorVinculada.get("linea")) recalcularEstadoLinea(txDao, devolucionAnteriorVinculada.get("linea"));
    }
    return null;
  });

  return c.json(200, {
    id: movimiento.id, anulado: true,
    equipo_anterior_revertido: devolucionAnteriorVinculada ? devolucionAnteriorVinculada.get("equipo") : null,
  });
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
  if (movimiento.get("anulado")) {
    return c.json(400, { message: "Este movimiento está anulado, no se puede firmar." });
  }
  movimiento.set("acta_firmada", true);
  dao.saveRecord(movimiento);
  return c.json(200, { id: movimiento.id, acta_firmada: true });
});

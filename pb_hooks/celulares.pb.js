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

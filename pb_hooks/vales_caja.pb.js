/// <reference path="../pb_data/types.d.ts" />
// Vale de Caja: numeración correlativa asignada por el servidor (nunca
// por el cliente), creado_por y sucursal desde el usuario autenticado
// (sin sucursal cargada no se puede crear un vale -- mismo criterio que
// cotizaciones.pb.js). Ver docs/superpowers/specs/2026-09-23-vale-de-caja-design.md
// y docs/superpowers/specs/2026-10-30-segmentacion-por-sucursal-design.md.
onRecordBeforeCreateRequest((e) => {
  const dao = e.dao || $app.dao();
  const auth = $apis.requestInfo(e.httpContext).authRecord;
  if (!auth) {
    throw new ForbiddenError("No tenés permiso para esto.");
  }
  const sucursal = auth.get("sucursal");
  if (!sucursal) {
    throw new ForbiddenError("Tu usuario no tiene sucursal asignada -- pedile a un administrador que te la cargue en Administración → Usuarios.");
  }

  // Filtro real, no vacío -- un filtro "" rompe findRecordsByFilter en
  // esta versión de PocketBase (ya confirmado varias veces en este
  // proyecto).
  const ultimos = dao.findRecordsByFilter("vales_caja", "numero >= 0", "-numero", 1, 0);
  const siguiente = ultimos.length ? ultimos[0].getInt("numero") + 1 : 1;
  e.record.set("numero", siguiente);
  e.record.set("usado", false);
  e.record.set("sucursal", sucursal);
  e.record.set("creado_por", auth.get("nombre") || auth.get("username") || auth.id);
}, "vales_caja");

routerAdd("POST", "/api/vales-caja/:id/usar", (c) => {
  const info = $apis.requestInfo(c);
  const auth = info.authRecord;
  if (!auth) {
    throw new ForbiddenError("No tenés permiso para esto.");
  }
  const rawModulos = auth.get("modulos");
  const modulosTexto = (Array.isArray(rawModulos) ? String.fromCharCode.apply(null, rawModulos) : JSON.stringify(rawModulos || [])).toLowerCase();
  const tieneAcceso = auth.get("rol") === "admin" || modulosTexto.indexOf("planilla_choferes") !== -1 || modulosTexto.indexOf("vale_caja") !== -1;
  if (!tieneAcceso) {
    throw new ForbiddenError("No tenés permiso para esto.");
  }
  const dao = $app.dao();
  const id = c.pathParam("id");
  let record;
  try {
    record = dao.findRecordById("vales_caja", id);
  } catch (err) {
    throw new NotFoundError("Vale de caja no encontrado.");
  }
  const body = info.data || {};
  // Si ya estaba usado en OTRO período, rechazar en vez de pisarlo en
  // silencio -- con dos pestañas abiertas para el mismo chofer con rangos
  // distintos, la lista de una puede no haberse refrescado y mostrar como
  // libre un vale que la otra ya usó.
  if (record.get("usado") &&
      (record.get("periodo_desde") !== (body.desde || "") || record.get("periodo_hasta") !== (body.hasta || ""))) {
    throw new BadRequestError(
      `Este vale ya está usado en el período ${record.get("periodo_desde")} a ${record.get("periodo_hasta")}. Recargá la pantalla.`
    );
  }
  // Cambio de estado + fila de historial en una sola transaccion -- antes,
  // si el guardado del historial fallaba, el vale quedaba marcado "usado"
  // igual (el error se tragaba a proposito) sin ningun rastro de ese
  // cambio en la coleccion cuyo unico proposito es auditarlo.
  dao.runInTransaction((txDao) => {
    record.set("usado", true);
    record.set("periodo_desde", body.desde || "");
    record.set("periodo_hasta", body.hasta || "");
    txDao.saveRecord(record);
    const coleccionHistorial = txDao.findCollectionByNameOrId("vales_caja_historial");
    txDao.saveRecord(new Record(coleccionHistorial, {
      vale: id,
      accion: "usar",
      periodo_desde: body.desde || "",
      periodo_hasta: body.hasta || "",
      usuario: auth.get("nombre") || auth.get("username") || auth.id,
    }));
    return null;
  });
  return c.json(200, { usado: true });
});

routerAdd("POST", "/api/vales-caja/:id/liberar", (c) => {
  const info = $apis.requestInfo(c);
  const auth = info.authRecord;
  if (!auth) {
    throw new ForbiddenError("No tenés permiso para esto.");
  }
  const rawModulos = auth.get("modulos");
  const modulosTexto = (Array.isArray(rawModulos) ? String.fromCharCode.apply(null, rawModulos) : JSON.stringify(rawModulos || [])).toLowerCase();
  const tieneAcceso = auth.get("rol") === "admin" || modulosTexto.indexOf("planilla_choferes") !== -1 || modulosTexto.indexOf("vale_caja") !== -1;
  if (!tieneAcceso) {
    throw new ForbiddenError("No tenés permiso para esto.");
  }
  const dao = $app.dao();
  const id = c.pathParam("id");
  let record;
  try {
    record = dao.findRecordById("vales_caja", id);
  } catch (err) {
    throw new NotFoundError("Vale de caja no encontrado.");
  }
  // Si este vale ya había quedado "adentro" de una rendición guardada
  // (detalle.vales[].id), liberarlo la deja desactualizada -- la rendición
  // queda con un total que ya no corresponde a lo que el chofer realmente
  // puede cobrar. No hay forma de prevenirlo (Tesorería no sabe de
  // rendiciones), así que se marca para que Planilla avise en vez de
  // mostrar el número viejo como si nada hubiera pasado.
  const afectadas = dao.findRecordsByFilter("rendiciones_choferes", "detalle ~ {:needle}", "", 0, 0, { needle: `"id":"${id}"` });
  dao.runInTransaction((txDao) => {
    record.set("usado", false);
    record.set("periodo_desde", "");
    record.set("periodo_hasta", "");
    txDao.saveRecord(record);
    const coleccionHistorial = txDao.findCollectionByNameOrId("vales_caja_historial");
    txDao.saveRecord(new Record(coleccionHistorial, {
      vale: id,
      accion: "liberar",
      periodo_desde: "",
      periodo_hasta: "",
      usuario: auth.get("nombre") || auth.get("username") || auth.id,
    }));
    for (const r of afectadas) {
      r.set("vales_desactualizados", true);
      txDao.saveRecord(r);
    }
    return null;
  });
  return c.json(200, { usado: false });
});

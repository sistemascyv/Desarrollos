/// <reference path="../pb_data/types.d.ts" />

// "Bot Act Tarifas": un bot en Python + Selenium que corre en una PC de la
// oficina (necesita Chrome real) y aplica un aumento porcentual a las
// tarifas de un sistema de un tercero (ventascyv...). No es parte de este
// backend: acá solo se guarda el RESULTADO de cada corrida, para verlo
// desde Sistema CyV. El bot se lanza desde el navegador con un protocolo
// propio (bottarifas://...) y, al terminar, manda su resultado acá con el
// mismo token del usuario que lo disparó -- por eso alcanza con completar
// ejecutado_por server-side como en el resto del sistema (no confiar en lo
// que mande el cliente).
onRecordBeforeCreateRequest((e) => {
  const auth = $apis.requestInfo(e.httpContext).authRecord;
  e.record.set("ejecutado_por", auth ? (auth.get("nombre") || auth.get("username") || auth.id) : "");
}, "tarifas_bot_ajustes");

// Traba contra correr el bot dos veces en paralelo -- ver migración
// 1789810000_tarifas_bot_lock.js. El bot en sí no sabe nada de esta
// traba (es un proyecto aparte, no se le puede pedir que la actualice al
// terminar); por eso se resuelve solo del lado de cuándo se puede
// INICIAR una corrida nueva, con una ventana fija de 15 minutos.
const MINUTOS_LIMITE_BOT = 15;
routerAdd("POST", "/api/tarifas-bot/iniciar", (c) => {
  const info = $apis.requestInfo(c);
  const auth = info.authRecord;
  if (!auth) {
    throw new ForbiddenError("No tenés permiso para esto.");
  }
  const dao = $app.dao();
  const nombre = auth.get("nombre") || auth.get("username") || auth.id;
  const ahora = new Date();
  const existentes = dao.findRecordsByFilter("tarifas_bot_lock", "id != ''", "-actualizado", 1, 0);
  if (existentes.length) {
    const lock = existentes[0];
    const actualizadoMs = new Date(lock.get("actualizado")).getTime();
    const minutosPasados = (ahora.getTime() - actualizadoMs) / 60000;
    if (minutosPasados < MINUTOS_LIMITE_BOT) {
      throw new BadRequestError(
        `Ya hay una corrida en curso, iniciada hace ${Math.round(minutosPasados)} minuto(s) por ${lock.get("creado_por")}. Esperá a que termine o reintentá en unos minutos.`
      );
    }
    lock.set("creado_por", nombre);
    lock.set("actualizado", ahora.toISOString());
    dao.saveRecord(lock);
  } else {
    const coleccion = dao.findCollectionByNameOrId("tarifas_bot_lock");
    dao.saveRecord(new Record(coleccion, { creado_por: nombre, actualizado: ahora.toISOString() }));
  }
  return c.json(200, { ok: true });
});

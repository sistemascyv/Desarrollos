/// <reference path="../pb_data/types.d.ts" />
// Auditoria de logica (2026-12-16): el unico freno contra disparar el Bot
// Act Tarifas dos veces en paralelo era un estado en memoria de React
// (BotTarifasPage.tsx), que se pierde al recargar la pestana o navegar.
// El bot aplica el % de forma relativa sobre el sistema de terceros --
// correrlo dos veces superpuestas duplica el aumento. Esta coleccion tiene
// una sola fila que funciona como traba: POST /api/tarifas-bot/iniciar
// (pb_hooks/bot_tarifas.pb.js) la crea/actualiza antes de abrir el link
// bottarifas://, y rechaza un segundo inicio si la ultima quedo
// actualizada hace menos de 15 minutos. Append-only desde la UI: solo esa
// ruta la toca (via $app.dao(), que no pasa por reglas de coleccion).
// "actualizado" es un timestamp propio (ISO, puesto por esa misma ruta con
// new Date().toISOString()) en vez de depender de como el runtime JSVM de
// esta version de PocketBase expone los campos created/updated del sistema
// -- evita adivinar ese formato.
migrate((db) => {
  const dao = new Dao(db);

  dao.saveCollection(new Collection({
    "id": "bottarifaslock1",
    "name": "tarifas_bot_lock",
    "type": "base",
    "system": false,
    "schema": [
      {
        "system": false, "id": "btl0creadopor", "name": "creado_por", "type": "text",
        "required": false, "presentable": false, "unique": false,
        "options": { "min": null, "max": null, "pattern": "" }
      },
      {
        "system": false, "id": "btl0actualiz1", "name": "actualizado", "type": "text",
        "required": false, "presentable": false, "unique": false,
        "options": { "min": null, "max": null, "pattern": "" }
      }
    ],
    "indexes": [],
    "listRule": null,
    "viewRule": null,
    "createRule": null,
    "updateRule": null,
    "deleteRule": null,
    "options": {}
  }));

  return null;
}, (db) => {
  const dao = new Dao(db);
  try { dao.deleteCollection(dao.findCollectionByNameOrId('tarifas_bot_lock')); } catch (e) { /* no existía */ }
  return null;
})

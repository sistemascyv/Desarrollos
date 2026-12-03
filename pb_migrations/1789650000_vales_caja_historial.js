/// <reference path="../pb_data/types.d.ts" />
// Historial de uso de vales de caja -- hasta ahora /api/vales-caja/:id/usar y
// /api/vales-caja/:id/liberar (pb_hooks/vales_caja.pb.js) pisaban los campos
// usado/periodo_desde/periodo_hasta del mismo registro cada vez, sin dejar
// ningun rastro de quien hizo cada paso ni cuando. Esta coleccion guarda una
// fila por cada evento, escrita automaticamente por esas mismas rutas (no
// hay boton de guardado nuevo). Ver
// docs/superpowers/specs/2026-12-03-historial-vales-caja-design.md.
// Append-only: createRule/updateRule/deleteRule = null porque solo las
// rutas del servidor (via $app.dao(), que no pasa por reglas de coleccion)
// escriben filas -- nadie puede crear/editar/borrar una fila a mano por API.
migrate((db) => {
  const dao = new Dao(db);

  dao.saveCollection(new Collection({
    "id": "valcajahist0001",
    "name": "vales_caja_historial",
    "type": "base",
    "system": false,
    "schema": [
      {
        "system": false, "id": "vch0vale0001", "name": "vale", "type": "relation",
        "required": true, "presentable": true, "unique": false,
        "options": {
          "collectionId": "valcaja0001reg", "cascadeDelete": true,
          "minSelect": null, "maxSelect": 1, "displayFields": ["numero"]
        }
      },
      {
        "system": false, "id": "vch0accion01", "name": "accion", "type": "select",
        "required": true, "presentable": true, "unique": false,
        "options": { "maxSelect": 1, "values": ["usar", "liberar"] }
      },
      {
        "system": false, "id": "vch0pdesde01", "name": "periodo_desde", "type": "text",
        "required": false, "presentable": false, "unique": false,
        "options": { "min": null, "max": null, "pattern": "" }
      },
      {
        "system": false, "id": "vch0phasta01", "name": "periodo_hasta", "type": "text",
        "required": false, "presentable": false, "unique": false,
        "options": { "min": null, "max": null, "pattern": "" }
      },
      {
        "system": false, "id": "vch0usuario1", "name": "usuario", "type": "text",
        "required": false, "presentable": false, "unique": false,
        "options": { "min": null, "max": null, "pattern": "" }
      }
    ],
    "indexes": [],
    "listRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"planilla_choferes\" || (@request.auth.modulos ~ \"vale_caja\" && vale.sucursal = @request.auth.sucursal))",
    "viewRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"planilla_choferes\" || (@request.auth.modulos ~ \"vale_caja\" && vale.sucursal = @request.auth.sucursal))",
    "createRule": null,
    "updateRule": null,
    "deleteRule": null,
    "options": {}
  }));

  return null;
}, (db) => {
  const dao = new Dao(db);
  try { dao.deleteCollection(dao.findCollectionByNameOrId('vales_caja_historial')); } catch (e) { /* no existía */ }
  return null;
})

/// <reference path="../pb_data/types.d.ts" />
// Trazado GPS crudo por unidad y día -- se purga a los 3 meses (parte
// del job nocturno, ver pb_hooks/flota_datos_nocturnos.pb.js). Un día de
// una unidad activa de Megatrans (~1284 puntos) pesa unos pocos cientos
// de KB en JSON, bien lejos del límite de este campo. Sin listRule --
// no se consulta directo desde el frontend, solo server-side.
migrate((db) => {
  const collection = new Collection({
    "id": "flotatrazad01",
    "name": "flota_trazado_diario",
    "type": "base",
    "system": false,
    "schema": [
      { "system": false, "id": "ftd0alias001", "name": "alias", "type": "text", "required": true, "presentable": true, "unique": false, "options": { "min": null, "max": null, "pattern": "" } },
      { "system": false, "id": "ftd0prove001", "name": "proveedor", "type": "text", "required": true, "presentable": true, "unique": false, "options": { "min": null, "max": null, "pattern": "" } },
      { "system": false, "id": "ftd0fecha001", "name": "fecha", "type": "text", "required": true, "presentable": true, "unique": false, "options": { "min": null, "max": null, "pattern": "" } },
      { "system": false, "id": "ftd0puntos01", "name": "puntos", "type": "json", "required": false, "presentable": false, "unique": false, "options": { "maxSize": 3000000 } }
    ],
    "indexes": [
      "CREATE UNIQUE INDEX `idx_flota_trazado_diario_alias_fecha` ON `flota_trazado_diario` (`alias`, `fecha`)"
    ],
    "listRule": null,
    "viewRule": null,
    "createRule": null,
    "updateRule": null,
    "deleteRule": null,
    "options": {}
  });
  return Dao(db).saveCollection(collection);
}, (db) => {
  const dao = new Dao(db);
  return dao.deleteCollection(dao.findCollectionByNameOrId("flotatrazad01"));
})

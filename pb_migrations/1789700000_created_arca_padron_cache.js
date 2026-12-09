/// <reference path="../pb_data/types.d.ts" />
// Cache del token/sign de WSAA (ARCA) para consultar el Padron A13 sin
// tener que firmar un login nuevo en cada request -- el token dura ~12hs,
// lo refresca un script aparte que corre en el servidor (ver
// scripts/arca/refrescar-token-padron.sh), nunca el frontend ni un
// usuario final. Fila unica (clave = 'padron'), sin ninguna regla de API
// abierta -- mismo patron que pressa_cache (ver
// pb_migrations/1788800000_created_pressa_cache.js): se lee/escribe
// directo por Dao desde pb_hooks, nadie la consulta por REST.
migrate((db) => {
  const collection = new Collection({
    "id": "arcapadroncache",
    "created": "2026-12-09 00:00:00.000Z",
    "updated": "2026-12-09 00:00:00.000Z",
    "name": "arca_padron_cache",
    "type": "base",
    "system": false,
    "schema": [
      {
        "system": false, "id": "apc0clave0001", "name": "clave", "type": "text",
        "required": true, "presentable": true, "unique": true,
        "options": { "min": null, "max": null, "pattern": "" }
      },
      {
        "system": false, "id": "apc0token0001", "name": "token", "type": "text",
        "required": true, "presentable": false, "unique": false,
        "options": { "min": null, "max": null, "pattern": "" }
      },
      {
        "system": false, "id": "apc0sign00001", "name": "sign", "type": "text",
        "required": true, "presentable": false, "unique": false,
        "options": { "min": null, "max": null, "pattern": "" }
      },
      {
        "system": false, "id": "apc0expira001", "name": "expira", "type": "number",
        "required": true, "presentable": false, "unique": false,
        "options": { "min": null, "max": null, "noDecimal": true }
      }
    ],
    "indexes": [],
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
  const collection = dao.findCollectionByNameOrId("arcapadroncache");

  return dao.deleteCollection(collection);
})

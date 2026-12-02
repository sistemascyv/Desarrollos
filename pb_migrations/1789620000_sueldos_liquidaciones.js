/// <reference path="../pb_data/types.d.ts" />
// Historial de liquidaciones de sueldo -- hasta ahora Sueldos → Liquidación
// (Administrativos y Choferes) solo calculaba y mostraba, sin guardar nada.
// Esta colección guarda una "foto" de cada liquidación cuando se confirma
// con el botón "Guardar liquidación" de esas pantallas (ver
// docs/superpowers/specs/2026-12-02-perfil-empleado-design.md). Una fila =
// una persona + un período, con upsert: si ya había una guardada para esa
// combinación se pisa (es una corrección, nunca se versiona). "detalle"
// guarda el objeto de resultado completo tal como ya lo calculan
// calcularLiquidacionSueldoMensual (motor.ts, tipo "administrativo") o
// LiquidacionChoferesSub.tsx (tipo "chofer") -- mismo patrón que
// reportes_archivo.datos (json sin tipar en el front, se castea al leer).
migrate((db) => {
  const dao = new Dao(db);

  dao.saveCollection(new Collection({
    "id": "sld0liquida01",
    "name": "sueldos_liquidaciones",
    "type": "base",
    "system": false,
    "schema": [
      {
        "system": false, "id": "sdl0legajo001", "name": "legajo", "type": "relation",
        "required": true, "presentable": false, "unique": false,
        "options": {
          "collectionId": "fchd0legajos001", "cascadeDelete": false,
          "minSelect": null, "maxSelect": 1, "displayFields": ["nombre"]
        }
      },
      {
        "system": false, "id": "sdl0tipo00001", "name": "tipo", "type": "select",
        "required": true, "presentable": true, "unique": false,
        "options": { "maxSelect": 1, "values": ["administrativo", "chofer"] }
      },
      {
        "system": false, "id": "sdl0periodo01", "name": "periodo", "type": "text",
        "required": true, "presentable": true, "unique": false,
        "options": { "min": 7, "max": 7, "pattern": "^[0-9]{4}-[0-9]{2}$" }
      },
      {
        "system": false, "id": "sdl0bruto0001", "name": "bruto", "type": "number",
        "required": false, "presentable": false, "unique": false,
        "options": { "min": null, "max": null, "noDecimal": false }
      },
      {
        "system": false, "id": "sdl0descue001", "name": "total_descuentos", "type": "number",
        "required": false, "presentable": false, "unique": false,
        "options": { "min": null, "max": null, "noDecimal": false }
      },
      {
        "system": false, "id": "sdl0neto00001", "name": "neto", "type": "number",
        "required": false, "presentable": false, "unique": false,
        "options": { "min": null, "max": null, "noDecimal": false }
      },
      {
        "system": false, "id": "sdl0detalle01", "name": "detalle", "type": "json",
        "required": false, "presentable": false, "unique": false,
        "options": { "maxSize": 2000000 }
      },
      {
        "system": false, "id": "sdl0calcpor01", "name": "calculado_por", "type": "text",
        "required": false, "presentable": false, "unique": false,
        "options": { "min": null, "max": null, "pattern": "" }
      }
    ],
    "indexes": [
      "CREATE UNIQUE INDEX `idx_sueldos_liquidaciones_legajo_periodo` ON `sueldos_liquidaciones` (`legajo`, `periodo`)"
    ],
    "listRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"personal\" || @request.auth.modulos ~ \"sueldos\")",
    "viewRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"personal\" || @request.auth.modulos ~ \"sueldos\")",
    "createRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"sueldos\")",
    "updateRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"sueldos\")",
    "deleteRule": "@request.auth.rol = \"admin\"",
    "options": {}
  }));

  return null;
}, (db) => {
  const dao = new Dao(db);
  try { dao.deleteCollection(dao.findCollectionByNameOrId('sueldos_liquidaciones')); } catch (e) { /* no existía */ }
  return null;
})

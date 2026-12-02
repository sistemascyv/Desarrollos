/// <reference path="../pb_data/types.d.ts" />
// Historial de rendiciones de chofer -- hasta ahora Liquidacion > Planilla
// Choferes (PlanillaChoferesPage.tsx) no guardaba ningun registro de la
// rendicion en si: el Excel exportado era el unico rastro permanente. Esta
// coleccion guarda una "foto" completa de cada rendicion cuando se confirma
// con el boton "Guardar rendicion" (ver
// docs/superpowers/specs/2026-12-02-rendiciones-choferes-historial-design.md).
// Una fila = un chofer + un rango de fechas exacto. A diferencia de
// sueldos_liquidaciones, el guardado "pisa pero avisa" se resuelve en
// codigo (buscar si ya existe una fila para ese chofer+rango, confirmar con
// el usuario, update en vez de create solo si confirma) -- por eso esta
// coleccion NO tiene indice unico. "detalle" guarda
// { choferNombre, tramos, vales, summary, generadoPor } (mismo patron que
// sueldos_liquidaciones.detalle / reportes_archivo.datos: json sin tipar en
// el front, se castea al leer). No toca vales_caja ni su mecanismo de
// usado/periodo_desde/periodo_hasta.
migrate((db) => {
  const dao = new Dao(db);

  dao.saveCollection(new Collection({
    "id": "rnd0choferes01",
    "name": "rendiciones_choferes",
    "type": "base",
    "system": false,
    "schema": [
      {
        "system": false, "id": "rnd0chofer001", "name": "chofer", "type": "relation",
        "required": true, "presentable": true, "unique": false,
        "options": {
          "collectionId": "henbj40l3bk5gl8", "cascadeDelete": false,
          "minSelect": null, "maxSelect": 1, "displayFields": ["nombre"]
        }
      },
      {
        "system": false, "id": "rnd0pdesde001", "name": "periodo_desde", "type": "text",
        "required": true, "presentable": true, "unique": false,
        "options": { "min": 10, "max": 10, "pattern": "^[0-9]{4}-[0-9]{2}-[0-9]{2}$" }
      },
      {
        "system": false, "id": "rnd0phasta001", "name": "periodo_hasta", "type": "text",
        "required": true, "presentable": true, "unique": false,
        "options": { "min": 10, "max": 10, "pattern": "^[0-9]{4}-[0-9]{2}-[0-9]{2}$" }
      },
      {
        "system": false, "id": "rnd0total0001", "name": "total_a_liquidar", "type": "number",
        "required": false, "presentable": false, "unique": false,
        "options": { "min": null, "max": null, "noDecimal": false }
      },
      {
        "system": false, "id": "rnd0detalle01", "name": "detalle", "type": "json",
        "required": false, "presentable": false, "unique": false,
        "options": { "maxSize": 2000000 }
      },
      {
        "system": false, "id": "rnd0guardpor1", "name": "guardado_por", "type": "text",
        "required": false, "presentable": false, "unique": false,
        "options": { "min": null, "max": null, "pattern": "" }
      }
    ],
    "indexes": [],
    "listRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"planilla_choferes\")",
    "viewRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"planilla_choferes\")",
    "createRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"planilla_choferes\")",
    "updateRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"planilla_choferes\")",
    "deleteRule": "@request.auth.rol = \"admin\"",
    "options": {}
  }));

  return null;
}, (db) => {
  const dao = new Dao(db);
  try { dao.deleteCollection(dao.findCollectionByNameOrId('rendiciones_choferes')); } catch (e) { /* no existía */ }
  return null;
})

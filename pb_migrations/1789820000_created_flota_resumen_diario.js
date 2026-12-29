/// <reference path="../pb_data/types.d.ts" />
// Agregado diario por unidad (km, horas de uso, paradas, velocidad) --
// nunca se borra, incluso después de que el crudo en flota_trazado_diario
// se purgue a los 3 meses. Alimentado por el job nocturno (ver
// pb_hooks/flota_datos_nocturnos.pb.js). Ver
// docs/superpowers/specs/2026-12-29-flota-datos-nocturnos-reportes-design.md.
migrate((db) => {
  const collection = new Collection({
    "id": "flotaresumen01",
    "name": "flota_resumen_diario",
    "type": "base",
    "system": false,
    "schema": [
      { "system": false, "id": "frd0alias001", "name": "alias", "type": "text", "required": true, "presentable": true, "unique": false, "options": { "min": null, "max": null, "pattern": "" } },
      { "system": false, "id": "frd0prove001", "name": "proveedor", "type": "text", "required": true, "presentable": true, "unique": false, "options": { "min": null, "max": null, "pattern": "" } },
      { "system": false, "id": "frd0fecha001", "name": "fecha", "type": "text", "required": true, "presentable": true, "unique": false, "options": { "min": null, "max": null, "pattern": "" } },
      { "system": false, "id": "frd0km000001", "name": "km", "type": "number", "required": false, "presentable": false, "unique": false, "options": { "min": 0, "max": null, "noDecimal": false } },
      { "system": false, "id": "frd0horas001", "name": "horas_uso", "type": "number", "required": false, "presentable": false, "unique": false, "options": { "min": 0, "max": null, "noDecimal": false } },
      { "system": false, "id": "frd0hinic001", "name": "hora_inicio_actividad", "type": "text", "required": false, "presentable": false, "unique": false, "options": { "min": null, "max": null, "pattern": "" } },
      { "system": false, "id": "frd0hfin0001", "name": "hora_fin_actividad", "type": "text", "required": false, "presentable": false, "unique": false, "options": { "min": null, "max": null, "pattern": "" } },
      { "system": false, "id": "frd0pcant001", "name": "paradas_cantidad", "type": "number", "required": false, "presentable": false, "unique": false, "options": { "min": 0, "max": null, "noDecimal": true } },
      { "system": false, "id": "frd0pdur0001", "name": "paradas_duracion_minutos", "type": "number", "required": false, "presentable": false, "unique": false, "options": { "min": 0, "max": null, "noDecimal": false } },
      { "system": false, "id": "frd0vmax0001", "name": "velocidad_maxima", "type": "number", "required": false, "presentable": false, "unique": false, "options": { "min": 0, "max": null, "noDecimal": false } },
      { "system": false, "id": "frd0mexc0001", "name": "minutos_exceso_velocidad", "type": "number", "required": false, "presentable": false, "unique": false, "options": { "min": 0, "max": null, "noDecimal": false } },
      { "system": false, "id": "frd0prec0001", "name": "puntos_recibidos", "type": "number", "required": false, "presentable": false, "unique": false, "options": { "min": 0, "max": null, "noDecimal": true } }
    ],
    "indexes": [
      "CREATE UNIQUE INDEX `idx_flota_resumen_diario_alias_fecha` ON `flota_resumen_diario` (`alias`, `fecha`)"
    ],
    "listRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"flota_posicion\")",
    "viewRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"flota_posicion\")",
    "createRule": null,
    "updateRule": null,
    "deleteRule": "@request.auth.rol = \"admin\"",
    "options": {}
  });
  return Dao(db).saveCollection(collection);
}, (db) => {
  const dao = new Dao(db);
  return dao.deleteCollection(dao.findCollectionByNameOrId("flotaresumen01"));
})

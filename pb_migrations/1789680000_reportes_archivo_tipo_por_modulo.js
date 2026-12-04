/// <reference path="../pb_data/types.d.ts" />
// reportes_archivo es compartida por dos modulos distintos via el
// campo "tipo" ("combustible" | "cubiertas"), pero listRule/viewRule/
// createRule dejaban que un usuario con CUALQUIERA de los dos modulos
// leyera/creara registros de AMBOS tipos -- el filtro por tipo era
// solo de la UI, no de la regla de PocketBase. Confirmado en vivo
// durante un audit de permisos de esta sesion. Se aprovecha este fix
// para pasar el operador sobre el campo JSON modulos de "?=" a "~"
// (patron ya establecido en el resto del proyecto -- control_cheques
// tuvo este mismo bug de operador hace tiempo). updateRule (ya null)
// y deleteRule (ya admin-only) no se tocan. Ver
// docs/superpowers/specs/2026-12-04-fixes-permisos-megatest-design.md.
migrate((db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId('reportes_archivo');
  const regla = '@request.auth.id != "" && (@request.auth.rol = "admin" || (@request.auth.modulos ~ "consumo_combustible" && tipo = "combustible") || (@request.auth.modulos ~ "panel_cubiertas" && tipo = "cubiertas"))';
  collection.listRule = regla;
  collection.viewRule = regla;
  collection.createRule = regla;
  return dao.saveCollection(collection);
}, (db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId('reportes_archivo');
  const reglaVieja = '@request.auth.id != "" && (@request.auth.rol = "admin" || @request.auth.modulos ?= "consumo_combustible" || @request.auth.modulos ?= "panel_cubiertas")';
  collection.listRule = reglaVieja;
  collection.viewRule = reglaVieja;
  collection.createRule = reglaVieja;
  return dao.saveCollection(collection);
})

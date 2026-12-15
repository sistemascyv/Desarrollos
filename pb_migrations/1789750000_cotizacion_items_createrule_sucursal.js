/// <reference path="../pb_data/types.d.ts" />
// Auditoria de seguridad (2026-12-15): createRule de cotizacion_items
// (cotizacionitm1) se quedo en la version vieja de 1789300000 ("modulos ~
// cotizador") cuando 1789340000 le agrego el filtro de sucursal a
// listRule/viewRule -- un usuario con modulo "cotizador" podia crear un
// item contra una cotizacion.id de OTRA sucursal via API directa. Se
// alinea createRule con el mismo patron que ya usan listRule/viewRule.
migrate((db) => {
  const dao = new Dao(db);
  const items = dao.findCollectionByNameOrId('cotizacionitm1');
  items.createRule = '@request.auth.id != "" && (@request.auth.rol = "admin" || (@request.auth.modulos ~ "cotizador" && cotizacion.sucursal = @request.auth.sucursal))';
  return dao.saveCollection(items);
}, (db) => {
  const dao = new Dao(db);
  const items = dao.findCollectionByNameOrId('cotizacionitm1');
  items.createRule = '@request.auth.id != "" && (@request.auth.rol = "admin" || @request.auth.modulos ~ "cotizador")';
  return dao.saveCollection(items);
})

/// <reference path="../pb_data/types.d.ts" />
// El Cotizador ahora puede crear un cliente nuevo directo (ver
// docs/superpowers/plans/2026-12-09-cotizador-cuit-arca.md, Task 5) --
// un usuario que solo tiene el modulo "cotizador" (sin "clientes") debe
// poder completar ese alta, asi que createRule se amplia para incluirlo.
// updateRule/deleteRule quedan sin cambios: el Cotizador solo necesita
// crear clientes, nunca editarlos ni borrarlos.
migrate((db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId('ao9eo8ib8n0a6cp');
  collection.createRule = '@request.auth.id != "" && (@request.auth.rol = "admin" || @request.auth.modulos ~ "clientes" || @request.auth.modulos ~ "cotizador")';
  return dao.saveCollection(collection);
}, (db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId('ao9eo8ib8n0a6cp');
  collection.createRule = '@request.auth.id != "" && (@request.auth.rol = "admin" || @request.auth.modulos ~ "clientes")';
  return dao.saveCollection(collection);
})

/// <reference path="../pb_data/types.d.ts" />
// Auditoria de seguridad (2026-12-15): el listRule/viewRule de "clientes"
// (nombre+CUIT) habia quedado en "@request.auth.id != ''" desde su alta
// original y nunca se corrigio cuando 1789580000 migro create/update/delete
// a permiso por modulo -- cualquier usuario logueado, sin modulo
// "clientes"/"cotizador"/"planilla_choferes", podia listar toda la cartera
// de clientes via API directa. Se agrega "planilla_choferes" porque
// PlanillaChoferesPage.tsx tambien lee esta coleccion (combo de cliente
// por viaje).
//
// Nota: "choferes"/"vehiculos"/"rutas" quedan FUERA de este fix a proposito
// -- son solo nombre/codigo/localidad (sin DNI ni datos sensibles) y se
// leen ampliamente desde Fichadas, Sueldos, Planilla, Tesoreria y Flota
// para mostrar nombres en combos/listados; restringir su listRule a un
// solo modulo "dueno" rompe esas pantallas. Su exposicion amplia es un
// diseño valido para datos de catalogo de baja sensibilidad, no un bug.
migrate((db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId('ao9eo8ib8n0a6cp');
  const regla = '@request.auth.id != "" && (@request.auth.rol = "admin" || @request.auth.modulos ~ "clientes" || @request.auth.modulos ~ "cotizador" || @request.auth.modulos ~ "planilla_choferes")';
  collection.listRule = regla;
  collection.viewRule = regla;
  return dao.saveCollection(collection);
}, (db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId('ao9eo8ib8n0a6cp');
  collection.listRule = '@request.auth.id != ""';
  collection.viewRule = '@request.auth.id != ""';
  return dao.saveCollection(collection);
})

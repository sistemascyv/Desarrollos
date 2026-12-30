/// <reference path="../pb_data/types.d.ts" />
// Review final de rama (Stock de Celulares): ActaEntregaPage expande
// persona.empresa para mostrar la sucursal/área en el acta. Sin este
// permiso, un usuario que solo tiene el módulo "celulares" (no "fichadas"/
// "reportes"/"vacaciones"/"personal"/"sueldos") recibe el expand vacío sin
// ningún error (PocketBase lo omite en silencio, mismo bug ya documentado
// en 1789400000_vacaciones_reportes_permisos_faltantes.js), y el acta sale
// con "Sucursal/Área: —".
migrate((db) => {
  const dao = new Dao(db);
  const regla = '@request.auth.id != "" && (@request.auth.rol = "admin" || @request.auth.modulos ~ "fichadas" || @request.auth.modulos ~ "reportes" || @request.auth.modulos ~ "vacaciones" || @request.auth.modulos ~ "personal" || @request.auth.modulos ~ "sueldos" || @request.auth.modulos ~ "celulares")';
  const collection = dao.findCollectionByNameOrId('fichadas_empresas');
  collection.listRule = regla;
  collection.viewRule = regla;
  return dao.saveCollection(collection);
}, (db) => {
  const dao = new Dao(db);
  const reglaOriginal = '@request.auth.id != "" && (@request.auth.rol = "admin" || @request.auth.modulos ~ "fichadas" || @request.auth.modulos ~ "reportes" || @request.auth.modulos ~ "vacaciones" || @request.auth.modulos ~ "personal" || @request.auth.modulos ~ "sueldos")';
  const collection = dao.findCollectionByNameOrId('fichadas_empresas');
  collection.listRule = reglaOriginal;
  collection.viewRule = reglaOriginal;
  return dao.saveCollection(collection);
})

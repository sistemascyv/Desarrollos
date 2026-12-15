/// <reference path="../pb_data/types.d.ts" />
// Decision del dueño (auditoria de seguridad 2026-12-15): el detalle
// completo de una liquidacion (bruto/descuentos/neto) solo lo debe ver
// quien tenga el modulo "sueldos" (o admin) -- se saca "personal" del
// listRule/viewRule. PersonalPage.tsx (modulo "personal") no lee esta
// coleccion para nada (solo usa sueldos_basico_historial, que sigue
// intacta), asi que esto no rompe ninguna pantalla existente; lo unico
// que cambia es que PerfilEmpleadoPage.tsx deja de mostrar la seccion
// "Liquidaciones" a quien no tenga modulo sueldos (ver ese archivo).
migrate((db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId('sld0liquida01');
  const regla = '@request.auth.id != "" && (@request.auth.rol = "admin" || @request.auth.modulos ~ "sueldos")';
  collection.listRule = regla;
  collection.viewRule = regla;
  return dao.saveCollection(collection);
}, (db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId('sld0liquida01');
  const regla = '@request.auth.id != "" && (@request.auth.rol = "admin" || @request.auth.modulos ~ "personal" || @request.auth.modulos ~ "sueldos")';
  collection.listRule = regla;
  collection.viewRule = regla;
  return dao.saveCollection(collection);
})

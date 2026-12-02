/// <reference path="../pb_data/types.d.ts" />
// La pagina de Perfil de Empleado (Personal -> tocar un nombre) esta
// protegida con RequireModule moduleId="personal" pero lee
// fichadas_vacaciones y fichadas_marcas, que todavia no le daban lectura
// al modulo "personal" -- mismo bug de permisos cruzados ya documentado
// varias veces en este proyecto (ver 1789500000/1789540000). PocketBase
// aplica el listRule como filtro, asi que un usuario solo-"personal" veia
// las secciones de Vacaciones y Ultimas fichadas vacias en silencio (200
// con 0 filas), no un error. Solo lectura -- create/update siguen
// restringidos a los modulos que ya los manejaban.
migrate((db) => {
  const dao = new Dao(db);

  const vacaciones = dao.findCollectionByNameOrId('fichadas_vacaciones');
  vacaciones.listRule = '@request.auth.id != "" && (@request.auth.rol = "admin" || @request.auth.modulos ~ "vacaciones" || @request.auth.modulos ~ "fichadas" || @request.auth.modulos ~ "sueldos" || @request.auth.modulos ~ "reportes" || @request.auth.modulos ~ "personal")';
  vacaciones.viewRule = vacaciones.listRule;
  dao.saveCollection(vacaciones);

  const marcas = dao.findCollectionByNameOrId('fichadas_marcas');
  marcas.listRule = '@request.auth.id != "" && (@request.auth.rol = "admin" || @request.auth.modulos ~ "fichadas" || @request.auth.modulos ~ "reportes" || @request.auth.modulos ~ "vacaciones" || @request.auth.modulos ~ "sueldos" || @request.auth.modulos ~ "personal")';
  marcas.viewRule = marcas.listRule;
  dao.saveCollection(marcas);

  return null;
}, (db) => {
  const dao = new Dao(db);

  const vacaciones = dao.findCollectionByNameOrId('fichadas_vacaciones');
  vacaciones.listRule = '@request.auth.id != "" && (@request.auth.rol = "admin" || @request.auth.modulos ~ "vacaciones" || @request.auth.modulos ~ "fichadas" || @request.auth.modulos ~ "sueldos" || @request.auth.modulos ~ "reportes")';
  vacaciones.viewRule = vacaciones.listRule;
  dao.saveCollection(vacaciones);

  const marcas = dao.findCollectionByNameOrId('fichadas_marcas');
  marcas.listRule = '@request.auth.id != "" && (@request.auth.rol = "admin" || @request.auth.modulos ~ "fichadas" || @request.auth.modulos ~ "reportes" || @request.auth.modulos ~ "vacaciones" || @request.auth.modulos ~ "sueldos")';
  marcas.viewRule = marcas.listRule;
  dao.saveCollection(marcas);

  return null;
})

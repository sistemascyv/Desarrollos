/// <reference path="../pb_data/types.d.ts" />
// usuarios.listRule dejaba que cualquier usuario autenticado, sin
// ningun modulo ni rol, listara nombre+rol+modulos+email de los 18
// usuarios reales via GET /api/collections/usuarios/records --
// confirmado en vivo durante un audit de permisos de esta sesion.
// viewRule/createRule/updateRule/deleteRule ya estaban bien acotados
// (self-or-admin / admin-only); solo listRule quedaba abierto. La
// unica pantalla que lista usuarios (UsuariosTab.tsx) ya esta gateada
// por RequireAdmin en App.tsx, asi que ningun flujo real depende de
// que un no-admin pueda listar usuarios. Ver
// docs/superpowers/specs/2026-12-04-fixes-permisos-megatest-design.md.
migrate((db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId('usuarios');
  collection.listRule = '@request.auth.rol = "admin"';
  return dao.saveCollection(collection);
}, (db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId('usuarios');
  collection.listRule = '@request.auth.id != ""';
  return dao.saveCollection(collection);
})

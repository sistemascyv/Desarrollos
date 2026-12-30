/// <reference path="../pb_data/types.d.ts" />
// Stock de Celulares: reemplaza la planilla de Excel que controla entrega
// de celulares a choferes y administrativos, lineas de Claro e IMEIs. Ver
// docs/superpowers/specs/2026-12-30-stock-celulares-design.md.
//
// estado de celulares_equipos/celulares_lineas NO se edita a mano (salvo
// alarma/suspendida/baja de linea, que son estados manuales) -- lo
// recalcula pb_hooks/celulares.pb.js a partir del ultimo movimiento no
// anulado, mismo patron que choferes.activo <-> fichadas_legajos.estado.
// Por eso create/update/delete de las 3 colecciones quedan en null: solo
// escribe el servidor via $app.dao() desde las rutas custom, nunca la API
// REST directa (mismo patron que cuadro_tarifario/cuadro_tarifario_minimos).
//
// "usuario" en celulares_movimientos es texto (nombre), no relacion a
// "usuarios" -- mismo patron que vales_caja_historial.usuario.
migrate((db) => {
  const dao = new Dao(db);

  const equipos = new Collection({
    "id": "celequipos0001",
    "name": "celulares_equipos",
    "type": "base",
    "system": false,
    "schema": [
      { "system": false, "id": "ceq0codigo01", "name": "codigo", "type": "text", "required": true, "presentable": true, "unique": true, "options": { "min": null, "max": null, "pattern": "" } },
      { "system": false, "id": "ceq0marca001", "name": "marca_modelo", "type": "text", "required": true, "presentable": true, "unique": false, "options": { "min": null, "max": null, "pattern": "" } },
      { "system": false, "id": "ceq0imei0001", "name": "imei", "type": "text", "required": true, "presentable": true, "unique": true, "options": { "min": 15, "max": 15, "pattern": "^[0-9]{15}$" } },
      { "system": false, "id": "ceq0numser01", "name": "numero_serie", "type": "text", "required": false, "presentable": false, "unique": false, "options": { "min": null, "max": null, "pattern": "" } },
      { "system": false, "id": "ceq0condic01", "name": "condicion", "type": "select", "required": true, "presentable": false, "unique": false, "options": { "maxSelect": 1, "values": ["nuevo", "usado"] } },
      { "system": false, "id": "ceq0fecalt01", "name": "fecha_alta", "type": "text", "required": true, "presentable": false, "unique": false, "options": { "min": null, "max": null, "pattern": "" } },
      { "system": false, "id": "ceq0estado01", "name": "estado", "type": "select", "required": true, "presentable": true, "unique": false, "options": { "maxSelect": 1, "values": ["disponible", "entregado", "en_reparacion", "perdido_robado", "baja"] } }
    ],
    "indexes": [],
    "listRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"celulares\")",
    "viewRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"celulares\")",
    "createRule": null,
    "updateRule": null,
    "deleteRule": null,
    "options": {}
  });
  dao.saveCollection(equipos);

  const lineas = new Collection({
    "id": "cellineas0001",
    "name": "celulares_lineas",
    "type": "base",
    "system": false,
    "schema": [
      { "system": false, "id": "cln0numero01", "name": "numero", "type": "text", "required": true, "presentable": true, "unique": true, "options": { "min": null, "max": null, "pattern": "" } },
      { "system": false, "id": "cln0sim00001", "name": "sim", "type": "text", "required": false, "presentable": false, "unique": false, "options": { "min": null, "max": null, "pattern": "" } },
      { "system": false, "id": "cln0abono001", "name": "abono", "type": "text", "required": false, "presentable": false, "unique": false, "options": { "min": null, "max": null, "pattern": "" } },
      { "system": false, "id": "cln0estado01", "name": "estado", "type": "select", "required": true, "presentable": true, "unique": false, "options": { "maxSelect": 1, "values": ["en_uso", "libre", "alarma", "suspendida", "baja"] } }
    ],
    "indexes": [],
    "listRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"celulares\")",
    "viewRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"celulares\")",
    "createRule": null,
    "updateRule": null,
    "deleteRule": null,
    "options": {}
  });
  dao.saveCollection(lineas);

  const movimientos = new Collection({
    "id": "celmovimien001",
    "name": "celulares_movimientos",
    "type": "base",
    "system": false,
    "schema": [
      { "system": false, "id": "cmv0fecha001", "name": "fecha", "type": "text", "required": true, "presentable": true, "unique": false, "options": { "min": null, "max": null, "pattern": "" } },
      { "system": false, "id": "cmv0tipo0001", "name": "tipo", "type": "select", "required": true, "presentable": true, "unique": false, "options": { "maxSelect": 1, "values": ["entrega", "devolucion", "reparacion", "vuelta_reparacion", "perdido_robado", "baja"] } },
      { "system": false, "id": "cmv0equipo01", "name": "equipo", "type": "relation", "required": true, "presentable": false, "unique": false, "options": { "collectionId": "celequipos0001", "cascadeDelete": false, "minSelect": null, "maxSelect": 1, "displayFields": ["codigo"] } },
      { "system": false, "id": "cmv0person01", "name": "persona", "type": "relation", "required": false, "presentable": false, "unique": false, "options": { "collectionId": dao.findCollectionByNameOrId("fichadas_legajos").id, "cascadeDelete": false, "minSelect": null, "maxSelect": 1, "displayFields": ["nombre"] } },
      { "system": false, "id": "cmv0linea001", "name": "linea", "type": "relation", "required": false, "presentable": false, "unique": false, "options": { "collectionId": "cellineas0001", "cascadeDelete": false, "minSelect": null, "maxSelect": 1, "displayFields": ["numero"] } },
      { "system": false, "id": "cmv0equipan01", "name": "equipo_anterior", "type": "relation", "required": false, "presentable": false, "unique": false, "options": { "collectionId": "celequipos0001", "cascadeDelete": false, "minSelect": null, "maxSelect": 1, "displayFields": ["codigo"] } },
      { "system": false, "id": "cmv0costo001", "name": "costo", "type": "number", "required": false, "presentable": false, "unique": false, "options": { "min": 0, "max": null, "noDecimal": false } },
      { "system": false, "id": "cmv0taller01", "name": "taller", "type": "text", "required": false, "presentable": false, "unique": false, "options": { "min": null, "max": null, "pattern": "" } },
      { "system": false, "id": "cmv0accesor01", "name": "accesorios", "type": "text", "required": false, "presentable": false, "unique": false, "options": { "min": null, "max": null, "pattern": "" } },
      { "system": false, "id": "cmv0actafir01", "name": "acta_firmada", "type": "bool", "required": false, "presentable": true, "unique": false, "options": {} },
      { "system": false, "id": "cmv0observa01", "name": "observaciones", "type": "text", "required": false, "presentable": false, "unique": false, "options": { "min": null, "max": null, "pattern": "" } },
      { "system": false, "id": "cmv0anulado01", "name": "anulado", "type": "bool", "required": false, "presentable": true, "unique": false, "options": {} },
      { "system": false, "id": "cmv0usuario01", "name": "usuario", "type": "text", "required": false, "presentable": false, "unique": false, "options": { "min": null, "max": null, "pattern": "" } }
    ],
    "indexes": [],
    "listRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"celulares\")",
    "viewRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"celulares\")",
    "createRule": null,
    "updateRule": null,
    "deleteRule": null,
    "options": {}
  });
  dao.saveCollection(movimientos);

  // --- Sumar "celulares" a los modulos que pueden leer fichadas_legajos ---
  const legajos = dao.findCollectionByNameOrId("fichadas_legajos");
  const reglaLegajosConCelulares = '@request.auth.id != "" && (@request.auth.rol = "admin" || @request.auth.modulos ~ "fichadas" || @request.auth.modulos ~ "reportes" || @request.auth.modulos ~ "vacaciones" || @request.auth.modulos ~ "personal" || @request.auth.modulos ~ "sueldos" || @request.auth.modulos ~ "celulares")';
  legajos.listRule = reglaLegajosConCelulares;
  legajos.viewRule = reglaLegajosConCelulares;
  dao.saveCollection(legajos);

  return null;
}, (db) => {
  const dao = new Dao(db);

  const legajos = dao.findCollectionByNameOrId("fichadas_legajos");
  const reglaLegajosOriginal = '@request.auth.id != "" && (@request.auth.rol = "admin" || @request.auth.modulos ~ "fichadas" || @request.auth.modulos ~ "reportes" || @request.auth.modulos ~ "vacaciones" || @request.auth.modulos ~ "personal" || @request.auth.modulos ~ "sueldos")';
  legajos.listRule = reglaLegajosOriginal;
  legajos.viewRule = reglaLegajosOriginal;
  dao.saveCollection(legajos);

  dao.deleteCollection(dao.findCollectionByNameOrId("celmovimien001"));
  dao.deleteCollection(dao.findCollectionByNameOrId("cellineas0001"));
  dao.deleteCollection(dao.findCollectionByNameOrId("celequipos0001"));
  return null;
})

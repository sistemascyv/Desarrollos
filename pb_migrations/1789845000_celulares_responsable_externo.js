/// <reference path="../pb_data/types.d.ts" />
// Amplia "entrega" para cubrir responsables que no son empleados
// (oficinas/departamentos, familiares de los dueños, líneas de
// alarma/módem) -- no tienen ficha en fichadas_legajos. Ver
// docs/superpowers/specs/2026-12-30-stock-celulares-design.md.
migrate((db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId('celmovimien001');

  collection.schema.addField(new SchemaField({
    "system": false,
    "id": "cmv0respext01",
    "name": "responsable_externo",
    "type": "text",
    "required": false,
    "presentable": false,
    "unique": false,
    "options": { "min": null, "max": null, "pattern": "" }
  }));
  dao.saveCollection(collection);

  return null;
}, (db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId('celmovimien001');
  collection.schema.removeField('cmv0respext01');
  return dao.saveCollection(collection);
})

/// <reference path="../pb_data/types.d.ts" />
// Auditoria de robustez (2026-12-15): fichadas_marcas se puede editar
// (updateRule = modulo "fichadas") sin dejar ningun rastro de quien tocó
// una marca ya importada del reloj -- se puede "limpiar" una llegada
// tarde o inventar una salida sin que quede registrado. Se agrega
// editado_por, puesto por el servidor (ver pb_hooks/fichadas.pb.js).
migrate((db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId('fchd0marcas0001');
  collection.schema.addField(new SchemaField({
    system: false, id: 'fchm0editadopor', name: 'editado_por', type: 'text',
    required: false, presentable: false, unique: false, options: {},
  }));
  return dao.saveCollection(collection);
}, (db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId('fchd0marcas0001');
  collection.schema.removeField('fchm0editadopor');
  return dao.saveCollection(collection);
})

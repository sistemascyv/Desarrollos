/// <reference path="../pb_data/types.d.ts" />
// Auditoria de seguridad (2026-12-15): cheques no dejaba ningun rastro de
// quien creo/edito un registro (a diferencia de Planilla/Vale de Caja).
// Se agregan creado_por/editado_por, puestos por el servidor en
// pb_hooks/cheques.pb.js -- el frontend no manda nada, no se puede falsear.
// El permiso de editar/borrar (cualquiera con modulo control_cheques, no
// solo admin) queda igual que hoy -- eso fue una decision de producto ya
// tomada en 1788481000_updated_cheques_delete.js, no se toca.
migrate((db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId('cheqctrl0001pnd');
  collection.schema.addField(new SchemaField({
    system: false, id: 'chq0creadopor', name: 'creado_por', type: 'text',
    required: false, presentable: false, unique: false, options: {},
  }));
  collection.schema.addField(new SchemaField({
    system: false, id: 'chq0editadopor', name: 'editado_por', type: 'text',
    required: false, presentable: false, unique: false, options: {},
  }));
  return dao.saveCollection(collection);
}, (db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId('cheqctrl0001pnd');
  collection.schema.removeField('chq0creadopor');
  collection.schema.removeField('chq0editadopor');
  return dao.saveCollection(collection);
})

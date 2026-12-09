/// <reference path="../pb_data/types.d.ts" />
// Cotizador/Clientes: permite cargar el CUIT al dar de alta un cliente,
// para autocompletar la razon social consultando el Padron de ARCA (ver
// docs/superpowers/specs/2026-12-09-cotizador-cuit-arca-design.md). No es
// unique a nivel de base -- la deduplicacion la hace el frontend buscando
// por cuit antes de crear (ver web/src/lib/clientesArca.ts).
migrate((db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId('ao9eo8ib8n0a6cp');
  collection.schema.addField(new SchemaField({
    system: false, id: 'cli0cuit00001', name: 'cuit', type: 'text',
    required: false, presentable: true, unique: false,
    options: { min: null, max: null, pattern: '' },
  }));
  return dao.saveCollection(collection);
}, (db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId('ao9eo8ib8n0a6cp');
  collection.schema.removeField('cli0cuit00001');
  return dao.saveCollection(collection);
})

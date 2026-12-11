/// <reference path="../pb_data/types.d.ts" />
// Cotizador: cargo opcional "Cambio de Zona" (checkbox + % editable,
// analogo a Seguro pero destildado por defecto y calculado sobre el
// Sub-Total en vez del Valor Declarado). Ver
// docs/superpowers/specs/2026-12-11-cotizador-cambio-zona-design.md.
migrate((db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId('cotizaciones01');
  collection.schema.addField(new SchemaField({
    system: false, id: 'cot0camzonact1', name: 'cambio_zona_activo', type: 'bool',
    required: false, presentable: false, unique: false, options: {},
  }));
  collection.schema.addField(new SchemaField({
    system: false, id: 'cot0camzonap01', name: 'cambio_zona_porcentaje', type: 'number',
    required: false, presentable: false, unique: false,
    options: { min: 0, max: null, noDecimal: false },
  }));
  collection.schema.addField(new SchemaField({
    system: false, id: 'cot0camzona001', name: 'cambio_zona', type: 'number',
    required: false, presentable: false, unique: false,
    options: { min: 0, max: null, noDecimal: false },
  }));
  return dao.saveCollection(collection);
}, (db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId('cotizaciones01');
  collection.schema.removeField('cot0camzonact1');
  collection.schema.removeField('cot0camzonap01');
  collection.schema.removeField('cot0camzona001');
  return dao.saveCollection(collection);
})

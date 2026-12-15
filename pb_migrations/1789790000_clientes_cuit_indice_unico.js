/// <reference path="../pb_data/types.d.ts" />
// Auditoria de robustez (2026-12-15): "cuit" se dejo explicitamente sin
// unique a nivel de base (ver 1789690000_clientes_cuit.js), confiando
// solo en el chequeo "buscar antes de crear" del frontend -- dos altas
// simultaneas del mismo CUIT (una desde Cotizador, otra desde Clientes)
// podian duplicar el cliente. Verificado contra produccion antes de
// migrar: no hay CUIT duplicados hoy. Indice parcial (excluye '') porque
// el campo es opcional.
migrate((db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId('ao9eo8ib8n0a6cp');
  collection.indexes = [
    "CREATE UNIQUE INDEX `idx_clientes_cuit` ON `clientes` (`cuit`) WHERE `cuit` != ''"
  ];
  return dao.saveCollection(collection);
}, (db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId('ao9eo8ib8n0a6cp');
  collection.indexes = [];
  return dao.saveCollection(collection);
})

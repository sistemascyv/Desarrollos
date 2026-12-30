/// <reference path="../pb_data/types.d.ts" />
// Hallazgo del review de Task 7 (stock de celulares): "unique": true a
// nivel de campo en celulares_equipos.imei/codigo y celulares_lineas.numero
// (1789840000_created_celulares.js) no crea ninguna restriccion real en
// esta version de PocketBase -- mismo bug ya documentado y corregido para
// otras colecciones, ver 1789310000_numeros_correlativos_indice_unico.js y
// 1789790000_clientes_cuit_indice_unico.js. Verificado contra el dataset
// real cargado en 1789850000_seed_celulares.js antes de migrar: sin
// duplicados. Indice de imei es parcial (excluye '') porque hay equipos
// con IMEI en blanco pendiente de corregir.
migrate((db) => {
  const dao = new Dao(db);

  const equipos = dao.findCollectionByNameOrId("celequipos0001");
  equipos.indexes = [
    "CREATE UNIQUE INDEX `idx_celulares_equipos_codigo` ON `celulares_equipos` (`codigo`)",
    "CREATE UNIQUE INDEX `idx_celulares_equipos_imei` ON `celulares_equipos` (`imei`) WHERE `imei` != ''"
  ];
  dao.saveCollection(equipos);

  const lineas = dao.findCollectionByNameOrId("cellineas0001");
  lineas.indexes = [
    "CREATE UNIQUE INDEX `idx_celulares_lineas_numero` ON `celulares_lineas` (`numero`)"
  ];
  return dao.saveCollection(lineas);
}, (db) => {
  const dao = new Dao(db);

  const equipos = dao.findCollectionByNameOrId("celequipos0001");
  equipos.indexes = [];
  dao.saveCollection(equipos);

  const lineas = dao.findCollectionByNameOrId("cellineas0001");
  lineas.indexes = [];
  return dao.saveCollection(lineas);
})

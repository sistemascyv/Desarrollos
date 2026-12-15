/// <reference path="../pb_data/types.d.ts" />
// Auditoria de seguridad/robustez (2026-12-15):
// - fichadas_legajos.nro_tarjeta no tenia ninguna restriccion real --
//   si dos legajos quedaban con la misma tarjeta por error, todas las
//   marcas de ambos empleados se mezclaban en silencio (el mapa
//   tarjeta->legajo de pb_hooks/fichadas.pb.js y motor.ts usa la ultima
//   que encuentra). Verificado contra produccion antes de este fix: no
//   hay tarjetas duplicadas hoy (0 filas en NULL/''). Indice parcial
//   (excluye '') para no romper un legajo que todavia no tiene tarjeta
//   asignada.
// - rendiciones_choferes no tenia ningun indice -- el chequeo de "ya
//   existe una rendicion para este chofer+periodo" vivia solo en el
//   frontend (PlanillaChoferesPage.tsx), dos guardados simultaneos podian
//   duplicarla. Verificado: no hay duplicados hoy.
migrate((db) => {
  const dao = new Dao(db);

  const legajos = dao.findCollectionByNameOrId('fchd0legajos001');
  legajos.indexes = [
    "CREATE UNIQUE INDEX `idx_fichadas_legajos_tarjeta` ON `fichadas_legajos` (`nro_tarjeta`) WHERE `nro_tarjeta` != ''"
  ];
  dao.saveCollection(legajos);

  const rendiciones = dao.findCollectionByNameOrId('rendiciones_choferes');
  rendiciones.indexes = [
    "CREATE UNIQUE INDEX `idx_rendiciones_choferes_periodo` ON `rendiciones_choferes` (`chofer`, `periodo_desde`, `periodo_hasta`)"
  ];
  dao.saveCollection(rendiciones);

  return null;
}, (db) => {
  const dao = new Dao(db);

  const legajos = dao.findCollectionByNameOrId('fchd0legajos001');
  legajos.indexes = [];
  dao.saveCollection(legajos);

  const rendiciones = dao.findCollectionByNameOrId('rendiciones_choferes');
  rendiciones.indexes = [];
  dao.saveCollection(rendiciones);

  return null;
})

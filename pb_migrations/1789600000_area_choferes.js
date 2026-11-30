/// <reference path="../pb_data/types.d.ts" />
// Los choferes no tenian ningun area real asignada (el csv externo que dio
// el usuario no trae ese dato -- solo IdEmpresaFlete, un id numerico sin
// nombre, y LugarRecidencia, que es la ciudad de residencia, no el area).
// Ninguna de las 7 areas existentes representaba bien a los choferes, asi
// que el usuario pidio crear una nueva: "CHOFERES".
migrate((db) => {
  const dao = new Dao(db);
  const empresasColl = dao.findCollectionByNameOrId('fichadas_empresas');

  let area;
  try {
    area = dao.findFirstRecordByFilter(empresasColl.id, "nombre = 'CHOFERES'");
  } catch (e) {
    area = new Record(empresasColl, { nombre: 'CHOFERES' });
    dao.saveRecord(area);
  }

  const choferesColl = dao.findCollectionByNameOrId('choferes');
  const legajosColl = dao.findCollectionByNameOrId('fichadas_legajos');
  const choferes = dao.findRecordsByFilter(choferesColl.id, "legajo != ''", '', 500, 0);

  let actualizados = 0;
  choferes.forEach((c) => {
    try {
      const legajo = dao.findRecordById(legajosColl.id, c.get('legajo'));
      legajo.set('empresa', area.id);
      dao.saveRecord(legajo);
      actualizados++;
    } catch (e) { /* legajo no encontrado */ }
  });
  console.log('area CHOFERES: ' + area.id + ', legajos de chofer actualizados: ' + actualizados);

  return null;
}, (db) => {
  // No se revierte: casi ningun legajo de chofer tenia area asignada antes
  // (el area recien se agrega en esta migracion), asi que no hay un valor
  // previo real que restaurar.
  return null;
})

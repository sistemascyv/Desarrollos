/// <reference path="../pb_data/types.d.ts" />
// Los choferes no tienen horario de oficina -- el legajo reutilizado de
// Acosta Ezequiel (import viejo de CINTIA) tenia uno cargado de antes, que
// ya no corresponde. Se vacia horario en todos los legajos de chofer.
migrate((db) => {
  const dao = new Dao(db);
  const choferesColl = dao.findCollectionByNameOrId('choferes');
  const legajosColl = dao.findCollectionByNameOrId('fichadas_legajos');
  const choferes = dao.findRecordsByFilter(choferesColl.id, "legajo != ''", '', 500, 0);

  let limpiados = 0;
  choferes.forEach((c) => {
    try {
      const legajo = dao.findRecordById(legajosColl.id, c.get('legajo'));
      if (legajo.get('horario')) {
        legajo.set('horario', '');
        dao.saveRecord(legajo);
        limpiados++;
      }
    } catch (e) { /* legajo no encontrado */ }
  });
  console.log('legajos de chofer con horario vaciado: ' + limpiados);

  return null;
}, (db) => {
  // No se revierte: no hay forma de saber que horario tenia cada uno antes
  // sin guardar un log aparte, y no tendria beneficio real (ninguno es un
  // horario que un chofer deba cumplir de verdad).
  return null;
})

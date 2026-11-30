/// <reference path="../pb_data/types.d.ts" />
// Fuente real del legajo de los choferes: no era CINTIA (que por
// coincidencia solo compartia 14 nombres), sino otro archivo que paso el
// usuario (choferes.csv, de un sistema de flota/satelital -- columnas como
// LLaveSatelitalNro/CarnetNro/LibSanitariaNro no son de RRHH). Cruzado por
// nombre contra los 73 choferes del sistema: coincidieron los 73 (1 caso
// ambiguo resuelto a favor del nombre exacto y activo -- "NOVERO NAZARENO"
// -> legajo 627, no el 536 inactivo de otro "NOVERO NAZARENO RUBEN").
//
// CHAVEZ MARTIN ya tenia legajo vinculado, no esta en esta lista.
// ACOSTA EZEQUIEL DARIO es un caso especial: ya existe un fichadas_legajos
// real para esa persona (import viejo de CINTIA, nombre "ACOSTA EZEQUIEL",
// nro_legajo "50310") -- se vincula a ese en vez de crear uno nuevo.
migrate((db) => {
  const dao = new Dao(db);
  const choferesColl = dao.findCollectionByNameOrId('choferes');
  const legajosColl = dao.findCollectionByNameOrId('fichadas_legajos');

  const datos = [{"nombre": "SABBADINI OSCAR RAMON", "nroLegajo": "029"}, {"nombre": "BAZAN MAURICIO DANIEL", "nroLegajo": "235"}, {"nombre": "MONTENEGRO JOSE MARIA", "nroLegajo": "237"}, {"nombre": "PACHECO ELVIO HUGO", "nroLegajo": "262"}, {"nombre": "SALVA FABIAN ALEJANDRO", "nroLegajo": "305"}, {"nombre": "CAROSSIO PABLO SEBASTIAN", "nroLegajo": "320"}, {"nombre": "ROLDAN SERGIO ALEJANDRO", "nroLegajo": "321"}, {"nombre": "VICO ALBERTO DANIEL", "nroLegajo": "346"}, {"nombre": "COZZI RAUL DANIEL", "nroLegajo": "350"}, {"nombre": "FERREYRA MAURICIO CARLOS", "nroLegajo": "355"}, {"nombre": "RICARDINI GUSTAVO OSCAR", "nroLegajo": "375"}, {"nombre": "BOLZICCO ROBERT JAVIER", "nroLegajo": "390"}, {"nombre": "ZAPPAVIGNA VITO", "nroLegajo": "403"}, {"nombre": "LISI GABRIEL DE JESUS", "nroLegajo": "418"}, {"nombre": "TORINO JOSE LUIS", "nroLegajo": "422"}, {"nombre": "PRIOTTI SERGIO OMAR", "nroLegajo": "431"}, {"nombre": "COSTANTINO GERMAN FRANCISCO", "nroLegajo": "443"}, {"nombre": "ABRATE DIEGO ANDRES", "nroLegajo": "450"}, {"nombre": "MANELLI JOSE MARIA", "nroLegajo": "452"}, {"nombre": "FERNANDEZ WALTER JAVIER", "nroLegajo": "455"}, {"nombre": "CAÑETE JUAN CARLOS", "nroLegajo": "465"}, {"nombre": "PICATTI CARLOS ALBERTO", "nroLegajo": "467"}, {"nombre": "LEGUIZAMON GUILLERMO DAMIAN", "nroLegajo": "472"}, {"nombre": "ALBANO NELSON ALEJANDRO", "nroLegajo": "473"}, {"nombre": "FONTANA CARLOS DANIEL", "nroLegajo": "474"}, {"nombre": "ALVAREZ CRISTIAN RAUL", "nroLegajo": "476"}, {"nombre": "GANDOLFO FABIAN RAUL", "nroLegajo": "483"}, {"nombre": "GARNERO ROBERTO CARLOS", "nroLegajo": "487"}, {"nombre": "VILLARROEL MATIAS ADALBERTO", "nroLegajo": "002"}, {"nombre": "ACOSTA EZEQUIEL DARIO", "nroLegajo": "310"}, {"nombre": "FUNES EZEQUIEL DAVID", "nroLegajo": "491"}, {"nombre": "GOMEZ ANDRES HERNAN", "nroLegajo": "489"}, {"nombre": "BROAST CHOFER", "nroLegajo": "BRO 1"}, {"nombre": "BRARDA CHOFER", "nroLegajo": "BRA 1"}, {"nombre": "BALDI GASTON FRANCISCO", "nroLegajo": "GAR 1"}, {"nombre": "AGO PAU", "nroLegajo": "AGO 1"}, {"nombre": "ALONSO ALONSO", "nroLegajo": "ALO 1"}, {"nombre": "FORZANI MARCOS MIGUEL", "nroLegajo": "495"}, {"nombre": "ROVEDATTI FABIAN OSCAR", "nroLegajo": "368"}, {"nombre": "MOYANO MAURICIO MIGUEL", "nroLegajo": "311"}, {"nombre": "GHIGO CRISTIAN MARIANO", "nroLegajo": "501"}, {"nombre": "FERNANDEZ JOSE ALEJANDRO", "nroLegajo": "510"}, {"nombre": "RUI EMANUEL ALEJANDRO", "nroLegajo": "512"}, {"nombre": "ARUTA KAREN", "nroLegajo": "528"}, {"nombre": "SARAVIA MAXIMILIANO", "nroLegajo": "532"}, {"nombre": "TRANSPORTE TEAR", "nroLegajo": "TEAR"}, {"nombre": "ARIAS JOAQUIN", "nroLegajo": "539"}, {"nombre": "MAGARIO SILVIO", "nroLegajo": "270"}, {"nombre": "ARGAÑARAZ JOAQUIN", "nroLegajo": "561"}, {"nombre": "ALEGRE RUBEN", "nroLegajo": "563"}, {"nombre": "CHIATELLINO SERGIO RUBEN", "nroLegajo": "565"}, {"nombre": "CEBALLES PABLO", "nroLegajo": "569"}, {"nombre": "PRIM FEDERICO DANIEL", "nroLegajo": "585"}, {"nombre": "GROSSO CARLOS ALBERTO", "nroLegajo": "586"}, {"nombre": "TROGOLO RUBEN", "nroLegajo": "589"}, {"nombre": "SABADUCCI WALTER EZEQUIEL", "nroLegajo": "590"}, {"nombre": "CRAVERO DIEGO RAUL", "nroLegajo": "592"}, {"nombre": "MILANESIO VICTOR ORLANDO", "nroLegajo": "593"}, {"nombre": "ANGONOA VALENTIN", "nroLegajo": "596"}, {"nombre": "ACKERMANN JAVIER FERNANDO", "nroLegajo": "597"}, {"nombre": "BELLOTTI EMILIANO ADRIAN", "nroLegajo": "599"}, {"nombre": "MARIN ALEJANDRO AGUSTIN", "nroLegajo": "601"}, {"nombre": "GUGLIELMONE NORBERTO ENRIQUE", "nroLegajo": "608"}, {"nombre": "FREYRE ANDRES", "nroLegajo": "607"}, {"nombre": "LEON AGUSTIN GERARDO", "nroLegajo": "613"}, {"nombre": "CRAVERO EMANUEL JESUS", "nroLegajo": "619"}, {"nombre": "VILLALBA PABLO GERARDO", "nroLegajo": "620"}, {"nombre": "SARTORI NORBERTO GABRIEL", "nroLegajo": "621"}, {"nombre": "GAUNA CRISTIAN LEONEL", "nroLegajo": "624"}, {"nombre": "GAMBOA EMILIANO", "nroLegajo": "626"}, {"nombre": "NOVERO NAZARENO", "nroLegajo": "627"}, {"nombre": "ZABALA LUIS DANIEL", "nroLegajo": "625"}];

  let vinculados = 0, creados = 0, saltados = 0;
  for (const { nombre, nroLegajo } of datos) {
    let chofer;
    try {
      chofer = dao.findFirstRecordByFilter(choferesColl.id, 'nombre = {:n}', { n: nombre });
    } catch (e) { saltados++; continue; }
    if (chofer.get('legajo')) { saltados++; continue; }

    let legajo;
    if (nombre === 'ACOSTA EZEQUIEL DARIO') {
      try {
        legajo = dao.findFirstRecordByFilter(legajosColl.id, "nombre = 'ACOSTA EZEQUIEL'");
      } catch (e) { saltados++; continue; }
    } else {
      legajo = new Record(legajosColl, {
        nro_legajo: nroLegajo, nro_tarjeta: nroLegajo, nombre: nombre.toUpperCase(), estado: true,
      });
      dao.saveRecord(legajo);
      creados++;
    }

    chofer.set('legajo', legajo.id);
    chofer.set('activo', !!legajo.get('estado'));
    dao.saveRecord(chofer);
    vinculados++;
  }
  console.log('choferes vinculados con legajo real: ' + vinculados + ', legajos nuevos creados: ' + creados + ', saltados (ya tenian o no se encontro): ' + saltados);

  return null;
}, (db) => {
  // No se revierte: mismo criterio que el resto de los backfills de este
  // proyecto (ej. 1789550000_choferes_backfill_legajo.js) -- no hay forma
  // segura de distinguir que vinculos ya existian de los que creo esta
  // migracion sin guardar un log aparte, y no tendria beneficio real.
  return null;
})

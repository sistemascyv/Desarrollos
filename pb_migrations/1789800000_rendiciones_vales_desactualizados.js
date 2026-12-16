/// <reference path="../pb_data/types.d.ts" />
// Auditoria de logica (2026-12-16): una rendicion guardada es una "foto"
// fija de los vales tildados en ese momento (detalle.vales[]). Si despues
// alguien libera uno de esos vales desde Tesoreria (ValeCajaPage), la
// rendicion seguia mostrando el total viejo como si nada hubiera pasado --
// riesgo de pagarle al chofer un monto que ya no corresponde. Este campo lo
// marca el servidor (pb_hooks/vales_caja.pb.js, endpoint /liberar) buscando
// el id del vale dentro del JSON de detalle; Planilla Choferes lo usa para
// mostrar un aviso en la lista de rendiciones guardadas y en "Ver detalle".
migrate((db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId('rnd0choferes01');
  collection.schema.addField(new SchemaField({
    system: false, id: 'rnd0valesdesact', name: 'vales_desactualizados', type: 'bool',
    required: false, presentable: false, unique: false, options: {},
  }));
  return dao.saveCollection(collection);
}, (db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId('rnd0choferes01');
  collection.schema.removeField('rnd0valesdesact');
  return dao.saveCollection(collection);
})

/// <reference path="../pb_data/types.d.ts" />
// Este archivo NO termina en ".pb.js" a propósito: PocketBase solo
// auto-ejecuta como hook los que sí terminan así en pb_hooks/, así que
// este queda afuera y solo se carga vía require(`${__hooks}/_lib_modulos.js`)
// desde cada endpoint. Ver cheques.pb.js: una función top-level en el
// MISMO archivo, llamada desde dentro de un routerAdd, tiró
// "ReferenceError: ... is not defined" en producción -- require() es un
// mecanismo distinto (documentado por PocketBase para justo este caso),
// probado primero en un solo endpoint (vales_caja.pb.js) antes de
// reemplazar esta misma lógica repetida en el resto de pb_hooks/.
//
// auth.get("modulos") (campo "json") no devuelve el array ya interpretado:
// devuelve los bytes crudos del JSON guardado, uno por uno, como array de
// números -- hay que decodificarlos a texto antes de poder buscar el
// módulo adentro.
module.exports = {
  tieneModulo: function (auth, modulos) {
    if (!auth) return false;
    if (auth.get("rol") === "admin") return true;
    const lista = Array.isArray(modulos) ? modulos : [modulos];
    const rawModulos = auth.get("modulos");
    const modulosTexto = (Array.isArray(rawModulos) ? String.fromCharCode.apply(null, rawModulos) : JSON.stringify(rawModulos || [])).toLowerCase();
    return lista.some(function (m) { return modulosTexto.indexOf(m) !== -1; });
  },
};

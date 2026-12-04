/// <reference path="../pb_data/types.d.ts" />
// El Cotizador (modulo "cotizador") lee cuadro_tarifario y
// cuadro_tarifario_minimos directo desde el frontend
// (CotizadorPage.tsx) para calcular tarifas, pero el listRule/viewRule
// de ambas colecciones solo admitia el modulo "cuadro_tarifario" --
// nunca se actualizo cuando "cotizador" se separo como modulo propio
// (ver 1789300000_cotizador_modulo_propio.js, que actualizo
// cotizaciones/cotizacion_items pero no estas dos). Un usuario con
// SOLO "cotizador" (sin "cuadro_tarifario") recibia 200 OK + 0 filas
// en ambas, en silencio -- confirmado en vivo durante un audit de
// permisos de esta sesion. Ninguna de las dos colecciones tiene campo
// sucursal (son tablas globales), asi que no hace falta ningun filtro
// adicional. Ver
// docs/superpowers/specs/2026-12-04-fixes-permisos-megatest-design.md.
migrate((db) => {
  const dao = new Dao(db);
  const regla = '@request.auth.id != "" && (@request.auth.rol = "admin" || @request.auth.modulos ~ "cuadro_tarifario" || @request.auth.modulos ~ "cotizador")';

  const cuadro = dao.findCollectionByNameOrId('cuadro_tarifario');
  cuadro.listRule = regla;
  cuadro.viewRule = regla;
  dao.saveCollection(cuadro);

  const minimos = dao.findCollectionByNameOrId('cuadro_tarifario_minimos');
  minimos.listRule = regla;
  minimos.viewRule = regla;
  dao.saveCollection(minimos);

  return null;
}, (db) => {
  const dao = new Dao(db);
  const reglaVieja = '@request.auth.id != "" && (@request.auth.rol = "admin" || @request.auth.modulos ~ "cuadro_tarifario")';

  const cuadro = dao.findCollectionByNameOrId('cuadro_tarifario');
  cuadro.listRule = reglaVieja;
  cuadro.viewRule = reglaVieja;
  dao.saveCollection(cuadro);

  const minimos = dao.findCollectionByNameOrId('cuadro_tarifario_minimos');
  minimos.listRule = reglaVieja;
  minimos.viewRule = reglaVieja;
  dao.saveCollection(minimos);

  return null;
})

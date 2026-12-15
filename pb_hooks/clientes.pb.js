/// <reference path="../pb_data/types.d.ts" />

// Cotizador/Clientes: autocompletar razon social por CUIT consultando el
// Padron A13 de ARCA. Ver docs/superpowers/specs/2026-12-09-cotizador-cuit-arca-design.md
// para el contexto completo -- resumen: ARCA exige firmar un login (WSAA)
// con un certificado digital, algo que el sandbox de JS de PocketBase no
// puede hacer (no hay openssl ni procesos externos aca). Por eso ese login
// lo hace un script aparte, fuera de este runtime (scripts/arca/refrescar-token-padron.sh,
// corre en el servidor via systemd timer), que deja el token/sign vigente
// cacheado en la coleccion arca_padron_cache (fila unica, clave='padron').
// Este hook solo lee ese cache y hace la consulta real a Padron A13, que
// es una llamada HTTP comun sin ninguna firma de por medio.
//
// Toda la logica vive DENTRO de cada callback de routerAdd (nada de
// funciones/variables sueltas arriba del archivo) -- ver el mismo
// comentario en pressa.pb.js, PocketBase en produccion no siempre ve lo
// declarado afuera del callback.

// GET /api/clientes/arca/:cuit -> { cuit, razonSocial } si ARCA tiene
// datos para ese CUIT.
routerAdd("GET", "/api/clientes/arca/:cuit", (c) => {
  const info = $apis.requestInfo(c);
  const auth = info.authRecord;
  // auth.get("modulos") da los bytes crudos (no un array de strings real) en
  // este runtime -- mismo hack de decodificación ya usado en cheques.pb.js/
  // deudores.pb.js/fichadas.pb.js/km_real.pb.js/pressa.pb.js/vales_caja.pb.js.
  const rawModulos = auth ? auth.get("modulos") : null;
  const modulosTexto = (Array.isArray(rawModulos) ? String.fromCharCode.apply(null, rawModulos) : JSON.stringify(rawModulos || [])).toLowerCase();
  const tieneModulo = auth && (auth.get("rol") === "admin" || modulosTexto.indexOf("clientes") !== -1 || modulosTexto.indexOf("cotizador") !== -1);
  if (!tieneModulo) {
    return c.json(403, { message: "No tenés acceso a esta función." });
  }

  const cuit = c.pathParam("cuit");
  if (!cuit || !/^[0-9]{11}$/.test(cuit)) {
    return c.json(400, { message: "CUIT inválido: debe tener 11 dígitos sin guiones." });
  }

  const dao = $app.dao();
  let cacheRow = null;
  try {
    cacheRow = dao.findFirstRecordByFilter("arca_padron_cache", "clave = 'padron'");
  } catch (e) {
    cacheRow = null; // el script de refresco todavía no corrió nunca
  }
  const ahoraUnix = Math.floor(Date.now() / 1000);
  if (!cacheRow || ahoraUnix >= cacheRow.getInt("expira")) {
    return c.json(503, { message: "El servicio de ARCA no está disponible en este momento. Completá el nombre a mano." });
  }

  const token = cacheRow.getString("token");
  const sign = cacheRow.getString("sign");
  const CUIT_REPRESENTADA = "30540573421"; // CUIT de CyV -- quien consulta, no el cliente

  const soapBody = '<?xml version="1.0" encoding="UTF-8"?>' +
    '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:a13="http://a13.soap.ws.server.puc.sr/">' +
    '<soapenv:Header/><soapenv:Body><a13:getPersona>' +
    '<token>' + token + '</token>' +
    '<sign>' + sign + '</sign>' +
    '<cuitRepresentada>' + CUIT_REPRESENTADA + '</cuitRepresentada>' +
    '<idPersona>' + cuit + '</idPersona>' +
    '</a13:getPersona></soapenv:Body></soapenv:Envelope>';

  let res;
  try {
    res = $http.send({
      url: "https://aws.afip.gov.ar/sr-padron/webservices/personaServiceA13",
      method: "POST",
      headers: { "Content-Type": "text/xml; charset=utf-8", "SOAPAction": "" },
      body: soapBody,
      timeout: 20,
    });
  } catch (e) {
    // Fallo de red hablando con ARCA -- mismo tratamiento que no tener
    // token cacheado: no es que el CUIT no exista, es que el servicio no
    // se pudo consultar ahora.
    return c.json(503, { message: "No se pudo conectar con ARCA: " + (e && e.message ? e.message : String(e)) });
  }

  // Un SOAP Fault (CUIT que no existe, u otro error de ARCA) siempre viene
  // con HTTP != 200 en este webservice -- no hace falta parsear el fault
  // en detalle, cualquier respuesta sin razonSocial se trata como "no
  // encontrado" (el frontend deja completar el nombre a mano).
  const match = res.statusCode === 200 ? (res.raw || "").match(/<(?:\w+:)?razonSocial(?:\s[^>]*)?>([^<]*)<\/(?:\w+:)?razonSocial>/) : null;
  if (!match) {
    return c.json(404, { message: "ARCA no tiene datos para ese CUIT." });
  }

  return c.json(200, { cuit: cuit, razonSocial: match[1] });
}, $apis.requireRecordAuth("usuarios"));

// POST /api/clientes/arca/refrescar-token -> guarda el token/sign de WSAA
// ya firmado afuera. Lo llama SOLO scripts/arca/refrescar-token-padron.sh
// (nunca un usuario de la app) -- protegido por un secreto compartido en
// vez de auth de usuario, porque quien llama no es ninguna cuenta de
// Sistema CyV. Body esperado: { secreto, token, sign, expira } (expira =
// unix seconds).
routerAdd("POST", "/api/clientes/arca/refrescar-token", (c) => {
  const info = $apis.requestInfo(c);
  const body = info.data || {};

  const secretoEsperado = $os.getenv("ARCA_REFRESH_SECRET");
  const secretoRecibido = String(body.secreto || "");
  // Comparación en tiempo constante -- evita que un timing attack adivine
  // el secreto caracter por caracter (el endpoint no tiene auth de usuario,
  // solo este secreto compartido).
  let difiere = !secretoEsperado || secretoRecibido.length !== secretoEsperado.length;
  if (!difiere) {
    let acc = 0;
    for (let i = 0; i < secretoEsperado.length; i++) {
      acc |= secretoRecibido.charCodeAt(i) ^ secretoEsperado.charCodeAt(i);
    }
    difiere = acc !== 0;
  }
  if (difiere) {
    return c.json(403, { message: "No autorizado." });
  }
  if (!body.token || !body.sign || !body.expira) {
    return c.json(400, { message: "Faltan token/sign/expira." });
  }

  const dao = $app.dao();
  let cacheRow = null;
  try {
    cacheRow = dao.findFirstRecordByFilter("arca_padron_cache", "clave = 'padron'");
  } catch (e) {
    cacheRow = null;
  }

  try {
    const coleccion = dao.findCollectionByNameOrId("arca_padron_cache");
    const registro = cacheRow || new Record(coleccion);
    registro.set("clave", "padron");
    registro.set("token", body.token);
    registro.set("sign", body.sign);
    registro.set("expira", body.expira);
    dao.saveRecord(registro);
  } catch (e) {
    return c.json(500, { message: "No se pudo guardar el token: " + (e && e.message ? e.message : String(e)) });
  }

  return c.json(200, { ok: true });
});

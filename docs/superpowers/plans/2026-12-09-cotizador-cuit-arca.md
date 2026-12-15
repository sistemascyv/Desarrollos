# Autocompletar cliente por CUIT en Cotizador (ARCA) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Al dar de alta un cliente nuevo (en Cotizador o en la pantalla Clientes), pedir el CUIT y autocompletar la razón social consultando el webservice oficial de ARCA (Padrón A13), con el certificado real de CyV ya emitido y probado.

**Architecture:** Un script bash en el servidor (con la clave privada del certificado) firma el login WSAA cada ~10hs y cachea el token en una colección nueva de PocketBase; un endpoint nuevo en `pb_hooks` lee ese token cacheado y hace la consulta real a Padrón A13 (sin ninguna firma de por medio, es HTTP común); el frontend pide el CUIT, valida el dígito verificador en el momento, llama a ese endpoint, y crea (o reutiliza) un registro real en `clientes`.

**Tech Stack:** PocketBase 0.22.x (migraciones JS + `pb_hooks` JS/goja), React + TypeScript (Vite), bash + `openssl`/`curl` para el script de refresco.

## Global Constraints

- Toda la lógica de cada endpoint de `pb_hooks` va DENTRO del callback de `routerAdd` — nada de funciones/variables sueltas arriba del archivo (PocketBase en producción no siempre ve lo declarado afuera del callback; ver el mismo comentario en `pb_hooks/pressa.pb.js`).
- Validación de CUIT: usar siempre `esCuitValido` de `web/src/lib/cuit.ts` — no reimplementar el algoritmo en ningún lado nuevo.
- La clave privada del certificado ARCA (`consultaPadron.key`) NUNCA va al repo de git, ni se imprime/loguea en ningún paso de verificación. Solo el certificado público (`.crt`) puede ir al repo.
- Namespace SOAP exacto para Padrón A13: `http://a13.soap.ws.server.puc.sr/` (confirmado en vivo — NO es la URL del WSDL, que da error "Unexpected wrapper element").
- Header `SOAPAction: ""` (string vacío literal) es obligatorio en TODAS las llamadas SOAP de este feature (WSAA y Padrón A13) — omitirlo da error `NoSOAPAction`.
- `generationTime`/`expirationTime` del login WSAA: calcular siempre en UTC directo con sufijo `+00:00` (`date -u -d ...`). Nunca usar `TZ=America/Argentina/...` con `date` — no se puede confiar en que aplique en todos los entornos (confirmado que falla en Git Bash de Windows).
- El endpoint nuevo `GET /api/clientes/arca/:cuit` requiere `$apis.requireRecordAuth("usuarios")` (cualquier usuario logueado, sin restricción de módulo adicional) — mismo patrón que `pb_hooks/deudores.pb.js` y `pb_hooks/pressa.pb.js`.
- El campo `cliente_nombre` de la colección `cotizaciones` se mantiene en el schema por compatibilidad con cotizaciones viejas — las cotizaciones nuevas con cliente resuelto (existente o recién creado) mandan `cliente_nombre: ''` y usan `cliente: <id>`.
- No hay framework de test automático para `pb_hooks` en este proyecto — la verificación de migraciones y hooks es: migración offline (`migrate up` contra una copia temporal de PocketBase) + verificación en vivo contra staging. Las funciones puras de frontend sí usan Vitest (`npm test`), siguiendo el patrón de `web/src/lib/cuit.test.ts`; las funciones que llaman a `pb` (red) no tienen test automático en este proyecto (ningún otro integrador externo como `ControlChequesPage`/`CentralDeudoresPage` lo tiene tampoco) — se verifican en vivo.

---

### Task 1: Migraciones — campo `cuit` en `clientes` + colección `arca_padron_cache`

**Files:**
- Create: `pb_migrations/1789690000_clientes_cuit.js`
- Create: `pb_migrations/1789700000_created_arca_padron_cache.js`

**Interfaces:**
- Produces: campo `cuit` (texto, opcional) en la colección `clientes` (id `ao9eo8ib8n0a6cp`). Colección nueva `arca_padron_cache` (id `arcapadroncache`), campos `clave` (texto, unique), `token` (texto), `sign` (texto), `expira` (number, entero, unix seconds). Todas las reglas de `arca_padron_cache` en `null` (admin-only, nadie la consulta por REST — se lee/escribe directo por Dao desde `pb_hooks`).

- [ ] **Step 1: Crear la migración del campo `cuit` en `clientes`**

```js
/// <reference path="../pb_data/types.d.ts" />
// Cotizador/Clientes: permite cargar el CUIT al dar de alta un cliente,
// para autocompletar la razon social consultando el Padron de ARCA (ver
// docs/superpowers/specs/2026-12-09-cotizador-cuit-arca-design.md). No es
// unique a nivel de base -- la deduplicacion la hace el frontend buscando
// por cuit antes de crear (ver web/src/lib/clientesArca.ts).
migrate((db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId('ao9eo8ib8n0a6cp');
  collection.schema.addField(new SchemaField({
    system: false, id: 'cli0cuit00001', name: 'cuit', type: 'text',
    required: false, presentable: true, unique: false,
    options: { min: null, max: null, pattern: '' },
  }));
  return dao.saveCollection(collection);
}, (db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId('ao9eo8ib8n0a6cp');
  collection.schema.removeField('cli0cuit00001');
  return dao.saveCollection(collection);
})
```

Guardar en `pb_migrations/1789690000_clientes_cuit.js`.

- [ ] **Step 2: Crear la migración de la colección `arca_padron_cache`**

```js
/// <reference path="../pb_data/types.d.ts" />
// Cache del token/sign de WSAA (ARCA) para consultar el Padron A13 sin
// tener que firmar un login nuevo en cada request -- el token dura ~12hs,
// lo refresca un script aparte que corre en el servidor (ver
// scripts/arca/refrescar-token-padron.sh), nunca el frontend ni un
// usuario final. Fila unica (clave = 'padron'), sin ninguna regla de API
// abierta -- mismo patron que pressa_cache (ver
// pb_migrations/1788800000_created_pressa_cache.js): se lee/escribe
// directo por Dao desde pb_hooks, nadie la consulta por REST.
migrate((db) => {
  const collection = new Collection({
    "id": "arcapadroncache",
    "created": "2026-12-09 00:00:00.000Z",
    "updated": "2026-12-09 00:00:00.000Z",
    "name": "arca_padron_cache",
    "type": "base",
    "system": false,
    "schema": [
      {
        "system": false, "id": "apc0clave0001", "name": "clave", "type": "text",
        "required": true, "presentable": true, "unique": true,
        "options": { "min": null, "max": null, "pattern": "" }
      },
      {
        "system": false, "id": "apc0token0001", "name": "token", "type": "text",
        "required": true, "presentable": false, "unique": false,
        "options": { "min": null, "max": null, "pattern": "" }
      },
      {
        "system": false, "id": "apc0sign00001", "name": "sign", "type": "text",
        "required": true, "presentable": false, "unique": false,
        "options": { "min": null, "max": null, "pattern": "" }
      },
      {
        "system": false, "id": "apc0expira001", "name": "expira", "type": "number",
        "required": true, "presentable": false, "unique": false,
        "options": { "min": null, "max": null, "noDecimal": true }
      }
    ],
    "indexes": [],
    "listRule": null,
    "viewRule": null,
    "createRule": null,
    "updateRule": null,
    "deleteRule": null,
    "options": {}
  });

  return Dao(db).saveCollection(collection);
}, (db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId("arcapadroncache");

  return dao.deleteCollection(collection);
})
```

Guardar en `pb_migrations/1789700000_created_arca_padron_cache.js`.

- [ ] **Step 3: Verificar offline con una PocketBase temporal**

Este proyecto no tiene PocketBase local persistente. Reusar un `pocketbase.exe` ya cacheado de una sesión anterior si existe (buscar con `find / -iname pocketbase.exe 2>/dev/null` dentro del entorno del agente — suele haber copias en rutas de scratchpad de sesiones previas), o descargar la misma versión que corre en producción (revisar el binario desplegado si hace falta confirmar la versión exacta, PocketBase 0.22.x).

```bash
mkdir -p /tmp/pb-verif-cuit-arca/pb_migrations
cp pb_migrations/*.js /tmp/pb-verif-cuit-arca/pb_migrations/
cp -r pb_hooks /tmp/pb-verif-cuit-arca/pb_hooks
cd /tmp/pb-verif-cuit-arca
./pocketbase.exe migrate up
```

Expected: todas las migraciones corren sin error, incluyendo las dos nuevas.

Confirmar con sqlite3 (nunca node) que quedaron bien:

```bash
python3 -I -c "
import sqlite3
con = sqlite3.connect('/tmp/pb-verif-cuit-arca/pb_data/data.db')
print(con.execute(\"select id, name, schema from _collections where name='clientes'\").fetchone())
print(con.execute(\"select id, name, schema, listRule, viewRule, createRule, updateRule, deleteRule from _collections where name='arca_padron_cache'\").fetchone())
"
```

Expected: el schema de `clientes` incluye el campo `cuit`; `arca_padron_cache` existe con los 4 campos y las 5 reglas en `None` (null).

- [ ] **Step 4: Commit**

```bash
git add pb_migrations/1789690000_clientes_cuit.js pb_migrations/1789700000_created_arca_padron_cache.js
git commit -m "feat(clientes): agregar campo cuit y cache de token de ARCA"
```

---

### Task 2: Endpoint backend — consulta a Padrón A13 + recepción del token

**Files:**
- Create: `pb_hooks/clientes.pb.js`

**Interfaces:**
- Consumes: colección `clientes` (campo `cuit`, Task 1), colección `arca_padron_cache` (Task 1).
- Produces: `GET /api/clientes/arca/:cuit` → `200 { cuit: string, razonSocial: string }` | `400` CUIT inválido | `404` no encontrado en ARCA | `503` servicio no disponible (sin token cacheado o error de red hablando con ARCA). `POST /api/clientes/arca/refrescar-token` → `200 { ok: true }` | `403` secreto incorrecto | `400` faltan campos — body esperado `{ secreto, token, sign, expira }` (`expira` en unix seconds). Consumido por Task 3 (el script de refresco).

- [ ] **Step 1: Crear `pb_hooks/clientes.pb.js`**

```js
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
  if (!info.authRecord) {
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
  const match = res.statusCode === 200 ? (res.raw || "").match(/<razonSocial>([^<]*)<\/razonSocial>/) : null;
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
  if (!secretoEsperado || body.secreto !== secretoEsperado) {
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
```

- [ ] **Step 2: Verificar en vivo contra staging**

Desplegar a staging (`git push origin <branch>:staging`). En el servidor, confirmar que `pocketbase-test` cargó el nuevo hook sin error (`sudo journalctl -u pocketbase-test --no-pager | tail -30` vía SSH) y que las migraciones nuevas corrieron.

Elegir un `ARCA_REFRESH_SECRET` de prueba (cualquier string) y configurarlo como variable de entorno del servicio `pocketbase-test` en el servidor (mismo mecanismo que ya usan `PRESSA_USERNAME` etc. — revisar el drop-in systemd ya existente, ej. `pressa-env.conf`, y agregar la variable ahí o en uno nuevo), reiniciando el servicio para que la tome.

Repetir el flujo completo probado manualmente en la sesión de brainstorming de este feature (certificado y clave ya emitidos y vigentes, en `C:\Users\SISTEMAS\Certificados\ARCA\`) para obtener un token real y cargarlo via el endpoint nuevo:

```bash
cd /tmp && mkdir -p verif-cuit-arca-task2 && cd verif-cuit-arca-task2

GEN=$(date -u -d "-60 seconds" +'%Y-%m-%dT%H:%M:%S+00:00')
EXP=$(date -u -d "+600 seconds" +'%Y-%m-%dT%H:%M:%S+00:00')
UID_=$(date +%s)
cat > loginTicketRequest.xml <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<loginTicketRequest version="1.0">
  <header>
    <uniqueId>${UID_}</uniqueId>
    <generationTime>${GEN}</generationTime>
    <expirationTime>${EXP}</expirationTime>
  </header>
  <service>ws_sr_padron_a13</service>
</loginTicketRequest>
EOF

openssl smime -sign -signer "/c/Users/SISTEMAS/Certificados/ARCA/consultaPadron.crt" \
  -inkey "/c/Users/SISTEMAS/Certificados/ARCA/consultaPadron.key" \
  -in loginTicketRequest.xml -nodetach -outform DER -out tra.cms
openssl base64 -in tra.cms -out tra.cms.b64 -A
B64=$(cat tra.cms.b64)

cat > soap_request.xml <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:wsaa="http://wsaa.view.sua.dvadac.desein.afip.gov">
   <soapenv:Header/>
   <soapenv:Body>
      <wsaa:loginCms>
         <wsaa:in0>${B64}</wsaa:in0>
      </wsaa:loginCms>
   </soapenv:Body>
</soapenv:Envelope>
EOF

curl -s -X POST "https://wsaa.afip.gov.ar/ws/services/LoginCms" \
  -H 'Content-Type: text/xml; charset=utf-8' -H 'SOAPAction: ""' \
  --data-binary @soap_request.xml -o wsaa_response.xml -w "HTTP %{http_code}\n"

python3 -I -c "
import re, html, json, time
with open('wsaa_response.xml', encoding='utf-8') as f:
    inner = html.unescape(f.read())
token = re.search(r'<token>(.*?)</token>', inner, re.S).group(1)
sign = re.search(r'<sign>(.*?)</sign>', inner, re.S).group(1)
with open('payload.json', 'w') as f:
    json.dump({'token': token, 'sign': sign, 'expira': int(time.time()) + 11*3600, 'secreto': 'EL_SECRETO_DE_PRUEBA_ELEGIDO'}, f)
"

curl -s -X POST "https://<host-de-staging>/api/clientes/arca/refrescar-token" \
  -H 'Content-Type: application/json' --data-binary @payload.json
```

Expected: `{"ok":true}`.

Después, consultando como un usuario logueado de staging (token de auth válido en el header `Authorization`), probar:

```bash
curl -s -H "Authorization: <token de un usuario de staging>" "https://<host-de-staging>/api/clientes/arca/30540573421"
```

Expected: `{"cuit":"30540573421","razonSocial":"CAROSSIO VAIROLATTI Y CIA SOC DE RESP LTDA"}` (mismo resultado ya confirmado contra producción real de ARCA en la sesión de brainstorming — Padrón A13 no tiene entorno de homologación propio, así que esta prueba habla con el ARCA real, pero es una consulta de solo lectura, sin ningún efecto).

Probar también el caso sin token (borrar la fila de `arca_padron_cache` o esperar a que falte, o simplemente correr esta prueba ANTES de cargar el token) — expected: `503`.

Limpiar el token de prueba si corresponde (no es necesario, un token real cacheado no hace daño).

- [ ] **Step 3: Commit**

```bash
git add pb_hooks/clientes.pb.js
git commit -m "feat(clientes): endpoint de consulta a Padron A13 de ARCA"
```

---

### Task 3: Script de refresco del token (fuera del repo en producción, versionado como referencia)

**Files:**
- Create: `scripts/arca/refrescar-token-padron.sh`

**Interfaces:**
- Consumes: `POST /api/clientes/arca/refrescar-token` (Task 2).
- Produces: nada que otro task consuma — es un script operativo, documentado para configurarse como systemd timer en el servidor (paso manual del usuario, fuera de este PR).

- [ ] **Step 1: Crear el script**

```bash
#!/usr/bin/env bash
# Refresca el token/sign de WSAA (ARCA) para el servicio ws_sr_padron_a13
# y lo deja cacheado en Sistema CyV via POST /api/clientes/arca/refrescar-token.
# Pensado para correr en el servidor de produccion via systemd timer, cada
# ~10 horas (el token dura 12hs). Ver
# docs/superpowers/specs/2026-12-09-cotizador-cuit-arca-design.md.
#
# Variables de entorno requeridas (NUNCA hardcodear ninguna acá):
#   ARCA_CERT_PATH      -- ruta al certificado .crt del alias "consultaPadron"
#   ARCA_KEY_PATH       -- ruta a la clave privada .key (NUNCA en git)
#   ARCA_CUIT           -- CUIT representado (30540573421 para CyV)
#   PB_URL              -- URL base de Sistema CyV (ej: https://app.carossiovairolatti.com.ar)
#   ARCA_REFRESH_SECRET -- mismo secreto que espera el servidor en
#                          /api/clientes/arca/refrescar-token (variable de
#                          entorno del servicio pocketbase)
#
# Configuración como systemd timer (hacerlo a mano en el servidor -- este
# script NO lo hace, y el deploy tampoco):
#
#   /etc/systemd/system/arca-padron-refresh.service
#     [Unit]
#     Description=Refresca token WSAA de ARCA (Padron A13)
#     [Service]
#     Type=oneshot
#     EnvironmentFile=/etc/arca-padron-refresh.env
#     ExecStart=/ruta/a/refrescar-token-padron.sh
#
#   /etc/systemd/system/arca-padron-refresh.timer
#     [Unit]
#     Description=Corre arca-padron-refresh cada 10 horas
#     [Timer]
#     OnBootSec=2min
#     OnUnitActiveSec=10h
#     [Install]
#     WantedBy=timers.target
#
#   /etc/arca-padron-refresh.env -- permisos 600, con las 5 variables de
#   arriba (ARCA_KEY_PATH apunta a la clave privada real, guardada en el
#   servidor con permisos restringidos, nunca en el repo).
#
#   Activar: systemctl daemon-reload && systemctl enable --now arca-padron-refresh.timer

set -euo pipefail

: "${ARCA_CERT_PATH:?falta ARCA_CERT_PATH}"
: "${ARCA_KEY_PATH:?falta ARCA_KEY_PATH}"
: "${ARCA_CUIT:?falta ARCA_CUIT}"
: "${PB_URL:?falta PB_URL}"
: "${ARCA_REFRESH_SECRET:?falta ARCA_REFRESH_SECRET}"

WORKDIR="$(mktemp -d)"
trap 'rm -rf "$WORKDIR"' EXIT
cd "$WORKDIR"

GEN=$(date -u -d "-60 seconds" +'%Y-%m-%dT%H:%M:%S+00:00')
EXP=$(date -u -d "+600 seconds" +'%Y-%m-%dT%H:%M:%S+00:00')
UID_=$(date +%s)

cat > loginTicketRequest.xml <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<loginTicketRequest version="1.0">
  <header>
    <uniqueId>${UID_}</uniqueId>
    <generationTime>${GEN}</generationTime>
    <expirationTime>${EXP}</expirationTime>
  </header>
  <service>ws_sr_padron_a13</service>
</loginTicketRequest>
EOF

openssl smime -sign -signer "$ARCA_CERT_PATH" -inkey "$ARCA_KEY_PATH" \
  -in loginTicketRequest.xml -nodetach -outform DER -out tra.cms
openssl base64 -in tra.cms -out tra.cms.b64 -A
B64=$(cat tra.cms.b64)

cat > soap_request.xml <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:wsaa="http://wsaa.view.sua.dvadac.desein.afip.gov">
   <soapenv:Header/>
   <soapenv:Body>
      <wsaa:loginCms>
         <wsaa:in0>${B64}</wsaa:in0>
      </wsaa:loginCms>
   </soapenv:Body>
</soapenv:Envelope>
EOF

HTTP_CODE=$(curl -s -o wsaa_response.xml -w "%{http_code}" -X POST "https://wsaa.afip.gov.ar/ws/services/LoginCms" \
  -H 'Content-Type: text/xml; charset=utf-8' \
  -H 'SOAPAction: ""' \
  --data-binary @soap_request.xml)

if [ "$HTTP_CODE" != "200" ]; then
  echo "WSAA devolvió HTTP $HTTP_CODE:" >&2
  cat wsaa_response.xml >&2
  exit 1
fi

python3 -I -c "
import re, html, json, time
with open('wsaa_response.xml', encoding='utf-8') as f:
    inner = html.unescape(f.read())
token = re.search(r'<token>(.*?)</token>', inner, re.S).group(1)
sign = re.search(r'<sign>(.*?)</sign>', inner, re.S).group(1)
# El ticket dura ~12hs -- se guarda con margen (11hs) para que el timer
# (cada 10hs) siempre lo encuentre vigente, nunca justo vencido.
expira = int(time.time()) + 11 * 3600
with open('payload.json', 'w') as f:
    json.dump({'token': token, 'sign': sign, 'expira': expira}, f)
"

python3 -I -c "
import json, os
with open('payload.json') as f:
    payload = json.load(f)
payload['secreto'] = os.environ['ARCA_REFRESH_SECRET']
with open('payload_final.json', 'w') as f:
    json.dump(payload, f)
"

HTTP_CODE2=$(curl -s -o respuesta_pb.json -w "%{http_code}" -X POST "${PB_URL}/api/clientes/arca/refrescar-token" \
  -H 'Content-Type: application/json' \
  --data-binary @payload_final.json)

if [ "$HTTP_CODE2" != "200" ]; then
  echo "Sistema CyV devolvió HTTP $HTTP_CODE2 al guardar el token:" >&2
  cat respuesta_pb.json >&2
  exit 1
fi

echo "Token de ARCA refrescado OK."
```

Guardar en `scripts/arca/refrescar-token-padron.sh` y darle permiso de ejecución:

```bash
chmod +x scripts/arca/refrescar-token-padron.sh
```

- [ ] **Step 2: Verificar en vivo contra staging**

Correr el script localmente (en la PC donde está la clave privada real) apuntando a staging:

```bash
ARCA_CERT_PATH="/c/Users/SISTEMAS/Certificados/ARCA/consultaPadron.crt" \
ARCA_KEY_PATH="/c/Users/SISTEMAS/Certificados/ARCA/consultaPadron.key" \
ARCA_CUIT="30540573421" \
PB_URL="https://<host-de-staging>" \
ARCA_REFRESH_SECRET="EL_MISMO_SECRETO_DE_PRUEBA_DEL_TASK_2" \
bash scripts/arca/refrescar-token-padron.sh
```

Expected: imprime `Token de ARCA refrescado OK.` sin errores.

Confirmar que `GET /api/clientes/arca/30540573421` contra staging (con un token de usuario válido) sigue devolviendo la razón social — ya probado en el Task 2, correrlo de nuevo acá solo confirma que el script hizo exactamente lo mismo que el proceso manual.

- [ ] **Step 3: Commit**

```bash
git add scripts/arca/refrescar-token-padron.sh
git commit -m "feat(arca): script de refresco del token WSAA para Padron A13"
```

---

### Task 4: Frontend — librería compartida + pantalla Clientes

**Files:**
- Modify: `web/src/types.ts:51-54` (interface `Cliente`)
- Create: `web/src/lib/clientesArca.ts`
- Modify: `web/src/pages/tarifas/ClientesTab.tsx`

**Interfaces:**
- Consumes: `GET /api/clientes/arca/:cuit` (Task 2), `esCuitValido` de `web/src/lib/cuit.ts` (ya existe).
- Produces: `Cliente.cuit?: string` (tipo). `ConsultaArcaResultado` (tipo), `consultarArca(cuit: string): Promise<ConsultaArcaResultado>`, `buscarClienteExistentePorCuit(cuit: string): Promise<Cliente | null>` — exportados de `web/src/lib/clientesArca.ts`, consumidos por Task 5.

- [ ] **Step 1: Agregar `cuit` al tipo `Cliente`**

En `web/src/types.ts`, reemplazar:

```ts
export interface Cliente extends BaseRecord {
  nombre: string;
  activo: boolean;
}
```

por:

```ts
export interface Cliente extends BaseRecord {
  nombre: string;
  cuit?: string;
  activo: boolean;
}
```

- [ ] **Step 2: Crear `web/src/lib/clientesArca.ts`**

```ts
import { ClientResponseError } from 'pocketbase';
import { pb } from './pb';
import type { Cliente } from '../types';

export type ConsultaArcaResultado =
  | { estado: 'encontrado'; razonSocial: string }
  | { estado: 'no_encontrado' }
  | { estado: 'no_disponible' };

// Consulta el Padrón A13 de ARCA vía el proxy del backend (pb_hooks/clientes.pb.js)
// -- nunca habla directo con ARCA desde el navegador. 404 = ARCA no tiene
// datos para ese CUIT; cualquier otro error (503, red caída, etc.) se
// trata igual como "no disponible" -- en los dos casos el llamador deja
// completar el nombre a mano, nunca bloquea el alta.
export async function consultarArca(cuit: string): Promise<ConsultaArcaResultado> {
  try {
    const res = await pb.send<{ cuit: string; razonSocial: string }>(`/api/clientes/arca/${cuit}`, { method: 'GET' });
    return { estado: 'encontrado', razonSocial: res.razonSocial };
  } catch (e) {
    if (e instanceof ClientResponseError && e.status === 404) return { estado: 'no_encontrado' };
    return { estado: 'no_disponible' };
  }
}

// Si ya existe un cliente cargado con ese CUIT, lo reutiliza en vez de
// crear uno duplicado (tanto en la pantalla Clientes como en el alta
// rápida del Cotizador).
export async function buscarClienteExistentePorCuit(cuit: string): Promise<Cliente | null> {
  try {
    return await pb.collection('clientes').getFirstListItem<Cliente>(pb.filter('cuit = {:cuit}', { cuit }));
  } catch {
    return null;
  }
}
```

- [ ] **Step 3: Reescribir `ClientesTab.tsx` para pedir CUIT primero**

Reemplazar el contenido completo de `web/src/pages/tarifas/ClientesTab.tsx` por:

```tsx
import { useState } from 'react';
import { pb } from '../../lib/pb';
import { useToast } from '../../lib/ToastContext';
import { AdminSimpleTab } from '../admin/AdminSimpleTab';
import type { Cliente } from '../../types';
import { esCuitValido } from '../../lib/cuit';
import { buscarClienteExistentePorCuit, consultarArca } from '../../lib/clientesArca';

export function ClientesTab({ version, onChanged }: { version: number; onChanged: () => void }) {
  const toast = useToast();
  const [cuit, setCuit] = useState('');
  const [nombre, setNombre] = useState('');
  const [buscando, setBuscando] = useState(false);
  const [avisoArca, setAvisoArca] = useState('');

  async function buscarCuit() {
    const limpio = cuit.trim();
    setAvisoArca('');
    if (!limpio) return;
    if (!esCuitValido(limpio)) { toast('CUIT inválido (11 dígitos, dígito verificador no coincide).', 'warn'); return; }

    setBuscando(true);
    try {
      const existente = await buscarClienteExistentePorCuit(limpio);
      if (existente) {
        setNombre(existente.nombre);
        setAvisoArca('Ya existe un cliente con ese CUIT -- se va a reutilizar ese registro.');
        return;
      }
      const res = await consultarArca(limpio);
      if (res.estado === 'encontrado') {
        setNombre(res.razonSocial);
      } else if (res.estado === 'no_encontrado') {
        setAvisoArca('ARCA no tiene datos para ese CUIT -- completá el nombre a mano.');
      } else {
        setAvisoArca('No se pudo consultar ARCA en este momento -- completá el nombre a mano.');
      }
    } finally {
      setBuscando(false);
    }
  }

  async function create() {
    const cuitLimpio = cuit.trim();
    if (!nombre.trim()) { toast('Falta el nombre.', 'warn'); return; }
    if (cuitLimpio && !esCuitValido(cuitLimpio)) { toast('CUIT inválido (11 dígitos, dígito verificador no coincide).', 'warn'); return; }
    try {
      if (cuitLimpio) {
        const existente = await buscarClienteExistentePorCuit(cuitLimpio);
        if (existente) { toast('Ya existe un cliente con ese CUIT.', 'warn'); return; }
      }
      await pb.collection('clientes').create({ nombre: nombre.trim(), cuit: cuitLimpio, activo: true });
      setCuit(''); setNombre(''); setAvisoArca('');
      onChanged();
      toast('Cliente agregado.', 'ok');
    } catch (e) {
      toast('Error: ' + (e instanceof Error ? e.message : ''), 'err');
    }
  }

  return (
    <AdminSimpleTab<Cliente>
      title="Clientes"
      collection="clientes"
      columns={[{ field: 'nombre', label: 'Nombre' }, { field: 'cuit', label: 'CUIT' }]}
      searchFields={['nombre', 'cuit']}
      version={version}
      onChanged={onChanged}
      form={
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <div className="field">
            <label>CUIT</label>
            <input value={cuit} onChange={(e) => setCuit(e.target.value.replace(/\D/g, '').slice(0, 11))} onBlur={buscarCuit} placeholder="Sin guiones" />
          </div>
          <div className="field" style={{ flex: 1 }}>
            <label>Nombre del cliente</label>
            <input value={nombre} onChange={(e) => setNombre(e.target.value)} />
          </div>
          <button onClick={create} disabled={buscando}>+ Agregar</button>
          {buscando && <span className="hint">Buscando en ARCA...</span>}
          {avisoArca && <div className="hint" style={{ color: 'var(--warn)' }}>{avisoArca}</div>}
        </div>
      }
    />
  );
}
```

Nota: `columns` mantiene `nombre` PRIMERO (no `cuit`) — `AdminSimpleTab` usa el primer elemento de `columns` como campo de orden por default (`sort: String(columns[0].field)`), y el orden por nombre es el comportamiento actual que no hay que romper.

- [ ] **Step 4: Verificar en vivo contra staging**

```bash
cd web && npm run build
```

Expected: build sin errores de TypeScript.

Desplegar a staging, entrar a Comercial → Tarifas → Clientes, probar:
1. Cargar el CUIT propio de CyV (30540573421) → al salir del campo debe autocompletar "CAROSSIO VAIROLATTI Y CIA SOC DE RESP LTDA".
2. Cargar un CUIT matemáticamente válido pero inexistente (ej. generar uno con `esCuitValido` en la consola del navegador hasta encontrar uno que pase, o usar un CUIT de prueba conocido que no corresponda a nadie real) → debe avisar "ARCA no tiene datos para ese CUIT" y dejar completar a mano.
3. Repetir el CUIT propio de CyV una segunda vez → debe avisar "Ya existe un cliente con ese CUIT" (si ya se creó en el paso 1) en vez de volver a consultar ARCA.

- [ ] **Step 5: Commit**

```bash
git add web/src/types.ts web/src/lib/clientesArca.ts web/src/pages/tarifas/ClientesTab.tsx
git commit -m "feat(clientes): pedir CUIT y autocompletar razon social desde ARCA"
```

---

### Task 5: Frontend — "Cliente nuevo" en Cotizador crea un registro real

**Files:**
- Modify: `web/src/pages/tarifas/CotizadorPage.tsx`

**Interfaces:**
- Consumes: `esCuitValido` (`web/src/lib/cuit.ts`), `consultarArca`/`buscarClienteExistentePorCuit` (`web/src/lib/clientesArca.ts`, Task 4), `Cliente.cuit` (Task 4).

- [ ] **Step 1: Importar las funciones nuevas**

En `web/src/pages/tarifas/CotizadorPage.tsx`, agregar a los imports existentes (cerca de la línea 9):

```tsx
import { esCuitValido } from '../../lib/cuit';
import { buscarClienteExistentePorCuit, consultarArca } from '../../lib/clientesArca';
```

- [ ] **Step 2: Agregar estado nuevo para CUIT del cliente nuevo**

Reemplazar (línea ~104-106):

```tsx
  const [cliente, setCliente] = useState('');
  const [clienteEsNuevo, setClienteEsNuevo] = useState(false);
  const [clienteNombreNuevo, setClienteNombreNuevo] = useState('');
```

por:

```tsx
  const [cliente, setCliente] = useState('');
  const [clienteEsNuevo, setClienteEsNuevo] = useState(false);
  const [clienteNuevoCuit, setClienteNuevoCuit] = useState('');
  const [clienteNombreNuevo, setClienteNombreNuevo] = useState('');
  const [clienteNuevoBuscando, setClienteNuevoBuscando] = useState(false);
  const [clienteNuevoAviso, setClienteNuevoAviso] = useState('');
```

- [ ] **Step 3: Resetear el estado nuevo al abrir una cotización nueva**

Reemplazar (línea ~143):

```tsx
    setCliente(''); setClienteEsNuevo(false); setClienteNombreNuevo(''); setSolicitadoPor(''); setTelefono(''); setEmail('');
```

por:

```tsx
    setCliente(''); setClienteEsNuevo(false); setClienteNuevoCuit(''); setClienteNombreNuevo(''); setClienteNuevoAviso(''); setSolicitadoPor(''); setTelefono(''); setEmail('');
```

- [ ] **Step 4: Agregar la función de búsqueda por CUIT**

Agregar esta función nueva junto a `abrirNueva` (después de su cierre, línea ~148):

```tsx
  async function buscarClienteNuevo() {
    const limpio = clienteNuevoCuit.trim();
    setClienteNuevoAviso('');
    if (!limpio) return;
    if (!esCuitValido(limpio)) { toast('CUIT inválido (11 dígitos, dígito verificador no coincide).', 'warn'); return; }
    setClienteNuevoBuscando(true);
    try {
      const existente = await buscarClienteExistentePorCuit(limpio);
      if (existente) {
        setClienteNombreNuevo(existente.nombre);
        setClienteNuevoAviso('Ya existe un cliente con ese CUIT -- se va a reutilizar ese registro.');
        return;
      }
      const res = await consultarArca(limpio);
      if (res.estado === 'encontrado') {
        setClienteNombreNuevo(res.razonSocial);
      } else if (res.estado === 'no_encontrado') {
        setClienteNuevoAviso('ARCA no tiene datos para ese CUIT -- completá el nombre a mano.');
      } else {
        setClienteNuevoAviso('No se pudo consultar ARCA en este momento -- completá el nombre a mano.');
      }
    } finally {
      setClienteNuevoBuscando(false);
    }
  }
```

- [ ] **Step 5: Resolver (buscar o crear) el cliente real antes de guardar la cotización**

En `guardar()`, reemplazar (línea ~219-220):

```tsx
    setGuardando(true);
    let cot: Cotizacion | null = null;
    try {
```

por:

```tsx
    setGuardando(true);
    let cot: Cotizacion | null = null;
    try {
      let clienteIdFinal: string | null = clienteEsNuevo ? null : (cliente || null);
      if (clienteEsNuevo) {
        const cuitLimpio = clienteNuevoCuit.trim();
        if (cuitLimpio && !esCuitValido(cuitLimpio)) {
          toast('CUIT inválido (11 dígitos, dígito verificador no coincide).', 'warn');
          return;
        }
        const existente = cuitLimpio ? await buscarClienteExistentePorCuit(cuitLimpio) : null;
        clienteIdFinal = existente
          ? existente.id
          : (await pb.collection('clientes').create<Cliente>({ nombre: clienteNombreNuevo.trim(), cuit: cuitLimpio, activo: true })).id;
      }

```

(El `try`/`catch`/`finally` que ya envuelve el resto de `guardar()` sigue igual -- este bloque nuevo queda adentro, antes del loop que crea la cotización. Si falla, el `catch` existente lo atrapa y el `finally` ya existente resetea `guardando`.)

Reemplazar (línea ~233-234, dentro del `pb.collection('cotizaciones').create(...)`):

```tsx
            cliente: clienteEsNuevo ? null : (cliente || null),
            cliente_nombre: clienteEsNuevo ? clienteNombreNuevo.trim() : '',
```

por:

```tsx
            cliente: clienteIdFinal,
            cliente_nombre: '',
```

- [ ] **Step 6: Actualizar el formulario de cliente**

Reemplazar (línea ~355-370):

```tsx
        <div className="row" style={{ marginTop: 10 }}>
          <div className="field">
            <label>Cliente</label>
            {clienteEsNuevo ? (
              <input value={clienteNombreNuevo} onChange={(e) => setClienteNombreNuevo(e.target.value)} placeholder="Nombre del cliente nuevo" />
            ) : (
              <select value={cliente} onChange={(e) => setCliente(e.target.value)}>
                <option value="">Seleccione…</option>
                {clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
            )}
            <label style={{ marginTop: 4, flexDirection: 'row', alignItems: 'center', gap: 4, fontSize: 11 }}>
              <input type="checkbox" checked={clienteEsNuevo} onChange={(e) => { setClienteEsNuevo(e.target.checked); setCliente(''); setClienteNombreNuevo(''); }} />
              {' '}Cliente nuevo (no está en la lista)
            </label>
          </div>
```

por:

```tsx
        <div className="row" style={{ marginTop: 10 }}>
          <div className="field">
            <label>Cliente</label>
            {clienteEsNuevo ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div className="row" style={{ gap: 4 }}>
                  <input
                    value={clienteNuevoCuit}
                    onChange={(e) => setClienteNuevoCuit(e.target.value.replace(/\D/g, '').slice(0, 11))}
                    onBlur={buscarClienteNuevo}
                    placeholder="CUIT (sin guiones)"
                    style={{ width: 130 }}
                  />
                  <input value={clienteNombreNuevo} onChange={(e) => setClienteNombreNuevo(e.target.value)} placeholder="Nombre del cliente nuevo" style={{ flex: 1 }} />
                </div>
                {clienteNuevoBuscando && <span className="hint">Buscando en ARCA...</span>}
                {clienteNuevoAviso && <div className="hint" style={{ color: 'var(--warn)' }}>{clienteNuevoAviso}</div>}
              </div>
            ) : (
              <select value={cliente} onChange={(e) => setCliente(e.target.value)}>
                <option value="">Seleccione…</option>
                {clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
            )}
            <label style={{ marginTop: 4, flexDirection: 'row', alignItems: 'center', gap: 4, fontSize: 11 }}>
              <input type="checkbox" checked={clienteEsNuevo} onChange={(e) => { setClienteEsNuevo(e.target.checked); setCliente(''); setClienteNuevoCuit(''); setClienteNombreNuevo(''); setClienteNuevoAviso(''); }} />
              {' '}Cliente nuevo (no está en la lista)
            </label>
          </div>
```

- [ ] **Step 7: Verificar en vivo contra staging**

```bash
cd web && npm run build
```

Expected: build sin errores de TypeScript.

Desplegar a staging, entrar a Comercial → Tarifas → Cotizador → Nueva Cotización:
1. Tildar "Cliente nuevo", cargar el CUIT propio de CyV (30540573421) → debe autocompletar la razón social.
2. Completar el resto del formulario y Guardar → la cotización debe quedar con un `cliente` real asignado (verificar en la lista que la columna Cliente muestre el nombre, igual que si se hubiera elegido de la lista desplegable) y el cliente debe aparecer ahora en la pantalla Clientes (o ya estaba, si se corrió el Task 4 antes con el mismo CUIT).
3. Crear una segunda cotización nueva, tildar "Cliente nuevo" otra vez con el MISMO CUIT → debe avisar "Ya existe un cliente con ese CUIT" y, al guardar, la cotización debe quedar vinculada al mismo registro de cliente (no un duplicado).

- [ ] **Step 8: Commit**

```bash
git add web/src/pages/tarifas/CotizadorPage.tsx
git commit -m "feat(cotizador): cliente nuevo crea un registro real via CUIT"
```

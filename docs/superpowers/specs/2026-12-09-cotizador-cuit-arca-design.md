# Autocompletar cliente por CUIT en Cotizador (vía ARCA) — Spec

## Contexto y objetivo

Hoy, dar de alta un cliente nuevo en Sistema CyV tiene dos puntos débiles:

- En el Cotizador, "Cliente nuevo" ([CotizadorPage.tsx:358-368](../../../web/src/pages/tarifas/CotizadorPage.tsx)) no crea ningún registro real en `clientes` — solo guarda el nombre como texto suelto (`cliente_nombre`) para esa cotización puntual. El alta real de un cliente es una pantalla aparte ([ClientesTab.tsx](../../../web/src/pages/tarifas/ClientesTab.tsx)).
- En ambos lugares, el nombre se tipea a mano: errores de tipeo, nombres duplicados con variantes, sin ningún dato fiscal.

El objetivo de esta feature: pedir el **CUIT** al dar de alta un cliente nuevo (en cualquiera de los dos lugares), autocompletar la razón social consultando el **Padrón de ARCA** (ex AFIP), y que el alta en el Cotizador cree siempre un registro real en `clientes` en vez de texto suelto.

## Decisiones ya tomadas (brainstorming previo)

- **Fuente de datos: webservice oficial de ARCA (WS Sr. Padrón A13)**, no un servicio de terceros de pago. CyV ya tiene certificado digital propio y la relación de servicio quedó habilitada y **probada en vivo contra producción de ARCA en esta misma sesión** (ver verificación más abajo) — gratis e ilimitado, sin depender de ningún tercero.
- **Campos a guardar:** solo `cuit` y `nombre` (razón social). Se deja afuera domicilio y condición de IVA — no se usan en ninguna pantalla actual del sistema (YAGNI); si hace falta más adelante para algo de facturación, se agrega en otro spec.
- **"Cliente nuevo" en Cotizador pasa a crear siempre un registro real en `clientes`** (reutilizando uno existente si el CUIT ya está cargado), en vez de guardar solo el nombre suelto.
- El autocompletado **nunca bloquea el alta**: si ARCA no tiene el CUIT, o el servicio no está disponible por el motivo que sea, el campo nombre queda vacío y editable, exactamente como funciona hoy.

## Certificado ARCA — ya emitido y probado

- Alias en ARCA: **`consultaPadron`**, CUIT 30540573421 (CAROSSIO VAIROLATTI Y CIA SOC DE RESP LTDA).
- Certificado renovado el 9/12/2026, válido hasta el 8/12/2028. Relación de servicio "Servicio Consulta Padron A13" adherida al mismo alias.
- Archivos: clave privada en `C:\Users\SISTEMAS\Certificados\ARCA\consultaPadron.key` (nunca debe ir al repo de git ni a ningún lado público); certificado público en `docs/superpowers/ARCA/consultaPadron_9342e27a57ff76d.crt` (sin datos sensibles, puede ir al repo).
- **Verificado en esta sesión con una consulta real** (CUIT propio 30540573421) usando únicamente `openssl` + `curl` — sin ninguna librería de terceros:
  1. Armar XML `loginTicketRequest` (header con `uniqueId`, `generationTime`/`expirationTime` en UTC con sufijo `+00:00` — **no usar `TZ=America/Argentina/...` con el `date` de Git Bash en Windows, no lo aplica, hay que calcular en UTC directo**), `<service>ws_sr_padron_a13</service>`.
  2. Firmarlo: `openssl smime -sign -signer consultaPadron.crt -inkey consultaPadron.key -in loginTicketRequest.xml -nodetach -outform DER -out tra.cms`.
  3. Mandarlo por SOAP a `https://wsaa.afip.gov.ar/ws/services/LoginCms` (header `SOAPAction: ""` literal, vacío sin comillas da error `NoSOAPAction`) → devuelve `token` + `sign`, válidos ~12hs.
  4. Consultar `https://aws.afip.gov.ar/sr-padron/webservices/personaServiceA13` método `getPersona(token, sign, cuitRepresentada, idPersona)` — **namespace SOAP correcto: `http://a13.soap.ws.server.puc.sr/`** (no la URL del WSDL, que tira error "Unexpected wrapper element").
  5. Respuesta real obtenida: `razonSocial`, `domicilio` (fiscal y legal/real), `estadoClave` (ACTIVO), `formaJuridica` (S.R.L.), `tipoPersona` (JURIDICA), `descripcionActividadPrincipal` — todos correctos.

## Arquitectura

La única parte que necesita la clave privada (firmar el `loginTicketRequest` con `openssl smime`) **no se puede hacer dentro de los hooks de PocketBase** (el sandbox de JS, goja, no puede ejecutar `openssl` ni ningún proceso externo). El resto — la consulta real a Padrón A13 con el token ya firmado — es una llamada HTTP común, igual que la que ya hace [pb_hooks/deudores.pb.js](../../../pb_hooks/deudores.pb.js) contra el BCRA, y esa parte sí la puede hacer un hook directamente.

Por eso la arquitectura se divide en dos piezas:

1. **Script de refresco de token** (bash, en el servidor de producción, fuera del repo de git): repite los pasos 1-3 de arriba (arma y firma el TRA, pide el token a WSAA) y guarda `token` + `sign` + su expiración en una colección nueva de PocketBase, `arca_padron_cache` (una sola fila). Corre cada ~10 horas vía *systemd timer* (el token dura 12hs, se refresca con margen). Usa la clave privada, que vive solo en el servidor con permisos restringidos (igual que otros secretos ya gestionados ahí), nunca en el repo.
2. **Endpoint nuevo en `pb_hooks`**: `GET /api/clientes/arca/:cuit` — requiere estar logueado (mismo nivel de apertura que tiene hoy el alta de `clientes`, sin restricción de módulo). Valida formato de CUIT (11 dígitos). Lee `token`/`sign` cacheados de `arca_padron_cache` (acceso directo vía Dao, sin pasar por reglas de API). Si no hay token vigente (el refresco falló o todavía no corrió), responde 503 con un mensaje claro. Si hay token, hace el POST SOAP a `personaServiceA13` (paso 4 de arriba) con `cuitRepresentada` fijo (el CUIT de CyV) e `idPersona` = el CUIT consultado. Devuelve `{ cuit, razonSocial }` en 200, o 404 si ARCA no tiene ese CUIT.

La colección `arca_padron_cache` (`token` texto, `sign` texto, `expira` fecha) queda sin reglas de API abiertas (nadie la consulta por REST) — el script de refresco la escribe autenticado como superusuario de PocketBase, y el hook la lee directo por Dao.

## Flujo de alta (ClientesTab y Cotizador "Cliente nuevo")

1. El formulario pide primero el **CUIT**, no el nombre.
2. Al completar los 11 dígitos, se valida el dígito verificador en el momento, local (`esCuitValido`, ya existe en `web/src/lib/cuit.ts`) — si es inválido, error inmediato, sin llamar al backend.
3. CUIT válido → se busca primero si ya existe un cliente con ese CUIT en `clientes`. Si existe, se reutiliza ese registro (se completa el nombre tal cual está guardado, sin volver a consultar ARCA).
4. Si no existe, se llama a `GET /api/clientes/arca/:cuit`. Mientras espera: "Buscando...".
5. Éxito (200) → autocompleta el campo nombre con la razón social (editable).
6. 404 (ARCA no tiene el CUIT) o 503 (servicio no disponible) → aviso ("No se encontraron datos para ese CUIT, completá el nombre a mano" / "No se pudo consultar ARCA, completá el nombre a mano") y el campo nombre queda vacío y editable — nunca bloquea el alta.
7. Confirmar → crea (o reutiliza) el registro en `clientes` con `cuit` + `nombre`.

## Cambios de esquema

- `clientes` (id `ao9eo8ib8n0a6cp`): agregar campo `cuit` (texto, opcional, sin índice único a nivel de base — la deduplicación la hace el flujo de alta buscando por CUIT antes de crear, no una constraint de la base).
- Colección nueva `arca_padron_cache`: `token` (texto), `sign` (texto), `expira` (date). Sin listRule/viewRule/createRule/updateRule abiertos (uso 100% interno).

## Fuera de alcance

- Domicilio y condición de IVA (no se guardan).
- Backfill de CUIT para clientes ya existentes.
- Cualquier cambio a facturación electrónica o al sistema de ventas externo.
- Manejo especial para CUIT de persona física vs. jurídica más allá de mostrar la razón social tal cual la devuelve ARCA.
- Reintentos automáticos o alertas si el script de refresco de token falla repetidamente (si pasa, el endpoint simplemente responde 503 y el alta sigue siendo manual hasta que se resuelva).

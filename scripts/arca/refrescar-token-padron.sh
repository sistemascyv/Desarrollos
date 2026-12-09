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

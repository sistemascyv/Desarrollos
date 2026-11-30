#!/usr/bin/env bash
# Sincroniza la base de pocketbase-test (staging) con una copia fresca de
# produccion (data.db + storage/), para probar contra datos reales en vez
# de datos viejos/de prueba. Guarda antes un backup del data.db de test por
# si hace falta volver atras.
#
# Requiere scripts/.env (no se versiona, ver .gitignore) con al menos:
#   DEPLOY_HOST=<ip o host del servidor>
# Opcionales (si no se usan los valores por defecto):
#   DEPLOY_USER=ubuntu
#   DEPLOY_SSH_KEY=/ruta/a/la/clave
set -euo pipefail

cd "$(dirname "$0")"
if [ -f .env ]; then
  # shellcheck disable=SC1091
  source .env
fi

HOST="${DEPLOY_HOST:?Falta DEPLOY_HOST (definilo en scripts/.env)}"
USER_SSH="${DEPLOY_USER:-ubuntu}"
KEY="${DEPLOY_SSH_KEY:-$HOME/.ssh/cyv_deploy_new}"
PROD_DIR="/home/ubuntu/pocketbase/pb_data"
TEST_DIR="/home/ubuntu/pocketbase-test/pb_data"
TS="$(date +%Y%m%d_%H%M%S)"

echo "Sincronizando pocketbase-test <- pocketbase (producción) en $HOST..."

ssh -i "$KEY" -o ConnectTimeout=10 "$USER_SSH@$HOST" bash -s <<REMOTE
set -euo pipefail
mkdir -p "$TEST_DIR/backups"
echo "Backup de seguridad del data.db actual de test..."
cp "$TEST_DIR/data.db" "$TEST_DIR/backups/data.db.$TS.bak"

echo "Deteniendo pocketbase-test..."
sudo systemctl stop pocketbase-test

echo "Copiando data.db de producción a test..."
cp "$PROD_DIR/data.db" "$TEST_DIR/data.db"

echo "Sincronizando storage/ (archivos subidos)..."
rsync -a --delete "$PROD_DIR/storage/" "$TEST_DIR/storage/"

echo "Reiniciando pocketbase-test..."
sudo systemctl start pocketbase-test
sleep 2
sudo systemctl is-active pocketbase-test
REMOTE

echo "Listo. Backup previo de test guardado en el servidor: pocketbase-test/pb_data/backups/data.db.$TS.bak"

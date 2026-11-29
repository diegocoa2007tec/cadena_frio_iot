#!/usr/bin/env bash
# =====================================================================
# levantar_api_dev.sh  Arranca la API (api/) en 127.0.0.1:8000 contra la
# base de DESARROLLO cadenafrio_dev de tu MySQL local.
#
# Uso (desde la raíz del repo):  bash dashboard/dev/levantar_api_dev.sh
#
# No crea ni cambia nada en api/ (salvo api/.venv si no existe). La
# configuración va como variables de entorno, que tienen prioridad sobre
# api/.env. Ctrl+C la detiene.
# =====================================================================
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/comun.sh"

DB_PASSWORD="$(leer_env DEV_DB_PASSWORD)"
API_KEY="$(leer_env DEV_API_KEY)"
[ -z "$DB_PASSWORD" ] && { echo "Falta DEV_DB_PASSWORD en .env.dev" >&2; exit 1; }
[ -z "$API_KEY" ] && { echo "Falta DEV_API_KEY en .env.dev" >&2; exit 1; }

if [ -f "$RAIZ/api/.env" ]; then
  echo "AVISO: existe api/.env; las variables de este script tienen prioridad sobre las suyas." >&2
fi

cd "$RAIZ/api"
if [ ! -x .venv/bin/python ]; then
  echo "Creando api/.venv…"
  python3 -m venv .venv
  .venv/bin/python -m pip install -q -r requirements.txt
fi

export DB_HOST="$DEV_DB_HOST" DB_PORT="$DEV_DB_PORT" DB_NAME="$BASE_DEV"
export DB_USER="$DEV_DB_USER" DB_PASSWORD API_KEY
export ENVIO_ID="ENV-PRUEBAS"
export CORS_ORIGINS="http://localhost:5173"
export LOG_LEVEL="INFO" EN_LINEA_SEG="120"

echo "API de desarrollo: base $BASE_DEV en $DEV_DB_HOST:$DEV_DB_PORT, usuario $DEV_DB_USER, ENVIO_ID=$ENVIO_ID"
echo "CORS_ORIGINS=$CORS_ORIGINS  →  abre el dashboard en http://localhost:5173"
echo "http://127.0.0.1:8000/docs"
exec .venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000

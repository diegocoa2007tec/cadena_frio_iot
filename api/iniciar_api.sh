#!/usr/bin/env bash
# Crea el venv (si no existe), instala dependencias y corre la API en 127.0.0.1:8000.
# Uso:  bash api/iniciar_api.sh        (desde cualquier carpeta)
# Variables opcionales: PYTHON=python3.11  HOST=127.0.0.1  PORT=8000
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$DIR"
PYTHON="${PYTHON:-python3}"
HOST="${HOST:-127.0.0.1}"
PORT="${PORT:-8000}"

if [ ! -f .env ]; then
  echo "Falta api/.env. Copia api/.env.example a api/.env y llena los valores." >&2
  exit 1
fi

if [ ! -x .venv/bin/python ]; then
  echo "Creando entorno virtual en api/.venv con $("$PYTHON" --version)"
  "$PYTHON" -m venv .venv
fi
.venv/bin/python -m pip install -q --upgrade pip
.venv/bin/python -m pip install -q -r requirements.txt

echo "API en http://$HOST:$PORT  (docs: http://$HOST:$PORT/docs)"
exec .venv/bin/python -m uvicorn app.main:app --host "$HOST" --port "$PORT"

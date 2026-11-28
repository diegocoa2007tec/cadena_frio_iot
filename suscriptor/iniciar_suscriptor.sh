#!/usr/bin/env bash
# Crea el venv (si no existe), instala requirements y corre el suscriptor.
# Linux (servidor del Tec) y macOS. Se puede llamar desde cualquier carpeta.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$DIR"

PY="${PYTHON:-python3}"
command -v "$PY" >/dev/null || { echo "No encuentro $PY (se necesita Python 3.9+)"; exit 1; }
"$PY" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 9) else 1)' \
  || { echo "Se necesita Python 3.9 o mayor ($("$PY" -V))"; exit 1; }

if [ ! -x .venv/bin/python ]; then
  echo "Creando entorno virtual en $DIR/.venv"
  "$PY" -m venv .venv   # en Debian/Ubuntu puede requerir el paquete python3-venv
fi
.venv/bin/python -m pip install -q --disable-pip-version-check -r requirements.txt

if [ ! -f .env ]; then
  echo "Falta $DIR/.env. Copia .env.example a .env y llena API_KEY (y lo demas)."
  exit 1
fi
exec .venv/bin/python suscriptor.py

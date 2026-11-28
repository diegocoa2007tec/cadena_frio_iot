#!/usr/bin/env bash
# =====================================================================
# instalar_servicios_linux.sh  Instala la API y el suscriptor como
# servicios systemd (arrancan solos al prender el servidor y se
# reinician si se caen). Usa la carpeta real del repo y tu usuario.
#
# Uso (como tu usuario normal, NO con sudo; el script pide sudo):
#   bash instalar_servicios_linux.sh
#
# Servicios: cadena-frio-api y cadena-frio-suscriptor
#   sudo systemctl status cadena-frio-api
#   sudo systemctl restart cadena-frio-api cadena-frio-suscriptor
#   journalctl -u cadena-frio-api -f
# Quitar:
#   sudo systemctl disable --now cadena-frio-api cadena-frio-suscriptor
# Sin sudo: usa iniciar_en_segundo_plano.sh
# =====================================================================
set -euo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$RAIZ"
USUARIO="${USER:-$(id -un)}"
PY="${PYTHON:-python3}"

if [ "$(id -u)" = "0" ]; then
  echo "Corre este script con tu usuario normal, sin sudo: bash instalar_servicios_linux.sh" >&2
  echo "(los servicios deben correr con tu usuario, no como root)." >&2
  exit 1
fi
case "$RAIZ" in
  *" "*) echo "La ruta $RAIZ tiene espacios; mueve el repo a una carpeta sin espacios." >&2; exit 1 ;;
esac
command -v systemctl >/dev/null || { echo "Este servidor no tiene systemd. Usa: bash iniciar_en_segundo_plano.sh" >&2; exit 1; }
for f in api/.env suscriptor/.env; do
  [ -f "$f" ] || { echo "Falta $RAIZ/$f (paso 3 de DESPLIEGUE_SERVIDOR.md)." >&2; exit 1; }
done

# Crea los venv (como tu usuario) si no existen
for d in api suscriptor; do
  if [ ! -x "$d/.venv/bin/python" ]; then
    command -v "$PY" >/dev/null || { echo "No encuentro $PY (se necesita Python 3.9+)" >&2; exit 1; }
    echo "Creando $d/.venv ..."
    "$PY" -m venv "$d/.venv"   # en Debian/Ubuntu requiere python3-venv
  fi
  echo "Instalando dependencias de $d/requirements.txt ..."
  "$d/.venv/bin/python" -m pip install -q --disable-pip-version-check -r "$d/requirements.txt"
done

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

cat > "$TMP/cadena-frio-api.service" <<EOF
# Generado por instalar_servicios_linux.sh
[Unit]
Description=API Cadena de Frio IoT (FastAPI + MySQL)
After=network-online.target mysql.service mariadb.service
Wants=network-online.target

[Service]
Type=simple
User=$USUARIO
WorkingDirectory=$RAIZ/api
Environment=PYTHONUNBUFFERED=1
ExecStart=$RAIZ/api/.venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
Restart=always
RestartSec=5
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
EOF

cat > "$TMP/cadena-frio-suscriptor.service" <<EOF
# Generado por instalar_servicios_linux.sh
[Unit]
Description=Suscriptor MQTT Cadena de Frio IoT
After=network-online.target cadena-frio-api.service
Wants=network-online.target

[Service]
Type=simple
User=$USUARIO
WorkingDirectory=$RAIZ/suscriptor
Environment=PYTHONUNBUFFERED=1
ExecStart=$RAIZ/suscriptor/.venv/bin/python $RAIZ/suscriptor/suscriptor.py
Restart=always
RestartSec=5
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
EOF

echo "Instalando servicios para el usuario $USUARIO en $RAIZ (pide la contraseña de sudo) ..."
sudo install -m 644 "$TMP/cadena-frio-api.service" /etc/systemd/system/cadena-frio-api.service
sudo install -m 644 "$TMP/cadena-frio-suscriptor.service" /etc/systemd/system/cadena-frio-suscriptor.service
sudo systemctl daemon-reload
sudo systemctl enable --now cadena-frio-api cadena-frio-suscriptor

sleep 3
echo
systemctl --no-pager --lines=0 status cadena-frio-api cadena-frio-suscriptor || true
echo
echo "Prueba:  curl http://127.0.0.1:8000/api/health"
echo "Logs:    journalctl -u cadena-frio-api -f      tail -f $RAIZ/suscriptor/suscriptor.log"

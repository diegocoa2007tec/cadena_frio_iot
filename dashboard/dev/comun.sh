# Funciones comunes de los scripts de dashboard/dev (se carga con `source`).
# Lee dashboard/dev/.env.dev SIN ejecutarlo y fija los candados: solo MySQL
# local y solo la base cadenafrio_dev.

DIR_DEV="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RAIZ="$(cd "$DIR_DEV/../.." && pwd)"
ENV_DEV="$DIR_DEV/.env.dev"
BASE_DEV="cadenafrio_dev"   # nombre fijo: nunca iot ni cadenafrio_test

if [ ! -f "$ENV_DEV" ]; then
  echo "Falta $ENV_DEV. Copia .env.dev.example a .env.dev y llénalo." >&2
  exit 1
fi

# Lee CLAVE=valor de .env.dev (sin source; quita comillas y espacios)
leer_env() {
  local v
  v="$(grep -E "^[[:space:]]*$1[[:space:]]*=" "$ENV_DEV" | tail -n 1 | cut -d= -f2- | tr -d '\r')"
  v="${v#"${v%%[![:space:]]*}"}"; v="${v%"${v##*[![:space:]]}"}"
  v="${v%\"}"; v="${v#\"}"; v="${v%\'}"; v="${v#\'}"
  printf '%s' "$v"
}

DEV_DB_HOST="$(leer_env DEV_DB_HOST)"; DEV_DB_HOST="${DEV_DB_HOST:-127.0.0.1}"
DEV_DB_PORT="$(leer_env DEV_DB_PORT)"; DEV_DB_PORT="${DEV_DB_PORT:-3306}"
DEV_DB_USER="$(leer_env DEV_DB_USER)"; DEV_DB_USER="${DEV_DB_USER:-mcu_dev}"

case "$DEV_DB_HOST" in
  localhost|127.0.0.1) ;;
  *) echo "ALTO: DEV_DB_HOST=$DEV_DB_HOST. Solo se permite localhost o 127.0.0.1." >&2; exit 3 ;;
esac
case "$DEV_DB_PORT" in
  ''|*[!0-9]*) echo "ALTO: DEV_DB_PORT no es un número." >&2; exit 3 ;;
esac
if [ "$BASE_DEV" != "cadenafrio_dev" ]; then
  echo "ALTO: la base de desarrollo debe llamarse exactamente cadenafrio_dev." >&2; exit 3
fi
case "$DEV_DB_USER" in
  ''|*[!A-Za-z0-9_]*) echo "ALTO: DEV_DB_USER solo puede tener letras, números y _." >&2; exit 3 ;;
esac
if [ "$DEV_DB_USER" = "mcu" ] || [ "$DEV_DB_USER" = "root" ]; then
  echo "ALTO: usa un usuario propio de desarrollo (p. ej. mcu_dev), no $DEV_DB_USER." >&2; exit 3
fi

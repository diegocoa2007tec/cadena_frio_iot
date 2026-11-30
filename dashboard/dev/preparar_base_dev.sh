#!/usr/bin/env bash
# =====================================================================
# preparar_base_dev.sh  Crea la base de DESARROLLO cadenafrio_dev en tu
# MySQL local, con sql/01_esquema.sql y sql/02_seed.sql, y el usuario
# mcu_dev con solo SELECT e INSERT (igual que mcu en el servidor).
#
# Uso (desde la raíz del repo):
#   bash dashboard/dev/preparar_base_dev.sh             # dry-run: solo dice qué haría
#   bash dashboard/dev/preparar_base_dev.sh --verificar # solo lectura: versión y si la base existe
#   bash dashboard/dev/preparar_base_dev.sh --apply     # lo hace de verdad
#
# Candados: solo host localhost/127.0.0.1, solo la base cadenafrio_dev.
# No borra nada (no hay DROP). Las contraseñas no se imprimen: van por
# MYSQL_PWD y por la entrada estándar, nunca en la línea de comandos.
# =====================================================================
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/comun.sh"

MODO="dry-run"
case "${1:-}" in
  "") ;;
  --apply) MODO="apply" ;;
  --verificar) MODO="verificar" ;;
  *) echo "Uso: $0 [--verificar | --apply]" >&2; exit 2 ;;
esac

MYSQL="$(command -v mysql || true)"
[ -z "$MYSQL" ] && [ -x /usr/local/mysql/bin/mysql ] && MYSQL=/usr/local/mysql/bin/mysql
if [ -z "$MYSQL" ]; then echo "No encontré el cliente mysql." >&2; exit 1; fi

ADMIN_USER="$(leer_env DEV_ADMIN_USER)"
ADMIN_PASSWORD="$(leer_env DEV_ADMIN_PASSWORD)"
DB_PASSWORD="$(leer_env DEV_DB_PASSWORD)"

echo "Host:   $DEV_DB_HOST:$DEV_DB_PORT (MySQL local)"
echo "Base:   $BASE_DEV"
echo "Admin:  ${ADMIN_USER:-(falta DEV_ADMIN_USER)}"
echo "Modo:   $MODO"
echo

mysql_admin() { # mysql_admin [base] < sql
  MYSQL_PWD="$ADMIN_PASSWORD" "$MYSQL" --protocol=TCP -h "$DEV_DB_HOST" -P "$DEV_DB_PORT" -u "$ADMIN_USER" \
    --default-character-set=utf8mb4 "$@"
}

if [ "$MODO" = "verificar" ]; then
  [ -z "$ADMIN_USER" ] && { echo "Falta DEV_ADMIN_USER en .env.dev" >&2; exit 1; }
  echo "Solo lectura: SELECT VERSION(), @@hostname y SHOW DATABASES LIKE '$BASE_DEV'"
  mysql_admin --table <<SQL
SELECT VERSION() AS version, @@hostname AS servidor, @@time_zone AS zona;
SHOW DATABASES LIKE '$BASE_DEV';
SQL
  exit 0
fi

echo "Pasos:"
echo "  1. CREATE DATABASE IF NOT EXISTS $BASE_DEV (utf8mb4)"
echo "  2. Cargar sql/01_esquema.sql en $BASE_DEV (CREATE TABLE IF NOT EXISTS)"
echo "  3. Cargar sql/02_seed.sql en $BASE_DEV (envíos, nodos, variables, sensores; upserts)"
echo "  4. Usuario $DEV_DB_USER@localhost y $DEV_DB_USER@127.0.0.1 con SELECT, INSERT ON $BASE_DEV.*"
echo

if [ "$MODO" = "dry-run" ]; then
  echo "DRY-RUN: no se hizo nada. Para aplicarlo: bash dashboard/dev/preparar_base_dev.sh --apply"
  exit 0
fi

[ -z "$ADMIN_USER" ] && { echo "Falta DEV_ADMIN_USER en .env.dev" >&2; exit 1; }
if [ -z "$DB_PASSWORD" ]; then echo "Falta DEV_DB_PASSWORD en .env.dev" >&2; exit 1; fi
case "$DB_PASSWORD" in
  *\'*|*\\*) echo "DEV_DB_PASSWORD no puede tener comillas simples ni \\." >&2; exit 1 ;;
esac

echo "1. Creando la base…"
mysql_admin <<SQL
CREATE DATABASE IF NOT EXISTS $BASE_DEV CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
SQL

echo "2. sql/01_esquema.sql…"
mysql_admin "$BASE_DEV" < "$RAIZ/sql/01_esquema.sql"

echo "3. sql/02_seed.sql…"
mysql_admin "$BASE_DEV" --table < "$RAIZ/sql/02_seed.sql"

echo "4. Usuario ${DEV_DB_USER}…"
mysql_admin <<SQL
CREATE USER IF NOT EXISTS '$DEV_DB_USER'@'localhost' IDENTIFIED BY '$DB_PASSWORD';
CREATE USER IF NOT EXISTS '$DEV_DB_USER'@'127.0.0.1' IDENTIFIED BY '$DB_PASSWORD';
ALTER USER '$DEV_DB_USER'@'localhost' IDENTIFIED BY '$DB_PASSWORD';
ALTER USER '$DEV_DB_USER'@'127.0.0.1' IDENTIFIED BY '$DB_PASSWORD';
GRANT SELECT, INSERT ON $BASE_DEV.* TO '$DEV_DB_USER'@'localhost';
GRANT SELECT, INSERT ON $BASE_DEV.* TO '$DEV_DB_USER'@'127.0.0.1';
SQL

echo
echo "Listo: $BASE_DEV en $DEV_DB_HOST:$DEV_DB_PORT, usuario $DEV_DB_USER (SELECT, INSERT)."
mysql_admin --table <<SQL
SELECT COUNT(*) AS nodos FROM $BASE_DEV.nodos;
SELECT codigo, estado FROM $BASE_DEV.envios ORDER BY id_envio;
SHOW GRANTS FOR '$DEV_DB_USER'@'127.0.0.1';
SQL

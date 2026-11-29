#!/usr/bin/env bash
# =====================================================================
# correr_pruebas.sh  Pruebas 1, 2, 2b, 3 y 5 de la API (en el servidor del Tec)
#
# Requisitos: la API corriendo en 127.0.0.1:8000 con ENVIO_ID=ENV-PRUEBAS,
# sql/01_esquema.sql y sql/02_seed.sql ya corridos por el admin, y en el
# servidor: bash, curl, Python 3 (python3, python o py -3) y el cliente `mysql`.
# En Windows se corre con Git Bash (ver DESPLIEGUE_SERVIDOR.md, paso 9).
#
# Uso (desde cualquier carpeta):   bash pruebas/correr_pruebas.sh
#   API_URL=http://127.0.0.1:8000 bash pruebas/correr_pruebas.sh
#
# En la base SOLO hace SELECT / SHOW. Todas las escrituras van por la API.
# No borra nada. Las filas de prueba usan seq 900001..900099 del envío
# ENV-PRUEBAS (el 9001xx es de la prueba 4 por MQTT).
# Está pensado para correr una vez sobre una base recién sembrada; si se
# vuelve a correr, lo detecta y ajusta lo esperado (avisa en pantalla).
# =====================================================================
set -u

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DIR_PRUEBAS="$RAIZ/pruebas"
API_ENV="$RAIZ/api/.env"
API_URL="${API_URL:-http://127.0.0.1:8000}"
SALIDA="$DIR_PRUEBAS/resultados_$(date -u +%Y%m%dT%H%M%SZ).txt"

exec > >(tee -a "$SALIDA") 2>&1

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
chmod 700 "$TMP"

PASAN=0; FALLAN=0; OMITIDAS=0
RESUMEN=()

titulo() { echo; echo "=================================================================="; echo "$*"; echo "=================================================================="; }

chequeo() { # nombre esperado obtenido
  if [ "$2" = "$3" ]; then
    echo "  [PASA]  $1: esperado=$2 obtenido=$3"; PASAN=$((PASAN+1)); RESUMEN+=("PASA   $1")
  else
    echo "  [FALLA] $1: esperado=$2 obtenido=$3"; FALLAN=$((FALLAN+1)); RESUMEN+=("FALLA  $1 (esperado=$2 obtenido=$3)")
  fi
}

omitida() { echo "  [OMITIDA] $1: $2"; OMITIDAS=$((OMITIDAS+1)); RESUMEN+=("OMITIDA $1 ($2)"); }

# Lee KEY=valor de api/.env sin ejecutarlo (no se usa `source`)
leer_env() {
  local v
  v="$(grep -E "^[[:space:]]*$1[[:space:]]*=" "$API_ENV" | tail -n 1 | cut -d= -f2- | tr -d '\r')"
  v="${v#"${v%%[![:space:]]*}"}"; v="${v%"${v##*[![:space:]]}"}"
  v="${v%\"}"; v="${v#\"}"; v="${v%\'}"; v="${v#\'}"
  printf '%s' "$v"
}

json() { # json "<texto>" "ruta.con.puntos"   (tr quita el \r que agrega Python en Windows)
  "${PY[@]}" - "$1" "$2" <<'PY' | tr -d '\r'
import json, sys
try:
    d = json.loads(sys.argv[1])
    for p in sys.argv[2].split("."):
        d = d[int(p)] if isinstance(d, list) else d.get(p)
    print("null" if d is None else d)
except Exception:
    print("ERROR_JSON")
PY
}

llaves() { # llaves "<texto>" "ruta.con.puntos|''" llave1 llave2 ...  -> "todas" o "faltan: a,b"
  "${PY[@]}" - "$@" <<'PY' | tr -d '\r'
import json, sys
try:
    d = json.loads(sys.argv[1])
    for p in [x for x in sys.argv[2].split(".") if x]:
        d = d[int(p)] if isinstance(d, list) else d.get(p)
    if not isinstance(d, dict):
        print("no es un objeto JSON")
    else:
        f = [k for k in sys.argv[3:] if k not in d]
        print("todas" if not f else "faltan: " + ",".join(f))
except Exception:
    print("ERROR_JSON")
PY
}

ascendente() { # "si" si las mediciones vienen de la más vieja a la más nueva (ts_nodo)
  "${PY[@]}" - "$1" <<'PY' | tr -d '\r'
import json, sys
try:
    t = [m["ts_nodo"] for m in json.loads(sys.argv[1])["mediciones"]]
    print("no se puede saber (%d filas)" % len(t) if len(t) < 2 else ("si" if t == sorted(t) else "no"))
except Exception:
    print("ERROR_JSON")
PY
}

# HTTP: deja el cuerpo en $CUERPO y el código en $CODIGO
http() { # metodo ruta [archivo_json] [con_llave=si|no]
  local metodo="$1" ruta="$2" archivo="${3:-}" llave="${4:-si}" args=(-s -o "$TMP/cuerpo" -w '%{http_code}' -X "$metodo")
  if [ -n "$archivo" ]; then args+=(-H 'Content-Type: application/json' --data-binary "@$archivo"); fi
  if [ "$llave" = "si" ]; then args+=(-H "@$TMP/header_llave"); fi
  CODIGO="$(curl "${args[@]}" "$API_URL$ruta" || echo 000)"
  CUERPO="$(cat "$TMP/cuerpo" 2>/dev/null || true)"
}

sql() { # imprime el resultado en formato tabla (para evidencia)
  "$MYSQL" -h "$DB_HOST" -P "$DB_PORT" -u "$DB_USER" "$DB_NAME" --table -e "$1"
}
sql_valor() { # un solo valor, sin encabezados
  "$MYSQL" -h "$DB_HOST" -P "$DB_PORT" -u "$DB_USER" "$DB_NAME" -N -B -e "$1" 2>/dev/null | head -n 1 | tr -d '\r'
}

# ------------------------------------------------------------------ 0. preparación
titulo "Pruebas de la API  $(date -u +%Y-%m-%dT%H:%M:%SZ)  ->  $SALIDA"

command -v curl >/dev/null || { echo "ERROR: falta el comando curl"; exit 1; }
# Python: el primero que funcione de python3, python o py -3 (en Windows/Git Bash
# python3 puede no existir o ser el atajo de la Microsoft Store, que no sirve).
PY=()
for cand in "python3" "python" "py -3"; do
  read -r -a partes <<< "$cand"
  if command -v "${partes[0]}" >/dev/null 2>&1 && "${partes[@]}" -c "import sys" >/dev/null 2>&1; then
    PY=("${partes[@]}"); break
  fi
done
[ "${#PY[@]}" -gt 0 ] || { echo "ERROR: no encuentro Python (probé python3, python y py -3)"; exit 1; }
echo "Python: ${PY[*]}"
[ -f "$API_ENV" ] || { echo "ERROR: no existe $API_ENV"; exit 1; }

DB_HOST="$(leer_env DB_HOST)"; DB_PORT="$(leer_env DB_PORT)"; DB_NAME="$(leer_env DB_NAME)"
DB_USER="$(leer_env DB_USER)"; ENVIO_ID="$(leer_env ENVIO_ID)"; API_KEY="$(leer_env API_KEY)"
DB_PORT="${DB_PORT:-3306}"
export MYSQL_PWD="$(leer_env DB_PASSWORD)"   # el cliente mysql la toma de aquí; no se imprime
printf 'X-API-Key: %s\n' "$API_KEY" > "$TMP/header_llave"; chmod 600 "$TMP/header_llave"

echo "API:   $API_URL"
echo "Base:  $DB_NAME en $DB_HOST:$DB_PORT (usuario $DB_USER; contraseña y API_KEY no se muestran)"
echo "ENVIO_ID en api/.env: $ENVIO_ID"

if [ "$ENVIO_ID" != "ENV-PRUEBAS" ]; then
  echo
  echo "ALTO: ENVIO_ID debe ser ENV-PRUEBAS para estas pruebas (ahora es '$ENVIO_ID')."
  echo "Cámbialo en api/.env, reinicia la API y vuelve a correr el script."
  exit 1
fi
[ -n "$API_KEY" ] || { echo "ALTO: API_KEY está vacía en api/.env"; exit 1; }

CON_MYSQL=1
MYSQL=mysql
if ! command -v mysql >/dev/null; then
  # Windows (Git Bash): el cliente suele estar en Program Files y no en el PATH
  for m in "/c/Program Files/MySQL/MySQL Server "*/bin/mysql.exe; do
    [ -f "$m" ] && MYSQL="$m"
  done
fi
if ! command -v "$MYSQL" >/dev/null; then
  CON_MYSQL=0
  echo "AVISO: no hay cliente mysql; se omiten las revisiones con SELECT (solo se prueba la API)."
fi

if [ "$CON_MYSQL" = 1 ]; then
  titulo "Servidor MySQL: versión, zona horaria, sql_mode y permisos (solo lectura)"
  sql "SELECT VERSION() AS version, @@time_zone AS time_zone, @@sql_mode AS sql_mode;" \
    || { echo "ALTO: no se pudo conectar a MySQL con los datos de api/.env"; exit 1; }
  sql "SHOW GRANTS FOR CURRENT_USER();"
fi

titulo "Salud de la API"
http GET /api/health "" no
echo "  HTTP $CODIGO  $CUERPO"
if [ "$CODIGO" != "200" ]; then echo "ALTO: la API no responde en $API_URL"; exit 1; fi
DB_OK="$(json "$CUERPO" db)"; ENVIO_API="$(json "$CUERPO" envio_activo.codigo)"
chequeo "health db" "ok" "$DB_OK"
chequeo "health envío activo" "ENV-PRUEBAS" "$ENVIO_API"
if [ "$DB_OK" != "ok" ] || [ "$ENVIO_API" != "ENV-PRUEBAS" ]; then
  echo "ALTO: la API no ve la base o el envío ENV-PRUEBAS (¿se corrieron 01_esquema.sql y 02_seed.sql? ¿se reinició la API?)."
  echo "Detalle del catálogo: $(json "$CUERPO" catalogo.detalle)"
  exit 1
fi

ENVIO_SQL="(SELECT id_envio FROM envios WHERE codigo = 'ENV-PRUEBAS')"
RECORRIDA=0
if [ "$CON_MYSQL" = 1 ]; then
  PREVIAS="$(sql_valor "SELECT COUNT(*) FROM mediciones WHERE id_envio = $ENVIO_SQL AND seq BETWEEN 900001 AND 900099;")"
  if [ "${PREVIAS:-0}" != "0" ]; then
    RECORRIDA=1
    echo
    echo "AVISO: ya hay $PREVIAS filas con seq 900001..900099 en ENV-PRUEBAS (corrida anterior)."
    echo "       Las pruebas 1 y 3 van a dar 'repetidas' en lugar de 'insertadas'; lo esperado se ajusta."
    echo "       No es una falla de la API: los datos de prueba no se borran (mcu no tiene DELETE)."
  fi
fi

# ------------------------------------------------------------------ 1. bloque válido
titulo "Prueba 1: bloque válido (nodo 1, seq 900001-900002, temp/hum/bat)"
http POST /api/telemetria "$DIR_PRUEBAS/bloque_valido.json"
echo "  HTTP $CODIGO  $CUERPO"
chequeo "P1 HTTP" "200" "$CODIGO"
if [ "$RECORRIDA" = 1 ]; then
  chequeo "P1 insertadas (recorrida)" "0" "$(json "$CUERPO" insertadas)"
  chequeo "P1 repetidas (recorrida)" "6" "$(json "$CUERPO" repetidas)"
else
  chequeo "P1 insertadas" "6" "$(json "$CUERPO" insertadas)"
  chequeo "P1 repetidas" "0" "$(json "$CUERPO" repetidas)"
fi
chequeo "P1 rechazadas" "0" "$(json "$CUERPO" rechazadas)"
if [ "$CON_MYSQL" = 1 ]; then
  sql "SELECT m.seq, v.nombre AS variable, m.valor, v.unidad, m.id_sensor, s.modelo, m.sync, m.ts_nodo, m.ts_recepcion
       FROM mediciones m JOIN variables v ON v.id_variable = m.id_variable JOIN sensores s ON s.id_sensor = m.id_sensor
       WHERE m.id_envio = $ENVIO_SQL AND m.nodo_id = 1 AND m.seq IN (900001, 900002) ORDER BY m.seq, v.id_variable;"
  FILAS_P1="$(sql_valor "SELECT COUNT(*) FROM mediciones WHERE id_envio = $ENVIO_SQL AND nodo_id = 1 AND seq IN (900001, 900002);")"
  chequeo "P1 filas en mediciones" "6" "$FILAS_P1"
  chequeo "P1 sensores correctos (DHT11/DHT22 temp/hum, divisor n1 bat)" "6" "$(sql_valor "
    SELECT COUNT(*) FROM mediciones m JOIN variables v ON v.id_variable = m.id_variable JOIN sensores s ON s.id_sensor = m.id_sensor
    WHERE m.id_envio = $ENVIO_SQL AND m.nodo_id = 1 AND m.seq IN (900001, 900002)
      AND s.nodo_id = 1 AND ((v.nombre IN ('temp','hum') AND s.modelo IN ('DHT11','DHT22')) OR (v.nombre = 'bat' AND s.modelo = 'Divisor A0'));")"
  chequeo "P1 ts_nodo en UTC (seq 900001 = 2026-11-26 20:00:00.000)" "2026-11-26 20:00:00.000" "$(sql_valor "
    SELECT ts_nodo FROM mediciones WHERE id_envio = $ENVIO_SQL AND nodo_id = 1 AND seq = 900001 LIMIT 1;")"
else
  omitida "P1 SELECT" "sin cliente mysql"
fi

# ------------------------------------------------------------------ 2. reenvío
titulo "Prueba 2: mismo bloque otra vez (reenvío QoS 1)"
http POST /api/telemetria "$DIR_PRUEBAS/bloque_valido.json"
echo "  HTTP $CODIGO  $CUERPO"
chequeo "P2 HTTP" "200" "$CODIGO"
chequeo "P2 insertadas" "0" "$(json "$CUERPO" insertadas)"
chequeo "P2 repetidas" "6" "$(json "$CUERPO" repetidas)"
chequeo "P2 conflictos" "0" "$(json "$CUERPO" conflictos)"
if [ "$CON_MYSQL" = 1 ]; then
  chequeo "P2 COUNT no cambia" "${FILAS_P1:-6}" "$(sql_valor "SELECT COUNT(*) FROM mediciones WHERE id_envio = $ENVIO_SQL AND nodo_id = 1 AND seq IN (900001, 900002);")"
else
  omitida "P2 COUNT" "sin cliente mysql"
fi

# ------------------------------------------------------------------ 2b. conflicto
titulo "Prueba 2b: mismo seq 900001 con otra temp (9.9) -> conflicto"
http POST /api/telemetria "$DIR_PRUEBAS/bloque_conflicto.json"
echo "  HTTP $CODIGO  $CUERPO"
chequeo "P2b HTTP" "200" "$CODIGO"
chequeo "P2b conflictos" "1" "$(json "$CUERPO" conflictos)"
chequeo "P2b insertadas" "0" "$(json "$CUERPO" insertadas)"
echo "  (en el log de la API debe salir: WARNING posible reinicio del nodo nodo_id=1 seq=900001 variable=temp ...)"
if [ "$CON_MYSQL" = 1 ]; then
  sql "SELECT m.seq, v.nombre AS variable, m.valor, m.ts_nodo FROM mediciones m JOIN variables v ON v.id_variable = m.id_variable
       WHERE m.id_envio = $ENVIO_SQL AND m.nodo_id = 1 AND m.seq = 900001 AND v.nombre = 'temp';"
  chequeo "P2b valor guardado sin cambio" "4.6" "$(sql_valor "
    SELECT m.valor FROM mediciones m JOIN variables v ON v.id_variable = m.id_variable
    WHERE m.id_envio = $ENVIO_SQL AND m.nodo_id = 1 AND m.seq = 900001 AND v.nombre = 'temp';")"
else
  omitida "P2b SELECT" "sin cliente mysql"
fi

# ------------------------------------------------------------------ 3. línea inválida
titulo "Prueba 3: 3 líneas, la de seq 900005 con hum=140"
MAX_RECH=0
if [ "$CON_MYSQL" = 1 ]; then
  MAX_RECH="$(sql_valor "SELECT COALESCE(MAX(id_rechazo), 0) FROM registros_rechazados;")"
fi
http POST /api/telemetria "$DIR_PRUEBAS/bloque_invalido.json"
echo "  HTTP $CODIGO  $CUERPO"
chequeo "P3 HTTP" "200" "$CODIGO"
if [ "$RECORRIDA" = 1 ]; then
  chequeo "P3 insertadas (recorrida)" "0" "$(json "$CUERPO" insertadas)"
  chequeo "P3 repetidas (recorrida)" "6" "$(json "$CUERPO" repetidas)"
else
  chequeo "P3 insertadas (2 líneas x 3 variables)" "6" "$(json "$CUERPO" insertadas)"
fi
chequeo "P3 rechazadas" "1" "$(json "$CUERPO" rechazadas)"
if [ "$CON_MYSQL" = 1 ]; then
  sql "SELECT seq, COUNT(*) AS filas FROM mediciones WHERE id_envio = $ENVIO_SQL AND nodo_id = 1
       AND seq BETWEEN 900003 AND 900005 GROUP BY seq ORDER BY seq;"
  chequeo "P3 filas seq 900003-900004" "6" "$(sql_valor "SELECT COUNT(*) FROM mediciones WHERE id_envio = $ENVIO_SQL AND nodo_id = 1 AND seq IN (900003, 900004);")"
  chequeo "P3 filas seq 900005 (rechazada)" "0" "$(sql_valor "SELECT COUNT(*) FROM mediciones WHERE id_envio = $ENVIO_SQL AND nodo_id = 1 AND seq = 900005;")"
  sql "SELECT id_rechazo, nodo_id, topico, motivo, linea, ts_recepcion FROM registros_rechazados
       WHERE id_envio = $ENVIO_SQL AND id_rechazo > $MAX_RECH ORDER BY id_rechazo;"
  chequeo "P3 fila nueva en registros_rechazados (motivo hum=140)" "1" "$(sql_valor "
    SELECT COUNT(*) FROM registros_rechazados WHERE id_envio = $ENVIO_SQL AND id_rechazo > $MAX_RECH AND motivo LIKE '%hum=140%';")"
else
  omitida "P3 SELECT" "sin cliente mysql"
fi

# ------------------------------------------------------------------ 5. seguridad y GET
titulo "Prueba 5: seguridad y consultas"
http POST /api/telemetria "$DIR_PRUEBAS/bloque_valido.json" no
echo "  POST sin X-API-Key -> HTTP $CODIGO  $CUERPO"
chequeo "P5 POST sin X-API-Key" "401" "$CODIGO"
http GET /docs "" no
chequeo "P5 GET /docs" "200" "$CODIGO"
http GET /api/health "" no
chequeo "P5 GET /api/health" "200" "$CODIGO"
http GET /api/nodos/ultima "" no
echo "  GET /api/nodos/ultima -> HTTP $CODIGO"
echo "$CUERPO" | "${PY[@]}" -m json.tool 2>/dev/null || echo "$CUERPO"
chequeo "P5 GET /api/nodos/ultima" "200" "$CODIGO"
chequeo "P5 /api/nodos/ultima llaves" "todas" "$(llaves "$CUERPO" "" envio lecturas)"
http GET "/api/mediciones?nodo_id=1&limite=10" "" no
echo "  GET /api/mediciones?nodo_id=1&limite=10 -> HTTP $CODIGO (total=$(json "$CUERPO" total))"
echo "$CUERPO" | "${PY[@]}" -m json.tool 2>/dev/null || echo "$CUERPO"
chequeo "P5 GET /api/mediciones?nodo_id=1" "200" "$CODIGO"
chequeo "P5 la más reciente de nodo 1 es del envío de pruebas" "ENV-PRUEBAS" "$(json "$CUERPO" envio)"
chequeo "P5 /api/mediciones llaves" "todas" "$(llaves "$CUERPO" "" envio total mediciones)"
chequeo "P5 /api/mediciones en orden ascendente (ts_nodo)" "si" "$(ascendente "$CUERPO")"

# Endpoints del dashboard: 200 y las llaves esperadas (mismas que en correr_pruebas.ps1)
http GET /api/nodos/estado "" no
echo "  GET /api/nodos/estado -> HTTP $CODIGO"
echo "$CUERPO" | "${PY[@]}" -m json.tool 2>/dev/null || echo "$CUERPO"
chequeo "P5 GET /api/nodos/estado" "200" "$CODIGO"
chequeo "P5 /api/nodos/estado llaves" "todas" "$(llaves "$CUERPO" "" envio hora_utc en_linea_seg nodos)"
chequeo "P5 /api/nodos/estado llaves de cada nodo" "todas" "$(llaves "$CUERPO" nodos.0 nodo_id nombre ultimo_estado ultimo_mensaje segundos_desde bat en_linea sin_comunicacion)"
for ruta in "/api/series?variable=temp&intervalo=minuto" "/api/estados?limite=5" "/api/alarmas?limite=5" "/api/resumen"; do
  http GET "$ruta" "" no
  echo "  GET $ruta -> HTTP $CODIGO"
  echo "$CUERPO" | "${PY[@]}" -m json.tool 2>/dev/null || echo "$CUERPO"
  chequeo "P5 GET $ruta" "200" "$CODIGO"
  case "$ruta" in
    /api/series*)  chequeo "P5 $ruta llaves" "todas" "$(llaves "$CUERPO" "" envio variable unidad intervalo desde hasta series)" ;;
    /api/estados*) chequeo "P5 $ruta llaves" "todas" "$(llaves "$CUERPO" "" envio total estados)" ;;
    /api/alarmas*) chequeo "P5 $ruta llaves" "todas" "$(llaves "$CUERPO" "" envio total alarmas)" ;;
    /api/resumen*) chequeo "P5 $ruta llaves" "todas" "$(llaves "$CUERPO" "" envio hora_utc desde_24h nodos_total nodos_en_linea temp_fuera_rango_24h alarmas_24h ultima_temp)" ;;
  esac
done

# ------------------------------------------------------------------ resumen
titulo "Resumen"
for r in "${RESUMEN[@]}"; do echo "  $r"; done
echo
echo "  PASAN: $PASAN   FALLAN: $FALLAN   OMITIDAS: $OMITIDAS"
[ "$RECORRIDA" = 1 ] && echo "  (corrida repetida: había datos de prueba previos; ver AVISO arriba)"
echo "  Salida guardada en: $SALIDA"
echo
echo "  Al terminar TODAS las pruebas: cambiar ENVIO_ID=ENV-2026-001 en api/.env y reiniciar la API."
[ "$FALLAN" = 0 ]

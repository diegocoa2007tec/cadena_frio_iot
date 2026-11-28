#!/usr/bin/env bash
# =====================================================================
# iniciar_en_segundo_plano.sh  Plan B sin sudo (Linux): deja corriendo
# la API y el suscriptor en segundo plano aunque cierres la sesión.
# NO arrancan solos si se reinicia el servidor (para eso, systemd:
# instalar_servicios_linux.sh).
#
#   bash iniciar_en_segundo_plano.sh            arranca los dos
#   bash iniciar_en_segundo_plano.sh estado     dice si están vivos
#   bash iniciar_en_segundo_plano.sh detener    los detiene
#
# Salida: api/api_salida.log y suscriptor/suscriptor_salida.log
# (el suscriptor además escribe suscriptor/suscriptor.log).
# PIDs:   api/api.pid y suscriptor/suscriptor.pid
# =====================================================================
set -euo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MODO="${1:-iniciar}"

# nombre  script  log  pid  texto_que_debe_tener_el_proceso
SERVICIOS=(
  "api|$RAIZ/api/iniciar_api.sh|$RAIZ/api/api_salida.log|$RAIZ/api/api.pid|uvicorn"
  "suscriptor|$RAIZ/suscriptor/iniciar_suscriptor.sh|$RAIZ/suscriptor/suscriptor_salida.log|$RAIZ/suscriptor/suscriptor.pid|suscriptor"
)

vivo() { # pid patron -> 0 si el proceso existe y es nuestro
  local pid="$1" patron="$2" cmd
  [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null || return 1
  cmd="$(ps -p "$pid" -o args= 2>/dev/null || true)"
  case "$cmd" in *"$patron"*|*iniciar_*) return 0 ;; *) return 1 ;; esac
}

leer_pid() { [ -f "$1" ] && tr -dc '0-9' < "$1" || true; }

iniciar() {
  local nombre="$1" script="$2" log="$3" pidf="$4" patron="$5" pid
  pid="$(leer_pid "$pidf")"
  if vivo "$pid" "$patron"; then
    echo "$nombre ya estaba corriendo (PID $pid)"; return 0
  fi
  if [ ! -f "$(dirname "$script")/.env" ]; then
    echo "ERROR: falta $(dirname "$script")/.env (paso 3 de DESPLIEGUE_SERVIDOR.md)" >&2; return 1
  fi
  echo "== $(date -u +%Y-%m-%dT%H:%M:%SZ) arranque en segundo plano" >> "$log"
  if command -v setsid >/dev/null; then
    PYTHONUNBUFFERED=1 nohup setsid bash "$script" >> "$log" 2>&1 < /dev/null &
  else
    PYTHONUNBUFFERED=1 nohup bash "$script" >> "$log" 2>&1 < /dev/null &
  fi
  pid=$!
  echo "$pid" > "$pidf"
  sleep 4
  if vivo "$pid" "$patron"; then
    echo "$nombre arrancó (PID $pid). Salida: $log"
  else
    echo "ERROR: $nombre se detuvo al arrancar. Últimas líneas de $log:" >&2
    tail -n 15 "$log" >&2
    rm -f "$pidf"
    return 1
  fi
}

detener() {
  local nombre="$1" pidf="$4" patron="$5" pid i
  pid="$(leer_pid "$pidf")"
  if ! vivo "$pid" "$patron"; then
    echo "$nombre no estaba corriendo"; rm -f "$pidf"; return 0
  fi
  # con setsid el proceso encabeza su propio grupo: se manda la señal al grupo
  kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
  for i in 1 2 3 4 5 6 7 8 9 10; do
    vivo "$pid" "$patron" || break
    sleep 1
  done
  if vivo "$pid" "$patron"; then
    kill -KILL -- "-$pid" 2>/dev/null || kill -KILL "$pid" 2>/dev/null || true
  fi
  rm -f "$pidf"
  echo "$nombre detenido (PID $pid)"
}

estado() {
  local nombre="$1" pidf="$4" patron="$5" pid
  pid="$(leer_pid "$pidf")"
  if vivo "$pid" "$patron"; then echo "$nombre: corriendo (PID $pid)"; else echo "$nombre: detenido"; fi
}

case "$MODO" in
  iniciar|detener|estado) ;;
  *) echo "Uso: bash $0 [iniciar|estado|detener]" >&2; exit 2 ;;
esac

ERRORES=0
for s in "${SERVICIOS[@]}"; do
  IFS='|' read -r nombre script log pidf patron <<< "$s"
  "$MODO" "$nombre" "$script" "$log" "$pidf" "$patron" || ERRORES=1
  # la API primero: el suscriptor la necesita
  if [ "$MODO" = iniciar ] && [ "$nombre" = api ]; then sleep 2; fi
done

if [ "$MODO" = iniciar ] && [ "$ERRORES" = 0 ]; then
  echo
  echo "Prueba:  curl http://127.0.0.1:8000/api/health"
  echo "Logs:    tail -f $RAIZ/api/api_salida.log      tail -f $RAIZ/suscriptor/suscriptor.log"
  echo "Detener: bash $RAIZ/iniciar_en_segundo_plano.sh detener"
fi
exit "$ERRORES"

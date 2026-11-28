#!/usr/bin/env bash
# Prueba 4: nodo simulado -> broker publico -> suscriptor -> API -> base de datos.
# Publica un bloque NDJSON de 2 lineas del nodo 1 (QoS 1) DOS veces y verifica,
# solo por la API (GET /api/mediciones), que los seq aparecen.
# La segunda publicacion debe salir como "repetidas" en suscriptor/suscriptor.log.
#
# Lee TOPIC_PREFIX, API_URL, MQTT_HOST y MQTT_PORT de suscriptor/.env.
# Si se repite la prueba en el mismo envio, cambia SEQ_BASE (p. ej. SEQ_BASE=900200),
# porque el mismo seq con otro timestamp cuenta como conflicto y no se guarda.
set -euo pipefail
RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$RAIZ/suscriptor/.env"
LOG_FILE="$RAIZ/suscriptor/suscriptor.log"
[ -f "$ENV_FILE" ] || { echo "Falta $ENV_FILE"; exit 1; }

leer_env() {  # lee KEY=valor sin ejecutar el archivo (no usa source)
  grep -E "^[[:space:]]*$1=" "$ENV_FILE" | tail -n1 | cut -d= -f2- \
    | sed -e 's/[[:space:]]*$//' -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/" || true
}
TOPIC_PREFIX="$(leer_env TOPIC_PREFIX)"; TOPIC_PREFIX="${TOPIC_PREFIX%/}"
API_URL="$(leer_env API_URL)"; API_URL="${API_URL%/}"
MQTT_HOST="$(leer_env MQTT_HOST)"; MQTT_HOST="${MQTT_HOST:-broker.hivemq.com}"
MQTT_PORT="$(leer_env MQTT_PORT)"; MQTT_PORT="${MQTT_PORT:-1883}"
[ -n "$TOPIC_PREFIX" ] && [ -n "$API_URL" ] || { echo "TOPIC_PREFIX o API_URL vacios en $ENV_FILE"; exit 1; }

SEQ_BASE="${SEQ_BASE:-900100}"
S1="$SEQ_BASE"; S2=$((SEQ_BASE + 1))
TOPICO="$TOPIC_PREFIX/nodo_1/telemetria"
T1="$(date -u -v-5S +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -d '-5 seconds' +%Y-%m-%dT%H:%M:%SZ)"
T2="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
PAYLOAD="{\"nodo_id\":1,\"seq\":$S1,\"timestamp\":\"$T1\",\"sync\":true,\"temp\":4.6,\"hum\":58.2,\"bat\":3.91}
{\"nodo_id\":1,\"seq\":$S2,\"timestamp\":\"$T2\",\"sync\":true,\"temp\":4.7,\"hum\":58.0,\"bat\":3.91}"

echo "Broker : $MQTT_HOST:$MQTT_PORT (sin usuario)"
echo "Topico : $TOPICO"
echo "API    : $API_URL"
echo "Payload (2 lineas, se manda igual las dos veces):"
echo "$PAYLOAD"
echo

if command -v mosquitto_pub >/dev/null; then
  for i in 1 2; do
    echo "== Publicacion $i (QoS 1)"
    mosquitto_pub -h "$MQTT_HOST" -p "$MQTT_PORT" -q 1 -t "$TOPICO" -m "$PAYLOAD"
    sleep 5
  done
else
  echo "No esta instalado mosquitto_pub. Para instalarlo:"
  echo "  Linux (Debian/Ubuntu): sudo apt install mosquitto-clients"
  echo "  macOS:                 brew install mosquitto"
  echo
  echo "O publicalo a mano DOS veces en https://www.hivemq.com/demos/websocket-client/"
  echo "  (Connect con host broker.hivemq.com; Publish con QoS 1)"
  echo "  Topic:   $TOPICO"
  echo "  Message: (las 2 lineas de arriba, tal cual)"
  if [ -t 0 ]; then
    read -r -p "Cuando lo hayas publicado dos veces, presiona Enter para verificar... " _
  else
    exit 2
  fi
fi

echo "== Verificando por la API: GET $API_URL/api/mediciones?nodo_id=1&limite=10"
ok=0
for intento in 1 2 3 4 5 6; do
  RESP="$(curl -sS --max-time 10 "$API_URL/api/mediciones?nodo_id=1&limite=10" || true)"
  if echo "$RESP" | grep -Eq "\"seq\"[[:space:]]*:[[:space:]]*$S1([^0-9]|$)" \
     && echo "$RESP" | grep -Eq "\"seq\"[[:space:]]*:[[:space:]]*$S2([^0-9]|$)"; then
    ok=1; break
  fi
  sleep 3
done
echo "$RESP"
echo
if [ "$ok" = 1 ]; then
  echo "OK: los seq $S1 y $S2 aparecen en /api/mediciones"
else
  echo "FALLO: no aparecen los seq $S1 y $S2 en /api/mediciones (revisa suscriptor.log y la API)"
fi

if [ -f "$LOG_FILE" ]; then
  echo
  echo "== Lineas de suscriptor.log para seq=$S1-$S2 (la 2a debe decir repetidas>0, insertadas 0):"
  grep -E "seq=$S1.*$S2" "$LOG_FILE" | tail -n 4 || echo "(sin lineas: el suscriptor corre en otra maquina?)"
else
  echo "(No hay $LOG_FILE en esta maquina; revisa el log en el servidor donde corre el suscriptor.)"
fi
[ "$ok" = 1 ]

// Copia este archivo como config.h y llena los valores reales.
// config.h NO se sube al repositorio (.gitignore).
#pragma once

#define NODO_ID 1                 // 1 a 5: define sensores, tópico y client_id
#define WIFI_SSID "TU_RED"
#define WIFI_PASS "TU_CONTRASENA"
#define MQTT_HOST "broker.hivemq.com"
#define MQTT_PORT 1883
// Sin "/" al final. Lo anterior a la primera "/" se usa como prefijo del client_id.
#define TOPIC_PREFIX "thermaguard-XXXX/cadenafrio/v1/contenedor_01"
#define INTERVALO_MS 10000
#define USAR_BATERIA 0            // 1 = leer batería en A0 y mandar "bat"

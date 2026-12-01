// config.h del nodo 5 (actuadores).
#pragma once

#define NODO_ID        5             // no cambiar
#define WIFI_SSID      "Tec-IoT"
#define WIFI_PASS      "CAMBIAR"
#define INTERVALO_MS   10000         // mismo intervalo que los nodos sensores

// 4 buzzers activos de 5 V (cada pin mueve un transistor o MOSFET).
// D1, D2, D5 y D6 son seguros al arrancar el ESP8266.
#define PINES_BUZZER   {D1, D2, D5, D6}
#define BUZZER_NIVEL_ENCENDIDO HIGH  // LOW si la etapa de conmutación enciende con LOW

#define DURACION_MS    5000          // cuánto suenan las alarmas que no son de orientación

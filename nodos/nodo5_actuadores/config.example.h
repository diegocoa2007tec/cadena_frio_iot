// config.h del nodo 5 (actuadores).
#pragma once

#define NODO_ID        5             // no cambiar
#define WIFI_SSID      "Tec-IoT"
#define WIFI_PASS      "CAMBIAR"
#define INTERVALO_MS   10000         // mismo intervalo que los nodos sensores

// Cada pin mueve un transistor o MOSFET (D5 y D6 son seguros al arrancar el ESP8266).
// Si algún día se cablean en pines separados, se ponen todos: {D1, D2, D5, D7}.
#define PINES_BUZZER   {D5}               // los 4 buzzers activos de 5 V, en paralelo
#define BUZZER_NIVEL_ENCENDIDO HIGH       // LOW si la etapa de conmutación enciende con LOW
#define PINES_LED      {D6}               // los 3 LEDs de alta potencia (siguen a los buzzers)
#define LED_NIVEL_ENCENDIDO HIGH

#define DURACION_MS    5000          // cuánto suena la alarma de temperatura

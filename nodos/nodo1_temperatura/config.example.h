// Copiar este archivo como config.h en la misma carpeta y poner la contraseña real.
// config.h no se sube al repo (está en .gitignore).
// config del nodo 1 (termómetro principal, siempre despierto).
#pragma once

#define NODO_ID        1
#define WIFI_SSID      "Tec-IoT"
#define WIFI_PASS      "CAMBIAR"
#define INTERVALO_MS   10000         // igual en los nodos 2 y 5

#define DHTPIN         D5
#define DHTTYPE        DHT11

// MAC del nodo 5 (actuadores).
#define MAC_ACTUADORES { 0x24, 0xD7, 0xEB, 0xFB, 0x6A, 0x2A }

// MAC del nodo 2 (respaldo).
#define MAC_RESPALDO   { 0x08, 0x3A, 0x8D, 0xD3, 0x8E, 0x3F }

// Batería: 1 cuando el divisor de 100 kΩ ya esté conectado a A0; 0 = no mandar batería.
// BAT_FACTOR = voltaje medido con multímetro / (raw / 1023). Empieza en 4.2 y calibra.
#define BAT_CONECTADA  0
#define BAT_FACTOR     4.2f

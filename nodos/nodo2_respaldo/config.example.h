// Copiar este archivo como config.h en la misma carpeta y poner la contraseña real.
// config.h no se sube al repo (está en .gitignore).
// config del nodo 2 (termómetro de respaldo, deep sleep).
#pragma once

#define NODO_ID        2
#define NODO_VIGILADO  1
#define WIFI_SSID      "Tec-IoT"
#define WIFI_PASS      "CAMBIAR"
#define INTERVALO_MS   10000         // igual que el nodo 1

#define DHTPIN         D5
#define DHTTYPE        DHT11

// MAC del nodo 5 (actuadores): el respaldo le manda un latido cada vez que despierta.
#define MAC_ACTUADORES { 0x24, 0xD7, 0xEB, 0xFB, 0x6A, 0x2A }

// Batería: 100 kΩ del positivo de la pila a A0 (y 100 nF de A0 a GND).
// BAT_FACTOR = voltaje medido con multímetro / (raw / 1023). Empieza en 4.2 y calibra.
#define BAT_FACTOR     4.2f

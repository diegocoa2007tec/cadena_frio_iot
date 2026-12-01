// Copiar este archivo como config.h en la misma carpeta y poner la contraseña real.
// config.h no se sube al repo (está en .gitignore).
// config del nodo 4 (acelerómetro).
#pragma once

#define NODO_ID        4
#define WIFI_SSID      "Tec-IoT"
#define WIFI_PASS      "CAMBIAR"
#define INTERVALO_MS   10000

// MAC del nodo 5 (actuadores).
#define MAC_ACTUADORES { 0x24, 0xD7, 0xEB, 0xFB, 0x6A, 0x2A }

// Solo el nodo 1 tiene respaldo: aquí va en ceros.
#define MAC_RESPALDO   { 0x00, 0x00, 0x00, 0x00, 0x00, 0x00 }

// 1 = manda valores inventados para probar la red sin sensores conectados.
#define SIMULAR        0

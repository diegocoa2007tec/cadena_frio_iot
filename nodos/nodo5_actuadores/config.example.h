// Copiar este archivo como config.h en la misma carpeta y poner la contraseña real.
// config.h no se sube al repo (está en .gitignore).
// config del nodo 5 (actuadores).
#pragma once

#define NODO_ID        5             // no cambiar
#define WIFI_SSID      "Tec-IoT"
#define WIFI_PASS      "CAMBIAR"     // contraseña de Tec-IoT
#define INTERVALO_MS   10000         // igual que en los nodos 1 y 2

#define PIN_BUZZER     D5            // base del 2N2222A (por la resistencia de 1k): 4 buzzers
#define PIN_LEDS       D6            // 3 LEDs en paralelo, cada uno con su resistencia
#define DURACION_MS    5000          // cuánto suena cada alerta

// Nodos que existen en este montaje. Índice = número de nodo (el 0 no se usa).
// Los nodos en 0 no generan alerta de "sin_comunicacion" en los buzzers.
#define NODOS_PRESENTES { 0, 1, 1, 1, 1, 1 }

// Lectura del riel de 5 V (solo para ver por Serial): 180 kΩ de los 5 V a A0
// y 100 nF de A0 a GND. FACTOR_5V = voltaje medido / (raw / 1023). Empieza en 5.0.
#define FACTOR_5V      5.0f

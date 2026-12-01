// config.h del nodo 1 (termómetro principal, siempre despierto).
#pragma once

#define NODO_ID        1
#define WIFI_SSID      "Tec-IoT"
#define WIFI_PASS      "contraseña"     // contraseña de Tec-IoT
#define INTERVALO_MS   10000         // igual en los nodos 2 y 5 (luego 60000)

#define DHTPIN         D5            // el pin donde está el DATA del DHT11
#define DHTTYPE        DHT11

// MAC del nodo 5 (actuadores). La imprime el nodo 5 por Serial al arrancar.
#define MAC_ACTUADORES { "MACADRESS"}

// MAC del nodo 2 (respaldo). La imprime el nodo 2 por Serial en su primer arranque.
#define MAC_RESPALDO   {  "MACADDRESS"}

// Batería: 100 kΩ del positivo de la pila a A0 (y 100 nF de A0 a GND).
// BAT_FACTOR = voltaje medido con multímetro / (raw / 1023). Empieza en 4.2 y calibra.
#define BAT_FACTOR     4.2f

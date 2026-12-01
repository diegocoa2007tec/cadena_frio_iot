# Código de los nodos

Cada carpeta es un sketch de Arduino (la carpeta se llama igual que su .ino).

| Carpeta | Nodo | Placa |
|---|---|---|
| nodo1_temperatura | 1, termómetro principal (DHT11), siempre despierto | NodeMCU ESP8266 |
| nodo2_respaldo | 2, termómetro de respaldo (DHT11), deep sleep con D0 a RST | NodeMCU ESP8266 |
| nodo3_luz | 3, sensor de luz (LDR) | NodeMCU ESP8266 |
| nodo4_acelerometro | 4, acelerómetro GY-61 (ADXL335) con MUX | NodeMCU ESP8266 |
| nodo5_actuadores | 5, buzzers y LEDs | NodeMCU ESP8266 |

Todos usan la biblioteca ThermaGuard (`ThermaGuard.zip` en la raíz del repo), que se encarga de Wi-Fi, MQTT y ESP-NOW.

Para subir un nodo:

1. Instalar la biblioteca: Sketch > Include Library > Add .ZIP Library > `ThermaGuard.zip`.
2. Copiar `config.example.h` como `config.h` en la misma carpeta y poner la contraseña real de Tec-IoT. `config.h` no se sube al repo.
3. Abrir el `.ino`, elegir la placa NodeMCU 1.0 (ESP-12E) y subir.

ESP-NOW usa el canal 6, el mismo de Tec-IoT. Al conectarse, cada nodo imprime por Serial "Wi-Fi conectado, canal X"; si no dice 6, el nodo 2 no va a escuchar al nodo 1.

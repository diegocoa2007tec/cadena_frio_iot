> **OBSOLETO.** Este firmware ya no se usa. Según el contrato de comunicación v3 (sección 9), los nodos usan la **biblioteca ThermaGuard**, que publica en los mismos tópicos y con el mismo formato que espera el servidor (ver la sección 7 del `README.md` principal). Esta carpeta se conserva solo como referencia; no la cargues en los nodos. La distribución de sensores y pines de abajo es la anterior y **no** coincide con la del contrato v3 (sección 3.1 del `README.md` principal).

# Firmware ThermaGuard (NodeMCU ESP8266)

Un solo sketch (`thermaguard_nodo/`) para los nodos 1 a 5. `NODO_ID` en `config.h` elige sensores, tópico y client_id.

## Preparar Arduino IDE (macOS)

1. Arduino IDE > Settings > Additional boards manager URLs:
   `https://arduino.esp8266.com/stable/package_esp8266com_index.json`
2. Boards Manager: instalar **esp8266 by ESP8266 Community** (probado con 3.1.2).
3. Tools > Board: **NodeMCU 1.0 (ESP-12E Module)**. Upload speed 115200, si 921600 falla.
4. Librerías:
   - **ArduinoJson** (Benoit Blanchon, v7): desde el gestor de librerías.
   - **DHT sensor library** (Adafruit) + **Adafruit Unified Sensor**: desde el gestor (nodo 1).
   - **ESP Async TCP** (v2.0.0): gestor o ZIP de https://github.com/me-no-dev/ESPAsyncTCP
   - **AsyncMqttClient** (Marvin Roger, 0.9.0): ZIP de https://github.com/marvinroger/async-mqtt-client (Sketch > Include Library > Add .ZIP Library).
   - LittleFS, Wire, Ticker y ESP8266WiFi ya vienen con el core del ESP8266. El MPU6050 se lee por I2C con Wire, sin librería aparte. Para el HC-SR04P, el reed, el LDR y el PIR tampoco hace falta ninguna.
5. Copiar `config.example.h` a `config.h` y llenar los valores. `config.h` está en `.gitignore`.

## Pines

| Nodo | Sensor | Pines | Actuador |
|---|---|---|---|
| 1 | DHT22 | datos D3 (GPIO0) | LED D7 (GPIO13) |
| 2 | MPU6050 | SCL D1, SDA D2 | LED D7 |
| 3 | reed + LDR digital | reed D5 (pull-up interno, al otro lado GND), LDR DO D6 | buzzer activo D7 |
| 4 | HC-SR04P | trig D5, echo D6 | LED D7 |
| 5 | PIR AM312 | D5 | LED D7 |
| todos | batería (opcional) | A0 | — |

D7 no interviene en el arranque y no es GPIO16. El LED va con una resistencia de 220 Ω a GND. El buzzer tiene que ser activo (suena con HIGH). Si es pasivo, hay que cambiar a `tone()`.
Batería: A0 del NodeMCU mide hasta 3.2 V. Para una LiPo (4.2 V) se pone una resistencia de 100 kΩ en serie (`BAT_VMAX 4.2`).
Nodo 3: si tu módulo LDR da HIGH con luz, cambia `LDR_ACTIVO_BAJO` a 0.

## Qué hace

- Al arrancar monta LittleFS, lee `/seq.txt`, le suma 100 y lo guarda. Después conecta el Wi-Fi, sincroniza con NTP (pool.ntp.org, en UTC) y conecta a MQTT.
- Cada `INTERVALO_MS` toma una lectura y publica una línea JSON con QoS 1 en `TOPIC_PREFIX/nodo_N/telemetria`. Cada 10 lecturas guarda el `seq`.
- Si hay alarma, el actuador se queda encendido 10 s.
- Si se cae el Wi-Fi o el broker, reconecta solo. Mientras no hay conexión, las lecturas se pierden (ver pendientes).
- Si una variable sale del rango que acepta la API, no se manda. Si no queda ninguna variable, no se publica esa lectura.

## Pendiente para la entrega final

- Deep sleep entre lecturas.
- Guardar bloques en LittleFS cuando no hay red y mandarlos al reconectar.
- Espera creciente (backoff) en las reconexiones.
- Publicar en los tópicos `alarma` y `estado`.
- LWT (last will) para avisar cuando un nodo se desconecta.
- Corrección del reloj de las lecturas tomadas con `sync:false`.

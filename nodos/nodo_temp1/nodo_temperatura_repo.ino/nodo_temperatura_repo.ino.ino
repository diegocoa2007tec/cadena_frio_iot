// Nodo temperatura respaldo (DHT11).
// Duerme en deep sleep y despierta poco antes de cada latido del nodo temperatura.
// Si ese nodo manda batería baja o falla 3 latidos seguidos, el respaldo toma el
// control: se conecta a Tec-IoT y trabaja como nodo sensor normal (MQTT, alarmas,
// ESP-NOW).
// Cableado: DHT11 VCC->3V3, GND->GND, DATA->DHTPIN. D0 -> RST (obligatorio).
// Batería: 100 kΩ del positivo de la pila a A0, y 100 nF de A0 a GND.
//
// En su primer arranque imprime su MAC: esa va en MAC_RESPALDO del nodo temperatura.
// Para regresarlo a modo espera (por ejemplo, tras cambiar la batería del nodo
// temperatura), quitarle la corriente un momento.

#include <ThermaGuard.h>
#include <DHT.h>
#include "config.h"

TGNodoRespaldo nodo;
DHT dht(DHTPIN, DHTTYPE);

// Voltaje real de la pila: promedio de 16 lecturas del ADC.
float leerBateria() {
  uint32_t suma = 0;
  for (int i = 0; i < 16; i++) {
    suma += analogRead(A0);
    delay(2);
  }
  float raw = suma / 16.0f;
  return raw / 1023.0f * BAT_FACTOR;
}

void leerSensores(TGLectura& l) {
  float t = dht.readTemperature();
  float h = dht.readHumidity();
  if (isnan(t) || isnan(h)) Serial.println("[RESPALDO] Error leyendo el DHT11");
  l.temp = t;
  l.hum  = h;
  l.bat  = leerBateria();
  Serial.printf("[RESPALDO] Bateria: %.2f V\n", l.bat);
}

void setup() {
  Serial.begin(115200);
  delay(100);

  TGConfig cfg;
  cfg.nodoId      = NODO_ID;
  cfg.wifiSsid    = WIFI_SSID;
  cfg.wifiPass    = WIFI_PASS;
  cfg.intervaloMs = INTERVALO_MS;
  uint8_t macAct[6] = MAC_ACTUADORES;
  memcpy(cfg.macActuadores, macAct, 6);

  // En modo espera esto no regresa: escucha al nodo temperatura y vuelve a dormir.
  // Solo sigue de aquí cuando el respaldo ya tomó el control.
  if (nodo.begin(cfg, leerSensores, NODO_VIGILADO, leerBateria)) {
    dht.begin();
    Serial.println("[RESPALDO] Activo, tomó el lugar del nodo temperatura");
  }
}

void loop() {
  nodo.loop();
}

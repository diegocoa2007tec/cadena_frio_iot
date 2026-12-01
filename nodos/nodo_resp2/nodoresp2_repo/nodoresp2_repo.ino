// Nodo 2: termómetro de respaldo (DHT11).
// Duerme en deep sleep y despierta poco antes de cada latido del nodo 1. Si el
// nodo 1 manda batería baja o deja de responder 3 veces, toma el control: se
// conecta a Tec-IoT y trabaja como nodo sensor normal (MQTT, alarmas, ESP-NOW).
// Cableado: DHT11 VCC->3V3, GND->GND, DATA->DHTPIN. D0 -> RST (obligatorio).
//
// En su primer arranque imprime su MAC: esa va en MAC_RESPALDO del nodo 1.
// Para regresarlo a modo espera (por ejemplo, tras cambiar la batería del
// nodo 1), desconectarlo de la corriente o llamar TGNodoRespaldo::reiniciarEspera().

#include <ThermaGuard.h>
#include <DHT.h>
#include "config.h"

TGNodoRespaldo nodo;
DHT dht(DHTPIN, DHTTYPE);

float leerBateria() {
  return NAN;   // luego: leer A0 con divisor de voltaje
}

void leerSensores(TGLectura& l) {
  float t = dht.readTemperature();
  float h = dht.readHumidity();
  if (isnan(t) || isnan(h)) Serial.println("[RESPALDO] Error leyendo el DHT11");
  l.temp = t;
  l.hum  = h;
  l.bat  = leerBateria();
}

void setup() {
  Serial.begin(115200);
  delay(100);

  TGConfig cfg;
  cfg.nodoId      = NODO_ID;
  cfg.wifiSsid    = WIFI_SSID;
  cfg.wifiPass    = WIFI_PASS;
  cfg.intervaloMs = INTERVALO_MS;
  uint8_t mac5[6] = MAC_ACTUADORES;
  memcpy(cfg.macActuadores, mac5, 6);

  // En modo espera esto no regresa: escucha al nodo 1 y vuelve a dormir.
  // Solo sigue de aquí cuando el nodo 2 ya tomó el control.
  if (nodo.begin(cfg, leerSensores, NODO_VIGILADO, leerBateria)) {
    dht.begin();
    Serial.println("[RESPALDO] Activo como nodo 2");
  }
}

void loop() {
  nodo.loop();
}

// Nodo 1: termómetro principal (DHT11). Siempre despierto.
// La biblioteca ThermaGuard manda la telemetría por MQTT y cada latido por ESP-NOW
// al nodo 5 y al nodo 2 (respaldo), con un horario fijo para que el nodo 2 sepa
// cuándo despertar.
// Cableado: DHT11 VCC->3V3, GND->GND, DATA->DHTPIN. NO lleva puente D0-RST.
// Batería: 100 kΩ del positivo de la pila a A0, y 100 nF de A0 a GND.

#include <ThermaGuard.h>
#include <DHT.h>
#include "config.h"

TGNodoSensor nodo;
DHT dht(DHTPIN, DHTTYPE);

// Voltaje real de la pila: promedio de 16 lecturas del ADC.
// Mientras el divisor no esté conectado (BAT_CONECTADA 0) regresa NAN: así no se
// manda una batería falsa y el nodo 2 no toma el control por una lectura basura.
float leerBateria() {
#if BAT_CONECTADA
  uint32_t suma = 0;
  for (int i = 0; i < 16; i++) {
    suma += analogRead(A0);
    delay(2);
  }
  float raw = suma / 16.0f;
  return raw / 1023.0f * BAT_FACTOR;
#else
  return NAN;
#endif
}

void leerSensores(TGLectura& l) {
  float t = dht.readTemperature();
  float h = dht.readHumidity();
  if (isnan(t) || isnan(h)) Serial.println("ERROR DHT: lectura fallida");
  l.temp = t;   // si falló queda NAN y no se manda (la API no recibe un 0 falso)
  l.hum  = h;
  l.bat  = leerBateria();
}

void setup() {
  Serial.begin(115200);
  dht.begin();   // la biblioteca espera al Wi-Fi antes de la primera lectura

  TGConfig cfg;
  cfg.nodoId      = NODO_ID;
  cfg.wifiSsid    = WIFI_SSID;
  cfg.wifiPass    = WIFI_PASS;
  cfg.intervaloMs = INTERVALO_MS;
  uint8_t mac5[6] = MAC_ACTUADORES;
  uint8_t mac2[6] = MAC_RESPALDO;
  memcpy(cfg.macActuadores, mac5, 6);
  memcpy(cfg.macRespaldo, mac2, 6);

  if (!nodo.begin(cfg, leerSensores)) {
    Serial.println("Revisar config.h");
  }
}

void loop() {
  nodo.loop();
}

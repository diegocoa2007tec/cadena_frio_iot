#include <ThermaGuard.h>
#include "config.h"

TGNodoSensor nodo;

// ---- Control de LED por luz ----
const int LED = D1;
const int MUESTRAS = 8;
const float LUZ_ENCENDER = 17;
const float LUZ_APAGAR = 16;

bool ledEncendido = false;
unsigned long ultimoPrint = 0;

float leerLuz() {
  long suma = 0;
  for (int i = 0; i < MUESTRAS; i++) {
    suma += analogRead(A0);
    delayMicroseconds(100);
  }
  return (suma / (float)MUESTRAS) * 100.0 / 1024.0;
}

void actualizarLed() {
  float luz = leerLuz();

  if (!ledEncendido && luz > LUZ_ENCENDER) {
    ledEncendido = true;
  } else if (ledEncendido && luz < LUZ_APAGAR) {
    ledEncendido = false;
  }

  digitalWrite(LED, ledEncendido ? HIGH : LOW);

  if (millis() - ultimoPrint >= 500) {
    ultimoPrint = millis();
    Serial.print("Luz: ");
    Serial.print(luz, 1);
    Serial.print(" %\t");
    Serial.println(ledEncendido ? "LED ON  | Compuertas Abiertas"
                                : "LED OFF | Compuertas Cerradas");
  }
}

// ---- Plantilla ThermaGuard ----
void iniciarSensores() {
  pinMode(LED, OUTPUT);
  digitalWrite(LED, LOW);
  // TODO: inicializar aquí el sensor de temperatura
}

float leerBateria() {
  // A0 ya lo usa el sensor de luz, así que no hay lectura de batería
  return NAN;
}

void leerSensores(TGLectura& l) {
#if SIMULAR
  l.temp = 4.0f + random(-30, 30) / 10.0f;
  l.luz = random(0, 20) == 0 ? 1 : 0;
  l.bat = 3.9f;
#else
  // l.temp = ...;   // TODO: leer el sensor de temperatura (°C)
  l.luz = ledEncendido ? 1 : 0;
  l.bat = leerBateria();
#endif
}

void setup() {
  Serial.begin(115200);
  delay(200);
  iniciarSensores();

  TGConfig cfg;
  cfg.nodoId      = NODO_ID;
  cfg.wifiSsid    = WIFI_SSID;
  cfg.wifiPass    = WIFI_PASS;
  cfg.intervaloMs = INTERVALO_MS;
  uint8_t mac[6] = MAC_ACTUADORES;
  memcpy(cfg.macActuadores, mac, 6);
  uint8_t macResp[6] = MAC_RESPALDO;
  memcpy(cfg.macRespaldo, macResp, 6);

  if (!nodo.begin(cfg, leerSensores)) {
    Serial.println("Revisar config.h");
  }
}

void loop() {
  nodo.loop();
  actualizarLed();
}

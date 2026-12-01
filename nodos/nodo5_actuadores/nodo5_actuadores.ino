// Nodo 5: actuadores (4 buzzers por transistor + 3 LEDs).
// ESP-NOW es la única ruta que dispara los actuadores: la biblioteca recibe las
// alarmas y los latidos de los nodos 1 a 4, detecta nodos que dejan de mandar
// latidos (sin_comunicacion) y deja evidencia por MQTT ("actuando:<tipo>").
//
// Al arrancar imprime su MAC por Serial: esa va en MAC_ACTUADORES del config.h
// de los nodos 1 a 4.
// Alimentación: powerbank de 5 V.
// Voltaje: lee el riel de 5 V por A0 y lo imprime por Serial (cada INTERVALO_MS).
// No se manda al dashboard: la biblioteca solo acepta de 2.5 a 4.3 V como batería.

#include <ThermaGuard.h>
#include "config.h"

TGNodoActuadores nodo;

const bool presente[6] = NODOS_PRESENTES;

uint32_t finAlarma    = 0;     // 0 = sin alarma en curso
uint32_t ritmoMs      = 250;   // medio periodo del parpadeo
uint32_t ultimoCambio = 0;
bool     encendido    = false;
uint32_t ultimoVolt   = 0;

void poner(bool on) {
  digitalWrite(PIN_BUZZER, on ? HIGH : LOW);
  digitalWrite(PIN_LEDS,   on ? HIGH : LOW);
  encendido = on;
}

// Voltaje del riel de 5 V: promedio de 16 lecturas del ADC.
float leerRiel5V() {
  uint32_t suma = 0;
  for (int i = 0; i < 16; i++) {
    suma += analogRead(A0);
    delay(2);
  }
  return (suma / 16.0f) / 1023.0f * FACTOR_5V;
}

// La biblioteca la llama una vez por cada alarma nueva.
void actuar(uint8_t tipo, uint8_t origen, float valor) {
  Serial.printf("ALERTA %s (nodo %u, valor %.2f)\n", tgTextoAlarma(tipo), origen, valor);

  // Los nodos que no existen en este montaje no deben hacer sonar nada.
  if (tipo == TG_AL_SIN_COMUNICACION && origen <= 5 && !presente[origen]) {
    Serial.printf("  (nodo %u no está en este montaje: se ignora)\n", origen);
    return;
  }

  // Ritmo según el tipo de alarma.
  if (tipo == TG_AL_TEMPERATURA)           ritmoMs = 150;   // rápido
  else if (tipo == TG_AL_SIN_COMUNICACION) ritmoMs = 500;   // lento
  else                                     ritmoMs = 250;

  finAlarma    = millis() + DURACION_MS;
  ultimoCambio = millis();
  poner(true);
}

// Alimentado por powerbank: no hay batería que reportar a la biblioteca.
float leerBateria() {
  return NAN;
}

void setup() {
  Serial.begin(115200);
  delay(200);
  pinMode(PIN_BUZZER, OUTPUT);
  pinMode(PIN_LEDS, OUTPUT);
  poner(false);

  // Pitido corto al arrancar para comprobar buzzers y LEDs.
  poner(true);
  delay(300);
  poner(false);

  TGConfig cfg;
  cfg.nodoId      = NODO_ID;
  cfg.wifiSsid    = WIFI_SSID;
  cfg.wifiPass    = WIFI_PASS;
  cfg.intervaloMs = INTERVALO_MS;

  if (!nodo.begin(cfg, actuar, leerBateria)) {
    Serial.println("Revisar config.h");
  }
}

void loop() {
  nodo.loop();

  // Parpadeo sin delay(): buzzers y LEDs juntos mientras dura la alerta.
  if (finAlarma) {
    uint32_t ahora = millis();
    if ((int32_t)(ahora - finAlarma) >= 0) {
      poner(false);
      finAlarma = 0;
    } else if (ahora - ultimoCambio >= ritmoMs) {
      ultimoCambio = ahora;
      poner(!encendido);
    }
  }

  // Voltaje del riel de 5 V por Serial (solo cuando no hay alerta sonando).
  if (!finAlarma && millis() - ultimoVolt >= INTERVALO_MS) {
    ultimoVolt = millis();
    Serial.printf("Riel 5V: %.2f V\n", leerRiel5V());
  }
}

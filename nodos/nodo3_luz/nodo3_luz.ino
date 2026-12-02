// Nodo 3 (luz / apertura) ThermaGuard-IoT — fotosensor en A0
//
// La luz dentro de la caja indica que la tapa está abierta. Se lee cada 50 ms
// (8 muestras promediadas) con histéresis: abre arriba de LUZ_ENCENDER y cierra
// debajo de LUZ_APAGAR. En cuanto cambia (se abre o se cierra) se llama
// nodo.medirAhora(): la biblioteca manda la lectura al instante y
//   - al abrir: alarma "apertura" (código 2) por ESP-NOW al nodo 5 y por MQTT;
//   - al cerrar: el latido avisa al nodo 5 que la alarma terminó y deja de sonar.
// Requiere ThermaGuard 3.4.

#include <ThermaGuard.h>
#include "config.h"

#ifndef SIMULAR
  #define SIMULAR 0
#endif

TGNodoSensor nodo;

// ---- Control de LED por luz ----
const int LED = D1;
const int MUESTRAS = 8;
const float LUZ_ENCENDER = 17;   // % de luz para considerar la caja abierta
const float LUZ_APAGAR = 16;     // % de luz para considerarla cerrada otra vez
const unsigned long PERIODO_LUZ_MS = 50;   // lectura de luz cada 50 ms (no en cada loop:
                                           // leer A0 sin pausa tumba el Wi-Fi del ESP8266)

bool nodoIniciado = false;
bool ledEncendido = false;        // true = hay luz = caja abierta
unsigned long ultimaLecturaLuz = 0;
unsigned long ultimoPrint = 0;
float ultimaLuz = 0;

float leerLuz() {
  long suma = 0;
  for (int i = 0; i < MUESTRAS; i++) {
    suma += analogRead(A0);
    delayMicroseconds(100);
  }
  return (suma / (float)MUESTRAS) * 100.0 / 1024.0;
}

void actualizarLed() {
  if (millis() - ultimaLecturaLuz < PERIODO_LUZ_MS) return;
  ultimaLecturaLuz = millis();

  float luz = leerLuz();
  ultimaLuz = luz;
  bool antes = ledEncendido;

  if (!ledEncendido && luz > LUZ_ENCENDER) {
    ledEncendido = true;
  } else if (ledEncendido && luz < LUZ_APAGAR) {
    ledEncendido = false;
  }

  digitalWrite(LED, ledEncendido ? HIGH : LOW);

  // Se abrió o se cerró: lectura inmediata para que la alarma (o su fin)
  // salga en este momento y no hasta el siguiente ciclo de INTERVALO_MS.
  if (ledEncendido != antes) {
    Serial.printf("[LUZ] %s (luz %.1f %%) -> lectura inmediata\n",
                  ledEncendido ? "Compuertas abiertas" : "Compuertas cerradas", luz);
    if (nodoIniciado) nodo.medirAhora();
  }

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
  l.temp = 22.5f + random(-20, 20) / 10.0f;   // dentro del rango de la demo (20 a 25 °C)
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

  // Estado inicial de la luz antes de la primera lectura de la biblioteca.
  float luz = leerLuz();
  ledEncendido = luz > LUZ_ENCENDER;
  digitalWrite(LED, ledEncendido ? HIGH : LOW);

  nodoIniciado = nodo.begin(cfg, leerSensores);
  if (!nodoIniciado) {
    Serial.println("Revisar config.h");
  }
}

void loop() {
  nodo.loop();
  actualizarLed();
}

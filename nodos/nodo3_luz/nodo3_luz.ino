// Nodo 3 (luz / apertura + batería) ThermaGuard-IoT — LDR + MUX SN74HC4852N en A0
//
// Canal 0 del MUX (S1=0, S0=0 -> Pin 1 / 2Y0): Fotorresistencia (LDR)
// Canal 1 del MUX (S1=0, S0=1 -> Pin 5 / 2Y1): Divisor de voltaje de la batería
// Requiere ThermaGuard 3.4.1 (o 3.4.2) y tu config.h actual.

#include <ThermaGuard.h>
#include "config.h"

#ifndef SIMULAR
  #define SIMULAR 0
#endif

TGNodoSensor nodo;

// ---- Pines de hardware ----
const int LED    = D2;   // D2 según tu protoboard actual (cambia a D1 si lo conectas en D1)
const int MUX_S0 = D7;   // Pin 10 del SN74HC4852N (cable verde)
const int MUX_S1 = D6;   // Pin 9  del SN74HC4852N (cable turquesa)

// ---- Calibración de luz y batería ----
const int MUESTRAS = 8;
const float LUZ_ENCENDER = 9.1f;           // >= 9.1 % de luz para considerar la caja abierta
const float LUZ_APAGAR   = 9.0f;           // < 9.0 % de luz para considerarla cerrada otra vez
const unsigned long PERIODO_LUZ_MS = 50;   // lectura de luz cada 50 ms
// Antirrebote: entre 9.0 y 9.1 % hay apenas ~1 cuenta del ADC, así que el ruido
// de la LDR cerca del umbral cambiaba de estado varias veces por segundo (ráfagas
// de alarmas de apertura en el tablero). El cambio solo cuenta si la luz se queda
// del otro lado del umbral este tiempo seguido.
const unsigned long TIEMPO_CONFIRMAR_ABIERTA_MS = 200;
const unsigned long TIEMPO_CONFIRMAR_CERRADA_MS = 1000;

const float FACTOR_DIVISOR   = 2.0f;       // Dos resistencias iguales (10 kΩ / 10 kΩ)
const float VOLTAJE_MIN_BAT  = 2.20f;      // Debajo de 2.2 V = switch OFF o solo USB (reporta NAN)

bool nodoIniciado = false;
bool ledEncendido = false;                 // true = hay luz = caja abierta
unsigned long ultimaLecturaLuz = 0;
unsigned long inicioCambioLuz = 0;         // 0 = no hay cambio pendiente
unsigned long ultimoPrint = 0;
float ultimaLuz = 0;
float ultimoVoltajeBat = NAN;

void seleccionarCanalMux(uint8_t s1, uint8_t s0) {
  digitalWrite(MUX_S1, s1);
  digitalWrite(MUX_S0, s0);
  delay(2);
  analogRead(A0);          // Descarta lectura residual al conmutar el MUX
  delayMicroseconds(200);
}

float leerLuz() {
  seleccionarCanalMux(LOW, LOW);           // Canal 0: S1=0, S0=0 (LDR)
  long suma = 0;
  for (int i = 0; i < MUESTRAS; i++) {
    suma += analogRead(A0);
    delayMicroseconds(100);
  }
  return (suma / (float)MUESTRAS) * 100.0f / 1024.0f;
}

float leerBateria() {
  seleccionarCanalMux(LOW, HIGH);          // Canal 1: S1=0, S0=1 (Divisor de pila)
  long suma = 0;
  for (int i = 0; i < MUESTRAS; i++) {
    suma += analogRead(A0);
    delayMicroseconds(100);
  }
  seleccionarCanalMux(LOW, LOW);           // Regresa al Canal 0 (LDR)

  float voltajeA0 = (suma / (float)MUESTRAS) * (3.3f / 1023.0f);
  float voltajeBat = voltajeA0 * FACTOR_DIVISOR;

  ultimoVoltajeBat = (voltajeBat < VOLTAJE_MIN_BAT) ? NAN : voltajeBat;
  return ultimoVoltajeBat;
}

void actualizarLed() {
  if (millis() - ultimaLecturaLuz < PERIODO_LUZ_MS) return;
  ultimaLecturaLuz = millis();

  float luz = leerLuz();
  ultimaLuz = luz;
  bool antes = ledEncendido;

  // Histéresis: estado que pide la lectura actual
  bool pide = ledEncendido ? (luz >= LUZ_APAGAR) : (luz >= LUZ_ENCENDER);
  if (pide == ledEncendido) {
    inicioCambioLuz = 0;                   // volvió a su lado: se cancela el cambio
  } else {
    unsigned long ahora = millis();
    if (inicioCambioLuz == 0) inicioCambioLuz = (ahora == 0) ? 1 : ahora;
    unsigned long espera = pide ? TIEMPO_CONFIRMAR_ABIERTA_MS : TIEMPO_CONFIRMAR_CERRADA_MS;
    if (ahora - inicioCambioLuz >= espera) {
      ledEncendido = pide;
      inicioCambioLuz = 0;
    }
  }

  digitalWrite(LED, ledEncendido ? HIGH : LOW);

  // Se abrió o se cerró: lectura inmediata para mandar alarma o fin de alarma
  if (ledEncendido != antes) {
    Serial.printf("[LUZ] %s (luz %.1f %%) -> lectura inmediata\n",
                  ledEncendido ? "Compuertas abiertas" : "Compuertas cerradas", luz);
    if (nodoIniciado) nodo.medirAhora();
  }

  if (millis() - ultimoPrint >= 500) {
    ultimoPrint = millis();
    Serial.print("Luz: ");
    Serial.print(luz, 1);
    Serial.print(" %\tBat: ");
    if (isnan(ultimoVoltajeBat)) {
      Serial.print("N/A");
    } else {
      Serial.print(ultimoVoltajeBat, 2);
      Serial.print(" V");
    }
    Serial.print("\t");
    Serial.println(ledEncendido ? "LED ON  | Compuertas Abiertas"
                                : "LED OFF | Compuertas Cerradas");
  }
}

// ---- Plantilla ThermaGuard ----
void iniciarSensores() {
  pinMode(LED, OUTPUT);
  digitalWrite(LED, LOW);

  pinMode(MUX_S0, OUTPUT);
  pinMode(MUX_S1, OUTPUT);
  seleccionarCanalMux(LOW, LOW);
}

void leerSensores(TGLectura& l) {
#if SIMULAR
  l.temp = 22.5f + random(-20, 20) / 10.0f;
  l.luz = random(0, 20) == 0 ? 1 : 0;
  l.bat = 3.9f;
#else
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

  // Estado inicial de luz y batería antes de la primera lectura de la biblioteca
  float luz = leerLuz();
  ledEncendido = (luz >= LUZ_ENCENDER);
  digitalWrite(LED, ledEncendido ? HIGH : LOW);
  leerBateria();

  nodoIniciado = nodo.begin(cfg, leerSensores);
  if (!nodoIniciado) {
    Serial.println("Revisar config.h");
  }
}

void loop() {
  nodo.loop();
  actualizarLed();
}

// Nodo sensor ThermaGuard-IoT — Acelerómetro GY-61 (ADXL335) + MUX SN74HC4852N + Batería 18650
//
// La biblioteca ThermaGuard se encarga de Wi-Fi, reloj, MQTT, ESP-NOW,
// contadores, formato de mensajes y alarmas, tal como pide el contrato.
//
// Contrato (sección 5):
//   Nodo 4: temp, accel (g), inclinacion (grados), bat
//   (Asegúrate de configurar NODO_ID = 4 en config.h)
//
// Hardware:
//   - NodeMCU ESP8266 + GY-61 (ADXL335) + SN74HC4852N + LED en D2
//   - MUX Canal 0 (S1=0, S0=0): Eje X
//   - MUX Canal 1 (S1=0, S0=1): Eje Y
//   - MUX Canal 2 (S1=1, S0=0): Eje Z
//   - MUX Canal 3 (S1=1, S0=1): Divisor de batería (220 Ω / 220 Ω en Pin 4 / Y3)
//
// Comandos por Monitor Serie (115200 baudios):
//   'c' -> recalibrar GY-61 (mantener plano y quieto)
//   'b' -> imprimir diagnóstico detallado de batería

#include <Arduino.h>
#include <math.h>
#include <ThermaGuard.h>
#include "config.h"

TGNodoSensor nodo;

// ---------------- PINES Y CONSTANTES DE HARDWARE ----------------
const int S0 = D3;
const int S1 = D4;
const int LED_ALERTA = D2;

const int ADC_MAX = 1024;
const float VREF_MV = 3200.0f;
const float SENSITIVITY_MV_G = 330.0f;
const float MV_MIN_VALIDO = 250.0f;
const float MV_MAX_VALIDO = 3050.0f;

// ---------------- BATERÍA 18650 (CANAL 3 DEL MUX) ----------------
const float BAT_R1_OHM = 220.0f;         // Resistencia desde VIN (batería) al nodo compartido
const float BAT_R2_OHM = 220.0f;         // Resistencia desde nodo compartido a GND
const float BAT_FACTOR_DIVISOR = (BAT_R1_OHM + BAT_R2_OHM) / BAT_R2_OHM;  // 2.0
const float BAT_FACTOR_CAL = 1.00f;      // Ajuste fino contra multímetro (ej. 1.02)

const float BAT_MIN_V = 3.00f;           // 0%
const float BAT_MAX_V = 4.20f;           // 100%
const float BAT_UMBRAL_BAJA_V = 3.40f;   // Aviso de batería baja
const float BAT_UMBRAL_CRITICA_V = 3.20f;// Aviso de batería crítica
const float BAT_SIN_VOLTAJE_V = 0.50f;   // Por debajo: switch OFF o divisor desconectado
const unsigned long PERIODO_AVISO_BAT_MS = 15000UL;

// ---------------- ESTADO LOCAL DE SENSORES ----------------
enum EstadoBateria {
  BAT_DESC,
  BAT_SIN_VOLT,
  BAT_CRITICA,
  BAT_BAJA,
  BAT_OK
};

float offX = 1650.0f;
float offY = 1650.0f;
float offZ = 1650.0f;

EstadoBateria estadoBateriaAnterior = BAT_DESC;
unsigned long ultimoAvisoBatMs = 0;

// ---------------- LECTURA DEL MUX Y ACELERÓMETRO ----------------
float leerCanalmV(bool s1, bool s0) {
  digitalWrite(S1, s1 ? HIGH : LOW);
  digitalWrite(S0, s0 ? HIGH : LOW);
  delay(2);
  analogRead(A0);  // Descarta primera lectura tras conmutar el mux
  int adc = analogRead(A0);
  return (static_cast<float>(adc) * VREF_MV) / static_cast<float>(ADC_MAX);
}

bool lecturaEnRango(float x, float y, float z) {
  return (x > MV_MIN_VALIDO && x < MV_MAX_VALIDO &&
          y > MV_MIN_VALIDO && y < MV_MAX_VALIDO &&
          z > MV_MIN_VALIDO && z < MV_MAX_VALIDO);
}

float mVaG(float mV, float offset) {
  return (mV - offset) / SENSITIVITY_MV_G;
}

float calcularInclinacionDeg(float gz, float accelG) {
  if (accelG < 0.1f) return 0.0f;
  float cosTheta = constrain(gz / accelG, -1.0f, 1.0f);
  return acosf(cosTheta) * (180.0f / PI);
}

void calibrarGY61() {
  Serial.println(F("[CAL] Calibrando GY-61 (mantener sensor plano y quieto)..."));
  digitalWrite(LED_ALERTA, LOW);

  float sx = 0.0f, sy = 0.0f, sz = 0.0f;
  const int N = 16;
  for (int i = 0; i < N; i++) {
    sx += leerCanalmV(LOW, LOW);
    sy += leerCanalmV(LOW, HIGH);
    sz += leerCanalmV(HIGH, LOW);
    delay(15);
    yield();
  }

  offX = sx / N;
  offY = sy / N;
  offZ = (sz / N) - SENSITIVITY_MV_G;

  Serial.printf("[CAL] Offsets -> X: %.1f mV | Y: %.1f mV | Z: %.1f mV\n",
                offX, offY, offZ);
}

// ---------------- LECTURA Y DIAGNÓSTICO DE BATERÍA ----------------
float leerBateriaRawmV() {
  digitalWrite(S1, HIGH);
  digitalWrite(S0, HIGH);
  delay(2);
  analogRead(A0);  // Descarta primera lectura tras conmutar el mux

  long suma = 0;
  const int MUESTRAS = 8;
  for (int i = 0; i < MUESTRAS; i++) {
    suma += analogRead(A0);
    delay(1);
  }
  float adcProm = static_cast<float>(suma) / static_cast<float>(MUESTRAS);
  return (adcProm * VREF_MV) / static_cast<float>(ADC_MAX);
}

int calcularPorcentajeBateria(float voltios) {
  if (voltios < BAT_SIN_VOLTAJE_V) return 0;
  float pct = ((voltios - BAT_MIN_V) / (BAT_MAX_V - BAT_MIN_V)) * 100.0f;
  return static_cast<int>(roundf(constrain(pct, 0.0f, 100.0f)));
}

EstadoBateria clasificarBateria(float voltios) {
  if (voltios < BAT_SIN_VOLTAJE_V) return BAT_SIN_VOLT;
  if (voltios <= BAT_UMBRAL_CRITICA_V) return BAT_CRITICA;
  if (voltios <= BAT_UMBRAL_BAJA_V) return BAT_BAJA;
  return BAT_OK;
}

const char *textoEstadoBateria(EstadoBateria est) {
  switch (est) {
    case BAT_SIN_VOLT: return "SIN_BAT";
    case BAT_CRITICA:  return "CRITICA";
    case BAT_BAJA:     return "BAJA";
    case BAT_OK:       return "OK";
    default:           return "DESC";
  }
}

void imprimirDetalleBateria() {
  float mvPin = leerBateriaRawmV();
  float batV = (mvPin / 1000.0f) * BAT_FACTOR_DIVISOR * BAT_FACTOR_CAL;
  int pct = calcularPorcentajeBateria(batV);
  EstadoBateria est = clasificarBateria(batV);

  Serial.println(F("---------- DIAGNOSTICO BATERIA ----------"));
  Serial.println(F("Canal MUX     : Canal 3 (S1=HIGH, S0=HIGH -> Pin 4 / Y3)"));
  Serial.printf("Voltaje en A0 : %.1f mV (%.3f V)\n", mvPin, mvPin / 1000.0f);
  Serial.printf("Voltaje real  : %.2f V (x%.2f)\n", batV, BAT_FACTOR_DIVISOR * BAT_FACTOR_CAL);
  Serial.printf("Carga aprox.  : %d%% | Estado: %s\n", pct, textoEstadoBateria(est));
  Serial.println(F("-----------------------------------------"));
}

void verificarMensajesBateria(float batV, unsigned long ahoraMs) {
  EstadoBateria actual = clasificarBateria(batV);
  int pct = calcularPorcentajeBateria(batV);
  bool cambioEstado = (actual != estadoBateriaAnterior);
  bool repetirAlerta = ((actual == BAT_BAJA || actual == BAT_CRITICA) &&
                        (ahoraMs - ultimoAvisoBatMs >= PERIODO_AVISO_BAT_MS));

  if (!cambioEstado && !repetirAlerta) return;

  estadoBateriaAnterior = actual;
  ultimoAvisoBatMs = ahoraMs;

  switch (actual) {
    case BAT_SIN_VOLT:
      Serial.printf("[BAT] Sin voltaje detectado (%.2f V) -> Switch en OFF o revisa divisor en Pin 4.\n", batV);
      break;
    case BAT_CRITICA:
      Serial.printf("[BAT] ALERTA CRITICA: Bateria en %.2f V (%d%%). Recargar de inmediato.\n", batV, pct);
      break;
    case BAT_BAJA:
      Serial.printf("[BAT] ADVERTENCIA: Bateria baja en %.2f V (%d%%).\n", batV, pct);
      break;
    case BAT_OK:
      Serial.printf("[BAT] Voltaje normal: %.2f V (%d%%).\n", batV, pct);
      break;
    default:
      break;
  }
}

// ---------------- FUNCIONES DE LA PLANTILLA THERMAGUARD ----------------
void iniciarSensores() {
  pinMode(S0, OUTPUT);
  pinMode(S1, OUTPUT);
  pinMode(LED_ALERTA, OUTPUT);
  digitalWrite(LED_ALERTA, LOW);

#if !SIMULAR
  calibrarGY61();
  imprimirDetalleBateria();
#endif
}

float leerBateria() {
  float mvPin = leerBateriaRawmV();
  float batV = (mvPin / 1000.0f) * BAT_FACTOR_DIVISOR * BAT_FACTOR_CAL;

  verificarMensajesBateria(batV, millis());

  // Según la plantilla, regresar NAN si no hay batería conectada
  if (batV < BAT_SIN_VOLTAJE_V) {
    return NAN;
  }
  return batV;
}

void leerSensores(TGLectura& l) {
#if SIMULAR
  l.temp = 4.0f + random(-30, 30) / 10.0f;
  if (NODO_ID == 3) l.luz = random(0, 20) == 0 ? 1 : 0;
  if (NODO_ID == 4) { l.accel = 1.0f + random(0, 10) / 100.0f; l.inclinacion = random(0, 10); }
  l.bat = 3.9f;
#else
  float mvX = leerCanalmV(LOW, LOW);
  float mvY = leerCanalmV(LOW, HIGH);
  float mvZ = leerCanalmV(HIGH, LOW);
  float batV = leerBateria();

  // TODO: si agregas un sensor de temperatura a este nodo, asigna l.temp aquí.
  l.bat = batV;

  if (!lecturaEnRango(mvX, mvY, mvZ)) {
    Serial.printf("[WARN] GY-61 fuera de rango -> X:%.0fmV Y:%.0fmV Z:%.0fmV\n",
                  mvX, mvY, mvZ);
    return;
  }

  float gX = mVaG(mvX, offX);
  float gY = mVaG(mvY, offY);
  float gZ = mVaG(mvZ, offZ);
  float accelG = sqrtf(gX * gX + gY * gY + gZ * gZ);
  float inclinacionDeg = calcularInclinacionDeg(gZ, accelG);

  l.accel = accelG;
  l.inclinacion = inclinacionDeg;

  Serial.printf("[SENS] X:%+.2fg Y:%+.2fg Z:%+.2fg | |a|:%.2fg | incl:%5.1f deg | BAT:%.2fV\n",
                gX, gY, gZ, accelG, inclinacionDeg, isnan(batV) ? 0.0f : batV);
#endif
}

// ---------------- COMANDOS DE PRUEBA POR MONITOR SERIE ----------------
void procesarComandosSerial() {
  while (Serial.available()) {
    char cmd = Serial.read();
    if (cmd == '\n' || cmd == '\r') continue;

    switch (cmd) {
      case 'c':
      case 'C':
        calibrarGY61();
        break;
      case 'b':
      case 'B':
        imprimirDetalleBateria();
        break;
      default:
        Serial.println(F("[CMD] Comandos disponibles: 'c'=calibrar GY-61 | 'b'=diagnostico bateria"));
        break;
    }
  }
}

// ---------------- SETUP Y LOOP ----------------
void setup() {
  Serial.begin(115200);
  delay(200);
  Serial.println(F("\n[INIT] Nodo Sensor ThermaGuard-IoT (GY-61 + Bateria)"));
  Serial.println(F("[CMD] Monitor Serie: 'c'=calibrar | 'b'=bateria"));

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
    Serial.println(F("Revisar config.h"));
  }
}

void loop() {
  nodo.loop();   // Sin delay() largos: la red y los latidos dependen de esto
  procesarComandosSerial();
}
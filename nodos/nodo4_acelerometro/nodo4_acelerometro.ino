// Nodo sensor ThermaGuard-IoT — Acelerómetro GY-61 (ADXL335) + MUX SN74HC4852N + Batería 18650
//
// Contrato (sección 5):
//   Nodo 4: temp, accel (g), inclinacion (grados), bat
//
// Hardware (pines seguros para arranque con batería):
//   - MUX Canal 0 (S1=0, S0=0): Eje X
//   - MUX Canal 1 (S1=0, S0=1): Eje Y
//   - MUX Canal 2 (S1=1, S0=0): Eje Z
//   - MUX Canal 3 (S1=1, S0=1): Divisor de batería (Pin 4 / Y3)
//   - S0 -> D5 | S1 -> D6 | LED_ALERTA -> D2
//
// Comandos por Monitor Serie (115200 baudios):
//   'c' -> recalibrar GY-61 (mantener plano y quieto)
//   'b' -> imprimir diagnóstico detallado de batería
//   'w' -> imprimir estado de red (Wi-Fi, IP, MAC, RSSI y canal)

#include <Arduino.h>
#include <ESP8266WiFi.h>
#include <math.h>
#include <ThermaGuard.h>
#include "config.h"

#ifndef SIMULAR
  #define SIMULAR 0
#endif

#if !defined(NODO_ID) || !defined(WIFI_SSID) || !defined(WIFI_PASS) || \
    !defined(INTERVALO_MS) || !defined(MAC_ACTUADORES) || !defined(MAC_RESPALDO)
  #error "Faltan definiciones en config.h (NODO_ID, WIFI_SSID, WIFI_PASS, INTERVALO_MS, MAC_ACTUADORES, MAC_RESPALDO)"
#endif

TGNodoSensor nodo;

// ---------------- PINES Y CONSTANTES DE HARDWARE ----------------
const int S0 = D5;          // Pin 10 del MUX (antes D3; D5 es seguro al arrancar con pila)
const int S1 = D6;          // Pin 9 del MUX  (antes D4; libera el LED azul integrado)
const int LED_ALERTA = D2;

const float ADC_MAX = 1023.0f;
const float VREF_MV = 3200.0f;
const float SENSITIVITY_MV_G = 330.0f;
const float MV_MIN_VALIDO = 50.0f;      // Permite picos negativos de impacto sin descartarlos
const float MV_MAX_VALIDO = 3150.0f;

// Umbrales para LED_ALERTA local
const float ALERTA_INCLINACION_DEG = 30.0f;
const float ALERTA_ACCEL_DELTA_G   = 0.50f;
const unsigned long DURACION_LED_MOV_MS = 1500UL;

// ---------------- RECALIBRACIÓN AUTOMÁTICA EN REPOSO ----------------
#ifndef PERIODO_RECALIBRACION_MS
  #define PERIODO_RECALIBRACION_MS 30000UL   // Recalibra cada 30 s si está plano y quieto
#endif
#ifndef TIEMPO_ESTABLE_RECAL_MS
  #define TIEMPO_ESTABLE_RECAL_MS 2000UL     // Debe estar quieto 2 s antes de recalibrar
#endif

// ---------------- ALARMA DE ORIENTACIÓN (CÓDIGO 4) ----------------
#ifndef UMBRAL_ORIENTACION_DEG
  #define UMBRAL_ORIENTACION_DEG TG_ORIENTACION_GRAD   // 45°
#endif
#ifndef TIEMPO_ORIENTACION_MS
  #define TIEMPO_ORIENTACION_MS 5000UL
#endif
#ifndef PERIODO_MUESTREO_INCL_MS
  #define PERIODO_MUESTREO_INCL_MS 250UL
#endif

// ---------------- MUESTREO CONTINUO E IMPACTOS (CÓDIGO 3) ----------------
#ifndef PERIODO_CANAL_MS
  #define PERIODO_CANAL_MS 6UL               // ~165 lecturas ADC/s: no bloquea el radio Wi-Fi
#endif
#ifndef TIEMPO_CALMA_IMPACTO_MS
  #define TIEMPO_CALMA_IMPACTO_MS 1000UL
#endif

// ---------------- BATERÍA 18650 (CANAL 3 DEL MUX) ----------------
const float BAT_R1_OHM = 220.0f;
const float BAT_R2_OHM = 220.0f;
const float BAT_FACTOR_DIVISOR = (BAT_R1_OHM + BAT_R2_OHM) / BAT_R2_OHM;  // 2.0
const float BAT_FACTOR_CAL = 1.00f;

const float BAT_MIN_V = 3.00f;            // 0%
const float BAT_MAX_V = 4.20f;            // 100%
const float BAT_UMBRAL_BAJA_V = 3.40f;
const float BAT_UMBRAL_CRITICA_V = 3.20f;
const float BAT_SIN_VOLTAJE_V = 2.20f;    // Debajo de 2.2 V = switch OFF o pin flotando
const unsigned long PERIODO_AVISO_BAT_MS = 15000UL;

// ---------------- ESTADO LOCAL ----------------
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

bool nodoIniciado = false;
EstadoBateria estadoBateriaAnterior = BAT_DESC;
unsigned long ultimoAvisoBatMs = 0;
unsigned long ultimoMovLedMs = 0;
unsigned long ultimaCalibracionMs = 0;
unsigned long inicioPlanoQuietoMs = 0;

wl_status_t ultimoEstadoWifi = WL_IDLE_STATUS;
WiFiEventHandler onWifiDisc;
volatile uint8_t ultimoMotivoWifi = 0;

// Vigilancia de orientación
unsigned long inicioInclinacionMs = 0;
unsigned long ultimoMuestreoInclMs = 0;
bool orientacionConfirmada = false;
bool alarmaOrientacionActiva = false;

// Muestreo continuo del acelerómetro
uint8_t canalMux = 255;
uint8_t ejeMuestreo = 0;
uint8_t ejesLeidos = 0;
unsigned long ultimoPasoMs = 0;
float mvEje[3] = {1650.0f, 1650.0f, 1650.0f};
float mvPrevio[3] = {1650.0f, 1650.0f, 1650.0f};
bool muestraRapidaValida = false;
float accelRapidaG = 1.0f;
float inclRapidaDeg = 0.0f;
float picoAccelG = 0.0f;

// Impactos
bool alarmaImpactoActiva = false;
bool lecturaPedida = false;
unsigned long ultimoGolpeMs = 0;

// ---------------- UTILIDADES DE RED ----------------
const char *textoEstadoWifi(wl_status_t st) {
  switch (st) {
    case WL_CONNECTED:       return "CONECTADO";
    case WL_NO_SSID_AVAIL:   return "SSID_NO_ENCONTRADO";
    case WL_CONNECT_FAILED:  return "FALLO_CONEXION";
    case WL_CONNECTION_LOST: return "CONEXION_PERDIDA";
    case WL_DISCONNECTED:    return "DESCONECTADO";
    case WL_IDLE_STATUS:     return "INACTIVO";
    default:                 return "OTRO_ESTADO";
  }
}

void imprimirEstadoRed() {
  wl_status_t st = WiFi.status();
  Serial.println(F("---------- DIAGNOSTICO DE RED ----------"));
  Serial.printf("Nodo ID       : %d\n", NODO_ID);
  Serial.printf("MAC local     : %s\n", WiFi.macAddress().c_str());
  Serial.printf("Estado Wi-Fi  : %s (%d) | reason=%u\n",
                textoEstadoWifi(st), static_cast<int>(st), ultimoMotivoWifi);
  Serial.printf("SSID objetivo : %s\n", WIFI_SSID);
  if (st == WL_CONNECTED) {
    Serial.printf("IP local      : %s\n", WiFi.localIP().toString().c_str());
    Serial.printf("RSSI / Canal  : %d dBm | Canal %d\n", WiFi.RSSI(), WiFi.channel());
  } else {
    Serial.println(F("IP local      : Sin asignar"));
  }
  Serial.println(F("----------------------------------------"));
}

void monitorearRed() {
  wl_status_t actual = WiFi.status();
  if (actual == ultimoEstadoWifi) return;

  ultimoEstadoWifi = actual;
  Serial.printf("[RED] Cambio de estado Wi-Fi -> %s", textoEstadoWifi(actual));
  if (actual == WL_CONNECTED) {
    Serial.printf(" | IP: %s | Canal: %d | RSSI: %d dBm",
                  WiFi.localIP().toString().c_str(), WiFi.channel(), WiFi.RSSI());
  } else {
    Serial.printf(" (reason=%u)", ultimoMotivoWifi);
  }
  Serial.println();
}

// ---------------- LECTURA DEL MUX Y ACELERÓMETRO ----------------
float leerCanalmV(uint8_t s1, uint8_t s0) {
  digitalWrite(S1, s1);
  digitalWrite(S0, s0);
  canalMux = (s1 << 1) | s0;
  delay(3);
  yield();
  analogRead(A0);  // Descarta primera lectura tras conmutar el MUX
  delay(2);
  yield();
  int adc = analogRead(A0);
  return (static_cast<float>(adc) * VREF_MV) / ADC_MAX;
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

bool calibrarGY61() {
#if SIMULAR
  Serial.println(F("[CAL] Modo SIMULAR activo; calibracion omitida."));
  return true;
#else
  Serial.println(F("[CAL] Calibrando GY-61 (mantener sensor plano y quieto)..."));

  float sx = 0.0f, sy = 0.0f, sz = 0.0f;
  const int N = 16;
  for (int i = 0; i < N; i++) {
    sx += leerCanalmV(LOW, LOW);
    sy += leerCanalmV(LOW, HIGH);
    sz += leerCanalmV(HIGH, LOW);
    delay(10);
    yield();
  }

  float promX = sx / static_cast<float>(N);
  float promY = sy / static_cast<float>(N);
  float promZ = sz / static_cast<float>(N);

  if (!lecturaEnRango(promX, promY, promZ)) {
    Serial.printf("[CAL] ERROR: GY-61 fuera de rango (X:%.0fmV Y:%.0fmV Z:%.0fmV).\n",
                  promX, promY, promZ);
    digitalWrite(LED_ALERTA, HIGH);
    return false;
  }

  offX = promX;
  offY = promY;
  offZ = promZ - SENSITIVITY_MV_G;
  ultimaCalibracionMs = millis();

  Serial.printf("[CAL] Offsets OK -> X: %.1f mV | Y: %.1f mV | Z: %.1f mV\n",
                offX, offY, offZ);
  return true;
#endif
}

// ---------------- VIGILANCIA DE ORIENTACIÓN (> 45° POR MÁS DE 5 s) ----------------
void reiniciarVigilanciaOrientacion() {
  inicioInclinacionMs = 0;
  orientacionConfirmada = false;
}

// Detecta por mV crudos si el GY-61 está físicamente plano y quieto (aunque los offsets hayan derivado)
bool sensorFisicamentePlanoYQuieto() {
  bool planoCrudo = (mvEje[0] > 1250.0f && mvEje[0] < 1900.0f &&
                     mvEje[1] > 1250.0f && mvEje[1] < 1900.0f &&
                     mvEje[2] > mvEje[0] + 180.0f &&
                     mvEje[2] > mvEje[1] + 180.0f);

  bool quietoCrudo = (fabsf(mvEje[0] - mvPrevio[0]) < 25.0f &&
                      fabsf(mvEje[1] - mvPrevio[1]) < 25.0f &&
                      fabsf(mvEje[2] - mvPrevio[2]) < 25.0f);

  mvPrevio[0] = mvEje[0];
  mvPrevio[1] = mvEje[1];
  mvPrevio[2] = mvEje[2];

  return planoCrudo && quietoCrudo;
}

void recalibrarSiEstaPlanoYQuieto(unsigned long ahora) {
  if (!sensorFisicamentePlanoYQuieto()) {
    inicioPlanoQuietoMs = 0;
    return;
  }

  if (inicioPlanoQuietoMs == 0) {
    inicioPlanoQuietoMs = (ahora == 0) ? 1 : ahora;
    return;
  }

  if (ahora - inicioPlanoQuietoMs < TIEMPO_ESTABLE_RECAL_MS) return;

  bool tocaPeriodica = (ahora - ultimaCalibracionMs >= PERIODO_RECALIBRACION_MS);
  bool derivaEnPlano = (inclRapidaDeg > 20.0f);

  if (tocaPeriodica || derivaEnPlano) {
    Serial.println(F("[CAL] Recalibracion automatica en reposo..."));
    if (calibrarGY61()) {
      reiniciarVigilanciaOrientacion();
      ejesLeidos = 0;
      picoAccelG = 0.0f;
      inicioPlanoQuietoMs = 0;
    }
  }
}

// ---------------- MUESTREO CONTINUO DEL ACELERÓMETRO E IMPACTOS ----------------
void seleccionarCanal(uint8_t canal) {
  digitalWrite(S1, (canal >> 1) & 1);
  digitalWrite(S0, canal & 1);
  canalMux = canal;
  // Sin analogRead() aquí: el MUX se asienta durante PERIODO_CANAL_MS hasta el siguiente paso
}

void muestrearAcelerometro() {
#if !SIMULAR
  unsigned long ahora = millis();
  if (ahora - ultimoPasoMs < PERIODO_CANAL_MS) return;
  ultimoPasoMs = ahora;

  if (canalMux != ejeMuestreo) {
    seleccionarCanal(ejeMuestreo);
    ejesLeidos = 0;
    return;
  }

  int adc = analogRead(A0);
  mvEje[ejeMuestreo] = (static_cast<float>(adc) * VREF_MV) / ADC_MAX;
  ejesLeidos |= (1 << ejeMuestreo);
  ejeMuestreo = (ejeMuestreo + 1) % 3;
  seleccionarCanal(ejeMuestreo);
  if (ejesLeidos != 0x07) return;

  if (!lecturaEnRango(mvEje[0], mvEje[1], mvEje[2])) {
    muestraRapidaValida = false;
    inicioPlanoQuietoMs = 0;
    return;
  }

  float gX = mVaG(mvEje[0], offX);
  float gY = mVaG(mvEje[1], offY);
  float gZ = mVaG(mvEje[2], offZ);
  accelRapidaG = sqrtf(gX * gX + gY * gY + gZ * gZ);
  inclRapidaDeg = calcularInclinacionDeg(gZ, accelRapidaG);
  muestraRapidaValida = true;

  // Recalibración periódica o ante deriva por cambio de voltaje en batería
  recalibrarSiEstaPlanoYQuieto(ahora);

  if (accelRapidaG > picoAccelG) picoAccelG = accelRapidaG;

  // LED local en D2: prende al detectar movimiento y se apaga tras DURACION_LED_MOV_MS
  if (fabsf(accelRapidaG - 1.0f) > ALERTA_ACCEL_DELTA_G ||
      inclRapidaDeg > ALERTA_INCLINACION_DEG) {
    ultimoMovLedMs = (ahora == 0) ? 1 : ahora;
    digitalWrite(LED_ALERTA, HIGH);
  } else if (ultimoMovLedMs != 0 && (ahora - ultimoMovLedMs >= DURACION_LED_MOV_MS) &&
             estadoBateriaAnterior != BAT_BAJA && estadoBateriaAnterior != BAT_CRITICA) {
    ultimoMovLedMs = 0;
    digitalWrite(LED_ALERTA, LOW);
  }

  // Golpe > TG_IMPACTO_G (3.0 g)
  if (accelRapidaG > TG_IMPACTO_G) {
    ultimoGolpeMs = ahora;
    if (!alarmaImpactoActiva && !lecturaPedida) {
      Serial.printf("[IMP] Golpe de %.2f g -> alarma impacto (codigo 3)\n", accelRapidaG);
      if (nodoIniciado) {
        nodo.medirAhora();
        lecturaPedida = true;
      }
    }
    return;
  }

  if (alarmaImpactoActiva && !lecturaPedida && nodoIniciado &&
      ahora - ultimoGolpeMs >= TIEMPO_CALMA_IMPACTO_MS) {
    nodo.medirAhora();
    lecturaPedida = true;
  }
#endif
}

void vigilarOrientacion() {
#if !SIMULAR
  unsigned long ahora = millis();
  if (ahora - ultimoMuestreoInclMs < PERIODO_MUESTREO_INCL_MS) return;
  ultimoMuestreoInclMs = ahora;

  float incl = inclRapidaDeg;
  bool valida = muestraRapidaValida;

  if (!valida || incl <= UMBRAL_ORIENTACION_DEG) {
    if (alarmaOrientacionActiva && valida && nodoIniciado) {
      nodo.medirAhora();
    }
    if (inicioInclinacionMs != 0 || orientacionConfirmada) {
      Serial.println(F("[ORI] Inclinacion de vuelta bajo 45 grados; vigilancia reiniciada."));
    }
    reiniciarVigilanciaOrientacion();
    return;
  }

  if (inicioInclinacionMs == 0) {
    inicioInclinacionMs = (ahora == 0) ? 1 : ahora;
    Serial.printf("[ORI] Inclinacion de %.1f grados; confirmando %lu s...\n",
                  incl, TIEMPO_ORIENTACION_MS / 1000UL);
    return;
  }

  if (!orientacionConfirmada && (ahora - inicioInclinacionMs > TIEMPO_ORIENTACION_MS)) {
    orientacionConfirmada = true;
    Serial.printf("[ORI] Mala orientacion confirmada (%.1f grados por mas de %lu s) -> alarma orientacion (codigo 4)\n",
                  incl, TIEMPO_ORIENTACION_MS / 1000UL);
    if (nodoIniciado) {
      nodo.medirAhora();
    }
  }
#endif
}

// ---------------- LECTURA Y DIAGNÓSTICO DE BATERÍA ----------------
float leerBateriaRawmV() {
  digitalWrite(S1, HIGH);
  digitalWrite(S0, HIGH);
  canalMux = 3;
  delay(3);
  yield();
  analogRead(A0);

  long suma = 0;
  const int MUESTRAS = 4;
  for (int i = 0; i < MUESTRAS; i++) {
    delay(3);
    yield();
    suma += analogRead(A0);
  }
  float adcProm = static_cast<float>(suma) / static_cast<float>(MUESTRAS);
  return (adcProm * VREF_MV) / ADC_MAX;
}

int calcularPorcentajeBateria(float voltios) {
  if (isnan(voltios) || voltios < BAT_SIN_VOLTAJE_V) return 0;
  float pct = ((voltios - BAT_MIN_V) / (BAT_MAX_V - BAT_MIN_V)) * 100.0f;
  return static_cast<int>(roundf(constrain(pct, 0.0f, 100.0f)));
}

EstadoBateria clasificarBateria(float voltios) {
  if (isnan(voltios) || voltios < BAT_SIN_VOLTAJE_V) return BAT_SIN_VOLT;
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
      Serial.printf("[BAT] Sin bateria detectada (%.2f V) -> Switch en OFF o pin flotando.\n", batV);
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

void actualizarLedAlerta(bool sensorValido, EstadoBateria estBat, float accelG, float inclinacionDeg) {
  bool alertaBat = (estBat == BAT_BAJA || estBat == BAT_CRITICA);
  bool alertaMov = sensorValido && (inclinacionDeg > ALERTA_INCLINACION_DEG ||
                                    fabsf(accelG - 1.0f) > ALERTA_ACCEL_DELTA_G);
  bool retencionMov = (ultimoMovLedMs != 0) && (millis() - ultimoMovLedMs < DURACION_LED_MOV_MS);
  bool hayAlerta = !nodoIniciado || !sensorValido || alertaBat || alertaMov || retencionMov;
  digitalWrite(LED_ALERTA, hayAlerta ? HIGH : LOW);
}

// ---------------- FUNCIONES DE LA PLANTILLA THERMAGUARD ----------------
void iniciarSensores() {
  pinMode(LED_BUILTIN, OUTPUT);
  digitalWrite(LED_BUILTIN, HIGH);  // HIGH apaga el LED azul integrado del NodeMCU

  pinMode(S0, OUTPUT);
  pinMode(S1, OUTPUT);
  pinMode(LED_ALERTA, OUTPUT);
  digitalWrite(S0, LOW);
  digitalWrite(S1, LOW);
  digitalWrite(LED_ALERTA, HIGH);   // Enciende al arrancar hasta estabilizar batería y calibrar

  delay(1500);

#if !SIMULAR
  calibrarGY61();
  imprimirDetalleBateria();
#endif
}

float leerBateria() {
  float mvPin = leerBateriaRawmV();
  float batV = (mvPin / 1000.0f) * BAT_FACTOR_DIVISOR * BAT_FACTOR_CAL;

  verificarMensajesBateria(batV, millis());

  if (batV < BAT_SIN_VOLTAJE_V) {
    return NAN;
  }
  return batV;
}

void leerSensores(TGLectura& l) {
  l.temp = NAN;
  l.accel = NAN;
  l.inclinacion = NAN;
  l.bat = NAN;

#if SIMULAR
  l.temp = 4.0f + random(-30, 30) / 10.0f;
  if (NODO_ID == 3) l.luz = random(0, 20) == 0 ? 1 : 0;
  if (NODO_ID == 4) {
    l.accel = 1.0f + random(0, 10) / 100.0f;
    l.inclinacion = static_cast<float>(random(0, 10));
  }
  l.bat = 3.9f;
  actualizarLedAlerta(true, BAT_OK, l.accel, l.inclinacion);
#else
  float picoG = picoAccelG;
  picoAccelG = 0.0f;
  lecturaPedida = false;

  float mvX = leerCanalmV(LOW, LOW);
  float mvY = leerCanalmV(LOW, HIGH);
  float mvZ = leerCanalmV(HIGH, LOW);
  float batV = leerBateria();
  EstadoBateria estBat = clasificarBateria(batV);

  l.bat = batV;

  if (!lecturaEnRango(mvX, mvY, mvZ)) {
    Serial.printf("[WARN] GY-61 fuera de rango -> X:%.0fmV Y:%.0fmV Z:%.0fmV\n",
                  mvX, mvY, mvZ);
    actualizarLedAlerta(false, estBat, NAN, NAN);
    return;
  }

  float gX = mVaG(mvX, offX);
  float gY = mVaG(mvY, offY);
  float gZ = mVaG(mvZ, offZ);
  float accelG = sqrtf(gX * gX + gY * gY + gZ * gZ);
  float inclinacionDeg = calcularInclinacionDeg(gZ, accelG);

  float accelReportadaG = (picoG > accelG) ? picoG : accelG;

  bool calmaImpacto = alarmaImpactoActiva && accelReportadaG <= TG_IMPACTO_G &&
                      (millis() - ultimoGolpeMs < TIEMPO_CALMA_IMPACTO_MS);
  l.accel = calmaImpacto ? NAN : accelReportadaG;
  if (!calmaImpacto) {
    alarmaImpactoActiva = (accelReportadaG > TG_IMPACTO_G);
  }

  bool inclinacionPendiente = (inclinacionDeg > UMBRAL_ORIENTACION_DEG) &&
                              !orientacionConfirmada && !alarmaOrientacionActiva;
  l.inclinacion = inclinacionPendiente ? NAN : inclinacionDeg;
  if (!inclinacionPendiente) {
    alarmaOrientacionActiva = (inclinacionDeg > UMBRAL_ORIENTACION_DEG);
  }

  actualizarLedAlerta(true, estBat, accelG, inclinacionDeg);

  const char *marcaIncl = inclinacionPendiente ? " (confirmando, no se envia)" : "";
  if (isnan(batV)) {
    Serial.printf("[SENS] X:%+.2fg Y:%+.2fg Z:%+.2fg | |a|:%.2fg pico:%.2fg | incl:%5.1f deg%s | BAT:N/A\n",
                  gX, gY, gZ, accelG, accelReportadaG, inclinacionDeg, marcaIncl);
  } else {
    Serial.printf("[SENS] X:%+.2fg Y:%+.2fg Z:%+.2fg | |a|:%.2fg pico:%.2fg | incl:%5.1f deg%s | BAT:%.2fV\n",
                  gX, gY, gZ, accelG, accelReportadaG, inclinacionDeg, marcaIncl, batV);
  }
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
        reiniciarVigilanciaOrientacion();
        ejesLeidos = 0;
        picoAccelG = 0.0f;
        break;
      case 'b':
      case 'B':
        imprimirDetalleBateria();
        break;
      case 'w':
      case 'W':
        imprimirEstadoRed();
        break;
      default:
        Serial.println(F("[CMD] Comandos: 'c'=calibrar GY-61 | 'b'=bateria | 'w'=estado red"));
        break;
    }
  }
}

// ---------------- SETUP Y LOOP ----------------
void setup() {
  Serial.begin(115200);
  delay(200);
  Serial.println(F("\n[INIT] Nodo Sensor ThermaGuard-IoT (GY-61 + Bateria)"));
  Serial.println(F("[CMD] Monitor Serie: 'c'=calibrar | 'b'=bateria | 'w'=red"));

  iniciarSensores();

  onWifiDisc = WiFi.onStationModeDisconnected([](const WiFiEventStationModeDisconnected &e) {
    ultimoMotivoWifi = e.reason;
  });

  // Ajustes de estabilidad Wi-Fi para redes empresariales (Tec-IoT)
  WiFi.persistent(false);
  WiFi.disconnect(false);
  delay(100);
  WiFi.mode(WIFI_STA);
  WiFi.setSleepMode(WIFI_NONE_SLEEP);
  WiFi.setPhyMode(WIFI_PHY_MODE_11G);
  WiFi.setOutputPower(8.5f);

  TGConfig cfg{};
  cfg.nodoId      = NODO_ID;
  cfg.wifiSsid    = WIFI_SSID;
  cfg.wifiPass    = WIFI_PASS;
  cfg.intervaloMs = INTERVALO_MS;
  uint8_t mac[6] = MAC_ACTUADORES;
  memcpy(cfg.macActuadores, mac, 6);
  uint8_t macResp[6] = MAC_RESPALDO;
  memcpy(cfg.macRespaldo, macResp, 6);

  nodoIniciado = nodo.begin(cfg, leerSensores);

  // Reaplicar modo sin suspensión y calibrar ya con el radio Wi-Fi activo en batería
  WiFi.setSleepMode(WIFI_NONE_SLEEP);
  WiFi.setPhyMode(WIFI_PHY_MODE_11G);
  WiFi.setOutputPower(8.5f);

#if !SIMULAR
  calibrarGY61();
#endif

  if (!nodoIniciado) {
    Serial.println(F("[ERROR] nodo.begin() fallo. Revisa config.h."));
    digitalWrite(LED_ALERTA, HIGH);
  } else {
    digitalWrite(LED_ALERTA, LOW);
    Serial.println(F("[INIT] ThermaGuard iniciado correctamente."));
  }

  imprimirEstadoRed();
}

void loop() {
  if (nodoIniciado) {
    nodo.loop();
  }
  muestrearAcelerometro();
  vigilarOrientacion();
  monitorearRed();
  procesarComandosSerial();
}

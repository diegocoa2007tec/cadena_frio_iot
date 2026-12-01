
 · INO
// Nodo sensor ThermaGuard-IoT — Acelerómetro GY-61 (ADXL335) + MUX SN74HC4852N + Batería 18650
//
// La biblioteca ThermaGuard gestiona Wi-Fi, reloj, MQTT, ESP-NOW,
// contadores, formato de mensajes y alarmas según el contrato.
//
// Contrato (sección 5):
//   Nodo 4: temp, accel (g), inclinacion (grados), bat
//   (Configurar NODO_ID = 4 y credenciales Wi-Fi 2.4 GHz en config.h)
//
// Alarma de orientación (tipo "orientacion", código ESP-NOW 4):
//   Se envía solo cuando la inclinación se mantiene arriba de 45° durante
//   más de 5 s seguidos. El sketch vigila la inclinación cada 250 ms en
//   loop(); mientras la inclinación no cumpla los 5 s, la lectura que se
//   entrega a la biblioteca omite `inclinacion` (NAN) para que no dispare
//   antes de tiempo. Al cumplirse, se llama nodo.medirAhora() y la
//   biblioteca manda la alarma por ESP-NOW (nodo 5 empieza a pitar) y MQTT.
//   Cuando la inclinación vuelve a 45° o menos, se toma otra lectura de
//   inmediato: la biblioteca da la alarma por terminada y su latido se lo
//   avisa al nodo 5, que deja de pitar. Requiere ThermaGuard 3.2.
//
// Impactos (tipo "impacto", código ESP-NOW 3, umbral 3.0 g de la biblioteca):
//   Un golpe dura unos milisegundos, así que el acelerómetro se lee de forma
//   continua en loop() (un canal del MUX cada 3 ms, sin delay()) y se guarda
//   el pico de |a| entre lecturas de la biblioteca. `accel` en la telemetría
//   es ese pico. Si una muestra pasa de 3 g se llama nodo.medirAhora() y la
//   alarma sale en ese momento con el valor del golpe; tras 1 s sin golpes se
//   toma otra lectura para que la biblioteca vuelva a armar la alarma.
//   El LED local prende en cuanto hay movimiento (mismo criterio de 0.5 g).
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
// Nota: D3 (GPIO0) y D4 (GPIO2) son pines de arranque del ESP8266.
// Si la placa falla al encender conectada al MUX, mueve S0 a D5 y S1 a D6.
const int S0 = D3;
const int S1 = D4;
const int LED_ALERTA = D2;
 
const float ADC_MAX = 1023.0f;
const float VREF_MV = 3200.0f;
const float SENSITIVITY_MV_G = 330.0f;
const float MV_MIN_VALIDO = 250.0f;
const float MV_MAX_VALIDO = 3050.0f;
 
// Umbrales para encender LED_ALERTA localmente
const float ALERTA_INCLINACION_DEG = 30.0f;  // Alerta si supera 30° de inclinación
const float ALERTA_ACCEL_DELTA_G   = 0.50f;  // Alerta si |accel - 1.0g| > 0.50g
 
// ---------------- ALARMA DE ORIENTACIÓN (CÓDIGO 4) ----------------
// Se pueden sobrescribir en config.h si hace falta.
#ifndef UMBRAL_ORIENTACION_DEG
  #define UMBRAL_ORIENTACION_DEG TG_ORIENTACION_GRAD   // 45° de tg_contrato.h (mismo umbral que la biblioteca)
#endif
#ifndef TIEMPO_ORIENTACION_MS
  #define TIEMPO_ORIENTACION_MS 5000UL       // Debe sostenerse más de 5 s
#endif
#ifndef PERIODO_MUESTREO_INCL_MS
  #define PERIODO_MUESTREO_INCL_MS 250UL     // Vigilancia rápida entre ciclos de la biblioteca
#endif
 
// ---------------- MUESTREO CONTINUO E IMPACTOS (CÓDIGO 3) ----------------
#ifndef PERIODO_CANAL_MS
  #define PERIODO_CANAL_MS 3UL               // Un canal del MUX cada 3 ms (eje completo cada ~9 ms).
#endif                                       // Si el Wi-Fi se cae, subir a 5.
#ifndef TIEMPO_CALMA_IMPACTO_MS
  #define TIEMPO_CALMA_IMPACTO_MS 1000UL     // Sin golpes este tiempo -> se rearma la alarma
#endif
 
// ---------------- BATERÍA 18650 (CANAL 3 DEL MUX) ----------------
const float BAT_R1_OHM = 220.0f;
const float BAT_R2_OHM = 220.0f;
const float BAT_FACTOR_DIVISOR = (BAT_R1_OHM + BAT_R2_OHM) / BAT_R2_OHM;  // 2.0
const float BAT_FACTOR_CAL = 1.00f;      // Ajuste fino contra multímetro (ej. 1.02)
 
const float BAT_MIN_V = 3.00f;           // 0%
const float BAT_MAX_V = 4.20f;           // 100%
const float BAT_UMBRAL_BAJA_V = 3.40f;   // Aviso de batería baja
const float BAT_UMBRAL_CRITICA_V = 3.20f;// Aviso de batería crítica
const float BAT_SIN_VOLTAJE_V = 0.50f;   // Debajo: switch OFF o divisor desconectado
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
wl_status_t ultimoEstadoWifi = WL_IDLE_STATUS;
 
// Vigilancia de orientación
unsigned long inicioInclinacionMs = 0;      // 0 = inclinación normal
unsigned long ultimoMuestreoInclMs = 0;
bool orientacionConfirmada = false;         // true = ya pasó más de 5 s arriba de 45°
bool alarmaOrientacionActiva = false;       // true = la biblioteca tiene la alarma activa
 
// Muestreo continuo del acelerómetro
uint8_t canalMux = 255;                     // canal seleccionado (0=X, 1=Y, 2=Z, 3=bateria)
uint8_t ejeMuestreo = 0;                    // eje que toca leer en el siguiente paso
uint8_t ejesLeidos = 0;                     // bits de los ejes ya leídos al menos una vez
unsigned long ultimoPasoMs = 0;
float mvEje[3] = {1650.0f, 1650.0f, 1650.0f};
bool muestraRapidaValida = false;
float accelRapidaG = 1.0f;                  // última |a| del muestreo continuo
float inclRapidaDeg = 0.0f;                 // última inclinación del muestreo continuo
float picoAccelG = 0.0f;                    // máximo |a| desde la última lectura de la biblioteca
 
// Impactos
bool alarmaImpactoActiva = false;           // true = la biblioteca tiene la alarma activa
bool lecturaPedida = false;                 // ya se llamó medirAhora() y falta la lectura
unsigned long ultimoGolpeMs = 0;            // última muestra arriba de 3 g
 
// ---------------- UTILIDADES DE RED (SOLO LECTURA) ----------------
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
  Serial.printf("Estado Wi-Fi  : %s (%d)\n", textoEstadoWifi(st), static_cast<int>(st));
  Serial.printf("SSID objetivo : %s\n", WIFI_SSID);
  if (st == WL_CONNECTED) {
    Serial.printf("IP local      : %s\n", WiFi.localIP().toString().c_str());
    Serial.printf("RSSI / Canal  : %d dBm | Canal %d\n", WiFi.RSSI(), WiFi.channel());
  } else {
    Serial.println(F("IP local      : Sin asignar (verifica red 2.4 GHz y config.h)"));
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
  digitalWrite(LED_ALERTA, LOW);
 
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
    Serial.printf("[CAL] ERROR: GY-61 fuera de rango (X:%.0fmV Y:%.0fmV Z:%.0fmV). Se conservan offsets previos.\n",
                  promX, promY, promZ);
    digitalWrite(LED_ALERTA, HIGH);
    return false;
  }
 
  offX = promX;
  offY = promY;
  offZ = promZ - SENSITIVITY_MV_G;
 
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
 
// ---------------- MUESTREO CONTINUO DEL ACELERÓMETRO E IMPACTOS ----------------
void seleccionarCanal(uint8_t canal) {
  digitalWrite(S1, (canal >> 1) & 1);
  digitalWrite(S0, canal & 1);
  canalMux = canal;
  analogRead(A0);  // Descarta primera lectura tras conmutar el MUX (se usa la del siguiente paso)
}
 
// Se llama en cada loop(). Cada PERIODO_CANAL_MS lee un eje (sin delay()):
// el MUX se cambió en el paso anterior, así que ya tuvo 3 ms para asentarse.
// Con cada eje nuevo recalcula |a| e inclinación, guarda el pico y revisa golpes.
void muestrearAcelerometro() {
#if !SIMULAR
  unsigned long ahora = millis();
  if (ahora - ultimoPasoMs < PERIODO_CANAL_MS) return;
  ultimoPasoMs = ahora;
 
  // Si otra función movió el MUX (lectura de la biblioteca o batería), se
  // vuelve a seleccionar el eje y se lee hasta el siguiente paso. Los ejes
  // guardados ya son viejos: no se combinan con los nuevos (daría golpes falsos).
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
  if (ejesLeidos != 0x07) return;  // falta leer algún eje por primera vez
 
  if (!lecturaEnRango(mvEje[0], mvEje[1], mvEje[2])) {
    muestraRapidaValida = false;
    return;
  }
  float gX = mVaG(mvEje[0], offX);
  float gY = mVaG(mvEje[1], offY);
  float gZ = mVaG(mvEje[2], offZ);
  accelRapidaG = sqrtf(gX * gX + gY * gY + gZ * gZ);
  inclRapidaDeg = calcularInclinacionDeg(gZ, accelRapidaG);
  muestraRapidaValida = true;
 
  if (accelRapidaG > picoAccelG) picoAccelG = accelRapidaG;
 
  // LED local: mismo criterio de movimiento que actualizarLedAlerta(), pero al instante.
  if (fabsf(accelRapidaG - 1.0f) > ALERTA_ACCEL_DELTA_G) {
    digitalWrite(LED_ALERTA, HIGH);
  }
 
  // Golpe: más de 3 g -> lectura inmediata para que la biblioteca mande la alarma.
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
 
  // Sin golpes por TIEMPO_CALMA_IMPACTO_MS: lectura para que la biblioteca rearme la alarma.
  if (alarmaImpactoActiva && !lecturaPedida && nodoIniciado &&
      ahora - ultimoGolpeMs >= TIEMPO_CALMA_IMPACTO_MS) {
    nodo.medirAhora();
    lecturaPedida = true;
  }
#endif
}
 
// Se llama en cada loop(). Revisa cada 250 ms la última muestra y confirma la mala orientación
// cuando todas las muestras de más de 5 s seguidos estuvieron arriba de 45°.
void vigilarOrientacion() {
#if !SIMULAR
  unsigned long ahora = millis();
  if (ahora - ultimoMuestreoInclMs < PERIODO_MUESTREO_INCL_MS) return;
  ultimoMuestreoInclMs = ahora;
 
  // Usa la última muestra del muestreo continuo.
  float incl = inclRapidaDeg;
  bool valida = muestraRapidaValida;
 
  if (!valida || incl <= UMBRAL_ORIENTACION_DEG) {
    if (alarmaOrientacionActiva && valida && nodoIniciado) {
      // La alarma está activa: se toma una lectura ahora para que la biblioteca
      // la dé por terminada (el nodo 5 deja de pitar con ese latido) y la
      // vuelva a armar para la siguiente inclinación.
      nodo.medirAhora();
    }
    if (inicioInclinacionMs != 0 || orientacionConfirmada) {
      Serial.println(F("[ORI] Inclinacion de vuelta bajo 45 grados; vigilancia reiniciada."));
    }
    reiniciarVigilanciaOrientacion();
    return;
  }
 
  // Inclinación arriba de 45°
  if (inicioInclinacionMs == 0) {
    inicioInclinacionMs = ahora;
    if (inicioInclinacionMs == 0) inicioInclinacionMs = 1;  // 0 está reservado para "normal"
    Serial.printf("[ORI] Inclinacion de %.1f grados; confirmando %lu s...\n",
                  incl, TIEMPO_ORIENTACION_MS / 1000UL);
    return;
  }
 
  if (!orientacionConfirmada && (ahora - inicioInclinacionMs > TIEMPO_ORIENTACION_MS)) {
    orientacionConfirmada = true;
    Serial.printf("[ORI] Mala orientacion confirmada (%.1f grados por mas de %lu s) -> alarma orientacion (codigo 4)\n",
                  incl, TIEMPO_ORIENTACION_MS / 1000UL);
    if (nodoIniciado) {
      nodo.medirAhora();  // La biblioteca lee de inmediato y manda la alarma por ESP-NOW y MQTT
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
  analogRead(A0);  // Descarta primera lectura tras conmutar el MUX
 
  long suma = 0;
  const int MUESTRAS = 4;  // Reducido y espaciado para no afectar el radio Wi-Fi del ESP8266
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
 
void actualizarLedAlerta(bool sensorValido, EstadoBateria estBat, float accelG, float inclinacionDeg) {
  bool alertaBat = (estBat == BAT_BAJA || estBat == BAT_CRITICA);
  bool alertaMov = sensorValido && (inclinacionDeg > ALERTA_INCLINACION_DEG ||
                                    fabsf(accelG - 1.0f) > ALERTA_ACCEL_DELTA_G);
  bool hayAlerta = !nodoIniciado || !sensorValido || alertaBat || alertaMov;
  digitalWrite(LED_ALERTA, hayAlerta ? HIGH : LOW);
}
 
// ---------------- FUNCIONES DE LA PLANTILLA THERMAGUARD ----------------
void iniciarSensores() {
  pinMode(S0, OUTPUT);
  pinMode(S1, OUTPUT);
  pinMode(LED_ALERTA, OUTPUT);
  digitalWrite(S0, LOW);
  digitalWrite(S1, LOW);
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
 
  if (batV < BAT_SIN_VOLTAJE_V) {
    return NAN;
  }
  return batV;
}
 
void leerSensores(TGLectura& l) {
  // Inicializar siempre en NAN para evitar envío de datos basura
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
  // Pico de |a| del muestreo continuo desde la lectura anterior.
  float picoG = picoAccelG;
  picoAccelG = 0.0f;
  lecturaPedida = false;
 
  float mvX = leerCanalmV(LOW, LOW);
  float mvY = leerCanalmV(LOW, HIGH);
  float mvZ = leerCanalmV(HIGH, LOW);
  float batV = leerBateria();
  EstadoBateria estBat = clasificarBateria(batV);
 
  // Si agregas un sensor de temperatura a este nodo, asigna l.temp aquí.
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
 
  // `accel` = pico desde la lectura anterior (así no se pierden los golpes).
  float accelReportadaG = (picoG > accelG) ? picoG : accelG;
 
  // Durante el segundo de calma después de un golpe (rebotes del mismo golpe)
  // se omite `accel` si no pasó de 3 g, para que la biblioteca no rearme la
  // alarma y un solo golpe no dé varias alarmas. Pasado ese segundo, el
  // muestreo continuo pide una lectura y la alarma se rearma.
  bool calmaImpacto = alarmaImpactoActiva && accelReportadaG <= TG_IMPACTO_G &&
                      (millis() - ultimoGolpeMs < TIEMPO_CALMA_IMPACTO_MS);
  l.accel = calmaImpacto ? NAN : accelReportadaG;
  if (!calmaImpacto) {
    alarmaImpactoActiva = (accelReportadaG > TG_IMPACTO_G);  // mismo estado que la biblioteca
  }
 
  // Alarma de orientación: mientras la inclinación pasa de 45° pero todavía
  // no cumple los 5 s, se omite `inclinacion` en esta lectura (NAN) para que
  // la biblioteca no dispare la alarma antes de tiempo. Ya confirmada, se
  // manda el valor real y la biblioteca envía la alarma con código 4.
  // Si la alarma ya está activa se manda siempre el valor real.
  bool inclinacionPendiente = (inclinacionDeg > UMBRAL_ORIENTACION_DEG) &&
                              !orientacionConfirmada && !alarmaOrientacionActiva;
  l.inclinacion = inclinacionPendiente ? NAN : inclinacionDeg;
  if (!inclinacionPendiente) {
    // Mismo estado que lleva la biblioteca para la alarma de orientación.
    alarmaOrientacionActiva = (inclinacionDeg > UMBRAL_ORIENTACION_DEG);
  }
 
  actualizarLedAlerta(true, estBat, accelReportadaG, inclinacionDeg);
 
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
        ejesLeidos = 0;       // se descartan las muestras con los offsets anteriores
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
 
  if (NODO_ID != 4) {
    Serial.printf("[WARN] NODO_ID=%d en config.h (el contrato asigna NODO_ID=4 a este nodo).\n", NODO_ID);
  }
  if (strlen(WIFI_SSID) == 0 || strcmp(WIFI_SSID, "TU_RED_WIFI_2_4GHZ") == 0) {
    Serial.println(F("[WARN] Actualiza WIFI_SSID y WIFI_PASS en config.h antes de conectar."));
  }
 
  iniciarSensores();
 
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
  if (!nodoIniciado) {
    Serial.println(F("[ERROR] nodo.begin() fallo. Revisa config.h (Wi-Fi 2.4 GHz, MACs y NODO_ID)."));
    digitalWrite(LED_ALERTA, HIGH);
  } else {
    Serial.println(F("[INIT] ThermaGuard iniciado correctamente."));
  }
 
  imprimirEstadoRed();
}
 
void loop() {
  if (nodoIniciado) {
    nodo.loop();  // Sin delay() largos: Wi-Fi, MQTT y ESP-NOW dependen de esto
  }
  muestrearAcelerometro();  // Lectura continua: picos de |a| y golpes > 3 g -> alarma código 3
  vigilarOrientacion();     // Inclinación > 45° por más de 5 s -> alarma código 4
  monitorearRed();
  procesarComandosSerial();
}

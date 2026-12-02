// Nodo 5 (actuadores) ThermaGuard-IoT — 4 buzzers activos de 5 V y 3 LEDs de alta potencia
//
// ESP-NOW es la única ruta que dispara los actuadores. La biblioteca recibe las
// alarmas de los nodos 1 a 4, detecta los nodos que dejan de mandar latidos
// (sin_comunicacion), revisa la batería propia y deja evidencia por MQTT
// (estado "actuando:<tipo>"). Aquí solo se decide qué hacen los actuadores.
//
// Los 4 buzzers van en paralelo en D5 y los 3 LEDs en D6. Los LEDs siguen
// exactamente a los buzzers: se prenden cuando suenan y se apagan cuando se callan.
//
// Patrones de los 4 buzzers y los LEDs (todos juntos, sin delay()):
//   - Apertura / luz (código 2, nodo 3): 2 s encendido / 0.5 s apagado
//     mientras la caja siga abierta.
//   - Orientación (código 4, nodo 4): 0.5 s encendido / 0.5 s apagado
//     mientras el contenedor siga inclinado.
//   - Temperatura (código 1): DURACION_MS de corrido.
//   - Impacto (3), batería (5) y sin_comunicacion (6): sin sonido. Se siguen
//     detectando y llegan al dashboard por MQTT; solo suenan las alarmas de
//     cosas físicas que alguien puede corregir en el contenedor.
//
// Apertura y orientación se detienen cuando el latido del nodo avisa que la
// alarma terminó, o si ese nodo pierde comunicación. Si suenan varias a la vez:
// la temperatura suena primero; luego sigue la apertura y después la
// orientación, si todavía están activas.
//
// Si el nodo 5 se reinicia (por ejemplo, una caída de voltaje al sonar), pierde
// qué alarmas estaban sonando, y el nodo sensor no repite la alarma mientras siga
// la condición. Desde ThermaGuard 3.4.2 el latido del sensor (cada 10 s) la trae
// de vuelta: actuar() llega con valor NAN. Apertura y orientación vuelven a sonar;
// la temperatura no, porque es un aviso de 5 s que ya sonó cuando empezó (y si el
// reinicio fue por voltaje, repetirlo en cada arranque podría ciclarlo).
//
// Diagnóstico por Monitor Serie (115200):
//   [ACT] >>> SUENA: <qué alarma, de qué nodo y por qué>   cuando empieza a sonar
//   [ACT] <<< SILENCIO                                     cuando se calla
//   [EST] cada 3 s: qué está sonando, nivel real de los pines y alarmas activas
//   Si los buzzers suenan pero [EST] dice "silencio" y D5=LOW, el ruido NO viene
//   de una alarma: revisar el cableado o BUZZER_NIVEL_ENCENDIDO.
//   [INIT] Motivo del ultimo reinicio: si dice "Power On" o "External System" sin
//   que nadie haya desconectado la placa, fue una caída de voltaje.
//
// Requiere ThermaGuard 3.4.2 en esta placa (los nodos 1 a 4 pueden seguir en 3.4.1).
//
// Al arrancar imprime por Serial su MAC: esa es la que va en MAC_ACTUADORES
// del config.h de los nodos sensores.
//
// Hardware: los buzzers de 5 V y los LEDs de alta potencia no van directo al
// GPIO (3.3 V, unos 12 mA). Cada pin mueve un transistor o MOSFET.

#include <ThermaGuard.h>
#include "config.h"

#ifndef PINES_BUZZER
  #define PINES_BUZZER {D5}         // los 4 buzzers en paralelo
#endif
#ifndef BUZZER_NIVEL_ENCENDIDO
  #define BUZZER_NIVEL_ENCENDIDO HIGH
#endif
#ifndef PINES_LED
  #define PINES_LED {D6}            // los 3 LEDs de alta potencia
#endif
#ifndef LED_NIVEL_ENCENDIDO
  #define LED_NIVEL_ENCENDIDO HIGH
#endif
#ifndef DURACION_MS
  #define DURACION_MS 5000
#endif
#ifndef PERIODO_ESTADO_MS
  #define PERIODO_ESTADO_MS 3000    // cada cuánto se imprime la línea [EST]
#endif

// ---------------- PATRONES ----------------
const unsigned long APERTURA_ON_MS = 2000UL;
const unsigned long APERTURA_OFF_MS = 500UL;
const unsigned long ORIENTACION_ON_MS = 500UL;
const unsigned long ORIENTACION_OFF_MS = 500UL;

TGNodoActuadores nodo;

// ---------------- BUZZERS Y LEDS ----------------
const uint8_t pinesBuzzer[] = PINES_BUZZER;
const uint8_t NUM_BUZZERS = sizeof(pinesBuzzer) / sizeof(pinesBuzzer[0]);
const uint8_t pinesLed[] = PINES_LED;
const uint8_t NUM_LEDS = sizeof(pinesLed) / sizeof(pinesLed[0]);

enum Sonido { SONIDO_NINGUNO, SONIDO_ORIENTACION, SONIDO_APERTURA, SONIDO_CONTINUO };

Sonido sonido = SONIDO_NINGUNO;
bool aperturaActiva = false;      // la caja sigue abierta (nodo 3)
bool orientacionActiva = false;   // el contenedor sigue inclinado (nodo 4)
bool buzzersEncendidos = false;   // buzzers y LEDs (van siempre juntos)
unsigned long tCambioBuzzerMs = 0;
unsigned long ultimoEstadoMs = 0;

// Motivo de cada sonido, para imprimirlo en el Serial.
char motivoApertura[80] = "";
char motivoOrientacion[80] = "";
char motivoContinuo[80] = "";

// ---------------- DIAGNÓSTICO ----------------
const char *nombrePin(uint8_t pin) {
  if (pin == D0) return "D0";
  if (pin == D1) return "D1";
  if (pin == D2) return "D2";
  if (pin == D3) return "D3";
  if (pin == D4) return "D4";
  if (pin == D5) return "D5";
  if (pin == D6) return "D6";
  if (pin == D7) return "D7";
  if (pin == D8) return "D8";
  return "GPIO?";
}

const char *textoNivel(uint8_t nivel) {
  return nivel == HIGH ? "HIGH" : "LOW";
}

unsigned long segundos() {
  return millis() / 1000UL;
}

const char *motivoDe(Sonido s) {
  switch (s) {
    case SONIDO_APERTURA:    return motivoApertura;
    case SONIDO_ORIENTACION: return motivoOrientacion;
    case SONIDO_CONTINUO:    return motivoContinuo;
    default:                 return "";
  }
}

const char *patronDe(Sonido s) {
  switch (s) {
    case SONIDO_APERTURA:    return "2 s encendido / 0.5 s apagado hasta que se cierre";
    case SONIDO_ORIENTACION: return "0.5 s encendido / 0.5 s apagado hasta que se enderece";
    case SONIDO_CONTINUO:    return "encendido de corrido 5 s";
    default:                 return "";
  }
}

// Imprime el nivel real de cada pin de actuador (lo que hay en la salida).
void imprimirPines() {
  for (uint8_t i = 0; i < NUM_BUZZERS; i++) {
    Serial.printf(" %s(buzzer)=%s", nombrePin(pinesBuzzer[i]), textoNivel(digitalRead(pinesBuzzer[i])));
  }
  for (uint8_t i = 0; i < NUM_LEDS; i++) {
    Serial.printf(" %s(LED)=%s", nombrePin(pinesLed[i]), textoNivel(digitalRead(pinesLed[i])));
  }
}

// Línea periódica: qué suena, cómo están los pines y qué alarmas siguen activas.
void imprimirEstado() {
  if (millis() - ultimoEstadoMs < PERIODO_ESTADO_MS) return;
  ultimoEstadoMs = millis();

  Serial.printf("[EST] t=%lus | ", segundos());
  if (sonido == SONIDO_NINGUNO) {
    Serial.print("silencio");
  } else {
    Serial.printf("sonando: %s", motivoDe(sonido));
    if (!buzzersEncendidos) Serial.print(" (en la pausa entre pulsos)");
  }
  Serial.print(" |");
  imprimirPines();
  Serial.printf(" | apertura activa: %s | orientacion activa: %s\n",
                aperturaActiva ? "SI" : "no", orientacionActiva ? "SI" : "no");
}

// ---------------- CONTROL DE ACTUADORES ----------------
// Prende o apaga los buzzers y los LEDs al mismo tiempo.
void escribirBuzzers(bool encender) {
  uint8_t nivelBuzzer = encender ? BUZZER_NIVEL_ENCENDIDO
                                 : (BUZZER_NIVEL_ENCENDIDO == HIGH ? LOW : HIGH);
  for (uint8_t i = 0; i < NUM_BUZZERS; i++) {
    digitalWrite(pinesBuzzer[i], nivelBuzzer);
  }
  uint8_t nivelLed = encender ? LED_NIVEL_ENCENDIDO
                              : (LED_NIVEL_ENCENDIDO == HIGH ? LOW : HIGH);
  for (uint8_t i = 0; i < NUM_LEDS; i++) {
    digitalWrite(pinesLed[i], nivelLed);
  }
  buzzersEncendidos = encender;
}

void iniciarBuzzers() {
  for (uint8_t i = 0; i < NUM_BUZZERS; i++) {
    pinMode(pinesBuzzer[i], OUTPUT);
  }
  for (uint8_t i = 0; i < NUM_LEDS; i++) {
    pinMode(pinesLed[i], OUTPUT);
  }
  escribirBuzzers(false);
  sonido = SONIDO_NINGUNO;
}

// Sonido que corresponde a las alarmas que siguen activas (apertura primero).
Sonido sonidoPersistente() {
  if (aperturaActiva) return SONIDO_APERTURA;
  if (orientacionActiva) return SONIDO_ORIENTACION;
  return SONIDO_NINGUNO;
}

void empezarSonido(Sonido nuevo) {
  // Si ya están sonando los mismos pulsos, no se reinician.
  if (nuevo == sonido && nuevo != SONIDO_CONTINUO) return;

  if (nuevo == SONIDO_NINGUNO) {
    Serial.printf("[ACT] t=%lus <<< SILENCIO: buzzers y LEDs apagados\n", segundos());
  } else {
    Serial.printf("[ACT] t=%lus >>> SUENA: %s (%s)\n", segundos(), motivoDe(nuevo), patronDe(nuevo));
  }

  // Si los pulsos vienen después de otro sonido, empiezan con su pausa para
  // que se distinga el cambio; si vienen del silencio, suenan de inmediato.
  bool despuesDeOtro = (sonido != SONIDO_NINGUNO);
  bool pulsos = (nuevo == SONIDO_APERTURA || nuevo == SONIDO_ORIENTACION);
  sonido = nuevo;
  escribirBuzzers(nuevo != SONIDO_NINGUNO && !(pulsos && despuesDeOtro));
  tCambioBuzzerMs = millis();
}

// Cambia a los pulsos que tocan, salvo que esté sonando una alarma de DURACION_MS
// (al terminar, actualizarBuzzers() pasa solo a la que siga activa).
void actualizarSonidoPersistente() {
  if (sonido != SONIDO_CONTINUO) empezarSonido(sonidoPersistente());
}

void pulsar(unsigned long ahora, unsigned long onMs, unsigned long offMs) {
  if (buzzersEncendidos && ahora - tCambioBuzzerMs >= onMs) {
    escribirBuzzers(false);
    tCambioBuzzerMs = ahora;
  } else if (!buzzersEncendidos && ahora - tCambioBuzzerMs >= offMs) {
    escribirBuzzers(true);
    tCambioBuzzerMs = ahora;
  }
}

// Se llama en cada loop(). Avanza el sonido sin bloquear.
void actualizarBuzzers() {
  unsigned long ahora = millis();
  switch (sonido) {
    case SONIDO_APERTURA:
      pulsar(ahora, APERTURA_ON_MS, APERTURA_OFF_MS);
      break;
    case SONIDO_ORIENTACION:
      pulsar(ahora, ORIENTACION_ON_MS, ORIENTACION_OFF_MS);
      break;
    case SONIDO_CONTINUO:
      if (ahora - tCambioBuzzerMs >= DURACION_MS) {
        Serial.printf("[ACT] t=%lus terminaron los %lu s de: %s\n",
                      segundos(), (unsigned long)(DURACION_MS / 1000), motivoContinuo);
        empezarSonido(sonidoPersistente());   // regresa a la apertura u orientación si siguen
      }
      break;
    default:
      break;
  }
}

// ---------------- FUNCIONES DE LA PLANTILLA THERMAGUARD ----------------
// La biblioteca la llama una vez por cada alarma nueva. Impacto, batería y
// sin_comunicacion no llegan aquí (sinActuar en setup()).
// valor NAN = alarma retomada por latido (ThermaGuard 3.4.2): sigue activa en el
// sensor pero este nodo no la tenía (se reinició o se perdió el mensaje).
void actuar(uint8_t tipo, uint8_t origen, float valor) {
  bool retomada = isnan(valor);
  if (retomada) {
    Serial.printf("[ACT] t=%lus ALERTA retomada por latido: %s del nodo %u sigue activa\n",
                  segundos(), tgTextoAlarma(tipo), origen);
  } else {
    Serial.printf("[ACT] t=%lus ALERTA recibida: %s del nodo %u (valor %.2f)\n",
                  segundos(), tgTextoAlarma(tipo), origen, valor);
  }

  switch (tipo) {
    case TG_AL_APERTURA:
      snprintf(motivoApertura, sizeof(motivoApertura),
               retomada ? "APERTURA - el nodo %u sigue con la caja abierta (retomada)"
                        : "APERTURA - el nodo %u detecto luz (caja abierta)", origen);
      aperturaActiva = true;
      actualizarSonidoPersistente();
      break;

    case TG_AL_ORIENTACION:
      if (retomada) {
        snprintf(motivoOrientacion, sizeof(motivoOrientacion),
                 "ORIENTACION - el nodo %u sigue inclinado (retomada)", origen);
      } else {
        snprintf(motivoOrientacion, sizeof(motivoOrientacion),
                 "ORIENTACION - el nodo %u esta inclinado %.1f grados (mas de 5 s)", origen, valor);
      }
      orientacionActiva = true;
      actualizarSonidoPersistente();
      break;

    case TG_AL_TEMPERATURA:
      if (retomada) {   // aviso de 5 s: ya sono cuando empezo, no se repite
        Serial.printf("[ACT] t=%lus temperatura del nodo %u sigue fuera de rango (no se repite el aviso)\n",
                      segundos(), origen);
        break;
      }
      snprintf(motivoContinuo, sizeof(motivoContinuo),
               "TEMPERATURA - el nodo %u mide %.1f C, fuera de %.0f a %.0f C",
               origen, valor, TG_TEMP_ALARMA_MIN, TG_TEMP_ALARMA_MAX);
      empezarSonido(SONIDO_CONTINUO);
      break;

    default:   // no debería llegar (los demás tipos están en sinActuar)
      if (retomada) break;
      snprintf(motivoContinuo, sizeof(motivoContinuo),
               "%s - nodo %u, valor %.2f", tgTextoAlarma(tipo), origen, valor);
      empezarSonido(SONIDO_CONTINUO);
      break;
  }
}

// La biblioteca la llama cuando una alarma activa termina (latido del nodo)
// o cuando ese nodo pierde comunicación.
void terminar(uint8_t tipo, uint8_t origen) {
  if (tipo == TG_AL_APERTURA) {
    aperturaActiva = false;
    Serial.printf("[ACT] t=%lus fin de APERTURA: el nodo %u avisa que la caja se cerro\n", segundos(), origen);
  } else if (tipo == TG_AL_ORIENTACION) {
    orientacionActiva = false;
    Serial.printf("[ACT] t=%lus fin de ORIENTACION: el nodo %u avisa que se enderezo\n", segundos(), origen);
  } else {
    return;
  }
  actualizarSonidoPersistente();
}

float leerBateria() {
  // TODO: ajustar al divisor de voltaje de la placa. NAN si no hay batería.
  return NAN;
}

void setup() {
  Serial.begin(115200);
  iniciarBuzzers();
  delay(200);

  Serial.println();
  Serial.println("[INIT] Nodo 5 (actuadores) arrancando");
  Serial.printf("[INIT] Motivo del ultimo reinicio: %s\n", ESP.getResetReason().c_str());
  Serial.print("[INIT] Buzzers:");
  for (uint8_t i = 0; i < NUM_BUZZERS; i++) Serial.printf(" %s", nombrePin(pinesBuzzer[i]));
  Serial.printf(" (encienden con %s) | LEDs:", textoNivel(BUZZER_NIVEL_ENCENDIDO));
  for (uint8_t i = 0; i < NUM_LEDS; i++) Serial.printf(" %s", nombrePin(pinesLed[i]));
  Serial.printf(" (encienden con %s)\n", textoNivel(LED_NIVEL_ENCENDIDO));
  Serial.print("[INIT] Actuadores APAGADOS ahora:");
  imprimirPines();
  Serial.println();
  Serial.println("[INIT] Si en este momento suenan los buzzers, el ruido NO es una alarma:");
  Serial.println("[INIT] revisar cableado/transistor o cambiar BUZZER_NIVEL_ENCENDIDO en config.h.");
  Serial.println("[INIT] Suenan: apertura, orientacion y temperatura. No suenan: impacto, bateria, sin_comunicacion.");

  TGConfig cfg;
  cfg.nodoId      = NODO_ID;
  cfg.wifiSsid    = WIFI_SSID;
  cfg.wifiPass    = WIFI_PASS;
  cfg.intervaloMs = INTERVALO_MS;

  nodo.alTerminar(terminar);
  // Solo se registran (dashboard), no suenan:
  nodo.sinActuar(TG_AL_IMPACTO);
  nodo.sinActuar(TG_AL_BATERIA);
  nodo.sinActuar(TG_AL_SIN_COMUNICACION);
  if (!nodo.begin(cfg, actuar, leerBateria)) {
    Serial.println("Revisar config.h");
  }
}

void loop() {
  nodo.loop();         // Sin delay() largos: Wi-Fi, MQTT y ESP-NOW dependen de esto
  actualizarBuzzers();
  imprimirEstado();
}

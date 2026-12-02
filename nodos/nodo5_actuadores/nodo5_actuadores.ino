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
// Requiere ThermaGuard 3.4 en todas las placas.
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
void actuar(uint8_t tipo, uint8_t origen, float valor) {
  Serial.printf("ALERTA %s (nodo %u, valor %.2f)\n", tgTextoAlarma(tipo), origen, valor);

  switch (tipo) {
    case TG_AL_APERTURA:
      aperturaActiva = true;
      Serial.println(F("[ACT] Apertura: 2 s / 0.5 s hasta que se cierre"));
      actualizarSonidoPersistente();
      break;

    case TG_AL_ORIENTACION:
      orientacionActiva = true;
      Serial.println(F("[ACT] Orientacion: 0.5 s / 0.5 s hasta que se enderece"));
      actualizarSonidoPersistente();
      break;

    default:   // temperatura
      Serial.printf("[ACT] %s: %lu s de corrido\n", tgTextoAlarma(tipo), (unsigned long)(DURACION_MS / 1000));
      empezarSonido(SONIDO_CONTINUO);
      break;
  }
}

// La biblioteca la llama cuando una alarma activa termina (latido del nodo)
// o cuando ese nodo pierde comunicación.
void terminar(uint8_t tipo, uint8_t origen) {
  if (tipo == TG_AL_APERTURA) {
    aperturaActiva = false;
    Serial.printf("[ACT] Apertura terminada (nodo %u)\n", origen);
  } else if (tipo == TG_AL_ORIENTACION) {
    orientacionActiva = false;
    Serial.printf("[ACT] Orientacion terminada (nodo %u)\n", origen);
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
}

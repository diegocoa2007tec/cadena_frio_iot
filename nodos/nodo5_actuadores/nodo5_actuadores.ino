// Nodo 5 (actuadores) ThermaGuard-IoT — 4 buzzers activos de 5 V
//
// ESP-NOW es la única ruta que dispara los actuadores. La biblioteca recibe las
// alarmas de los nodos 1 a 4, detecta los nodos que dejan de mandar latidos
// (sin_comunicacion), revisa la batería propia y deja evidencia por MQTT
// (estado "actuando:<tipo>"). Aquí solo se decide qué hacen los buzzers.
//
// Patrones de los 4 buzzers (suenan juntos, sin delay()):
//   - Orientación (código 4): pulsos de 0.5 s encendido / 0.5 s apagado
//     mientras el contenedor siga inclinado. Se detiene cuando el latido del
//     nodo 4 avisa que la alarma terminó, o si el nodo 4 pierde comunicación.
//   - Cualquier otra alarma: encendidos de corrido DURACION_MS (como la
//     plantilla). Si la orientación sigue activa, los pulsos vuelven al terminar.
//
// Requiere ThermaGuard 3.2 en todas las placas (el latido lleva las alarmas activas).
//
// Al arrancar imprime por Serial su MAC: esa es la que va en MAC_ACTUADORES
// del config.h de los nodos sensores.
//
// Hardware: los buzzers de 5 V no van directo al GPIO (3.3 V, unos 12 mA).
// Cada pin mueve un transistor o MOSFET que conmuta los 5 V.

#include <ThermaGuard.h>
#include "config.h"

#ifndef PINES_BUZZER
  #define PINES_BUZZER {D1, D2, D5, D6}
#endif
#ifndef BUZZER_NIVEL_ENCENDIDO
  #define BUZZER_NIVEL_ENCENDIDO HIGH
#endif
#ifndef DURACION_MS
  #define DURACION_MS 5000
#endif

// ---------------- PATRÓN DE ORIENTACIÓN (CÓDIGO 4) ----------------
const unsigned long ORIENTACION_ON_MS = 500UL;
const unsigned long ORIENTACION_OFF_MS = 500UL;

TGNodoActuadores nodo;

// ---------------- BUZZERS ----------------
const uint8_t pinesBuzzer[] = PINES_BUZZER;
const uint8_t NUM_BUZZERS = sizeof(pinesBuzzer) / sizeof(pinesBuzzer[0]);

enum PatronBuzzer { PATRON_NINGUNO, PATRON_ORIENTACION, PATRON_CONTINUO };

PatronBuzzer patron = PATRON_NINGUNO;
bool orientacionActiva = false;     // el nodo 4 sigue inclinado
bool buzzersEncendidos = false;
unsigned long tCambioBuzzerMs = 0;

void escribirBuzzers(bool encender) {
  uint8_t nivel = encender ? BUZZER_NIVEL_ENCENDIDO
                           : (BUZZER_NIVEL_ENCENDIDO == HIGH ? LOW : HIGH);
  for (uint8_t i = 0; i < NUM_BUZZERS; i++) {
    digitalWrite(pinesBuzzer[i], nivel);
  }
  buzzersEncendidos = encender;
}

void iniciarBuzzers() {
  for (uint8_t i = 0; i < NUM_BUZZERS; i++) {
    pinMode(pinesBuzzer[i], OUTPUT);
  }
  escribirBuzzers(false);
  patron = PATRON_NINGUNO;
}

void empezarPatron(PatronBuzzer nuevo) {
  patron = nuevo;
  escribirBuzzers(nuevo != PATRON_NINGUNO);
  tCambioBuzzerMs = millis();
}

// Se llama en cada loop(). Avanza el patrón sin bloquear.
void actualizarBuzzers() {
  unsigned long ahora = millis();

  switch (patron) {
    case PATRON_ORIENTACION:
      if (buzzersEncendidos && ahora - tCambioBuzzerMs >= ORIENTACION_ON_MS) {
        escribirBuzzers(false);
        tCambioBuzzerMs = ahora;
      } else if (!buzzersEncendidos && ahora - tCambioBuzzerMs >= ORIENTACION_OFF_MS) {
        escribirBuzzers(true);
        tCambioBuzzerMs = ahora;
      }
      break;

    case PATRON_CONTINUO:
      if (ahora - tCambioBuzzerMs >= DURACION_MS) {
        // Si el contenedor sigue inclinado, regresan los pulsos de orientación.
        empezarPatron(orientacionActiva ? PATRON_ORIENTACION : PATRON_NINGUNO);
      }
      break;

    default:
      break;
  }
}

// ---------------- FUNCIONES DE LA PLANTILLA THERMAGUARD ----------------
// La biblioteca la llama una vez por cada alarma nueva.
void actuar(uint8_t tipo, uint8_t origen, float valor) {
  Serial.printf("ALERTA %s (nodo %u, valor %.2f)\n", tgTextoAlarma(tipo), origen, valor);

  if (tipo == TG_AL_ORIENTACION) {
    orientacionActiva = true;
    Serial.println(F("[ACT] Orientacion: pulsos de 0.5 s hasta que se enderece"));
    // Si está sonando otra alarma, los pulsos empiezan cuando termine.
    if (patron != PATRON_CONTINUO) empezarPatron(PATRON_ORIENTACION);
    return;
  }

  // Resto de las alarmas: igual que la plantilla, encendidos de corrido.
  empezarPatron(PATRON_CONTINUO);
}

// La biblioteca la llama cuando una alarma activa termina (latido del nodo)
// o cuando ese nodo pierde comunicación.
void terminar(uint8_t tipo, uint8_t origen) {
  if (tipo != TG_AL_ORIENTACION) return;
  Serial.printf("[ACT] Orientacion terminada (nodo %u): se apagan los buzzers\n", origen);
  orientacionActiva = false;
  if (patron == PATRON_ORIENTACION) empezarPatron(PATRON_NINGUNO);
}

float leerBateria() {
  // TODO: ajustar al divisor de voltaje de la placa. NAN si no hay batería.
  return NAN;
}

void setup() {
  Serial.begin(115200);
  delay(200);
  iniciarBuzzers();

  TGConfig cfg;
  cfg.nodoId      = NODO_ID;
  cfg.wifiSsid    = WIFI_SSID;
  cfg.wifiPass    = WIFI_PASS;
  cfg.intervaloMs = INTERVALO_MS;

  nodo.alTerminar(terminar);
  if (!nodo.begin(cfg, actuar, leerBateria)) {
    Serial.println("Revisar config.h");
  }
}

void loop() {
  nodo.loop();         // Sin delay() largos: Wi-Fi, MQTT y ESP-NOW dependen de esto
  actualizarBuzzers();
}

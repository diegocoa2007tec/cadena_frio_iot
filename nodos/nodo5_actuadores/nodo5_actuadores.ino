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
//   - Apertura / luz (código 2, nodo 3) y orientación (código 4, nodo 4): el
//     mismo patrón, 0.5 s encendido / 0.5 s apagado, mientras la caja siga
//     abierta o el contenedor siga inclinado. Cuál de las dos fue se distingue
//     en el tablero (alarma del nodo 3 o del nodo 4 y estado actuando:<tipo>)
//     y en el Serial ([ACT] >>> SUENA: APERTURA... u ORIENTACION...).
//   - Temperatura (1), impacto (3), batería (5) y sin_comunicacion (6): sin
//     sonido (sinActuar en setup()). Se siguen detectando y llegan al tablero
//     por MQTT, pero el nodo 5 no las actúa.
//
// Los pulsos se detienen cuando el latido del nodo avisa que la alarma terminó,
// o si ese nodo pierde comunicación. Si la caja está abierta y el contenedor
// inclinado a la vez y una de las dos termina, los pulsos siguen sin cortarse.
//
// Si el nodo 5 se reinicia (por ejemplo, una caída de voltaje al sonar), pierde
// qué alarmas estaban sonando, y el nodo sensor no repite la alarma mientras siga
// la condición. Desde ThermaGuard 3.4.2 el latido del sensor (cada 10 s) la trae
// de vuelta: actuar() llega con valor NAN y los pulsos vuelven a sonar.
//
// Diagnóstico por Monitor Serie (115200):
//   [ACT] >>> SUENA: <qué alarma, de qué nodo y por qué>   cuando empieza a sonar
//   [ACT] <<< SILENCIO                                     cuando se calla
//   [EST] cada 3 s: qué está sonando, nivel real de los pines y alarmas activas
//   [RED] cada 3 s: Wi-Fi, canal, señal, MQTT y hora. Si MQTT no está conectado,
//         el nodo 5 no aparece en línea en el tablero aunque los buzzers suenen.
//   Si los buzzers suenan pero [EST] dice "silencio" y D5=LOW, el ruido NO viene
//   de una alarma: revisar el cableado o BUZZER_NIVEL_ENCENDIDO.
//   [INIT] Motivo del ultimo reinicio: si dice "Power On" o "External System" sin
//   que nadie haya desconectado la placa, fue una caída de voltaje.
//
// Requiere ThermaGuard 3.4.3 en esta placa (los nodos 1 a 4 pueden seguir en 3.4.1).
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
#ifndef PERIODO_ESTADO_MS
  #define PERIODO_ESTADO_MS 3000    // cada cuánto se imprime la línea [EST]
#endif

// ---------------- PATRONES ----------------
// Apertura y orientación usan el mismo patrón (antes la apertura era 2 s / 0.5 s).
const unsigned long PULSO_ON_MS = 500UL;
const unsigned long PULSO_OFF_MS = 500UL;

TGNodoActuadores nodo;

// ---------------- BUZZERS Y LEDS ----------------
const uint8_t pinesBuzzer[] = PINES_BUZZER;
const uint8_t NUM_BUZZERS = sizeof(pinesBuzzer) / sizeof(pinesBuzzer[0]);
const uint8_t pinesLed[] = PINES_LED;
const uint8_t NUM_LEDS = sizeof(pinesLed) / sizeof(pinesLed[0]);

enum Sonido { SONIDO_NINGUNO, SONIDO_ORIENTACION, SONIDO_APERTURA };

Sonido sonido = SONIDO_NINGUNO;
bool aperturaActiva = false;      // la caja sigue abierta (nodo 3)
bool orientacionActiva = false;   // el contenedor sigue inclinado (nodo 4)
bool buzzersEncendidos = false;   // buzzers y LEDs (van siempre juntos)
unsigned long tCambioBuzzerMs = 0;
unsigned long ultimoEstadoMs = 0;

// Último motivo de desconexión del Wi-Fi (código del SDK), para el diagnóstico.
WiFiEventHandler alDesconectarWifi;
volatile uint8_t motivoWifi = 0;

// Motivo de cada sonido, para imprimirlo en el Serial.
char motivoApertura[80] = "";
char motivoOrientacion[80] = "";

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
    default:                 return "";
  }
}

const char *patronDe(Sonido s) {
  switch (s) {
    case SONIDO_APERTURA:    return "0.5 s encendido / 0.5 s apagado hasta que se cierre";
    case SONIDO_ORIENTACION: return "0.5 s encendido / 0.5 s apagado hasta que se enderece";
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

  // Red: sin esto no llega nada al tablero (los buzzers funcionan igual por ESP-NOW).
  if (WiFi.status() == WL_CONNECTED) {
    Serial.printf("[RED] Wi-Fi conectado | canal %d%s | AP %s | RSSI %d dBm | IP %s | MQTT: %s | hora NTP: %s | pendientes: %u\n",
                  WiFi.channel(), WiFi.channel() == TG_CANAL_ESPNOW ? "" : " (NO es el de ESP-NOW!)",
                  WiFi.BSSIDstr().c_str(), WiFi.RSSI(), WiFi.localIP().toString().c_str(),
                  nodo.mqttConectado() ? "conectado" : "NO conectado",
                  nodo.relojSincronizado() ? "si" : "no", (unsigned)nodo.pendientes());
  } else {
    uint8_t m = motivoWifi;
    const char *pista = (m == 202) ? "la red rechazo la autenticacion (contrasena o MAC bloqueada)"
                      : (m == 15 || m == 204 || m == 2) ? "fallo el intercambio de llaves (revisar WIFI_PASS)"
                      : (m == 201) ? "no encuentra la red (WIFI_SSID o senal)"
                      : (m == 0) ? "todavia sin intento" : "ver codigo";
    Serial.printf("[RED] Wi-Fi NO conectado (estado %d, motivo %u: %s) | MQTT: NO conectado\n",
                  (int)WiFi.status(), m, pista);
  }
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
  if (nuevo == sonido) return;

  if (nuevo == SONIDO_NINGUNO) {
    Serial.printf("[ACT] t=%lus <<< SILENCIO: buzzers y LEDs apagados\n", segundos());
  } else {
    Serial.printf("[ACT] t=%lus >>> SUENA: %s (%s)\n", segundos(), motivoDe(nuevo), patronDe(nuevo));
  }

  // De apertura a orientación (o al revés) el patrón es el mismo: solo cambia
  // el motivo y los pulsos siguen sin cortarse.
  bool veniaDePulsos = (sonido != SONIDO_NINGUNO);
  sonido = nuevo;
  if (nuevo != SONIDO_NINGUNO && veniaDePulsos) return;

  // Del silencio, los pulsos empiezan de inmediato; al terminar, se apaga todo.
  escribirBuzzers(nuevo != SONIDO_NINGUNO);
  tCambioBuzzerMs = millis();
}

// Pone los pulsos que tocan según las alarmas que siguen activas.
void actualizarSonidoPersistente() {
  empezarSonido(sonidoPersistente());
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
    case SONIDO_ORIENTACION:
      pulsar(ahora, PULSO_ON_MS, PULSO_OFF_MS);
      break;
    default:
      break;
  }
}

// ---------------- FUNCIONES DE LA PLANTILLA THERMAGUARD ----------------
// La biblioteca la llama una vez por cada alarma nueva. Temperatura, impacto,
// batería y sin_comunicacion no llegan aquí (sinActuar en setup()).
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

    default:   // no debería llegar (los demás tipos están en sinActuar): no suena
      Serial.printf("[ACT] t=%lus %s sin sonido\n", segundos(), tgTextoAlarma(tipo));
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
  Serial.printf("[INIT] MAC de esta placa: %s (debe ser la MAC_ACTUADORES de los nodos 1 a 4)\n",
                WiFi.macAddress().c_str());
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
  Serial.println("[INIT] Suenan (mismo patron): apertura y orientacion. No suenan: temperatura, impacto, bateria, sin_comunicacion.");

  TGConfig cfg;
  cfg.nodoId      = NODO_ID;
  cfg.wifiSsid    = WIFI_SSID;
  cfg.wifiPass    = WIFI_PASS;
  cfg.intervaloMs = INTERVALO_MS;
  // Tec-IoT tiene puntos de acceso en varios canales (el nodo 5 llegó a amarrarse
  // a uno en el canal 1). ESP-NOW necesita el canal de los demás nodos: solo se
  // conecta a un punto de acceso en el canal 6 (ThermaGuard 3.4.3).
  cfg.canalWifi   = TG_CANAL_ESPNOW;

  alDesconectarWifi = WiFi.onStationModeDisconnected([](const WiFiEventStationModeDisconnected &e) {
    motivoWifi = e.reason;
  });
  Serial.printf("[INIT] Wi-Fi: SSID \"%s\", contrasena de %u caracteres\n", WIFI_SSID, (unsigned)strlen(WIFI_PASS));

  nodo.alTerminar(terminar);
  // Solo se registran (dashboard), no suenan:
  nodo.sinActuar(TG_AL_TEMPERATURA);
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

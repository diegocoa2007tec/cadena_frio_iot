// ThermaGuard - nodo de cadena de frío (NodeMCU 1.0 ESP-12E / ESP8266)
//
// Un solo firmware para los 5 nodos: NODO_ID en config.h elige sensores,
// tópico y client_id. Publica una línea JSON por lectura con QoS 1 y
// muestra el PUBACK en el monitor serial (115200).
//
// Pines usados (NodeMCU):
//   Nodo 1  DHT22 datos D3 (GPIO0)          actuador LED    D7 (GPIO13)
//   Nodo 2  MPU6050 SCL D1, SDA D2          actuador LED    D7 (GPIO13)
//   Nodo 3  reed D5 (pull-up), LDR DO D6    actuador buzzer D7 (GPIO13)
//   Nodo 4  HC-SR04P trig D5, echo D6       actuador LED    D7 (GPIO13)
//   Nodo 5  PIR AM312 D5                    actuador LED    D7 (GPIO13)
//   Batería (opcional) A0
// D7 no interviene en el arranque (no es GPIO0/2/15) y no es GPIO16.

#include <ESP8266WiFi.h>
#include <Ticker.h>
#include <LittleFS.h>
#include <time.h>
#include <AsyncMqttClient.h>
#include <ArduinoJson.h>
#include "config.h"

#if NODO_ID == 1
#include <DHT.h>
#elif NODO_ID == 2
#include <Wire.h>
#endif

#if NODO_ID < 1 || NODO_ID > 5
#error "NODO_ID debe ser de 1 a 5"
#endif

// ------------------------------------------------------------ constantes

#define PIN_ACTUADOR D7            // GPIO13, LED o buzzer activo (HIGH = encendido)
#define ALARMA_DURACION_MS 10000UL
#define SEQ_GUARDAR_CADA 10
#define SEQ_SALTO_ARRANQUE 100
#define ARCHIVO_SEQ "/seq.txt"
#define EPOCH_VALIDO 1700000000L   // antes de esto el reloj no está sincronizado

// Batería: A0 del NodeMCU mide 0-3.2 V con su divisor interno (220k/100k).
// Con una resistencia extra de 100k en serie, el máximo sube a ~4.2 V.
#ifndef BAT_VMAX
#define BAT_VMAX 4.2f
#endif

#if NODO_ID == 1
#define PIN_DHT D3                 // GPIO0: el pull-up del DHT22 lo deja en HIGH al arrancar
#define TEMP_MIN 2.0f
#define TEMP_MAX 8.0f
DHT dht(PIN_DHT, DHT22);
int fueraDeRango = 0;              // lecturas seguidas fuera de 2-8 °C
#elif NODO_ID == 2
#define MPU_ADDR 0x68
#define ACCEL_MAX_G 3.0f
#define INCLINACION_MAX 45.0f
#define MPU_LSB_POR_G 4096.0f      // rango ±8 g
bool mpuOk = false;
#elif NODO_ID == 3
#define PIN_REED D5                // imán cerca (cerrado) = LOW; abierto = HIGH
#define PIN_LDR D6                 // módulo LDR: DO en LOW cuando hay luz
#define LDR_ACTIVO_BAJO 1          // pon 0 si tu módulo da HIGH con luz
#elif NODO_ID == 4
#define PIN_TRIG D5
#define PIN_ECHO D6
#define DISTANCIA_CAMBIO_MAX 3.0f
float distanciaAnterior = NAN;
#elif NODO_ID == 5
#define PIN_PIR D5
#endif

// ------------------------------------------------------------ estado

AsyncMqttClient mqtt;
Ticker mqttReconexion;
WiFiEventHandler alConectarWifi;
WiFiEventHandler alPerderWifi;

char clientId[64];
char topico[160];
uint32_t seq = 0;
uint32_t lecturasDesdeGuardado = 0;
unsigned long ultimaLectura = 0;
unsigned long alarmaHasta = 0;
bool alarmaActiva = false;
bool ntpAnunciado = false;
bool setupListo = false;          // MQTT conecta hasta después de NTP (log en orden)

#define LOG(...) do { Serial.printf("[NODO %d] ", NODO_ID); Serial.printf(__VA_ARGS__); Serial.println(); } while (0)

// ------------------------------------------------------------ seq en LittleFS

uint32_t leerSeqGuardado() {
  if (!LittleFS.exists(ARCHIVO_SEQ)) return 0;
  File f = LittleFS.open(ARCHIVO_SEQ, "r");
  if (!f) return 0;
  uint32_t v = (uint32_t)strtoul(f.readString().c_str(), nullptr, 10);
  f.close();
  return v;
}

bool guardarSeq(uint32_t v) {
  File f = LittleFS.open(ARCHIVO_SEQ, "w");
  if (!f) {
    LOG("ERROR no se pudo escribir %s", ARCHIVO_SEQ);
    return false;
  }
  f.print(v);
  f.close();
  return true;
}

void iniciarSeq() {
  uint32_t guardado = leerSeqGuardado();
  seq = guardado + SEQ_SALTO_ARRANQUE;
  guardarSeq(seq);
  LOG("seq guardado=%u, arranca en %u", guardado, seq);
}

// ------------------------------------------------------------ tiempo

bool relojSincronizado() {
  return time(nullptr) > EPOCH_VALIDO;
}

void timestampUtc(char *buf, size_t n) {
  time_t ahora = time(nullptr);
  struct tm t;
  gmtime_r(&ahora, &t);
  strftime(buf, n, "%Y-%m-%dT%H:%M:%SZ", &t);
}

void revisarNtp() {
  if (!ntpAnunciado && relojSincronizado()) {
    char ts[25];
    timestampUtc(ts, sizeof(ts));
    LOG("NTP ok %s", ts);
    ntpAnunciado = true;
  }
}

// ------------------------------------------------------------ MQTT

void conectarMqtt() {
  if (WiFi.isConnected() && !mqtt.connected()) {
    LOG("Conectando a MQTT %s:%d ...", MQTT_HOST, MQTT_PORT);
    mqtt.connect();
  }
}

void mqttConectado(bool sesionPresente) {
  (void)sesionPresente;
  LOG("MQTT conectado a %s:%d client_id=%s", MQTT_HOST, MQTT_PORT, clientId);
}

void mqttDesconectado(AsyncMqttClientDisconnectReason razon) {
  LOG("MQTT desconectado (razon=%d), reintento en 3 s", (int)razon);
  if (WiFi.isConnected()) mqttReconexion.once(3, conectarMqtt);
}

void mqttPuback(uint16_t packetId) {
  LOG("PUBACK packetId=%u", packetId);
}

// ------------------------------------------------------------ Wi-Fi

void wifiConectado(const WiFiEventStationModeGotIP &e) {
  LOG("WiFi conectado IP=%s", e.ip.toString().c_str());
  if (setupListo) mqttReconexion.once(1, conectarMqtt);
}

void wifiPerdido(const WiFiEventStationModeDisconnected &e) {
  LOG("WiFi desconectado (razon=%d), reconectando...", (int)e.reason);
  mqttReconexion.detach();   // el SDK reconecta el Wi-Fi solo (setAutoReconnect)
}

// ------------------------------------------------------------ sensores

void iniciarSensores() {
#if NODO_ID == 1
  dht.begin();
#elif NODO_ID == 2
  Wire.begin(D2, D1);                 // SDA, SCL
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(0x6B); Wire.write(0x00); // PWR_MGMT_1: despertar
  mpuOk = (Wire.endTransmission() == 0);
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(0x1C); Wire.write(0x10); // ACCEL_CONFIG: ±8 g
  Wire.endTransmission();
  LOG(mpuOk ? "MPU6050 ok" : "ERROR MPU6050 no responde en 0x68");
#elif NODO_ID == 3
  pinMode(PIN_REED, INPUT_PULLUP);
  pinMode(PIN_LDR, INPUT);
#elif NODO_ID == 4
  pinMode(PIN_TRIG, OUTPUT);
  digitalWrite(PIN_TRIG, LOW);
  pinMode(PIN_ECHO, INPUT);
#elif NODO_ID == 5
  pinMode(PIN_PIR, INPUT);
#endif
}

// Llena doc con las variables del nodo, imprime la lectura y devuelve
// true si hay alarma. Una variable que no se pudo leer no se manda.
bool leerSensores(JsonDocument &doc, String &texto, String &motivo) {
  bool alarma = false;
#if NODO_ID == 1
  float temp = dht.readTemperature();
  float hum = dht.readHumidity();
  if (isnan(temp) || isnan(hum)) {
    texto = "ERROR DHT22 sin lectura";
    return false;
  }
  doc["temp"] = serialized(String(temp, 1));
  doc["hum"] = serialized(String(hum, 1));
  texto = "temp=" + String(temp, 1) + " hum=" + String(hum, 1);
  if (temp < TEMP_MIN || temp > TEMP_MAX) fueraDeRango++;
  else fueraDeRango = 0;
  if (fueraDeRango >= 2) {
    alarma = true;
    motivo = "temp=" + String(temp, 1) + " fuera de 2-8 C por " + String(fueraDeRango) + " lecturas seguidas";
  }
#elif NODO_ID == 2
  if (!mpuOk) {
    texto = "ERROR MPU6050 sin lectura";
    return false;
  }
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(0x3B);
  if (Wire.endTransmission(false) != 0 || Wire.requestFrom(MPU_ADDR, 6) != 6) {
    texto = "ERROR MPU6050 sin lectura";
    return false;
  }
  int16_t rx = (Wire.read() << 8) | Wire.read();
  int16_t ry = (Wire.read() << 8) | Wire.read();
  int16_t rz = (Wire.read() << 8) | Wire.read();
  float ax = rx / MPU_LSB_POR_G, ay = ry / MPU_LSB_POR_G, az = rz / MPU_LSB_POR_G;
  float accel = sqrtf(ax * ax + ay * ay + az * az);
  // Ángulo entre el eje Z del sensor y la vertical: 0° = plano, 180° = de cabeza.
  float inclinacion = accel > 0.01f ? acosf(constrain(az / accel, -1.0f, 1.0f)) * 180.0f / PI : 0.0f;
  doc["accel"] = serialized(String(accel, 2));
  doc["inclinacion"] = serialized(String(inclinacion, 1));
  texto = "accel=" + String(accel, 2) + " inclinacion=" + String(inclinacion, 1);
  if (accel > ACCEL_MAX_G || inclinacion > INCLINACION_MAX) {
    alarma = true;
    motivo = "accel=" + String(accel, 2) + "g inclinacion=" + String(inclinacion, 1) + " grados";
  }
#elif NODO_ID == 3
  int apertura = digitalRead(PIN_REED) == HIGH ? 1 : 0;
  int luz = (digitalRead(PIN_LDR) == (LDR_ACTIVO_BAJO ? LOW : HIGH)) ? 1 : 0;
  doc["apertura"] = apertura;
  doc["luz"] = luz;
  texto = "apertura=" + String(apertura) + " luz=" + String(luz);
  if (apertura == 1) {
    alarma = true;
    motivo = "contenedor abierto (luz=" + String(luz) + ")";
  }
#elif NODO_ID == 4
  digitalWrite(PIN_TRIG, LOW);
  delayMicroseconds(2);
  digitalWrite(PIN_TRIG, HIGH);
  delayMicroseconds(10);
  digitalWrite(PIN_TRIG, LOW);
  unsigned long us = pulseIn(PIN_ECHO, HIGH, 30000UL);  // ~5 m máximo
  float distancia = us / 58.0f;
  if (us == 0 || distancia < 2.0f || distancia > 400.0f) {
    texto = "ERROR HC-SR04P fuera de rango (us=" + String(us) + ")";
    return false;
  }
  doc["distancia"] = serialized(String(distancia, 1));
  texto = "distancia=" + String(distancia, 1);
  if (!isnan(distanciaAnterior) && fabsf(distancia - distanciaAnterior) > DISTANCIA_CAMBIO_MAX) {
    alarma = true;
    motivo = "distancia cambio de " + String(distanciaAnterior, 1) + " a " + String(distancia, 1) + " cm";
  }
  distanciaAnterior = distancia;
#elif NODO_ID == 5
  int presencia = digitalRead(PIN_PIR) == HIGH ? 1 : 0;
  doc["presencia"] = presencia;
  texto = "presencia=" + String(presencia);
  if (presencia == 1) {
    alarma = true;
    motivo = "presencia detectada";
  }
#endif

#if USAR_BATERIA
  float bat = analogRead(A0) / 1023.0f * BAT_VMAX;
  if (bat >= 2.5f && bat <= 4.3f) {          // rango que acepta la API
    doc["bat"] = serialized(String(bat, 2));
    texto += " bat=" + String(bat, 2);
  } else {
    texto += " bat=" + String(bat, 2) + "(fuera de rango, no se manda)";
  }
#endif
  return alarma;
}

// ------------------------------------------------------------ ciclo

void activarAlarma(const String &motivo) {
  LOG("ALARMA %s", motivo.c_str());
  alarmaHasta = millis() + ALARMA_DURACION_MS;
  alarmaActiva = true;
  digitalWrite(PIN_ACTUADOR, HIGH);
}

void atenderActuador() {
  if (alarmaActiva && (long)(millis() - alarmaHasta) >= 0) {
    alarmaActiva = false;
    digitalWrite(PIN_ACTUADOR, LOW);
  }
}

void tomarYPublicar() {
  JsonDocument doc;
  String texto, motivo;

  seq++;
  char ts[25];
  timestampUtc(ts, sizeof(ts));
  doc["nodo_id"] = NODO_ID;
  doc["seq"] = seq;
  doc["timestamp"] = ts;
  doc["sync"] = relojSincronizado();

  bool alarma = leerSensores(doc, texto, motivo);
  LOG("Lectura seq=%u %s", seq, texto.c_str());
  if (alarma) activarAlarma(motivo);

  if (++lecturasDesdeGuardado >= SEQ_GUARDAR_CADA) {
    guardarSeq(seq);
    lecturasDesdeGuardado = 0;
  }

  if (doc.size() <= 4) {   // solo campos de control: el sensor falló
    LOG("Sin variables validas, no se publica seq=%u", seq);
    return;
  }
  if (!mqtt.connected()) {
    LOG("Sin conexion MQTT, no se publica seq=%u", seq);
    return;
  }

  String payload;
  serializeJson(doc, payload);
  uint16_t packetId = mqtt.publish(topico, 1, false, payload.c_str(), payload.length());
  if (packetId == 0) {
    LOG("ERROR al publicar seq=%u", seq);
  } else {
    LOG("Publicado packetId=%u topico=%s payload=%s", packetId, topico, payload.c_str());
  }
}

void setup() {
  Serial.begin(115200);
  delay(200);
  Serial.println();
  LOG("Arrancando ThermaGuard");

  pinMode(PIN_ACTUADOR, OUTPUT);
  digitalWrite(PIN_ACTUADOR, LOW);

  if (!LittleFS.begin()) {
    LOG("LittleFS no monta, formateando...");
    LittleFS.format();
    LittleFS.begin();
  }
  iniciarSeq();
  iniciarSensores();

  // client_id = (TOPIC_PREFIX hasta la primera "/") + "-nodoN"
  String prefijo = TOPIC_PREFIX;
  int barra = prefijo.indexOf('/');
  if (barra > 0) prefijo = prefijo.substring(0, barra);
  snprintf(clientId, sizeof(clientId), "%s-nodo%d", prefijo.c_str(), NODO_ID);
  snprintf(topico, sizeof(topico), "%s/nodo_%d/telemetria", TOPIC_PREFIX, NODO_ID);

  mqtt.onConnect(mqttConectado);
  mqtt.onDisconnect(mqttDesconectado);
  mqtt.onPublish(mqttPuback);
  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setClientId(clientId);
  mqtt.setKeepAlive(30);
  mqtt.setCleanSession(true);

  alConectarWifi = WiFi.onStationModeGotIP(wifiConectado);
  alPerderWifi = WiFi.onStationModeDisconnected(wifiPerdido);

  configTime(0, 0, "pool.ntp.org");   // UTC; SNTP sigue reintentando solo
  WiFi.persistent(false);
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  LOG("Conectando a WiFi %s ...", WIFI_SSID);
  WiFi.begin(WIFI_SSID, WIFI_PASS);

  // Espera corta a Wi-Fi y NTP para que el log salga en orden; si no llegan,
  // sigue: las lecturas salen con sync:false y la reconexión es automática.
  unsigned long t0 = millis();
  while (!WiFi.isConnected() && millis() - t0 < 20000) delay(100);
  t0 = millis();
  while (WiFi.isConnected() && !relojSincronizado() && millis() - t0 < 10000) delay(100);
  revisarNtp();
  if (!ntpAnunciado) LOG("NTP sin respuesta todavia, lecturas con sync:false");

  setupListo = true;
  conectarMqtt();

  ultimaLectura = millis() - INTERVALO_MS + 3000;  // primera lectura en ~3 s
}

void loop() {
  revisarNtp();
  atenderActuador();
  if (millis() - ultimaLectura >= INTERVALO_MS) {
    ultimaLectura = millis();
    tomarYPublicar();
  }
  delay(10);
}

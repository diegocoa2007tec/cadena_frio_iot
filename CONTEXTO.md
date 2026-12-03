# Contexto unificado: Reto IoT ThermaGuard-IoT (cadena de frío)

Este archivo se sincroniza directo con `main`, sin PR: en Claude Code, `actualizar` lo sube y `bajar` lo trae. La fecha y el autor de cada cambio quedan en el historial de git.

Este archivo junta el contexto de Toño (Antonio) y el de Diego, con las diferencias ya resueltas. Es el contexto único del equipo para el reto de la materia Implementación de internet de las cosas (TC1004B.503), Equipo 4. Si un documento anterior (el contexto viejo de Diego, los documentos del proyecto de Toño, el contrato v3.4, el esqueleto del reporte, las notas de la Etapa 2) dice algo distinto, manda lo que está aquí. Lo que todavía no está decidido o confirmado está en la sección 18 y no se presenta como hecho en ninguna otra parte.

Por decisión del equipo, nada del proyecto se trata como secreto: el TOPIC_PREFIX real, los client IDs, las IP y demás datos pueden ir en este contexto.

## 0. Decisiones del 1 de diciembre

| # | Tema | Decisión |
| --- | --- | --- |
| 1 | Versión de la librería | ThermaGuard 3.4.3 es la oficial y la última. Es la que trae `ThermaGuard8.zip` (su `library.properties` dice `version=3.4.3`). La 3.4.1 solo cambió el nodo 2 (escucha hasta 10 s, antes 4 s), la 3.4.2 solo el nodo 5 (retoma por latido las alarmas que seguían activas) y la 3.4.3 agrega `cfg.canalWifi`, que hoy solo usa el nodo 5. Los nodos 1, 3 y 4 pueden seguir con la 3.4.0; falta reinstalar la librería en los nodos 2 y 5 (sección 18). |
| 2 | Rango de la alarma de temperatura | 20 a 25 °C, porque las pruebas y la demo son a temperatura ambiente (no hay caja fría). El 2 a 8 °C de las vacunas solo se menciona como el caso real. Desde el 2 de diciembre la alarma de los nodos sigue en 20 a 25 °C, pero el tablero y `/api/resumen` marcan fuera de rango arriba de 27 °C (856cffe). |
| 3 | Alarmas sin red | Se queda el comportamiento de la 3.4: las alarmas se guardan en LittleFS y la telemetría y los estados solo en la cola de RAM. Se definió que no importa guardar lo que no es alarma. |
| 4 | Sonidos del nodo 5 | Los de Toño (sección 6.9). |
| 5 | Alimentación del nodo 5 | Un powerbank de 50,000 mAh conectado directo al micro-USB de la NodeMCU, sin regulador. El nodo 5 no manda `bat` (sección 5.7). |
| 6 | Sketch del nodo 3 | El definitivo será el que suba Renato a GitHub, y debe partir de 9425f5c para no perder el antirrebote de Toño. El que está hoy en `main` (9425f5c) todavía no es el final. El de Renato con el multiplexor corregido (949ff21) reemplazó al de Toño del 1 de diciembre, que no manejaba el multiplexor. |
| 7 | Variables de los nodos 3 y 4 | El nodo 3 manda `luz` y `bat`; el nodo 4 manda `accel`, `inclinacion` y `bat`. Ninguno de los dos manda temperatura. Así lo hacen sus sketches (949ff21 y 8885aea). |
| 8 | Nodo 2 | La versión de Toño, con el sensor ya definido: DHT11, y manda `temp`, `hum` y `bat`. |
| 9 | Nodo 4 | La descripción técnica de Toño: se probó en placa el 1 de diciembre y el acelerómetro es un ADXL335 leído con un multiplexor SN74HC4852N (el modelo que trae el encabezado del código de Carlos). El código lo hizo Carlos, con algo de asesoría de Toño. |
| 10 | Autoría | La de Toño: la librería ThermaGuard y el contrato de comunicación son de Toño. El nodo 4 es de Carlos (decisión 9). |
| 11 | Canal 6 de ESP-NOW | Confirmado por Diego en la red Tec-IoT. Pero Tec-IoT tiene puntos de acceso en varios canales y el nodo 5 llegó a conectarse a uno en el canal 1; desde la 3.4.3 el nodo 5 solo se conecta a un punto de acceso del canal 6 (`cfg.canalWifi`, sección 6.5). |
| 12 | Profesores | Los dos son profesores del bloque: Luis Ricardo Salgado Garza (hardware) y Francisco Peña Martínez (software). Ya están en la portada del Google Doc. |
| 13 | Documento de entrega | Toño y Diego (y sus agentes) escriben directo en el mismo Google Doc "Entregable 4". |
| 14 | Numeración del reporte | La del Google Doc es la oficial (sección 15). El esqueleto anterior de Toño queda sin efecto. |
| 15 | Estado de la base | El de Diego, revisado en DBeaver el 1 de diciembre (sección 11). |
| 16 | Código de los nodos en el repo | El de Diego: carpeta `nodos/` con una carpeta por nodo (sección 4). |
| 17 | Secretos | No aplican. Nada del proyecto es secreto. |
| 18 | Client IDs de MQTT | Se revisó el código: la librería 3.4 y el suscriptor usan `thermaguard-8f2ee8285128-...`. Esos son los que valen (sección 7.3). Los `tc1004b-tg-...` eran un plan del 26 de noviembre que nunca se programó. |
| 19 | Reguladores | Solo se necesitan 4 HT7333, uno para cada nodo del 1 al 4. El nodo 5 va directo al powerbank. |
| 20 | Conexión de los actuadores | Los 3 LEDs de alta potencia van del pin D6 directo a GND: los alimenta el D6. Los 4 buzzers toman el positivo del pin VU de la placa (5 V del USB, desde el 2 de diciembre; antes de los 3.3 V) y sus 4 negativos van al colector del 2N2222A. |
| 21 | Sensor del nodo 3 | LDR GL5516. |
| 22 | Umbral de batería baja | 3.30 V, definitivo. Es el valor que ya tiene la librería, así que no hay que cambiar código. |
| 23 | Qué suena en el nodo 5 (2 de diciembre) | Solo la apertura y la orientación, las dos con el mismo patrón: 0.5 s encendido y 0.5 s apagado, mientras dure la condición; los LEDs igual. La temperatura ya no suena: queda solo como alarma en el tablero, igual que impacto, batería y `sin_comunicacion`. Qué alarma fue se sigue distinguiendo en el tablero y en el Serial (sección 6.9). |

## 1. Datos generales

**Nombre:** ThermaGuard-IoT: red distribuida de monitoreo autónomo y trazabilidad para la cadena de frío farmacéutica.

**Caso:** Alternativa 2 del reto (Cadena de Frío, transporte de medicamentos). Un contenedor de vacunas que en la vida real debe mantenerse entre 2 y 8 °C. En la demo y las pruebas la alarma de temperatura usa 20 a 25 °C (decisión 2).

**Materia:** Implementación de internet de las cosas (TC1004B.503), Tec de Monterrey, Campus Monterrey. Equipo 4 ("Reto-IoT 4").

**Integrantes:**

| Nombre | Matrícula | Apodo y cuentas |
| --- | --- | --- |
| Carlos Alberto Trejo Lavín | A00844510 | |
| Renato Oswaldo Martínez Vásquez | A00843897 | |
| Ángel Sergio Araiza Flores | A00844083 | Asaf |
| Antonio Coronado Chávez | A00844410 | Toño; en GitHub sube como Tonitosilva |
| Diego Contreras Álvarez | A00845716 | Dueño del repo; sube con diegocoa2007tec |

**Profesores del bloque:** Luis Ricardo Salgado Garza (hardware) y Francisco Peña Martínez (software). Ya están en la portada del reporte.

**Entrega de la Etapa 4** (Tarea 3.4 de Canvas, "Administración del Reto - Etapa #4"):
- Fecha límite: miércoles 2 de diciembre de 2026, 23:59 (hora de Monterrey). Vale 100 puntos.
- Se redacta en el Google Doc "Entregable 4", en la cuenta del Tec de Diego: https://docs.google.com/document/d/1SjKKLsDVeKvKd7PxBvpIKLeVEZb-JpGoqHlsA2K8ClI/edit
- Toño y Diego mandan a sus agentes a escribir directo en ese documento. El conector de Google Docs de Toño sí lo puede leer.
- Se entrega en Canvas un PDF individual por estudiante: `TC1004B_RetoFinal_Equipo04_<matrícula>.pdf` (Toño: `TC1004B_RetoFinal_Equipo04_A00844410.pdf`). El contenido técnico es el mismo para todos; solo cambian las conclusiones individuales.

## 2. Quién hace qué

- **Toño (Antonio):** es el único con acceso directo al servidor del Tec (escritorio remoto) y tiene el usuario `admin` de MySQL; despliega la API, el suscriptor y el túnel. Hizo el contrato de comunicación MQTT y ESP-NOW y la librería ThermaGuard (de la 3.1 a la 3.4). Hizo los sketches del 1 de diciembre de los nodos 3 y 5, que son los que quedan, y le dio algo de asesoría a Carlos con el nodo 4. En la Etapa 2 le tocó el presupuesto energético (sección 7) y la prueba P7 (consumo de un nodo). Hizo las compras del material: él pagó y los demás le pagan su parte. Junto con otro integrante es la parte de redes y servidor.
- **Diego:** dueño del repo. Escribió el código de la API, el suscriptor y el tablero, y se lo pasa a Toño para instalarlo en el servidor. Confirmó el canal 6 de Tec-IoT. Lleva el Google Doc "Entregable 4".
- **Carlos:** hizo el código del nodo 4 (acelerómetro), con algo de asesoría de Toño.
- **Código original de los nodos** (antes de los sketches del 1 de diciembre de los nodos 3 y 5): nodo 1 Asaf; nodo 2 Toño con apoyo de Asaf; nodo 3 Renato; nodo 4 Carlos; nodo 5 Diego con apoyo de Asaf. La librería ThermaGuard y el contrato son de Toño (decisión 10).

## 3. Arquitectura

Recorrido de los datos (ruta MQTT, la principal y la que pide el reto):

1. Cinco NodeMCU ESP8266 en la red Wi-Fi Tec-IoT publican por MQTT.
2. Broker HiveMQ público (`broker.hivemq.com:1883`).
3. Suscriptor en Python en el servidor Windows del Tec.
4. API FastAPI en el mismo servidor, que valida y guarda en MySQL 8.0 (base `iot`).
5. Túnel de Cloudflare que expone la API hacia internet.
6. Tablero en React publicado en Vercel, que consulta la API.

Ruta local: los nodos sensores le hablan directo al nodo 5 por ESP-NOW en el canal 6, sin internet. **ESP-NOW es la única ruta que dispara los actuadores** (decisión del 28 de noviembre). El tablero es de solo lectura y no hay comandos por MQTT.

## 4. Repositorio y cuentas

**Repo:** https://github.com/diegocoa2007tec/cadena_frio_iot (privado), rama `main`. Diego lo tiene clonado en su Mac en `~/Developer/cadena_frio_iot`.

**Carpetas y archivos:**
- `api/`: FastAPI.
- `suscriptor/`: paho-mqtt y httpx.
- `dashboard/`: React y Vite, con pruebas en Vitest.
- `sql/`: scripts `00_inspeccion_lectura`, `01_esquema`, `02_seed`, `03_catalogo_v3` y `99_verificacion`.
- `nodos/`: código de cada nodo.
- `firmware/`: obsoleto. Era el firmware de referencia anterior; lo reemplazó la librería ThermaGuard.
- `docs/`.
- `pruebas/`: scripts para Windows (`correr_pruebas.ps1`, `prueba4_mqtt.ps1`, `publicar_prueba.ps1`) y Linux (`correr_pruebas.sh`).
- `ThermaGuard8.zip`: la 3.4.3, subido por Toño el 2 de diciembre (5f5a564); en 840e9ae borró `ThermaGuard7.zip` (la 3.4.2, subido el 2 de diciembre a las 00:16 en 224128d). Carlos borró `ThermaGuard6.zip` (la 3.4.1) en ae39582. Antes, c65da4a borró `ThermaGuard5.zip` (la 3.4.0, subida en 15210f6) y 7893933 subió el 6. Ese día también se borraron `ThermaGuard3.zip` (3.2.0, en a55b2ff) y un `ThermaGuard4.zip` que estuvo poco tiempo. El `ThermaGuard.zip` viejo (3.1.0) ya no está.
- `DESPLIEGUE_SERVIDOR.md` y los scripts para iniciar los servicios.
- `CONTEXTO.md` (este archivo), `CLAUDE.md` y `.claude/skills/contexto/`: el contexto compartido y la skill de Claude Code que lo sincroniza.

**Carpeta `nodos/`** (desde el commit 74229f9): una carpeta por nodo (`nodo1_temperatura`, `nodo2_respaldo`, `nodo3_luz`, `nodo4_acelerometro`, `nodo5_actuadores`). Cada una tiene su `.ino` y un `config.example.h`; cada quien lo copia a `config.h`, que está en `.gitignore` y lleva la contraseña del Wi-Fi. `nodos/README.md` explica cómo instalar la librería, copiar el config y subir el código, con la nota del canal 6; en las líneas 13 y 17 todavía dice `ThermaGuard.zip` (debe decir `ThermaGuard8.zip`).

**Compilación:** en 74229f9 los 5 nodos compilaban (con la 3.2, también con `BAT_CONECTADA 1` y `SIMULAR 1`). En el commit 20a9c2b (subido como Tonitosilva, "muestreo del acelerómetro") quedó en la línea 2 del nodo 4, fuera de un comentario, basura de un copiar y pegar que daba el error `stray '\302'`. Se quitó el 1 de diciembre (5803103 y b4bbe0b): el archivo ya empieza con un comentario limpio. El nodo 4 ya corre con la 3.4 en la placa (prueba del 1 de diciembre).

**Sketches en el repo** (decisiones 4, 6 y 9): ya están los de Toño del 1 de diciembre para los nodos 3 (143c3b7) y 5 (dc0204e, 4a0952f, 3858cfb, eac0acd y 71a0af7), y el de Carlos para el nodo 4 (b4bbe0b), todos sobre la librería 3.4. El del nodo 3 ya se reemplazó por el de Renato (949ff21, decisión 6), y Carlos actualizó el nodo 4 en 8885aea.

**Historial de commits:**
- 1a87eec: merge del PR #1 (Asaf_nodos).
- 5e82577: tablero con nombres por sensor, modo dormir y carrusel; agrega "dormido" en la API y cambia el zip.
- 74229f9: carpeta de nodos.
- 0ac406a: corrección del carrusel del tablero.
- 5a88891, fd2ee2e y 81e77c7: cambios del nodo 4 y de la alarma de orientación.
- 956da46 y 939d196: se borra `ThermaGuard.zip` y entra `ThermaGuard3.zip`.
- a88d311 y b6a9fb4: buzzers y configuración del nodo 5.
- 20a9c2b: muestreo del acelerómetro (rompe la compilación del nodo 4).
- 4c8dad9: el tablero ya no muestra motor en el nodo 5.
- 1 de diciembre en la tarde: a55b2ff, fa98095, 4dda4b6 y 15210f6 (cambio a `ThermaGuard5.zip`); 143c3b7 (nodo 3 de Toño); dc0204e, 4a0952f, 3858cfb, eac0acd y 71a0af7 (nodo 5 de Toño); 5803103 y b4bbe0b (arreglo y ajustes del nodo 4, el último de Carlos).
- 013645f y b801c55: `CONTEXTO.md`, `CLAUDE.md` y la skill `contexto`.
- 21e5392: la API y el tablero pasan al rango de 20 a 25 °C.
- 856cffe (2 de diciembre): la API y el tablero pasan a 20 a 27 °C; la alarma de los nodos sigue en 20 a 25 °C.
- 8885aea: Carlos ajusta el nodo 4 (muestreo cada 15 ms, recalibración automática, Wi-Fi con baja potencia).
- 949ff21: Renato sube el nodo 3 con el multiplexor.
- e09d733: Renato ajusta los umbrales de luz del nodo 3.
- c65da4a y 7893933: se cambia `ThermaGuard5.zip` (3.4.0) por `ThermaGuard6.zip` (3.4.1).
- 8a8ea63: Toño ajusta el nodo 5 para las alarmas retomadas de la 3.4.2.
- 9425f5c: Toño agrega un antirrebote al nodo 3 (200 ms para abrir y 1 s para cerrar).
- 224128d y ae39582: se cambia `ThermaGuard6.zip` (3.4.1) por `ThermaGuard7.zip` (3.4.2).
- b851435 y fdea4bf (Toño, 2 de diciembre): el nodo 5 suena igual para apertura y orientación y ya no suena con la temperatura (decisión 23).
- 840e9ae y 5f5a564 (Toño, 2 de diciembre): se cambia `ThermaGuard7.zip` (3.4.2) por `ThermaGuard8.zip` (3.4.3).
- 17253cc (Toño, 2 de diciembre): el nodo 5 usa `cfg.canalWifi` (3.4.3) e imprime el diagnóstico del Wi-Fi.
- Pendiente: corregir el nombre del zip en `nodos/README.md` (debe ser `ThermaGuard8.zip`).

**Cuentas de GitHub:** se sube con la cuenta del Tec de Diego (diegocoa2007tec); después de subir, `gh` se regresa a su cuenta personal (diegocoa2007). Los compañeros usan sus cuentas del Tec y suben por pull request o directo a `main`.

**Vercel (plan Hobby):** con el repo privado, Vercel bloquea los deploys de commits cuyo autor no es el dueño. Por eso los PR se aceptan con "Create a merge commit" y no con squash.

## 5. Nodos

### 5.1 Lo común

- NodeMCU 1.0 (ESP-12E, ESP8266), core esp8266 3.1.2, placa `esp8266:esp8266:nodemcuv2`. No se usa ESP32-CAM.
- Wi-Fi Tec-IoT (2.4 GHz). Las MAC de las placas están registradas en la red.
- Todas las placas llevan la librería ThermaGuard 3.4 (la última es la 3.4.3, archivo `ThermaGuard8.zip`; la 3.4.1 solo cambia el nodo 2, la 3.4.2 solo el nodo 5 y la 3.4.3 agrega `cfg.canalWifi`, que solo usa el nodo 5). Tienen que tenerla las cinco: si una se queda en una versión anterior a la 3.2, el nodo 5 da por terminadas sus alarmas en el siguiente latido.
- Alimentación: los nodos 1 a 4 con una celda 18650 y un regulador HT7333; el nodo 5 con un powerbank de 50,000 mAh por micro-USB (sección 13).
- MAC del nodo 5: 24:D7:EB:FB:6A:2A. Va en `MAC_ACTUADORES` de los nodos 1 a 4. Ya hay estados `actuando:apertura` en la base, así que el nodo 5 sí recibe por ESP-NOW.
- MAC del nodo 2: 08:3A:8D:D3:8E:3F. Va en `MAC_RESPALDO` del nodo 1. Los nodos 3 y 4 tienen `MAC_RESPALDO` en ceros.
- Todos los nodos usan el mismo `INTERVALO_MS` (hoy 10 s).
- Opción `SIMULAR` en el `config.h` (se decide al compilar): con `#define SIMULAR 1` el nodo inventa lecturas; la temperatura simulada va de 20.5 a 24.5 °C para no dar alarmas falsas con el rango 20 a 25 °C.

### 5.2 Resumen

| Nodo | Función | Modo | Sensor | Variables MQTT | Alarmas que genera |
| --- | --- | --- | --- | --- | --- |
| 1 | Temperatura | Siempre despierto | DHT11 | `temp`, `hum`, `bat` | temperatura, bateria |
| 2 | Temperatura respaldo | Deep sleep; releva al nodo 1 | DHT11 en D5 | `temp`, `hum`, `bat` (solo cuando toma el control) | temperatura, bateria |
| 3 | Luz (apertura) | Siempre despierto | LDR GL5516 con multiplexor SN74HC4852N | `luz`, `bat` | apertura, bateria |
| 4 | Acelerómetro | Siempre despierto | ADXL335 con multiplexor SN74HC4852N | `accel`, `inclinacion`, `bat` | impacto, orientacion, bateria |
| 5 | Actuadores | Siempre despierto | Ninguno (powerbank por micro-USB) | Ninguna; no manda `bat` | sin_comunicacion |

La alarma `bateria` solo la puede generar un nodo que lea su batería, así que el nodo 5 nunca la genera. Que los nodos 1 a 4 lean su batería real es un pendiente (sección 18).

### 5.3 Nodo 1: temperatura

- DHT11. Variables `temp`, `hum` y `bat`.
- Siempre despierto. Publica cada 10 s.
- Manda latidos por ESP-NOW al nodo 5 y al nodo 2, con horario fijo.
- La batería de 3.85 V que aparece en la base es simulada y no se debe presentar como medición.

### 5.4 Nodo 2: temperatura respaldo

- DHT11 en D5. Variables `temp`, `hum` y `bat`. Lee la batería por A0 con `BAT_FACTOR`.
- Vigila al nodo 1 (`NODO_VIGILADO 1`) con la clase `TGNodoRespaldo`.
- Duerme en deep sleep con el puente D0 (GPIO16) a RST. El puente se quita para subir el código y se vuelve a poner después.
- Despierta 1.5 s antes de cada latido del nodo 1 y escucha hasta 10 s (`TG_RESPALDO_VENTANA_MS`; era 4 s hasta la 3.4.0); se corta en cuanto llega el latido. Cada vez que despierta le manda un latido al nodo 5 para que no lo marque `sin_comunicacion`.
- Toma el control si el nodo 1 reporta batería baja (por debajo de `TG_BAT_BAJA_V`, el umbral de la sección 6.6) o si faltan 3 latidos seguidos. Entonces se conecta a Tec-IoT, publica `respaldo_activo:bateria` o `respaldo_activo:sin_latido` y trabaja como nodo sensor normal con `nodo_id` 2.
- En espera no publica nada por MQTT. Vuelve a espera si se le quita la corriente.
- La idea del relevo salió de los sketches originales de los nodos de temperatura (`Nodo1.ino` y `nodo2.ino`, 29 de noviembre) y se integró a la librería; ya no se usa el `Msg` propio de esos sketches sino `MensajeTG`.
- Ya hay registros de `respaldo_activo:sin_latido` en la base.
- Si Tec-IoT no está en el canal 6, el nodo 2 dormido no escucha al nodo 1 (la librería lo avisa por Serial).
- Con `INTERVALO_MS` de 10 s y la ventana de 10 s, si el nodo 2 pierde latidos casi no duerme (gasta más batería). Con intervalo de 60 s la diferencia es pequeña.

### 5.5 Nodo 3: luz

Hardware (diagrama y código de Renato, revisado en la placa el 1 de diciembre):
- La LDR GL5516 y el divisor de la batería se leen por un multiplexor SN74HC4852N hacia A0. La LDR va al canal 0 (pata 1, 2Y0). En el código de prueba de Renato la batería va al canal 1 (pata 5, 2Y1) con un divisor de 10k y 10k. Hay un LED local.
- El código tiene que poner como salidas las entradas de selección del multiplexor (S0 en la pata 10 y S1 en la pata 9) y elegir el canal antes de leer A0. Si no, quedan al aire y el multiplexor elige un canal al azar.

Sketch de Renato (`nodo3_luz.ino`, 949ff21; decisión 6):
- Selección del multiplexor: S0 en D7 (pata 10) y S1 en D6 (pata 9). Es lo último que se resolvió con Renato y manda sobre lo que se haya visto antes en la placa.
- Canal 0 (S1 = 0, S0 = 0): la LDR. Canal 1 (S1 = 0, S0 = 1): el divisor de la batería, 10k y 10k (factor 2). Después de cambiar de canal descarta una lectura de A0, y al terminar de leer la batería regresa al canal 0.
- LED local en D2.
- Lee la luz cada 50 ms, promediando 8 muestras. Histéresis: 9.1 % para abrir y 9.0 % para cerrar (Renato los bajó en e09d733; antes eran 17 y 16 %). Entre 9.0 y 9.1 % hay apenas una cuenta del ADC.
- Antirrebote (9425f5c): el cambio solo cuenta si la luz se queda del otro lado del umbral 200 ms para abrir (`TIEMPO_CONFIRMAR_ABIERTA_MS`) y 1 s para cerrar (`TIEMPO_CONFIRMAR_CERRADA_MS`). La alarma de apertura sale unos 200 ms después y el fin, 1 s después. Manda `luz` = 1 cuando está abierto y 0 cuando está cerrado; el umbral se aplica en el nodo y nunca se manda el ADC crudo.
- Al abrir o cerrar pide una lectura inmediata, así que la alarma de apertura y su fin salen al instante.
- Manda `bat`. Si la batería da menos de 2.2 V (switch apagado o solo USB) la reporta como NAN y la librería no la manda.
- El de Toño del 1 de diciembre leía A0 directo, sin manejar el multiplexor, y con esta placa no servía.
- Su `config.h` solo necesita la contraseña real en `WIFI_PASS`.

Problema del 1 de diciembre: la caja se detectaba a veces sí y a veces no. El código no tomaba en cuenta el multiplexor, así que este elegía una entrada al azar y no siempre la de la LDR. Renato lo resolvió especificando en su código la entrada del multiplexor que se usa, y ya funciona.

Prueba del 1 de diciembre en la noche (revisada en el tablero): el nodo 3 sí manda una alarma de apertura cada vez que se abre la caja y el tablero sigue bien abierto y cerrado. Lo que falló fue el sonido del nodo 5 (sección 5.7). Además salen ráfagas de aperturas en pocos segundos (por ejemplo, 7 entre las 21:59:38 y las 22:00:02), que cuadran con el ruido de la LDR cerca del umbral, porque la histéresis es de una cuenta del ADC. Por eso se agregó el antirrebote (9425f5c), que todavía no se sube a la placa.

### 5.6 Nodo 4: acelerómetro

Código de Carlos (`nodo4_acelerometro.ino`), con algo de asesoría de Toño. Se probó en placa el 1 de diciembre: la orientación y el envío por ESP-NOW funcionan.
- ADXL335 analógico leído con un multiplexor SN74HC4852N hacia el único ADC (A0). Llega a unos 3.6 g, así que el umbral de 3 g solo lo pasan golpes fuertes o caídas.
- Variables `accel` (g), `inclinacion` (grados) y `bat`. No manda temperatura.
- **Orientación:** la alarma solo sale si la inclinación pasa de 45° por más de 5 s seguidos (se revisa cada 250 ms). Mientras confirma, la lectura sale sin `inclinacion`. Al enderezarse toma una lectura inmediata (`medirAhora()`) para que el nodo 5 deje de sonar.
- **Impactos:** lee el acelerómetro de forma continua (un canal del multiplexor cada 15 ms, `PERIODO_CANAL_MS`, sin `delay()`; lo cambió Carlos en 8885aea). `accel` es el pico desde la lectura anterior. Un golpe de más de 3 g pide una lectura inmediata. Después de un golpe espera 1 s de calma antes de rearmar la alarma, para que los rebotes no den varias; en ese segundo omite `accel` si no pasa de 3 g. El sketch original solo medía una vez por ciclo y casi nunca atrapaba un golpe (de 0 a 21 de 50 en simulación).
- Con 15 ms por canal se pueden escapar golpes muy cortos. Se aceptó así: no importa que no detecte golpes pequeños.
- Tiene un LED local que solo sirve para pruebas.
- Con batería baja la potencia del Wi-Fi a 2 dBm y, si no conecta, pausa el escaneo de redes (intenta 8 s y descansa 40 s).
- Al prender toma su posición como plana. Si se prende inclinado o en la mano, cree que está inclinado: ponerlo plano y mandar `c` por el Monitor Serie para recalibrar. Además se recalibra solo cada 15 s si está plano y quieto.
- Divisor de batería en el código: 220 Ω + 220 Ω (`BAT_R1_OHM` y `BAT_R2_OHM`, líneas 79 y 80 del `.ino`). Consume unos 9.5 mA, alrededor de 230 mAh al día. Se decidió dejarlo y documentar ese consumo en las secciones 7.2, 7.7 y 10.4 del reporte. Con ese gasto el nodo 4 probablemente no llega a 120 h. Cambiarlo por 100 kΩ + 100 kΩ no requiere cambiar el código.

### 5.7 Nodo 5: actuadores

Sketch de Toño del 1 de diciembre (`nodo5_actuadores.ino` y su `config.h`):
- 4 buzzers activos de 5 V controlados desde D5 (`PINES_BUZZER {D5}`). El positivo de los 4 va al pin VU de la placa (5 V del USB; hasta el 1 de diciembre iba a los 3.3 V y sonaban más bajo) y sus 4 negativos van al colector de un 2N2222A, que tiene una resistencia de 1 kΩ en la base hacia D5; el transistor cierra el circuito a tierra cuando D5 está en HIGH. `BUZZER_NIVEL_ENCENDIDO HIGH`; se cambia a `LOW` si la etapa de conmutación enciende con LOW (síntoma: ruido continuo desde que se conecta y ningún `ALERTA` en el Serial).
- 3 LEDs de alta potencia en paralelo, del pin D6 directo a GND, sin transistor: los alimenta el propio D6 (`PINES_LED`, `LED_NIVEL_ENCENDIDO`). Un GPIO del ESP8266 da como máximo unos 12 mA, que se reparten entre los tres; esa corriente es la que va en las especificaciones de la Tabla 11. Siguen exactamente a los buzzers: mismo patrón y al mismo tiempo.
- Ya no hay motor de vibración (descartado el 30 de noviembre).
- Recibe latidos y alarmas por ESP-NOW sin registrar peers e identifica al emisor por `origen`. Imprime su MAC por Serial al arrancar. No se suscribe a MQTT y no repite una alarma con el mismo `contador`.
- Si un nodo del 1 al 4 pasa 3 × intervalo + 5 s (35 s) sin mandar latidos, publica la alarma `sin_comunicacion` una vez por cada pérdida, con el número del nodo perdido en `valor` y los segundos de espera en `umbral`.
- Al sonar publica el estado `actuando:<tipo>` e imprime en el Serial `ALERTA <tipo> (nodo N, valor X)`.
- Alarmas retomadas (8a8ea63, con la librería 3.4.2): si el nodo 5 se reinicia, el siguiente latido le avisa qué alarmas siguen activas y `actuar()` llega con `valor` en NAN. La apertura y la orientación vuelven a sonar. La temperatura ya no suena (decisión 23), así que tampoco se retoma.
- Al arrancar imprime `[INIT] Motivo del ultimo reinicio: ...` (`ESP.getResetReason()`).
- Wi-Fi (17253cc, pide la librería 3.4.3): `cfg.canalWifi = TG_CANAL_ESPNOW`, así que solo se conecta a un punto de acceso de Tec-IoT en el canal 6 (llegó a amarrarse a uno en el canal 1, y en otro canal no oye a los nodos por ESP-NOW). Cada 3 s imprime una línea `[RED]` con Wi-Fi, canal, punto de acceso, RSSI, IP, MQTT, hora NTP y pendientes; sin Wi-Fi, imprime el motivo de la desconexión con una pista (contraseña, MAC bloqueada o red no encontrada). Al arrancar imprime su MAC y el largo de la contraseña. Si MQTT no está conectado, el nodo 5 no sale en línea en el tablero aunque los buzzers suenen.
- Usa `nodo.alTerminar(fin)` para dejar de sonar cuando la alarma termina (o cuando el nodo pierde comunicación) y `nodo.sinActuar(...)` para temperatura, impacto, batería y `sin_comunicacion` (se registran pero no suenan ni publican `actuando`). La temperatura entró a `sinActuar` el 2 de diciembre (decisión 23).
- La placa del nodo 5 es una NodeMCU de otra versión: necesitó driver USB CH340 o CP210x para que apareciera su puerto COM.
- Alimentación: un powerbank de 50,000 mAh conectado directo al micro-USB de la NodeMCU, sin regulador (decisión 5).
- No manda `bat`: no hay celda que medir por A0. La librería tampoco lo dejaría pasar, porque descarta cualquier lectura de batería fuera de 2.5 a 4.3 V (y si no se le da función `leerBateria`, no manda nada). Por eso el nodo 5 no tiene mediciones en la base; solo publica estados y alarmas.

Prueba del 1 de diciembre en la noche (revisada en el tablero y la bitácora): con el nodo 3, los buzzers dieron el pitido inicial de la apertura y luego ya no siguieron el patrón aunque la caja seguía abierta. Con el nodo 4 (orientación) sí funcionó.
- El nodo 5 sí reaccionó a cada apertura entre las 21:58 y las 22:00 (publicó `actuando:apertura` cada vez), pero en esos minutos se desconectó del broker (Last Will) y volvió a arrancar varias veces. Se nota porque sus estados llegan con hora de 1969 (recién prendido, sin NTP).
- Varios reinicios vienen justo después de empezar a sonar: a las 22:13 sonó 5 s por temperatura y a los 44 s ya se había caído. La apertura (2 s encendido) lo tira más que la orientación (0.5 s).
- Entre las 22:20 y las 23:46 el nodo 5 no publicó nada, así que en la prueba de las 23:33 no estaba conectado al broker.
- Por qué se calla: al reiniciarse, el nodo 5 olvida qué alarma estaba sonando. El nodo 3 no repite la alarma mientras la caja siga abierta, solo manda latidos, y la librería 3.4.1 usaba los latidos únicamente para terminar alarmas, no para empezarlas. La 3.4.2 ya los retoma.
- Causa probable (falta confirmarla, sección 18): caída de voltaje. Los 4 buzzers tomaban corriente de los 3.3 V de la placa, del mismo regulador del ESP8266, justo cuando el Wi-Fi transmite (al sonar publica `actuando:<tipo>`). Los LEDs no son la causa: D6 solo da unos 12 mA.

Prueba del 2 de diciembre (00:14): con los buzzers en VU suenan más fuerte, pero el nodo 5 se sigue reiniciando. Todavía no se subían a las placas los sketches nuevos de los nodos 3 y 5 ni la 3.4.2. Esos cambios no evitan el reinicio, pero hacen que vuelva a sonar después de uno y dicen el motivo. Siguientes pasos en la sección 18.

Los sonidos están en la sección 6.9.

## 6. Librería ThermaGuard 3.4.3

### 6.1 Instalación y requisitos

- El archivo es `ThermaGuard8.zip`. Por dentro trae la carpeta `ThermaGuard/` con la versión 3.4.3 (el 8 es solo el nombre del archivo).
- Para instalarla o actualizarla en una compu: borrar la carpeta `ThermaGuard` de `Documentos/Arduino/libraries` y volver a agregar el zip con Sketch > Include Library > Add .ZIP Library. Los sketches no se tocan.
- Librerías adicionales: MQTT de Joel Gaehwiler (256dpi), DHT sensor library de Adafruit y Adafruit Unified Sensor (las dos de Adafruit para los nodos con DHT11).
- Ya vienen en el core: ESP8266WiFi, espnow, user_interface, LittleFS y time.
- El `TOPIC_PREFIX` real va dentro del zip, en `src/tg_contrato.h`. No hace falta cambiarlo ni limpiar el historial.

### 6.2 Clases, ejemplos y funciones

- Clases: `TGNodoSensor` (nodos 1, 3 y 4), `TGNodoRespaldo` (nodo 2, hereda de la de sensor), `TGNodoActuadores` (nodo 5), `TGConfig` y `TGLectura`.
- Ejemplos: `nodo1_temperatura`, `nodo2_respaldo`, `nodo_sensor` y `nodo_actuadores` (este último todavía trae `PIN_BUZZER` en D5 y `PIN_MOTOR` en D6; el sketch real del nodo 5 ya no usa motor).
- `medirAhora()`: manda una lectura al instante.
- `actuar(tipo, origen, valor)`: función que escribe el programador del nodo 5. Desde la 3.4.2, `valor` en NAN quiere decir alarma retomada por latido.
- `nodo.alTerminar(fin)`: en el nodo 5, se llama cuando una alarma termina o cuando el nodo pierde comunicación (desde la 3.2).
- `nodo.sinActuar(tipo)`: en el nodo 5, deja un tipo sin sonido (desde la 3.3).
- `cfg.canalWifi`: canal del punto de acceso al que se conecta el nodo (desde la 3.4.3). En 0, que es el valor por omisión, se conecta a cualquiera, como antes.

### 6.3 Historial de versiones

- **3.0:** capa de comunicación según el contrato v3; reemplaza al firmware de referencia (`firmware/thermaguard_nodo`), que ya no se usa.
- **3.0.1:** `nodo.medirAhora()` para mandar una medición al instante (lo usa el nodo 3 al abrir o cerrar la caja).
- **3.1 (29 de noviembre):** ESP-NOW en el canal 6 y el nodo 2 como respaldo del nodo 1.
- **3.2:** los latidos llevan en `tipoAlarma` las alarmas que siguen activas en el nodo (`TG_BIT_ALARMA(tipo)`) y el nodo 5 puede avisar el fin con `alTerminar`. Así los buzzers suenan "hasta que se corrija" y no un tiempo fijo.
- **3.3:** el rango de la alarma de temperatura pasa a 20 a 25 °C (`TG_TEMP_ALARMA_MIN` y `TG_TEMP_ALARMA_MAX` en `tg_contrato.h`; cada nodo con temperatura lo toma al recompilar) y aparece `nodo.sinActuar(tipo)`. La temperatura simulada pasa a 20.5 a 24.5 °C.
- **3.4:** sin red, las alarmas se guardan en LittleFS (hasta 200). Antes de la 3.4 en LittleFS solo estaban `seq` y `aseq`. Agrega el estado `dormido` antes de un deep sleep.
- **3.4.1 (1 de diciembre):** el nodo 2 escucha hasta 10 s (antes 4 s) cada vez que despierta; se corta en cuanto llega el latido.
- **3.4.2 (2 de diciembre):** solo cambia `tg_actuadores` (nodo 5). Si un latido trae una alarma activa que el nodo 5 no tenía (se reinició o se perdió el mensaje de alarma), la retoma: llama `actuar(tipo, origen, NAN)` y publica `actuando:<tipo>`. Los tipos en `sinActuar` (desde el 2 de diciembre también la temperatura) solo quedan en el log. Sin compilar todavía cuando se subió.
- **3.4.3 (2 de diciembre, `ThermaGuard8.zip`):** agrega `cfg.canalWifi`. Con un canal (por ejemplo `TG_CANAL_ESPNOW`), el nodo busca la red solo en ese canal y se conecta al punto de acceso más fuerte de ahí; si pasa 1 minuto sin conexión, vuelve a buscar. Si no hay ninguno en ese canal, se conecta a cualquiera y lo avisa por Serial. En 0 todo queda igual que antes. Al conectarse imprime también el punto de acceso (BSSID).

### 6.4 MQTT y operación sin red

- QoS 1 en todo y nada retenido (`TG_RETAIN false`).
- Last Will: `desconexion_anormal`.
- NTP con `pool.ntp.org`, horas en UTC.
- `seq` y `aseq` se guardan en LittleFS y sobreviven a reinicios (+100 al arrancar).
- Sin red, **las alarmas** se guardan en LittleFS (`/tg_alarmas.txt`, hasta 200). Sobreviven a reinicios, apagones y deep sleep. Al volver la red salen antes que la telemetría y se borran del archivo solo cuando el broker confirma (PUBACK). Si se juntan más de 200, se descarta la más vieja.
- **La telemetría y los estados** van en una cola en RAM de 24 mensajes. Si se llena se pierde lo más viejo, y con un reinicio o apagón se pierde todo lo que había. Esto es aceptable por decisión del equipo (decisión 3).
- El estado se publica cada `estadoCadaCiclos` = 6 lecturas (unos 60 s) y además se manda `en_linea` cuando el nodo se reconecta.
- Variables fuera de rango o que no le tocan al nodo se descartan en el nodo.

### 6.5 ESP-NOW

- Canal 6 (`TG_CANAL_ESPNOW`), confirmado por Diego en Tec-IoT. El ESP8266 tiene un solo radio, así que el canal de ESP-NOW tiene que ser el del access point. Cada placa imprime `Wi-Fi conectado, canal X` y avisa si no es el 6; si cambiara, se cambia `TG_CANAL_ESPNOW` en todas. Tec-IoT tiene puntos de acceso en varios canales: con `cfg.canalWifi = TG_CANAL_ESPNOW` (3.4.3) el nodo se conecta solo a uno del canal 6. Hoy solo lo usa el nodo 5.
- Los sensores mandan unicast a la MAC del nodo 5 (con reintentos a nivel radio). El nodo 1 además manda cada mensaje a la MAC del nodo 2.
- Tipos de mensaje: 1 = latido (cada ciclo, con horario fijo) y 2 = alarma. La alarma sale primero por ESP-NOW y después por MQTT.
- En los latidos, `tipoAlarma` lleva un bit por cada alarma activa en el nodo: bit 0 temperatura hasta bit 4 bateria (`TG_BIT_ALARMA`); 0 = ninguna. El nodo 5 lo compara contra las alarmas que recibió para saber cuándo terminó cada una.
- Las MAC de los peers se escriben en bytes y los callbacks deben ser cortos.

```cpp
typedef struct __attribute__((packed)) {
  uint8_t  tipoMensaje;  // 1 = latido, 2 = alarma
  uint8_t  origen;       // 1 a 4
  uint8_t  tipoAlarma;   // alarmas: 1 a 5; latidos: alarmas activas (bits)
  uint16_t contador;     // alarmas = aseq; latidos = seq
  float    valor;        // en latidos: temp
  float    bat;
} MensajeTG;             // 13 bytes
```

### 6.6 Umbrales y rangos

- Temperatura: fuera de 20 a 25 °C en 2 lecturas seguidas.
- Impacto: `accel` mayor a 3.0 g.
- Orientación: `inclinacion` mayor a 45° (el sketch del nodo 4 exige más de 5 s seguidos).
- Batería baja: menor a 3.30 V (`TG_BAT_BAJA_V` en `tg_contrato.h`, decisión 22). Ya es el valor definitivo.
- Rangos válidos: batería de 2.5 a 4.3 V, temperatura de -40 a 80 °C, humedad de 0 a 100 %, inclinación de 0 a 180°.

### 6.7 Tipos de alarma

| Tipo | Código ESP-NOW | La genera | Condición |
| --- | --- | --- | --- |
| temperatura | 1 | Nodos 1 y 2 | Fuera de 20 a 25 °C en 2 lecturas seguidas. El servidor no valida el rango; solo guarda el `umbral` que manda la alarma. |
| apertura | 2 | Nodo 3 | `luz` = 1 |
| impacto | 3 | Nodo 4 | `accel` mayor a 3 g |
| orientacion | 4 | Nodo 4 | `inclinacion` mayor a 45° por más de 5 s |
| bateria | 5 | Cualquier nodo que lea su batería | `bat` menor a 3.30 V |
| sin_comunicacion | 6 | La publica el nodo 5 | Un nodo del 1 al 4 pasa 35 s sin latidos; `valor` = nodo perdido, `umbral` = segundos de espera |

Una alarma se manda una sola vez cuando la condición empieza y se vuelve a armar cuando termina.

### 6.8 Estados

`en_linea`, `desconexion_anormal` (Last Will), `bateria_baja`, `actuando:<tipo>` (nodo 5), `respaldo_activo:bateria` y `respaldo_activo:sin_latido` (nodo 2). Existe además el estado `dormido`, que se manda con `dormirAvisando()` antes de un deep sleep. Está desde la 3.4 (`TG_EST_DORMIDO`) y la API del repo lo acepta desde 5e82577, pero ningún sketch lo usa.

### 6.9 Sonidos del nodo 5

Solo suenan las alarmas de cosas físicas que alguien puede corregir en el contenedor; las demás se detectan y se ven en el tablero.

| Alarma | Sonido |
| --- | --- |
| apertura | 0.5 s encendido y 0.5 s apagado, hasta que se cierre |
| orientacion | 0.5 s encendido y 0.5 s apagado (el mismo patrón), hasta que se enderece |
| temperatura | Sin sonido (`sinActuar`, decisión 23); solo MQTT y tablero |
| impacto | Sin sonido (`sinActuar`); solo MQTT y tablero |
| bateria | Sin sonido |
| sin_comunicacion | Sin sonido |

Desde el 2 de diciembre (decisión 23) la apertura y la orientación suenan igual; antes la apertura era 2 s encendido y 0.5 s apagado, y la temperatura sonaba 5 s seguidos (`DURACION_MS`, que ya no existe en el sketch). Cuál de las dos fue se ve en el tablero (la alarma la publica el nodo 3 o el 4, y la bitácora dice `actuando:apertura` o `actuando:orientacion`) y en el Serial del nodo 5 (`>>> SUENA: APERTURA...` u `ORIENTACION...`). Si las dos están activas y una termina, los pulsos siguen sin cortarse. Los LEDs siguen el mismo patrón que los buzzers. Sigue todo instantáneo.

## 7. Contrato de comunicación MQTT

La versión vigente del contrato es la 3.4 (1 de diciembre). El PDF para los programadores (`Contrato_comunicacion_ThermaGuard_v3.1.pdf`) sigue en la 3.1.

### 7.1 Conexión

| Dato | Valor |
| --- | --- |
| Broker | broker.hivemq.com |
| Puerto | 1883 (nodos y suscriptor). Navegador: 8884 con SSL |
| Usuario y contraseña | Ninguno |
| Wi-Fi de los nodos | Tec-IoT |
| QoS | 1 en todas las publicaciones |
| Retain | No, en ningún mensaje |
| Reloj | NTP (`pool.ntp.org`), en UTC |

Puertos del broker público: TCP 1883, WebSocket 8000, TLS 8883 y WSS 8884.

### 7.2 Tópicos

`TOPIC_PREFIX`: `thermaguard-8f2ee8285128/cadenafrio/v1/contenedor_01`

```
TOPIC_PREFIX/nodo_<N>/telemetria
TOPIC_PREFIX/nodo_<N>/alarma
TOPIC_PREFIX/nodo_<N>/estado
```

`<N>` va de 1 a 5, sin ceros. El nodo tiene que existir en la base; si no, todo lo que mande se rechaza. El suscriptor escucha `TOPIC_PREFIX/#`.

### 7.3 Client IDs (decisión 18, revisado contra el código)

| Cliente | Client ID | De dónde sale |
| --- | --- | --- |
| Nodo N (1 a 5) | `thermaguard-8f2ee8285128-nodoN` | `TG_CLIENT_ID_BASE` en `src/tg_contrato.h`; `tg_nodo.cpp` le agrega `-nodoN` |
| Suscriptor | `thermaguard-8f2ee8285128-suscriptor` | `MQTT_CLIENT_ID` en `suscriptor\.env` |
| Navegador | El que da HiveMQ por defecto | Nunca usar el del suscriptor ni el de un nodo |

Dos clientes con el mismo ID se desconectan entre sí. Los nombres `tc1004b-tg-...` de la nota de infraestructura del 26 de noviembre no aparecen en ningún código y ya no se usan.

### 7.4 Telemetría

Un objeto JSON por lectura, o un bloque de hasta 200 (lista JSON o NDJSON).

```json
{"nodo_id":1,"seq":1528,"timestamp":"2026-12-01T20:05:00Z","sync":true,"temp":22.4,"hum":48.0,"bat":3.91}
```

| Campo | Obligatorio | Regla |
| --- | --- | --- |
| `nodo_id` | Sí | Igual al `<N>` del tópico |
| `seq` | Sí | Entero de 0 a 4294967295 que sube en cada lectura y sobrevive a reinicios |
| `timestamp` | Sí | ISO 8601 en UTC con Z; lo pone el nodo |
| `sync` | No | true o false (o 1 y 0): si el reloj ya se sincronizó por NTP |

| Variable | Unidad | Rango válido | Notas |
| --- | --- | --- | --- |
| `temp` | °C | -40 a 80 | Nodos 1 y 2 |
| `hum` | % | 0 a 100 | Nodos 1 y 2 |
| `accel` | g | Sin límite | Magnitud total; en el nodo 4 es el pico desde la lectura anterior |
| `inclinacion` | grados | 0 a 180 | 0 = plano, 180 = de cabeza |
| `luz` | 0 o 1 | 0 o 1 | Umbral aplicado en el nodo |
| `apertura` | 0 o 1 | 0 o 1 | Existe en el contrato para un reed switch; no se usa porque no hay reed |
| `bat` | V | 2.5 a 4.3 | |

Reglas: nombres exactos; las variables 0 y 1 aceptan true y false; una variable fuera de rango rechaza la lectura completa; las variables desconocidas o que no le tocan al nodo se ignoran; un reenvío igual cuenta como repetido y el mismo `seq` con otro valor cuenta como conflicto (no se sobrescribe).

### 7.5 Alarmas

```json
{"nodo_id":3,"aseq":57,"tipo":"apertura","valor":1,"umbral":1,"sync":true,"timestamp":"2026-12-01T20:07:00Z"}
```

Obligatorios: `nodo_id`, `aseq` (contador de alarmas que sobrevive a reinicios; es el mismo `contador` de ESP-NOW) y `tipo` (máximo 40 caracteres). Opcionales: `valor`, `umbral`, `sync` y `timestamp`. Mismo nodo y `aseq`: si es igual cuenta como repetida y si cambia como conflicto.

### 7.6 Estado

```json
{"nodo_id":1,"estado":"en_linea","seq":1532,"pendientes":0,"bat":3.9,"sync":true,"timestamp":"2026-12-01T20:05:30Z"}
```

Last Will (sin timestamp, QoS 1, sin retain): `{"nodo_id":1,"estado":"desconexion_anormal"}`. Un `bat` fuera de 2.5 a 4.3 rechaza el estado. Cada estado es una fila nueva en `estados_nodo`.

## 8. Servidor del Tec y despliegue

- Windows 11 Enterprise (64 bits), no Linux. Se trabaja en PowerShell: no acepta `&&`, un comando por línea, y se usa `curl.exe` en lugar de `curl`.
- Python 3.15 en `C:\Python315\python.exe` y el lanzador `py`.
- IP del servidor: 10.14.255.111 (red interna del Tec; solo se alcanza desde dentro). MySQL en el puerto 3306, en el mismo servidor.
- Toño entra por escritorio remoto (Windows App) con permisos de administrador. No hay SSH: el puerto está cerrado en el Tec. Los archivos se pasan por el navegador del servidor (Drive, WhatsApp Web, correo) o por USB. Git ya está instalado.
- Código en `C:\cadena_frio_iot`. `api\.env` y `suscriptor\.env` se copian de los archivos que manda Diego; la API_KEY es la misma en los dos.
- Credenciales de MySQL (usuarios `admin` y `mcu`): en la hoja de Google Sheets "IOT" de Toño, pestaña "Credenciales", y en el documento `iot/credenciales-base-de-datos.md` del proyecto de Toño.

**Red del Tec:**
- Desde un NodeMCU en Tec-IoT (26 de noviembre): IP 10.22.242.x, gateway 10.22.240.1, DNS 10.23.56.43. Alcanza el servidor en 10.14.255.111:3306, el broker en 1883 y 8000, e internet.
- Desde el servidor: HiveMQ abierto en 1883, 8883, 8000 y 8884; broker.emqx.io en 8084; Cloudflare por TCP 7844 y 443. El UDP/QUIC 7844 está bloqueado, así que el túnel siempre se arranca con `--protocol http2`.
- No se pueden exponer puertos de la red del Tec; por eso se usa el túnel de Cloudflare.
- Plan B si falla el broker público: montar Mosquitto en el servidor 10.14.255.111, que los nodos sí alcanzan.

**Cómo se arranca** (tres ventanas de PowerShell que no se cierran):
1. API: `cd C:\cadena_frio_iot` y `.\api\iniciar_api.cmd consola`. Está bien si dice `Uvicorn running on http://127.0.0.1:8000`; se revisa con `curl.exe http://127.0.0.1:8000/api/health` (`"db":"ok"`).
2. Suscriptor: `cd C:\cadena_frio_iot` y `.\suscriptor\iniciar_suscriptor.cmd consola`. Está bien si dice `conectado al broker ... rc=Success`.
3. Túnel: `cd C:\cadena_frio_iot` y `.\cloudflared.exe tunnel --protocol http2 --url http://localhost:8000`.

- Para reiniciar la API: Ctrl+C, contestar `S` y volver a correr el comando. Hay que reiniciarla después de cambiar `api\.env` (`ENVIO_ID` o `CORS_ORIGINS`).
- La URL del túnel cambia cada vez que se reinicia cloudflared. Entonces hay que avisar al grupo, actualizar `CORS_ORIGINS` en `api\.env`, reiniciar la API y poner la URL nueva en la vista Configuración del tablero.
- La API no tiene nada en la raíz `/`: abrir la URL sola da `{"detail":"Not Found"}`, lo que confirma que el túnel sí llega. Rutas útiles: `/api/health`, `/api/nodos/ultima`, `/api/mediciones?nodo_id=1&limite=5`, `/api/alarmas` y `/docs` (Swagger).
- Al salir del escritorio remoto se cierra con la X o "Desconectar", **nunca "Cerrar sesión"**, porque mata los tres procesos. Con permisos de administrador existe `instalar_servicios_windows.cmd` para dejarlos como tareas programadas.
- Los datos reales ya entran en el envío ENV-2026-001.

**Prueba por MQTT desde el navegador (prueba 4):**
- Cliente web: https://www.hivemq.com/demos/websocket-client/ (host broker.hivemq.com, puerto 8884, SSL).
- Publicar con QoS 1 en `thermaguard-8f2ee8285128/cadenafrio/v1/contenedor_01/nodo_1/telemetria` algo como `{"nodo_id":1,"seq":900150,"timestamp":"<hora_utc de /api/health>","sync":true,"temp":22.4,"hum":48.0,"bat":3.91}`.
- En el log del suscriptor debe salir `seq=900150 | 200 {"insertadas":3,...}`. Si se repite con otra hora, se cambia el `seq`.
- Para ver los mensajes: suscribirse a `thermaguard-8f2ee8285128/cadenafrio/v1/contenedor_01/#`.
- Conectar con el client ID que da HiveMQ por defecto, nunca con el del suscriptor ni el de un nodo.
- Ojo: esta prueba escribe en el envío activo (hoy ENV-2026-001), así que esas filas se mezclan con los datos reales.

## 9. API (FastAPI)

- Es el único componente que toca MySQL. Se conecta con el usuario `mcu`.
- Las rutas POST piden el encabezado `X-API-Key` y lo comparan de forma segura; las GET son de solo lectura. Todas las consultas usan parámetros, así que no hay inyección SQL.
- Validación: que el nodo exista, que vengan los campos obligatorios y que cada valor esté dentro de su rango físico. Si un valor sale de rango se rechaza la línea completa y queda en `registros_rechazados` con su motivo. Las variables desconocidas o que no le tocan a ese nodo se ignoran.
- Calcula las horas en Python (UTC) y no usa `NOW()`, porque el servidor está en la hora del centro de México.

**Escritura (la usa el suscriptor):**
- POST `/api/telemetria`: de 1 a 200 líneas en una sola transacción con rollback. Un reenvío idéntico cuenta como repetido; si cambia el valor cuenta como conflicto y no se sobrescribe.
- POST `/api/alarmas`: sin duplicar por envío, nodo y `aseq`.
- POST `/api/estado`: cada estado es una fila nueva, sin protección contra duplicados.

**Consulta (la usa el tablero):**
- GET `/api/health`: revisa la base con `SELECT 1`. El tablero la consulta cada 30 s.
- GET `/api/nodos/ultima`: última lectura de cada nodo y variable.
- GET `/api/nodos/estado`: si cada nodo está en línea (su último mensaje tiene 120 s o menos), su última batería y si el nodo 5 lo marcó sin comunicación.
- GET `/api/mediciones`: lecturas en orden de tiempo con filtros desde y hasta, hasta 5000 filas.
- GET `/api/series`: mínimo, máximo, promedio y número de lecturas por minuto o por hora.
- GET `/api/estados`: bitácora de estados, hasta 500 filas.
- GET `/api/alarmas`: alarmas con filtros por hora, tipo y nodo, hasta 500 filas.
- GET `/api/resumen`: nodos en línea, lecturas fuera de rango de temperatura y alarmas de las últimas 24 h. Cuenta las lecturas fuera de 20 a 27 °C (`TEMP_MIN, TEMP_MAX = 20.0, 27.0` en `api/app/rutas/dashboard.py`). Ya está en el código; falta subirlo al servidor (sección 18).

**Otros detalles:**
- La API guarda los estados `respaldo_activo:*`, pero deja un WARNING en el log porque no están en su lista de estados conocidos.
- La versión del repo ya acepta el estado `dormido` (commit 5e82577); la del servidor todavía no está actualizada.
- Pruebas automáticas sin base de datos (revisión del 1 de diciembre): pasan 104 de la API, 31 del suscriptor y 107 del tablero. `test_dashboard_mysql.py` no se corre contra la base del Tec.

## 10. Suscriptor

- Python con paho-mqtt y httpx; cola y un hilo trabajador. No tiene driver de MySQL: solo le habla a la API.
- Se suscribe a `TOPIC_PREFIX/#` con QoS 1, client ID fijo y sesión persistente (`clean_session` en falso), así que si se cae, el broker le guarda lo pendiente.
- Saca el número de nodo y el tipo de mensaje del tópico. Si el `nodo_id` del mensaje no coincide con el del tópico, rechaza la línea.
- Manda la telemetría en tandas de hasta 200 líneas.
- Confirma el PUBACK solo cuando la API ya procesó el mensaje (lo guardó o lo rechazó de forma definitiva).
- Si la API o la base fallan, reintenta con esperas de 1 a 30 s y el mensaje queda pendiente en el broker.

## 11. Base de datos MySQL (base `iot`)

**Configuración:**
- MySQL 8.0 en el servidor del Tec, tablas InnoDB, modelo relacional.
- Usuario `admin` para crear tablas y correr scripts (lo tiene Toño, usa MySQL Workbench). Usuario `mcu` con solo SELECT e INSERT: lo usa la API y no puede borrar, modificar ni crear tablas.
- Diego revisa la base con DBeaver y solo hace SELECT.
- Horas en UTC con `DATETIME(3)`. Cada registro lleva `ts_nodo` (hora del nodo) y `ts_recepcion` (hora en que llegó a la API). El campo `sync` indica si el reloj del nodo estaba sincronizado por NTP. `mediciones` tiene además `ts_corregida`, reservada para corregir la hora cuando `sync` es 0.

**Tablas (9):**
- Catálogos: `envios`, `nodos`, `variables`, `sensores` y `sensor_variable`.
- Registros: `mediciones`, `alarmas`, `estados_nodo` y `registros_rechazados`.
- Las mediciones se guardan en formato largo: una fila por variable de cada lectura. Agregar un nodo o una variable no obliga a cambiar las tablas.
- `mediciones.id_sensor` es llave foránea a `sensores`.
- El diccionario completo está en la Tabla 16 del Google Doc (sección 5.4), tal como lo crea `sql/01_esquema.sql`.

**Llaves únicas:**
- `mediciones`: (`id_envio`, `nodo_id`, `seq`, `id_variable`).
- `alarmas`: (`id_envio`, `nodo_id`, `aseq`).
- `estados_nodo` no tiene llave única.

**Scripts en `sql/`:** `00_inspeccion_lectura` (solo lectura), `01_esquema`, `02_seed` (ya con el catálogo v3), `03_catalogo_v3` (migra una base existente al catálogo v3) y `99_verificacion` (solo lectura). Las tablas se crean con `admin`.

**Estado real revisado en DBeaver el 1 de diciembre:**
- Totales: envíos 2 (ENV-2026-001, el real, y ENV-PRUEBAS), nodos 5, variables 9, sensores 15, mediciones 800, alarmas 47, estados 138 y rechazados 1 (una humedad de 140).
- Por nodo en el envío real:
  - Nodo 1: `temp`, `hum` y `bat`, 132 lecturas. La batería de 3.85 V es simulada.
  - Nodo 2: `temp` y `hum`, 74 lecturas, sin batería.
  - Nodo 3: solo `luz`, 209 lecturas.
  - Nodo 4: `accel` e `inclinacion`, 200 lecturas.
  - Nodo 5: sin mediciones.
- Hay 15 lecturas con fecha de 1970 (`sync=0`), que van en la sección 8.7 del reporte.
- Las temperaturas están entre 19 y 22 °C porque se probó a temperatura ambiente.
- Ya hay registros de `respaldo_activo:sin_latido` del nodo 2, `actuando:apertura` del nodo 5 y alarmas `sin_comunicacion` del nodo 5.
- El catálogo de sensores está viejo: tiene MPU6050, Reed, HC-SR04P, PIR y 3 "por definir". Lo debe corregir alguien con `admin`, porque `mcu` no tiene UPDATE (sección 18).

**Catálogo de sensores correcto** (con las decisiones): nodo 1 DHT11 (`temp`, `hum`); nodo 2 DHT11 (`temp`, `hum`); nodo 3 LDR GL5516 (`luz`); nodo 4 ADXL335 con SN74HC4852N (`accel`, `inclinacion`); batería por divisor en A0 en los nodos que la lean.

## 12. Tablero

- React 19, Vite, Recharts, React Router y Tailwind CSS. Publicado en Vercel desde el repo: https://thermaguard-dashboard.vercel.app
- Es de solo lectura: consulta las rutas GET de la API por el túnel de Cloudflare. La URL del túnel se guarda en la vista Configuración. Solo muestra datos mientras el servidor y el túnel están encendidos.
- Vistas: Resumen, Gráfica, Detalle de nodo, Alarmas, Bitácora y Configuración. Tiene modo dormir, carrusel de gráficas y nombres por sensor. Ya no muestra motor en el nodo 5.
- Actualización: Resumen y Alarmas cada 15 s; `/api/health` cada 30 s. No consulta mientras la pestaña está oculta. Si una consulta falla, sigue mostrando los últimos datos buenos con un aviso.
- No controla actuadores: los actuadores se disparan desde los nodos por ESP-NOW. En el reporte se explica como decisión de diseño.
- Pruebas con Vitest.
- El tablero usa el rango de 20 a 27 °C (`TEMPERATURA` en `dashboard/src/utils/umbrales.js`): lo dibuja como franja en las gráficas de temperatura y lo usa para marcar lecturas fuera de rango. Todos los textos que muestran el rango salen de `RANGO_TEMP` en ese mismo archivo, así que se cambia en un solo lugar. Este rango es solo del tablero y de `/api/resumen` (856cffe); la alarma de los nodos sigue en 20 a 25 °C (decisión 2). Ya está en el código; falta desplegarlo en Vercel.

## 13. Alimentación, energía y material

**Solución de alimentación (para la sección 7.1):**
- Nodos 1 a 4: una celda 18650 de litio de 3.7 V cada uno (hay 4 Haidi de 2600 mAh y 1 más), regulador HT7333-A de 3.3 V (los 4 que se compraron, uno por nodo), capacitor, divisor en A0 para leer la batería y switch.
- Nodo 5: un powerbank de 50,000 mAh conectado directo al micro-USB de la NodeMCU, sin regulador externo (la placa regula sus 3.3 V con su propio regulador). No se mide su batería.
- Los buzzers toman 5 V del pin VU de la placa (desde el 2 de diciembre) y los LEDs se alimentan del pin D6, así que el boost converter que se compró no se usa.

**Energía:**
- El presupuesto de la Etapa 2 suponía deep sleep y envío cada 5 min; ya no aplica. Ahora el nodo 1 y los nodos 3, 4 y 5 están siempre despiertos, el nodo 2 duerme como respaldo y el intervalo es de 10 s.
- La capacidad de un powerbank se da en sus celdas de 3.7 V; a la salida de 5 V entrega menos por la conversión. Hay que tomarlo en cuenta al calcular la autonomía del nodo 5.
- La autonomía de 120 h está en riesgo, sobre todo por los nodos siempre despiertos y el divisor de 220 Ω del nodo 4.
- Capacidad útil: considerar pérdidas de regulación, diferencia de voltajes y efecto del frío (factor 0.85 × 0.85).
- No se puede afirmar que se alcanzaron las 120 h sin evidencia; hay que separar la autonomía estimada de la comprobada.
- El umbral de batería baja es 3.30 V (decisión 22).

**Material comprado** (hoja de Google Sheets "IOT" de Toño, pestaña "Gastos": https://docs.google.com/spreadsheets/d/1rPXwJMBWSNS59hNQ3c8oNQOLMG0s5J1MU82ZqAyACuY/edit):

| Material | Cantidad |
| --- | --- |
| Baterías 18650 de 3.7 V (4 Haidi de 2600 mAh y 1 más) | 5 |
| Portapilas 18650 | 10 |
| Contenedor para una batería | 1 |
| Cargador de baterías de litio | 1 |
| Regulador HT7333-A de 3.3 V (uno por cada nodo del 1 al 4) | 4 |
| Powerbank de 50,000 mAh (nodo 5) | 1 |
| Boost converter | 1 |
| Switch de batería | 5 |
| Buzzer activo de 5 V (Latch Electrónica, 30 de noviembre) | 4 |
| LED de alta potencia (Latch Electrónica, 30 de noviembre) | 3 |
| Capacitor de 1000 µF | 5 |
| Capacitor de 10 µF | 20 |
| Transistor 2N2222 | 10 |
| Diodo 1N4001 | 20 |
| Kit de resistencias | 600 piezas |

- Mercado Libre canceló y reembolsó parte del pedido del 24 de noviembre (capacitores, buzzer, motor de vibración, transistores y diodos). Lo que faltaba se compró en Latch Electrónica el 30 de noviembre ($165.00). El motor de vibración se descartó.
- Presupuesto final: $1,696.64 MXN, $339.33 por persona. Toño pagó y los demás le pagan su parte.
- Si algo se usa, se quema o se pierde, se actualiza la hoja.

## 14. Requisitos del reto y rúbrica

**Rúbrica de la Etapa 4 (Tarea 3.4):**

| Requerimiento | Sección del reporte | Puntos |
| --- | --- | --- |
| REQ-EF-01 Descripción y arquitectura | 1 y 2 | 10 |
| REQ-EF-02 Hardware | 3 | 15 |
| REQ-EF-03 MQTT y APIs | 4 | 15 |
| REQ-EF-04 Base de datos | 5 | 10 |
| REQ-EF-05 Tablero | 6 | 10 |
| REQ-EF-06 Alimentación y autonomía | 7 | 10 |
| REQ-EF-07 Validación experimental | 8 | 15 |
| REQ-EF-08 Video | 9 | 10 |
| REQ-EF-09 Conclusiones individuales | 12 | 5 |

Niveles por requerimiento: completo 100 %, satisfactorio 75 %, parcial 50 %, insuficiente 25 %, no presentado 0 %.

**Requisitos del caso (Canvas, Etapa 1):**
- Variables obligatorias: temperatura, humedad, vibración o aceleración, inclinación u orientación, apertura del contenedor, exposición a luz y estado de batería.
- Sensor adicional: el equipo debía integrar al menos uno y justificarlo (variable, principio, características, interfaz, consumo, relevancia y ubicación). El ultrasónico salió del diseño, así que hoy no hay sensor adicional (riesgo en la sección 3.7).
- Al menos un sensor físico por nodo. Riesgo: el nodo 5 no tiene ningún sensor (con el powerbank ya ni siquiera mide batería); hay que justificarlo en la sección 3.6.
- Actuación ante temperatura fuera de rango, apertura, impacto, orientación incorrecta, batería baja y pérdida de comunicación; al menos un mecanismo implementado.
- REQ-HW: 5 NodeMCU ESP8266 independientes, protoboard como mínimo, PCB como extensión evaluable.
- REQ-COM: Wi-Fi, MQTT obligatorio con broker, jerarquía de tópicos documentada, persistencia ESP8266 → MQTT → backend → SQL, manejo de interrupciones y recuperación.
- REQ-PWR: todos los nodos con batería, meta de 120 h, batería justificada por el perfil de consumo, regulación, presupuesto energético, estrategias de ahorro y contraste con mediciones reales.
- REQ-DB: base relacional SQL, preparada para migrar a la nube, con nodos, sensores, mediciones, timestamps, eventos, estados, alarmas y condición energética.
- REQ-SW: procesos e hilos con una necesidad funcional (recepción MQTT, procesamiento, almacenamiento, detección de eventos, solicitudes, interfaz).
- REQ-UI: estado de los cinco nodos, última comunicación, mediciones actuales, históricos, evolución temporal, eventos y alarmas, condición energética. La descripción general del reto pide al menos 5 indicadores.
- REQ-DIG: señales digitales, condiciones booleanas y una máquina de estados (referencia: INICIALIZACIÓN, SENSADO, PROCESAMIENTO, COMUNICACIÓN, REPOSO; posibles ALARMA, ERROR, SIN CONECTIVIDAD, BATERÍA BAJA).
- REQ-VAL: protocolo experimental con condición inicial, estímulo, respuesta esperada, medición, datos registrados y criterio de aceptación.
- La descripción general del reto habla de 1 sensor y 1 actuador por integrante.

**Referencias que dio el profesor (para la sección 11.1):**
- Abichandani et al., "Internet-of-Things Curriculum, Pedagogy, and Assessment for STEM Education: A Review of Literature", IEEE Access, 2022. DOI 10.1109/ACCESS.2022.3164709.
- Cil, Abdurahman y Cil, "Internet of Things enabled real time cold chain monitoring in a container port", Journal of Shipping and Trade, 2022. DOI 10.1186/s41072-022-00110-z.
- Bai, Liu y Sun, "Overview of Food Preservation and Traceability Technology in the Smart Cold Chain System", Foods, 2023. DOI 10.3390/foods12152881.
- Mohammed, Riad y Alqahtani, "Design of a Smart IoT-Based Control System for Remotely Managing Cold Storage Facilities", Sensors, 2022. DOI 10.3390/s22134680.
- Maheswaran et al., "Intelligent Cold Chain Security: Nano Power Temperature Sensors, ESP32 and Telegram Bot Integration...", Journal of Environmental Nanotechnology, 2024. DOI 10.13074/jent.2024.03.241492.
- Gillespie et al., "Real-Time Anomaly Detection in Cold Chain Transportation Using IoT Technology", Sustainability, 2023. DOI 10.3390/su15032255.
- Vilas Boas et al., "Coldnet: Vaccine Logistics Tracking by Integrating the Internet of Things and Smart Contracts", Blockchain: Research and Applications, 2025. DOI 10.1016/j.bcra.2025.100386.
- Jiang, Jia y Guo, "Internet of Things (IoT)-enabled framework for a sustainable Vaccine cold chain management system", Heliyon, 2024. DOI 10.1016/j.heliyon.2024.e28910.
- Waldhans et al., "Temperature Control and Data Exchange in Food Supply Chains", Journal of Packaging Technology and Research, 2024. DOI 10.1007/s41783-024-00165-2.
- Lamberty y Kreyenschmidt, "Technical, process-related and sustainability requirements for IoT-based temperature monitoring in fruit and vegetable supply chains", Discover Food, 2025. DOI 10.1007/s44187-025-00427-1.
- Wang y Du, "Real-time monitoring and energy consumption management strategy of cold chain logistics based on the internet of things", Energy Informatics, 2025. DOI 10.1186/s42162-025-00493-w.

## 15. Documento "Entregable 4"

### 15.1 Reglas del reporte

- Describir el sistema tal como se construyó y probó, no como se propuso. Separar lo implementado y validado de lo incompleto o trabajo futuro.
- Toda figura, diagrama, tabla y captura lleva título o pie, una explicación en el texto y debe ser legible.
- Las capturas del tablero y de la base deben venir de datos de los nodos reales, no simulados. Thunder Client o Postman no sustituyen la evidencia de los dispositivos.
- No afirmar que se alcanzaron las 120 h sin evidencia.
- No mencionar Claude Code en el reporte.
- Redacción: español natural, sin muletillas de IA ni rayas. Formato sencillo: títulos en negritas, todo en negro, Times New Roman, sin cursivas.
- La portada del Google Doc tiene título de la tarea, nombre del proyecto, equipo con matrículas, fecha (02 de diciembre del 2026) y materia. Desde el 1 de diciembre lleva también a los dos profesores en una línea debajo de la materia ("Profesores: Luis Ricardo Salgado Garza y Francisco Peña Martínez"). Para que la portada siguiera en una sola hoja se quitó uno de los dos renglones vacíos que había entre la fecha y la materia.

### 15.2 Estructura oficial y estado por sección

Estado al 1 de diciembre en la noche. "Lleno" quiere decir que ya tiene texto; "Vacío" que solo tiene el espacio reservado.

**1. Descripción del proyecto**

| Sección | Estado | Qué debe llevar o qué falta |
| --- | --- | --- |
| 1.1 Nombre del proyecto | Lleno | |
| 1.2 Caso de aplicación | Vacío | Cadena de frío, transporte de medicamentos refrigerados |
| 1.3 Problemática | Vacío | Temperatura (2 a 8 °C en el caso real; 20 a 25 °C en la demo), aperturas, golpes, orientación, batería y pérdida de comunicación |
| 1.4 Objetivos | Vacío | Objetivo general y específicos |
| 1.5 Alcances | Vacío | Qué hace el prototipo y qué no |
| 1.6 Variables físicas monitoreadas | Vacío | Tabla 1 (variable, unidad, nodo, sensor); sale de la sección 5.2 de este contexto |
| 1.7 Acciones de control, notificación y actuación | Vacío | Buzzers y LEDs del nodo 5 por ESP-NOW, alarmas en el tablero, estados `actuando:<tipo>` |
| 1.8 Componentes del sistema | Vacío | Resumen; el detalle va en 3 a 6 |
| 1.9 Modificaciones respecto al diseño original | Vacío | Tabla 2 (aspecto, Avance 1, Avance 2, versión final, motivo); usar la sección 16 de este contexto y la retroalimentación del Avance 1 |
| 1.10 Limitaciones actuales | Vacío | |

**2. Arquitectura general**

| Sección | Estado | Qué debe llevar o qué falta |
| --- | --- | --- |
| 2.1 Diagrama de arquitectura | Vacío | Figura 1: los cinco nodos con sensores y actuadores, NodeMCU ESP8266, Wi-Fi Tec-IoT y ESP-NOW canal 6, HiveMQ, suscriptor y API en el servidor del Tec, MySQL, túnel de Cloudflare y tablero en Vercel, con el protocolo en cada flecha (MQTT/TCP 1883, HTTP, HTTPS, ESP-NOW) |
| 2.2 Interacción entre componentes | Vacío | |
| 2.3 Rutas de información: MQTT y ESP-NOW | Vacío | MQTT para registro y visualización; ESP-NOW para la actuación local sin internet; por qué dos rutas |
| 2.4 Funcionamiento integral | Vacío | Recorrido de una lectura normal y de una alarma |

**3. Diseño de hardware**

| Sección | Estado | Qué debe llevar o qué falta |
| --- | --- | --- |
| 3.1 Aspectos comunes a los nodos | Vacío | NodeMCU 1.0, alimentación común, librería ThermaGuard 3.4.3 |
| 3.2 Nodo 1: temperatura | Vacío | Tablas 3 y 4, Figuras 2 a 4 |
| 3.3 Nodo 2: temperatura respaldo | Vacío | Tablas 5 y 6, Figuras 5 a 7; explicar deep sleep (D0 a RST), despertar antes del latido y condiciones del relevo |
| 3.4 Nodo 3: luz | Vacío | Tablas 7 y 8, Figuras 8 a 10; umbral de luz e histéresis en el nodo |
| 3.5 Nodo 4: acelerómetro | Vacío | Tablas 9 y 10, Figuras 11 a 13; ADXL335 con SN74HC4852N hacia el único ADC, cálculo de magnitud e inclinación |
| 3.6 Nodo 5: actuadores | Vacío | Tablas 11 y 12, Figuras 14 a 16; buzzers a 5 V (pin VU) con el 2N2222A, LEDs alimentados por D6, reinicios al sonar y cómo se resolvieron, alimentación por powerbank, `sin_comunicacion`; justificar que no tiene sensor |
| 3.7 Sensor adicional | Vacío | Hoy no hay sensor adicional; decidir qué se pone |

Cada nodo lleva la misma plantilla: identificación y función, variables adquiridas, tabla de componentes (componente, modelo, cantidad, especificaciones eléctricas), tabla de pines (pin NodeMCU, GPIO, conectado a, interfaz, función), diagrama de Fritzing con su `.fzz`, fotos del prototipo, lógica de funcionamiento con diagrama de estados, muestreo y transmisión, eventos y alarmas, expresiones booleanas con tabla de verdad, y enlace al código en el repo.

**4. Comunicaciones y APIs**

| Sección | Estado | Qué debe llevar o qué falta |
| --- | --- | --- |
| 4.1 Infraestructura Wi-Fi | Vacío | Tec-IoT, 2.4 GHz, canal 6 |
| 4.2 Broker MQTT | Lleno, corregir | Dice que el prefijo "no se publica en el repositorio" y que es un dato privado, pero sí va dentro del zip de la librería |
| 4.3 Jerarquía y nomenclatura de tópicos | Lleno, corregir | La Tabla 13 dice "temperatura fuera de 2 a 8 °C"; pasar a 20 a 25 °C |
| 4.4 Estructura de los mensajes | Vacío | Telemetría, alarma, estado y Last Will (sección 7 de este contexto) |
| 4.5 Mensajes reales generados por los nodos | Vacío | Figura 17: capturas del cliente de HiveMQ o del Serial |
| 4.6 Frecuencia y condiciones de publicación | Vacío | Telemetría cada 10 s, estado cada 6 lecturas, alarmas por evento |
| 4.7 Estado, eventos, alarmas y comandos | Vacío | Aclarar que no hay comandos por MQTT; la actuación va por ESP-NOW |
| 4.8 Reconexión y manejo de fallas | Lleno, corregir | Describe la cola de 24 y LittleFS solo para `seq` y `aseq`; actualizar a la 3.4 (alarmas en LittleFS) y cambiar "todavía no se ha probado en las placas" por los resultados reales |
| 4.9 Comunicación ESP-NOW entre nodos | Vacío | Canal 6, unicast, estructura de 13 bytes, latidos con bits de alarmas activas, relevo del nodo 2 |
| 4.10 Diagrama de secuencia de mensajes | Vacío | Figura 18: lectura normal y alarma |
| 4.11 Función de la API en la arquitectura | Lleno | |
| 4.12 Endpoints | Lleno, revisar | Tabla 14 lista; la fila de `/api/resumen` dice "lecturas fuera de 2 a 8 °C". La Tabla 15 (formato de solicitudes y respuestas por endpoint) está vacía |
| 4.13 Ejemplos de solicitudes y respuestas | Vacío | Ejemplos reales |
| 4.14 Pruebas con herramientas de validación | Vacío | Figura 19: Thunder Client, Postman o Swagger (`/docs`) |
| 4.15 Solicitudes generadas por los dispositivos | Vacío | Figura 20: log del suscriptor con el `seq` del nodo y la respuesta de la API |

**5. Base de datos**

| Sección | Estado | Qué debe llevar o qué falta |
| --- | --- | --- |
| 5.1 Sistema gestor y modelo de almacenamiento | Lleno | |
| 5.2 Diagrama entidad-relación | Vacío | Figura 21 |
| 5.3 Modelo relacional | Vacío | Figura 22 |
| 5.4 Diccionario de datos | Lleno | Tabla 16 completa |
| 5.5 Identificación de nodos, sensores y mediciones | Lleno | |
| 5.6 Registro de fechas y horas | Lleno | |
| 5.7 Eventos, alarmas y estados | Lleno | |
| 5.8 Usuarios y privilegios | Lleno | |
| 5.9 Consultas SQL | Vacío | Tabla 17 (consulta, propósito, tablas, usada por) |
| 5.10 Relación con MQTT, la API y el tablero | Lleno | |
| 5.11 Evidencia de registros reales | Vacío | Figura 23 |

**6. Tablero de visualización**

| Sección | Estado | Qué debe llevar o qué falta |
| --- | --- | --- |
| 6.1 Tecnologías utilizadas | Lleno | |
| 6.2 Organización de vistas y componentes | Vacío | |
| 6.3 a 6.8 Vistas Resumen, Gráfica, Detalle de nodo, Alarmas, Bitácora y Configuración | Vacío | Figuras 24 a 29 con datos reales; cada una explica qué muestra, de qué endpoint viene y cómo ayuda a la cadena de frío |
| 6.9 Indicadores | Vacío | Al menos 5, con definición y cálculo |
| 6.10 Interacción y control de actuadores | Vacío | Tablero de solo lectura; actuadores por ESP-NOW como decisión de diseño |
| 6.11 Origen de la información y actualización | Lleno | La Tabla 18 (componente, vista, endpoint, tabla de origen, actualización) está vacía |

**7. Alimentación y autonomía**

| Sección | Estado | Qué debe llevar o qué falta |
| --- | --- | --- |
| 7.1 Solución de alimentación | Vacío | Nodos 1 a 4: 18650, HT7333, capacitor, divisor en A0 y switch. Nodo 5: powerbank de 50,000 mAh por micro-USB, sin regulador |
| 7.2 Presupuesto energético por nodo | Vacío | Tablas 19 y 20; incluir el consumo del divisor del nodo 4 |
| 7.3 Cambios respecto al presupuesto de la Etapa 2 | Vacío | Nodos siempre despiertos, intervalo de 10 s |
| 7.4 Capacidad útil de la batería | Vacío | Pérdidas de regulación y factor 0.85 × 0.85 |
| 7.5 Estrategias de ahorro de energía | Vacío | Solo el nodo 2 duerme |
| 7.6 Resultados de las pruebas energéticas | Vacío | Figura 30: corriente medida y descarga |
| 7.7 Comparación con la meta de 120 horas | Vacío | Estimada contra comprobada; mencionar el nodo 4 |

**8. Validación experimental**

| Sección | Estado | Qué debe llevar o qué falta |
| --- | --- | --- |
| 8.1 Metodología e instrumentos | Vacío | Termómetro, multímetro, etc. |
| 8.2 Pruebas individuales de los nodos | Vacío | |
| 8.3 Pruebas de integración | Vacío | MQTT, ESP-NOW, API, base, tablero, actuadores; prueba del relevo |
| 8.4 Pruebas de funcionamiento integral | Vacío | Temperatura fuera de 20 a 25 °C, apertura, impacto, orientación, batería baja, varios nodos a la vez, pérdida de Wi-Fi o broker, falla del nodo 1 y relevo |
| 8.5 Validación de extremo a extremo | Vacío | Tabla 21: mismo `seq` en Serial, log del suscriptor, fila en MySQL y tablero; prueba del relevo |
| 8.6 Matriz de pruebas | Vacío | Tabla 22 con ID, requerimiento, condiciones iniciales, procedimiento, resultado esperado, resultado obtenido, criterio de aceptación, estado y evidencia; se pueden reusar las PV-01 a PV-19 de la Etapa 1 y las P1 a P7 de la Etapa 2 |
| 8.7 Pruebas no satisfactorias | Vacío | Incluir las 15 lecturas con fecha de 1970 (`sync=0`) |
| 8.8 Evidencias | Vacío | Figura 31; también las pruebas automáticas (pytest y Vitest) como evidencia complementaria |

**9. Video demostrativo**

| Sección | Estado | Qué debe llevar o qué falta |
| --- | --- | --- |
| 9.1 Enlace al video | Vacío | YouTube no listado, Drive u OneDrive |
| 9.2 Verificación de permisos | Vacío | Desde ventana privada u otra cuenta, con fecha |
| 9.3 Contenido del video | Vacío | Tabla 23 (segmento, contenido, presenta, minuto) |

El video dura de 6 a 8 minutos y participan los cinco. Contenido mínimo: presentación (nombre completo y matrícula de cada uno, problemática y objetivo), arquitectura, hardware, MQTT y APIs funcionando, registros en la base, tablero, demostración integral con estímulos reales (calor, abrir la caja, golpe, inclinación, apagar un nodo) y resultados y limitaciones.

**10. Resultados generales:** 10.1 a 10.4 vacías. En 10.4 van, entre otras, el divisor del nodo 4, un broker propio con TLS, dominio fijo para la API, servicios en el servidor, PCB y guardar todo el viaje sin red.

**11. Referencias y anexos:** 11.1, 11.2 y 11.4 vacías. 11.3 solo tiene el enlace al repo; faltan los `.fzz`, el enlace al tablero (https://thermaguard-dashboard.vercel.app, con la nota de que solo muestra datos con el servidor y el túnel encendidos), las instrucciones de configuración y la verificación de acceso de los profesores. Hojas de datos para 11.2: ESP8266EX, HT7333, DHT11, ADXL335, SN74HC4852N, buzzer, LED y batería 18650.

**12. Conclusiones individuales:** las cinco vacías. Cada integrante escribe la suya en primera persona, alrededor de una página, como reflexión y no como cuestionario: contribución personal, aprendizajes técnicos, integración de los módulos, un reto técnico y cómo ayudó a resolverlo, qué tanto cumple la solución y qué cambiaría. Para Toño: servidor y despliegue (sin SSH, túnel en HTTP/2), contrato MQTT y ESP-NOW, librería ThermaGuard, sketches de los nodos 3 y 5, asesoría del nodo 4, presupuesto energético y prueba P7, y compras. Para Carlos: el nodo 4.

## 16. Cambios respecto al diseño de la Etapa 2 (para la sección 1.9)

| Tema | Etapa 2 (23 de octubre) | Diseño final |
| --- | --- | --- |
| Broker | Mosquitto en Docker, con usuario por nodo | HiveMQ público, sin credenciales, con prefijo aleatorio |
| Mensajes retenidos | Estado y configuración retenidos | Nada retenido; no hay tópico de configuración |
| Base de datos | SQLite en la Etapa 1, PostgreSQL en el modelo de la Etapa 2 | MySQL 8.0 en el servidor del Tec |
| Ruta a la base | Backend con API | Igual: solo la API toca MySQL |
| Sensores | DHT22, MPU6050, reed y LDR, HC-SR04P, PIR AM312 | DHT11 (nodos 1 y 2), LDR GL5516 (nodo 3), ADXL335 con SN74HC4852N (nodo 4); salieron el ultrasónico, el PIR y el reed |
| Actuadores | Ventilador (nodo 1), buzzer y LED (nodo 3), LED por nodo | Nodo 5 dedicado: 4 buzzers de 5 V y 3 LEDs de alta potencia, disparados solo por ESP-NOW; suenan solo apertura y orientación, con el mismo patrón (decisión 23). El motor de vibración se descartó |
| Rango de temperatura | 2 a 8 °C (vacunas) | 20 a 25 °C en la demo, porque no hay caja fría |
| Detección de golpes | Interrupción del MPU6050 | Muestreo continuo del ADXL335 (pico entre lecturas) |
| Bajo consumo | Deep sleep (nodos 1 y 4), light sleep (2, 3 y 5), lectura cada 60 s, envío cada 5 min | Nodo 1 siempre despierto, nodo 2 en deep sleep como respaldo, nodos 3 a 5 despiertos, intervalo de 10 s |
| Operación sin internet | Todo el viaje en LittleFS (2 MB) | Alarmas en LittleFS (hasta 200); telemetría en cola en RAM de 24 mensajes; `seq` y `aseq` en LittleFS |
| Pérdida de comunicación | El backend marca sin conexión a los 10 min | El nodo 5 detecta `sin_comunicacion` por latidos ESP-NOW (35 s) |
| Librería MQTT | AsyncMqttClient | MQTT de Joel Gaehwiler (256dpi) |
| Firmware | Firmware de referencia | Librería ThermaGuard con un sketch por nodo |
| Alimentación | Celda 18650 con regulador HT7333 | 18650 con HT7333 en los nodos 1 a 4; powerbank de 50,000 mAh por micro-USB en el nodo 5 |

## 17. Reglas del equipo

- Los nodos se nombran por función: **temperatura**, **temperatura respaldo**, **luz**, **acelerómetro** y **actuadores**. El número (`NODO_ID` 1 a 5) solo se usa en `config.h`, la base de datos y los tópicos.
- No hay firmware global: cada programador hace su sketch y todos comparten la librería. Nadie edita los archivos de la librería; si cambia algo del contrato, se publica un zip nuevo.
- Nada del proyecto se trata como secreto (decisión 17). Los `config.h` y los `.env` siguen fuera del repo por cómo está armado (`.gitignore`), no por secreto.
- Las pruebas automáticas no tocan la base del Tec. En DBeaver solo se hacen SELECT. Los cambios a la base los hace Toño con `admin`.
- No mencionar Claude Code en el reporte.
- En los commits de `nodos/` no se incluyen cambios de `api/`.
- `CONTEXTO.md` se sube y se baja directo a `main` con `actualizar` y `bajar` en Claude Code, sin PR. Si hay contradicciones, el agente pregunta antes de dejar los cambios.
- No se hace force push ni se reescribe el historial.
- Los PR se aceptan con "Create a merge commit", no con squash.
- Al subir un sketch, revisar que no se cuele texto fuera de comentarios en las primeras líneas (lo que rompió el nodo 4).
- Al salir del escritorio remoto del servidor: desconectar, nunca cerrar sesión.
- Redacción: español natural, sin muletillas de IA ni rayas; títulos en negritas y texto negro.

## 18. Pendientes y cosas por confirmar

Ya se resolvieron y no van aquí: la alimentación del nodo 5 (powerbank), la versión de la librería (3.4.3 en `ThermaGuard8.zip`), los client IDs (revisados contra el código), el estado `dormido` (está desde la 3.4), la autoría del nodo 4 (Carlos), los reguladores (4, uno por nodo del 1 al 4), los profesores en la portada (ya están), el modelo del LDR (GL5516), cómo se conectan los LEDs y los buzzers del nodo 5, el umbral de batería baja (3.30 V, el que ya tiene la librería), `ThermaGuard8.zip` en el repo, los sketches de los nodos 3, 4 y 5 en `nodos/`, la basura del nodo 4 (ya se quitó), `leerBateria` del nodo 5 (regresa NAN), el rango de temperatura de la API y el tablero (ya es de 20 a 27 °C en el repo, 856cffe) y el multiplexor del nodo 4 (SN74HC4852N).

### Por confirmar

1. **Batería real de los nodos 1 a 4:** en la base la del nodo 1 es simulada (3.85 V) y de los nodos 2 y 4 no hay lecturas de `bat` (los nodos 3 y 4 ya la leen en el código). Hace falta para la alarma de batería y para la sección 7.
2. **Powerbank del nodo 5:** verificar que no se apague solo. Muchos powerbanks cortan la salida cuando el consumo es bajo, y la NodeMCU consume poco cuando los buzzers están apagados. El nodo 5 estuvo sin publicar de las 22:20 a las 23:46 del 1 de diciembre; podría ser esto.
3. **TOPIC_PREFIX en el reporte:** ya no es secreto, pero hay que decidir si el reporte lo muestra. La frase de la sección 4.2 hay que corregirla de todos modos, porque el prefijo sí está dentro del zip del repo.
4. **Segunda duda de Diego sobre los nodos 1 y 2:** sigue sin contarse.
5. **Retroalimentación del profesor en el Avance 1**, para la sección 1.9.
6. **Motivo de los reinicios del nodo 5:** confirmar con el Monitor Serie que son caídas de voltaje (sección 5.7). El sketch propuesto imprime `ESP.getResetReason()` al arrancar: si dice "Power On" o "External System" sin que nadie lo haya desconectado, fue el voltaje.

### Código y repo

- Corregir el nombre del zip en las líneas 13 y 17 de `nodos/README.md`: dicen `ThermaGuard.zip` y debe ser `ThermaGuard8.zip`.
- Reinstalar la librería 3.4.3 (`ThermaGuard8.zip`) en las placas de los nodos 2 y 5 y volver a cargarles su sketch (el nodo 5 la necesita por `cfg.canalWifi`; al nodo 2 le basta la 3.4.1 o posterior). Los nodos 1, 3 y 4 no cambian.
- Decidir si los nodos 1 a 4 también usan `cfg.canalWifi = TG_CANAL_ESPNOW`. Hoy no lo tienen: si alguno se conecta a un punto de acceso de Tec-IoT en otro canal, el nodo 5 deja de oírlo por ESP-NOW.
- Renato sube la versión final del sketch del nodo 3, partiendo de 9425f5c (antirrebote de Toño: 200 ms para abrir y 1 s para cerrar). Cuando esté, se compila, se sube a la placa y se actualiza la sección 5.5 con sus pines, umbrales y variables.
- Subir a la placa el sketch del nodo 5 que ya está en main (b851435 y fdea4bf, 2 de diciembre: alarmas retomadas de 8a8ea63 y decisión 23, con la temperatura en `sinActuar`, `PULSO_ON_MS` y `PULSO_OFF_MS` de 500 ms y sin `DURACION_MS`; 17253cc: `cfg.canalWifi` y la línea `[RED]`, con la librería 3.4.3). Compilarlo primero: se escribió sin compilar.
- Reinicios del nodo 5 (los buzzers ya están en VU y se sigue reiniciando). En este orden:
  1. Con el sketch nuevo, ver en el Monitor Serie el motivo del reinicio. "Power On" o "External System" sin desconectarlo es voltaje; "Hardware Watchdog", "Software Watchdog" o "Exception" es software.
  2. Si es voltaje: un diodo (1N4007 o 1N4148) en paralelo con los buzzers, con el cátodo a los 5 V y el ánodo al colector del 2N2222A, para el pico de la bobina al apagarlos; y un capacitor de 470 a 1000 µF entre VU y GND cerca de los buzzers.
  3. Si sigue: probar con el nodo 5 conectado a la laptop en lugar del powerbank, para descartar el cable o el powerbank.
  4. Con la decisión 23 la apertura ya suena 0.5 s encendido y 0.5 s apagado y la temperatura ya no suena, así que el nodo 5 exige menos energía. Si con eso deja de reiniciarse, confirma que era energía.
- LEDs del nodo 5 (opcional): no son los que tiran la placa. Pasarlos a un transistor desde 5 V, con una resistencia por LED (unos 100 Ω para un LED blanco a 20 mA), solo serviría para que brillen más y no forzar el pin. Si se quedan como están, el reporte justifica que van sin resistencia y con unos 12 mA (Tabla 11).
- El rango de 20 a 27 °C ya está en el código de la API (`TEMP_MIN` y `TEMP_MAX` en `api/app/rutas/dashboard.py`) y del tablero (`TEMPERATURA` en `dashboard/src/utils/umbrales.js`). Falta actualizar la API en el servidor (de paso queda la versión que acepta `dormido`) y desplegar el tablero en Vercel.
- Opcional: agregar `respaldo_activo:*` a la lista de estados de la API para quitar el WARNING.
- Actualizar el PDF del contrato (sigue en v3.1) a lo que ya hace la librería (3.2 a 3.4.3), o anexar el contrato 3.4.
- Decidir qué hacer con las líneas "Co-Authored-By: Claude" de los commits antes de darles acceso a los profesores (los commits del contexto del 1 de diciembre, 013645f y b801c55, también las traen), crear el tag de entrega y dar acceso de lectura a los profesores.

### Servidor y base

- Corregir el catálogo de sensores con `admin` para que quede como en la sección 11. Usar UPDATE y no DELETE, porque `mediciones` tiene llave foránea a `sensores`.
- Actualizar la API del servidor (ver arriba).

### Pruebas

- Prueba del relevo: sacar de `estados_nodo` la hora del `respaldo_activo:sin_latido` que ya está en la base, o repetirla (apagar el nodo 1 y comprobar que el nodo 2 toma el control y que suena el nodo 5). Va en las secciones 4.9, 8.3 y 8.5.
- Prueba de `sin_comunicacion` apagando el nodo 3 o el 4 (ya hay alarmas en la base; falta documentarla).
- Probar las alarmas de temperatura con el rango 20 a 25 °C.
- Probado el 1 de diciembre: al voltear la caja suenan los actuadores del nodo 5 y el tablero muestra la alarma; al abrir la caja el tablero muestra la apertura, pero el nodo 5 se reinicia y deja de sonar (sección 5.7). El 2 de diciembre, con los buzzers en VU, se sigue reiniciando. Falta: repetir con los sketches nuevos y la 3.4.3 en las placas, probar que la alarma de apertura se apague al cerrar (el LED está a 1 cm de la LDR y la histéresis es de 0.1 %), calibrar `bat` del nodo 3 con multímetro y sacar capturas para el reporte.
- Medir la corriente de cada nodo y hacer la prueba de descarga para la sección 7.6.
- Llenar la matriz de pruebas (Tabla 22).

### Documento "Entregable 4"

- Corregir 4.2 (frase del prefijo), la Tabla 13 de 4.3 (rango), 4.8 (librería 3.4 y resultados reales) y la fila de `/api/resumen` de la Tabla 14 (la API ya cuenta con 20 a 27 °C desde 856cffe).
- Llenar las secciones vacías de la sección 15.2 de este contexto y las tablas vacías: 1, 2, 3 a 12, 15, 17, 18 y 19 a 23.
- Producir los diagramas de Fritzing y sus `.fzz`, las fotos de cada nodo, los diagramas de estados, el diagrama de arquitectura y el de secuencia, y las capturas con datos reales.
- Completar 11.3 con el enlace al tablero, los `.fzz`, las instrucciones y el acceso de los profesores.
- Grabar el video y verificar sus permisos.
- Cada integrante escribe su conclusión.

# Cadena de frío IoT: suscriptor MQTT + API REST (FastAPI + MySQL)

Monitoreo de un contenedor de vacunas (2 a 8 °C). Cinco nodos ESP8266 publican lecturas por MQTT, un **suscriptor** las recibe y se las manda por HTTP a una **API REST**, y la API las guarda en **MySQL**. Un dashboard en React lee los datos con GET a través de un túnel de Cloudflare.

Requisito del profesor: **solo la API se conecta a MySQL**, y se tiene que poder demostrar (ver [1.2](#12-cómo-demostrar-que-solo-la-api-toca-mysql)).

**Despliegue en el servidor del Tec paso a paso (Windows o Linux, comandos para teclear a mano): [DESPLIEGUE_SERVIDOR.md](DESPLIEGUE_SERVIDOR.md).**

## Índice

1. [Qué es y arquitectura](#1-qué-es-y-arquitectura)
2. [Estructura de carpetas](#2-estructura-de-carpetas)
3. [Base de datos](#3-base-de-datos)
4. [Desplegar la API en el servidor](#4-desplegar-la-api-en-el-servidor)
5. [Túnel de Cloudflare](#5-túnel-de-cloudflare)
6. [Suscriptor en el servidor](#6-suscriptor-en-el-servidor)
7. [Broker HiveMQ, tópicos y payloads](#7-broker-hivemq-tópicos-y-payloads)
8. [Riesgos del broker público](#8-riesgos-del-broker-público)
9. [Endpoints](#9-endpoints)
10. [Pruebas](#10-pruebas)
11. [Problemas comunes](#11-problemas-comunes)
12. [Desarrollo local](#12-desarrollo-local)

---

## 1. Qué es y arquitectura

Todo corre en el **servidor del Tec**, donde también está MySQL. Lo único externo es el broker público de HiveMQ y el túnel de Cloudflare.

```
  Nodos ESP8266 (1..5)
  client_id thermaguard-XXXX-nodo1 ... nodo5
          │  MQTT (TCP 1883, QoS 1)
          ▼
  ┌──────────────────────────────┐
  │ broker.hivemq.com:1883       │  broker público, sin usuario ni contraseña
  └──────────────────────────────┘
          │  MQTT  suscripción a TOPIC_PREFIX/#
          ▼
 ┌─────────────────────── Servidor del Tec ───────────────────────┐
 │                                                                 │
 │  suscriptor/  (paho-mqtt + httpx, SIN driver MySQL)             │
 │      │  HTTP POST + X-API-Key  →  http://localhost:8000         │
 │      ▼                                                          │
 │  api/  FastAPI en 127.0.0.1:8000  (PyMySQL)                     │
 │      │  localhost:3306, usuario mcu (solo SELECT e INSERT)      │
 │      ▼                                                          │
 │  MySQL, base iot  (nunca se expone hacia fuera)                 │
 │                                                                 │
 │  cloudflared ──► http://localhost:8000                          │
 └──────▲──────────────────────────────────────────────────────────┘
        │  HTTPS (solo GET desde el dashboard)
  Dashboard React  ──►  https://<túnel>  (trycloudflare o dominio propio)
```

Datos clave del despliegue:

| Qué | Valor |
|---|---|
| Broker | `broker.hivemq.com:1883`, sin credenciales |
| `TOPIC_PREFIX` | `thermaguard-XXXX/cadenafrio/v1/contenedor_01` (nodos y suscriptor usan el mismo) |
| client_id del suscriptor | `thermaguard-XXXX-suscriptor` |
| client_id de cada nodo | propio y único, p. ej. `thermaguard-XXXX-nodo1` |
| API | `127.0.0.1:8000` en el servidor; el suscriptor usa `API_URL=http://localhost:8000` |
| MySQL | `localhost:3306`, base `iot`, usuario `mcu`. Solo la API se conecta |
| Hacia fuera | únicamente la API, con un túnel de Cloudflare a `http://localhost:8000` |

> `XXXX` es una clave aleatoria que se comparte **solo por privado**. Reemplázala igual en `TOPIC_PREFIX`, en `MQTT_CLIENT_ID` y en el firmware de los nodos. `API_KEY` también se comparte por privado y debe ser la misma en `api/.env` y `suscriptor/.env`.

### 1.1 Qué hace cada pieza

- **Suscriptor** (`suscriptor/`): se suscribe con QoS 1 y sesión persistente, separa las líneas NDJSON, descarta las que no son JSON o cuyo `nodo_id` no coincide con el del tópico (solo las registra en su log) y manda el resto en **un solo POST** a la API. El PUBACK al broker se manda **solo cuando la API responde** (2xx, o un 4xx definitivo que se registra como ERROR). Si la API no contesta, o responde 5xx, 408 o 429, reintenta sin límite con espera de 1, 2, 4… hasta 30 s.
- **API** (`api/`): valida cada línea (campos, rangos físicos, timestamp), guarda todo el bloque en una transacción y responde cuántas filas insertó, cuántas estaban repetidas, cuántas chocaron (conflictos), cuántas rechazó y cuántas variables ignoró. También ofrece los GET para el dashboard.

### 1.2 Cómo demostrar que solo la API toca MySQL

1. **Venvs separados**: `api/.venv` y `suscriptor/.venv`. Cada componente instala solo su `requirements.txt`.
2. **`suscriptor/requirements.txt`** solo tiene `paho-mqtt>=2.0`, `httpx` y `python-dotenv`. No hay driver de MySQL.
3. **`suscriptor/.env` no tiene ninguna variable `DB_*`**: el suscriptor no conoce el host, el usuario ni la contraseña de la base. Solo tiene `MQTT_*`, `TOPIC_PREFIX`, `API_URL` y `API_KEY`.
4. **grep vacío**:

   ```bash
   grep -ri mysql suscriptor/ --exclude-dir=.venv
   echo "código de salida: $?"     # 1 = no encontró nada
   ```

   No imprime nada. **Ojo:** sin `--exclude-dir=.venv` sí salen resultados, dentro de `suscriptor/.venv/.../pygments/`. Pygments es una dependencia de pytest (que se instala en el venv del suscriptor para correr los tests) y trae resaltado de sintaxis para SQL de MySQL. No es un driver ni se conecta a nada.
5. Opcional: `suscriptor/.venv/bin/pip freeze | grep -i mysql` también sale vacío.

En la API, el único módulo que abre conexiones es `api/app/db.py`.

---

## 2. Estructura de carpetas

```
cadena_frio_iot/
├── api/                          # ÚNICO componente con driver MySQL (PyMySQL)
│   ├── app/
│   │   ├── main.py               # FastAPI, CORS, routers, carga del catálogo al arrancar
│   │   ├── config.py             # lee api/.env (pydantic-settings)
│   │   ├── db.py                 # conexión PyMySQL, sesión en UTC, detección del error 1062
│   │   ├── seguridad.py          # header X-API-Key para los POST
│   │   ├── validacion.py         # rangos físicos, timestamps, validación de líneas
│   │   ├── catalogo.py           # cache de envío activo, nodos, variables y sensores
│   │   ├── esquemas.py           # modelos Pydantic (salen en /docs)
│   │   └── rutas/
│   │       ├── telemetria.py     # POST /api/telemetria
│   │       ├── alarmas.py        # POST /api/alarmas
│   │       ├── estado.py         # POST /api/estado
│   │       ├── consultas.py      # GET /api/nodos/ultima, /api/mediciones, /api/alarmas, /api/health
│   │       └── comun.py
│   ├── tests/                    # pytest con una base falsa en memoria (no se conecta a MySQL)
│   ├── .env.example              # plantilla de api/.env
│   ├── iniciar_api.sh            # crea el venv, instala y arranca uvicorn en 127.0.0.1:8000
│   ├── cadena-frio-api.service   # ejemplo de servicio systemd
│   ├── requirements.txt          # fastapi, uvicorn, pymysql, pydantic, pydantic-settings
│   └── requirements-dev.txt      # + pytest, httpx
├── suscriptor/                   # SIN driver MySQL: paho-mqtt + httpx
│   ├── suscriptor.py             # cliente MQTT, cola, hilo trabajador, ack manual, log
│   ├── cliente_api.py            # POST a la API con reintentos
│   ├── parseo.py                 # tópicos y NDJSON
│   ├── config.py                 # lee suscriptor/.env
│   ├── tests/                    # pytest (API y broker simulados)
│   ├── .env.example
│   ├── iniciar_suscriptor.sh
│   └── requirements.txt
├── sql/                          # los corre el admin de MySQL (salvo los de solo lectura)
│   ├── 00_inspeccion_lectura.sql # solo lectura: versión, zona horaria, permisos, tablas
│   ├── 01_esquema.sql            # CREATE TABLE IF NOT EXISTS
│   ├── 02_seed.sql               # envíos, nodos, variables, sensores
│   └── 99_verificacion.sql       # solo lectura: SELECTs de las pruebas
├── pruebas/
│   ├── correr_pruebas.sh         # pruebas 1, 2, 2b, 3 y 5 (en el servidor)
│   ├── prueba4_mqtt.sh           # prueba 4: publica al broker y verifica por GET
│   ├── bloque_valido.json
│   ├── bloque_conflicto.json
│   └── bloque_invalido.json
├── .gitignore                    # **/.env, **/.venv/, *.log, pruebas/resultados_*.txt
└── README.md
```

Los `.env` reales (`api/.env`, `suscriptor/.env`) **no se suben a git**. El código no lee ningún `.env` de la raíz del proyecto.

---

## 3. Base de datos

### 3.1 Crear tablas y catálogo (lo hace el admin de MySQL)

El usuario `mcu` no puede crear tablas y **la API nunca crea ni altera tablas**. El administrador de MySQL corre, en este orden:

```bash
mysql -h localhost -u <admin> -p iot < sql/01_esquema.sql
mysql -h localhost -u <admin> -p iot < sql/02_seed.sql
```

- `01_esquema.sql` usa `CREATE TABLE IF NOT EXISTS`: se puede correr de nuevo, pero no cambia una tabla que ya exista.
- `02_seed.sql` usa IDs fijos e `INSERT … ON DUPLICATE KEY UPDATE`: se puede correr dos veces sin duplicar nada (en `envios` solo actualiza la descripción). Al final imprime el mapa nodo → variable → sensor.

Tablas: `envios`, `nodos`, `variables`, `sensores`, `sensor_variable`, `mediciones`, `alarmas`, `estados_nodo`, `registros_rechazados`.

Lo que siembra `02_seed.sql`:

| Envío | id | Uso |
|---|---|---|
| `ENV-2026-001` | 1 | envío real (evidencia final) |
| `ENV-PRUEBAS` | 2 | pruebas aisladas (seq 900000+) |

| Nodo | Nombre | Variables |
|---|---|---|
| 1 | Térmico (dentro) | `temp`, `hum` (DHT22), `bat` |
| 2 | Dinámico (base) | `accel`, `inclinacion` (MPU6050), `bat` |
| 3 | Intrusión (borde, imán en la tapa) | `apertura` (reed), `luz` (LDR), `bat` |
| 4 | Carga (cara interior de la tapa) | `distancia` (HC-SR04P), `bat` |
| 5 | Presencia (fuera) | `presencia` (PIR AM312), `bat` |

`bat` sale de un "Divisor A0" por nodo (sensores 7 a 11).

### 3.2 Archivos de solo lectura

- `sql/00_inspeccion_lectura.sql`: versión, zona horaria, `sql_mode`, permisos del usuario, tablas y conteos. Se puede correr con `mcu`. Si falta alguna tabla, usa `--force` para que siga:
  ```bash
  mysql --force -h localhost -u mcu -p iot < sql/00_inspeccion_lectura.sql
  ```
- `sql/99_verificacion.sql`: los SELECT de las pruebas 1 a 4, filtrados por `ENV-PRUEBAS`. También se corre con `mcu`:
  ```bash
  mysql -h localhost -u mcu -p iot --table < sql/99_verificacion.sql
  ```

### 3.3 Permisos de `mcu` y duplicados (error 1062)

`mcu` tiene **solo `SELECT` e `INSERT`** sobre `iot.*` (sin UPDATE, DELETE, DROP ni ALTER). Por eso:

- No se puede usar `INSERT … ON DUPLICATE KEY UPDATE` (necesita UPDATE). Tampoco se usa `INSERT IGNORE`, porque convertiría en advertencia cualquier otro error y se perderían datos sin enterarse.
- La API hace un `INSERT` normal por cada (línea, variable). La tabla `mediciones` tiene `UNIQUE uq_medicion (id_envio, nodo_id, seq, id_variable)`. Si el INSERT falla con **error 1062** (clave duplicada), InnoDB deshace solo esa sentencia y la transacción sigue. La API lee la fila guardada y compara:
  - mismo `valor` (tolerancia 1e-9) y mismo `ts_nodo` → **repetida**: es un reenvío normal de QoS 1.
  - otro valor u otra hora → **conflicto**: no se sobrescribe y se registra `WARNING posible reinicio del nodo nodo_id=… seq=… variable=… guardado=(…) nuevo=(…)` en el log de la API.
- Cualquier otro error de MySQL hace rollback de todo el bloque y responde 500; el suscriptor reintenta.
- Las alarmas funcionan igual con `UNIQUE uq_alarma (id_envio, nodo_id, aseq)`.
- Los datos de prueba no se pueden borrar (no hay DELETE). Por eso van en un envío aparte, `ENV-PRUEBAS`.

### 3.4 Horas en UTC

Todas las columnas `ts_*` son `DATETIME(3)` en **UTC**, sin zona. El servidor MySQL tiene `@@time_zone = SYSTEM` (hora del centro de México), así que no se usa `NOW()` ni `CURRENT_TIMESTAMP`: la API calcula `ts_recepcion` en Python, en UTC, y además fija `SET time_zone='+00:00'` en cada conexión. Los timestamps que mandan los nodos (`"2026-11-26T20:05:00Z"`) se convierten a UTC y se guardan en `ts_nodo`. Los GET regresan las horas en ISO 8601 con `Z`.

---

## 4. Desplegar la API en el servidor

### 4.1 Copiar la carpeta

Desde tu máquina, sin venvs ni `.env`:

```bash
rsync -av --exclude '.venv' --exclude '.env' --exclude '__pycache__' --exclude '*.log' \
  cadena_frio_iot/ USUARIO@SERVIDOR:/home/USUARIO/cadena_frio_iot/
```

(o `scp -r`, o `git clone` si ya está en GitHub). Se necesita Python 3.9 o mayor. En Debian/Ubuntu, si `python3 -m venv` falla: `sudo apt install python3-venv`.

### 4.2 Crear `api/.env`

```bash
cd /home/USUARIO/cadena_frio_iot
cp api/.env.example api/.env
python3 -c "import secrets; print(secrets.token_urlsafe(32))"   # genera la API_KEY
nano api/.env
chmod 600 api/.env
```

| Variable | Valor | Para qué |
|---|---|---|
| `DB_HOST` | `localhost` | MySQL está en el mismo servidor. Si `mcu` no conecta, prueba `127.0.0.1` (ver nota) |
| `DB_PORT` | `3306` | |
| `DB_NAME` | `iot` | |
| `DB_USER` | `mcu` | usuario con solo SELECT e INSERT |
| `DB_PASSWORD` | la contraseña de `mcu` | |
| `API_KEY` | la llave generada | la misma va en `suscriptor/.env`; la piden todos los POST |
| `ENVIO_ID` | `ENV-PRUEBAS` durante las pruebas, `ENV-2026-001` al terminar | envío activo: código o id numérico. Todo se guarda y se consulta en ese envío |
| `CORS_ORIGINS` | p. ej. `http://localhost:5173,http://localhost:3000` | orígenes del dashboard que pueden llamar a la API, separados por comas (ver [5.3](#53-cors)) |
| `LOG_LEVEL` | `INFO` (opcional) | `DEBUG`, `INFO` o `WARNING` |

> **Nota sobre `localhost`:** si `mcu` no conecta con `DB_HOST=localhost` (por ejemplo, porque existe un usuario anónimo `''@localhost` que gana la comparación de MySQL), cambia a `DB_HOST=127.0.0.1` y reinicia la API.

Las variables de entorno del sistema tienen prioridad sobre `api/.env`.

### 4.3 Arrancar a mano

```bash
bash api/iniciar_api.sh
```

Crea `api/.venv` si no existe, instala `requirements.txt` y arranca `uvicorn app.main:app --host 127.0.0.1 --port 8000`. Se puede cambiar con `PYTHON=python3.11`, `HOST=…`, `PORT=…`. Comprueba desde el mismo servidor:

```bash
curl -s http://127.0.0.1:8000/api/health
```

Al arrancar, la API carga el catálogo (envío activo, nodos, variables, sensores). Si la base está caída o faltan tablas, **la API arranca igual** y `/api/health` dice qué falta.

### 4.4 Dejarla como servicio (systemd)

`api/cadena-frio-api.service` es un ejemplo. Reemplaza **`USUARIO`** (en `User=`, `WorkingDirectory=` y `ExecStart=`) por tu usuario de Linux, y la ruta `/home/USUARIO/cadena_frio_iot` si clonaste en otra carpeta. El venv tiene que existir antes (corre `iniciar_api.sh` una vez y detenlo con Ctrl+C).

```bash
sed -i 's/USUARIO/tu_usuario/g' api/cadena-frio-api.service   # o edítalo a mano
sudo cp api/cadena-frio-api.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now cadena-frio-api
systemctl status cadena-frio-api
journalctl -u cadena-frio-api -f                 # log de la API (aquí salen los WARNING de conflictos)
sudo systemctl restart cadena-frio-api           # después de cambiar api/.env (p. ej. ENVIO_ID)
```

La API queda en el **puerto 8000, solo en 127.0.0.1**. Desde fuera solo se llega por el túnel.

---

## 5. Túnel de Cloudflare

Instala `cloudflared` en el servidor (paquete de Cloudflare para tu distribución). MySQL **nunca** se expone: el túnel solo apunta a la API.

### 5.1 Túnel rápido (sin cuenta)

```bash
cloudflared tunnel --url http://localhost:8000
```

Imprime una URL tipo `https://palabras-al-azar.trycloudflare.com`. Cambia cada vez que se reinicia el comando, así que hay que actualizar el dashboard (y `CORS_ORIGINS` si aplica). Déjalo en `tmux` para que no se corte al cerrar la sesión SSH.

### 5.2 Túnel con nombre (URL fija, requiere un dominio en Cloudflare)

```bash
cloudflared tunnel login                         # abre el navegador; elige el dominio
cloudflared tunnel create cadena-frio-api        # imprime el UUID y crea ~/.cloudflared/<UUID>.json
```

`~/.cloudflared/config.yml`:

```yaml
tunnel: <UUID>
credentials-file: /home/USUARIO/.cloudflared/<UUID>.json
ingress:
  - hostname: api-cadenafrio.tudominio.com
    service: http://localhost:8000
  - service: http_status:404
```

```bash
cloudflared tunnel route dns cadena-frio-api api-cadenafrio.tudominio.com
cloudflared tunnel run cadena-frio-api
# opcional, como servicio:  sudo cloudflared service install
```

### 5.3 CORS

El navegador solo deja que el dashboard lea la API si **el origen desde donde se sirve el dashboard** está en `CORS_ORIGINS` (esquema + host + puerto, sin `/` al final, sin comodines). Ejemplos:

- Dashboard en desarrollo (`npm run dev`): `http://localhost:5173` (ya viene en el ejemplo).
- Dashboard publicado en un dominio, o servido también por un túnel: agrega ese dominio, p. ej. `https://dashboard.tudominio.com` o `https://xxxx.trycloudflare.com`.

```bash
nano api/.env      # CORS_ORIGINS=http://localhost:5173,http://localhost:3000,https://<dominio>
sudo systemctl restart cadena-frio-api           # o reinicia iniciar_api.sh
```

`curl` no usa CORS, así que un curl que funciona no prueba que el dashboard vaya a funcionar. Los GET no llevan llave; el dashboard no necesita `X-API-Key`.

---

## 6. Suscriptor en el servidor

### 6.1 `suscriptor/.env`

```bash
cp suscriptor/.env.example suscriptor/.env
nano suscriptor/.env
chmod 600 suscriptor/.env
```

| Variable | Valor | Notas |
|---|---|---|
| `MQTT_HOST` | `broker.hivemq.com` | |
| `MQTT_PORT` | `1883` | TCP sin TLS |
| `MQTT_USER` / `MQTT_PASSWORD` | vacíos | el broker público no usa credenciales |
| `MQTT_CLIENT_ID` | `thermaguard-XXXX-suscriptor` | **único en todo el broker**; no lo uses en otro programa |
| `TOPIC_PREFIX` | `thermaguard-XXXX/cadenafrio/v1/contenedor_01` | sin `/` al final; igual al de los nodos |
| `API_URL` | `http://localhost:8000` | |
| `API_KEY` | la misma de `api/.env` | |
| `HTTP_TIMEOUT` | `10` (opcional) | segundos por POST |
| `BACKOFF_MAX` | `30` (opcional) | tope de espera entre reintentos |

No hay variables `DB_*`. `API_URL`, `API_KEY` y `TOPIC_PREFIX` son obligatorias.

### 6.2 Arrancar

```bash
bash suscriptor/iniciar_suscriptor.sh
```

Crea `suscriptor/.venv`, instala `requirements.txt` y corre `suscriptor.py`. Ctrl+C lo detiene; los mensajes que estaban en cola quedan sin ack y el broker los reentrega (si conserva la sesión, ver [8](#8-riesgos-del-broker-público)).

### 6.3 Dejarlo corriendo

Con tmux:

```bash
tmux new -s suscriptor
bash suscriptor/iniciar_suscriptor.sh
# Ctrl+B y luego D para salir sin detenerlo;  tmux attach -t suscriptor  para volver
```

Con nohup:

```bash
nohup bash suscriptor/iniciar_suscriptor.sh > /dev/null 2>&1 &
```

O con systemd, análogo al de la API (crea el venv antes corriendo el script una vez). Guárdalo como `/etc/systemd/system/cadena-frio-suscriptor.service`:

```ini
[Unit]
Description=Suscriptor MQTT Cadena de Frio IoT
After=network-online.target cadena-frio-api.service
Wants=network-online.target

[Service]
Type=simple
User=USUARIO
WorkingDirectory=/home/USUARIO/cadena_frio_iot/suscriptor
ExecStart=/home/USUARIO/cadena_frio_iot/suscriptor/.venv/bin/python suscriptor.py
Restart=on-failure
RestartSec=3
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now cadena-frio-suscriptor
```

### 6.4 `suscriptor.log` (evidencia)

Se escribe en `suscriptor/suscriptor.log` (se va agregando, no se borra al reiniciar) y también en la consola. Hora UTC, campos separados por `|`; las líneas que no son INFO llevan el nivel:

```
2026-11-26T20:04:58Z | iniciando suscriptor: broker=broker.hivemq.com:1883 usuario=(sin usuario) client_id=thermaguard-XXXX-suscriptor prefijo=thermaguard-XXXX/cadenafrio/v1/contenedor_01 api=http://localhost:8000
2026-11-26T20:04:59Z | conectado al broker broker.hivemq.com:1883 rc=Success session_present=False (sesion nueva: el broker no tenia sesion guardada para este client_id)
2026-11-26T20:04:59Z | suscrito a thermaguard-XXXX/cadenafrio/v1/contenedor_01/# qos=Granted QoS 1
2026-11-26T20:05:03Z | thermaguard-XXXX/cadenafrio/v1/contenedor_01/nodo_1/telemetria | nodo=1 | seq=1528–1532 | 200 {"insertadas":15,"repetidas":0,"conflictos":0,"rechazadas":0,"ignoradas":0}
2026-11-26T20:05:40Z | WARNING | thermaguard-XXXX/cadenafrio/v1/contenedor_01/nodo_1/telemetria | nodo=1 | seq=1533–1537 | reintento 1 en 1 s: /api/telemetria error de conexion (ConnectError: ...)
2026-11-26T20:06:00Z | thermaguard-XXXX/cadenafrio/v1/contenedor_01/nodo_1/config | ignorado (topico sin procesamiento)
```

(El texto exacto de `rc=` y `qos=` lo pone paho-mqtt.) La línea con `200 {…}` es la evidencia de que un mensaje del broker llegó a la API y se guardó.

---

## 7. Broker HiveMQ, tópicos y payloads

### 7.1 Verificar que el servidor sale al broker

```bash
nc -vz broker.hivemq.com 1883
# si no hay nc:
timeout 5 bash -c '</dev/tcp/broker.hivemq.com/1883' && echo "1883 abierto" || echo "1883 bloqueado"
```

Debe decir `succeeded` / `open`. Si falla:

- Es casi seguro el **firewall de la red del Tec** bloqueando la salida al 1883. Pide a TI que permita salida TCP a `broker.hivemq.com:1883`.
- Alternativa, **solo como nota**: HiveMQ también acepta MQTT por WebSocket en el puerto **8000** (y 8884 con TLS), que a veces pasa por firewalls que bloquean el 1883. El suscriptor actual **no** lo soporta: habría que cambiar el código para usar `transport="websockets"` de paho-mqtt.

### 7.2 Ver los mensajes en vivo (para las capturas)

Cliente web: <https://www.hivemq.com/demos/websocket-client/>

1. **Host**: `broker.hivemq.com`. **Port**: `8884` con la casilla **SSL** marcada (WebSocket seguro), o `8000` sin SSL. Según la página del broker público (<https://www.mqtt-dashboard.com/>), 8000 es WebSocket y 8884 es WebSocket con TLS. Revisa qué puerto y qué estado de SSL trae el formulario por defecto; no lo pude confirmar, y si no conecta prueba la otra combinación.
2. **ClientID**: uno **único**, distinto del suscriptor y de los nodos (p. ej. `thermaguard-XXXX-web-<tu-nombre>`). Si reutilizas `thermaguard-XXXX-suscriptor`, el broker desconecta al suscriptor.
3. **Connect**. En **Subscriptions → Add New Topic Subscription**: `thermaguard-XXXX/cadenafrio/v1/contenedor_01/#`, QoS 1.

### 7.3 Tópicos

Bajo `TOPIC_PREFIX = thermaguard-XXXX/cadenafrio/v1/contenedor_01`:

| Tópico | Qué hace el suscriptor |
|---|---|
| `…/nodo_N/telemetria` | NDJSON → `POST /api/telemetria` |
| `…/nodo_N/alarma` | JSON → `POST /api/alarmas` |
| `…/nodo_N/estado` | JSON (incluye el LWT) → `POST /api/estado` |
| `…/nodo_N/config` y cualquier otro | se ignora: log `ignorado (topico sin procesamiento)` y ack |

`N` sale del tópico. El `nodo_id` del payload tiene que coincidir con `N`.

### 7.4 Payloads

**Telemetría (NDJSON, una línea JSON por lectura)**. También se acepta un solo objeto JSON o una lista JSON de objetos.

```
{"nodo_id":1,"seq":1528,"timestamp":"2026-11-26T20:05:00Z","sync":true,"temp":4.6,"hum":61.2,"bat":3.91}
{"nodo_id":1,"seq":1529,"timestamp":"2026-11-26T20:05:10Z","sync":true,"temp":4.7,"hum":61.0,"bat":3.91}
```

- Obligatorios en cada línea: `nodo_id`, `seq` (entero 0 a 4294967295) y `timestamp` (ISO 8601; con `Z` o con zona; sin zona se asume UTC). `sync` es opcional (`true`/`false` o `0`/`1`).
- Variables y rangos válidos:

  | Variable | Unidad | Rango |
  |---|---|---|
  | `temp` | °C | -40 a 80 |
  | `hum` | % | 0 a 100 |
  | `accel` | g | sin rango (solo número finito) |
  | `inclinacion` | grados | 0 a 180 |
  | `apertura`, `luz`, `presencia` | 0/1 | 0, 1, `true` o `false` |
  | `distancia` | cm | 2 a 400 |
  | `bat` | V | 2.5 a 4.3 |

- Si una variable sale de rango o falta un campo, **se rechaza la línea completa** y queda en `registros_rechazados` con el motivo. Las demás líneas del bloque sí entran.
- Una variable desconocida o que no le toca a ese nodo (p. ej. `accel` desde el nodo 1) **se ignora** sin rechazar la línea y cuenta en `ignoradas`.

**Alarma**:

```json
{"nodo_id":1,"aseq":12,"tipo":"temp_alta","valor":8.6,"umbral":8.0,"sync":true,"timestamp":"2026-11-26T20:07:00Z"}
```

`nodo_id`, `aseq` y `tipo` (texto de hasta 40) son obligatorios; `valor`, `umbral`, `sync` y `timestamp` son opcionales.

**Estado**:

```json
{"nodo_id":1,"estado":"en_linea","seq":1532,"pendientes":0,"deriva_s":0.4,"bat":3.9,"sync":true,"timestamp":"2026-11-26T20:05:30Z"}
```

**LWT** (lo publica el broker si el nodo se desconecta mal; no trae timestamp, así que `ts_nodo` queda NULL):

```json
{"nodo_id":1,"estado":"desconexion_anormal"}
```

Cada estado es una fila nueva en `estados_nodo` (no hay detección de duplicados).

---

## 8. Riesgos del broker público

- **Cualquiera puede leer** todo lo que se publica en `thermaguard-XXXX/…`: no publiques nada sensible.
- **Cualquiera puede publicar** si adivina el prefijo. Sus mensajes pasarían por el suscriptor a la API. La API valida campos y rangos, pero no puede distinguir un dato falso bien formado de uno real. La clave aleatoria `XXXX` (que se comparte solo por privado, nunca en archivos del proyecto) es lo único que hace el prefijo difícil de adivinar.
- **La sesión persistente no está garantizada.** El suscriptor se conecta con `clean_session=False` y un client_id fijo para que el broker guarde los mensajes QoS 1 mientras está desconectado, pero un broker público puede descartar sesiones. Cada conexión queda en el log con `session_present=True` (sesión recuperada) o `session_present=False` (sesión nueva: lo publicado mientras estuvo caído pudo perderse).
- **El client_id tiene que ser único.** Si dos clientes usan el mismo, el broker desconecta al anterior y se patean entre sí. El suscriptor lo detecta y registra `WARNING | desconexiones repetidas (…): otro cliente podria estar usando el mismo client_id …`.
- No hay SLA: si HiveMQ cae, no llegan datos (los nodos deberían guardarlos y reenviarlos).

---

## 9. Endpoints

Base: `http://127.0.0.1:8000` en el servidor, o la URL del túnel desde fuera.

| Método | Ruta | Llave | Qué hace |
|---|---|---|---|
| POST | `/api/telemetria` | `X-API-Key` | bloque de líneas de un nodo |
| POST | `/api/alarmas` | `X-API-Key` | una alarma |
| POST | `/api/estado` | `X-API-Key` | un estado o LWT |
| GET | `/api/nodos/ultima` | no | última lectura de cada (nodo, variable) del envío activo |
| GET | `/api/mediciones?nodo_id=&limite=` | no | mediciones del envío activo, más recientes primero; `limite` 1 a 500 (50 por defecto) |
| GET | `/api/alarmas?limite=` | no | alarmas del envío activo; `limite` 1 a 500 (50 por defecto) |
| GET | `/api/health` | no | estado de la API, la base y el catálogo |
| GET | `/docs` | no | Swagger UI (botón *Authorize* para poner la llave) |

Todos los GET filtran por el envío activo (`ENVIO_ID`). El orden es por `ts_nodo` descendente; `ts_recepcion` y `seq` solo desempatan.

Prepara las variables (en el servidor):

```bash
cd /home/USUARIO/cadena_frio_iot
API=http://127.0.0.1:8000
API_KEY="$(grep -E '^API_KEY=' api/.env | cut -d= -f2-)"
```

> Los POST de ejemplo escriben de verdad en el envío activo. Úsalos con `ENVIO_ID=ENV-PRUEBAS` y **después** de `correr_pruebas.sh`, o con seq fuera de 900001–900099: si hay filas en ese rango antes de la primera corrida, el script cree que es una repetición y la prueba 1 falla.

**POST /api/telemetria**

```bash
curl -s -X POST "$API/api/telemetria" \
  -H "X-API-Key: $API_KEY" -H 'Content-Type: application/json' \
  -d '{"nodo_id":1,"lineas":[
        {"nodo_id":1,"seq":900500,"timestamp":"2026-11-26T20:05:00Z","sync":true,"temp":4.6,"hum":61.2,"bat":3.91},
        {"nodo_id":1,"seq":900501,"timestamp":"2026-11-26T20:05:10Z","sync":true,"temp":4.7,"hum":61.0,"bat":3.91}]}'
```
```json
{"insertadas":6,"repetidas":0,"conflictos":0,"rechazadas":0,"ignoradas":0}
```

El cuerpo acepta además `"topico"` (opcional), que se guarda en `registros_rechazados` si una línea se rechaza.

**POST /api/alarmas**

```bash
curl -s -X POST "$API/api/alarmas" \
  -H "X-API-Key: $API_KEY" -H 'Content-Type: application/json' \
  -d '{"nodo_id":1,"aseq":900001,"tipo":"temp_alta","valor":8.6,"umbral":8.0,"sync":true,"timestamp":"2026-11-26T20:07:00Z"}'
```
```json
{"insertadas":1,"repetidas":0,"conflictos":0,"rechazadas":0}
```

**POST /api/estado**

```bash
curl -s -X POST "$API/api/estado" \
  -H "X-API-Key: $API_KEY" -H 'Content-Type: application/json' \
  -d '{"nodo_id":1,"estado":"desconexion_anormal"}'
```
```json
{"insertadas":1,"rechazadas":0}
```

**GET /api/nodos/ultima**

```bash
curl -s "$API/api/nodos/ultima" | python3 -m json.tool
```
```json
{
  "envio": "ENV-PRUEBAS",
  "lecturas": [
    {"nodo_id": 1, "variable": "bat",  "valor": 3.91, "unidad": "V",  "seq": 900501, "sync": 1,
     "ts_nodo": "2026-11-26T20:05:10.000Z", "ts_recepcion": "2026-11-26T21:40:02.512Z"},
    {"nodo_id": 1, "variable": "hum",  "valor": 61.0, "unidad": "%",  "seq": 900501, "sync": 1,
     "ts_nodo": "2026-11-26T20:05:10.000Z", "ts_recepcion": "2026-11-26T21:40:02.512Z"},
    {"nodo_id": 1, "variable": "temp", "valor": 4.7,  "unidad": "°C", "seq": 900501, "sync": 1,
     "ts_nodo": "2026-11-26T20:05:10.000Z", "ts_recepcion": "2026-11-26T21:40:02.512Z"}
  ]
}
```

**GET /api/mediciones**

```bash
curl -s "$API/api/mediciones?nodo_id=1&limite=2" | python3 -m json.tool
```
```json
{
  "envio": "ENV-PRUEBAS",
  "total": 2,
  "mediciones": [
    {"nodo_id": 1, "variable": "temp", "valor": 4.7, "unidad": "°C", "seq": 900501, "sync": 1,
     "ts_nodo": "2026-11-26T20:05:10.000Z", "ts_recepcion": "2026-11-26T21:40:02.512Z"},
    {"nodo_id": 1, "variable": "hum", "valor": 61.0, "unidad": "%", "seq": 900501, "sync": 1,
     "ts_nodo": "2026-11-26T20:05:10.000Z", "ts_recepcion": "2026-11-26T21:40:02.512Z"}
  ]
}
```

**GET /api/alarmas**

```bash
curl -s "$API/api/alarmas?limite=10" | python3 -m json.tool
```
```json
{
  "envio": "ENV-PRUEBAS",
  "total": 1,
  "alarmas": [
    {"nodo_id": 1, "aseq": 900001, "tipo": "temp_alta", "valor": 8.6, "umbral": 8.0, "sync": 1,
     "ts_nodo": "2026-11-26T20:07:00.000Z", "ts_recepcion": "2026-11-26T21:41:15.087Z"}
  ]
}
```

**GET /api/health**

```bash
curl -s "$API/api/health" | python3 -m json.tool
```
```json
{
  "status": "ok",
  "db": "ok",
  "envio_activo": {"id_envio": 2, "codigo": "ENV-PRUEBAS", "estado": "en_transito"},
  "catalogo": {"cargado": true, "nodos": 5, "variables": 9, "sensores": 13, "detalle": null},
  "hora_utc": "2026-11-26T21:42:00.123Z"
}
```

`/api/health` responde 200 aunque la base esté caída: en ese caso `"db": "error"` y `catalogo.detalle` explica qué falta. (`sensores` cuenta las 13 combinaciones nodo/variable de `sensor_variable`, no los 11 sensores físicos.)

**/docs**

```bash
curl -s -o /dev/null -w '%{http_code}\n' "$API/docs"     # 200
```

Abre `https://<túnel>/docs` en el navegador para la documentación interactiva.

**Errores**

| Código | Cuerpo | Cuándo |
|---|---|---|
| 401 | `{"detail":"X-API-Key inválida o ausente"}` | POST sin llave, con llave incorrecta o con `API_KEY` vacía en `api/.env` |
| 422 | detalle de Pydantic | el cuerpo no tiene la forma esperada (p. ej. falta `lineas`) |
| 503 | `{"detail":"base de datos no disponible"}` o `{"detail":"catálogo no disponible: …"}` | MySQL no contesta, faltan tablas o datos del seed, o `ENVIO_ID` no existe |
| 500 | `{"detail":"error interno al guardar en la base de datos"}` | error de MySQL al escribir; se hizo rollback |

---

## 10. Pruebas

### 10.1 Antes de empezar

- El admin ya corrió `sql/01_esquema.sql` y `sql/02_seed.sql`.
- `api/.env` tiene `ENVIO_ID=ENV-PRUEBAS` y la API se reinició después de ponerlo.
- La API está arriba en `127.0.0.1:8000` y `curl -s http://127.0.0.1:8000/api/health` muestra `"db":"ok"` y `"codigo":"ENV-PRUEBAS"`.
- En el servidor hay `bash`, `curl`, `python3` y, de preferencia, el cliente `mysql`.

### 10.2 Pruebas 1, 2, 2b, 3 y 5: `correr_pruebas.sh`

En el servidor:

```bash
cd /home/USUARIO/cadena_frio_iot
bash pruebas/correr_pruebas.sh
# si la API está en otra dirección:  API_URL=http://127.0.0.1:8000 bash pruebas/correr_pruebas.sh
```

Qué hace: lee `api/.env` sin ejecutarlo, se detiene si `ENVIO_ID` no es `ENV-PRUEBAS` o si `API_KEY` está vacía, muestra versión, zona horaria, `sql_mode` y permisos de MySQL, y revisa `/api/health`. **Todas las escrituras van por la API**; en la base solo hace `SELECT` y `SHOW` con el usuario de `api/.env` (la contraseña no se imprime). Si no hay cliente `mysql`, omite los SELECT y solo prueba la API.

Lo que compara cada prueba:

| Prueba | Envía | Esperado |
|---|---|---|
| Health | `GET /api/health` | `db = ok` y envío activo `ENV-PRUEBAS` (si no, se detiene) |
| 1. Bloque válido | `bloque_valido.json`: nodo 1, seq 900001 y 900002, temp/hum/bat | HTTP 200, `insertadas=6`, `repetidas=0`, `rechazadas=0`; en la base 6 filas, sensores correctos (DHT22 para temp/hum, Divisor A0 para bat, todos del nodo 1) y `ts_nodo` de seq 900001 = `2026-11-26 20:00:00.000` (UTC) |
| 2. Reenvío | el mismo `bloque_valido.json` | HTTP 200, `insertadas=0`, `repetidas=6`, `conflictos=0`; el COUNT de la base no cambia |
| 2b. Conflicto | `bloque_conflicto.json`: seq 900001 con `temp=9.9` | HTTP 200, `conflictos=1`, `insertadas=0`; el valor guardado sigue en `4.6`. En el log de la API sale `WARNING posible reinicio del nodo nodo_id=1 seq=900001 variable=temp …` |
| 3. Línea inválida | `bloque_invalido.json`: seq 900003, 900004 y 900005 con `hum=140` | HTTP 200, `insertadas=6`, `rechazadas=1`; 6 filas para 900003–900004, 0 para 900005, y una fila nueva en `registros_rechazados` con motivo que contiene `hum=140` |
| 5. Seguridad y GET | POST sin llave; GET de `/docs`, `/api/health`, `/api/nodos/ultima`, `/api/mediciones?nodo_id=1&limite=10` | POST → 401; todos los GET → 200; `envio` de `/api/mediciones` = `ENV-PRUEBAS` |

Al final imprime un resumen con `PASAN`, `FALLAN` y `OMITIDAS`, y sale con código 0 solo si no falló nada.

**Dónde queda la salida:** todo lo que se ve en pantalla se guarda en `pruebas/resultados_<AAAAMMDDTHHMMSSZ>.txt` (hora UTC). Cada corrida crea un archivo nuevo. Esos archivos están en `.gitignore`. Son la evidencia de las pruebas.

**Si se corre dos veces:** las filas de prueba no se pueden borrar (`mcu` no tiene DELETE). El script detecta que ya hay filas con seq 900001–900099 en `ENV-PRUEBAS`, imprime un `AVISO` y ajusta lo esperado: en las pruebas 1 y 3 espera `insertadas=0` y `repetidas=6`. La 2 y la 2b dan lo mismo que la primera vez, y la 3 vuelve a dar `rechazadas=1` y una fila nueva en `registros_rechazados`. Esta detección necesita el cliente `mysql`; sin él, una segunda corrida marca como fallas las pruebas 1 y 3.

### 10.3 Prueba 4: por MQTT (nodo simulado → broker → suscriptor → API)

Requisitos: API y suscriptor corriendo en el servidor y `suscriptor/.env` lleno. El script lee `TOPIC_PREFIX`, `API_URL`, `MQTT_HOST` y `MQTT_PORT` de `suscriptor/.env`, así que córrelo **en el servidor**.

**Opción A: `prueba4_mqtt.sh` con mosquitto-clients**

```bash
sudo apt install mosquitto-clients     # Debian/Ubuntu
# brew install mosquitto               # macOS
bash pruebas/prueba4_mqtt.sh
```

Publica con QoS 1, **dos veces**, al tópico `thermaguard-XXXX/cadenafrio/v1/contenedor_01/nodo_1/telemetria`, este bloque de dos líneas (seq 900100 y 900101, con timestamps de ese momento):

```
{"nodo_id":1,"seq":900100,"timestamp":"<ahora-5s>","sync":true,"temp":4.6,"hum":58.2,"bat":3.91}
{"nodo_id":1,"seq":900101,"timestamp":"<ahora>","sync":true,"temp":4.7,"hum":58.0,"bat":3.91}
```

Después consulta `GET $API_URL/api/mediciones?nodo_id=1&limite=10` hasta 6 veces e imprime `OK: los seq 900100 y 900101 aparecen en /api/mediciones`, y muestra las líneas de `suscriptor.log` de esos seq.

Para repetirla en el mismo envío usa otro `SEQ_BASE`: los timestamps cambian en cada corrida y el mismo seq con otra hora cuenta como conflicto y no se guarda.

```bash
SEQ_BASE=900200 bash pruebas/prueba4_mqtt.sh
```

Si no hay `mosquitto_pub`, el script te pide publicar a mano (opción B) y espera Enter para verificar.

**Opción B: desde el cliente web de HiveMQ**

Conéctate como en [7.2](#72-ver-los-mensajes-en-vivo-para-las-capturas). En **Publish**:

- Topic: `thermaguard-XXXX/cadenafrio/v1/contenedor_01/nodo_1/telemetria`
- QoS: `1`
- Message (las dos líneas tal cual, con salto de línea entre ellas):

```
{"nodo_id":1,"seq":900150,"timestamp":"2026-11-26T22:00:00Z","sync":true,"temp":4.6,"hum":58.2,"bat":3.91}
{"nodo_id":1,"seq":900151,"timestamp":"2026-11-26T22:00:10Z","sync":true,"temp":4.7,"hum":58.0,"bat":3.91}
```

Publícalo **dos veces**. Como el mensaje es idéntico, la segunda vez sale como `repetidas`. Si ya usaste esos seq, cambia ambos (p. ej. 900160 y 900161).

**Qué buscar**

En `suscriptor/suscriptor.log`:

```bash
grep -E 'seq=9001(00|50)' suscriptor/suscriptor.log | tail -n 4
```
```
2026-11-26T22:00:05Z | thermaguard-XXXX/cadenafrio/v1/contenedor_01/nodo_1/telemetria | nodo=1 | seq=900150–900151 | 200 {"insertadas":6,"repetidas":0,"conflictos":0,"rechazadas":0,"ignoradas":0}
2026-11-26T22:00:20Z | thermaguard-XXXX/cadenafrio/v1/contenedor_01/nodo_1/telemetria | nodo=1 | seq=900150–900151 | 200 {"insertadas":0,"repetidas":6,"conflictos":0,"rechazadas":0,"ignoradas":0}
```

Y por la API (lo que acepta el profesor, sin consultar la base):

```bash
curl -s "http://127.0.0.1:8000/api/mediciones?nodo_id=1&limite=10" | python3 -m json.tool
```

Deben aparecer los seq publicados con `"envio": "ENV-PRUEBAS"`. (Si los timestamps que pusiste son más viejos que los de otras pruebas, pueden quedar fuera de las 10 más recientes: sube `limite`.)

Extra opcional: detén la API, publica, mira los `reintento N` en el log, vuelve a levantar la API y verifica que entra.

### 10.4 Al terminar: evidencia final con el nodo real

1. Cambia `ENVIO_ID=ENV-2026-001` en `api/.env`.
2. Reinicia la API: `sudo systemctl restart cadena-frio-api` (o detén y vuelve a correr `iniciar_api.sh`).
3. Comprueba: `curl -s http://127.0.0.1:8000/api/health` debe mostrar `"codigo": "ENV-2026-001"`.
4. Prende el nodo real y toma la evidencia: mensajes en el cliente web de HiveMQ, la línea `200 {…}` en `suscriptor.log` y el GET (`/api/nodos/ultima` o `/api/mediciones`) por el túnel.

Desde ese momento los GET solo muestran el envío real; las filas de prueba quedan en `ENV-PRUEBAS` y no salen en el dashboard. **El profesor no acepta datos simulados ni inserciones manuales**: la evidencia final tiene que venir del nodo real, por MQTT y la API.

---

## 11. Problemas comunes

**503 en los POST o en los GET**
- `{"detail":"base de datos no disponible"}`: la API no puede conectar a MySQL (caída, contraseña mal, `DB_HOST`). Prueba `DB_HOST=127.0.0.1`. El log de la API (`journalctl -u cadena-frio-api`) muestra el error real.
- `{"detail":"catálogo no disponible: …"}`: el detalle dice qué falta: tablas (`¿se corrió sql/01_esquema.sql?`), seed (`catálogo vacío`) o el envío (`el envío ENVIO_ID='…' no existe`). Revisa `GET /api/health` → `catalogo.detalle`. Cuando el admin corre los .sql, la API recarga sola (al primer POST/GET o al pedir `/api/health`); no hace falta reiniciarla. Si cambias `ENVIO_ID`, sí hay que reiniciar.
- El suscriptor reintenta los 503 indefinidamente, así que no se pierde nada mientras se arregla.

**401 `X-API-Key inválida o ausente`**
- `API_KEY` distinta en `api/.env` y `suscriptor/.env`, vacía en `api/.env`, o con espacios/comillas de más. Después de cambiarla reinicia la API y el suscriptor.
- Si la API responde 401, el suscriptor **no confirma el mensaje**: escribe `ERROR | ... API_KEY incorrecta, revisar .env (HTTP 401)` y reintenta con espera (1, 2, 4… hasta 30 s). Corrige `API_KEY` en `suscriptor/.env` (debe ser igual a la de `api/.env`) y reinicia el suscriptor; el broker vuelve a entregar lo pendiente. Un 422 sí es definitivo: se registra con el payload completo y se confirma.

**Conflictos y "posible reinicio del nodo"**
- `conflictos > 0` significa que llegó un `(nodo, seq, variable)` que ya existe en el envío activo con otro valor u otra hora. Casi siempre es un nodo que se reinició y volvió a contar `seq` desde 0. Esas lecturas **no se guardan** (solo quedan en el WARNING del log de la API).
- Solución: que el firmware guarde `seq` en memoria no volátil (p. ej. LittleFS) y siga contando después de reiniciar.

**Lecturas con `ts_nodo` de 1970 y `sync=false`**
- Si el nodo no sincronizó la hora (NTP), manda horas cercanas a 1970. La API las guarda tal cual en `ts_nodo` (`ts_corregida` queda NULL; no se rechazan).
- Como `/api/nodos/ultima` y `/api/mediciones` ordenan por `ts_nodo`, esas lecturas **nunca aparecen como la última** y quedan al final de `/api/mediciones`. Revisa la sincronización del nodo; `ts_recepcion` sí es la hora real de llegada.

**client_id duplicado**
- Síntoma: el suscriptor se conecta y desconecta en bucle, con `WARNING | desconexiones repetidas … otro cliente podria estar usando el mismo client_id`. Lo mismo le pasa a un nodo.
- Causa: dos programas con el mismo client_id (otro suscriptor corriendo, el cliente web de HiveMQ o dos nodos con el mismo firmware). Cada cliente debe tener el suyo; revisa que no haya un segundo suscriptor (`ps aux | grep suscriptor.py`).

**No llegan mensajes**
- `nc -vz broker.hivemq.com 1883` desde el servidor ([7.1](#71-verificar-que-el-servidor-sale-al-broker)).
- `TOPIC_PREFIX` idéntico en nodos y suscriptor (mayúsculas, sin `/` al final). Con el cliente web suscrito a `…/contenedor_01/#` puedes ver si el nodo publica.
- `nodo_id` del payload distinto al `nodo_N` del tópico: el suscriptor descarta la línea y lo registra como `linea rechazada`.

---

## 12. Desarrollo local

Los tests no se conectan a MySQL ni al broker: la API se prueba con una base falsa en memoria y el suscriptor con la API y el broker simulados.

API:

```bash
cd api
python3 -m venv .venv
.venv/bin/pip install -r requirements-dev.txt
.venv/bin/python -m pytest -q
```

Suscriptor (no tiene `requirements-dev.txt`; pytest se instala aparte en su venv):

```bash
cd suscriptor
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt pytest
.venv/bin/python -m pytest -q
```

Instalar pytest en el venv del suscriptor es lo que trae pygments, por eso el `grep` de [1.2](#12-cómo-demostrar-que-solo-la-api-toca-mysql) lleva `--exclude-dir=.venv`.

Para correr la API en tu máquina necesitas acceso a una base MySQL con el esquema creado y un `api/.env` propio. Antes de conectarte a cualquier base, confirma con el responsable que es la correcta.

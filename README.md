# Cadena de frío IoT: suscriptor MQTT + API REST (FastAPI + MySQL)

Monitoreo de un contenedor de vacunas (2 a 8 °C). Cinco nodos ESP8266 publican lecturas por MQTT, un **suscriptor** las recibe y se las manda por HTTP a una **API REST**, y la API las guarda en **MySQL**. Un dashboard en React lee los datos con GET a través de un túnel de Cloudflare.

El formato de los mensajes, los tópicos y la distribución de los nodos los fija el **contrato de comunicación v3** (`docs/contrato_v3.pdf`, 28-nov-2026). Ese PDF **no se sube a git ni va en el zip**, porque trae el `TOPIC_PREFIX` real: se pide a Diego por privado.

Requisito del profesor: **solo la API se conecta a MySQL**, y se tiene que poder demostrar (ver [1.2](#12-cómo-demostrar-que-solo-la-api-toca-mysql)).

**Despliegue en el servidor del Tec paso a paso (Windows 11, sin git y sin administrador): [DESPLIEGUE_SERVIDOR.md](DESPLIEGUE_SERVIDOR.md).**

**Si haces el dashboard, ve directo a [10. Para el dashboard](#10-para-el-dashboard).**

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
10. [Para el dashboard](#10-para-el-dashboard)
11. [Pruebas](#11-pruebas)
12. [Problemas comunes](#12-problemas-comunes)
13. [Desarrollo local](#13-desarrollo-local)

---

## 1. Qué es y arquitectura

Todo corre en el **servidor del Tec** (Windows 11), donde también está MySQL. Lo único externo es el broker público de HiveMQ y el túnel de Cloudflare.

```
  Nodos ESP8266 (1..5), biblioteca ThermaGuard
  client_id thermaguard-XXXX-...  (cada nodo el suyo)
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
| `TOPIC_PREFIX` | `thermaguard-XXXX/...` (nodos y suscriptor usan el mismo; el valor real está en el contrato v3) |
| client_id del suscriptor | `thermaguard-XXXX-...` (el real está en el contrato v3) |
| client_id de cada nodo | propio y único (lo fija el contrato v3) |
| API | `127.0.0.1:8000` en el servidor; el suscriptor usa `API_URL=http://localhost:8000` |
| MySQL | `localhost:3306`, base `iot`, usuario `mcu`. Solo la API se conecta |
| Hacia fuera | únicamente la API, con un túnel de Cloudflare a `http://localhost:8000` |

> `XXXX` representa la clave aleatoria del prefijo. El `TOPIC_PREFIX` y los client_id reales vienen en el contrato v3, que se pide **por privado**; nunca se escriben en archivos del proyecto, chats de grupo ni capturas. `API_KEY` también se comparte por privado y debe ser la misma en `api/.env` y `suscriptor/.env`.

### 1.1 Qué hace cada pieza

- **Suscriptor** (`suscriptor/`): se suscribe con QoS 1 y sesión persistente, separa las líneas (lista JSON o NDJSON), descarta las que no son JSON o cuyo `nodo_id` no coincide con el del tópico (solo las registra en su log) y manda el resto a la API. Si un bloque trae **más de 200 líneas válidas, lo parte en tandas de 200** (un POST por tanda, una línea de log por tanda). El PUBACK al broker se manda **solo cuando todas las tandas tuvieron respuesta** de la API (2xx, o un 4xx definitivo que se registra como ERROR). Si la API no contesta, o responde 5xx, 401, 408 o 429, reintenta sin límite con espera de 1, 2, 4… hasta 30 s. El suscriptor **no publica nada** en el broker.
- **API** (`api/`): valida cada línea (campos, rangos físicos, timestamp), guarda todo el bloque en una transacción y responde cuántas filas insertó, cuántas estaban repetidas, cuántas chocaron (conflictos), cuántas rechazó y cuántas variables ignoró. También ofrece los GET para el dashboard.

### 1.2 Cómo demostrar que solo la API toca MySQL

1. **Venvs separados**: `api/.venv` y `suscriptor/.venv`. Cada componente instala solo su `requirements.txt`.
2. **`suscriptor/requirements.txt`** solo tiene `paho-mqtt>=2.0`, `httpx` y `python-dotenv`. No hay driver de MySQL.
3. **`suscriptor/.env` no tiene ninguna variable `DB_*`**: el suscriptor no conoce el host, el usuario ni la contraseña de la base. Solo tiene `MQTT_*`, `TOPIC_PREFIX`, `API_URL` y `API_KEY`.
4. **Búsqueda vacía**. En Windows (PowerShell, en `C:\cadena_frio_iot`):

   ```powershell
   Select-String -Path suscriptor\*.py, suscriptor\tests\*.py, suscriptor\requirements.txt, suscriptor\.env -Pattern mysql
   ```

   En Linux:

   ```bash
   grep -ri mysql suscriptor/ --exclude-dir=.venv
   echo "código de salida: $?"     # 1 = no encontró nada
   ```

   No imprime nada. **Ojo:** si se busca también dentro de `suscriptor/.venv` sí salen resultados, en `.../pygments/`. Pygments es una dependencia de pytest (que se instala en el venv del suscriptor para correr los tests) y trae resaltado de sintaxis para SQL de MySQL. No es un driver ni se conecta a nada.
5. Opcional: `suscriptor\.venv\Scripts\pip.exe freeze | Select-String mysql` (Linux: `suscriptor/.venv/bin/pip freeze | grep -i mysql`) también sale vacío.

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
│   │   ├── esquemas.py           # modelos Pydantic y ejemplos de respuesta (salen en /docs)
│   │   └── rutas/
│   │       ├── telemetria.py     # POST /api/telemetria
│   │       ├── alarmas.py        # POST /api/alarmas
│   │       ├── estado.py         # POST /api/estado
│   │       ├── consultas.py      # GET /api/nodos/ultima, /api/alarmas, /api/health
│   │       ├── dashboard.py      # GET /api/nodos/estado, /api/mediciones, /api/series, /api/estados, /api/resumen
│   │       └── comun.py
│   ├── tests/                    # pytest: base falsa en memoria + prueba opcional contra MySQL local
│   │   └── .env.test.example     # plantilla de tests/.env.test (prueba `mysql`)
│   ├── .env.example              # plantilla de api/.env
│   ├── iniciar_api.cmd           # Windows: crea el venv, instala y arranca uvicorn en 127.0.0.1:8000
│   ├── iniciar_api.sh            # lo mismo en Linux
│   ├── cadena-frio-api.service   # ejemplo de servicio systemd (Linux)
│   ├── pytest.ini                # marca `mysql`
│   ├── requirements.txt          # fastapi, uvicorn, pymysql, pydantic, pydantic-settings
│   └── requirements-dev.txt      # + pytest, httpx
├── suscriptor/                   # SIN driver MySQL: paho-mqtt + httpx
│   ├── suscriptor.py             # cliente MQTT, cola, hilo trabajador, tandas de 200, ack manual, log
│   ├── cliente_api.py            # POST a la API con reintentos
│   ├── parseo.py                 # tópicos, lista JSON / NDJSON, partir en tandas
│   ├── config.py                 # lee suscriptor/.env
│   ├── tests/                    # pytest (API y broker simulados)
│   ├── .env.example
│   ├── iniciar_suscriptor.cmd    # Windows
│   ├── iniciar_suscriptor.sh     # Linux
│   └── requirements.txt
├── sql/                          # los corre el admin de MySQL (salvo los de solo lectura)
│   ├── 00_inspeccion_lectura.sql # solo lectura: versión, zona horaria, permisos, tablas
│   ├── 01_esquema.sql            # CREATE TABLE IF NOT EXISTS
│   ├── 02_seed.sql               # envíos, nodos, variables, sensores (ya con el catálogo v3)
│   ├── 03_catalogo_v3.sql        # pasa una base existente al catálogo del contrato v3
│   └── 99_verificacion.sql       # solo lectura: SELECTs de las pruebas
├── pruebas/
│   ├── correr_pruebas.ps1        # Windows: pruebas 1, 2, 2b, 3 y 5 (API y GET del dashboard)
│   ├── publicar_prueba.ps1       # Windows: publica mensajes v3 al broker y verifica por la API
│   ├── publicar_prueba.py        # lo que usa publicar_prueba.ps1 (python del venv del suscriptor)
│   ├── prueba4_mqtt.ps1          # Windows: prueba 4 (nodo simulado → broker → suscriptor → API)
│   ├── correr_pruebas.sh         # Linux: equivalente de correr_pruebas.ps1
│   ├── prueba4_mqtt.sh           # Linux: prueba 4 con mosquitto_pub
│   ├── bloque_valido.json
│   ├── bloque_conflicto.json
│   └── bloque_invalido.json
├── firmware/                     # OBSOLETO: referencia; los nodos usan la biblioteca ThermaGuard
├── docs/contrato_v3.pdf          # NO está en git ni en el zip (trae el TOPIC_PREFIX real)
├── instalar_servicios_windows.cmd   # opcional: tareas programadas (requiere administrador)
├── detener_servicios_windows.cmd    # detiene las tareas (requiere administrador)
├── instalar_servicios_linux.sh      # Linux: systemd
├── iniciar_en_segundo_plano.sh      # Linux: sin sudo
├── .gitignore                    # **/.env, **/.venv/, *.log, pruebas/resultados_*.txt, docs/contrato_v3.pdf
├── .gitattributes                # .cmd y .ps1 con CRLF, .sh con LF
├── DESPLIEGUE_SERVIDOR.md
└── README.md
```

Los `.env` reales (`api/.env`, `suscriptor/.env`, `api/tests/.env.test`) **no se suben a git** ni van en el zip. El código no lee ningún `.env` de la raíz del proyecto.

---

## 3. Base de datos

### 3.1 Crear tablas y catálogo (lo hace el admin de MySQL)

El usuario `mcu` no puede crear tablas y **la API nunca crea ni altera tablas**. El administrador de MySQL corre los `.sql`. Hay dos casos:

**Base nueva** (todavía no hay tablas): `01` y `02`. `02_seed.sql` ya trae la distribución del contrato v3.

```
mysql -h localhost -u <admin> -p iot < sql/01_esquema.sql
mysql -h localhost -u <admin> -p iot < sql/02_seed.sql
```

**Base que ya existía** (creada con la distribución anterior, antes del 28-nov-2026): solo `03`.

```
mysql -h localhost -u <admin> -p iot < sql/03_catalogo_v3.sql
```

**Después de correr `03` hay que reiniciar la API.** El catálogo en memoria agrega solo las relaciones nuevas, pero no se entera de las que se quitaron: sin reiniciar, la API seguiría ignorando la `temp` del nodo 2 (o guardando el `accel` del nodo 2).

En PowerShell el `<` no funciona; ahí se usa cmd o la opción `source` de mysql (ver [DESPLIEGUE_SERVIDOR.md](DESPLIEGUE_SERVIDOR.md), paso 6).

- `01_esquema.sql` usa `CREATE TABLE IF NOT EXISTS`: se puede correr de nuevo, pero no cambia una tabla que ya exista.
- `02_seed.sql` usa IDs fijos e `INSERT … ON DUPLICATE KEY UPDATE`: se puede correr dos veces sin duplicar nada (en `envios` solo actualiza la descripción). No borra nada. Al final imprime el mapa nodo → variable → sensor.
- `03_catalogo_v3.sql` va en una sola transacción, sin DDL, y se puede correr las veces que sea (mismo resultado). Actualiza nodos, sensores y variables con upserts, marca como "(retirado 2026-11-28)" los sensores 2 (MPU6050), 5 (HC-SR04P) y 6 (PIR), y **borra solo 4 filas de `sensor_variable`** (2→accel, 2→inclinacion, 5→distancia, 6→presencia). **No borra mediciones**: las llaves foráneas de `mediciones` van a `sensores` y `variables`, y no se borra ningún sensor ni variable. Al final hay SELECTs de verificación: el primero debe dar 15 filas (la tabla de abajo) y el segundo ninguna.

Tablas: `envios`, `nodos`, `variables`, `sensores`, `sensor_variable`, `mediciones`, `alarmas`, `estados_nodo`, `registros_rechazados`.

Envíos que siembra `02_seed.sql`:

| Envío | id | Uso |
|---|---|---|
| `ENV-2026-001` | 1 | envío real (evidencia final) |
| `ENV-PRUEBAS` | 2 | pruebas aisladas (seq 900000+) |

Distribución de nodos (contrato v3, sección 5), igual en `02` y en `03`:

| Nodo | Nombre | Variables (sensor) |
|---|---|---|
| 1 | Termómetro A | `temp`, `hum` (1, DHT11), `bat` (7) |
| 2 | Termómetro B | `temp`, `hum` (12, modelo por definir), `bat` (8) |
| 3 | Termómetro + fotosensor | `temp` (13, por definir), `luz` (4, LDR), `apertura` (3, reed, por si se instala), `bat` (9) |
| 4 | Termómetro + acelerómetro | `temp` (14, por definir), `accel` e `inclinacion` (15, ADXL335 analógico leído con un multiplexor CD4052), `bat` (10) |
| 5 | Actuadores (buzzer y motor de vibración) | `bat` (11). Además publica las alarmas `sin_comunicacion` y los estados `actuando:<tipo>` |

`bat` sale de un "Divisor A0" por nodo (sensores 7 a 11). Los modelos "por definir" los puede editar el admin cuando se sepan. `distancia` y `presencia` siguen en la tabla `variables` por el historial, pero ningún nodo las tiene asignadas, así que se ignoran.

### 3.2 Archivos de solo lectura

- `sql/00_inspeccion_lectura.sql`: versión, zona horaria, `sql_mode`, permisos del usuario, tablas y conteos. Se puede correr con `mcu`. Si falta alguna tabla, usa `--force` para que siga:
  ```
  mysql --force -h localhost -u mcu -p iot < sql/00_inspeccion_lectura.sql
  ```
- `sql/99_verificacion.sql`: los SELECT de las pruebas 1 a 4, filtrados por `ENV-PRUEBAS`. También se corre con `mcu`:
  ```
  mysql -h localhost -u mcu -p iot --table < sql/99_verificacion.sql
  ```

### 3.3 Permisos de `mcu` y duplicados (error 1062)

`mcu` tiene **solo `SELECT` e `INSERT`** sobre `iot.*` (sin UPDATE, DELETE, DROP ni ALTER). Por eso:

- No se puede usar `INSERT … ON DUPLICATE KEY UPDATE` (necesita UPDATE). Tampoco se usa `INSERT IGNORE`, porque convertiría en advertencia cualquier otro error y se perderían datos sin enterarse.
- La API hace un `INSERT` normal por cada (línea, variable). La tabla `mediciones` tiene `UNIQUE uq_medicion (id_envio, nodo_id, seq, id_variable)`. Si el INSERT falla con **error 1062** (clave duplicada), InnoDB deshace solo esa sentencia y la transacción sigue. La API lee la fila guardada y compara:
  - mismo `valor` (tolerancia 1e-9) y mismo `ts_nodo` → **repetida**: es un reenvío normal de QoS 1.
  - otro valor u otra hora → **conflicto**: no se sobrescribe y se registra `WARNING posible reinicio del nodo nodo_id=… seq=… variable=… guardado=(…) nuevo=(…)` en el log de la API.
- Cualquier otro error de MySQL hace rollback de todo el bloque y responde 500; el suscriptor reintenta.
- Las alarmas funcionan igual con `UNIQUE uq_alarma (id_envio, nodo_id, aseq)`. Se comparan `tipo`, `valor`, `umbral` y `ts_nodo`: si cualquiera cambia, es conflicto.
- Los datos de prueba no se pueden borrar (no hay DELETE). Por eso van en un envío aparte, `ENV-PRUEBAS`.

### 3.4 Horas en UTC

Todas las columnas `ts_*` son `DATETIME(3)` en **UTC**, sin zona. El servidor MySQL tiene `@@time_zone = SYSTEM` (hora del centro de México), así que no se usa `NOW()` ni `CURRENT_TIMESTAMP`: la API calcula `ts_recepcion` en Python, en UTC, y además fija `SET time_zone='+00:00'` en cada conexión. Los timestamps que mandan los nodos (`"2026-11-26T20:05:00Z"`) se convierten a UTC y se guardan en `ts_nodo`. Los GET regresan las horas en ISO 8601 con `Z`.

---

## 4. Desplegar la API en el servidor

El servidor del Tec es **Windows 11**: el paso a paso completo (copiar el zip por Escritorio remoto, crear los `.env`, arrancar en dos ventanas, actualizar con robocopy) está en **[DESPLIEGUE_SERVIDOR.md](DESPLIEGUE_SERVIDOR.md)**. Aquí va el resumen y la referencia de variables.

### 4.1 Copiar el código

- **Windows (camino principal):** Diego genera `thermaguard_servidor.zip` (sin `.env`, sin `config.h`, sin el PDF) y se copia por Escritorio remoto. Se extrae con `Expand-Archive thermaguard_servidor.zip C:\cadena_frio_iot`. No hace falta git.
- **Linux (opcional):** el mismo zip con `unzip -d ~/cadena_frio_iot thermaguard_servidor.zip`, o `rsync` desde tu máquina sin venvs ni `.env`:

  ```bash
  rsync -av --exclude '.venv' --exclude '.env' --exclude '__pycache__' --exclude '*.log' \
    cadena_frio_iot/ USUARIO@SERVIDOR:/home/USUARIO/cadena_frio_iot/
  ```

Se necesita Python 3.9 o mayor. En Debian/Ubuntu, si `python3 -m venv` falla: `sudo apt install python3-venv`.

### 4.2 Crear `api/.env`

Windows: `copy api\.env.example api\.env` y `notepad api\.env` (cuidado con que no quede `.env.txt`; ver DESPLIEGUE, paso 3). Linux: `cp api/.env.example api/.env`, `nano api/.env`, `chmod 600 api/.env`.

| Variable | Valor | Para qué |
|---|---|---|
| `DB_HOST` | `localhost` | MySQL está en el mismo servidor. Si `mcu` no conecta, prueba `127.0.0.1` (ver nota) |
| `DB_PORT` | `3306` | |
| `DB_NAME` | `iot` | |
| `DB_USER` | `mcu` | usuario con solo SELECT e INSERT |
| `DB_PASSWORD` | la contraseña de `mcu` | |
| `API_KEY` | la llave que te pasa Diego | la misma va en `suscriptor/.env`; la piden todos los POST |
| `ENVIO_ID` | `ENV-PRUEBAS` durante las pruebas, `ENV-2026-001` al terminar | envío activo: código o id numérico. Todo se guarda y se consulta en ese envío |
| `CORS_ORIGINS` | p. ej. `http://localhost:5173,http://localhost:3000` | orígenes del dashboard que pueden llamar a la API, separados por comas (ver [5.3](#53-cors)) |
| `LOG_LEVEL` | `INFO` (opcional) | `DEBUG`, `INFO` o `WARNING` |
| `EN_LINEA_SEG` | `120` (opcional) | segundos sin telemetría ni estado para que `/api/nodos/estado` y `/api/resumen` dejen de contar un nodo como en línea |

Para generar una `API_KEY` nueva: `py -c "import secrets; print(secrets.token_urlsafe(32))"` (Linux: `python3 -c ...`).

> **Nota sobre `localhost`:** si `mcu` no conecta con `DB_HOST=localhost` (por ejemplo, porque existe un usuario anónimo `''@localhost` que gana la comparación de MySQL), cambia a `DB_HOST=127.0.0.1` y reinicia la API.

Las variables de entorno del sistema tienen prioridad sobre `api/.env`. Cualquier cambio en `api/.env` necesita reiniciar la API.

### 4.3 Arrancar

Windows (PowerShell, en `C:\cadena_frio_iot`):

```powershell
.\api\iniciar_api.cmd consola
```

Linux:

```bash
bash api/iniciar_api.sh
```

Crea `api/.venv` si no existe, instala `requirements.txt` (y deja la marca `api/.venv/instalado.ok` en Windows) y arranca `uvicorn app.main:app --host 127.0.0.1 --port 8000`. **Ctrl+C** la detiene. Comprueba desde el mismo servidor:

```powershell
curl.exe http://127.0.0.1:8000/api/health
```

(En Linux, `curl -s http://127.0.0.1:8000/api/health`.) Al arrancar, la API carga el catálogo (envío activo, nodos, variables, sensores). Si la base está caída o faltan tablas, **la API arranca igual** y `/api/health` dice qué falta.

Modos de `iniciar_api.cmd` (igual en `iniciar_suscriptor.cmd`):

| Modo | Qué hace |
|---|---|
| `consola` | corre una vez con la salida en la ventana. Es el **camino principal** en el servidor |
| sin argumento | corre una vez con la salida en `api\api_salida.log` |
| `servicio` | lo usa la tarea programada: salida al log y, si se cae, se reinicia en 10 s |

### 4.4 Dejarla corriendo

- **Windows, camino principal (sin administrador):** dos ventanas de PowerShell abiertas (`.\api\iniciar_api.cmd consola` y `.\suscriptor\iniciar_suscriptor.cmd consola`) y el Escritorio remoto **desconectado**, no con la sesión cerrada. Ver DESPLIEGUE, paso 7.
- **Windows, opción secundaria (requiere administrador):** `instalar_servicios_windows.cmd` crea las tareas programadas `CadenaFrio_API` y `CadenaFrio_Suscriptor` (arrancan con Windows y se reinician si se caen); `detener_servicios_windows.cmd` las detiene y `detener_servicios_windows.cmd borrar` las quita.
- **Linux (opcional):** `bash instalar_servicios_linux.sh` (systemd, con sudo) o `bash iniciar_en_segundo_plano.sh` (sin sudo). `api/cadena-frio-api.service` es el ejemplo de unidad systemd: reemplaza `USUARIO` y la ruta; el venv tiene que existir antes.

  ```bash
  sudo systemctl restart cadena-frio-api           # después de cambiar api/.env (p. ej. ENVIO_ID)
  journalctl -u cadena-frio-api -f                 # log de la API (aquí salen los WARNING de conflictos)
  ```

La API queda en el **puerto 8000, solo en 127.0.0.1**. Desde fuera solo se llega por el túnel.

---

## 5. Túnel de Cloudflare

MySQL **nunca** se expone: el túnel solo apunta a la API. En Windows, `cloudflared` es un solo `.exe` (descárgalo de la página de releases de `cloudflare/cloudflared` en GitHub, archivo `cloudflared-windows-amd64.exe`) y se corre en una **tercera ventana** de PowerShell que también se deja abierta. En Linux, instala el paquete de Cloudflare para tu distribución.

### 5.1 Túnel rápido (sin cuenta)

```powershell
.\cloudflared-windows-amd64.exe tunnel --url http://localhost:8000
```

(Linux: `cloudflared tunnel --url http://localhost:8000`, dentro de `tmux` para que no se corte al cerrar la sesión SSH.)

Imprime una URL tipo `https://palabras-al-azar.trycloudflare.com`. Cambia cada vez que se reinicia el comando, así que hay que actualizar la base URL del dashboard (y `CORS_ORIGINS` si el dashboard también se sirve por un túnel).

### 5.2 Túnel con nombre (URL fija, requiere un dominio en Cloudflare)

```bash
cloudflared tunnel login                         # abre el navegador; elige el dominio
cloudflared tunnel create cadena-frio-api        # imprime el UUID y crea ~/.cloudflared/<UUID>.json
```

`~/.cloudflared/config.yml` (en Windows, `%USERPROFILE%\.cloudflared\config.yml`):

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
```

### 5.3 CORS

El navegador solo deja que el dashboard lea la API si **el origen desde donde se sirve el dashboard** está en `CORS_ORIGINS` (esquema + host + puerto, sin `/` al final, sin comodines). Ejemplos:

- Dashboard en desarrollo (`npm run dev`): `http://localhost:5173` (ya viene en el ejemplo).
- Dashboard publicado en un dominio, o servido también por un túnel: agrega ese dominio, p. ej. `https://dashboard.tudominio.com` o `https://xxxx.trycloudflare.com`.

Edita `api/.env` (`CORS_ORIGINS=http://localhost:5173,http://localhost:3000,https://<dominio>`) y **reinicia la API** (Ctrl+C en su ventana y otra vez `.\api\iniciar_api.cmd consola`).

`curl` no usa CORS, así que un curl que funciona no prueba que el dashboard vaya a funcionar. Los GET no llevan llave; el dashboard no necesita `X-API-Key`.

---

## 6. Suscriptor en el servidor

### 6.1 `suscriptor/.env`

Windows: `copy suscriptor\.env.example suscriptor\.env` y `notepad suscriptor\.env`. Linux: `cp`, `nano` y `chmod 600`.

| Variable | Valor | Notas |
|---|---|---|
| `MQTT_HOST` | `broker.hivemq.com` | |
| `MQTT_PORT` | `1883` | TCP sin TLS |
| `MQTT_USER` / `MQTT_PASSWORD` | vacíos | el broker público no usa credenciales |
| `MQTT_CLIENT_ID` | `thermaguard-XXXX-...` (el del contrato v3) | **único en todo el broker**; no lo uses en otro programa |
| `TOPIC_PREFIX` | `thermaguard-XXXX/...` (el del contrato v3) | sin `/` al final; igual al de los nodos |
| `API_URL` | `http://localhost:8000` | |
| `API_KEY` | la misma de `api/.env` | |
| `HTTP_TIMEOUT` | `10` (opcional) | segundos por POST |
| `BACKOFF_MAX` | `30` (opcional) | tope de espera entre reintentos |

No hay variables `DB_*`. `API_URL`, `API_KEY` y `TOPIC_PREFIX` son obligatorias.

### 6.2 Arrancar

Windows (PowerShell, en `C:\cadena_frio_iot`, en su propia ventana):

```powershell
.\suscriptor\iniciar_suscriptor.cmd consola
```

Linux: `bash suscriptor/iniciar_suscriptor.sh`.

Crea `suscriptor/.venv`, instala `requirements.txt` y corre `suscriptor.py`. **Ctrl+C** lo detiene; los mensajes que estaban en cola quedan sin ack y el broker los reentrega (si conserva la sesión, ver [8](#8-riesgos-del-broker-público)). Para dejarlo corriendo, lo mismo que la API ([4.4](#44-dejarla-corriendo)).

### 6.3 Bloques grandes: tandas de 200

`/api/telemetria` acepta de 1 a 200 líneas por POST (contrato v3). Si un nodo manda un bloque con más líneas válidas, el suscriptor lo parte en tandas de 200: 450 líneas son 3 POST (200, 200 y 50). En el log sale una línea por tanda (`tanda 1/3 | seq=…`). El mensaje se confirma al broker solo si **todas** las tandas tuvieron respuesta; si se interrumpe a la mitad, el broker lo reentrega completo y las tandas que ya se guardaron salen como `repetidas`.

### 6.4 `suscriptor.log` (evidencia)

Se escribe en `suscriptor/suscriptor.log` (se va agregando, no se borra al reiniciar) y también en la consola. Hora UTC, campos separados por `|`; las líneas que no son INFO llevan el nivel:

```
2026-11-26T20:04:58Z | iniciando suscriptor: broker=broker.hivemq.com:1883 usuario=(sin usuario) client_id=thermaguard-XXXX-... prefijo=thermaguard-XXXX/... api=http://localhost:8000
2026-11-26T20:04:59Z | conectado al broker broker.hivemq.com:1883 rc=Success session_present=False (sesion nueva: el broker no tenia sesion guardada para este client_id)
2026-11-26T20:04:59Z | suscrito a thermaguard-XXXX/.../# qos=Granted QoS 1
2026-11-26T20:05:03Z | thermaguard-XXXX/.../nodo_1/telemetria | nodo=1 | seq=1528–1532 | 200 {"insertadas":15,"repetidas":0,"conflictos":0,"rechazadas":0,"ignoradas":0}
2026-11-26T20:05:40Z | WARNING | thermaguard-XXXX/.../nodo_1/telemetria | nodo=1 | seq=1533–1537 | reintento 1 en 1 s: /api/telemetria error de conexion (ConnectError: ...)
2026-11-26T20:06:00Z | thermaguard-XXXX/.../nodo_1/config | ignorado (topico sin procesamiento)
```

(El texto exacto de `rc=` y `qos=` lo pone paho-mqtt.) La línea con `200 {…}` es la evidencia de que un mensaje del broker llegó a la API y se guardó. Para verlo en vivo en Windows: `Get-Content suscriptor\suscriptor.log -Tail 20 -Wait` (Ctrl+C solo cierra la vista).

---

## 7. Broker HiveMQ, tópicos y payloads

### 7.1 Verificar que el servidor sale al broker

Windows (PowerShell):

```powershell
Test-NetConnection broker.hivemq.com -Port 1883
```

Debe decir `TcpTestSucceeded : True`. En Linux: `nc -vz broker.hivemq.com 1883` (debe decir `succeeded` u `open`). Si falla:

- Es casi seguro el **firewall de la red del Tec** bloqueando la salida al 1883. Pide a TI que permita salida TCP a `broker.hivemq.com:1883`.
- Alternativa, **solo como nota**: HiveMQ también acepta MQTT por WebSocket en el puerto **8000** (y 8884 con TLS), que a veces pasa por firewalls que bloquean el 1883. El suscriptor actual **no** lo soporta: habría que cambiar el código para usar `transport="websockets"` de paho-mqtt.

### 7.2 Ver los mensajes en vivo (para las capturas)

Cliente web: <https://www.hivemq.com/demos/websocket-client/>

1. **Host**: `broker.hivemq.com`. **Port**: `8884` con la casilla **SSL** marcada (WebSocket seguro), o `8000` sin SSL. Si no conecta, prueba la otra combinación.
2. **ClientID**: uno **único**, distinto del suscriptor y de los nodos (p. ej. `thermaguard-XXXX-web-<tu-nombre>`). Si reutilizas el client_id del suscriptor, el broker desconecta al suscriptor.
3. **Connect**. En **Subscriptions → Add New Topic Subscription**: `<TOPIC_PREFIX>/#`, QoS 1.

### 7.3 Tópicos

Bajo `TOPIC_PREFIX` (`thermaguard-XXXX/...`, el real en el contrato v3):

| Tópico | Qué hace el suscriptor |
|---|---|
| `…/nodo_N/telemetria` | lista JSON o NDJSON → `POST /api/telemetria` (en tandas de 200) |
| `…/nodo_N/alarma` | JSON → `POST /api/alarmas` |
| `…/nodo_N/estado` | JSON (incluye el LWT) → `POST /api/estado` |
| `…/nodo_N/config` y cualquier otro | se ignora: log `ignorado (topico sin procesamiento)` y ack |

`N` sale del tópico. El `nodo_id` del payload tiene que coincidir con `N`. Los mensajes van sin retain; `seq`, `aseq` y `timestamp` los pone el nodo.

### 7.4 Payloads (contrato v3)

**Telemetría**: un objeto JSON, una lista JSON de objetos o NDJSON (una línea JSON por lectura), de hasta 200 lecturas.

```
{"nodo_id":1,"seq":1528,"timestamp":"2026-11-26T20:05:00Z","sync":true,"temp":4.6,"hum":61.2,"bat":3.91}
{"nodo_id":1,"seq":1529,"timestamp":"2026-11-26T20:05:10Z","sync":true,"temp":4.7,"hum":61.0,"bat":3.91}
```

- Obligatorios en cada línea: `nodo_id`, `seq` (entero 0 a 4294967295) y `timestamp` (ISO 8601; con `Z`, con zona o con decimales; sin zona se asume UTC). `sync` es opcional (`true`/`false` o `0`/`1`).
- Variables y rangos válidos:

  | Variable | Unidad | Rango |
  |---|---|---|
  | `temp` | °C | -40 a 80 |
  | `hum` | % | 0 a 100 |
  | `accel` | g | sin rango (solo número finito) |
  | `inclinacion` | grados | 0 a 180 |
  | `apertura`, `luz` | 0/1 | 0, 1, `true` o `false` |
  | `bat` | V | 2.5 a 4.3 |

- Si una variable no es numérica o sale de rango, o falta un campo, **se rechaza la línea completa** y queda en `registros_rechazados` con el motivo. Las demás líneas del bloque sí entran.
- Una variable desconocida o que no le toca a ese nodo según la tabla de [3.1](#31-crear-tablas-y-catálogo-lo-hace-el-admin-de-mysql) (p. ej. `accel` desde el nodo 1) **se ignora** sin rechazar la línea y cuenta en `ignoradas`.

**Alarma**:

```json
{"nodo_id":1,"aseq":12,"tipo":"temperatura","valor":8.6,"umbral":8.0,"sync":true,"timestamp":"2026-11-26T20:07:00Z"}
```

`nodo_id`, `aseq` y `tipo` (texto de hasta 40) son obligatorios; `valor`, `umbral`, `sync` y `timestamp` son opcionales. Tipos del contrato: `temperatura`, `apertura`, `impacto`, `orientacion`, `bateria` y `sin_comunicacion`. Un tipo distinto se guarda igual, con un WARNING en el log de la API.

`sin_comunicacion` la publica **el nodo 5** cuando deja de oír a otro nodo: `valor` = el nodo perdido y `umbral` = los segundos de espera.

```json
{"nodo_id":5,"aseq":31,"tipo":"sin_comunicacion","valor":3,"umbral":35,"sync":true,"timestamp":"2026-11-28T20:09:00Z"}
```

**Estado**:

```json
{"nodo_id":1,"estado":"en_linea","seq":1532,"pendientes":0,"deriva_s":0.4,"bat":3.9,"sync":true,"timestamp":"2026-11-26T20:05:30Z"}
```

Estados del contrato: `en_linea`, `desconexion_anormal`, `bateria_baja` y `actuando:<tipo>` (el nodo 5 cuando activa el buzzer o el motor, p. ej. `actuando:apertura`). Otro texto (hasta 40) se guarda con un WARNING. `bat`, si viene, debe estar entre 2.5 y 4.3 o se rechaza.

**LWT** (lo publica el broker si el nodo se desconecta mal; no trae timestamp, así que `ts_nodo` queda NULL):

```json
{"nodo_id":1,"estado":"desconexion_anormal"}
```

Cada estado es una fila nueva en `estados_nodo` (no hay detección de duplicados).

---

## 8. Riesgos del broker público

- **Cualquiera puede leer** todo lo que se publica bajo el prefijo: no publiques nada sensible.
- **Cualquiera puede publicar** si adivina el prefijo. Sus mensajes pasarían por el suscriptor a la API. La API valida campos y rangos, pero no puede distinguir un dato falso bien formado de uno real. La clave aleatoria `XXXX` (que se comparte solo por privado, nunca en archivos del proyecto) es lo único que hace el prefijo difícil de adivinar.
- **La sesión persistente no está garantizada.** El suscriptor se conecta con `clean_session=False` y un client_id fijo para que el broker guarde los mensajes QoS 1 mientras está desconectado, pero un broker público puede descartar sesiones. Cada conexión queda en el log con `session_present=True` (sesión recuperada) o `session_present=False` (sesión nueva: lo publicado mientras estuvo caído pudo perderse).
- **El client_id tiene que ser único.** Si dos clientes usan el mismo, el broker desconecta al anterior y se patean entre sí. El suscriptor lo detecta y registra `WARNING | desconexiones repetidas (…): otro cliente podria estar usando el mismo client_id …`.
- No hay SLA: si HiveMQ cae, no llegan datos (los nodos deberían guardarlos y reenviarlos).

---

## 9. Endpoints

Base: `http://127.0.0.1:8000` en el servidor, o la URL del túnel desde fuera.

| Método | Ruta | Llave | Qué hace |
|---|---|---|---|
| POST | `/api/telemetria` | `X-API-Key` | bloque de 1 a 200 líneas de un nodo |
| POST | `/api/alarmas` | `X-API-Key` | una alarma |
| POST | `/api/estado` | `X-API-Key` | un estado o LWT |
| GET | `/api/nodos/estado` | no | estado actual de cada nodo (en línea, batería, sin_comunicacion) |
| GET | `/api/nodos/ultima` | no | última lectura de cada (nodo, variable) |
| GET | `/api/mediciones` | no | mediciones en orden **ascendente** por `ts_nodo`, con filtros |
| GET | `/api/series` | no | MIN/MAX/promedio por minuto u hora, por nodo |
| GET | `/api/alarmas` | no | alarmas, de la más reciente a la más vieja, con filtros |
| GET | `/api/estados` | no | historial de estados, de lo más reciente a lo más viejo |
| GET | `/api/resumen` | no | números para la portada del dashboard |
| GET | `/api/health` | no | estado de la API, la base y el catálogo |
| GET | `/docs` | no | Swagger UI con un ejemplo de respuesta por endpoint (botón *Authorize* para poner la llave) |

Todos los GET son de solo lectura, tienen límite y filtran por el envío activo (`ENVIO_ID`). Parámetros, ejemplos y código para el dashboard: [sección 10](#10-para-el-dashboard).

### 9.1 POST (los usa el suscriptor)

Ejemplos en PowerShell, desde `C:\cadena_frio_iot`. **Escriben de verdad** en el envío activo: úsalos con `ENVIO_ID=ENV-PRUEBAS`, **después** de `correr_pruebas.ps1`, y con seq fuera de 900001–900099 y 900200–900399 (los usan los scripts de prueba).

```powershell
$llave = (Select-String -Path api\.env -Pattern '^API_KEY=').Line.Substring(8)
$cuerpo = '{"nodo_id":1,"lineas":[{"nodo_id":1,"seq":900500,"timestamp":"2026-11-26T20:05:00Z","sync":true,"temp":4.6,"hum":61.2,"bat":3.91}]}'
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8000/api/telemetria -Headers @{ 'X-API-Key' = $llave } -ContentType 'application/json' -Body $cuerpo
```

Responde `insertadas`, `repetidas`, `conflictos`, `rechazadas` e `ignoradas` (aquí `insertadas = 3`). El cuerpo acepta además `"topico"` (opcional), que se guarda en `registros_rechazados` si una línea se rechaza.

En Linux, lo mismo con curl:

```bash
API_KEY="$(grep -E '^API_KEY=' api/.env | cut -d= -f2-)"
curl -s -X POST http://127.0.0.1:8000/api/alarmas \
  -H "X-API-Key: $API_KEY" -H 'Content-Type: application/json' \
  -d '{"nodo_id":1,"aseq":900500,"tipo":"temperatura","valor":8.6,"umbral":8.0,"sync":true,"timestamp":"2026-11-26T20:07:00Z"}'
# {"insertadas":1,"repetidas":0,"conflictos":0,"rechazadas":0}
```

`POST /api/estado` responde `{"insertadas":1,"rechazadas":0}`.

### 9.2 Errores

| Código | Cuerpo | Cuándo |
|---|---|---|
| 401 | `{"detail":"X-API-Key inválida o ausente"}` | POST sin llave, con llave incorrecta o con `API_KEY` vacía en `api/.env` |
| 422 | `{"detail": ...}` | el cuerpo no tiene la forma esperada (p. ej. falta `lineas`), o un parámetro de un GET es inválido (fecha mal escrita, variable desconocida, rango de `/api/series` demasiado grande); el detalle dice cuál y por qué |
| 503 | `{"detail":"base de datos no disponible"}` o `{"detail":"catálogo no disponible: …"}` | MySQL no contesta, faltan tablas o datos del seed, o `ENVIO_ID` no existe |
| 500 | `{"detail":"error interno al guardar en la base de datos"}` (o `… al consultar …`) | error de MySQL; en los POST se hizo rollback |

---

## 10. Para el dashboard

### 10.1 Base URL y CORS

- **Base URL:** la URL del túnel de Cloudflare (`https://palabras-al-azar.trycloudflare.com` o tu dominio, ver [5](#5-túnel-de-cloudflare)). En el propio servidor, `http://127.0.0.1:8000`.
- **CORS:** el origen desde donde se sirve el dashboard (p. ej. `http://localhost:5173` en `npm run dev`) tiene que estar en `CORS_ORIGINS` de `api/.env`, y la API se reinicia después de cambiarlo ([5.3](#53-cors)). Si falta, el navegador bloquea la respuesta aunque la API conteste 200.
- Los GET **no llevan llave** ni headers especiales.
- Todas las horas vienen en ISO 8601 UTC con `Z` (p. ej. `"2026-11-28T20:05:00.000Z"`); `new Date(texto)` las entiende y las muestra en la hora local del navegador. Los parámetros `desde` y `hasta` también van en ISO 8601; `new Date(...).toISOString()` ya los da con `Z`.
- Swagger (`<base>/docs`) trae el mismo ejemplo de respuesta de cada endpoint que aparece abajo.

```js
// En un .env de Vite: VITE_API_URL=https://palabras-al-azar.trycloudflare.com
const API = import.meta.env.VITE_API_URL ?? "http://127.0.0.1:8000";
```

### 10.2 Dos relojes: `ts_nodo` y `ts_recepcion`

Cada fila tiene dos horas: `ts_nodo` (la que puso el nodo al medir) y `ts_recepcion` (la del servidor al recibirla).

- **Las gráficas usan `ts_nodo`**: `/api/mediciones` y `/api/series` ordenan y filtran (`desde`, `hasta`) por la hora del nodo, que es cuando de verdad se midió (los nodos guardan lecturas y las mandan en bloques).
- **Las ventanas de "últimas 24 h" usan `ts_recepcion`**: `/api/resumen` (`temp_fuera_rango_24h`, `alarmas_24h`), `sin_comunicacion` en `/api/nodos/estado` y el `desde` de `/api/alarmas`. Es el reloj confiable del servidor: si un nodo manda `sync=false` con una hora de 1970, esas lecturas sí cuentan en las últimas 24 h aunque no salgan en las gráficas recientes.
- `en_linea` y `segundos_desde` también usan `ts_recepcion`.

### 10.3 Reglas de `en_linea` y `sin_comunicacion.activa`

**`en_linea`** (en `/api/nodos/estado`; `/api/resumen` cuenta los nodos con el mismo criterio):

- El último mensaje del nodo (lo más reciente entre su telemetría y sus estados, por `ts_recepcion`) llegó hace **`EN_LINEA_SEG` segundos o menos** (120 por defecto; el valor actual viene en `en_linea_seg`), **y**
- el nodo no tiene un `desconexion_anormal` (LWT) vigente. El LWT lo deja fuera de línea solo si es **igual o más reciente que la última telemetría** del nodo: en cuanto el nodo vuelve a mandar telemetría, vuelve a estar en línea.

**`sin_comunicacion.activa`** es `true` cuando existe una alarma `tipo = "sin_comunicacion"`:

- publicada por el **nodo 5**,
- con `valor` = el `nodo_id` de este nodo,
- recibida (por `ts_recepcion`) **después del último mensaje** de este nodo,
- y en las **últimas 24 h**.

Si está activa, `ts` es la recepción de esa alarma y `umbral` los segundos que reportó el nodo 5; si no, los dos son `null`. Se apaga sola cuando el nodo vuelve a mandar algo.

### 10.4 `GET /api/nodos/estado`

**Para qué:** las tarjetas de cada nodo (en línea o no, hace cuánto se supo de él, batería, último estado y aviso de "sin comunicación"). Trae los 5 nodos de la tabla `nodos`, aunque no tengan datos.

**Parámetros:** ninguno.

```json
{
  "envio": "ENV-PRUEBAS", "hora_utc": "2026-11-28T20:10:00.000Z", "en_linea_seg": 120,
  "nodos": [
    {"nodo_id": 1, "nombre": "Termómetro A",
     "ultimo_estado": {"estado": "en_linea", "ts_nodo": "2026-11-28T20:09:30.000Z",
                       "ts_recepcion": "2026-11-28T20:09:30.500Z"},
     "ultimo_mensaje": "2026-11-28T20:09:50.200Z", "segundos_desde": 9.8, "bat": 3.91,
     "en_linea": true, "sin_comunicacion": {"activa": false, "ts": null, "umbral": null}},
    {"nodo_id": 3, "nombre": "Termómetro + fotosensor", "ultimo_estado": null,
     "ultimo_mensaje": "2026-11-28T20:01:10.000Z", "segundos_desde": 530.0, "bat": 3.7,
     "en_linea": false,
     "sin_comunicacion": {"activa": true, "ts": "2026-11-28T20:02:00.300Z", "umbral": 35.0}}
  ]
}
```

`bat` es la última batería, de telemetría o de estado (la más nueva). `ultimo_estado`, `ultimo_mensaje`, `segundos_desde` y `bat` son `null` si el nodo no ha mandado nada.

```js
async function estadoNodos() {
  const res = await fetch(`${API}/api/nodos/estado`);
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  const { nodos, en_linea_seg } = await res.json();
  return nodos; // [{ nodo_id, nombre, en_linea, segundos_desde, bat, sin_comunicacion, ... }]
}
```

### 10.5 `GET /api/nodos/ultima`

**Para qué:** el valor actual de cada variable de cada nodo ("Termómetro A: 4.6 °C, 61 %, 3.91 V"). Una fila por (nodo, variable), la más reciente por `ts_nodo`; incluye la unidad y el nombre del nodo.

**Parámetros:** ninguno.

```json
{
  "envio": "ENV-PRUEBAS",
  "lecturas": [
    {"nodo_id": 1, "nombre": "Termómetro A", "variable": "temp", "valor": 4.6, "unidad": "°C", "seq": 1528,
     "sync": 1, "ts_nodo": "2026-11-28T20:05:00.000Z", "ts_recepcion": "2026-11-28T20:05:01.234Z"},
    {"nodo_id": 1, "nombre": "Termómetro A", "variable": "bat", "valor": 3.91, "unidad": "V", "seq": 1528,
     "sync": 1, "ts_nodo": "2026-11-28T20:05:00.000Z", "ts_recepcion": "2026-11-28T20:05:01.234Z"}
  ]
}
```

```js
async function ultimas() {
  const res = await fetch(`${API}/api/nodos/ultima`);
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  const { lecturas } = await res.json();
  return lecturas; // agrupar por nodo_id en el componente
}
```

### 10.6 `GET /api/mediciones`

**Para qué:** las lecturas crudas para una gráfica de línea o una tabla. Vienen **de la más vieja a la más nueva** (orden ascendente por `ts_nodo`), listas para graficar sin voltearlas. (Antes venían en orden descendente: si algo del dashboard dependía de eso, hay que ajustarlo.)

**Parámetros** (todos opcionales):

| Parámetro | Qué hace |
|---|---|
| `nodo_id` | solo ese nodo (1 a 255) |
| `variable` | solo esa variable (`temp`, `hum`, `bat`, …); una desconocida da 422 |
| `desde` | desde esa hora del nodo (ISO 8601, se compara con `ts_nodo`) |
| `hasta` | hasta esa hora del nodo |
| `limite` | número de filas: 500 por defecto, máximo 5000 |

- **Con `desde`:** las primeras `limite` filas a partir de esa hora.
- **Sin `desde`:** las **últimas** `limite` filas, también en orden ascendente.
- `desde` posterior a `hasta` da 422.

```json
{
  "envio": "ENV-PRUEBAS", "total": 2,
  "mediciones": [
    {"nodo_id": 1, "variable": "temp", "valor": 4.6, "unidad": "°C", "seq": 1528, "sync": 1,
     "ts_nodo": "2026-11-28T20:05:00.000Z", "ts_recepcion": "2026-11-28T20:05:01.234Z"},
    {"nodo_id": 1, "variable": "temp", "valor": 4.7, "unidad": "°C", "seq": 1529, "sync": 1,
     "ts_nodo": "2026-11-28T20:05:10.000Z", "ts_recepcion": "2026-11-28T20:05:11.002Z"}
  ]
}
```

```js
async function mediciones({ nodoId, variable, horas = 2, limite = 2000 } = {}) {
  const params = new URLSearchParams({
    desde: new Date(Date.now() - horas * 3600 * 1000).toISOString(), // "2026-11-28T18:10:00.000Z"
    limite: String(limite),
  });
  if (nodoId) params.set("nodo_id", String(nodoId));
  if (variable) params.set("variable", variable);
  const res = await fetch(`${API}/api/mediciones?${params}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  const { mediciones } = await res.json();
  return mediciones.map((m) => ({ x: new Date(m.ts_nodo), y: m.valor }));
}
```

### 10.7 `GET /api/series`

**Para qué:** gráficas de rangos largos sin bajar miles de puntos. Agrupa una variable por nodo y por minuto u hora (`ts_nodo` truncado) y regresa mínimo, máximo, promedio y número de lecturas de cada intervalo. Sirve para una línea de promedio con una banda min–max.

**Parámetros:**

| Parámetro | Qué hace |
|---|---|
| `variable` | `temp` por defecto (`hum`, `bat`, …); una desconocida da 422 |
| `intervalo` | `minuto` (por defecto) u `hora` |
| `desde` | ISO 8601, se compara con `ts_nodo`. Por defecto 6 h antes de `hasta` (minuto) o 7 días antes (hora) |
| `hasta` | ISO 8601; por defecto ahora |

Rango máximo: **48 h con `minuto`** y **90 días con `hora`**. Si se pasa, responde 422 con el motivo (`rango demasiado grande para intervalo=minuto: máximo 48 h`). `t` es el inicio de cada intervalo; los intervalos sin lecturas no aparecen. Hay una serie por nodo que tenga datos, ordenadas por `nodo_id`.

```json
{
  "envio": "ENV-PRUEBAS", "variable": "temp", "unidad": "°C", "intervalo": "minuto",
  "desde": "2026-11-28T14:00:00.000Z", "hasta": "2026-11-28T20:00:00.000Z",
  "series": [{"nodo_id": 1, "nombre": "Termómetro A", "puntos": [
    {"t": "2026-11-28T19:58:00.000Z", "min": 4.5, "max": 4.8, "prom": 4.65, "n": 6},
    {"t": "2026-11-28T19:59:00.000Z", "min": 4.6, "max": 4.9, "prom": 4.75, "n": 6}]}]
}
```

```js
async function serie({ variable = "temp", intervalo = "minuto", horas = 6 } = {}) {
  const hasta = new Date();
  const desde = new Date(hasta.getTime() - horas * 3600 * 1000);
  const params = new URLSearchParams({
    variable,
    intervalo,
    desde: desde.toISOString(),
    hasta: hasta.toISOString(),
  });
  const res = await fetch(`${API}/api/series?${params}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`); // 422 si el rango es muy grande
  const { series, unidad } = await res.json();
  return series.map((s) => ({
    nombre: s.nombre,
    puntos: s.puntos.map((p) => ({ x: new Date(p.t), prom: p.prom, min: p.min, max: p.max })),
  }));
}
```

### 10.8 `GET /api/alarmas`

**Para qué:** la lista o línea de tiempo de alarmas. Van de la más reciente a la más vieja (por `ts_nodo`; si la alarma no trae hora, por `ts_recepcion`).

**Parámetros** (todos opcionales):

| Parámetro | Qué hace |
|---|---|
| `desde` | solo alarmas **recibidas** desde esa hora (ISO 8601, se compara con `ts_recepcion`) |
| `tipo` | tipo exacto (`temperatura`, `apertura`, `impacto`, `orientacion`, `bateria`, `sin_comunicacion`) |
| `nodo_id` | el nodo que **publicó** la alarma (en `sin_comunicacion` siempre es el 5) |
| `limite` | 50 por defecto, máximo 500 |

`nodo_afectado` es el nodo al que se refiere la alarma: en `sin_comunicacion` es `valor` (el nodo perdido); en los demás tipos, el mismo `nodo_id`. Úsalo para pintar la alarma en la tarjeta correcta.

```json
{
  "envio": "ENV-PRUEBAS", "total": 2,
  "alarmas": [
    {"nodo_id": 5, "aseq": 31, "tipo": "sin_comunicacion", "valor": 3.0, "umbral": 35.0,
     "sync": 1, "ts_nodo": "2026-11-28T20:09:00.000Z", "ts_recepcion": "2026-11-28T20:09:01.100Z",
     "nodo_afectado": 3},
    {"nodo_id": 1, "aseq": 12, "tipo": "temperatura", "valor": 8.6, "umbral": 8.0,
     "sync": 1, "ts_nodo": "2026-11-28T20:07:00.000Z", "ts_recepcion": "2026-11-28T20:07:00.950Z",
     "nodo_afectado": 1}
  ]
}
```

```js
async function alarmas({ tipo, nodoId, horas = 24, limite = 100 } = {}) {
  const params = new URLSearchParams({
    desde: new Date(Date.now() - horas * 3600 * 1000).toISOString(),
    limite: String(limite),
  });
  if (tipo) params.set("tipo", tipo);
  if (nodoId) params.set("nodo_id", String(nodoId));
  const res = await fetch(`${API}/api/alarmas?${params}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  const { alarmas } = await res.json();
  return alarmas;
}
```

### 10.9 `GET /api/estados`

**Para qué:** el historial de estados de los nodos (bitácora): latidos `en_linea`, el LWT `desconexion_anormal` (con `ts_nodo` en `null`), `bateria_baja` y los `actuando:<tipo>` del nodo 5 (cuándo sonó el buzzer o vibró el motor). Van de lo más reciente a lo más viejo, por `ts_recepcion`.

**Parámetros** (opcionales): `nodo_id` y `limite` (50 por defecto, máximo 500).

```json
{
  "envio": "ENV-PRUEBAS", "total": 2,
  "estados": [
    {"nodo_id": 5, "estado": "actuando:apertura", "seq": 88, "pendientes": null, "deriva_s": null,
     "bat": 3.8, "sync": 1, "ts_nodo": "2026-11-28T20:07:01.000Z",
     "ts_recepcion": "2026-11-28T20:07:01.400Z"},
    {"nodo_id": 1, "estado": "desconexion_anormal", "seq": null, "pendientes": null,
     "deriva_s": null, "bat": null, "sync": null, "ts_nodo": null,
     "ts_recepcion": "2026-11-28T20:06:40.010Z"}
  ]
}
```

```js
async function estados({ nodoId, limite = 50 } = {}) {
  const params = new URLSearchParams({ limite: String(limite) });
  if (nodoId) params.set("nodo_id", String(nodoId));
  const res = await fetch(`${API}/api/estados?${params}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  const { estados } = await res.json();
  const actuaciones = estados.filter((e) => e.estado.startsWith("actuando:"));
  return { estados, actuaciones };
}
```

### 10.10 `GET /api/resumen`

**Para qué:** los números de la portada en una sola llamada.

- `nodos_en_linea` de `nodos_total` (mismo criterio que `/api/nodos/estado`).
- `temp_fuera_rango_24h`: lecturas de `temp` menores a 2 o mayores a 8 °C **recibidas** en las últimas 24 h (`ts_recepcion`), total y por nodo (solo nodos con al menos una).
- `alarmas_24h`: alarmas recibidas en las últimas 24 h, total y por tipo.
- `ultima_temp`: la última `temp` de cada nodo (por `ts_nodo`).

**Parámetros:** ninguno.

```json
{
  "envio": "ENV-PRUEBAS", "hora_utc": "2026-11-28T20:10:00.000Z",
  "desde_24h": "2026-11-27T20:10:00.000Z", "nodos_total": 5, "nodos_en_linea": 4,
  "temp_fuera_rango_24h": {"minimo": 2.0, "maximo": 8.0, "total": 3, "por_nodo": [
    {"nodo_id": 2, "nombre": "Termómetro B", "n": 3}]},
  "alarmas_24h": {"total": 4, "por_tipo": {"apertura": 1, "sin_comunicacion": 1, "temperatura": 2}},
  "ultima_temp": [{"nodo_id": 1, "nombre": "Termómetro A", "valor": 4.6,
                   "ts_nodo": "2026-11-28T20:09:50.000Z"}]
}
```

```js
async function resumen() {
  const res = await fetch(`${API}/api/resumen`);
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  return res.json(); // { nodos_en_linea, nodos_total, temp_fuera_rango_24h, alarmas_24h, ultima_temp, ... }
}
```

### 10.11 `GET /api/health`

**Para qué:** un indicador de "API conectada" y de qué envío se está mostrando. Responde 200 **aunque la base esté caída**: en ese caso `"db": "error"` y `catalogo.detalle` explica qué falta. `envio_activo` es `null` si el envío de `ENVIO_ID` no existe.

**Parámetros:** ninguno.

```json
{
  "status": "ok",
  "db": "ok",
  "envio_activo": {"id_envio": 2, "codigo": "ENV-PRUEBAS", "estado": "en_transito"},
  "catalogo": {"cargado": true, "nodos": 5, "variables": 9, "sensores": 15, "detalle": null},
  "hora_utc": "2026-11-28T20:10:00.123Z"
}
```

(`sensores` cuenta las 15 combinaciones nodo/variable de `sensor_variable`, no los sensores físicos.)

```js
async function salud() {
  try {
    const res = await fetch(`${API}/api/health`);
    const datos = await res.json();
    return { conectada: datos.db === "ok", envio: datos.envio_activo?.codigo ?? null };
  } catch {
    return { conectada: false, envio: null }; // túnel caído, API apagada o CORS
  }
}
```

### 10.12 Errores en el dashboard

- **422**: un parámetro inválido; `detail` dice cuál (p. ej. `desde: …`, `variable desconocida: 'tmp' (válidas: …)` o el rango máximo de `/api/series`).
- **503**: la API no ve la base o el catálogo; reintenta en unos segundos y muestra "sin conexión con la base".
- **Error de red sin código** (`TypeError: Failed to fetch`): túnel caído, URL vieja de trycloudflare o el origen no está en `CORS_ORIGINS` (la consola del navegador dice cuál).

---

## 11. Pruebas

### 11.1 Antes de empezar

- El admin ya corrió los `.sql` ([3.1](#31-crear-tablas-y-catálogo-lo-hace-el-admin-de-mysql)): `01` + `02` en una base nueva, o solo `03` en una base que ya existía. Después se reinició la API.
- `api/.env` tiene `ENVIO_ID=ENV-PRUEBAS` y la API se reinició después de ponerlo.
- La API (y, para las pruebas por MQTT, el suscriptor) está arriba: `curl.exe http://127.0.0.1:8000/api/health` muestra `"db":"ok"` y `"codigo":"ENV-PRUEBAS"`.
- De preferencia, el cliente `mysql.exe` (en el PATH o en `C:\Program Files\MySQL\MySQL Server *\bin`). Sin él, las revisiones con SELECT salen como `OMITIDA` y solo se prueba la API.

En Windows los scripts son `.ps1` y se corren desde `C:\cadena_frio_iot` con `powershell -ExecutionPolicy Bypass -File ...` (así no hace falta cambiar la política de ejecución ni ser administrador). Son compatibles con Windows PowerShell 5.1, el que trae Windows. Los `.sh` equivalentes quedan solo para Linux.

### 11.2 Pruebas 1, 2, 2b, 3 y 5: `correr_pruebas.ps1`

```powershell
powershell -ExecutionPolicy Bypass -File pruebas\correr_pruebas.ps1
```

(Si la API está en otra dirección: `... -File pruebas\correr_pruebas.ps1 -ApiUrl http://127.0.0.1:8000`. En Linux: `bash pruebas/correr_pruebas.sh`.)

Qué hace: lee `api\.env` sin ejecutarlo, se detiene (`ALTO: ...`) si `ENVIO_ID` no es `ENV-PRUEBAS` o si `API_KEY` está vacía, muestra versión, zona horaria, `sql_mode` y permisos de MySQL, y revisa `/api/health`. **Todas las escrituras van por la API**; en la base solo hace `SELECT` y `SHOW` con el usuario de `api\.env` (la contraseña va en `MYSQL_PWD`, no se imprime y se borra al terminar).

| Prueba | Envía | Esperado |
|---|---|---|
| Health | `GET /api/health` | `db = ok` y envío activo `ENV-PRUEBAS` (si no, se detiene) |
| 1. Bloque válido | `bloque_valido.json`: nodo 1, seq 900001 y 900002, temp/hum/bat | HTTP 200, `insertadas=6`, `repetidas=0`, `rechazadas=0`; en la base 6 filas, sensores correctos (DHT11 para temp/hum, Divisor A0 para bat, todos del nodo 1) y `ts_nodo` de seq 900001 = `2026-11-26 20:00:00.000` (UTC) |
| 2. Reenvío | el mismo `bloque_valido.json` | HTTP 200, `insertadas=0`, `repetidas=6`, `conflictos=0`; el COUNT de la base no cambia |
| 2b. Conflicto | `bloque_conflicto.json`: seq 900001 con `temp=9.9` | HTTP 200, `conflictos=1`, `insertadas=0`; el valor guardado sigue en `4.6`. En el log de la API sale `WARNING posible reinicio del nodo nodo_id=1 seq=900001 variable=temp …` |
| 3. Línea inválida | `bloque_invalido.json`: seq 900003, 900004 y 900005 con `hum=140` | HTTP 200, `insertadas=6`, `rechazadas=1`; 6 filas para 900003–900004, 0 para 900005, y una fila nueva en `registros_rechazados` con motivo que contiene `hum=140` |
| 5. Seguridad y GET | POST sin llave; GET de `/docs`, `/api/health`, `/api/nodos/ultima` y los GET del dashboard (`/api/nodos/estado`, `/api/series`, `/api/estados`, `/api/resumen`, `/api/alarmas`, `/api/mediciones`) | POST → 401; todos los GET → 200 con sus llaves; `/api/nodos/estado` con 5 nodos (catálogo v3); `/api/mediciones` del envío `ENV-PRUEBAS` y en orden ascendente por `ts_nodo` |

Cada revisión sale como `[PASA]` o `[FALLA]` con `esperado=` y `obtenido=`. Al final imprime un resumen con `PASAN`, `FALLAN` y `OMITIDAS`, y sale con código 0 solo si no falló nada.

**Dónde queda la salida:** todo lo que se ve en pantalla se guarda en `pruebas\resultados_<AAAAMMDDTHHMMSSZ>.txt` (hora UTC). Cada corrida crea un archivo nuevo. Esos archivos están en `.gitignore`. Son la evidencia de las pruebas.

**Si se corre dos veces:** las filas de prueba no se pueden borrar (`mcu` no tiene DELETE). El script detecta que ya hay filas con seq 900001–900099 en `ENV-PRUEBAS`, imprime un `AVISO` y ajusta lo esperado: en las pruebas 1 y 3 espera `insertadas=0` y `repetidas=6`. La 2 y la 2b dan lo mismo que la primera vez, y la 3 vuelve a dar `rechazadas=1` y una fila nueva en `registros_rechazados`. Esta detección necesita `mysql.exe`; sin él, una segunda corrida marca como fallas las pruebas 1 y 3.

### 11.3 Mensajes v3 por el broker: `publicar_prueba.ps1`

Requisitos: API y suscriptor corriendo en el servidor y `suscriptor\.env` lleno (usa el python de `suscriptor\.venv`, que ya trae paho-mqtt).

```powershell
powershell -ExecutionPolicy Bypass -File pruebas\publicar_prueba.ps1 -Escenario todo
```

Publica al broker de `suscriptor\.env`, como si fuera los nodos, con el formato del contrato v3 (QoS 1, sin retain, client_id `thermaguard-XXXX-prueba-<6 hex>`, distinto del suscriptor y de los nodos), y después **verifica por la API** (solo GET) que todo llegó. Escenarios (`-Escenario`):

| Escenario | Publica (seq/aseq a partir de `-SeqBase`, 900200 por defecto) |
|---|---|
| `telemetria` | una lectura por nodo 1 a 4 con sus variables de la sección 5 |
| `bloque` | nodo 1: una lista JSON (seq +10 a +12) y un NDJSON (seq +13 a +15) |
| `alarmas` | los 6 tipos: temperatura (n1), bateria (n2), apertura (n3), impacto y orientacion (n4), sin_comunicacion del nodo 5 con `valor = 2` |
| `estados` | `en_linea` (n1), `bateria_baja` (n2), `actuando:apertura` (n5) y `desconexion_anormal` sin timestamp (n4, como el LWT) |
| `prueba4` | la prueba 4 (seq +20 y +21) |
| `todo` | todos los anteriores (por defecto) |

Bien si al final dice `RESULTADO: OK, las N cosas esperadas estan en la API.` Sale con 0 si todo apareció, 1 si falta algo (`RESULTADO: FALTAN ...`: revisa `suscriptor\suscriptor.log` y la ventana de la API) y 2 si no pudo publicar (broker o `.env`).

Este script no crea `resultados_*.txt`; la salida queda solo en pantalla y en `suscriptor\suscriptor.log`. Para guardarla como evidencia:

```powershell
powershell -ExecutionPolicy Bypass -File pruebas\publicar_prueba.ps1 -Escenario todo | Tee-Object pruebas\resultados_publicar.txt
```

Después de `estados`, el nodo 4 queda fuera de línea en `/api/nodos/estado` (por el LWT) hasta que vuelva a mandar telemetría. Si se corre solo `alarmas`, el nodo 2 además sale con `sin_comunicacion.activa` hasta que mande algo (con `todo` no, porque su estado `bateria_baja` llega después de la alarma). Es lo esperado en `ENV-PRUEBAS`.

Para repetirlo en el mismo envío usa otro `-SeqBase` (`900400`, `900500`…): el mismo seq con otra hora cuenta como conflicto y no se guarda.

### 11.4 Prueba 4: `prueba4_mqtt.ps1` (nodo simulado → broker → suscriptor → API)

```powershell
powershell -ExecutionPolicy Bypass -File pruebas\prueba4_mqtt.ps1 -SeqBase 900300
```

Publica un bloque NDJSON de 2 lecturas del nodo 1 **dos veces** (seq `SeqBase+20` y `SeqBase+21`), verifica por la API que aparecen y busca en `suscriptor\suscriptor.log` las líneas de esos seq: la segunda publicación debe decir `repetidas` mayor que 0 e `insertadas` 0. Bien si termina con `PRUEBA 4: PASA`.

Se usa `-SeqBase 900300` porque `publicar_prueba.ps1 -Escenario todo` ya incluye la prueba 4 con 900200 (seq 900220 y 900221); con el mismo seq y otra hora saldría conflicto. Como el anterior, no crea `resultados_*.txt`; agrega `| Tee-Object pruebas\resultados_prueba4.txt` para guardarla.

Lo que debe verse en `suscriptor\suscriptor.log` (y que el script muestra):

```
2026-11-28T22:00:05Z | thermaguard-XXXX/.../nodo_1/telemetria | nodo=1 | seq=900320–900321 | 200 {"insertadas":6,"repetidas":0,"conflictos":0,"rechazadas":0,"ignoradas":0}
2026-11-28T22:00:08Z | thermaguard-XXXX/.../nodo_1/telemetria | nodo=1 | seq=900320–900321 | 200 {"insertadas":0,"repetidas":6,"conflictos":0,"rechazadas":0,"ignoradas":0}
```

Y por la API (lo que acepta el profesor, sin consultar la base):

```powershell
curl.exe "http://127.0.0.1:8000/api/mediciones?nodo_id=1&limite=20"
```

Deben aparecer los seq publicados con `"envio":"ENV-PRUEBAS"`, al final de la lista (orden ascendente).

**Linux (opcional):** `bash pruebas/prueba4_mqtt.sh` (necesita `mosquitto_pub`; usa seq 900100 y 900101, o `SEQ_BASE=...`). Si no hay `mosquitto_pub`, el script pide publicar a mano desde el cliente web de HiveMQ ([7.2](#72-ver-los-mensajes-en-vivo-para-las-capturas)) y espera Enter para verificar.

Extra opcional: detén la API (Ctrl+C), publica, mira los `reintento N` en el log del suscriptor, vuelve a levantar la API y verifica que entra.

### 11.5 Al terminar: evidencia final con el nodo real

1. Cambia `ENVIO_ID=ENV-2026-001` en `api\.env` (`notepad api\.env`).
2. Reinicia la API: Ctrl+C en su ventana y otra vez `.\api\iniciar_api.cmd consola` (con tareas programadas: `detener_servicios_windows.cmd` y `schtasks /run /tn CadenaFrio_API`; en Linux, `sudo systemctl restart cadena-frio-api`).
3. Comprueba: `curl.exe http://127.0.0.1:8000/api/health` debe mostrar `"codigo":"ENV-2026-001"`.
4. Prende el nodo real y toma la evidencia: mensajes en el cliente web de HiveMQ, la línea `200 {…}` en `suscriptor.log` y el GET (`/api/nodos/ultima` o `/api/mediciones`) por el túnel.

Desde ese momento los GET solo muestran el envío real; las filas de prueba quedan en `ENV-PRUEBAS` y no salen en el dashboard. `correr_pruebas.ps1` ya no corre con este envío; es a propósito. **El profesor no acepta datos simulados ni inserciones manuales**: la evidencia final tiene que venir del nodo real, por MQTT y la API.

---

## 12. Problemas comunes

**503 en los POST o en los GET**
- `{"detail":"base de datos no disponible"}`: la API no puede conectar a MySQL (caída, contraseña mal, `DB_HOST`). Prueba `DB_HOST=127.0.0.1`. La ventana de la API (o `api\api_salida.log` con tareas programadas, o `journalctl -u cadena-frio-api` en Linux) muestra el error real.
- `{"detail":"catálogo no disponible: …"}`: el detalle dice qué falta: tablas (`¿se corrió sql/01_esquema.sql?`), seed (`catálogo vacío`) o el envío (`el envío ENVIO_ID='…' no existe`). Revisa `GET /api/health` → `catalogo.detalle`. Cuando el admin corre `01` y `02` en una base vacía, la API recarga sola (al primer POST/GET o al pedir `/api/health`). Si cambias `ENVIO_ID` o se corre `03`, sí hay que reiniciar.
- El suscriptor reintenta los 503 indefinidamente, así que no se pierde nada mientras se arregla.

**La `temp` del nodo 2 sale en `ignoradas` (o el `accel` del nodo 2 sí se guarda)**
- La base todavía tiene el catálogo viejo, o se corrió `03_catalogo_v3.sql` pero no se reinició la API. Pide al admin que corra `sql/03_catalogo_v3.sql` y reinicia la API.

**401 `X-API-Key inválida o ausente`**
- `API_KEY` distinta en `api/.env` y `suscriptor/.env`, vacía en `api/.env`, o con espacios/comillas de más. Después de cambiarla reinicia la API y el suscriptor.
- Si la API responde 401, el suscriptor **no confirma el mensaje**: escribe `ERROR | ... API_KEY incorrecta, revisar .env (HTTP 401)` y reintenta con espera (1, 2, 4… hasta 30 s). Corrige `API_KEY` y reinicia el suscriptor; el broker vuelve a entregar lo pendiente. Un 422 sí es definitivo: se registra con el payload completo y se confirma.

**El dashboard no puede leer la API (CORS)**
- En la consola del navegador sale `blocked by CORS policy`. Agrega el origen exacto del dashboard a `CORS_ORIGINS` y reinicia la API ([5.3](#53-cors)).

**Conflictos y "posible reinicio del nodo"**
- `conflictos > 0` significa que llegó un `(nodo, seq, variable)` que ya existe en el envío activo con otro valor u otra hora. Casi siempre es un nodo que se reinició y volvió a contar `seq` desde 0. Esas lecturas **no se guardan** (solo quedan en el WARNING del log de la API).
- Solución: que el nodo guarde `seq` en memoria no volátil y siga contando después de reiniciar.

**Lecturas con `ts_nodo` de 1970 y `sync=false`**
- Si el nodo no sincronizó la hora (NTP), manda horas cercanas a 1970. La API las guarda tal cual en `ts_nodo` (no se rechazan).
- Como las gráficas (`/api/mediciones`, `/api/series`, `/api/nodos/ultima`) usan `ts_nodo`, esas lecturas **nunca aparecen como la última** ni en una ventana reciente. Las ventanas de 24 h del resumen sí las cuentan, porque usan `ts_recepcion`. Revisa la sincronización del nodo.

**client_id duplicado**
- Síntoma: el suscriptor se conecta y desconecta en bucle, con `WARNING | desconexiones repetidas … otro cliente podria estar usando el mismo client_id`. Lo mismo le pasa a un nodo.
- Causa: dos programas con el mismo client_id (otra ventana con el suscriptor, la tarea programada y una ventana a la vez, el cliente web de HiveMQ o dos nodos con el mismo client_id). Deja solo uno.

**No llegan mensajes**
- `Test-NetConnection broker.hivemq.com -Port 1883` desde el servidor ([7.1](#71-verificar-que-el-servidor-sale-al-broker)).
- `TOPIC_PREFIX` idéntico en nodos y suscriptor (mayúsculas, sin `/` al final). Con el cliente web suscrito a `<TOPIC_PREFIX>/#` puedes ver si el nodo publica.
- `nodo_id` del payload distinto al `nodo_N` del tópico: el suscriptor descarta la línea y lo registra como `linea rechazada`.

Problemas propios del servidor Windows (puerto 8000 ocupado, scripts bloqueados, Python de la Store, `.env.txt`): [DESPLIEGUE_SERVIDOR.md](DESPLIEGUE_SERVIDOR.md), "Problemas comunes".

---

## 13. Desarrollo local

Los tests normales no se conectan a MySQL ni al broker: la API se prueba con una base falsa en memoria y el suscriptor con la API y el broker simulados.

API (todo menos la prueba contra MySQL):

```bash
cd api
python3 -m venv .venv
.venv/bin/pip install -r requirements-dev.txt
.venv/bin/python -m pytest -m "not mysql" -q
```

Suscriptor (no tiene `requirements-dev.txt`; pytest se instala aparte en su venv). Incluye las pruebas de las tandas de 200 (`tests/test_tandas.py`):

```bash
cd suscriptor
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt pytest
.venv/bin/python -m pytest -q
```

(En Windows, `.venv\Scripts\python.exe` en lugar de `.venv/bin/python`.) Instalar pytest en el venv del suscriptor es lo que trae pygments, por eso la búsqueda de [1.2](#12-cómo-demostrar-que-solo-la-api-toca-mysql) deja fuera `.venv`.

### 13.1 Prueba de los endpoints del dashboard contra un MySQL local (`-m mysql`)

`api/tests/test_dashboard_mysql.py` prueba el SQL real de los GET del dashboard contra un **MySQL local desechable**. Está marcada `mysql` y **se salta sola** si no existe `api/tests/.env.test`.

1. Copia `api/tests/.env.test.example` a `api/tests/.env.test` (ignorado por git) y pon los datos de tu MySQL local (`TEST_DB_HOST`, `TEST_DB_PORT`, `TEST_DB_USER`, `TEST_DB_PASSWORD`). El usuario necesita CREATE y DROP (p. ej. root del MySQL local).
2. Corre, desde `api/`:

   ```bash
   .venv/bin/python -m pytest -m mysql -v tests/test_dashboard_mysql.py
   ```

Qué hace: **solo acepta host `localhost` o `127.0.0.1`**. Borra y crea la base de nombre fijo `cadenafrio_test`, corre `01_esquema.sql`, `02_seed.sql` y `03_catalogo_v3.sql` (el 03 dos veces, para probar que se puede repetir), siembra datos con POST reales a la API (telemetría, alarmas y estados, incluida una `sin_comunicacion` del nodo 5 y un `actuando:apertura`) y revisa cada endpoint nuevo, el orden de `/api/mediciones`, las agrupaciones de `/api/series`, `en_linea`, `sin_comunicacion.activa` y que con el catálogo v3 la `temp` del nodo 2 se guarda y el `accel` del nodo 2 se ignora. Al final **borra `cadenafrio_test`**. Nunca pongas en `.env.test` el servidor del Tec.

`pytest -m "not mysql"` corre todo lo demás (lo de arriba), sin tocar ninguna base.

Para correr la API completa en tu máquina necesitas acceso a una base MySQL con el esquema creado y un `api/.env` propio. Antes de conectarte a cualquier base, confirma con el responsable que es la correcta.

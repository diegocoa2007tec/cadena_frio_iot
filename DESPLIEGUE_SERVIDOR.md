# Despliegue en el servidor del Tec, paso a paso

Guía para quien va a instalar la **API** y el **suscriptor** en el servidor del Tec tecleando los comandos a mano, sin conocer el proyecto. En el servidor ya está MySQL (base `iot`, usuario `mcu`). La API escucha solo en `127.0.0.1:8000` y el suscriptor se conecta a `broker.hivemq.com:1883`.

**Cómo leer esta guía**

- Cada paso trae dos columnas de trabajo: **Windows** y **Linux**. En el paso 1 sabrás cuál es la tuya; a partir de ahí sigue **solo esa**.
- En Windows, cada bloque dice si se teclea en **PowerShell** o en **cmd** (Símbolo del sistema). Si no sabes cuál tienes abierta: PowerShell muestra `PS C:\...>` al inicio de la línea; cmd muestra solo `C:\...>`.
- Teclea **un comando por línea** y presiona Enter después de cada uno. Espera a que termine antes de escribir el siguiente.
- Lo que va entre `< >` (por ejemplo `<API_KEY>`) es un valor secreto que te pasa Diego por privado. Se reemplaza **completo, incluidos los signos `<` y `>`**.
- Nunca copies estos valores secretos en un chat de grupo, en una captura de pantalla ni en un archivo que se suba a GitHub.

---

## Paso 0. Qué pedirle antes a Diego (por mensaje privado)

1. `<API_KEY>`: la llave que comparten la API y el suscriptor.
2. `<CLAVE>`: la clave del prefijo de tópicos (va en `TOPIC_PREFIX` y `MQTT_CLIENT_ID`).
3. `<CONTRASENA_MYSQL>`: la contraseña del usuario `mcu` de MySQL.
4. Acceso al repositorio privado `https://github.com/diegocoa2007tec/cadena_frio_iot`: o que te agregue como colaborador (necesita tu usuario de GitHub), o que te mande un token de solo lectura (ver paso 2).

Bien si: tienes los tres valores y el acceso antes de sentarte en el servidor.

---

## Paso 1. Saber qué sistema es el servidor y tener git y Python 3.9+

Si la app de escritorio remoto te muestra un escritorio con menú Inicio, es **Windows**. Si solo ves una consola negra, teclea:

```
uname -a
```

- Si responde algo con `Linux`: es **Linux**.
- Si dice que `uname` no se reconoce: es **Windows** (confírmalo con `ver`).

### Windows (PowerShell)

Abre PowerShell (menú Inicio, escribe `PowerShell`, Enter) y revisa:

```powershell
git --version
py --version
```

Bien si: sale `git version 2.x` y `Python 3.9` o mayor (por ejemplo `Python 3.12.7`).

Si alguno no se reconoce, instálalo:

```powershell
winget install Git.Git
winget install Python.Python.3.12
```

- Después de instalar, **cierra PowerShell y ábrelo de nuevo** (si no, no encuentra los comandos nuevos) y repite `git --version` y `py --version`.
- Si `winget` no existe (pasa en Windows Server), descarga los instaladores de https://git-scm.com/download/win y https://www.python.org/downloads/windows/. En el de Python marca **"Add python.exe to PATH"** y, en "Customize installation", **"Install Python for all users"**.
- Si `py` no se reconoce pero `python --version` sí da 3.9 o mayor, también sirve.
- Si `python` abre la Microsoft Store, ese no es Python real: usa `py` o ve al paso 12.

### Linux (bash)

```bash
git --version
python3 --version
```

Bien si: `git version 2.x` y `Python 3.9` o mayor. Si falta algo (Debian/Ubuntu, pide tu contraseña):

```bash
sudo apt update
sudo apt install git python3-venv curl netcat-openbsd
```

Si no tienes `sudo`, pídele al admin del servidor que instale esos paquetes.

---

## Paso 2. Clonar el repo privado

Hay dos formas de tener permiso. Elige una con Diego.

- **Opción A, colaborador:** Diego te agrega en GitHub > el repo > Settings > Collaborators > Add people. Te llega un correo; **acepta la invitación** con tu cuenta de GitHub.
- **Opción B, token de solo lectura:** Diego crea en GitHub > Settings > Developer settings > Personal access tokens > **Fine-grained tokens** > Generate new token, con: Expiration **7 days**, Repository access **Only select repositories** > `cadena_frio_iot`, Permissions > Repository > **Contents: Read-only**. Te pasa el token por privado. El token **nunca** va dentro de la URL del repo: se pega solo cuando git pide la contraseña.

### Windows (PowerShell)

```powershell
cd C:\
git clone https://github.com/diegocoa2007tec/cadena_frio_iot.git
cd C:\cadena_frio_iot
```

- Opción A: se abre una ventana de **Git Credential Manager**; elige "Sign in with your browser" e inicia sesión con tu cuenta de GitHub.
- Opción B: en esa ventana elige la pestaña **Token** y pega el token. Si prefieres que no se guarde en el servidor, en lugar del `git clone` de arriba usa este; git te pide `Username` (escribe `diegocoa2007tec`) y `Password` (pega el token con clic derecho; no se ve al pegar, es normal):

```powershell
git -c credential.helper= clone https://github.com/diegocoa2007tec/cadena_frio_iot.git
```

Bien si: termina con `Resolving deltas: 100%` y existe la carpeta `C:\cadena_frio_iot`.
Si no:
- `Access denied` al hacer `cd C:\` o al clonar: usa tu carpeta personal: `cd $HOME` y sigue la guía cambiando `C:\cadena_frio_iot` por `$HOME\cadena_frio_iot`.
- `Repository not found` o `Authentication failed`: no aceptaste la invitación, o el token no tiene acceso a ese repo, o ya caducó. Pídele a Diego que lo revise.

Si usaste la Opción A en un servidor compartido, al terminar todo borra tu sesión: Panel de control > Administrador de credenciales > Credenciales de Windows > `git:https://github.com` > Quitar.

### Linux (bash)

```bash
cd ~
git -c credential.helper= clone https://github.com/diegocoa2007tec/cadena_frio_iot.git
cd ~/cadena_frio_iot
```

Git pide `Username` (tu usuario de GitHub en la Opción A, o `diegocoa2007tec` con token) y `Password` (en la Opción A, un token tuyo; en la B, el token de Diego). Lo que pegas no se ve; es normal. Con `-c credential.helper=` no queda guardado.

Bien si: termina con `Resolving deltas: 100%`. Si dice `Authentication failed`, revisa lo mismo que en Windows.

---

## Paso 3. Crear `api/.env` y `suscriptor/.env`

Son los archivos con los secretos. No se suben a GitHub (están en `.gitignore`).

### Windows (PowerShell, dentro de `C:\cadena_frio_iot`)

```powershell
copy api\.env.example api\.env
copy suscriptor\.env.example suscriptor\.env
notepad api\.env
```

Se abre el Bloc de notas. Deja el contenido **exactamente** así (las líneas que empiezan con `#` puedes dejarlas o borrarlas) y guarda con **Ctrl+S**:

```ini
DB_HOST=localhost
DB_PORT=3306
DB_NAME=iot
DB_USER=mcu
DB_PASSWORD=<CONTRASENA_MYSQL>
API_KEY=<API_KEY>
ENVIO_ID=ENV-PRUEBAS
CORS_ORIGINS=http://localhost:5173,http://localhost:3000
LOG_LEVEL=INFO
```

Cierra el Bloc de notas y abre el del suscriptor:

```powershell
notepad suscriptor\.env
```

```ini
MQTT_HOST=broker.hivemq.com
MQTT_PORT=1883
MQTT_USER=
MQTT_PASSWORD=
MQTT_CLIENT_ID=thermaguard-<CLAVE>-suscriptor
TOPIC_PREFIX=thermaguard-<CLAVE>/cadenafrio/v1/contenedor_01
API_URL=http://localhost:8000
API_KEY=<API_KEY>
```

Reglas:
- Sin espacios alrededor del `=` y sin comillas.
- `API_KEY` tiene que ser **idéntica** en los dos archivos.
- `<CLAVE>` es la misma en `MQTT_CLIENT_ID` y en `TOPIC_PREFIX`. `TOPIC_PREFIX` no lleva `/` al final.
- `MQTT_USER` y `MQTT_PASSWORD` se quedan vacíos (el broker es público).

**Cuidado con el Bloc de notas:** si usas "Guardar como", en "Tipo" elige **"Todos los archivos (\*.\*)"**; si no, el archivo queda como `.env.txt` y el programa no lo encuentra. Revisa los nombres:

```powershell
dir -Force api
dir -Force suscriptor
```

(En cmd es `dir /a api` y `dir /a suscriptor`.)

Bien si: aparece `.env` (además de `.env.example`) en cada carpeta y **no** aparece `.env.txt`.
Si aparece `.env.txt`, renómbralo:

```powershell
ren api\.env.txt .env
```

### Linux (bash, dentro de `~/cadena_frio_iot`)

```bash
cp api/.env.example api/.env
cp suscriptor/.env.example suscriptor/.env
nano api/.env
```

Deja el mismo contenido que en Windows (arriba). En `nano`: **Ctrl+O**, Enter para guardar, **Ctrl+X** para salir. Luego:

```bash
nano suscriptor/.env
chmod 600 api/.env suscriptor/.env
ls -la api suscriptor
```

Bien si: `ls -la` muestra `.env` en las dos carpetas con permisos `-rw-------`.

---

## Paso 4. Crear los entornos virtuales e instalar dependencias

Los ayudantes del paso 7 lo hacen solos la primera vez, así que **este paso es opcional**. Hazlo a mano si quieres ver los errores de instalación por separado. Necesita internet (descarga de pypi.org).

### Windows (PowerShell, en `C:\cadena_frio_iot`)

```powershell
py -3 -m venv api\.venv
.\api\.venv\Scripts\python.exe -m pip install -r api\requirements.txt
py -3 -m venv suscriptor\.venv
.\suscriptor\.venv\Scripts\python.exe -m pip install -r suscriptor\requirements.txt
```

(Si `py` no existe, usa `python` en su lugar.)

### Linux (bash, en `~/cadena_frio_iot`)

```bash
python3 -m venv api/.venv
api/.venv/bin/python -m pip install -r api/requirements.txt
python3 -m venv suscriptor/.venv
suscriptor/.venv/bin/python -m pip install -r suscriptor/requirements.txt
```

Bien si: cada `pip install` termina con `Successfully installed ...` (o `Requirement already satisfied`).
Si no:
- Linux, `ensurepip is not available` o `No module named venv`: falta `python3-venv` (paso 1). Borra la carpeta a medias con `rm -rf api/.venv` y repite.
- `Could not find a version` o errores de conexión: el servidor no sale a internet o hay un proxy. Avísale a Diego.

---

## Paso 5. Verificar MySQL (solo lectura)

Este comando solo **lee** cuántos nodos hay. Te pide la contraseña: escribe `<CONTRASENA_MYSQL>` (no se ve al escribir).

### Windows (PowerShell)

El cliente `mysql.exe` normalmente no está en el PATH. Busca la versión instalada y entra a su carpeta:

```powershell
dir "C:\Program Files\MySQL"
cd "C:\Program Files\MySQL\MySQL Server 8.0\bin"
.\mysql.exe -u mcu -p iot -e "SELECT COUNT(*) FROM nodos;"
cd C:\cadena_frio_iot
```

Cambia `MySQL Server 8.0` por la carpeta que te haya mostrado el `dir` (por ejemplo `MySQL Server 8.4`). Si es MariaDB, la ruta es parecida a `C:\Program Files\MariaDB 10.11\bin`.

### Linux (bash)

```bash
mysql -u mcu -p iot -e "SELECT COUNT(*) FROM nodos;"
```

Bien si: sale una tablita con `COUNT(*)` = **5**.
Si no:
- `Table 'iot.nodos' doesn't exist`: el admin de MySQL todavía no corrió `sql/01_esquema.sql` y `sql/02_seed.sql`. Avísale a Diego; sin eso la API arranca pero no guarda nada.
- `Access denied for user 'mcu'@'localhost'`: contraseña mal, o `mcu` no entra por `localhost`. Repite agregando `-h 127.0.0.1` después de `mysql` (o `mysql.exe`). Si así sí entra, pon `DB_HOST=127.0.0.1` en `api/.env`.
- `Unknown database 'iot'`: la base tiene otro nombre; pregúntale a Diego.
- `mysql` no se reconoce (Linux): no hay cliente instalado. Puedes saltarte este paso; la API igual se prueba en el paso 7 con `/api/health`.

---

## Paso 6. Probar la salida al broker MQTT

### Windows (PowerShell)

```powershell
Test-NetConnection broker.hivemq.com -Port 1883
```

Bien si: al final dice `TcpTestSucceeded : True`.

### Linux (bash)

```bash
nc -vz broker.hivemq.com 1883
```

Bien si: dice `succeeded` u `open`.

Si no (False, `timed out` o `refused`): la red del Tec bloquea el puerto 1883 hacia internet. Sin eso el suscriptor no recibe nada. Avísale a Diego y pide al área de TI que permita la salida TCP a `broker.hivemq.com:1883`.

---

## Paso 7. Probar a mano, en primer plano

### Windows (PowerShell)

Abre **dos** ventanas de PowerShell. En la **ventana 1**:

```powershell
cd C:\cadena_frio_iot
.\api\iniciar_api.cmd consola
```

La primera vez crea `api\.venv` e instala dependencias (unos minutos). Bien si al final se ve:

```
... arrancando API: base iot en localhost:3306, ENVIO_ID=ENV-PRUEBAS
... Uvicorn running on http://127.0.0.1:8000 (Press CTRL+C to quit)
```

En la **ventana 2** (en PowerShell hay que escribir `curl.exe`, no `curl`):

```powershell
curl.exe http://127.0.0.1:8000/api/health
```

Bien si responde algo como (en una sola línea):

```
{"status":"ok","db":"ok","envio_activo":{"id_envio":...,"codigo":"ENV-PRUEBAS","estado":"..."},"catalogo":{...},"hora_utc":"2026-11-27T18:00:00.000Z"}
```

Lo importante: `"db":"ok"` y `"codigo":"ENV-PRUEBAS"`.
- `"db":"error"`: la API no entra a MySQL. Revisa `DB_PASSWORD` y prueba `DB_HOST=127.0.0.1` en `api\.env`; luego Ctrl+C en la ventana 1 y vuelve a arrancarla.
- `"envio_activo":null`: falta el seed (paso 5) o `ENVIO_ID` está mal escrito. `catalogo.detalle` dice qué falta.
- `Failed to connect`: la API no arrancó; mira el error en la ventana 1.

Ahora, en la **ventana 2**, prueba el suscriptor:

```powershell
cd C:\cadena_frio_iot
.\suscriptor\iniciar_suscriptor.cmd consola
```

Bien si se ve `conectado al broker broker.hivemq.com:1883 rc=Success` y `suscrito a thermaguard-<CLAVE>/cadenafrio/v1/contenedor_01/# ...`.

Para detenerlos: **Ctrl+C** en cada ventana. Si pregunta `¿Desea terminar el trabajo por lotes (S/N)?` (o `Terminate batch job (Y/N)?`), escribe `S` (o `Y`) y Enter.

### Linux (bash)

Si puedes abrir dos terminales, en la **terminal 1**:

```bash
cd ~/cadena_frio_iot
bash api/iniciar_api.sh
```

En la **terminal 2**:

```bash
curl http://127.0.0.1:8000/api/health
cd ~/cadena_frio_iot
bash suscriptor/iniciar_suscriptor.sh
```

Lo que debe verse y qué hacer si no es igual que en Windows (arriba). **Ctrl+C** detiene cada uno.

Si solo tienes una terminal, salta al paso 8 (plan B) y haz ahí el `curl`.

---

## Paso 8. Dejarlos corriendo al cerrar la sesión

Antes: detén las pruebas del paso 7 (Ctrl+C en las dos ventanas). Si quedan corriendo, el puerto 8000 queda ocupado y dos suscriptores con el mismo `MQTT_CLIENT_ID` se desconectan entre sí.

### Windows, opción A: tareas programadas (necesita administrador)

Arrancan solas al prender el servidor, aunque nadie inicie sesión, y se reinician si se caen.

1. Menú Inicio, escribe `PowerShell`, **clic derecho > Ejecutar como administrador**.
2. En esa ventana (PowerShell de administrador):

```powershell
cd C:\cadena_frio_iot
.\instalar_servicios_windows.cmd
```

Bien si: sale dos veces `CORRECTO: se creó correctamente la tarea programada...` (o `SUCCESS: ...`), luego los `schtasks /run` y `Listo.`
- `ERROR: esta consola no es de administrador`: no abriste PowerShell como administrador (punto 1).
- `ERROR: falta crear los entornos virtuales`: haz primero el paso 7.

**Ver que están vivos** (PowerShell normal, en `C:\cadena_frio_iot`):

```powershell
curl.exe http://127.0.0.1:8000/api/health
schtasks /query /tn CadenaFrio_API
schtasks /query /tn CadenaFrio_Suscriptor
Get-Content suscriptor\suscriptor.log -Tail 20 -Wait
```

`schtasks /query` debe decir `En ejecución` (o `Running`). El `Get-Content ... -Wait` se queda mostrando líneas nuevas; **Ctrl+C** solo cierra la vista, no detiene nada. La salida de la API está en `api\api_salida.log` (`Get-Content api\api_salida.log -Tail 20 -Wait`).

**Detener** (PowerShell de administrador, en `C:\cadena_frio_iot`):

```powershell
.\detener_servicios_windows.cmd
```

**Reiniciar** (por ejemplo después de cambiar un `.env`): detén con el comando anterior y arranca de nuevo:

```powershell
schtasks /run /tn CadenaFrio_API
schtasks /run /tn CadenaFrio_Suscriptor
```

**Quitar las tareas** para que ya no arranquen con Windows:

```powershell
.\detener_servicios_windows.cmd borrar
```

### Windows, opción B: sin administrador

1. Deja abiertas las dos ventanas del paso 7 con la API y el suscriptor corriendo (`.\api\iniciar_api.cmd consola` y `.\suscriptor\iniciar_suscriptor.cmd consola`).
2. **Desconecta** el escritorio remoto: cierra la ventana del escritorio remoto con la X, o menú Inicio > tu usuario > **Desconectar**. **No** uses "Cerrar sesión": eso mata todo.

Limitaciones: si el servidor se reinicia, o si el Tec cierra las sesiones desconectadas después de un tiempo, se detienen y hay que repetir el paso 7. Revisa de vez en cuando con `curl.exe http://127.0.0.1:8000/api/health`.

### Linux, opción A: systemd (necesita sudo)

Con tu usuario normal (el script pide la contraseña de sudo cuando la necesita):

```bash
cd ~/cadena_frio_iot
bash instalar_servicios_linux.sh
```

Bien si: al final muestra `cadena-frio-api.service` y `cadena-frio-suscriptor.service` con `Active: active (running)`.

```bash
curl http://127.0.0.1:8000/api/health
systemctl status cadena-frio-api
tail -f suscriptor/suscriptor.log
journalctl -u cadena-frio-api -f
```

(`tail -f` y `journalctl -f` se quedan mostrando líneas nuevas; Ctrl+C solo cierra la vista.)

Reiniciar, detener y quitar:

```bash
sudo systemctl restart cadena-frio-api cadena-frio-suscriptor
sudo systemctl stop cadena-frio-api cadena-frio-suscriptor
sudo systemctl disable --now cadena-frio-api cadena-frio-suscriptor
```

### Linux, opción B: sin sudo

```bash
cd ~/cadena_frio_iot
bash iniciar_en_segundo_plano.sh
```

Bien si: dice `api arrancó (PID ...)` y `suscriptor arrancó (PID ...)`. Ya puedes cerrar la sesión.

```bash
bash iniciar_en_segundo_plano.sh estado
curl http://127.0.0.1:8000/api/health
tail -f suscriptor/suscriptor.log
tail -f api/api_salida.log
bash iniciar_en_segundo_plano.sh detener
```

Para reiniciar: `detener` y luego otra vez `bash iniciar_en_segundo_plano.sh`. Si el servidor se reinicia, hay que volver a arrancarlos a mano.

---

## Paso 9. Correr las pruebas

Requisitos: API y suscriptor corriendo (paso 8), `ENVIO_ID=ENV-PRUEBAS` en `api/.env`.

### Windows (Git Bash, que viene con Git)

Desde **PowerShell**, en `C:\cadena_frio_iot`:

```powershell
& "C:\Program Files\Git\bin\bash.exe" pruebas/correr_pruebas.sh
```

Desde **cmd**, en `C:\cadena_frio_iot`:

```bat
"C:\Program Files\Git\bin\bash.exe" pruebas/correr_pruebas.sh
```

El script busca solo Python (`python3`, `python` o `py -3`) y el cliente MySQL en `C:\Program Files\MySQL\MySQL Server *\bin`.

### Linux (bash)

```bash
cd ~/cadena_frio_iot
bash pruebas/correr_pruebas.sh
```

Bien si: al final del resumen dice `FALLAN: 0`. Lo que compara cada prueba está en la tabla de la sección **10.2** del `README.md`. Si dice `AVISO: no hay cliente mysql`, las revisiones con SELECT salen como `OMITIDA` (no es falla). Todo lo que se ve en pantalla queda guardado en `pruebas/resultados_<fecha>.txt` (hora UTC): esa es la evidencia.
Si no:
- `ALTO: ENVIO_ID debe ser ENV-PRUEBAS`: corrige `api/.env` y reinicia la API (paso 8).
- `ALTO: la API no responde`: la API no está corriendo (paso 8).
- Si lo corres por segunda vez, sale un `AVISO` de corrida anterior y ajusta lo esperado; es normal.

### Prueba 4: un mensaje por MQTT (nodo simulado)

1. Saca la hora actual en UTC: corre el `curl` de `/api/health` (paso 7) y copia el valor de `hora_utc` (por ejemplo `2026-11-27T18:00:00.000Z`).
2. Abre en el navegador https://www.hivemq.com/demos/websocket-client/ y presiona **Connect** (deja host y Client ID como vienen).
3. En **Publish**: Topic

   ```
   thermaguard-<CLAVE>/cadenafrio/v1/contenedor_01/nodo_1/telemetria
   ```

   QoS **1**, y en Message esta línea, **cambiando el `timestamp` por la hora que copiaste**:

   ```
   {"nodo_id":1,"seq":900150,"timestamp":"2026-11-27T18:00:00Z","sync":true,"temp":4.6,"hum":58.2,"bat":3.91}
   ```

4. Presiona **Publish** una vez. En `suscriptor/suscriptor.log` debe aparecer una línea `.../nodo_1/telemetria | nodo=1 | seq=900150 | 200 {"insertadas":3,...}`.
5. Verifica por la API.

   Windows (PowerShell, con comillas por el `&`):

   ```powershell
   curl.exe "http://127.0.0.1:8000/api/mediciones?nodo_id=1&limite=5"
   ```

   Linux (bash):

   ```bash
   curl "http://127.0.0.1:8000/api/mediciones?nodo_id=1&limite=5"
   ```

   Bien si: aparecen `temp`, `hum` y `bat` con `"seq":900150` y `"envio":"ENV-PRUEBAS"`.

Si publicas otra vez el mismo mensaje, en el log sale `repetidas` (es correcto). Si repites la prueba con otra hora, cambia también `seq` (900151, 900152...): el mismo `seq` con otra hora cuenta como conflicto y no se guarda. Si no llega nada al log, revisa que el tópico tenga la misma `<CLAVE>` que `TOPIC_PREFIX` en `suscriptor/.env`.

---

## Paso 10. Pasar al envío real (ENV-2026-001)

Cuando **todas** las pruebas estén bien:

### Windows (PowerShell)

```powershell
notepad api\.env
```

Cambia la línea a `ENVIO_ID=ENV-2026-001`, guarda (Ctrl+S) y reinicia la API como en el paso 8 (opción A: `.\detener_servicios_windows.cmd` como administrador y los dos `schtasks /run`; opción B: Ctrl+C en la ventana de la API y otra vez `.\api\iniciar_api.cmd consola`).

### Linux (bash)

```bash
nano api/.env
sudo systemctl restart cadena-frio-api
```

(Con el plan B: `bash iniciar_en_segundo_plano.sh detener` y luego `bash iniciar_en_segundo_plano.sh`.)

Bien si: `curl` a `/api/health` muestra `"codigo":"ENV-2026-001"`. Desde aquí la evidencia viene del nodo real (README, sección 10.4). `correr_pruebas.sh` ya no corre con este envío; es a propósito.

---

## Paso 11. Actualizar el código después

Cuando Diego avise que subió cambios:

### Windows (PowerShell, en `C:\cadena_frio_iot`)

```powershell
git pull
```

(Con token sin guardar: `git -c credential.helper= pull` y pega el token; si ya caducó, pide otro.) Luego reinicia los dos (paso 8). Si Diego dice que cambiaron las dependencias, antes de reiniciar borra la marca de instalación para que se reinstalen:

```powershell
del api\.venv\instalado.ok
del suscriptor\.venv\instalado.ok
```

### Linux (bash, en `~/cadena_frio_iot`)

```bash
git -c credential.helper= pull
sudo systemctl restart cadena-frio-api cadena-frio-suscriptor
```

Si cambiaron las dependencias y usas systemd, corre otra vez `bash instalar_servicios_linux.sh` (reinstala y reinicia). Con el plan B basta con `detener` y arrancar de nuevo.

Bien si: `git pull` dice `Fast-forward` o `Already up to date`. Si dice que tus cambios locales se sobrescribirían, no edites archivos del repo en el servidor (solo los `.env`); avísale a Diego con la salida de `git status`.

---

## Paso 12. Problemas comunes

**El puerto 8000 está ocupado** (`address already in use` o `[WinError 10048]`). Casi siempre es una API anterior que sigue viva.
- Windows (PowerShell): `netstat -ano | findstr :8000` muestra el PID en la última columna; `tasklist /fi "PID eq 1234"` dice qué programa es. Si es `python.exe`, corre `.\detener_servicios_windows.cmd` como administrador, o `taskkill /f /pid 1234`.
- Linux: `ss -ltnp | grep :8000`. Si es la API, `bash iniciar_en_segundo_plano.sh detener` o `sudo systemctl stop cadena-frio-api`.

**PowerShell no deja ejecutar scripts** (`la ejecución de scripts está deshabilitada`). Eso solo pasa con archivos `.ps1`; esta guía usa `.cmd`, que no tienen ese bloqueo. Si dice que `iniciar_api.cmd` "no se reconoce", te faltó el `.\` al inicio o no estás en `C:\cadena_frio_iot`.

**401 en `suscriptor.log`** (`ERROR | ... API_KEY incorrecta, revisar .env (HTTP 401)`). `API_KEY` no es igual en `api/.env` y `suscriptor/.env` (revisa espacios y comillas). Corrígela y reinicia los dos. No se pierden mensajes: el broker los reentrega.

**`mcu` no conecta por `localhost`** (`Access denied` o `"db":"error"` en health). Pon `DB_HOST=127.0.0.1` en `api/.env` y reinicia la API. Para la prueba manual: `mysql -h 127.0.0.1 -u mcu -p iot -e "SELECT COUNT(*) FROM nodos;"`.

**`python3` o `python` abren la Microsoft Store** (Windows). Es un atajo falso de Windows. Usa `py`. Para quitarlo: Configuración > Aplicaciones > Configuración avanzada de aplicaciones > **Alias de ejecución de aplicaciones** > apaga `python.exe` y `python3.exe`. Los ayudantes `.cmd` y `correr_pruebas.sh` ya prueban `py` primero o lo saltan.

**La tarea de Windows está "En ejecución" pero health no responde.** Mira el final de `api\api_salida.log` (`Get-Content api\api_salida.log -Tail 30`). Ahí sale el error real (falta `.env`, contraseña de MySQL, puerto ocupado).

**El suscriptor se conecta y desconecta en bucle.** Hay dos suscriptores con el mismo `MQTT_CLIENT_ID` (por ejemplo una ventana del paso 7 que quedó abierta y la tarea programada). Deja solo uno.

Más problemas y su explicación: sección 11 del `README.md`.

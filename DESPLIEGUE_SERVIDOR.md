# Despliegue en el servidor del Tec, paso a paso (Windows 11)

Guía para quien va a instalar la **API** y el **suscriptor** en el servidor del Tec tecleando los comandos a mano, sin conocer el proyecto. El servidor es **Windows 11** y ya tiene MySQL (base `iot`, usuario `mcu`). La API escucha solo en `127.0.0.1:8000` y el suscriptor se conecta a `broker.hivemq.com:1883`.

El camino principal **no necesita git, ni bash, ni ser administrador**: el código llega en un zip por Escritorio remoto y los dos programas corren en dos ventanas de PowerShell.

**Cómo leer esta guía**

- Todo se teclea en **PowerShell** (menú Inicio, escribe `PowerShell`, Enter). PowerShell muestra `PS C:\...>` al inicio de la línea.
- Teclea **un comando por línea** y presiona Enter después de cada uno. Espera a que termine antes de escribir el siguiente. Debajo de cada comando dice **qué debe verse**.
- Lo que va entre `< >` (por ejemplo `<API_KEY>`) es un valor secreto que te pasa Diego por privado. Se reemplaza **completo, incluidos los signos `<` y `>`**.
- Nunca copies estos valores secretos en un chat de grupo, en una captura de pantalla ni en un archivo que se suba a GitHub.
- En PowerShell, `curl` a secas no es curl: escribe siempre **`curl.exe`**.

---

## Paso 0. Qué pedirle a Diego (por mensaje privado)

1. `<API_KEY>`: la llave que comparten la API y el suscriptor.
2. `<CONTRASENA_MYSQL>`: la contraseña del usuario `mcu` de MySQL.
3. El **contrato v3** (`contrato_v3.pdf`). De ahí salen `<TOPIC_PREFIX>` (tiene la forma `thermaguard-XXXX/...`) y `<CLIENT_ID_SUSCRIPTOR>` (el client_id del suscriptor, `thermaguard-XXXX-...`). Ese PDF no está en GitHub ni en el zip.
4. El zip **`thermaguard_servidor.zip`** con el código (no trae ningún `.env`).

Bien si: tienes los cuatro antes de sentarte en el servidor.

---

## Paso 1. Instalar Python (si no está)

Revisa primero:

```powershell
py --version
```

Bien si: sale `Python 3.9` o mayor (por ejemplo `Python 3.12.7`). Si sale eso, salta al paso 2.

Si dice que `py` no se reconoce, prueba:

```powershell
python --version
```

Si da 3.9 o mayor, también sirve. Si abre la Microsoft Store o no se reconoce, instálalo:

1. En el navegador del servidor abre https://www.python.org/downloads/windows/ y descarga el instalador de **Windows (64-bit)** de la versión 3.12.
2. Ábrelo. En la primera pantalla **marca "Add python.exe to PATH"** (abajo).
3. Si no eres administrador, **desmarca** "Use admin privileges when installing py.exe". Clic en **Install Now** (se instala solo para tu usuario, sin administrador).
4. Al terminar, **cierra PowerShell y ábrelo de nuevo** (si no, no encuentra Python) y repite:

```powershell
py --version
```

Bien si: `Python 3.12.x`.

---

## Paso 2. Copiar el zip y extraerlo en `C:\cadena_frio_iot`

1. En tu computadora, copia `thermaguard_servidor.zip` (Ctrl+C en el Explorador).
2. En la ventana del Escritorio remoto, abre el Explorador, entra al **Escritorio** del servidor y pega (Ctrl+V). El portapapeles de Escritorio remoto copia archivos.
   - Si pegar no funciona: en la app de Escritorio remoto, antes de conectarte, ve a **Mostrar opciones > Recursos locales > Más... > Unidades** y marca tu disco. En el servidor aparece en el Explorador como "C en TU-PC"; copia el zip de ahí al Escritorio.
3. En PowerShell:

```powershell
cd $HOME\Desktop
```

```powershell
dir thermaguard_servidor.zip
```

Bien si: aparece el archivo con su tamaño. (Si tu Escritorio está en OneDrive, usa `cd $HOME\OneDrive\Desktop` o `cd $HOME\OneDrive\Escritorio`.)

```powershell
Expand-Archive thermaguard_servidor.zip C:\cadena_frio_iot
```

Bien si: no imprime nada (o una barra de progreso) y vuelve el `PS ...>`.

```powershell
cd C:\cadena_frio_iot
```

```powershell
dir
```

Bien si: se ven **directamente** las carpetas `api`, `suscriptor`, `sql`, `pruebas`, `firmware` y los archivos `README.md`, `DESPLIEGUE_SERVIDOR.md`, `instalar_servicios_windows.cmd`. El zip no trae una carpeta raíz, así que **no** debe haber un `C:\cadena_frio_iot\cadena_frio_iot`.

Si no:
- `Access denied` al crear `C:\cadena_frio_iot`: usa tu carpeta personal: `Expand-Archive thermaguard_servidor.zip $HOME\cadena_frio_iot` y en toda la guía cambia `C:\cadena_frio_iot` por `$HOME\cadena_frio_iot`.
- Ya existe `C:\cadena_frio_iot` de antes: no lo sobrescribas aquí; usa el paso 11 (actualizar).

---

## Paso 3. Crear `api\.env` y `suscriptor\.env`

Son los archivos con los secretos. No están en el zip ni en GitHub. Todo en `C:\cadena_frio_iot`:

```powershell
copy api\.env.example api\.env
```

```powershell
copy suscriptor\.env.example suscriptor\.env
```

Bien si: no imprime nada.

```powershell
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
EN_LINEA_SEG=120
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
MQTT_CLIENT_ID=<CLIENT_ID_SUSCRIPTOR>
TOPIC_PREFIX=<TOPIC_PREFIX>
API_URL=http://localhost:8000
API_KEY=<API_KEY>
```

Reglas:
- Sin espacios alrededor del `=` y sin comillas.
- `API_KEY` tiene que ser **idéntica** en los dos archivos.
- `<TOPIC_PREFIX>` y `<CLIENT_ID_SUSCRIPTOR>` se copian tal cual del contrato v3. `TOPIC_PREFIX` no lleva `/` al final.
- `MQTT_USER` y `MQTT_PASSWORD` se quedan vacíos (el broker es público).
- `EN_LINEA_SEG` es opcional (segundos sin mensajes para que el dashboard marque un nodo como fuera de línea).

**Cuidado con el Bloc de notas:** si usas "Guardar como", en "Tipo" elige **"Todos los archivos (\*.\*)"**; si no, el archivo queda como `.env.txt` y el programa no lo encuentra. Revisa:

```powershell
dir -Force api\.env, suscriptor\.env
```

Bien si: salen los dos archivos con nombre `.env`.
Si dice que no encuentra alguno, busca el `.txt`:

```powershell
dir -Force api, suscriptor -Filter *.txt
```

Si aparece `.env.txt`, renómbralo (cambia `api` por `suscriptor` si es ese):

```powershell
Rename-Item api\.env.txt .env
```

---

## Paso 4. Verificar MySQL (solo lectura)

Este comando solo **lee**. Te pide la contraseña: escribe `<CONTRASENA_MYSQL>` (no se ve al escribir).

El cliente `mysql.exe` normalmente no está en el PATH. Busca la versión instalada:

```powershell
dir "C:\Program Files\MySQL"
```

Bien si: sale una carpeta como `MySQL Server 8.0` (o `8.4`). Entra a su `bin`, cambiando `8.0` por lo que te salió:

```powershell
cd "C:\Program Files\MySQL\MySQL Server 8.0\bin"
```

```powershell
.\mysql.exe -u mcu -p iot -e "SELECT COUNT(*) FROM nodos;"
```

Bien si: sale una tablita con `COUNT(*)` = **5**.

```powershell
.\mysql.exe -u mcu -p iot -e "SELECT COUNT(*) FROM sensor_variable WHERE id_sensor IN (2,5,6);"
```

Bien si: `0`. Eso quiere decir que la base ya tiene el catálogo del contrato v3. Si sale un número mayor que 0, la base tiene el catálogo viejo y el admin tiene que correr `03_catalogo_v3.sql` (paso 6).

```powershell
cd C:\cadena_frio_iot
```

Si no:
- `Table 'iot.nodos' doesn't exist`: el admin de MySQL todavía no corrió `01_esquema.sql` y `02_seed.sql` (paso 6).
- `Access denied for user 'mcu'@'localhost'`: contraseña mal, o `mcu` no entra por `localhost`. Repite agregando `-h 127.0.0.1` después de `.\mysql.exe`. Si así sí entra, pon `DB_HOST=127.0.0.1` en `api\.env`.
- `Unknown database 'iot'`: la base tiene otro nombre; pregúntale a Diego.
- No existe `C:\Program Files\MySQL`: si es MariaDB, la ruta es parecida a `C:\Program Files\MariaDB 10.11\bin`. Si no hay cliente, salta este paso; la API se prueba en el paso 7 con `/api/health`.

---

## Paso 5. Probar la salida al broker MQTT

```powershell
Test-NetConnection broker.hivemq.com -Port 1883
```

Bien si: al final dice `TcpTestSucceeded : True`.

Si dice `False`: la red del Tec bloquea el puerto 1883 hacia internet. Sin eso el suscriptor no recibe nada. Avísale a Diego y pide al área de TI que permita la salida TCP a `broker.hivemq.com:1883`.

---

## Paso 6. Lo que corre el admin de MySQL

Esto lo hace **el administrador de MySQL** (el usuario `mcu` no tiene permisos para crear tablas ni cambiar el catálogo). Pásale estas instrucciones.

- **Base nueva** (no hay tablas): corre `01_esquema.sql` y `02_seed.sql`. `02` ya trae el catálogo del contrato v3.
- **La base ya existía** (el paso 4 dio 5 nodos, pero el segundo conteo no dio 0): corre **solo** `03_catalogo_v3.sql`. No borra mediciones y se puede correr dos veces.

En PowerShell el `<` no sirve para pasarle un archivo a mysql; se usa `source`. En la carpeta `bin` de MySQL (paso 4), cambiando `<ADMIN>` por el usuario administrador:

```powershell
.\mysql.exe --default-character-set=utf8mb4 -u <ADMIN> -p iot -e "source C:/cadena_frio_iot/sql/01_esquema.sql"
```

```powershell
.\mysql.exe --default-character-set=utf8mb4 -u <ADMIN> -p iot -e "source C:/cadena_frio_iot/sql/02_seed.sql"
```

```powershell
.\mysql.exe --default-character-set=utf8mb4 -u <ADMIN> -p iot -e "source C:/cadena_frio_iot/sql/03_catalogo_v3.sql"
```

(La ruta va con `/`, no con `\`.) Bien si: al final de `03` salen tres resultados: una tabla de **15 filas** (nodo, variable, sensor), ninguna fila en la segunda consulta, y los sensores 2, 5 y 6 con "(retirado 2026-11-28)".

**Después de correr `03`, reinicia la API** (Ctrl+C en su ventana y otra vez `.\api\iniciar_api.cmd consola`, paso 7). Si no se reinicia, la `temp` del nodo 2 sigue saliendo en `ignoradas`.

---

## Paso 7. Arrancar la API y el suscriptor (camino principal, sin administrador)

Se abren **dos ventanas de PowerShell** que se quedan abiertas: una para la API y otra para el suscriptor.

**Ventana 1, la API:**

```powershell
cd C:\cadena_frio_iot
```

```powershell
.\api\iniciar_api.cmd consola
```

La primera vez crea `api\.venv` e instala dependencias (unos minutos, necesita internet). Bien si al final se ve:

```
... arrancando API: base iot en localhost:3306, ENVIO_ID=ENV-PRUEBAS
... Uvicorn running on http://127.0.0.1:8000 (Press CTRL+C to quit)
```

**Ventana 2, el suscriptor** (abre otra ventana de PowerShell):

```powershell
cd C:\cadena_frio_iot
```

```powershell
.\suscriptor\iniciar_suscriptor.cmd consola
```

Bien si se ve `conectado al broker broker.hivemq.com:1883 rc=Success` y `suscrito a <TOPIC_PREFIX>/# ...`.

**Revisar la API** desde una **tercera ventana** (esta sí se puede cerrar después):

```powershell
curl.exe http://127.0.0.1:8000/api/health
```

Bien si responde algo como (en una sola línea):

```
{"status":"ok","db":"ok","envio_activo":{"id_envio":2,"codigo":"ENV-PRUEBAS","estado":"en_transito"},"catalogo":{"cargado":true,"nodos":5,"variables":9,"sensores":15,"detalle":null},"hora_utc":"2026-11-28T18:00:00.000Z"}
```

Lo importante: `"db":"ok"`, `"codigo":"ENV-PRUEBAS"` y `"sensores":15` (catálogo v3).
- `"db":"error"`: la API no entra a MySQL. Revisa `DB_PASSWORD` y prueba `DB_HOST=127.0.0.1` en `api\.env`; luego Ctrl+C en la ventana 1 y vuelve a arrancarla.
- `"envio_activo":null`: falta el seed (paso 6) o `ENVIO_ID` está mal escrito. `catalogo.detalle` dice qué falta.
- `"sensores":13` (o distinto de 15): la base tiene el catálogo viejo; paso 6 (`03`) y reiniciar la API.
- `Failed to connect`: la API no arrancó; mira el error en la ventana 1.

**Detenerlos:** **Ctrl+C** en cada ventana. Si pregunta `¿Desea terminar el trabajo por lotes (S/N)?` (o `Terminate batch job (Y/N)?`), escribe `S` (o `Y`) y Enter.

**Dejarlos corriendo al irte:**

1. Deja **abiertas** las ventanas 1 y 2. No hagas clic dentro de ellas: en la consola de Windows, seleccionar texto **pausa** el programa (el título dice "Seleccionar"). Si pasa, presiona **Esc**.
2. **Desconecta** el Escritorio remoto: cierra la ventana del Escritorio remoto con la X, o menú Inicio > tu usuario > **Desconectar**. **No** uses "Cerrar sesión": eso cierra las ventanas y detiene todo.

**Revisar que siguen vivos** (al volver a conectarte, en una ventana nueva, en `C:\cadena_frio_iot`):

```powershell
curl.exe http://127.0.0.1:8000/api/health
```

Bien si: `"db":"ok"`.

```powershell
Get-Content suscriptor\suscriptor.log -Tail 10
```

Bien si: hay líneas recientes (hora UTC) con `200 {"insertadas":...}` cuando los nodos están publicando. Para verlo en vivo: `Get-Content suscriptor\suscriptor.log -Tail 20 -Wait` (Ctrl+C solo cierra la vista, no detiene nada).

Limitaciones: si el servidor se reinicia, o si el Tec cierra las sesiones desconectadas después de un tiempo, se detienen y hay que repetir este paso. Si eso pasa seguido, usa la opción del paso 8.

---

## Paso 8. Opción secundaria: tareas programadas (requiere administrador)

Solo si tienes una cuenta de administrador. Las tareas arrancan solas al prender el servidor, aunque nadie inicie sesión, y se reinician si se caen.

Antes: el paso 7 se hizo una vez (crea los `.venv`) y **las dos ventanas del paso 7 están detenidas** (Ctrl+C). Si quedan corriendo, el puerto 8000 queda ocupado y dos suscriptores con el mismo client_id se desconectan entre sí.

1. Menú Inicio, escribe `PowerShell`, **clic derecho > Ejecutar como administrador**.
2. En esa ventana:

```powershell
cd C:\cadena_frio_iot
```

```powershell
.\instalar_servicios_windows.cmd
```

Bien si: sale dos veces `CORRECTO: se creó correctamente la tarea programada...` (o `SUCCESS: ...`), luego los `schtasks /run` y `Listo.`
- `ERROR: esta consola no es de administrador`: no abriste PowerShell como administrador.
- `ERROR: falta crear los entornos virtuales`: haz primero el paso 7.

Ver que están vivos (PowerShell normal):

```powershell
schtasks /query /tn CadenaFrio_API
```

Bien si: dice `En ejecución` (o `Running`). Lo mismo con `CadenaFrio_Suscriptor`. La salida de la API va a `api\api_salida.log` (`Get-Content api\api_salida.log -Tail 20`).

Detener (PowerShell de administrador, en `C:\cadena_frio_iot`):

```powershell
.\detener_servicios_windows.cmd
```

Volver a arrancar:

```powershell
schtasks /run /tn CadenaFrio_API
```

```powershell
schtasks /run /tn CadenaFrio_Suscriptor
```

Quitar las tareas para que ya no arranquen con Windows:

```powershell
.\detener_servicios_windows.cmd borrar
```

---

## Paso 9. Correr las pruebas

Requisitos: API y suscriptor corriendo (paso 7) y `ENVIO_ID=ENV-PRUEBAS` en `api\.env`. Todo en `C:\cadena_frio_iot`, en una ventana aparte. `-ExecutionPolicy Bypass` deja correr el `.ps1` sin cambiar nada de Windows ni ser administrador.

### 9.1 Pruebas de la API

```powershell
powershell -ExecutionPolicy Bypass -File pruebas\correr_pruebas.ps1
```

Bien si: cada revisión sale `[PASA]` y al final del resumen dice `FALLAN: 0`. Lo que compara cada prueba está en la sección **11.2** del `README.md` (incluye los GET del dashboard y que `/api/mediciones` venga en orden ascendente).
- La salida queda guardada en **`pruebas\resultados_<fecha UTC>.txt`** (un archivo nuevo por corrida): esa es la evidencia.
- `AVISO: no encuentro mysql.exe`: las revisiones con SELECT salen como `OMITIDA` (no es falla).
- `ALTO: ENVIO_ID debe ser ENV-PRUEBAS`: corrige `api\.env` y reinicia la API.
- `ALTO: la API no responde`: la API no está corriendo (paso 7).
- Si lo corres por segunda vez, sale un `AVISO` de corrida anterior y ajusta lo esperado; es normal.

### 9.2 Mensajes por el broker (todos los tipos del contrato v3)

```powershell
powershell -ExecutionPolicy Bypass -File pruebas\publicar_prueba.ps1 -Escenario todo
```

Publica, como si fuera los nodos, telemetría de los nodos 1 a 4, un bloque en lista JSON y otro en NDJSON, los 6 tipos de alarma, 4 estados y la prueba 4, y luego revisa por la API que todo llegó. Bien si termina con `RESULTADO: OK, las N cosas esperadas estan en la API.`
- Este script no crea `resultados_*.txt`. Para guardar la evidencia, agrega al final del comando `| Tee-Object pruebas\resultados_publicar.txt`.
- `RESULTADO: FALTAN ...`: revisa la ventana del suscriptor y `suscriptor\suscriptor.log`.
- `ERROR: no encuentro el python del venv del suscriptor`: haz el paso 7 primero.
- Para repetirlo, agrega `-SeqBase 900400` (y luego 900500…): el mismo seq con otra hora cuenta como conflicto.

### 9.3 Prueba 4 (nodo simulado, publicado dos veces)

```powershell
powershell -ExecutionPolicy Bypass -File pruebas\prueba4_mqtt.ps1 -SeqBase 900300
```

(`-SeqBase 900300` porque el escenario `todo` de 9.2 ya usó 900200.) Bien si: muestra las dos líneas de `suscriptor.log` (la segunda con `"repetidas":6` e `"insertadas":0`) y termina con `PRUEBA 4: PASA`. Tampoco crea `resultados_*.txt`; agrega `| Tee-Object pruebas\resultados_prueba4.txt` para guardarla.

---

## Paso 10. Pasar al envío real (ENV-2026-001)

Cuando **todas** las pruebas estén bien:

```powershell
notepad api\.env
```

Cambia la línea a `ENVIO_ID=ENV-2026-001` y guarda (Ctrl+S). Reinicia la API: **Ctrl+C** en la ventana 1 y otra vez:

```powershell
.\api\iniciar_api.cmd consola
```

(Con tareas programadas: `.\detener_servicios_windows.cmd` como administrador y los dos `schtasks /run`.)

```powershell
curl.exe http://127.0.0.1:8000/api/health
```

Bien si: muestra `"codigo":"ENV-2026-001"`. Desde aquí la evidencia viene del nodo real (README, sección 11.5). `correr_pruebas.ps1` ya no corre con este envío; es a propósito.

---

## Paso 11. Actualizar con un zip nuevo sin perder los `.env`

Cuando Diego te pase un `thermaguard_servidor.zip` nuevo, cópialo al Escritorio del servidor como en el paso 2. Luego, en PowerShell:

**1. Respaldar los `.env`** (con nombres distintos, porque los dos se llaman `.env`):

```powershell
cd C:\cadena_frio_iot
```

```powershell
New-Item -ItemType Directory C:\respaldo_env -Force
```

```powershell
Copy-Item api\.env C:\respaldo_env\api.env
```

```powershell
Copy-Item suscriptor\.env C:\respaldo_env\suscriptor.env
```

Bien si: `dir C:\respaldo_env` muestra `api.env` y `suscriptor.env`.

**2. Detener los dos programas:** **Ctrl+C** en la ventana de la API y en la del suscriptor (contesta `S`). Si usas tareas programadas, `.\detener_servicios_windows.cmd` como administrador.

**3. Extraer el zip nuevo en una carpeta aparte:**

```powershell
Remove-Item C:\temp\tg_nuevo -Recurse -Force -ErrorAction SilentlyContinue
```

```powershell
Expand-Archive $HOME\Desktop\thermaguard_servidor.zip C:\temp\tg_nuevo
```

Bien si: `dir C:\temp\tg_nuevo` muestra `api`, `suscriptor`, `sql`, etc. directamente.

**4. Ver si cambiaron las dependencias** (antes de copiar):

```powershell
Compare-Object (Get-Content C:\temp\tg_nuevo\api\requirements.txt) (Get-Content api\requirements.txt)
```

```powershell
Compare-Object (Get-Content C:\temp\tg_nuevo\suscriptor\requirements.txt) (Get-Content suscriptor\requirements.txt)
```

Bien si: no imprime nada (no cambiaron). Si imprime líneas, anota cuál cambió para el punto 6.

**5. Copiar encima con robocopy:**

```powershell
robocopy C:\temp\tg_nuevo C:\cadena_frio_iot /E /XF .env *.log /XD .venv
```

- `robocopy` sin `/MIR` ni `/PURGE` **no borra nada** de `C:\cadena_frio_iot`: solo agrega y reemplaza lo que viene en el zip. Además `/XF .env *.log` y `/XD .venv` le dicen que no toque los `.env`, los logs ni los entornos virtuales. Los `pruebas\resultados_*.txt` también se quedan.
- Al final imprime una tabla con `Copiados` / `Copied`. robocopy devuelve **código 1 cuando sí copió** (0 = no había nada nuevo); no es un error. Solo un código de 8 o más es falla. Para verlo: `$LASTEXITCODE`.

**6. Si cambió algún `requirements.txt`** (punto 4), borra la marca para que se reinstalen las dependencias al arrancar:

```powershell
Remove-Item api\.venv\instalado.ok
```

```powershell
Remove-Item suscriptor\.venv\instalado.ok
```

(Solo el del componente que cambió.)

**7. Volver a arrancar:** las dos ventanas del paso 7 (`.\api\iniciar_api.cmd consola` y `.\suscriptor\iniciar_suscriptor.cmd consola`), o los dos `schtasks /run` si usas tareas.

**8. Comprobar:**

```powershell
curl.exe http://127.0.0.1:8000/api/health
```

Bien si: `"db":"ok"` y el `codigo` de envío que tenías. Si algo salió mal con un `.env`, recupéralo: `Copy-Item C:\respaldo_env\api.env api\.env` (igual con el del suscriptor).

**Primera actualización al contrato v3:** si la base ya existía, el admin corre `03_catalogo_v3.sql` (paso 6) y luego se reinicia la API. Después corre las pruebas del paso 9 con `ENVIO_ID=ENV-PRUEBAS`, y al terminar vuelve a `ENV-2026-001` y reinicia la API (paso 10).

---

## Paso 12. Problemas comunes

**El puerto 8000 está ocupado** (`address already in use` o `[WinError 10048]`). Casi siempre es una API anterior que sigue viva (otra ventana, o una tarea programada).

```powershell
netstat -ano | findstr :8000
```

El número de la última columna es el PID. Revisa qué es (cambia `1234`):

```powershell
tasklist /fi "PID eq 1234"
```

Si es `python.exe`, ciérralo con Ctrl+C en su ventana, o:

```powershell
Stop-Process -Id 1234
```

(Si lo arrancó una tarea programada, usa `.\detener_servicios_windows.cmd` como administrador.)

**PowerShell no deja ejecutar scripts** (`la ejecución de scripts está deshabilitada en este sistema`). Pasa con los `.ps1`. Córrelos siempre como `powershell -ExecutionPolicy Bypass -File pruebas\....ps1`. Los `.cmd` no tienen ese bloqueo; si dice que `iniciar_api.cmd` "no se reconoce", te faltó el `.\` al inicio o no estás en `C:\cadena_frio_iot`. Si Windows marca los archivos como "descargados de internet", desbloquéalos una vez: `Get-ChildItem C:\cadena_frio_iot -Recurse | Unblock-File`.

**401 en `suscriptor.log`** (`ERROR | ... API_KEY incorrecta, revisar .env (HTTP 401)`). `API_KEY` no es igual en `api\.env` y `suscriptor\.env` (revisa espacios y comillas). Corrígela y reinicia los dos. No se pierden mensajes: el suscriptor reintenta y el broker los reentrega.

**`python` abre la Microsoft Store.** Es un atajo falso de Windows. Usa `py`, o instala Python como en el paso 1. Para quitar el atajo: Configuración > Aplicaciones > Configuración avanzada de aplicaciones > **Alias de ejecución de aplicaciones** > apaga `python.exe` y `python3.exe`. Los `.cmd` prueban `py` primero.

**`mcu` no conecta por `localhost`** (`Access denied` o `"db":"error"` en health). Pon `DB_HOST=127.0.0.1` en `api\.env` y reinicia la API. Para probar a mano: `.\mysql.exe -h 127.0.0.1 -u mcu -p iot -e "SELECT COUNT(*) FROM nodos;"` (en la carpeta `bin` de MySQL).

**Catálogo viejo: la `temp` del nodo 2 sale en `ignoradas`** (en `suscriptor.log` o en las pruebas), o `/api/health` no dice `"sensores":15`. La base tiene la distribución anterior. El admin corre `03_catalogo_v3.sql` (paso 6) y **reinicias la API**.

**El suscriptor se conecta y desconecta en bucle.** Hay dos suscriptores con el mismo client_id (por ejemplo una ventana del paso 7 y la tarea programada a la vez). Deja solo uno.

**La ventana dejó de mostrar líneas nuevas.** Si el título dice "Seleccionar", hiciste clic dentro y la consola se pausó: presiona **Esc**.

**Con tareas programadas: está "En ejecución" pero health no responde.** Mira el final de `api\api_salida.log` (`Get-Content api\api_salida.log -Tail 30`). Ahí sale el error real (falta `.env`, contraseña de MySQL, puerto ocupado).

Más problemas y su explicación: sección 12 del `README.md`.

---

## Linux (opcional)

Solo si algún día se despliega en Linux. Mismo zip (`unzip -d ~/cadena_frio_iot thermaguard_servidor.zip`), mismos `.env` (`cp` + `nano` + `chmod 600`) y los mismos `.sql`. Necesita `python3` y `python3-venv`.

Dejarlos corriendo con systemd (pide sudo):

```bash
bash instalar_servicios_linux.sh
```

O sin sudo, en segundo plano (`estado` y `detener` para revisarlos o pararlos):

```bash
bash iniciar_en_segundo_plano.sh
```

Pruebas:

```bash
bash pruebas/correr_pruebas.sh
```

```bash
bash pruebas/prueba4_mqtt.sh
```

(`prueba4_mqtt.sh` usa `mosquitto_pub`; también se puede usar `suscriptor/.venv/bin/python pruebas/publicar_prueba.py --escenario todo --verificar`.) Para actualizar: detener, copiar el zip nuevo encima sin tocar los `.env` (`rsync -a --exclude .env --exclude .venv --exclude '*.log' nuevo/ ~/cadena_frio_iot/`) y volver a arrancar.

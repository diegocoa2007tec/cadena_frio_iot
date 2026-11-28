@echo off
rem ====================================================================
rem iniciar_api.cmd  (Windows) Corre la API en http://127.0.0.1:8000
rem
rem   .\api\iniciar_api.cmd            una vez, salida a api\api_salida.log
rem   .\api\iniciar_api.cmd consola    una vez, salida en esta ventana
rem   .\api\iniciar_api.cmd servicio   la usa la tarea programada: salida
rem                                    al log y se reinicia si se cae
rem
rem Si no existe api\.venv lo crea (py -3, o python) e instala
rem requirements.txt. No arranca si falta api\.env.
rem Ctrl+C la detiene (contesta S o Y a "Terminate batch job").
rem ====================================================================
setlocal
cd /d "%~dp0"
set "AQUI=%CD%"
set "LOG=%AQUI%\api_salida.log"
set "PYTHONUNBUFFERED=1"
set "PYTHONIOENCODING=utf-8"

if /i "%~1"=="consola" goto consola
if /i "%~1"=="servicio" goto servicio

echo La salida de la API va a "%LOG%"
echo Para verla en otra ventana de PowerShell:  Get-Content "%LOG%" -Tail 20 -Wait
echo Preparando; la primera vez tarda unos minutos porque instala dependencias.
echo Ctrl+C para detenerla.
call :preparar >>"%LOG%" 2>&1
if errorlevel 1 goto fallo_preparar
call :correr >>"%LOG%" 2>&1
exit /b %errorlevel%

:consola
call :preparar
if errorlevel 1 exit /b 1
call :correr
exit /b %errorlevel%

:servicio
call :preparar >>"%LOG%" 2>&1
if errorlevel 1 goto esperar
call :correr >>"%LOG%" 2>&1
>>"%LOG%" echo [%date% %time%] la API termino con codigo %errorlevel%; se reinicia en 10 s
:esperar
ping -n 11 127.0.0.1 >nul
goto servicio

:fallo_preparar
echo ERROR: no se pudo preparar la API. Ultimas lineas de "%LOG%":
powershell -NoProfile -Command "Get-Content -LiteralPath $env:LOG -Tail 15"
exit /b 1

rem ---------------------------------------------------------- subrutinas
:preparar
if exist ".venv\Scripts\python.exe" goto venv_listo
call :crear_venv
if errorlevel 1 exit /b 1
:venv_listo
if exist ".venv\instalado.ok" goto deps_listas
echo [%date% %time%] Instalando dependencias de requirements.txt ...
".venv\Scripts\python.exe" -m pip install --disable-pip-version-check -r requirements.txt
if errorlevel 1 goto fallo_pip
echo ok>".venv\instalado.ok"
:deps_listas
if exist ".env" exit /b 0
echo [%date% %time%] ERROR: falta "%AQUI%\.env". Copia .env.example a .env y llena los valores.
exit /b 1

:fallo_pip
echo [%date% %time%] ERROR: fallo pip install. Revisa la conexion a internet y vuelve a correr.
exit /b 1

:crear_venv
echo [%date% %time%] Creando entorno virtual en "%AQUI%\.venv" ...
where py >nul 2>nul
if errorlevel 1 goto sin_py
py -3 -m venv .venv
if not errorlevel 1 goto revisar_version
:sin_py
python -c "import sys" >nul 2>nul
if errorlevel 1 goto sin_python
python -m venv .venv
if errorlevel 1 goto sin_python
:revisar_version
".venv\Scripts\python.exe" -c "import sys; sys.exit(0 if sys.version_info >= (3, 9) else 1)"
if errorlevel 1 goto version_vieja
exit /b 0

:sin_python
echo [%date% %time%] ERROR: no encuentro Python 3. Instala Python 3.9 o mayor: winget install Python.Python.3.12
exit /b 1

:version_vieja
echo [%date% %time%] ERROR: se necesita Python 3.9 o mayor. Borra la carpeta .venv, instala uno nuevo y vuelve a correr.
exit /b 1

:correr
echo [%date% %time%] Iniciando API en http://127.0.0.1:8000  docs: http://127.0.0.1:8000/docs
".venv\Scripts\python.exe" -m uvicorn app.main:app --app-dir "%AQUI%" --host 127.0.0.1 --port 8000
exit /b %errorlevel%

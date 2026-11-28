@echo off
rem ====================================================================
rem instalar_servicios_windows.cmd
rem Crea dos tareas programadas que arrancan con Windows (aunque nadie
rem inicie sesion) y las lanza ya:
rem   CadenaFrio_API          -> api\iniciar_api.cmd servicio
rem   CadenaFrio_Suscriptor   -> suscriptor\iniciar_suscriptor.cmd servicio
rem Corren como SYSTEM; si el proceso se cae, el .cmd lo reinicia en 10 s.
rem
rem Requiere una consola de ADMINISTRADOR (clic derecho en PowerShell o
rem en Simbolo del sistema > Ejecutar como administrador).
rem Antes: api\.env y suscriptor\.env creados, y haber corrido una vez
rem cada ayudante con "consola" para crear los .venv.
rem Para quitarlas: detener_servicios_windows.cmd borrar
rem ====================================================================
setlocal
set "RAIZ=%~dp0"

net session >nul 2>&1
if errorlevel 1 goto no_admin

if not exist "%RAIZ%api\.env" goto falta_env
if not exist "%RAIZ%suscriptor\.env" goto falta_env
if not exist "%RAIZ%api\.venv\instalado.ok" goto falta_venv
if not exist "%RAIZ%suscriptor\.venv\instalado.ok" goto falta_venv

echo Creando tarea CadenaFrio_API ...
schtasks /create /f /tn "CadenaFrio_API" /sc onstart /delay 0000:30 /ru SYSTEM /rl highest /tr "\"%RAIZ%api\iniciar_api.cmd\" servicio"
if errorlevel 1 goto fallo
echo Creando tarea CadenaFrio_Suscriptor ...
schtasks /create /f /tn "CadenaFrio_Suscriptor" /sc onstart /delay 0001:00 /ru SYSTEM /rl highest /tr "\"%RAIZ%suscriptor\iniciar_suscriptor.cmd\" servicio"
if errorlevel 1 goto fallo

rem Por defecto Windows mata una tarea a las 72 horas y no la arranca con
rem bateria; se quita ese limite. Si esto falla, las tareas siguen sirviendo.
powershell -NoProfile -Command "try { $s = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries; foreach ($t in 'CadenaFrio_API','CadenaFrio_Suscriptor') { Set-ScheduledTask -TaskName $t -Settings $s -ErrorAction Stop | Out-Null } } catch { Write-Host $_; exit 1 }"
if errorlevel 1 echo AVISO: no se pudo quitar el limite de 72 horas; cada 2 dias corre detener_servicios_windows.cmd y luego schtasks /run para cada tarea.

echo Arrancando las tareas ...
schtasks /run /tn "CadenaFrio_API"
schtasks /run /tn "CadenaFrio_Suscriptor"
echo.
echo Listo. En unos 10 segundos prueba:  curl.exe http://127.0.0.1:8000/api/health
echo Logs: "%RAIZ%api\api_salida.log" y "%RAIZ%suscriptor\suscriptor.log"
echo Estado:  schtasks /query /tn CadenaFrio_API
exit /b 0

:no_admin
echo ERROR: esta consola no es de administrador.
echo Cierra esta ventana, abre PowerShell con clic derecho ^> Ejecutar como administrador,
echo entra a la carpeta del proyecto y vuelve a correr este archivo.
exit /b 1

:falta_env
echo ERROR: falta api\.env o suscriptor\.env. Ver paso 3 de DESPLIEGUE_SERVIDOR.md.
exit /b 1

:falta_venv
echo ERROR: falta crear los entornos virtuales. Corre una vez, en ventanas normales:
echo   .\api\iniciar_api.cmd consola
echo   .\suscriptor\iniciar_suscriptor.cmd consola
echo y cuando arranquen detenlos con Ctrl+C. Ver paso 7 de DESPLIEGUE_SERVIDOR.md.
exit /b 1

:fallo
echo ERROR: schtasks no pudo crear la tarea. Revisa el mensaje de arriba.
exit /b 1

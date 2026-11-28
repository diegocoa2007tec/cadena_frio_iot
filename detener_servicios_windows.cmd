@echo off
rem ====================================================================
rem detener_servicios_windows.cmd
rem   detener_servicios_windows.cmd          detiene API y suscriptor
rem   detener_servicios_windows.cmd borrar   ademas borra las tareas
rem                                          (ya no arrancan con Windows)
rem Para volver a arrancarlos sin reiniciar Windows:
rem   schtasks /run /tn CadenaFrio_API
rem   schtasks /run /tn CadenaFrio_Suscriptor
rem
rem Requiere consola de ADMINISTRADOR.
rem Solo mata procesos cuya linea de comandos incluye la carpeta de ESTE
rem proyecto (los .cmd de arranque y sus python); otros python no se tocan.
rem ====================================================================
setlocal
set "CF_RAIZ=%~dp0"

net session >nul 2>&1
if errorlevel 1 goto no_admin

echo Terminando las tareas programadas ...
schtasks /end /tn "CadenaFrio_API" 2>nul
schtasks /end /tn "CadenaFrio_Suscriptor" 2>nul

echo Buscando procesos del proyecto en "%CF_RAIZ%" ...
powershell -NoProfile -Command "$r = $env:CF_RAIZ.TrimEnd('\').ToLower(); $n = 0; Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -and $_.CommandLine.ToLower().Contains($r) -and ((($_.Name -eq 'cmd.exe') -and ($_.CommandLine -match 'iniciar_(api|suscriptor)\.cmd')) -or (($_.Name -like 'python*.exe') -and ($_.CommandLine -match 'app\.main:app|suscriptor\.py'))) } | Sort-Object { $_.Name -ne 'cmd.exe' } | ForEach-Object { Write-Host ('  deteniendo PID ' + $_.ProcessId + ': ' + $_.CommandLine); taskkill.exe /f /t /pid $_.ProcessId 2>$null | Out-Null; $n++ }; Write-Host ('  procesos detenidos: ' + $n)"

if /i not "%~1"=="borrar" goto fin
echo Borrando las tareas programadas ...
schtasks /delete /f /tn "CadenaFrio_API"
schtasks /delete /f /tn "CadenaFrio_Suscriptor"

:fin
echo.
echo Listo. Comprueba que la API ya no responde:  curl.exe http://127.0.0.1:8000/api/health
echo Si todavia responde, revisa en el Administrador de tareas los procesos python.exe
echo cuya Linea de comandos diga app.main:app o suscriptor.py, y finalizalos a mano.
exit /b 0

:no_admin
echo ERROR: esta consola no es de administrador.
echo Abre PowerShell con clic derecho ^> Ejecutar como administrador y vuelve a correrlo.
echo Si los arrancaste a mano en ventanas, basta con Ctrl+C en cada ventana.
exit /b 1

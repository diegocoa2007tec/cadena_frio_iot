# =====================================================================
# publicar_prueba.ps1  Envoltorio de pruebas\publicar_prueba.py (Windows PowerShell 5.1)
#
# Publica mensajes de prueba con el formato del contrato v3 (QoS 1, sin retain)
# al broker de suscriptor\.env, como si fueran los nodos, y SIEMPRE verifica
# despues por la API (--verificar) que el suscriptor los guardo.
#
# Como se corre (desde C:\cadena_frio_iot, con la API y el suscriptor corriendo):
#   powershell -ExecutionPolicy Bypass -File pruebas\publicar_prueba.ps1 -Escenario todo
#   powershell -ExecutionPolicy Bypass -File pruebas\publicar_prueba.ps1 -Escenario alarmas -SeqBase 900300
#
# Escenarios: telemetria, bloque, alarmas, estados, prueba4, todo (por defecto).
# -SeqBase: primer seq/aseq (900200 por defecto). Si se repite en el mismo envio,
# usa otro (900300, 900400, ...): el mismo seq con otra hora cuenta como conflicto.
# -EnvFile: otro .env en lugar de suscriptor\.env (para pruebas).
# Usa el python del venv del suscriptor (suscriptor\.venv\Scripts\python.exe),
# que ya trae paho-mqtt; si no existe, corre antes suscriptor\iniciar_suscriptor.cmd.
# Sale con 0 si todo aparecio en la API, 1 si falta algo y 2 si no pudo publicar.
# =====================================================================
param(
    [ValidateSet('telemetria', 'bloque', 'alarmas', 'estados', 'prueba4', 'todo')]
    [string]$Escenario = 'todo',
    [int]$SeqBase = 900200,
    [string]$EnvFile = ''
)

$Raiz = Split-Path -Parent $PSScriptRoot
$Script = Join-Path (Join-Path $Raiz 'pruebas') 'publicar_prueba.py'
$Venv = Join-Path (Join-Path $Raiz 'suscriptor') '.venv'
$Python = $null
foreach ($c in @((Join-Path (Join-Path $Venv 'Scripts') 'python.exe'), (Join-Path (Join-Path $Venv 'bin') 'python'))) {
    if (Test-Path -LiteralPath $c -PathType Leaf) { $Python = $c; break }
}
if ($null -eq $Python) {
    Write-Host "ERROR: no encuentro el python del venv del suscriptor en $Venv"
    Write-Host '       Corre primero suscriptor\iniciar_suscriptor.cmd (crea el venv e instala paho-mqtt).'
    exit 2
}

$argumentos = @($Script, '--escenario', $Escenario, '--seq-base', [string]$SeqBase, '--verificar')
if ($EnvFile) { $argumentos += @('--env', $EnvFile) }
& $Python @argumentos
exit $LASTEXITCODE

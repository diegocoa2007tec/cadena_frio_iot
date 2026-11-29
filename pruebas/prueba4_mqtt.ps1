# =====================================================================
# prueba4_mqtt.ps1  Prueba 4: nodo simulado -> broker -> suscriptor -> API -> base
# Equivale a pruebas/prueba4_mqtt.sh. Compatible con Windows PowerShell 5.1.
#
# Publica un bloque NDJSON de 2 lecturas del nodo 1 (QoS 1, sin retain) DOS veces
# con pruebas\publicar_prueba.py (escenario prueba4), verifica por la API que los
# seq aparecen y busca en suscriptor\suscriptor.log las lineas de esos seq:
# la segunda publicacion debe decir "repetidas" (mayor que 0).
#
# Como se corre (desde C:\cadena_frio_iot, con la API y el suscriptor corriendo):
#   powershell -ExecutionPolicy Bypass -File pruebas\prueba4_mqtt.ps1
#   powershell -ExecutionPolicy Bypass -File pruebas\prueba4_mqtt.ps1 -SeqBase 900300
#
# Los seq son SeqBase+20 y SeqBase+21 (900220 y 900221 por defecto). Si se repite
# en el mismo envio, usa otro -SeqBase.
# =====================================================================
param(
    [int]$SeqBase = 900200,
    [string]$EnvFile = ''
)

$Raiz = Split-Path -Parent $PSScriptRoot
$Envoltorio = Join-Path (Join-Path $Raiz 'pruebas') 'publicar_prueba.ps1'
$Log = Join-Path (Join-Path $Raiz 'suscriptor') 'suscriptor.log'
$S1 = $SeqBase + 20
$S2 = $SeqBase + 21

Write-Host "== Prueba 4: seq $S1 y $S2 del nodo 1, publicados dos veces"
& $Envoltorio -Escenario prueba4 -SeqBase $SeqBase -EnvFile $EnvFile
$codigo = $LASTEXITCODE
if ($null -eq $codigo) { $codigo = 1 }

Write-Host ''
$logOk = $false
if (Test-Path -LiteralPath $Log -PathType Leaf) {
    Write-Host "== Lineas de suscriptor.log para seq=$S1-$S2 (la 2a debe decir repetidas > 0 e insertadas 0):"
    $patron = 'seq=' + $S1 + '\D+' + $S2 + '\b'
    $lineas = @(Get-Content -LiteralPath $Log -Encoding UTF8 | Where-Object { $_ -match $patron })
    if ($lineas.Count -eq 0) {
        Write-Host '  (sin lineas: el suscriptor corre en otra maquina o no recibio los mensajes?)'
    } else {
        $ultimas = $lineas
        if ($lineas.Count -gt 4) { $ultimas = $lineas[($lineas.Count - 4)..($lineas.Count - 1)] }
        foreach ($l in $ultimas) { Write-Host "  $l" }
        $ultima = $lineas[$lineas.Count - 1]
        if ($lineas.Count -ge 2 -and $ultima -match '"repetidas"\s*:\s*[1-9]' -and $ultima -match '"insertadas"\s*:\s*0\b') {
            $logOk = $true
            Write-Host '  OK: la segunda publicacion salio como repetidas'
        } else {
            Write-Host '  FALLO: no hay dos lineas o la ultima no dice repetidas > 0 con insertadas 0'
        }
    }
} else {
    Write-Host "(No hay $Log en esta maquina; revisa el log en el servidor donde corre el suscriptor.)"
}

Write-Host ''
if ($codigo -eq 0 -and $logOk) {
    Write-Host 'PRUEBA 4: PASA'
    exit 0
}
Write-Host ("PRUEBA 4: FALLA (verificacion por la API: {0}; log del suscriptor: {1})" -f $(if ($codigo -eq 0) { 'OK' } else { 'FALTA' }), $(if ($logOk) { 'OK' } else { 'FALTA' }))
if ($codigo -eq 0) { $codigo = 1 }
exit $codigo

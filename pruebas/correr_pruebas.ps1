# =====================================================================
# correr_pruebas.ps1  Pruebas 1, 2, 2b, 3 y 5 de la API (servidor Windows, sin bash ni git)
# Equivale a pruebas/correr_pruebas.sh. Compatible con Windows PowerShell 5.1.
#
# Como se corre (desde C:\cadena_frio_iot, en una ventana de PowerShell):
#   powershell -ExecutionPolicy Bypass -File pruebas\correr_pruebas.ps1
#   powershell -ExecutionPolicy Bypass -File pruebas\correr_pruebas.ps1 -ApiUrl http://127.0.0.1:8000
#
# Requisitos: la API corriendo en 127.0.0.1:8000 con ENVIO_ID=ENV-PRUEBAS y
# sql/01_esquema.sql, 02_seed.sql y 03_catalogo_v3.sql ya corridos por el admin.
# Opcional: el cliente mysql.exe (PATH o C:\Program Files\MySQL\MySQL Server *\bin).
# Sin mysql.exe las revisiones con SELECT salen como OMITIDA y solo se prueba la API.
#
# En la base SOLO hace SELECT / SHOW. Todas las escrituras van por la API.
# No borra nada. Usa seq 900001..900099 del envio ENV-PRUEBAS.
# Lee api\.env sin ejecutarlo y sin imprimir la contrasena ni la API_KEY.
# La contrasena de MySQL se pasa en $env:MYSQL_PWD y se borra al terminar.
# Guarda la salida en pruebas\resultados_<fecha UTC>.txt
# =====================================================================
param(
    [string]$ApiUrl = ""
)

# ---------------------------------------------------------------------
# LLAVES ESPERADAS de los endpoints del dashboard (prueba 5).
# Si la API cambia los nombres, se ajustan SOLO aqui.
# ---------------------------------------------------------------------
$LlavesEsperadas = [ordered]@{
    '/api/nodos/estado'                            = @('envio', 'hora_utc', 'en_linea_seg', 'nodos')
    '/api/nodos/estado:nodos[0]'                   = @('nodo_id', 'nombre', 'ultimo_estado', 'ultimo_mensaje', 'segundos_desde', 'bat', 'en_linea', 'sin_comunicacion')
    '/api/series?variable=temp&intervalo=minuto'   = @('envio', 'variable', 'unidad', 'intervalo', 'desde', 'hasta', 'series')
    '/api/estados?limite=5'                        = @('envio', 'total', 'estados')
    '/api/resumen'                                 = @('envio', 'hora_utc', 'desde_24h', 'nodos_total', 'nodos_en_linea', 'temp_fuera_rango_24h', 'alarmas_24h', 'ultima_temp')
    '/api/alarmas?limite=5'                        = @('envio', 'total', 'alarmas')
    '/api/mediciones?nodo_id=1&limite=10'          = @('envio', 'total', 'mediciones')
}

$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'   # la barra de progreso de 5.1 hace lento Invoke-WebRequest
$Raiz = Split-Path -Parent $PSScriptRoot
$DirPruebas = Join-Path $Raiz 'pruebas'
$ApiEnv = Join-Path (Join-Path $Raiz 'api') '.env'
if (-not $ApiUrl) { $ApiUrl = 'http://127.0.0.1:8000' }
$ApiUrl = $ApiUrl.TrimEnd('/')
$Salida = Join-Path $DirPruebas ('resultados_' + (Get-Date).ToUniversalTime().ToString('yyyyMMddTHHmmssZ') + '.txt')

$script:Pasan = 0
$script:Fallan = 0
$script:Omitidas = 0
$script:Resumen = New-Object System.Collections.ArrayList
$script:CodigoSalida = 0
$script:Recorrida = $false
$script:Mysql = $null
$script:Db = @{}
$script:ApiKey = ''
$script:Codigo = 0
$script:Cuerpo = ''

# ------------------------------------------------------------------ utilidades
function Escribir([string]$Texto) {
    Write-Host $Texto
    Add-Content -Path $Salida -Value $Texto -Encoding UTF8
}

function Titulo([string]$Texto) {
    Escribir ''
    Escribir '=================================================================='
    Escribir $Texto
    Escribir '=================================================================='
}

function Chequeo([string]$Nombre, [string]$Esperado, [string]$Obtenido) {
    if ($Esperado -ceq $Obtenido) {
        Escribir ("  [PASA]  {0}: esperado={1} obtenido={2}" -f $Nombre, $Esperado, $Obtenido)
        $script:Pasan++
        [void]$script:Resumen.Add("PASA   $Nombre")
    } else {
        Escribir ("  [FALLA] {0}: esperado={1} obtenido={2}" -f $Nombre, $Esperado, $Obtenido)
        $script:Fallan++
        [void]$script:Resumen.Add("FALLA  $Nombre (esperado=$Esperado obtenido=$Obtenido)")
    }
}

function Omitida([string]$Nombre, [string]$Motivo) {
    Escribir ("  [OMITIDA] {0}: {1}" -f $Nombre, $Motivo)
    $script:Omitidas++
    [void]$script:Resumen.Add("OMITIDA $Nombre ($Motivo)")
}

# Lee CLAVE=valor de un .env sin ejecutarlo. La ultima aparicion gana.
function Leer-Env([string]$Ruta) {
    $datos = @{}
    foreach ($linea in [System.IO.File]::ReadAllLines($Ruta)) {
        $l = $linea.Trim()
        if ($l.Length -eq 0 -or $l.StartsWith('#')) { continue }
        $m = [regex]::Match($l, '^([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$')
        if (-not $m.Success) { continue }
        $v = $m.Groups[2].Value.Trim()
        if ($v.Length -ge 2 -and (($v.StartsWith('"') -and $v.EndsWith('"')) -or ($v.StartsWith("'") -and $v.EndsWith("'")))) {
            $v = $v.Substring(1, $v.Length - 2)
        }
        $datos[$m.Groups[1].Value] = $v
    }
    return $datos
}

function Valor-Env($Tabla, [string]$Clave, [string]$PorDefecto) {
    if ($Tabla.ContainsKey($Clave) -and $Tabla[$Clave] -ne '') { return [string]$Tabla[$Clave] }
    return $PorDefecto
}

# HTTP: deja el codigo en $script:Codigo (0 = sin conexion) y el cuerpo en $script:Cuerpo
function Http([string]$Metodo, [string]$Ruta, [string]$Archivo = '', [bool]$ConLlave = $true) {
    $p = @{ Uri = $ApiUrl + $Ruta; Method = $Metodo; UseBasicParsing = $true; TimeoutSec = 20 }
    if ($Archivo) {
        $p['Body'] = [System.IO.File]::ReadAllBytes($Archivo)
        $p['ContentType'] = 'application/json'
    }
    if ($ConLlave) { $p['Headers'] = @{ 'X-API-Key' = $script:ApiKey } }
    try {
        $r = Invoke-WebRequest @p
        $script:Codigo = [int]$r.StatusCode
        $script:Cuerpo = [System.Text.Encoding]::UTF8.GetString($r.RawContentStream.ToArray())
    } catch {
        # En 5.1 un 4xx/5xx lanza WebException con .Response; sin respuesta = sin conexion.
        $resp = $_.Exception.Response
        if ($null -ne $resp) {
            $script:Codigo = [int]$resp.StatusCode
            $texto = ''
            if ($_.ErrorDetails -and $_.ErrorDetails.Message) {
                $texto = $_.ErrorDetails.Message
            } else {
                try {
                    $lector = New-Object System.IO.StreamReader($resp.GetResponseStream(), [System.Text.Encoding]::UTF8)
                    $texto = $lector.ReadToEnd()
                    $lector.Close()
                } catch {
                    # PowerShell 7: la respuesta es HttpResponseMessage
                    try { $texto = $resp.Content.ReadAsStringAsync().Result } catch { $texto = '' }
                }
            }
            $script:Cuerpo = $texto
        } else {
            $script:Codigo = 0
            $script:Cuerpo = $_.Exception.Message
        }
    }
}

function Json-Objeto([string]$Texto) {
    try { return ($Texto | ConvertFrom-Json) } catch { return $null }
}

# Json-Valor '<texto>' 'ruta.con.puntos'  (los indices de lista son numeros)
function Json-Valor([string]$Texto, [string]$Ruta) {
    $d = Json-Objeto $Texto
    if ($null -eq $d) { return 'ERROR_JSON' }
    foreach ($parte in $Ruta.Split('.')) {
        if ($null -eq $d) { return 'null' }
        if ($d -is [System.Array]) {
            $i = 0
            if (-not [int]::TryParse($parte, [ref]$i) -or $i -ge $d.Length) { return 'null' }
            $d = $d[$i]
        } else {
            $prop = $d.PSObject.Properties[$parte]
            if ($null -eq $prop) { return 'null' }
            $d = $prop.Value
        }
    }
    if ($null -eq $d) { return 'null' }
    if ($d -is [bool]) { if ($d) { return 'True' } else { return 'False' } }
    return [string]$d
}

# Devuelve 'todas' o 'faltan: a,b'
function Revisar-Llaves($Objeto, $Llaves) {
    if ($null -eq $Objeto -or $Objeto -is [System.Array] -or $Objeto -is [string]) { return 'no es un objeto JSON' }
    $hay = @($Objeto.PSObject.Properties | ForEach-Object { $_.Name })
    $faltan = @($Llaves | Where-Object { $hay -notcontains $_ })
    if ($faltan.Count -eq 0) { return 'todas' }
    return 'faltan: ' + ($faltan -join ',')
}

function Mostrar-Json([string]$Texto) {
    $o = Json-Objeto $Texto
    if ($null -eq $o) { Escribir $Texto; return }
    try { Escribir ($o | ConvertTo-Json -Depth 8) } catch { Escribir $Texto }
}

function Sql-Plano([string]$Consulta) { return ($Consulta -replace '\s+', ' ').Trim() }

# Imprime el resultado en formato tabla (evidencia). Devuelve $true si mysql termino bien.
function Sql([string]$Consulta) {
    $salidaSql = & $script:Mysql -h $script:Db.Host -P $script:Db.Port -u $script:Db.User $script:Db.Name --table -e (Sql-Plano $Consulta) 2>&1
    $ok = ($LASTEXITCODE -eq 0)
    foreach ($l in $salidaSql) { Escribir ([string]$l) }
    return $ok
}

# Un solo valor, sin encabezados
function Sql-Valor([string]$Consulta) {
    $salidaSql = & $script:Mysql -h $script:Db.Host -P $script:Db.Port -u $script:Db.User $script:Db.Name -N -B -e (Sql-Plano $Consulta) 2>$null
    if ($LASTEXITCODE -ne 0 -or $null -eq $salidaSql) { return '' }
    $primera = @($salidaSql)[0]
    return ([string]$primera).Trim()
}

function Buscar-Mysql {
    $c = Get-Command mysql -ErrorAction SilentlyContinue
    if ($c) { return $c.Path }
    $c = Get-Command mysql.exe -ErrorAction SilentlyContinue
    if ($c) { return $c.Path }
    $encontrados = @(Get-ChildItem -Path 'C:\Program Files\MySQL\MySQL Server *\bin\mysql.exe' -ErrorAction SilentlyContinue | Sort-Object FullName)
    if ($encontrados.Count -gt 0) { return $encontrados[$encontrados.Count - 1].FullName }
    return $null
}

# ------------------------------------------------------------------ pruebas
function Correr-Pruebas {
    Titulo ("Pruebas de la API  {0}  ->  {1}" -f (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ'), $Salida)

    if (-not (Test-Path -LiteralPath $ApiEnv -PathType Leaf)) {
        Escribir "ERROR: no existe $ApiEnv"
        $script:CodigoSalida = 1; return
    }
    $envApi = Leer-Env $ApiEnv
    $script:Db = @{
        Host = (Valor-Env $envApi 'DB_HOST' 'localhost')
        Port = (Valor-Env $envApi 'DB_PORT' '3306')
        Name = (Valor-Env $envApi 'DB_NAME' '')
        User = (Valor-Env $envApi 'DB_USER' '')
    }
    $envioId = Valor-Env $envApi 'ENVIO_ID' ''
    $script:ApiKey = Valor-Env $envApi 'API_KEY' ''
    $env:MYSQL_PWD = Valor-Env $envApi 'DB_PASSWORD' ''   # mysql.exe la toma de aqui; no se imprime

    Escribir "API:   $ApiUrl"
    Escribir ("Base:  {0} en {1}:{2} (usuario {3}; contrasena y API_KEY no se muestran)" -f $script:Db.Name, $script:Db.Host, $script:Db.Port, $script:Db.User)
    Escribir "ENVIO_ID en api\.env: $envioId"

    if ($envioId -ne 'ENV-PRUEBAS') {
        Escribir ''
        Escribir "ALTO: ENVIO_ID debe ser ENV-PRUEBAS para estas pruebas (ahora es '$envioId')."
        Escribir 'Cambialo en api\.env, reinicia la API y vuelve a correr el script.'
        $script:CodigoSalida = 1; return
    }
    if (-not $script:ApiKey) {
        Escribir 'ALTO: API_KEY esta vacia en api\.env'
        $script:CodigoSalida = 1; return
    }

    $script:Mysql = Buscar-Mysql
    $conMysql = ($null -ne $script:Mysql)
    if ($conMysql) {
        Escribir "mysql: $($script:Mysql)"
    } else {
        Escribir 'AVISO: no encuentro mysql.exe (PATH ni C:\Program Files\MySQL\MySQL Server *\bin);'
        Escribir '       se omiten las revisiones con SELECT (solo se prueba la API).'
    }

    if ($conMysql) {
        Titulo 'Servidor MySQL: version, zona horaria, sql_mode y permisos (solo lectura)'
        if (-not (Sql 'SELECT VERSION() AS version, @@time_zone AS time_zone, @@sql_mode AS sql_mode;')) {
            Escribir 'ALTO: no se pudo conectar a MySQL con los datos de api\.env'
            $script:CodigoSalida = 1; return
        }
        [void](Sql 'SHOW GRANTS FOR CURRENT_USER();')
    }

    Titulo 'Salud de la API'
    Http 'GET' '/api/health' '' $false
    if ($script:Codigo -eq 0) {
        Escribir "  sin respuesta: $($script:Cuerpo)"
        Escribir "ALTO: la API no responde en $ApiUrl (esta corriendo? revisa la ventana de iniciar_api.cmd)"
        $script:CodigoSalida = 1; return
    }
    Escribir "  HTTP $($script:Codigo)  $($script:Cuerpo)"
    if ($script:Codigo -ne 200) {
        Escribir "ALTO: la API no responde bien en $ApiUrl"
        $script:CodigoSalida = 1; return
    }
    $dbOk = Json-Valor $script:Cuerpo 'db'
    $envioApi = Json-Valor $script:Cuerpo 'envio_activo.codigo'
    Chequeo 'health db' 'ok' $dbOk
    Chequeo 'health envio activo' 'ENV-PRUEBAS' $envioApi
    if ($dbOk -ne 'ok' -or $envioApi -ne 'ENV-PRUEBAS') {
        Escribir 'ALTO: la API no ve la base o el envio ENV-PRUEBAS (se corrieron 01_esquema.sql y 02_seed.sql? se reinicio la API?).'
        Escribir ('Detalle del catalogo: ' + (Json-Valor $script:Cuerpo 'catalogo.detalle'))
        $script:CodigoSalida = 1; return
    }

    $envioSql = "(SELECT id_envio FROM envios WHERE codigo = 'ENV-PRUEBAS')"
    $recorrida = $false
    if ($conMysql) {
        $previas = Sql-Valor "SELECT COUNT(*) FROM mediciones WHERE id_envio = $envioSql AND seq BETWEEN 900001 AND 900099;"
        if ($previas -and $previas -ne '0') {
            $recorrida = $true
            $script:Recorrida = $true
            Escribir ''
            Escribir "AVISO: ya hay $previas filas con seq 900001..900099 en ENV-PRUEBAS (corrida anterior)."
            Escribir "       Las pruebas 1 y 3 van a dar 'repetidas' en lugar de 'insertadas'; lo esperado se ajusta."
            Escribir '       No es una falla de la API: los datos de prueba no se borran (mcu no tiene DELETE).'
        }
    }

    # -------------------------------------------------------------- 1. bloque valido
    Titulo 'Prueba 1: bloque valido (nodo 1, seq 900001-900002, temp/hum/bat)'
    Http 'POST' '/api/telemetria' (Join-Path $DirPruebas 'bloque_valido.json')
    Escribir "  HTTP $($script:Codigo)  $($script:Cuerpo)"
    Chequeo 'P1 HTTP' '200' ([string]$script:Codigo)
    if ($recorrida) {
        Chequeo 'P1 insertadas (recorrida)' '0' (Json-Valor $script:Cuerpo 'insertadas')
        Chequeo 'P1 repetidas (recorrida)' '6' (Json-Valor $script:Cuerpo 'repetidas')
    } else {
        Chequeo 'P1 insertadas' '6' (Json-Valor $script:Cuerpo 'insertadas')
        Chequeo 'P1 repetidas' '0' (Json-Valor $script:Cuerpo 'repetidas')
    }
    Chequeo 'P1 rechazadas' '0' (Json-Valor $script:Cuerpo 'rechazadas')
    $filasP1 = '6'
    if ($conMysql) {
        [void](Sql "SELECT m.seq, v.nombre AS variable, m.valor, v.unidad, m.id_sensor, s.modelo, m.sync, m.ts_nodo, m.ts_recepcion
             FROM mediciones m JOIN variables v ON v.id_variable = m.id_variable JOIN sensores s ON s.id_sensor = m.id_sensor
             WHERE m.id_envio = $envioSql AND m.nodo_id = 1 AND m.seq IN (900001, 900002) ORDER BY m.seq, v.id_variable;")
        $filasP1 = Sql-Valor "SELECT COUNT(*) FROM mediciones WHERE id_envio = $envioSql AND nodo_id = 1 AND seq IN (900001, 900002);"
        Chequeo 'P1 filas en mediciones' '6' $filasP1
        Chequeo 'P1 sensores correctos (DHT11/DHT22 temp/hum, divisor n1 bat)' '6' (Sql-Valor "
            SELECT COUNT(*) FROM mediciones m JOIN variables v ON v.id_variable = m.id_variable JOIN sensores s ON s.id_sensor = m.id_sensor
            WHERE m.id_envio = $envioSql AND m.nodo_id = 1 AND m.seq IN (900001, 900002)
              AND s.nodo_id = 1 AND ((v.nombre IN ('temp','hum') AND s.modelo IN ('DHT11','DHT22')) OR (v.nombre = 'bat' AND s.modelo = 'Divisor A0'));")
        Chequeo 'P1 ts_nodo en UTC (seq 900001 = 2026-11-26 20:00:00.000)' '2026-11-26 20:00:00.000' (Sql-Valor "
            SELECT ts_nodo FROM mediciones WHERE id_envio = $envioSql AND nodo_id = 1 AND seq = 900001 LIMIT 1;")
    } else {
        Omitida 'P1 SELECT' 'sin cliente mysql'
    }

    # -------------------------------------------------------------- 2. reenvio
    Titulo 'Prueba 2: mismo bloque otra vez (reenvio QoS 1)'
    Http 'POST' '/api/telemetria' (Join-Path $DirPruebas 'bloque_valido.json')
    Escribir "  HTTP $($script:Codigo)  $($script:Cuerpo)"
    Chequeo 'P2 HTTP' '200' ([string]$script:Codigo)
    Chequeo 'P2 insertadas' '0' (Json-Valor $script:Cuerpo 'insertadas')
    Chequeo 'P2 repetidas' '6' (Json-Valor $script:Cuerpo 'repetidas')
    Chequeo 'P2 conflictos' '0' (Json-Valor $script:Cuerpo 'conflictos')
    if ($conMysql) {
        if (-not $filasP1) { $filasP1 = '6' }
        Chequeo 'P2 COUNT no cambia' $filasP1 (Sql-Valor "SELECT COUNT(*) FROM mediciones WHERE id_envio = $envioSql AND nodo_id = 1 AND seq IN (900001, 900002);")
    } else {
        Omitida 'P2 COUNT' 'sin cliente mysql'
    }

    # -------------------------------------------------------------- 2b. conflicto
    Titulo 'Prueba 2b: mismo seq 900001 con otra temp (9.9) -> conflicto'
    Http 'POST' '/api/telemetria' (Join-Path $DirPruebas 'bloque_conflicto.json')
    Escribir "  HTTP $($script:Codigo)  $($script:Cuerpo)"
    Chequeo 'P2b HTTP' '200' ([string]$script:Codigo)
    Chequeo 'P2b conflictos' '1' (Json-Valor $script:Cuerpo 'conflictos')
    Chequeo 'P2b insertadas' '0' (Json-Valor $script:Cuerpo 'insertadas')
    Escribir '  (en el log de la API debe salir: WARNING posible reinicio del nodo nodo_id=1 seq=900001 variable=temp ...)'
    if ($conMysql) {
        [void](Sql "SELECT m.seq, v.nombre AS variable, m.valor, m.ts_nodo FROM mediciones m JOIN variables v ON v.id_variable = m.id_variable
             WHERE m.id_envio = $envioSql AND m.nodo_id = 1 AND m.seq = 900001 AND v.nombre = 'temp';")
        Chequeo 'P2b valor guardado sin cambio' '4.6' (Sql-Valor "
            SELECT m.valor FROM mediciones m JOIN variables v ON v.id_variable = m.id_variable
            WHERE m.id_envio = $envioSql AND m.nodo_id = 1 AND m.seq = 900001 AND v.nombre = 'temp';")
    } else {
        Omitida 'P2b SELECT' 'sin cliente mysql'
    }

    # -------------------------------------------------------------- 3. linea invalida
    Titulo 'Prueba 3: 3 lineas, la de seq 900005 con hum=140'
    $maxRech = '0'
    if ($conMysql) {
        $maxRech = Sql-Valor 'SELECT COALESCE(MAX(id_rechazo), 0) FROM registros_rechazados;'
        if (-not $maxRech) { $maxRech = '0' }
    }
    Http 'POST' '/api/telemetria' (Join-Path $DirPruebas 'bloque_invalido.json')
    Escribir "  HTTP $($script:Codigo)  $($script:Cuerpo)"
    Chequeo 'P3 HTTP' '200' ([string]$script:Codigo)
    if ($recorrida) {
        Chequeo 'P3 insertadas (recorrida)' '0' (Json-Valor $script:Cuerpo 'insertadas')
        Chequeo 'P3 repetidas (recorrida)' '6' (Json-Valor $script:Cuerpo 'repetidas')
    } else {
        Chequeo 'P3 insertadas (2 lineas x 3 variables)' '6' (Json-Valor $script:Cuerpo 'insertadas')
    }
    Chequeo 'P3 rechazadas' '1' (Json-Valor $script:Cuerpo 'rechazadas')
    if ($conMysql) {
        [void](Sql "SELECT seq, COUNT(*) AS filas FROM mediciones WHERE id_envio = $envioSql AND nodo_id = 1
             AND seq BETWEEN 900003 AND 900005 GROUP BY seq ORDER BY seq;")
        Chequeo 'P3 filas seq 900003-900004' '6' (Sql-Valor "SELECT COUNT(*) FROM mediciones WHERE id_envio = $envioSql AND nodo_id = 1 AND seq IN (900003, 900004);")
        Chequeo 'P3 filas seq 900005 (rechazada)' '0' (Sql-Valor "SELECT COUNT(*) FROM mediciones WHERE id_envio = $envioSql AND nodo_id = 1 AND seq = 900005;")
        [void](Sql "SELECT id_rechazo, nodo_id, topico, motivo, linea, ts_recepcion FROM registros_rechazados
             WHERE id_envio = $envioSql AND id_rechazo > $maxRech ORDER BY id_rechazo;")
        Chequeo 'P3 fila nueva en registros_rechazados (motivo hum=140)' '1' (Sql-Valor "
            SELECT COUNT(*) FROM registros_rechazados WHERE id_envio = $envioSql AND id_rechazo > $maxRech AND motivo LIKE '%hum=140%';")
    } else {
        Omitida 'P3 SELECT' 'sin cliente mysql'
    }

    # -------------------------------------------------------------- 5. seguridad y GET
    Titulo 'Prueba 5: seguridad y consultas'
    Http 'POST' '/api/telemetria' (Join-Path $DirPruebas 'bloque_valido.json') $false
    Escribir "  POST sin X-API-Key -> HTTP $($script:Codigo)  $($script:Cuerpo)"
    Chequeo 'P5 POST sin X-API-Key' '401' ([string]$script:Codigo)
    Http 'GET' '/docs' '' $false
    Chequeo 'P5 GET /docs' '200' ([string]$script:Codigo)
    Http 'GET' '/api/health' '' $false
    Chequeo 'P5 GET /api/health' '200' ([string]$script:Codigo)
    Http 'GET' '/api/nodos/ultima' '' $false
    Escribir "  GET /api/nodos/ultima -> HTTP $($script:Codigo)"
    Mostrar-Json $script:Cuerpo
    Chequeo 'P5 GET /api/nodos/ultima' '200' ([string]$script:Codigo)
    Chequeo 'P5 /api/nodos/ultima llaves' 'todas' (Revisar-Llaves (Json-Objeto $script:Cuerpo) @('envio', 'lecturas'))

    # Endpoints del dashboard: 200 y las llaves de $LlavesEsperadas
    foreach ($ruta in $LlavesEsperadas.Keys) {
        if ($ruta.Contains(':')) { continue }   # sub-objetos: se revisan con su endpoint
        Http 'GET' $ruta '' $false
        $obj = Json-Objeto $script:Cuerpo
        $total = Json-Valor $script:Cuerpo 'total'
        Escribir "  GET $ruta -> HTTP $($script:Codigo)$(if ($total -ne 'null' -and $total -ne 'ERROR_JSON') { " (total=$total)" })"
        Mostrar-Json $script:Cuerpo
        Chequeo "P5 GET $ruta" '200' ([string]$script:Codigo)
        Chequeo "P5 GET $ruta llaves" 'todas' (Revisar-Llaves $obj $LlavesEsperadas[$ruta])

        if ($ruta -eq '/api/nodos/estado') {
            $nodos = $null
            if ($null -ne $obj -and $null -ne $obj.PSObject.Properties['nodos']) { $nodos = @($obj.nodos) }
            if ($null -ne $nodos -and $nodos.Count -gt 0) {
                Chequeo 'P5 /api/nodos/estado llaves de cada nodo' 'todas' (Revisar-Llaves $nodos[0] $LlavesEsperadas['/api/nodos/estado:nodos[0]'])
                Chequeo 'P5 /api/nodos/estado nodos (catalogo v3)' '5' ([string]$nodos.Count)
            } else {
                Chequeo 'P5 /api/nodos/estado trae nodos' 'si' 'no'
            }
        }
        if ($ruta.StartsWith('/api/mediciones')) {
            Chequeo 'P5 la mas reciente de nodo 1 es del envio de pruebas' 'ENV-PRUEBAS' (Json-Valor $script:Cuerpo 'envio')
            $orden = 'si'
            $lista = @()
            if ($null -ne $obj -and $null -ne $obj.PSObject.Properties['mediciones']) { $lista = @($obj.mediciones) }
            for ($i = 1; $i -lt $lista.Count; $i++) {
                if ([string]::CompareOrdinal([string]$lista[$i - 1].ts_nodo, [string]$lista[$i].ts_nodo) -gt 0) { $orden = 'no'; break }
            }
            if ($lista.Count -lt 2) { $orden = "no se puede saber ($($lista.Count) filas)" }
            Chequeo 'P5 /api/mediciones en orden ascendente (ts_nodo)' 'si' $orden
        }
    }
}

# ------------------------------------------------------------------ principal
try {
    Correr-Pruebas
} finally {
    Remove-Item Env:MYSQL_PWD -ErrorAction SilentlyContinue
}

Titulo 'Resumen'
foreach ($r in $script:Resumen) { Escribir "  $r" }
Escribir ''
Escribir ("  PASAN: {0}   FALLAN: {1}   OMITIDAS: {2}" -f $script:Pasan, $script:Fallan, $script:Omitidas)
if ($script:Recorrida) { Escribir '  (corrida repetida: habia datos de prueba previos; ver AVISO arriba)' }
Escribir "  Salida guardada en: $Salida"
Escribir ''
Escribir '  Al terminar TODAS las pruebas: cambiar ENVIO_ID=ENV-2026-001 en api\.env y reiniciar la API.'
if ($script:CodigoSalida -eq 0 -and $script:Fallan -gt 0) { $script:CodigoSalida = 1 }
exit $script:CodigoSalida

"""POST /api/telemetria: recibe un bloque de líneas de un nodo y lo guarda."""
import logging
from typing import Any, List, Tuple

import pymysql
from fastapi import APIRouter, Depends, HTTPException

from ..catalogo import catalogo
from ..db import es_duplicado, obtener_conexion
from ..esquemas import RespuestaTelemetria, TelemetriaEntrada
from ..seguridad import verificar_api_key
from ..validacion import (REGLAS, LineaValida, RechazoLinea, ahora_utc, mismos_valores,
                          validar_linea)
from .comun import MENSAJE_500, exigir_catalogo, insertar_rechazo, nodo_existe

log = logging.getLogger("api.telemetria")

router = APIRouter(tags=["Telemetría"])

SQL_INSERTAR = (
    "INSERT INTO mediciones (id_envio, id_sensor, id_variable, nodo_id, valor, seq, sync, "
    "ts_nodo, ts_corregida, ts_recepcion) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, NULL, %s)"
)
SQL_GUARDADA = (
    "SELECT valor, ts_nodo FROM mediciones "
    "WHERE id_envio = %s AND nodo_id = %s AND seq = %s AND id_variable = %s"
)


def _necesita_recarga(lineas: List[Any], permitidas) -> bool:
    """¿Alguna línea trae una variable conocida que el cache no asocia al nodo?"""
    for linea in lineas:
        if isinstance(linea, dict):
            for clave in linea:
                if clave in REGLAS and clave not in permitidas:
                    return True
    return False


@router.post(
    "/telemetria",
    response_model=RespuestaTelemetria,
    dependencies=[Depends(verificar_api_key)],
    summary="Recibir un bloque de telemetría",
    description=(
        "Lo llama el suscriptor MQTT con el bloque de líneas de un nodo. Requiere X-API-Key.\n\n"
        "- Cada línea se valida por separado (nodo_id, seq, timestamp y rangos físicos). Si algo "
        "sale de rango se rechaza **la línea completa** y queda en `registros_rechazados` con el motivo.\n"
        "- Las variables desconocidas o que no le tocan al nodo se ignoran (se cuentan en `ignoradas`).\n"
        "- Todo el bloque va en una sola transacción. Un reenvío idéntico cuenta como `repetidas`; "
        "el mismo (nodo, seq, variable) con otro valor u hora cuenta como `conflictos` y no se sobrescribe.\n"
        "- Las horas se guardan en UTC."
    ),
    responses={401: {"description": "Falta X-API-Key o no coincide"},
               503: {"description": "Base de datos o catálogo no disponible"},
               500: {"description": "Error de base de datos: se hizo rollback, el suscriptor debe reintentar"}},
)
def recibir_telemetria(cuerpo: TelemetriaEntrada, conn=Depends(obtener_conexion)) -> RespuestaTelemetria:
    id_envio = exigir_catalogo(conn)
    ts_recepcion = ahora_utc()
    nodo = cuerpo.nodo_id
    topico = cuerpo.topico or "api/telemetria"

    existe = nodo_existe(conn, nodo)
    permitidas = catalogo.variables_de_nodo(nodo)
    if existe and _necesita_recarga(cuerpo.lineas, permitidas):
        if catalogo.recargar(conn, "variable sin sensor para nodo {}".format(nodo)):
            permitidas = catalogo.variables_de_nodo(nodo)

    validas: List[LineaValida] = []
    rechazos: List[Tuple[Any, str]] = []
    ignoradas = 0
    for i, linea in enumerate(cuerpo.lineas):
        if not existe:
            rechazos.append((linea, "nodo_id={} no existe en el catálogo".format(nodo)))
            continue
        try:
            lv, ign = validar_linea(linea, nodo, permitidas)
        except RechazoLinea as e:
            log.warning("línea rechazada nodo=%s índice=%d: %s", nodo, i, e.motivo)
            rechazos.append((linea, e.motivo))
            continue
        for var, razon in ign:
            log.info("variable ignorada nodo=%s seq=%s variable=%s: %s", nodo, lv.seq, var, razon)
        ignoradas += len(ign)
        validas.append(lv)

    insertadas = repetidas = conflictos = 0
    try:
        with conn.cursor() as cur:
            for lv in validas:
                for var, valor in lv.valores.items():
                    id_sensor = catalogo.sensor(nodo, var)
                    id_variable = catalogo.id_variable(var)
                    if id_sensor is None or id_variable is None:
                        # no debería pasar: `permitidas` sale del mismo cache
                        log.info("variable ignorada nodo=%s seq=%s variable=%s: sin sensor", nodo, lv.seq, var)
                        ignoradas += 1
                        continue
                    try:
                        cur.execute(SQL_INSERTAR, (id_envio, id_sensor, id_variable, nodo, valor,
                                                   lv.seq, lv.sync, lv.ts_nodo, ts_recepcion))
                        insertadas += 1
                    except pymysql.err.IntegrityError as e:
                        if not es_duplicado(e):
                            raise
                        # InnoDB deshizo solo esta sentencia; la transacción sigue
                        cur.execute(SQL_GUARDADA, (id_envio, nodo, lv.seq, id_variable))
                        guardada = cur.fetchone()
                        if (guardada is not None and mismos_valores(guardada["valor"], valor)
                                and guardada["ts_nodo"] == lv.ts_nodo):
                            repetidas += 1
                        else:
                            conflictos += 1
                            log.warning(
                                "posible reinicio del nodo nodo_id=%s seq=%s variable=%s "
                                "guardado=(%s, %s) nuevo=(%s, %s)",
                                nodo, lv.seq, var,
                                guardada["valor"] if guardada else None,
                                guardada["ts_nodo"].isoformat() if guardada and guardada["ts_nodo"] else None,
                                valor, lv.ts_nodo.isoformat())
            for linea, motivo in rechazos:
                insertar_rechazo(cur, id_envio, nodo, topico, linea, motivo, ts_recepcion)
        conn.commit()
    except pymysql.MySQLError:
        try:
            conn.rollback()
        except Exception:  # noqa: BLE001
            pass
        log.exception("error de MySQL en /api/telemetria nodo=%s: rollback", nodo)
        raise HTTPException(status_code=500, detail=MENSAJE_500)

    seqs = [lv.seq for lv in validas]
    log.info("telemetría nodo=%s lineas=%d seq=%s insertadas=%d repetidas=%d conflictos=%d "
             "rechazadas=%d ignoradas=%d", nodo, len(cuerpo.lineas),
             "{}-{}".format(min(seqs), max(seqs)) if seqs else "-",
             insertadas, repetidas, conflictos, len(rechazos), ignoradas)
    return RespuestaTelemetria(insertadas=insertadas, repetidas=repetidas, conflictos=conflictos,
                               rechazadas=len(rechazos), ignoradas=ignoradas)

"""POST /api/alarmas (fase 2)."""
import logging
from typing import Any, Dict

import pymysql
from fastapi import APIRouter, Body, Depends, HTTPException

from ..db import es_duplicado, obtener_conexion
from ..esquemas import RespuestaAlarma
from ..seguridad import verificar_api_key
from ..validacion import TIPOS_ALARMA, RechazoLinea, ahora_utc, mismos_valores, validar_alarma
from .comun import MENSAJE_500, exigir_catalogo, insertar_rechazo, nodo_existe

log = logging.getLogger("api.alarmas")

router = APIRouter(tags=["Alarmas"])

EJEMPLO = {"nodo_id": 1, "aseq": 12, "tipo": "temperatura", "valor": 8.6, "umbral": 8.0,
           "sync": True, "timestamp": "2026-11-26T20:07:00Z"}


@router.post(
    "/alarmas",
    response_model=RespuestaAlarma,
    dependencies=[Depends(verificar_api_key)],
    summary="Recibir una alarma de un nodo",
    description="Requiere X-API-Key. Campos: nodo_id, aseq (secuencia de alarmas del nodo), tipo, "
                "valor y umbral opcionales, sync opcional, timestamp opcional (ISO UTC). "
                "Tipos del contrato v3: " + ", ".join(TIPOS_ALARMA) + " (otro tipo se guarda igual, "
                "con un WARNING en el log). "
                "Un reenvío con el mismo (envío, nodo, aseq) cuenta como `repetidas` si es igual "
                "(tipo, valor, umbral y hora) o `conflictos` si cambió. Si no pasa la validación queda "
                "en registros_rechazados.",
)
def recibir_alarma(cuerpo: Dict[str, Any] = Body(..., examples=[EJEMPLO]),
                   conn=Depends(obtener_conexion)):
    id_envio = exigir_catalogo(conn)
    ts_recepcion = ahora_utc()
    topico = cuerpo.get("topico") if isinstance(cuerpo.get("topico"), str) else "api/alarmas"
    datos = {k: v for k, v in cuerpo.items() if k != "topico"}
    res = {"insertadas": 0, "repetidas": 0, "conflictos": 0, "rechazadas": 0}
    motivo = None
    a = None
    try:
        a = validar_alarma(datos)
        if not nodo_existe(conn, a["nodo_id"]):
            motivo = "nodo_id={} no existe en el catálogo".format(a["nodo_id"])
        elif a["tipo"] not in TIPOS_ALARMA:
            log.warning("tipo de alarma fuera del contrato v3 nodo=%s aseq=%s tipo=%r (se guarda igual)",
                        a["nodo_id"], a["aseq"], a["tipo"])
    except RechazoLinea as e:
        motivo = e.motivo
    try:
        with conn.cursor() as cur:
            if motivo:
                log.warning("alarma rechazada: %s", motivo)
                insertar_rechazo(cur, id_envio, datos.get("nodo_id"), topico, datos, motivo, ts_recepcion)
                res["rechazadas"] = 1
            else:
                try:
                    cur.execute(
                        "INSERT INTO alarmas (id_envio, nodo_id, aseq, tipo, valor, umbral, sync, "
                        "ts_nodo, ts_recepcion) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)",
                        (id_envio, a["nodo_id"], a["aseq"], a["tipo"], a["valor"], a["umbral"],
                         a["sync"], a["ts_nodo"], ts_recepcion))
                    res["insertadas"] = 1
                except pymysql.err.IntegrityError as e:
                    if not es_duplicado(e):
                        raise
                    cur.execute("SELECT tipo, valor, umbral, ts_nodo FROM alarmas "
                                "WHERE id_envio = %s AND nodo_id = %s AND aseq = %s",
                                (id_envio, a["nodo_id"], a["aseq"]))
                    g = cur.fetchone()
                    if (g and g["tipo"] == a["tipo"] and mismos_valores(g["valor"], a["valor"])
                            and mismos_valores(g["umbral"], a["umbral"])
                            and g["ts_nodo"] == a["ts_nodo"]):
                        res["repetidas"] = 1
                    else:
                        res["conflictos"] = 1
                        log.warning("posible reinicio del nodo nodo_id=%s aseq=%s alarma "
                                    "guardado=%s nuevo=(%s, %s, %s, %s)", a["nodo_id"], a["aseq"],
                                    g, a["tipo"], a["valor"], a["umbral"], a["ts_nodo"])
        conn.commit()
    except pymysql.MySQLError:
        try:
            conn.rollback()
        except Exception:  # noqa: BLE001
            pass
        log.exception("error de MySQL en /api/alarmas: rollback")
        raise HTTPException(status_code=500, detail=MENSAJE_500)
    log.info("alarma nodo=%s %s", datos.get("nodo_id"), res)
    return res

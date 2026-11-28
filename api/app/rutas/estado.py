"""POST /api/estado (fase 2): estado del nodo, incluido el LWT de MQTT."""
import logging
from typing import Any, Dict

import pymysql
from fastapi import APIRouter, Body, Depends, HTTPException

from ..db import obtener_conexion
from ..esquemas import RespuestaEstado
from ..seguridad import verificar_api_key
from ..validacion import RechazoLinea, ahora_utc, validar_estado
from .comun import MENSAJE_500, exigir_catalogo, insertar_rechazo, nodo_existe

log = logging.getLogger("api.estado")

router = APIRouter(tags=["Estado de nodos"])

EJEMPLOS = {
    "latido": {"summary": "Estado normal",
               "value": {"nodo_id": 1, "estado": "en_linea", "seq": 1532, "pendientes": 0,
                         "deriva_s": 0.4, "bat": 3.9, "sync": True,
                         "timestamp": "2026-11-26T20:05:30Z"}},
    "lwt": {"summary": "LWT (sin timestamp)",
            "value": {"nodo_id": 1, "estado": "desconexion_anormal"}},
}


@router.post(
    "/estado",
    response_model=RespuestaEstado,
    dependencies=[Depends(verificar_api_key)],
    summary="Recibir el estado de un nodo",
    description="Requiere X-API-Key. Acepta el LWT `{\"nodo_id\":N,\"estado\":\"desconexion_anormal\"}` "
                "sin timestamp (ts_nodo queda NULL). Campos opcionales: seq, pendientes, deriva_s, "
                "bat, sync, timestamp. Cada estado es una fila nueva.",
)
def recibir_estado(cuerpo: Dict[str, Any] = Body(..., openapi_examples=EJEMPLOS),
                   conn=Depends(obtener_conexion)):
    id_envio = exigir_catalogo(conn)
    ts_recepcion = ahora_utc()
    topico = cuerpo.get("topico") if isinstance(cuerpo.get("topico"), str) else "api/estado"
    datos = {k: v for k, v in cuerpo.items() if k != "topico"}
    motivo = None
    e_ = None
    try:
        e_ = validar_estado(datos)
        if not nodo_existe(conn, e_["nodo_id"]):
            motivo = "nodo_id={} no existe en el catálogo".format(e_["nodo_id"])
    except RechazoLinea as ex:
        motivo = ex.motivo
    try:
        with conn.cursor() as cur:
            if motivo:
                log.warning("estado rechazado: %s", motivo)
                insertar_rechazo(cur, id_envio, datos.get("nodo_id"), topico, datos, motivo, ts_recepcion)
            else:
                cur.execute(
                    "INSERT INTO estados_nodo (id_envio, nodo_id, estado, seq, pendientes, deriva_s, "
                    "bat, sync, ts_nodo, ts_recepcion) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
                    (id_envio, e_["nodo_id"], e_["estado"], e_["seq"], e_["pendientes"],
                     e_["deriva_s"], e_["bat"], e_["sync"], e_["ts_nodo"], ts_recepcion))
        conn.commit()
    except pymysql.MySQLError:
        try:
            conn.rollback()
        except Exception:  # noqa: BLE001
            pass
        log.exception("error de MySQL en /api/estado: rollback")
        raise HTTPException(status_code=500, detail=MENSAJE_500)
    if motivo:
        return {"insertadas": 0, "rechazadas": 1}
    log.info("estado nodo=%s estado=%s", e_["nodo_id"], e_["estado"])
    return {"insertadas": 1, "rechazadas": 0}

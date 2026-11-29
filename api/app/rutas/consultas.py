"""Consultas abiertas (GET) para el dashboard y /api/health.

Todas las consultas filtran por el envío activo (ENVIO_ID) y tienen límite.
Las rutas nuevas del dashboard están en dashboard.py; las piezas comunes
(envio_activo, consultar, fila_lectura, parsear_fecha) se usan desde ahí.
"""
import logging
from datetime import datetime
from typing import Optional

import pymysql
from fastapi import APIRouter, Depends, HTTPException, Query

from ..catalogo import CatalogoNoDisponible, catalogo
from ..db import conectar, obtener_conexion
from ..esquemas import RespuestaAlarmas, RespuestaUltima, Salud
from ..validacion import a_iso_z, ahora_utc, parsear_timestamp

log = logging.getLogger("api.consultas")

router = APIRouter(tags=["Consultas"])

ORDEN = "m.ts_nodo DESC, m.ts_recepcion DESC, m.seq DESC"
TIPO_SIN_COMUNICACION = "sin_comunicacion"

RESPUESTAS = {
    422: {"description": "Parámetro inválido (el detalle dice cuál y por qué)"},
    503: {"description": "Base de datos o catálogo no disponible"},
    500: {"description": "Error de MySQL al consultar"},
}


def envio_activo(conn):
    """(id_envio, código) del envío activo, o 503 si el catálogo no está listo."""
    try:
        catalogo.asegurar(conn)
        return catalogo.id_envio, catalogo.envio["codigo"]
    except CatalogoNoDisponible as e:
        raise HTTPException(status_code=503, detail="catálogo no disponible: {}".format(e))


def parsear_fecha(nombre: str, valor: Optional[str]) -> Optional[datetime]:
    """Parámetro de fecha ISO 8601 (sin zona = UTC) o 422 con el motivo."""
    if valor is None or not valor.strip():
        return None
    try:
        return parsear_timestamp(valor)
    except ValueError as e:
        raise HTTPException(status_code=422, detail="{}: {}".format(nombre, e))


def fila_lectura(r):
    return {
        "nodo_id": int(r["nodo_id"]), "variable": r["variable"], "valor": float(r["valor"]),
        "unidad": r["unidad"], "seq": int(r["seq"]),
        "sync": None if r["sync"] is None else int(r["sync"]),
        "ts_nodo": a_iso_z(r["ts_nodo"]), "ts_recepcion": a_iso_z(r["ts_recepcion"]),
    }


def consultar(conn, sql, params):
    try:
        with conn.cursor() as cur:
            cur.execute(sql, params)
            filas = cur.fetchall()
        conn.commit()
        return filas
    except pymysql.MySQLError:
        log.exception("error de MySQL en una consulta")
        raise HTTPException(status_code=500, detail="error interno al consultar la base de datos")


def nodo_afectado(tipo: str, nodo_id: int, valor) -> Optional[int]:
    """En sin_comunicacion el nodo 5 manda en `valor` el nodo perdido."""
    if tipo == TIPO_SIN_COMUNICACION:
        return None if valor is None else int(valor)
    return nodo_id


@router.get(
    "/nodos/ultima",
    response_model=RespuestaUltima,
    summary="Última lectura de cada nodo y variable",
    description="Para cada (nodo, variable) del envío activo regresa la lectura más reciente, "
                "ordenando por la hora del nodo (ts_nodo); ts_recepcion y seq solo desempatan. "
                "Incluye el nombre del nodo. Horas en ISO 8601 UTC con Z.",
    responses=RESPUESTAS,
)
def ultima_por_nodo(conn=Depends(obtener_conexion)):
    id_envio, codigo = envio_activo(conn)
    sql = (
        "SELECT t.nodo_id, n.nombre, t.variable, t.unidad, t.valor, t.seq, t.sync, t.ts_nodo,"
        " t.ts_recepcion FROM ("
        " SELECT m.nodo_id, v.nombre AS variable, v.unidad, m.valor, m.seq, m.sync,"
        "        m.ts_nodo, m.ts_recepcion,"
        "        ROW_NUMBER() OVER (PARTITION BY m.nodo_id, m.id_variable"
        "                           ORDER BY " + ORDEN + ") AS rn"
        " FROM mediciones m JOIN variables v ON v.id_variable = m.id_variable"
        " WHERE m.id_envio = %s"
        ") t JOIN nodos n ON n.nodo_id = t.nodo_id"
        " WHERE t.rn = 1 ORDER BY t.nodo_id, t.variable"
    )
    filas = consultar(conn, sql, (id_envio,))
    return {"envio": codigo, "lecturas": [dict(fila_lectura(r), nombre=r["nombre"]) for r in filas]}


@router.get(
    "/alarmas",
    response_model=RespuestaAlarmas,
    summary="Alarmas recientes",
    description="Alarmas del envío activo, de la más reciente a la más vieja (por ts_nodo; si la "
                "alarma no trae hora, por ts_recepcion). Filtros opcionales: `desde` (ISO 8601, se "
                "compara con ts_recepcion), `tipo` y `nodo_id` (el nodo que la publicó). "
                "`nodo_afectado` es `valor` en sin_comunicacion y nodo_id en los demás tipos. "
                "Máximo 500 filas.",
    responses=RESPUESTAS,
)
def alarmas(
    desde: Optional[str] = Query(None, description="Solo alarmas recibidas desde esta hora (ISO 8601, UTC)",
                                 examples=["2026-11-28T00:00:00Z"]),
    tipo: Optional[str] = Query(None, max_length=40, description="Tipo exacto (temperatura, apertura, ...)"),
    nodo_id: Optional[int] = Query(None, ge=1, le=255, description="Nodo que publicó la alarma"),
    limite: int = Query(50, ge=1, le=500, description="Número de filas (1 a 500)"),
    conn=Depends(obtener_conexion),
):
    ts_desde = parsear_fecha("desde", desde)
    id_envio, codigo = envio_activo(conn)
    sql = ("SELECT nodo_id, aseq, tipo, valor, umbral, sync, ts_nodo, ts_recepcion FROM alarmas"
           " WHERE id_envio = %s")
    params = [id_envio]
    if ts_desde is not None:
        sql += " AND ts_recepcion >= %s"
        params.append(ts_desde)
    if tipo:
        sql += " AND tipo = %s"
        params.append(tipo.strip())
    if nodo_id is not None:
        sql += " AND nodo_id = %s"
        params.append(nodo_id)
    sql += (" ORDER BY COALESCE(ts_nodo, ts_recepcion) DESC, ts_recepcion DESC, nodo_id, aseq DESC"
            " LIMIT %s")
    params.append(limite)
    filas = consultar(conn, sql, tuple(params))
    salida = [{
        "nodo_id": int(r["nodo_id"]), "aseq": int(r["aseq"]), "tipo": r["tipo"],
        "valor": r["valor"], "umbral": r["umbral"],
        "sync": None if r["sync"] is None else int(r["sync"]),
        "ts_nodo": a_iso_z(r["ts_nodo"]), "ts_recepcion": a_iso_z(r["ts_recepcion"]),
        "nodo_afectado": nodo_afectado(r["tipo"], int(r["nodo_id"]), r["valor"]),
    } for r in filas]
    return {"envio": codigo, "total": len(salida), "alarmas": salida}


@router.get(
    "/health",
    response_model=Salud,
    tags=["Salud"],
    summary="Estado de la API y de la base",
    description="Responde siempre, aunque la base esté caída. `db` dice si MySQL contesta "
                "(SELECT 1) y `envio_activo` si el envío de ENVIO_ID existe.",
)
def salud():
    estado_db = "error"
    try:
        conn = conectar(timeout=3)
    except pymysql.MySQLError as e:
        log.warning("health: MySQL no responde: %s", e)
        conn = None
    if conn is not None:
        try:
            with conn.cursor() as cur:
                cur.execute("SELECT 1 AS ok")
                cur.fetchone()
            conn.commit()
            estado_db = "ok"
            if not catalogo.cargado:
                catalogo.recargar(conn, "health con catálogo incompleto", forzar=True)
        except pymysql.MySQLError as e:
            log.warning("health: error en SELECT 1: %s", e)
        finally:
            try:
                conn.close()
            except Exception:  # noqa: BLE001
                pass
    envio = None
    if catalogo.envio:
        envio = {k: catalogo.envio[k] for k in ("id_envio", "codigo", "estado")}
    return {"status": "ok", "db": estado_db, "envio_activo": envio,
            "catalogo": catalogo.resumen(), "hora_utc": a_iso_z(ahora_utc())}

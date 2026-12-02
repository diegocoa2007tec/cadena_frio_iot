"""Consultas (GET) para el dashboard: mediciones, series, estados, estado de
cada nodo y resumen.

- Todo filtra por el envío activo (ENVIO_ID) y tiene límite.
- Las gráficas usan ts_nodo (la hora de la lectura); las ventanas de
  "últimas 24 h" y "en línea" usan ts_recepcion (el reloj del servidor), por
  si un nodo manda sync=false con una hora mala.
- Horas de salida en ISO 8601 UTC con Z.
"""
import logging
from datetime import datetime, timedelta
from typing import Any, Dict, List, Optional, Tuple

from fastapi import APIRouter, Depends, HTTPException, Query

from ..catalogo import catalogo
from ..config import obtener_config
from ..db import obtener_conexion
from ..esquemas import RespuestaEstados, RespuestaMediciones, RespuestaNodosEstado, RespuestaSeries, Resumen
from ..validacion import a_iso_z, ahora_utc
from .consultas import (RESPUESTAS, TIPO_SIN_COMUNICACION, consultar, envio_activo, fila_lectura,
                        parsear_fecha)

log = logging.getLogger("api.dashboard")

router = APIRouter(tags=["Consultas"])

NODO_ACTUADORES = 5            # el que publica sin_comunicacion (contrato v3)
ESTADO_LWT = "desconexion_anormal"
TEMP_MIN, TEMP_MAX = 20.0, 27.0  # rango seguro del dashboard (la librería alarma con 20 a 25)
VENTANA_24H = timedelta(hours=24)

# Lista blanca de intervalos para /series: formato de DATE_FORMAT (va como
# parámetro, no dentro del SQL), ventana por defecto y rango máximo.
INTERVALOS: Dict[str, Dict[str, Any]] = {
    "minuto": {"formato": "%Y-%m-%d %H:%i:00", "por_defecto": timedelta(hours=6),
               "maximo": timedelta(hours=48), "texto_maximo": "48 h"},
    "hora": {"formato": "%Y-%m-%d %H:00:00", "por_defecto": timedelta(days=7),
             "maximo": timedelta(days=90), "texto_maximo": "90 días"},
}

ORDEN_ASC = "m.ts_nodo, m.ts_recepcion, m.seq, m.nodo_id, m.id_variable"
ORDEN_DESC = "m.ts_nodo DESC, m.ts_recepcion DESC, m.seq DESC, m.nodo_id DESC, m.id_variable DESC"


# ----------------------------------------------------------------- parámetros (sin base)

def validar_rango(ts_desde: Optional[datetime], ts_hasta: Optional[datetime]) -> None:
    if ts_desde is not None and ts_hasta is not None and ts_desde > ts_hasta:
        raise HTTPException(status_code=422, detail="desde es posterior a hasta")


def rango_series(intervalo: str, ts_desde: Optional[datetime], ts_hasta: Optional[datetime],
                 ahora: datetime) -> Tuple[str, datetime, datetime]:
    """Regresa (formato DATE_FORMAT, desde, hasta) o 422 con el motivo."""
    conf = INTERVALOS.get(intervalo)
    if conf is None:
        raise HTTPException(status_code=422, detail="intervalo debe ser uno de: {}".format(
            ", ".join(INTERVALOS)))
    hasta = ts_hasta if ts_hasta is not None else ahora
    desde = ts_desde if ts_desde is not None else hasta - conf["por_defecto"]
    validar_rango(desde, hasta)
    if hasta - desde > conf["maximo"]:
        raise HTTPException(status_code=422, detail="rango demasiado grande para intervalo={}: máximo {}".format(
            intervalo, conf["texto_maximo"]))
    return conf["formato"], desde, hasta


def exigir_variable(variable: str) -> Dict[str, Any]:
    v = catalogo.variables.get(variable)
    if v is None:
        raise HTTPException(status_code=422, detail="variable desconocida: {!r} (válidas: {})".format(
            variable, ", ".join(sorted(catalogo.variables))))
    return v


def _num(x) -> Optional[float]:
    return None if x is None else float(x)


def _mas_nuevo(*fechas: Optional[datetime]) -> Optional[datetime]:
    validas = [f for f in fechas if f is not None]
    return max(validas) if validas else None


# ----------------------------------------------------------------- estado de nodos

def _nombres(conn) -> Dict[int, str]:
    filas = consultar(conn, "SELECT nodo_id, nombre FROM nodos ORDER BY nodo_id", ())
    return {int(r["nodo_id"]): r["nombre"] for r in filas}


def calcular_estado_nodos(conn, id_envio: int, ahora: datetime) -> List[Dict[str, Any]]:
    """Un registro por nodo de la tabla nodos (lo usan /nodos/estado y /resumen)."""
    en_linea_seg = obtener_config().en_linea_seg
    nombres = _nombres(conn)

    # Último estado de cada nodo (por recepción)
    ultimos = {int(r["nodo_id"]): r for r in consultar(conn, (
        "SELECT nodo_id, estado, ts_nodo, ts_recepcion FROM ("
        " SELECT e.nodo_id, e.estado, e.ts_nodo, e.ts_recepcion,"
        "        ROW_NUMBER() OVER (PARTITION BY e.nodo_id"
        "                           ORDER BY e.ts_recepcion DESC, e.id_estado DESC) AS rn"
        " FROM estados_nodo e WHERE e.id_envio = %s"
        ") t WHERE rn = 1"), (id_envio,))}

    # Último estado que trae batería
    bat_estado = {int(r["nodo_id"]): r for r in consultar(conn, (
        "SELECT nodo_id, bat, ts_recepcion FROM ("
        " SELECT e.nodo_id, e.bat, e.ts_recepcion,"
        "        ROW_NUMBER() OVER (PARTITION BY e.nodo_id"
        "                           ORDER BY e.ts_recepcion DESC, e.id_estado DESC) AS rn"
        " FROM estados_nodo e WHERE e.id_envio = %s AND e.bat IS NOT NULL"
        ") t WHERE rn = 1"), (id_envio,))}

    # Última telemetría recibida de cada nodo
    ultima_tele = {int(r["nodo_id"]): r["ultimo"] for r in consultar(conn, (
        "SELECT nodo_id, MAX(ts_recepcion) AS ultimo FROM mediciones"
        " WHERE id_envio = %s GROUP BY nodo_id"), (id_envio,))}

    # Última batería por telemetría
    bat_tele: Dict[int, Any] = {}
    id_bat = catalogo.id_variable("bat")
    if id_bat is not None:
        bat_tele = {int(r["nodo_id"]): r for r in consultar(conn, (
            "SELECT nodo_id, valor, ts_recepcion FROM ("
            " SELECT m.nodo_id, m.valor, m.ts_recepcion,"
            "        ROW_NUMBER() OVER (PARTITION BY m.nodo_id"
            "                           ORDER BY m.ts_recepcion DESC, m.ts_nodo DESC, m.seq DESC) AS rn"
            " FROM mediciones m WHERE m.id_envio = %s AND m.id_variable = %s"
            ") t WHERE rn = 1"), (id_envio, id_bat))}

    # sin_comunicacion del nodo 5 en las últimas 24 h, la más reciente por nodo perdido
    sin_com: Dict[int, Any] = {}
    for r in consultar(conn, (
            "SELECT valor, umbral, ts_recepcion FROM alarmas"
            " WHERE id_envio = %s AND nodo_id = %s AND tipo = %s AND ts_recepcion >= %s"
            " AND valor IS NOT NULL ORDER BY ts_recepcion DESC, id_alarma DESC LIMIT 1000"),
            (id_envio, NODO_ACTUADORES, TIPO_SIN_COMUNICACION, ahora - VENTANA_24H)):
        sin_com.setdefault(int(r["valor"]), r)

    salida = []
    for nodo_id, nombre in nombres.items():
        est = ultimos.get(nodo_id)
        t_tele = ultima_tele.get(nodo_id)
        t_est = est["ts_recepcion"] if est else None
        ultimo = _mas_nuevo(t_tele, t_est)
        segundos = None if ultimo is None else round((ahora - ultimo).total_seconds(), 1)

        # El LWT deja al nodo fuera de línea hasta que vuelva a mandar algo
        lwt = est is not None and est["estado"] == ESTADO_LWT and (t_tele is None or t_est >= t_tele)
        en_linea = segundos is not None and segundos <= en_linea_seg and not lwt

        bat = None
        bt, be = bat_tele.get(nodo_id), bat_estado.get(nodo_id)
        if bt and (not be or bt["ts_recepcion"] >= be["ts_recepcion"]):
            bat = _num(bt["valor"])
        elif be:
            bat = _num(be["bat"])

        sc = sin_com.get(nodo_id)
        activa = sc is not None and (ultimo is None or sc["ts_recepcion"] > ultimo)
        salida.append({
            "nodo_id": nodo_id, "nombre": nombre,
            "ultimo_estado": None if est is None else {
                "estado": est["estado"], "ts_nodo": a_iso_z(est["ts_nodo"]),
                "ts_recepcion": a_iso_z(est["ts_recepcion"])},
            "ultimo_mensaje": a_iso_z(ultimo), "segundos_desde": segundos, "bat": bat,
            "en_linea": en_linea,
            "sin_comunicacion": {"activa": activa,
                                 "ts": a_iso_z(sc["ts_recepcion"]) if activa else None,
                                 "umbral": _num(sc["umbral"]) if activa else None},
        })
    return salida


@router.get(
    "/nodos/estado",
    response_model=RespuestaNodosEstado,
    summary="Estado actual de cada nodo",
    description=(
        "Un registro por nodo de la tabla nodos:\n\n"
        "- `ultimo_estado`: el último de estados_nodo (por ts_recepcion).\n"
        "- `ultimo_mensaje` y `segundos_desde`: la recepción más reciente de telemetría o estado.\n"
        "- `bat`: la última batería, de telemetría o de estado (la más nueva).\n"
        "- `en_linea`: último mensaje hace ≤ EN_LINEA_SEG segundos (120 por defecto) y sin un "
        "`desconexion_anormal` (LWT) posterior a la última telemetría.\n"
        "- `sin_comunicacion.activa`: el nodo 5 mandó una alarma sin_comunicacion con valor = este "
        "nodo en las últimas 24 h, después del último mensaje del nodo."
    ),
    responses=RESPUESTAS,
)
def estado_nodos(conn=Depends(obtener_conexion)):
    id_envio, codigo = envio_activo(conn)
    ahora = ahora_utc()
    return {"envio": codigo, "hora_utc": a_iso_z(ahora), "en_linea_seg": obtener_config().en_linea_seg,
            "nodos": calcular_estado_nodos(conn, id_envio, ahora)}


# ----------------------------------------------------------------- mediciones

@router.get(
    "/mediciones",
    response_model=RespuestaMediciones,
    summary="Mediciones, de la más vieja a la más nueva",
    description=(
        "Mediciones del envío activo en orden ascendente por ts_nodo (la hora del nodo).\n\n"
        "- Con `desde`: las primeras `limite` a partir de esa hora.\n"
        "- Sin `desde`: las **últimas** `limite`, también en orden ascendente.\n"
        "- `desde`/`hasta` en ISO 8601 (sin zona = UTC) y se comparan con ts_nodo.\n"
        "- `limite`: 500 por defecto, máximo 5000."
    ),
    responses=RESPUESTAS,
)
def mediciones(
    nodo_id: Optional[int] = Query(None, ge=1, le=255, description="Filtrar por nodo"),
    variable: Optional[str] = Query(None, max_length=32, description="Filtrar por variable (temp, hum, ...)"),
    desde: Optional[str] = Query(None, description="Desde esta hora del nodo (ISO 8601, UTC)",
                                 examples=["2026-11-28T18:00:00Z"]),
    hasta: Optional[str] = Query(None, description="Hasta esta hora del nodo (ISO 8601, UTC)",
                                 examples=["2026-11-28T20:00:00Z"]),
    limite: int = Query(500, ge=1, le=5000, description="Número de filas (1 a 5000)"),
    conn=Depends(obtener_conexion),
):
    ts_desde, ts_hasta = parsear_fecha("desde", desde), parsear_fecha("hasta", hasta)
    validar_rango(ts_desde, ts_hasta)
    id_envio, codigo = envio_activo(conn)
    where = " WHERE m.id_envio = %s"
    params: List[Any] = [id_envio]
    if nodo_id is not None:
        where += " AND m.nodo_id = %s"
        params.append(nodo_id)
    if variable:
        where += " AND m.id_variable = %s"
        params.append(exigir_variable(variable)["id_variable"])
    if ts_desde is not None:
        where += " AND m.ts_nodo >= %s"
        params.append(ts_desde)
    if ts_hasta is not None:
        where += " AND m.ts_nodo <= %s"
        params.append(ts_hasta)
    base = ("SELECT m.nodo_id, m.id_variable, v.nombre AS variable, v.unidad, m.valor, m.seq, m.sync,"
            " m.ts_nodo, m.ts_recepcion"
            " FROM mediciones m JOIN variables v ON v.id_variable = m.id_variable" + where)
    if ts_desde is not None:
        sql = base + " ORDER BY " + ORDEN_ASC + " LIMIT %s"
    else:
        # las últimas `limite`, volteadas a orden ascendente
        sql = ("SELECT * FROM (" + base + " ORDER BY " + ORDEN_DESC + " LIMIT %s) m"
               " ORDER BY " + ORDEN_ASC)
    params.append(limite)
    lecturas = [fila_lectura(r) for r in consultar(conn, sql, tuple(params))]
    return {"envio": codigo, "total": len(lecturas), "mediciones": lecturas}


# ----------------------------------------------------------------- series

@router.get(
    "/series",
    response_model=RespuestaSeries,
    summary="Serie agregada por minuto u hora",
    description=(
        "MIN, MAX, promedio y número de lecturas de una variable, por nodo y por intervalo "
        "(ts_nodo truncado al minuto o a la hora).\n\n"
        "- `intervalo`: `minuto` (por defecto las últimas 6 h, máximo 48 h) u `hora` (por defecto "
        "los últimos 7 días, máximo 90 días).\n"
        "- `desde`/`hasta` en ISO 8601 (sin zona = UTC); si se pasa el máximo responde 422."
    ),
    responses=RESPUESTAS,
)
def series(
    variable: str = Query("temp", max_length=32, description="Variable (temp, hum, bat, ...)"),
    intervalo: str = Query("minuto", description="minuto u hora"),
    desde: Optional[str] = Query(None, description="Desde (ISO 8601, UTC), se compara con ts_nodo",
                                 examples=["2026-11-28T14:00:00Z"]),
    hasta: Optional[str] = Query(None, description="Hasta (ISO 8601, UTC); por defecto ahora",
                                 examples=["2026-11-28T20:00:00Z"]),
    conn=Depends(obtener_conexion),
):
    ts_desde, ts_hasta = parsear_fecha("desde", desde), parsear_fecha("hasta", hasta)
    formato, ts_desde, ts_hasta = rango_series(intervalo, ts_desde, ts_hasta, ahora_utc())
    id_envio, codigo = envio_activo(conn)
    var = exigir_variable(variable)
    nombres = _nombres(conn)
    # Se agrupa por el alias `periodo` (la misma expresión del SELECT): válido con ONLY_FULL_GROUP_BY
    filas = consultar(conn, (
        "SELECT m.nodo_id, DATE_FORMAT(m.ts_nodo, %s) AS periodo,"
        " MIN(m.valor) AS minimo, MAX(m.valor) AS maximo, AVG(m.valor) AS promedio, COUNT(*) AS n"
        " FROM mediciones m"
        " WHERE m.id_envio = %s AND m.id_variable = %s AND m.ts_nodo >= %s AND m.ts_nodo <= %s"
        " GROUP BY m.nodo_id, periodo"
        " ORDER BY m.nodo_id, periodo"), (formato, id_envio, var["id_variable"], ts_desde, ts_hasta))
    por_nodo: Dict[int, Dict[str, Any]] = {}
    for r in filas:
        nodo = int(r["nodo_id"])
        serie = por_nodo.setdefault(nodo, {"nodo_id": nodo, "nombre": nombres.get(nodo, ""), "puntos": []})
        serie["puntos"].append({
            "t": a_iso_z(datetime.strptime(r["periodo"], "%Y-%m-%d %H:%M:%S")),
            "min": float(r["minimo"]), "max": float(r["maximo"]),
            "prom": round(float(r["promedio"]), 3), "n": int(r["n"]),
        })
    return {"envio": codigo, "variable": variable, "unidad": var["unidad"], "intervalo": intervalo,
            "desde": a_iso_z(ts_desde), "hasta": a_iso_z(ts_hasta), "series": list(por_nodo.values())}


# ----------------------------------------------------------------- estados

@router.get(
    "/estados",
    response_model=RespuestaEstados,
    summary="Historial de estados de los nodos",
    description="Filas de estados_nodo del envío activo, de la más reciente a la más vieja (por "
                "ts_recepcion). Incluye los latidos, el LWT `desconexion_anormal` (sin ts_nodo), "
                "`bateria_baja` y los `actuando:<tipo>` del nodo 5. Máximo 500 filas.",
    responses=RESPUESTAS,
)
def estados(
    nodo_id: Optional[int] = Query(None, ge=1, le=255, description="Filtrar por nodo"),
    limite: int = Query(50, ge=1, le=500, description="Número de filas (1 a 500)"),
    conn=Depends(obtener_conexion),
):
    id_envio, codigo = envio_activo(conn)
    sql = ("SELECT nodo_id, estado, seq, pendientes, deriva_s, bat, sync, ts_nodo, ts_recepcion"
           " FROM estados_nodo WHERE id_envio = %s")
    params: List[Any] = [id_envio]
    if nodo_id is not None:
        sql += " AND nodo_id = %s"
        params.append(nodo_id)
    sql += " ORDER BY ts_recepcion DESC, id_estado DESC LIMIT %s"
    params.append(limite)
    salida = [{
        "nodo_id": int(r["nodo_id"]), "estado": r["estado"],
        "seq": None if r["seq"] is None else int(r["seq"]),
        "pendientes": None if r["pendientes"] is None else int(r["pendientes"]),
        "deriva_s": _num(r["deriva_s"]), "bat": _num(r["bat"]),
        "sync": None if r["sync"] is None else int(r["sync"]),
        "ts_nodo": a_iso_z(r["ts_nodo"]), "ts_recepcion": a_iso_z(r["ts_recepcion"]),
    } for r in consultar(conn, sql, tuple(params))]
    return {"envio": codigo, "total": len(salida), "estados": salida}


# ----------------------------------------------------------------- resumen

@router.get(
    "/resumen",
    response_model=Resumen,
    summary="Resumen para la portada del dashboard",
    description=(
        "- `nodos_en_linea`: mismo criterio que /api/nodos/estado.\n"
        "- `temp_fuera_rango_24h`: lecturas de temp < 20 o > 27 °C recibidas en las últimas 24 h "
        "(por ts_recepcion), total y por nodo.\n"
        "- `alarmas_24h`: alarmas recibidas en las últimas 24 h, por tipo.\n"
        "- `ultima_temp`: la última temp de cada nodo (por ts_nodo)."
    ),
    responses=RESPUESTAS,
)
def resumen(conn=Depends(obtener_conexion)):
    id_envio, codigo = envio_activo(conn)
    ahora = ahora_utc()
    desde_24h = ahora - VENTANA_24H
    nodos = calcular_estado_nodos(conn, id_envio, ahora)
    nombres = {n["nodo_id"]: n["nombre"] for n in nodos}

    fuera: List[Dict[str, Any]] = []
    ultima_temp: List[Dict[str, Any]] = []
    id_temp = catalogo.id_variable("temp")
    if id_temp is not None:
        for r in consultar(conn, (
                "SELECT nodo_id, COUNT(*) AS n FROM mediciones"
                " WHERE id_envio = %s AND id_variable = %s AND ts_recepcion >= %s"
                " AND (valor < %s OR valor > %s)"
                " GROUP BY nodo_id ORDER BY nodo_id"), (id_envio, id_temp, desde_24h, TEMP_MIN, TEMP_MAX)):
            nodo = int(r["nodo_id"])
            fuera.append({"nodo_id": nodo, "nombre": nombres.get(nodo, ""), "n": int(r["n"])})
        for r in consultar(conn, (
                "SELECT nodo_id, valor, ts_nodo FROM ("
                " SELECT m.nodo_id, m.valor, m.ts_nodo,"
                "        ROW_NUMBER() OVER (PARTITION BY m.nodo_id"
                "                           ORDER BY m.ts_nodo DESC, m.ts_recepcion DESC, m.seq DESC) AS rn"
                " FROM mediciones m WHERE m.id_envio = %s AND m.id_variable = %s"
                ") t WHERE rn = 1 ORDER BY nodo_id"), (id_envio, id_temp)):
            nodo = int(r["nodo_id"])
            ultima_temp.append({"nodo_id": nodo, "nombre": nombres.get(nodo, ""),
                                "valor": float(r["valor"]), "ts_nodo": a_iso_z(r["ts_nodo"])})

    por_tipo = {r["tipo"]: int(r["n"]) for r in consultar(conn, (
        "SELECT tipo, COUNT(*) AS n FROM alarmas WHERE id_envio = %s AND ts_recepcion >= %s"
        " GROUP BY tipo ORDER BY tipo"), (id_envio, desde_24h))}

    return {
        "envio": codigo, "hora_utc": a_iso_z(ahora), "desde_24h": a_iso_z(desde_24h),
        "nodos_total": len(nodos), "nodos_en_linea": sum(1 for n in nodos if n["en_linea"]),
        "temp_fuera_rango_24h": {"minimo": TEMP_MIN, "maximo": TEMP_MAX,
                                 "total": sum(f["n"] for f in fuera), "por_nodo": fuera},
        "alarmas_24h": {"total": sum(por_tipo.values()), "por_tipo": por_tipo},
        "ultima_temp": ultima_temp,
    }

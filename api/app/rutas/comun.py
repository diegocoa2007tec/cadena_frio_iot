"""Piezas comunes de las rutas que escriben."""
import logging
from typing import Any, Optional

from fastapi import HTTPException

from ..catalogo import CatalogoNoDisponible, catalogo
from ..validacion import recortar, serializar_linea

log = logging.getLogger("api.rutas")

MENSAJE_500 = "error interno al guardar en la base de datos"


def exigir_catalogo(conn) -> int:
    """Regresa el id del envío activo o responde 503 si el catálogo no está listo."""
    try:
        catalogo.asegurar(conn)
        return catalogo.id_envio
    except CatalogoNoDisponible as e:
        log.error("POST rechazado, catálogo no disponible: %s", e)
        raise HTTPException(status_code=503, detail="catálogo no disponible: {}".format(e))


def nodo_existe(conn, nodo_id: Optional[int]) -> bool:
    if nodo_id is None:
        return False
    if nodo_id in catalogo.nodos:
        return True
    catalogo.recargar(conn, "nodo_id={} no está en el cache".format(nodo_id))
    return nodo_id in catalogo.nodos


def insertar_rechazo(cur, id_envio: int, nodo_id: Any, topico: Optional[str],
                     linea: Any, motivo: str, ts_recepcion) -> None:
    nodo = nodo_id if isinstance(nodo_id, int) and not isinstance(nodo_id, bool) else None
    cur.execute(
        "INSERT INTO registros_rechazados (id_envio, nodo_id, topico, linea, motivo, ts_recepcion) "
        "VALUES (%s, %s, %s, %s, %s, %s)",
        (id_envio, nodo, recortar(topico, 255) if topico else None,
         serializar_linea(linea), recortar(motivo, 255), ts_recepcion),
    )

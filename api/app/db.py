"""Conexión a MySQL con PyMySQL. Este es el ÚNICO módulo del proyecto que
habla con la base de datos.

- Una conexión por request (dependencia `obtener_conexion`).
- autocommit apagado: cada POST es una sola transacción.
- La sesión se fija en UTC (`SET time_zone='+00:00'`) por si acaso; de todos
  modos las horas se calculan en Python.
- Sin CLIENT.FOUND_ROWS (no se usa rowcount de UPDATE en ningún lado).
"""
import logging
from typing import Iterator

import pymysql
import pymysql.cursors
from fastapi import HTTPException

from .config import obtener_config

log = logging.getLogger("api.db")

ERR_DUPLICADO = 1062


def conectar(timeout: int = 5) -> pymysql.connections.Connection:
    cfg = obtener_config()
    return pymysql.connect(
        host=cfg.db_host,
        port=cfg.db_port,
        user=cfg.db_user,
        password=cfg.db_password,
        database=cfg.db_name,
        charset="utf8mb4",
        autocommit=False,
        cursorclass=pymysql.cursors.DictCursor,
        connect_timeout=timeout,
        read_timeout=15,
        write_timeout=15,
        init_command="SET time_zone='+00:00'",
    )


def obtener_conexion() -> Iterator[pymysql.connections.Connection]:
    """Dependencia de FastAPI: abre una conexión y la cierra al final.

    Si no se puede conectar responde 503 sin exponer detalles.
    Cerrar sin commit descarta la transacción (rollback implícito).
    """
    try:
        conn = conectar()
    except pymysql.MySQLError as e:
        log.error("no se pudo conectar a MySQL: %s", e)
        raise HTTPException(status_code=503, detail="base de datos no disponible")
    try:
        yield conn
    finally:
        try:
            conn.close()
        except Exception:  # noqa: BLE001
            pass


def es_duplicado(e: Exception) -> bool:
    return isinstance(e, pymysql.err.IntegrityError) and bool(e.args) and e.args[0] == ERR_DUPLICADO

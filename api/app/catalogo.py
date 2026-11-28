"""Cache en memoria del catálogo: envío activo, nodos, variables y el sensor
que corresponde a cada (nodo, variable).

Se carga al arrancar. Si falla (base caída, tablas sin crear, envío
inexistente), la API arranca igual y /api/health lo reporta. Se recarga
cuando una búsqueda falla (con un mínimo de segundos entre recargas).
"""
import logging
import threading
import time
from typing import Any, Dict, Optional, Set, Tuple

import pymysql

from .config import obtener_config

log = logging.getLogger("api.catalogo")

SEGUNDOS_ENTRE_RECARGAS = 15.0


class CatalogoNoDisponible(Exception):
    pass


class Catalogo:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.cargado = False
        self.detalle: Optional[str] = "catálogo no cargado"
        self.envio: Optional[Dict[str, Any]] = None
        self.nodos: Set[int] = set()
        self.variables: Dict[str, Dict[str, Any]] = {}
        self.sensores: Dict[Tuple[int, str], int] = {}
        self._ultimo_intento = 0.0

    # ------------------------------------------------------------ carga
    def cargar(self, conn: "pymysql.connections.Connection") -> bool:
        """Lee el catálogo completo. Nunca lanza: guarda el error en `detalle`."""
        with self._lock:
            self._ultimo_intento = time.monotonic()
            try:
                datos = self._leer(conn)
            except pymysql.MySQLError as e:
                codigo = e.args[0] if e.args else None
                if codigo == 1146:
                    self.detalle = "faltan tablas en la base (¿se corrió sql/01_esquema.sql?)"
                else:
                    self.detalle = "error al leer el catálogo (MySQL {})".format(codigo)
                log.error("no se pudo cargar el catálogo: %s", e)
                self.cargado = False
                return False
            finally:
                try:
                    conn.commit()  # cierra la lectura para no quedarse con un snapshot viejo
                except Exception:  # noqa: BLE001
                    pass
            envio, nodos, variables, sensores = datos
            self.envio, self.nodos, self.variables, self.sensores = envio, nodos, variables, sensores
            problemas = []
            if envio is None:
                problemas.append("el envío ENVIO_ID={!r} no existe en la tabla envios".format(
                    obtener_config().envio_id))
            if not nodos or not variables or not sensores:
                problemas.append("catálogo vacío (¿se corrió sql/02_seed.sql?)")
            self.cargado = not problemas
            self.detalle = "; ".join(problemas) or None
            if self.cargado:
                log.info("catálogo cargado: envío %s (id %s, %s), %d nodos, %d variables, %d sensores",
                         envio["codigo"], envio["id_envio"], envio["estado"],
                         len(nodos), len(variables), len(sensores))
            else:
                log.error("catálogo incompleto: %s", self.detalle)
            return self.cargado

    def _leer(self, conn):
        envio_cfg = obtener_config().envio_id.strip()
        with conn.cursor() as cur:
            envio = None
            if envio_cfg:
                if envio_cfg.isdigit():
                    cur.execute("SELECT id_envio, codigo, estado FROM envios WHERE id_envio = %s",
                                (int(envio_cfg),))
                else:
                    cur.execute("SELECT id_envio, codigo, estado FROM envios WHERE codigo = %s",
                                (envio_cfg,))
                envio = cur.fetchone()
            cur.execute("SELECT nodo_id FROM nodos")
            nodos = {int(r["nodo_id"]) for r in cur.fetchall()}
            cur.execute("SELECT id_variable, nombre, unidad FROM variables")
            variables = {r["nombre"]: {"id_variable": int(r["id_variable"]), "unidad": r["unidad"]}
                         for r in cur.fetchall()}
            cur.execute(
                "SELECT s.nodo_id, v.nombre, s.id_sensor "
                "FROM sensor_variable sv "
                "JOIN sensores s ON s.id_sensor = sv.id_sensor "
                "JOIN variables v ON v.id_variable = sv.id_variable "
                "ORDER BY s.id_sensor"
            )
            sensores: Dict[Tuple[int, str], int] = {}
            for r in cur.fetchall():
                clave = (int(r["nodo_id"]), r["nombre"])
                if clave in sensores:
                    log.warning("más de un sensor para nodo=%s variable=%s; se usa id_sensor=%s",
                                clave[0], clave[1], sensores[clave])
                    continue
                sensores[clave] = int(r["id_sensor"])
        return envio, nodos, variables, sensores

    # ------------------------------------------------------------ uso
    def asegurar(self, conn) -> None:
        """Carga si no está cargado (respetando el intervalo). Lanza
        CatalogoNoDisponible si sigue sin estar listo."""
        if not self.cargado:
            self.recargar(conn, "catálogo no cargado", forzar=True)
        if not self.cargado:
            raise CatalogoNoDisponible(self.detalle or "catálogo no disponible")

    def recargar(self, conn, motivo: str, forzar: bool = False) -> bool:
        if not forzar and time.monotonic() - self._ultimo_intento < SEGUNDOS_ENTRE_RECARGAS:
            return False
        log.info("recargando catálogo: %s", motivo)
        return self.cargar(conn)

    def variables_de_nodo(self, nodo_id: int) -> Set[str]:
        return {var for (n, var) in self.sensores if n == nodo_id}

    def sensor(self, nodo_id: int, variable: str) -> Optional[int]:
        return self.sensores.get((nodo_id, variable))

    def id_variable(self, variable: str) -> Optional[int]:
        v = self.variables.get(variable)
        return v["id_variable"] if v else None

    @property
    def id_envio(self) -> int:
        if not self.envio:
            raise CatalogoNoDisponible(self.detalle or "sin envío activo")
        return int(self.envio["id_envio"])

    def resumen(self) -> Dict[str, Any]:
        return {
            "cargado": self.cargado,
            "nodos": len(self.nodos),
            "variables": len(self.variables),
            "sensores": len(self.sensores),
            "detalle": self.detalle,
        }


catalogo = Catalogo()

"""API REST de la cadena de frío. Es el único componente que toca MySQL.

Correr (desde api/):  uvicorn app.main:app --host 127.0.0.1 --port 8000
"""
import logging
import sys
import time
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .catalogo import catalogo
from .config import obtener_config
from .db import conectar
from .rutas import alarmas, consultas, dashboard, estado, telemetria

log = logging.getLogger("api")


class _FormatoUTC(logging.Formatter):
    converter = time.gmtime

    def formatTime(self, record, datefmt=None):  # noqa: N802
        t = self.converter(record.created)
        return time.strftime("%Y-%m-%dT%H:%M:%S", t) + ".{:03d}Z".format(int(record.msecs))


def configurar_logging() -> None:
    manejador = logging.StreamHandler(sys.stdout)
    manejador.setFormatter(_FormatoUTC("%(asctime)s %(levelname)s %(name)s: %(message)s"))
    raiz = logging.getLogger()
    raiz.handlers = [manejador]
    raiz.setLevel(obtener_config().log_level.upper())
    for nombre in ("uvicorn", "uvicorn.error", "uvicorn.access"):
        lg = logging.getLogger(nombre)
        lg.handlers = []
        lg.propagate = True


@asynccontextmanager
async def ciclo_de_vida(app: FastAPI):
    configurar_logging()
    cfg = obtener_config()
    log.info("arrancando API: base %s en %s:%s, ENVIO_ID=%s", cfg.db_name, cfg.db_host,
             cfg.db_port, cfg.envio_id or "(vacío)")
    if not cfg.api_key:
        log.error("API_KEY vacía: todos los POST responderán 401")
    try:
        conn = conectar(timeout=5)
        try:
            catalogo.cargar(conn)
        finally:
            conn.close()
    except Exception as e:  # noqa: BLE001
        catalogo.detalle = "no se pudo conectar a MySQL al arrancar"
        log.error("no se pudo cargar el catálogo al arrancar (la API sigue arriba): %s", e)
    yield
    log.info("API detenida")


configurar_logging()

app = FastAPI(
    title="API Cadena de Frío IoT",
    version="1.0.0",
    description=(
        "API REST del contenedor de vacunas (20 a 27 °C). Es el **único** componente que lee y "
        "escribe en MySQL: el suscriptor MQTT le manda los datos por HTTP.\n\n"
        "- Los **POST** requieren el header `X-API-Key` (botón *Authorize*).\n"
        "- Los **GET** son abiertos, de solo lectura, con límite y solo del envío activo.\n"
        "- Todas las horas están en UTC (ISO 8601 con Z)."
    ),
    lifespan=ciclo_de_vida,
    openapi_tags=[
        {"name": "Telemetría", "description": "Entrada de datos de los nodos"},
        {"name": "Alarmas", "description": "Alarmas generadas por los nodos (fase 2)"},
        {"name": "Estado de nodos", "description": "Latidos y LWT de los nodos (fase 2)"},
        {"name": "Consultas", "description": "Lectura para el dashboard (GET abiertos, envío activo, "
                                             "horas UTC con Z)"},
        {"name": "Salud", "description": "Estado de la API y de la base"},
    ],
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=obtener_config().lista_cors,
    allow_methods=["GET", "POST"],
    allow_headers=["X-API-Key", "Content-Type"],
)

app.include_router(telemetria.router, prefix="/api")
app.include_router(alarmas.router, prefix="/api")
app.include_router(estado.router, prefix="/api")
app.include_router(consultas.router, prefix="/api")
app.include_router(dashboard.router, prefix="/api")

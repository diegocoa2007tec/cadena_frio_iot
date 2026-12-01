"""Cambios del contrato v3 que se prueban SIN base de datos.

- POST /api/alarmas contra una base falsa en memoria: el umbral también
  cuenta para repetida/conflicto y un tipo fuera del contrato deja WARNING.
- WARNING de estados fuera de la lista acordada.
- Parseo y límites de desde/hasta/intervalo/limite de los GET (422).
"""
import logging
import os
import sys
from datetime import datetime, timedelta

import pymysql
import pytest
from fastapi import HTTPException

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.update({"DB_HOST": "127.0.0.1", "DB_PORT": "1", "DB_USER": "falso", "DB_PASSWORD": "falso",
                   "API_KEY": "llave-test", "ENVIO_ID": "ENV-PRUEBAS"})

from fastapi.testclient import TestClient  # noqa: E402

from app import db  # noqa: E402
from app.catalogo import catalogo  # noqa: E402
from app.main import app  # noqa: E402
from app.rutas.consultas import nodo_afectado, parsear_fecha  # noqa: E402
from app.rutas.dashboard import INTERVALOS, rango_series  # noqa: E402
from app.validacion import ESTADOS_ACORDADOS, TIPOS_ALARMA, validar_estado  # noqa: E402

H = {"X-API-Key": "llave-test"}


# ------------------------------------------------------------ base falsa de alarmas

class BaseAlarmas:
    def __init__(self):
        self.alarmas = {}
        self.rechazados = []


class CursorAlarmas:
    def __init__(self, conn):
        self.conn = conn
        self._fila = None

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def execute(self, sql, p=None):
        b = self.conn.base
        if sql.startswith("INSERT INTO alarmas"):
            id_envio, nodo, aseq, tipo, valor, umbral, sync, ts_nodo, ts_rec = p
            k = (id_envio, nodo, aseq)
            if k in b.alarmas or k in self.conn.nuevas:
                raise pymysql.err.IntegrityError(1062, "Duplicate entry for key 'uq_alarma'")
            self.conn.nuevas[k] = {"tipo": tipo, "valor": valor, "umbral": umbral, "ts_nodo": ts_nodo}
        elif sql.startswith("SELECT tipo, valor, umbral, ts_nodo FROM alarmas"):
            k = tuple(p)
            self._fila = self.conn.nuevas.get(k) or b.alarmas.get(k)
        elif sql.startswith("INSERT INTO registros_rechazados"):
            self.conn.rech.append(p)
        else:
            raise AssertionError("SQL inesperado: " + sql)

    def fetchone(self):
        return self._fila


class ConexionAlarmas:
    def __init__(self, base):
        self.base = base
        self.nuevas, self.rech = {}, []

    def cursor(self):
        return CursorAlarmas(self)

    def commit(self):
        self.base.alarmas.update(self.nuevas)
        self.base.rechazados.extend(self.rech)
        self.nuevas, self.rech = {}, []

    def rollback(self):
        self.nuevas, self.rech = {}, []

    def close(self):
        pass


class ConexionQueNoSeUsa:
    """Para los 422: si la ruta llega a consultar la base, la prueba falla."""

    def cursor(self):
        raise AssertionError("no debía consultar la base")

    def commit(self):
        pass

    def close(self):
        pass


def _catalogo_en_memoria():
    catalogo.cargado = True
    catalogo.detalle = None
    catalogo.envio = {"id_envio": 2, "codigo": "ENV-PRUEBAS", "estado": "en_transito"}
    catalogo.nodos = {1, 2, 3, 4, 5}
    catalogo.variables = {n: {"id_variable": i, "unidad": "u"} for i, n in enumerate(
        ["temp", "hum", "accel", "inclinacion", "apertura", "luz", "distancia", "presencia", "bat"], 1)}
    catalogo.sensores = {(1, "temp"): 1, (1, "hum"): 1, (1, "bat"): 7}
    catalogo._ultimo_intento = 1e18  # sin recargas durante la prueba


@pytest.fixture()
def cliente_alarmas():
    base = BaseAlarmas()
    _catalogo_en_memoria()

    def conexion_falsa():
        yield ConexionAlarmas(base)

    app.dependency_overrides[db.obtener_conexion] = conexion_falsa
    c = TestClient(app)  # sin "with": no corre el arranque
    c.base = base
    yield c
    app.dependency_overrides.clear()


@pytest.fixture()
def cliente_sin_base():
    _catalogo_en_memoria()

    def conexion_falsa():
        yield ConexionQueNoSeUsa()

    app.dependency_overrides[db.obtener_conexion] = conexion_falsa
    yield TestClient(app)
    app.dependency_overrides.clear()


ALARMA = {"nodo_id": 1, "aseq": 900001, "tipo": "temperatura", "valor": 8.6, "umbral": 8.0,
          "sync": True, "timestamp": "2026-11-28T20:07:00Z"}


# ------------------------------------------------------------ alarmas

def test_alarma_repetida_y_conflicto_por_umbral(cliente_alarmas):
    r = cliente_alarmas.post("/api/alarmas", json=ALARMA, headers=H).json()
    assert r == {"insertadas": 1, "repetidas": 0, "conflictos": 0, "rechazadas": 0}
    r = cliente_alarmas.post("/api/alarmas", json=ALARMA, headers=H).json()
    assert r == {"insertadas": 0, "repetidas": 1, "conflictos": 0, "rechazadas": 0}
    r = cliente_alarmas.post("/api/alarmas", json=dict(ALARMA, umbral=7.5), headers=H).json()
    assert r == {"insertadas": 0, "repetidas": 0, "conflictos": 1, "rechazadas": 0}
    # sin umbral contra uno guardado con umbral también es conflicto
    sin_umbral = {k: v for k, v in ALARMA.items() if k != "umbral"}
    r = cliente_alarmas.post("/api/alarmas", json=sin_umbral, headers=H).json()
    assert r["conflictos"] == 1
    # no se sobrescribe
    assert cliente_alarmas.base.alarmas[(2, 1, 900001)]["umbral"] == 8.0


def test_alarma_sin_umbral_repetida(cliente_alarmas):
    a = {"nodo_id": 3, "aseq": 7, "tipo": "apertura", "valor": 1}
    cliente_alarmas.post("/api/alarmas", json=a, headers=H)
    r = cliente_alarmas.post("/api/alarmas", json=a, headers=H).json()
    assert r["repetidas"] == 1


def test_tipo_fuera_del_contrato_deja_warning_y_se_guarda(cliente_alarmas, caplog):
    caplog.set_level(logging.WARNING)
    r = cliente_alarmas.post("/api/alarmas", json=dict(ALARMA, tipo="temp_alta"), headers=H).json()
    assert r["insertadas"] == 1
    avisos = [x for x in caplog.records if x.levelno == logging.WARNING and "temp_alta" in x.getMessage()]
    assert avisos and avisos[0].name == "api.alarmas"


def test_tipos_del_contrato_sin_warning(cliente_alarmas, caplog):
    caplog.set_level(logging.WARNING)
    for i, tipo in enumerate(TIPOS_ALARMA, 1):
        r = cliente_alarmas.post("/api/alarmas", json=dict(ALARMA, aseq=i, tipo=tipo), headers=H).json()
        assert r["insertadas"] == 1
    assert not [x for x in caplog.records if x.levelno >= logging.WARNING]


def test_listas_del_contrato():
    assert set(TIPOS_ALARMA) == {"temperatura", "apertura", "impacto", "orientacion", "bateria",
                                 "sin_comunicacion"}
    assert set(ESTADOS_ACORDADOS) == {"en_linea", "desconexion_anormal", "bateria_baja", "dormido"}


def test_nodo_afectado():
    assert nodo_afectado("sin_comunicacion", 5, 3.0) == 3
    assert nodo_afectado("sin_comunicacion", 5, None) is None
    assert nodo_afectado("temperatura", 1, 8.6) == 1


# ------------------------------------------------------------ estados

@pytest.mark.parametrize("estado", ["en_linea", "desconexion_anormal", "bateria_baja",
                                    "actuando:apertura", "actuando:impacto"])
def test_estado_acordado_sin_warning(estado, caplog):
    caplog.set_level(logging.WARNING)
    assert validar_estado({"nodo_id": 5, "estado": estado})["estado"] == estado
    assert not caplog.records


@pytest.mark.parametrize("estado", ["reiniciando", "EN_LINEA", "actuando", "actuandoapertura"])
def test_estado_fuera_de_lista_warning_pero_se_acepta(estado, caplog):
    caplog.set_level(logging.WARNING)
    assert validar_estado({"nodo_id": 5, "estado": estado})["estado"] == estado
    assert [x for x in caplog.records if x.levelno == logging.WARNING and x.name == "api.validacion"]


# ------------------------------------------------------------ parámetros (funciones)

AHORA = datetime(2026, 11, 28, 20, 0, 0)


def test_parsear_fecha():
    assert parsear_fecha("desde", None) is None
    assert parsear_fecha("desde", "  ") is None
    assert parsear_fecha("desde", "2026-11-28T20:00:00Z") == AHORA
    assert parsear_fecha("desde", "2026-11-28T20:00:00") == AHORA
    assert parsear_fecha("desde", "2026-11-28T14:00:00-06:00") == AHORA
    with pytest.raises(HTTPException) as e:
        parsear_fecha("hasta", "ayer")
    assert e.value.status_code == 422 and e.value.detail.startswith("hasta:")


def test_rango_series_por_defecto():
    fmt, d, h = rango_series("minuto", None, None, AHORA)
    assert fmt == INTERVALOS["minuto"]["formato"] and h == AHORA and d == AHORA - timedelta(hours=6)
    fmt, d, h = rango_series("hora", None, None, AHORA)
    assert fmt == "%Y-%m-%d %H:00:00" and d == AHORA - timedelta(days=7)
    # solo hasta: la ventana por defecto se cuenta desde hasta
    _, d, h = rango_series("minuto", None, AHORA - timedelta(days=1), AHORA)
    assert h - d == timedelta(hours=6)


def test_rango_series_limites():
    assert rango_series("minuto", AHORA - timedelta(hours=48), AHORA, AHORA)[1] == AHORA - timedelta(hours=48)
    assert rango_series("hora", AHORA - timedelta(days=90), AHORA, AHORA)
    for intervalo, rango, texto in (("minuto", timedelta(hours=48, seconds=1), "48 h"),
                                    ("hora", timedelta(days=90, seconds=1), "90 días")):
        with pytest.raises(HTTPException) as e:
            rango_series(intervalo, AHORA - rango, AHORA, AHORA)
        assert e.value.status_code == 422 and texto in e.value.detail
    with pytest.raises(HTTPException) as e:
        rango_series("semana", None, None, AHORA)
    assert e.value.status_code == 422 and "minuto, hora" in e.value.detail
    with pytest.raises(HTTPException) as e:
        rango_series("minuto", AHORA, AHORA - timedelta(hours=1), AHORA)
    assert e.value.status_code == 422 and "posterior" in e.value.detail


def test_formatos_de_date_format_en_lista_blanca():
    assert {k: v["formato"] for k, v in INTERVALOS.items()} == {
        "minuto": "%Y-%m-%d %H:%i:00", "hora": "%Y-%m-%d %H:00:00"}


# ------------------------------------------------------------ parámetros (rutas, 422)

@pytest.mark.parametrize("url,texto", [
    ("/api/series?intervalo=semana", "intervalo"),
    ("/api/series?intervalo=minuto&desde=2026-11-25T00:00:00Z&hasta=2026-11-28T00:00:00Z", "48 h"),
    ("/api/series?intervalo=hora&desde=2026-01-01T00:00:00Z&hasta=2026-11-28T00:00:00Z", "90 días"),
    ("/api/series?desde=no-es-fecha", "desde:"),
    ("/api/series?hasta=2026-13-01T00:00:00Z", "hasta:"),
    ("/api/series?desde=2026-11-28T10:00:00Z&hasta=2026-11-28T09:00:00Z", "posterior"),
    ("/api/series?variable=xyz&desde=2026-11-28T09:00:00Z&hasta=2026-11-28T10:00:00Z", "variable desconocida"),
    ("/api/mediciones?desde=ayer", "desde:"),
    ("/api/mediciones?desde=2026-11-28T10:00:00Z&hasta=2026-11-28T09:00:00Z", "posterior"),
    ("/api/mediciones?variable=distancia_x", "variable desconocida"),
    ("/api/alarmas?desde=hoy", "desde:"),
])
def test_parametros_invalidos_dan_422_con_motivo(cliente_sin_base, url, texto):
    r = cliente_sin_base.get(url)
    assert r.status_code == 422, r.text
    assert texto in str(r.json()["detail"])


@pytest.mark.parametrize("url", [
    "/api/mediciones?limite=0", "/api/mediciones?limite=5001", "/api/mediciones?nodo_id=0",
    "/api/alarmas?limite=501", "/api/alarmas?nodo_id=256", "/api/alarmas?tipo=" + "x" * 41,
    "/api/estados?limite=0", "/api/estados?limite=501",
])
def test_limites_de_query_dan_422(cliente_sin_base, url):
    assert cliente_sin_base.get(url).status_code == 422


def test_catalogo_no_disponible_da_503(cliente_sin_base):
    catalogo.cargado = False
    catalogo.detalle = "prueba"
    catalogo._ultimo_intento = 1e18
    catalogo.recargar = lambda *a, **k: False  # noqa: E731  (no intenta leer la base)
    try:
        for url in ("/api/nodos/estado", "/api/series", "/api/estados", "/api/resumen", "/api/mediciones"):
            r = cliente_sin_base.get(url)
            assert r.status_code == 503 and "catálogo no disponible" in r.json()["detail"]
    finally:
        del catalogo.recargar


def test_sin_base_da_503():
    # DB_PORT=1: la conexión real falla y la dependencia responde 503
    app.dependency_overrides.clear()
    c = TestClient(app)
    for url in ("/api/nodos/estado", "/api/nodos/ultima", "/api/mediciones", "/api/series",
                "/api/alarmas", "/api/estados", "/api/resumen"):
        r = c.get(url)
        assert r.status_code == 503 and r.json()["detail"] == "base de datos no disponible"


def test_openapi_trae_las_rutas_y_ejemplos():
    esquema = TestClient(app).get("/openapi.json").json()
    for ruta in ("/api/nodos/estado", "/api/nodos/ultima", "/api/mediciones", "/api/series",
                 "/api/alarmas", "/api/estados", "/api/resumen"):
        op = esquema["paths"][ruta]["get"]
        assert op["summary"] and op["description"]
        ref = op["responses"]["200"]["content"]["application/json"]["schema"]["$ref"].split("/")[-1]
        assert "example" in esquema["components"]["schemas"][ref], ref

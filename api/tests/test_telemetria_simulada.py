"""POST /api/telemetria contra una base FALSA en memoria (no se conecta a MySQL).

Simula el UNIQUE uq_medicion con el error 1062 para revisar insertadas,
repetidas, conflictos, rechazadas e ignoradas.
"""
import os
import sys

import pymysql
import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.update({"DB_HOST": "127.0.0.1", "DB_PORT": "1", "DB_USER": "falso", "DB_PASSWORD": "falso",
                   "API_KEY": "llave-test", "ENVIO_ID": "ENV-PRUEBAS"})

from fastapi.testclient import TestClient  # noqa: E402

from app import db  # noqa: E402
from app.catalogo import catalogo  # noqa: E402
from app.main import app  # noqa: E402


class BaseFalsa:
    def __init__(self):
        self.mediciones = {}
        self.rechazados = []
        self.pendientes_med = {}
        self.pendientes_rech = []


class CursorFalso:
    def __init__(self, conn):
        self.conn = conn
        self._fila = None

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def execute(self, sql, p=None):
        b = self.conn.base
        if sql.startswith("INSERT INTO mediciones"):
            id_envio, id_sensor, id_variable, nodo, valor, seq, sync, ts_nodo, ts_rec = p
            k = (id_envio, nodo, seq, id_variable)
            if k in b.mediciones or k in self.conn.med:
                raise pymysql.err.IntegrityError(1062, "Duplicate entry for key 'uq_medicion'")
            self.conn.med[k] = {"valor": valor, "ts_nodo": ts_nodo, "id_sensor": id_sensor}
        elif sql.startswith("SELECT valor, ts_nodo FROM mediciones"):
            k = tuple(p)
            self._fila = self.conn.med.get(k) or b.mediciones.get(k)
        elif sql.startswith("INSERT INTO registros_rechazados"):
            self.conn.rech.append(p)
        else:
            raise AssertionError("SQL inesperado: " + sql)

    def fetchone(self):
        return self._fila


class ConexionFalsa:
    def __init__(self, base):
        self.base = base
        self.med, self.rech = {}, []

    def cursor(self):
        return CursorFalso(self)

    def commit(self):
        self.base.mediciones.update(self.med)
        self.base.rechazados.extend(self.rech)
        self.med, self.rech = {}, []

    def rollback(self):
        self.med, self.rech = {}, []

    def close(self):
        pass


@pytest.fixture()
def cliente():
    base = BaseFalsa()
    catalogo.cargado = True
    catalogo.detalle = None
    catalogo.envio = {"id_envio": 2, "codigo": "ENV-PRUEBAS", "estado": "en_transito"}
    catalogo.nodos = {1, 2, 3, 4, 5}
    catalogo.variables = {n: {"id_variable": i, "unidad": "u"} for i, n in enumerate(
        ["temp", "hum", "accel", "inclinacion", "apertura", "luz", "distancia", "presencia", "bat"], 1)}
    catalogo.sensores = {(1, "temp"): 1, (1, "hum"): 1, (1, "bat"): 7, (3, "apertura"): 3,
                         (3, "luz"): 4, (3, "bat"): 9}
    catalogo._ultimo_intento = 1e18  # sin recargas durante la prueba

    def conexion_falsa():
        yield ConexionFalsa(base)

    app.dependency_overrides[db.obtener_conexion] = conexion_falsa
    c = TestClient(app)  # sin "with": no corre el arranque (no intenta conectar)
    c.base = base
    yield c
    app.dependency_overrides.clear()


H = {"X-API-Key": "llave-test"}
VALIDO = {"nodo_id": 1, "lineas": [
    {"nodo_id": 1, "seq": 900001, "timestamp": "2026-11-26T20:00:00Z", "sync": True,
     "temp": 4.6, "hum": 61.2, "bat": 3.91},
    {"nodo_id": 1, "seq": 900002, "timestamp": "2026-11-26T20:00:10Z", "sync": True,
     "temp": 4.7, "hum": 61.0, "bat": 3.91},
]}


def test_sin_llave_401(cliente):
    assert cliente.post("/api/telemetria", json=VALIDO).status_code == 401


def test_flujo_pruebas_1_2_2b_3(cliente):
    r = cliente.post("/api/telemetria", json=VALIDO, headers=H).json()
    assert r == {"insertadas": 6, "repetidas": 0, "conflictos": 0, "rechazadas": 0, "ignoradas": 0}
    assert cliente.base.mediciones[(2, 1, 900001, 9)]["id_sensor"] == 7

    r = cliente.post("/api/telemetria", json=VALIDO, headers=H).json()
    assert r == {"insertadas": 0, "repetidas": 6, "conflictos": 0, "rechazadas": 0, "ignoradas": 0}

    conflicto = {"nodo_id": 1, "lineas": [
        {"nodo_id": 1, "seq": 900001, "timestamp": "2026-11-26T20:00:00Z", "sync": True, "temp": 9.9}]}
    r = cliente.post("/api/telemetria", json=conflicto, headers=H).json()
    assert r["conflictos"] == 1 and r["insertadas"] == 0
    assert cliente.base.mediciones[(2, 1, 900001, 1)]["valor"] == 4.6

    mixto = {"nodo_id": 1, "lineas": [
        {"nodo_id": 1, "seq": 900003, "timestamp": "2026-11-26T20:00:20Z", "temp": 4.8, "hum": 60, "bat": 3.9},
        {"nodo_id": 1, "seq": 900004, "timestamp": "2026-11-26T20:00:30Z", "temp": 4.9, "hum": 60, "bat": 3.9},
        {"nodo_id": 1, "seq": 900005, "timestamp": "2026-11-26T20:00:40Z", "temp": 5.0, "hum": 140, "bat": 3.9},
    ]}
    r = cliente.post("/api/telemetria", json=mixto, headers=H).json()
    assert r == {"insertadas": 6, "repetidas": 0, "conflictos": 0, "rechazadas": 1, "ignoradas": 0}
    assert len(cliente.base.rechazados) == 1
    assert "hum=140" in cliente.base.rechazados[0][4]


def test_ignoradas_y_booleanos(cliente):
    cuerpo = {"nodo_id": 3, "lineas": [
        {"nodo_id": 3, "seq": 5, "timestamp": "2026-11-26T20:00:00Z", "apertura": True,
         "luz": False, "bat": 3.8, "temp": 4.0, "rssi": -60}]}
    r = cliente.post("/api/telemetria", json=cuerpo, headers=H).json()
    assert r == {"insertadas": 3, "repetidas": 0, "conflictos": 0, "rechazadas": 0, "ignoradas": 2}
    assert cliente.base.mediciones[(2, 3, 5, 5)]["valor"] == 1.0


def test_nodo_desconocido_se_rechaza(cliente):
    cuerpo = {"nodo_id": 9, "lineas": [{"nodo_id": 9, "seq": 1, "timestamp": "2026-11-26T20:00:00Z"}]}
    r = cliente.post("/api/telemetria", json=cuerpo, headers=H).json()
    assert r["rechazadas"] == 1 and r["insertadas"] == 0


def test_error_mysql_da_500_sin_sql(cliente, monkeypatch):
    def falla(self, sql, p=None):
        raise pymysql.err.OperationalError(1205, "Lock wait timeout; SELECT secreto")
    monkeypatch.setattr(CursorFalso, "execute", falla)
    r = cliente.post("/api/telemetria", json=VALIDO, headers=H)
    assert r.status_code == 500 and "secreto" not in r.text

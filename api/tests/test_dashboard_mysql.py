"""Rutas del dashboard contra un MySQL LOCAL desechable.

- Se salta completo si no existe api/tests/.env.test (ver .env.test.example).
- Solo acepta host localhost o 127.0.0.1 y la base de nombre fijo
  `cadenafrio_test`: la BORRA, la crea, corre 01, 02 y 03 (03 dos veces),
  siembra datos con POST reales a la API y al final la borra.
- Correr (desde api/):  .venv/bin/python -m pytest -m mysql -v tests/test_dashboard_mysql.py
"""
import os
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

RUTA_ENV_TEST = Path(__file__).resolve().parent / ".env.test"
RUTA_SQL = Path(__file__).resolve().parents[2] / "sql"
NOMBRE_BASE = "cadenafrio_test"
HOSTS_PERMITIDOS = ("localhost", "127.0.0.1")
LLAVE = "llave-prueba-mysql"
H = {"X-API-Key": LLAVE}
# Modo SQL por defecto de MySQL 8 (incluye ONLY_FULL_GROUP_BY), por si el local tiene otro
SQL_MODE = ("ONLY_FULL_GROUP_BY,STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,"
            "ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION")

pytestmark = [
    pytest.mark.mysql,
    pytest.mark.skipif(not RUTA_ENV_TEST.exists(), reason="no existe api/tests/.env.test"),
]

# Relaciones (nodo, sensor, variable) que deben quedar después de 03 (tabla del plan)
RELACIONES_V3 = {
    (1, 1, "temp"), (1, 1, "hum"), (1, 7, "bat"),
    (2, 12, "temp"), (2, 12, "hum"), (2, 8, "bat"),
    (3, 13, "temp"), (3, 4, "luz"), (3, 3, "apertura"), (3, 9, "bat"),
    (4, 14, "temp"), (4, 15, "accel"), (4, 15, "inclinacion"), (4, 10, "bat"),
    (5, 11, "bat"),
}

B = datetime(2026, 11, 20, 10, 0, 0)  # hora base de las lecturas (ts_nodo)


def iso(dt: datetime) -> str:
    return dt.strftime("%Y-%m-%dT%H:%M:%S") + "Z"


def isoms(dt: datetime) -> str:
    return dt.strftime("%Y-%m-%dT%H:%M:%S") + ".000Z"


def leer_env_test() -> dict:
    datos = {}
    for linea in RUTA_ENV_TEST.read_text(encoding="utf-8").splitlines():
        linea = linea.strip()
        if not linea or linea.startswith("#") or "=" not in linea:
            continue
        clave, valor = linea.split("=", 1)
        datos[clave.strip()] = valor.strip().strip('"').strip("'")
    return datos


def correr_sql(conn, nombre: str) -> None:
    """Corre un .sql completo con MULTI_STATEMENTS y consume todos los resultados."""
    texto = (RUTA_SQL / nombre).read_text(encoding="utf-8")
    with conn.cursor() as cur:
        cur.execute(texto)  # sin args: PyMySQL no interpreta los % del archivo
        while cur.nextset():
            pass


# ------------------------------------------------------------ fixtures

@pytest.fixture(scope="module")
def entorno():
    """Crea la base desechable y levanta la app conectada a ella."""
    import pymysql
    import pymysql.cursors
    from pymysql.constants import CLIENT

    cfg = leer_env_test()
    host = cfg.get("TEST_DB_HOST", "")
    if host not in HOSTS_PERMITIDOS:
        pytest.exit("ABORTADO: TEST_DB_HOST={!r}; solo se permite {}".format(host, HOSTS_PERMITIDOS), returncode=3)
    if NOMBRE_BASE != "cadenafrio_test":
        pytest.exit("ABORTADO: la base de pruebas debe llamarse exactamente cadenafrio_test", returncode=3)
    puerto = int(cfg.get("TEST_DB_PORT", "3306"))

    admin = pymysql.connect(host=host, port=puerto, user=cfg.get("TEST_DB_USER", ""),
                            password=cfg.get("TEST_DB_PASSWORD", ""), charset="utf8mb4", autocommit=True,
                            client_flag=CLIENT.MULTI_STATEMENTS, cursorclass=pymysql.cursors.DictCursor,
                            init_command="SET time_zone='+00:00'")
    try:
        yield from _preparar_y_levantar(admin, host, puerto, cfg)
    finally:
        # se borra aunque algo haya fallado a medias
        with admin.cursor() as cur:
            cur.execute("DROP DATABASE IF EXISTS cadenafrio_test")
        admin.close()


def _preparar_y_levantar(admin, host, puerto, cfg):
    with admin.cursor() as cur:
        cur.execute("DROP DATABASE IF EXISTS cadenafrio_test")
        cur.execute("CREATE DATABASE cadenafrio_test CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci")
        cur.execute("USE cadenafrio_test")
    correr_sql(admin, "01_esquema.sql")
    correr_sql(admin, "02_seed.sql")
    # Simula una base con la distribución anterior: relaciones viejas y
    # descripciones sin la marca de retirado
    with admin.cursor() as cur:
        cur.execute("INSERT INTO sensor_variable (id_sensor, id_variable) VALUES (2,3),(2,4),(5,7),(6,8)")
        cur.execute("UPDATE sensores SET modelo = 'DHT22' WHERE id_sensor = 1")
        cur.execute("UPDATE sensores SET descripcion = REPLACE(descripcion, ' (retirado 2026-11-28)', '')"
                    " WHERE id_sensor IN (2, 5, 6)")
    correr_sql(admin, "03_catalogo_v3.sql")
    correr_sql(admin, "03_catalogo_v3.sql")

    # La app, conectada a la base de prueba
    env_antes = dict(os.environ)
    os.environ.update({"DB_HOST": host, "DB_PORT": str(puerto), "DB_NAME": NOMBRE_BASE,
                       "DB_USER": cfg.get("TEST_DB_USER", ""), "DB_PASSWORD": cfg.get("TEST_DB_PASSWORD", ""),
                       "API_KEY": LLAVE, "ENVIO_ID": "ENV-PRUEBAS", "EN_LINEA_SEG": "120"})
    from fastapi.testclient import TestClient

    from app import db
    from app.catalogo import catalogo
    from app.config import obtener_config
    from app.main import app
    obtener_config.cache_clear()
    app.dependency_overrides.clear()

    conectar_original = db.conectar

    def conectar_estricto(timeout: int = 5):
        conn = conectar_original(timeout)
        with conn.cursor() as cur:
            cur.execute("SET SESSION sql_mode = %s", (SQL_MODE,))
        return conn

    mp = pytest.MonkeyPatch()
    mp.setattr(db, "conectar", conectar_estricto)
    try:
        with TestClient(app) as cliente:  # con "with": corre el arranque y carga el catálogo
            assert catalogo.cargado, catalogo.detalle
            yield {"cliente": cliente, "admin": admin}
    finally:
        mp.undo()
        os.environ.clear()
        os.environ.update(env_antes)
        obtener_config.cache_clear()
        catalogo.__init__()


def _post(c, ruta, cuerpo):
    r = c.post(ruta, json=cuerpo, headers=H)
    assert r.status_code == 200, r.text
    time.sleep(0.02)  # ts_recepcion distinto entre mensajes (DATETIME(3))
    return r.json()


def _linea(nodo, seq, dt, **valores):
    return dict({"nodo_id": nodo, "seq": seq, "timestamp": iso(dt), "sync": True}, **valores)


def _alarma(nodo, aseq, tipo, dt, valor=None, umbral=None):
    a = {"nodo_id": nodo, "aseq": aseq, "tipo": tipo, "sync": True, "timestamp": iso(dt)}
    if valor is not None:
        a["valor"] = valor
    if umbral is not None:
        a["umbral"] = umbral
    return a


@pytest.fixture(scope="module")
def datos(entorno):
    """Siembra telemetría, alarmas y estados con la API (el orden importa)."""
    c = entorno["cliente"]
    res = {}
    # sin_comunicacion del nodo 1, ANTES de su telemetría: no debe quedar activa
    res["sc1"] = _post(c, "/api/alarmas", _alarma(5, 900001, "sin_comunicacion", B - timedelta(minutes=1), 1, 35))
    # nodo 2: bateria_baja antes de su telemetría (la bat de telemetría es la más nueva)
    _post(c, "/api/estado", {"nodo_id": 2, "estado": "bateria_baja", "bat": 3.2, "sync": True,
                             "timestamp": iso(B)})
    res["n1"] = _post(c, "/api/telemetria", {"nodo_id": 1, "lineas": [
        _linea(1, 900001, B, temp=4.0, hum=60, bat=3.91),
        _linea(1, 900002, B + timedelta(seconds=30), temp=6.0, hum=60, bat=3.91),
        _linea(1, 900003, B + timedelta(minutes=1), temp=9.0, hum=61, bat=3.90),
        _linea(1, 900004, B + timedelta(hours=1), temp=5.0, hum=62, bat=3.90),
    ]})
    res["n2"] = _post(c, "/api/telemetria", {"nodo_id": 2, "lineas": [
        _linea(2, 900001, B + timedelta(seconds=10), temp=1.5, hum=55, bat=3.25, accel=1.0),
        _linea(2, 900002, B + timedelta(minutes=2), temp=3.0, hum=55, bat=3.25),
    ]})
    res["n4"] = _post(c, "/api/telemetria", {"nodo_id": 4, "lineas": [
        _linea(4, 900001, B + timedelta(seconds=15), temp=4.2, accel=1.02, inclinacion=3.0, bat=3.8),
    ]})
    res["n3"] = _post(c, "/api/telemetria", {"nodo_id": 3, "lineas": [
        _linea(3, 900001, B + timedelta(seconds=20), temp=5.5, luz=0, bat=3.7),
        _linea(3, 900002, B + timedelta(seconds=40), temp=10.0, luz=True, bat=3.7),
    ]})
    # alarmas de varios tipos
    res["a_temp"] = _post(c, "/api/alarmas", _alarma(1, 900001, "temperatura", B + timedelta(minutes=1), 9.0, 8.0))
    res["a_temp_rep"] = _post(c, "/api/alarmas", _alarma(1, 900001, "temperatura", B + timedelta(minutes=1), 9.0, 8.0))
    res["a_temp_conf"] = _post(c, "/api/alarmas", _alarma(1, 900001, "temperatura", B + timedelta(minutes=1), 9.0, 7.5))
    _post(c, "/api/alarmas", _alarma(3, 900001, "apertura", B + timedelta(seconds=40), 1, 1))
    _post(c, "/api/alarmas", _alarma(4, 900001, "impacto", B + timedelta(seconds=15), 3.5, 3.0))
    _post(c, "/api/alarmas", _alarma(2, 900001, "temp_alta", B + timedelta(seconds=10), 1.5, 2.0))
    # sin_comunicacion del nodo 3, DESPUÉS de su último mensaje
    res["sc3"] = _post(c, "/api/alarmas", _alarma(5, 900002, "sin_comunicacion", B + timedelta(minutes=5), 3, 35))
    # estados
    _post(c, "/api/estado", {"nodo_id": 1, "estado": "en_linea", "seq": 900004, "pendientes": 0,
                             "deriva_s": 0.4, "bat": 3.95, "sync": True,
                             "timestamp": iso(B + timedelta(hours=1, seconds=5))})
    _post(c, "/api/estado", {"nodo_id": 5, "estado": "actuando:apertura", "bat": 3.8, "sync": True,
                             "timestamp": iso(B + timedelta(seconds=41))})
    _post(c, "/api/estado", {"nodo_id": 4, "estado": "desconexion_anormal"})  # LWT, después de su telemetría
    return res


# ------------------------------------------------------------ SQL

def test_03_dos_veces_deja_las_relaciones_del_plan(entorno):
    with entorno["admin"].cursor() as cur:
        cur.execute("SELECT s.nodo_id, s.id_sensor, v.nombre FROM sensor_variable sv"
                    " JOIN sensores s ON s.id_sensor = sv.id_sensor"
                    " JOIN variables v ON v.id_variable = sv.id_variable")
        relaciones = {(r["nodo_id"], r["id_sensor"], r["nombre"]) for r in cur.fetchall()}
        cur.execute("SELECT id_sensor, modelo, descripcion FROM sensores ORDER BY id_sensor")
        sensores = {r["id_sensor"]: r for r in cur.fetchall()}
        cur.execute("SELECT nodo_id, nombre FROM nodos ORDER BY nodo_id")
        nodos = {r["nodo_id"]: r["nombre"] for r in cur.fetchall()}
    assert relaciones == RELACIONES_V3
    assert sorted(sensores) == list(range(1, 16))
    assert sensores[1]["modelo"] == "DHT11"
    assert sensores[15]["modelo"] == "ADXL335" and "CD4052" in sensores[15]["descripcion"]
    for i in (12, 13, 14):
        assert sensores[i]["modelo"] == "por definir"
    for i in (2, 5, 6):
        assert sensores[i]["descripcion"].count("(retirado 2026-11-28)") == 1
    assert nodos[1] == "Termómetro A" and nodos[5] == "Actuadores (buzzer y motor de vibración)"


# ------------------------------------------------------------ escritura (catálogo v3)

def test_siembra_y_catalogo_v3(entorno, datos):
    assert datos["n1"] == {"insertadas": 12, "repetidas": 0, "conflictos": 0, "rechazadas": 0, "ignoradas": 0}
    # temp del nodo 2 se guarda; accel del nodo 2 se ignora
    assert datos["n2"] == {"insertadas": 6, "repetidas": 0, "conflictos": 0, "rechazadas": 0, "ignoradas": 1}
    assert datos["n3"]["insertadas"] == 6 and datos["n3"]["ignoradas"] == 0
    assert datos["n4"]["insertadas"] == 4 and datos["n4"]["ignoradas"] == 0
    assert datos["a_temp"]["insertadas"] == 1
    assert datos["a_temp_rep"]["repetidas"] == 1
    assert datos["a_temp_conf"]["conflictos"] == 1
    with entorno["admin"].cursor() as cur:
        cur.execute("SELECT m.nodo_id, v.nombre, m.id_sensor FROM mediciones m"
                    " JOIN variables v ON v.id_variable = m.id_variable"
                    " WHERE m.seq = 900001 AND m.nodo_id IN (2, 4)")
        sensores = {(r["nodo_id"], r["nombre"]): r["id_sensor"] for r in cur.fetchall()}
    assert sensores[(2, "temp")] == 12 and (2, "accel") not in sensores
    assert sensores[(4, "accel")] == 15 and sensores[(4, "temp")] == 14


# ------------------------------------------------------------ GET

def test_nodos_ultima_trae_nombre(entorno, datos):
    r = entorno["cliente"].get("/api/nodos/ultima").json()
    assert r["envio"] == "ENV-PRUEBAS"
    t1 = [x for x in r["lecturas"] if x["nodo_id"] == 1 and x["variable"] == "temp"][0]
    assert t1["nombre"] == "Termómetro A" and t1["valor"] == 5.0
    assert t1["ts_nodo"] == isoms(B + timedelta(hours=1)) and t1["ts_recepcion"].endswith("Z")


def test_mediciones_orden_ascendente_y_limite(entorno, datos):
    c = entorno["cliente"]
    r = c.get("/api/mediciones", params={"nodo_id": 1, "variable": "temp"}).json()
    assert r["total"] == 4 and [m["valor"] for m in r["mediciones"]] == [4.0, 6.0, 9.0, 5.0]
    assert r["mediciones"][0]["ts_nodo"] == isoms(B) and r["mediciones"][0]["unidad"] == "°C"
    # sin desde: las ÚLTIMAS `limite`, en orden ascendente
    r = c.get("/api/mediciones", params={"nodo_id": 1, "variable": "temp", "limite": 2}).json()
    assert [m["valor"] for m in r["mediciones"]] == [9.0, 5.0]
    # con desde: las primeras a partir de desde
    r = c.get("/api/mediciones", params={"nodo_id": 1, "variable": "temp", "limite": 2,
                                         "desde": iso(B + timedelta(seconds=30))}).json()
    assert [m["valor"] for m in r["mediciones"]] == [6.0, 9.0]
    r = c.get("/api/mediciones", params={"variable": "temp", "desde": iso(B),
                                         "hasta": iso(B + timedelta(seconds=20))}).json()
    assert [(m["nodo_id"], m["valor"]) for m in r["mediciones"]] == [(1, 4.0), (2, 1.5), (4, 4.2), (3, 5.5)]
    assert c.get("/api/mediciones", params={"nodo_id": 2, "variable": "accel"}).json()["total"] == 0
    todas = c.get("/api/mediciones").json()["mediciones"]
    claves = [(m["ts_nodo"], m["ts_recepcion"], m["seq"]) for m in todas]
    assert len(todas) == 28 and claves == sorted(claves)


def test_series_por_minuto_y_hora(entorno, datos):
    c = entorno["cliente"]
    r = c.get("/api/series", params={"variable": "temp", "intervalo": "minuto", "desde": iso(B),
                                     "hasta": iso(B + timedelta(hours=2))}).json()
    assert r["unidad"] == "°C" and r["intervalo"] == "minuto"
    assert r["desde"] == isoms(B) and r["hasta"] == isoms(B + timedelta(hours=2))
    series = {s["nodo_id"]: s for s in r["series"]}
    assert sorted(series) == [1, 2, 3, 4] and series[1]["nombre"] == "Termómetro A"
    assert series[1]["puntos"] == [
        {"t": isoms(B), "min": 4.0, "max": 6.0, "prom": 5.0, "n": 2},
        {"t": isoms(B + timedelta(minutes=1)), "min": 9.0, "max": 9.0, "prom": 9.0, "n": 1},
        {"t": isoms(B + timedelta(hours=1)), "min": 5.0, "max": 5.0, "prom": 5.0, "n": 1},
    ]
    assert [(p["t"], p["n"]) for p in series[2]["puntos"]] == [(isoms(B), 1), (isoms(B + timedelta(minutes=2)), 1)]
    assert series[3]["puntos"] == [{"t": isoms(B), "min": 5.5, "max": 10.0, "prom": 7.75, "n": 2}]

    r = c.get("/api/series", params={"variable": "temp", "intervalo": "hora", "desde": iso(B),
                                     "hasta": iso(B + timedelta(hours=2))}).json()
    s1 = [s for s in r["series"] if s["nodo_id"] == 1][0]
    assert s1["puntos"] == [
        {"t": isoms(B), "min": 4.0, "max": 9.0, "prom": 6.333, "n": 3},
        {"t": isoms(B + timedelta(hours=1)), "min": 5.0, "max": 5.0, "prom": 5.0, "n": 1},
    ]
    r = c.get("/api/series", params={"variable": "bat", "intervalo": "hora", "desde": iso(B),
                                     "hasta": iso(B + timedelta(hours=2))}).json()
    assert r["unidad"] == "V" and len(r["series"]) == 4


def test_alarmas_orden_y_filtros(entorno, datos):
    c = entorno["cliente"]
    r = c.get("/api/alarmas").json()
    assert r["total"] == 6
    assert [(a["nodo_id"], a["tipo"]) for a in r["alarmas"]] == [
        (5, "sin_comunicacion"), (1, "temperatura"), (3, "apertura"), (4, "impacto"),
        (2, "temp_alta"), (5, "sin_comunicacion")]
    assert r["alarmas"][1]["umbral"] == 8.0  # el conflicto no sobrescribió
    assert [a["nodo_afectado"] for a in r["alarmas"]] == [3, 1, 3, 4, 2, 1]
    r = c.get("/api/alarmas", params={"tipo": "sin_comunicacion"}).json()
    assert [a["valor"] for a in r["alarmas"]] == [3.0, 1.0]
    assert c.get("/api/alarmas", params={"nodo_id": 5}).json()["total"] == 2
    assert c.get("/api/alarmas", params={"nodo_id": 4, "tipo": "impacto"}).json()["total"] == 1
    ahora = datetime.now(timezone.utc).replace(tzinfo=None)
    assert c.get("/api/alarmas", params={"desde": iso(ahora - timedelta(hours=1))}).json()["total"] == 6
    assert c.get("/api/alarmas", params={"desde": iso(ahora + timedelta(hours=1))}).json()["total"] == 0
    assert c.get("/api/alarmas", params={"limite": 2}).json()["total"] == 2


def test_estados_orden_descendente(entorno, datos):
    c = entorno["cliente"]
    r = c.get("/api/estados").json()
    assert [(e["nodo_id"], e["estado"]) for e in r["estados"]] == [
        (4, "desconexion_anormal"), (5, "actuando:apertura"), (1, "en_linea"), (2, "bateria_baja")]
    lwt = r["estados"][0]
    assert lwt["ts_nodo"] is None and lwt["bat"] is None and lwt["ts_recepcion"].endswith("Z")
    e1 = r["estados"][2]
    assert e1["seq"] == 900004 and e1["pendientes"] == 0 and e1["deriva_s"] == 0.4 and e1["sync"] == 1
    r = c.get("/api/estados", params={"nodo_id": 5}).json()
    assert r["total"] == 1 and r["estados"][0]["estado"] == "actuando:apertura"


def test_nodos_estado(entorno, datos):
    r = entorno["cliente"].get("/api/nodos/estado").json()
    assert r["en_linea_seg"] == 120 and r["hora_utc"].endswith("Z")
    nodos = {n["nodo_id"]: n for n in r["nodos"]}
    assert sorted(nodos) == [1, 2, 3, 4, 5]
    assert {k: n["en_linea"] for k, n in nodos.items()} == {1: True, 2: True, 3: True, 4: False, 5: True}
    assert {k: n["sin_comunicacion"]["activa"] for k, n in nodos.items()} == {
        1: False, 2: False, 3: True, 4: False, 5: False}
    assert nodos[3]["sin_comunicacion"]["umbral"] == 35.0 and nodos[3]["sin_comunicacion"]["ts"].endswith("Z")
    assert nodos[1]["sin_comunicacion"] == {"activa": False, "ts": None, "umbral": None}
    # batería: la más nueva entre telemetría y estado
    assert nodos[1]["bat"] == 3.95 and nodos[2]["bat"] == 3.25 and nodos[3]["bat"] == 3.7
    assert nodos[5]["bat"] == 3.8 and nodos[4]["bat"] == 3.8
    assert nodos[4]["ultimo_estado"]["estado"] == "desconexion_anormal"
    assert nodos[4]["ultimo_estado"]["ts_nodo"] is None
    assert nodos[3]["ultimo_estado"] is None and nodos[3]["ultimo_mensaje"].endswith("Z")
    assert nodos[5]["nombre"].startswith("Actuadores")
    for n in nodos.values():
        assert 0 <= n["segundos_desde"] < 120


def test_resumen(entorno, datos):
    r = entorno["cliente"].get("/api/resumen").json()
    assert r["nodos_total"] == 5 and r["nodos_en_linea"] == 4
    fuera = r["temp_fuera_rango_24h"]
    assert fuera["minimo"] == 20.0 and fuera["maximo"] == 25.0 and fuera["total"] == 9
    assert [(x["nodo_id"], x["n"]) for x in fuera["por_nodo"]] == [(1, 4), (2, 2), (3, 2), (4, 1)]
    assert r["alarmas_24h"] == {"total": 6, "por_tipo": {
        "apertura": 1, "impacto": 1, "sin_comunicacion": 2, "temp_alta": 1, "temperatura": 1}}
    assert [(x["nodo_id"], x["valor"]) for x in r["ultima_temp"]] == [(1, 5.0), (2, 3.0), (3, 10.0), (4, 4.2)]
    assert r["ultima_temp"][0]["ts_nodo"] == isoms(B + timedelta(hours=1))

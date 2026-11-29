"""Bloques de telemetría de más de 200 líneas: se mandan en tandas de 200 POST."""
import json
import logging

import parseo
import suscriptor
from test_procesar import PREFIJO, hacer, msg

T = PREFIJO + "/nodo_1/telemetria"


def lecturas(n, base=1000):
    return [{"nodo_id": 1, "seq": base + i, "timestamp": "2026-11-28T20:05:%02d.250Z" % (i % 60),
             "sync": True, "temp": 4.6, "bat": 3.91} for i in range(n)]


def test_partir_en_tandas():
    assert [len(t) for t in parseo.partir_en_tandas(list(range(450)), 200)] == [200, 200, 50]
    assert parseo.partir_en_tandas(list(range(200)), 200) == [list(range(200))]
    assert parseo.partir_en_tandas([], 200) == []
    assert suscriptor.TAMANO_TANDA == 200


def test_450_lineas_salen_en_tres_post(caplog):
    s, acks = hacer(200)
    lin = lecturas(450)
    m = msg(T, json.dumps(lin).encode())
    with caplog.at_level(logging.INFO, logger="suscriptor"):
        assert s.procesar(m) is True
    s._ack(m)
    assert [len(c["lineas"]) for _, c in s.api.llamadas] == [200, 200, 50]
    assert all(r == "/api/telemetria" and c["nodo_id"] == 1 for r, c in s.api.llamadas)
    # mismo orden y sin perder ni repetir líneas
    assert [l for _, c in s.api.llamadas for l in c["lineas"]] == lin
    assert acks == [10]
    tandas = [r.getMessage() for r in caplog.records if "tanda " in r.getMessage()]
    assert len(tandas) == 3
    assert "tanda 1/3 | seq=1000–1199 | 200 " in tandas[0]
    assert "tanda 2/3 | seq=1200–1399 | 200 " in tandas[1]
    assert "tanda 3/3 | seq=1400–1449 | 200 " in tandas[2]


def test_200_lineas_es_un_solo_post_sin_etiqueta_de_tanda(caplog):
    s, _ = hacer(200)
    with caplog.at_level(logging.INFO, logger="suscriptor"):
        assert s.procesar(msg(T, json.dumps(lecturas(200)).encode())) is True
    assert len(s.api.llamadas) == 1
    assert not any("tanda " in r.getMessage() for r in caplog.records)


def test_5xx_en_la_tanda_2_no_hace_ack():
    # ClienteAPI reintenta los 5xx y devuelve None solo si se apaga el proceso.
    s, acks = hacer([200, None, 200])
    m = msg(T, json.dumps(lecturas(450)).encode())
    assert s.procesar(m) is False
    assert len(s.api.llamadas) == 2          # la tanda 3 ya no se manda
    assert acks == []                        # sin ack: el broker reentrega el mensaje


def test_4xx_definitivo_en_una_tanda_sigue_y_hace_ack():
    s, _ = hacer([200, 422, 200])
    assert s.procesar(msg(T, json.dumps(lecturas(450)).encode())) is True
    assert len(s.api.llamadas) == 3


def test_reentrega_tras_apagado_vuelve_a_mandar_todo():
    s, _ = hacer([200, None])
    payload = json.dumps(lecturas(450)).encode()
    assert s.procesar(msg(T, payload)) is False
    s.api.status, s.api.llamadas = 200, []   # el broker reentrega; la API ya contesta
    assert s.procesar(msg(T, payload)) is True
    assert [len(c["lineas"]) for _, c in s.api.llamadas] == [200, 200, 50]


V3 = [
    {"nodo_id": 1, "seq": 1528, "timestamp": "2026-11-28T20:05:00.123Z", "sync": True,
     "temp": 4.6, "hum": 58.2, "bat": 3.91},
    {"nodo_id": 1, "seq": 1529, "timestamp": "2026-11-28T20:05:10Z", "sync": False,
     "temp": 4.7, "bat": 3.90},
    {"nodo_id": 1, "seq": 1530, "timestamp": "2026-11-28T20:05:20.5Z", "sync": 1,
     "temp": 4.8, "bat": 3.90},
]


def test_lista_json_formato_v3():
    s, acks = hacer(200)
    m = msg(T, json.dumps(V3).encode())
    assert s.procesar(m) is True
    s._ack(m)
    assert s.api.llamadas == [("/api/telemetria", {"nodo_id": 1, "lineas": V3})]
    assert acks == [10]


def test_ndjson_formato_v3():
    s, _ = hacer(200)
    payload = ("\n".join(json.dumps(o, separators=(",", ":")) for o in V3) + "\n").encode()
    assert s.procesar(msg(T, payload)) is True
    assert s.api.llamadas == [("/api/telemetria", {"nodo_id": 1, "lineas": V3})]
    # el suscriptor no toca timestamp ni sync: los valida la API
    assert s.api.llamadas[0][1]["lineas"][0]["timestamp"] == "2026-11-28T20:05:00.123Z"

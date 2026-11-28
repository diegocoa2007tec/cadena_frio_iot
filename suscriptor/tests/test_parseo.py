import json

import pytest

import parseo

PREFIJO = "pruebas-x9/cadenafrio/v1/contenedor_01"
TOP = parseo.Topicos(PREFIJO)

L1 = {"nodo_id": 1, "seq": 1528, "timestamp": "2026-11-26T20:05:00Z", "temp": 4.8, "hum": 61.0}
L2 = {"nodo_id": 1, "seq": 1532, "timestamp": "2026-11-26T20:05:04Z", "temp": 4.9, "hum": 60.5}


def nd(*objs):
    return "\n".join(o if isinstance(o, str) else json.dumps(o) for o in objs).encode()


def test_topico_valido():
    assert TOP.parsear(PREFIJO + "/nodo_1/telemetria") == (1, "telemetria")
    assert TOP.parsear(PREFIJO + "/nodo_12/alarma") == (12, "alarma")
    assert TOP.parsear(PREFIJO + "/nodo_5/estado") == (5, "estado")


def test_topico_ignorado():
    for t in (PREFIJO + "/config",
              PREFIJO + "/nodo_1/config",
              PREFIJO + "/nodo_x/telemetria",
              "cadenafrio/v1/contenedor_02/nodo_1/telemetria",
              PREFIJO + "/nodo_1/telemetria/extra",
              "cadenafrio/v1/contenedor_01/nodo_1/telemetria",   # sin el prefijo completo
              "pruebas-x9/cadenafrio/v1/contenedor_01X/nodo_1/telemetria"):
        assert TOP.parsear(t) is None


def test_prefijo_configurable():
    t = parseo.Topicos("  otro.equipo+raro/v1/c_7/  ")   # quita espacios y "/" final
    assert t.prefijo == "otro.equipo+raro/v1/c_7"
    assert t.suscripcion == "otro.equipo+raro/v1/c_7/#"
    assert t.parsear("otro.equipo+raro/v1/c_7/nodo_3/estado") == (3, "estado")
    assert t.parsear("otroXequipo+raro/v1/c_7/nodo_3/estado") is None   # el "." no es comodín
    with pytest.raises(ValueError):
        parseo.Topicos(" / ")


def test_ndjson_y_lineas_vacias():
    r = parseo.parsear_telemetria(nd(L1, "", "   ", L2, ""), 1)
    assert r.validas == [L1, L2]
    assert r.rechazos == []


def test_un_solo_json_aunque_tenga_saltos():
    r = parseo.parsear_telemetria(json.dumps(L1, indent=2).encode(), 1)
    assert r.validas == [L1] and not r.rechazos


def test_nodo_id_distinto_se_rechaza():
    otro = dict(L2, nodo_id=2)
    r = parseo.parsear_telemetria(nd(L1, otro), 1)
    assert r.validas == [L1]
    assert len(r.rechazos) == 1 and "no coincide" in r.rechazos[0].motivo


def test_nodo_id_faltante_o_no_entero():
    sin = {k: v for k, v in L1.items() if k != "nodo_id"}
    r = parseo.parsear_telemetria(nd(sin, dict(L1, nodo_id="1"), dict(L1, nodo_id=True)), 1)
    assert r.validas == []
    assert [x.motivo for x in r.rechazos] == ["falta nodo_id", "nodo_id no es entero", "nodo_id no es entero"]


def test_linea_invalida_y_no_objeto():
    r = parseo.parsear_telemetria(nd(L1, "{esto no es json", "[1,2]", "42"), 1)
    assert r.validas == [L1]
    motivos = [x.motivo for x in r.rechazos]
    assert motivos[0].startswith("no es JSON")
    assert motivos[1:] == ["no es un objeto JSON", "no es un objeto JSON"]


def test_no_utf8():
    r = parseo.parsear_telemetria(b"\xff\xfe\x00", 1)
    assert r.validas == [] and "UTF-8" in r.rechazos[0].motivo


def test_rango_seq():
    assert parseo.rango_seq([L1, L2]) == "seq=1528–1532"
    assert parseo.rango_seq([L2, L1]) == "seq=1528–1532"
    assert parseo.rango_seq([L1]) == "seq=1528"
    assert parseo.rango_seq([{"nodo_id": 1}]) == "seq=?"


def test_evento():
    alarma = {"nodo_id": 1, "aseq": 7, "timestamp": "2026-11-26T20:05:00Z", "sync": True,
              "tipo": "temp_alta", "valor": 9.1, "umbral": 8.0}
    assert parseo.parsear_evento(json.dumps(alarma).encode(), 1) == (alarma, None)
    lwt = {"nodo_id": 3, "estado": "desconexion_anormal"}
    assert parseo.parsear_evento(json.dumps(lwt).encode(), 3) == (lwt, None)
    obj, motivo = parseo.parsear_evento(json.dumps(lwt).encode(), 1)
    assert obj is None and "no coincide" in motivo
    obj, motivo = parseo.parsear_evento(b"hola", 1)
    assert obj is None and "JSON" in motivo

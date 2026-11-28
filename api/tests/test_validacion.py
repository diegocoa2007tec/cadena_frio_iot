"""Pruebas de funciones puras (no usan la base de datos)."""
import math
import os
import sys
from datetime import datetime

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.validacion import (RechazoLinea, a_iso_z, mismos_valores, parsear_timestamp,  # noqa: E402
                            validar_alarma, validar_estado, validar_linea, validar_valor)


def linea(**extra):
    base = {"nodo_id": 1, "seq": 900001, "timestamp": "2026-11-26T20:05:03Z", "sync": True}
    base.update(extra)
    return base


# ------------------------------------------------------------ timestamps

def test_timestamp_con_z():
    assert parsear_timestamp("2026-11-26T20:05:03Z") == datetime(2026, 11, 26, 20, 5, 3)


def test_timestamp_con_offset_se_pasa_a_utc():
    assert parsear_timestamp("2026-11-26T14:05:03-06:00") == datetime(2026, 11, 26, 20, 5, 3)


def test_timestamp_trunca_a_milisegundos():
    assert parsear_timestamp("2026-11-26T20:05:03.123456Z") == datetime(2026, 11, 26, 20, 5, 3, 123000)


def test_timestamp_decimales_raros():
    assert parsear_timestamp("2026-11-26T20:05:03.5Z") == datetime(2026, 11, 26, 20, 5, 3, 500000)


def test_timestamp_sin_zona_se_asume_utc():
    assert parsear_timestamp("2026-11-26T20:05:03") == datetime(2026, 11, 26, 20, 5, 3)


def test_timestamp_1970_se_acepta():
    assert parsear_timestamp("1970-01-01T00:00:05Z").year == 1970


@pytest.mark.parametrize("malo", ["", "ayer", "2026-13-01T00:00:00Z", 1732651503, None])
def test_timestamp_invalido(malo):
    with pytest.raises(ValueError):
        parsear_timestamp(malo)


def test_iso_z():
    assert a_iso_z(datetime(2026, 11, 26, 20, 5, 3, 120000)) == "2026-11-26T20:05:03.120Z"
    assert a_iso_z(None) is None


# ------------------------------------------------------------ rangos

@pytest.mark.parametrize("var,valor", [("temp", -40), ("temp", 80), ("temp", 4.6), ("hum", 0),
                                       ("hum", 100), ("bat", 2.5), ("bat", 4.3),
                                       ("distancia", 2), ("distancia", 400),
                                       ("inclinacion", 0), ("inclinacion", 180), ("accel", -15.2)])
def test_valores_validos(var, valor):
    assert validar_valor(var, valor) == float(valor)


@pytest.mark.parametrize("var,valor", [("temp", -40.1), ("temp", 80.5), ("hum", 140), ("hum", -1),
                                       ("bat", 2.4), ("bat", 5), ("distancia", 1), ("distancia", 401),
                                       ("inclinacion", 181), ("apertura", 2), ("luz", 0.5),
                                       ("accel", math.inf), ("accel", math.nan), ("temp", "4.5"),
                                       ("temp", None), ("temp", True)])
def test_valores_invalidos(var, valor):
    with pytest.raises(ValueError):
        validar_valor(var, valor)


def test_linea_valida():
    lv, ign = validar_linea(linea(temp=4.6, hum=61.2, bat=3.91), 1)
    assert lv.seq == 900001 and lv.sync == 1
    assert lv.valores == {"temp": 4.6, "hum": 61.2, "bat": 3.91}
    assert lv.ts_nodo == datetime(2026, 11, 26, 20, 5, 3)
    assert ign == []


def test_fuera_de_rango_rechaza_la_linea_completa():
    with pytest.raises(RechazoLinea) as e:
        validar_linea(linea(temp=4.6, hum=140, bat=3.9), 1)
    assert "hum=140" in e.value.motivo


# ------------------------------------------------------------ estructura

def test_nodo_id_distinto_al_del_bloque():
    with pytest.raises(RechazoLinea) as e:
        validar_linea(linea(nodo_id=2, temp=4.6), 1)
    assert "distinto" in e.value.motivo


@pytest.mark.parametrize("campo", ["nodo_id", "seq", "timestamp"])
def test_faltantes(campo):
    l = linea(temp=4.6)
    del l[campo]
    with pytest.raises(RechazoLinea) as e:
        validar_linea(l, 1)
    assert campo in e.value.motivo


def test_seq_negativo_o_texto():
    with pytest.raises(RechazoLinea):
        validar_linea(linea(seq=-1, temp=4.6), 1)
    with pytest.raises(RechazoLinea):
        validar_linea(linea(seq="10", temp=4.6), 1)


def test_linea_que_no_es_objeto():
    with pytest.raises(RechazoLinea):
        validar_linea("no soy json", 1)


def test_sync_ausente_y_entero():
    lv, _ = validar_linea({"nodo_id": 1, "seq": 1, "timestamp": "2026-11-26T20:05:03Z", "temp": 5}, 1)
    assert lv.sync is None
    lv, _ = validar_linea(linea(sync=0, temp=5), 1)
    assert lv.sync == 0
    with pytest.raises(RechazoLinea):
        validar_linea(linea(sync="si", temp=5), 1)


# ------------------------------------------------------------ variables ignoradas

def test_variable_desconocida_se_ignora():
    lv, ign = validar_linea(linea(temp=4.6, presion=1013), 1)
    assert lv.valores == {"temp": 4.6}
    assert ign == [("presion", "variable desconocida")]


def test_variable_que_no_le_toca_al_nodo_se_ignora():
    lv, ign = validar_linea(linea(temp=4.6, accel=1.0, distancia=9999), 1,
                            permitidas={"temp", "hum", "bat"})
    assert lv.valores == {"temp": 4.6}
    assert sorted(v for v, _ in ign) == ["accel", "distancia"]


# ------------------------------------------------------------ booleanos

@pytest.mark.parametrize("var", ["apertura", "luz", "presencia"])
def test_booleanos(var):
    assert validar_valor(var, True) == 1.0
    assert validar_valor(var, False) == 0.0
    assert validar_valor(var, 1) == 1.0
    assert validar_valor(var, 0) == 0.0


def test_linea_con_booleanos():
    l = {"nodo_id": 3, "seq": 7, "timestamp": "2026-11-26T20:05:03Z", "apertura": True,
         "luz": False, "bat": 3.8}
    lv, _ = validar_linea(l, 3)
    assert lv.valores == {"apertura": 1.0, "luz": 0.0, "bat": 3.8}


# ------------------------------------------------------------ fase 2

def test_estado_lwt_sin_timestamp():
    e = validar_estado({"nodo_id": 2, "estado": "desconexion_anormal"})
    assert e["ts_nodo"] is None and e["nodo_id"] == 2 and e["estado"] == "desconexion_anormal"


def test_alarma_valida_y_sin_aseq():
    a = validar_alarma({"nodo_id": 1, "aseq": 3, "tipo": "temp_alta", "valor": 8.6,
                        "timestamp": "2026-11-26T20:05:03Z"})
    assert a["aseq"] == 3 and a["ts_nodo"] == datetime(2026, 11, 26, 20, 5, 3)
    with pytest.raises(RechazoLinea):
        validar_alarma({"nodo_id": 1, "tipo": "temp_alta"})


def test_mismos_valores():
    assert mismos_valores(4.6, 4.6 + 1e-12)
    assert not mismos_valores(4.6, 4.7)
    assert mismos_valores(None, None)
    assert not mismos_valores(None, 1.0)

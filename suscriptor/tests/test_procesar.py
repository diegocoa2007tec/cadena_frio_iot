"""Flujo del trabajador con la API y el broker simulados: cuándo se hace ack."""
import json

import config
import suscriptor
from cliente_api import Respuesta

PREFIJO = "pruebas-x9/cadenafrio/v1/contenedor_01"


class APIFalsa:
    """status: un código fijo, o una lista de códigos por llamada (el último se repite).
    None en la lista simula a ClienteAPI.enviar devolviendo None (apagado tras 5xx)."""

    def __init__(self, status):
        self.status, self.llamadas = status, []

    def enviar(self, ruta, cuerpo, contexto=""):
        self.llamadas.append((ruta, cuerpo))
        if isinstance(self.status, list):
            st = self.status[min(len(self.llamadas), len(self.status)) - 1]
        else:
            st = self.status
        return None if st is None else Respuesta(st, '{"insertadas":1}')


def hacer(status):
    cfg = config.Config("localhost", 1883, "", "", "test", PREFIJO, "http://x", "k", 1, 1)
    s = suscriptor.Suscriptor(cfg)
    s.api = APIFalsa(status)
    s.conexion = 1
    acks = []
    s.client.ack = lambda mid, qos: acks.append(mid)
    s.client.is_connected = lambda: True
    return s, acks


def msg(topico, payload, mid=10, qos=1, conexion=1):
    return suscriptor.Mensaje(topico, payload, mid, qos, conexion)


T = PREFIJO + "/nodo_1/telemetria"
LINEAS = b'{"nodo_id":1,"seq":5}\n{"nodo_id":2,"seq":6}\nbasura\n{"nodo_id":1,"seq":7}\n'


def test_telemetria_filtra_y_hace_ack_en_2xx():
    s, acks = hacer(200)
    m = msg(T, LINEAS)
    assert s.procesar(m) is True
    s._ack(m)
    assert s.api.llamadas == [("/api/telemetria", {"nodo_id": 1, "lineas": [
        {"nodo_id": 1, "seq": 5}, {"nodo_id": 1, "seq": 7}]})]
    assert acks == [10]


def test_4xx_definitivo_hace_ack():
    s, _ = hacer(422)
    assert s.procesar(msg(T, LINEAS)) is True


def test_alarma_404_hace_ack():
    s, _ = hacer(404)
    a = {"nodo_id": 1, "aseq": 3, "tipo": "temp_alta"}
    assert s.procesar(msg(PREFIJO + "/nodo_1/alarma", json.dumps(a).encode())) is True
    assert s.api.llamadas == [("/api/alarmas", a)]


def test_config_ignorado_sin_post():
    s, _ = hacer(200)
    assert s.procesar(msg(PREFIJO + "/config", b"{}")) is True
    assert s.api.llamadas == []


def test_sin_lineas_validas_no_postea():
    s, _ = hacer(200)
    assert s.procesar(msg(T, b"basura\n")) is True and s.api.llamadas == []


def test_no_ack_si_cambio_la_conexion_o_qos0():
    s, acks = hacer(200)
    s._ack(msg(T, b"", conexion=0))
    s._ack(msg(T, b"", qos=0))
    assert acks == []


def test_sin_usuario_no_llama_username_pw_set(monkeypatch):
    llamadas = []
    monkeypatch.setattr(suscriptor.mqtt.Client, "username_pw_set",
                        lambda self, *a, **k: llamadas.append(a))
    hacer(200)
    assert llamadas == []
    cfg = config.Config("h", 1883, "u", "p", "c", PREFIJO, "http://x", "k", 1, 1)
    suscriptor.Suscriptor(cfg)
    assert llamadas == [("u", "p")]

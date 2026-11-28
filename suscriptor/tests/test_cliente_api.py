"""Prueba cliente_api contra un servidor HTTP falso local (sin API ni base reales)."""
import json
import threading
import time
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

from cliente_api import ClienteAPI


class Falso(BaseHTTPRequestHandler):
    respuestas = []   # códigos a devolver en orden; el último se repite
    recibidas = []

    def do_POST(self):
        cuerpo = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        Falso.recibidas.append((self.path, self.headers.get("X-API-Key"), json.loads(cuerpo), time.time()))
        codigo = Falso.respuestas.pop(0) if len(Falso.respuestas) > 1 else Falso.respuestas[0]
        texto = json.dumps({"insertadas": 2, "repetidas": 0, "conflictos": 0, "rechazadas": 0,
                            "ignoradas": 0} if codigo == 200 else {"detail": "error %d" % codigo})
        self.send_response(codigo)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(texto.encode())

    def log_message(self, *a):
        print("servidor falso:", self.address_string(), a[0] % a[1:])


@pytest.fixture
def servidor():
    srv = HTTPServer(("127.0.0.1", 0), Falso)  # puerto libre
    hilo = threading.Thread(target=srv.serve_forever, daemon=True)
    hilo.start()
    Falso.recibidas = []
    yield "http://127.0.0.1:%d" % srv.server_port
    srv.shutdown()
    srv.server_close()


def test_reintenta_con_500_y_para_con_200(servidor):
    Falso.respuestas = [500, 500, 200]
    api = ClienteAPI(servidor, "llave-de-prueba", timeout=2)
    cuerpo = {"nodo_id": 1, "lineas": [{"nodo_id": 1, "seq": 1}]}
    r = api.enviar("/api/telemetria", cuerpo)
    api.cerrar()
    assert r.status == 200 and json.loads(r.texto)["insertadas"] == 2
    assert len(Falso.recibidas) == 3
    assert all(k == "llave-de-prueba" and p == "/api/telemetria" and c == cuerpo
               for p, k, c, _ in Falso.recibidas)
    t = [x[3] for x in Falso.recibidas]
    assert t[1] - t[0] >= 0.9 and t[2] - t[1] >= 1.9   # backoff 1 s, 2 s


def test_4xx_no_se_reintenta(servidor):
    Falso.respuestas = [422]
    api = ClienteAPI(servidor, "llave", timeout=2)
    r = api.enviar("/api/telemetria", {"nodo_id": 1, "lineas": []})
    api.cerrar()
    assert r.status == 422 and len(Falso.recibidas) == 1


def test_401_reintenta_y_loguea_api_key(servidor, caplog):
    Falso.respuestas = [401, 200]
    api = ClienteAPI(servidor, "mala", timeout=2)
    with caplog.at_level("ERROR", logger="suscriptor.api"):
        r = api.enviar("/api/telemetria", {"nodo_id": 1, "lineas": []})
    api.cerrar()
    assert r.status == 200 and len(Falso.recibidas) == 2
    assert "API_KEY incorrecta, revisar .env" in caplog.text


def test_401_persistente_no_devuelve_respuesta(servidor):
    Falso.respuestas = [401]
    detener = threading.Event()
    api = ClienteAPI(servidor, "mala", timeout=2, detener=detener)
    threading.Timer(1.5, detener.set).start()
    assert api.enviar("/api/telemetria", {}) is None   # sin respuesta -> sin ack
    api.cerrar()
    assert len(Falso.recibidas) >= 2


def test_sin_servidor_reintenta_hasta_detener():
    detener = threading.Event()
    api = ClienteAPI("http://127.0.0.1:9", "x", timeout=0.5, detener=detener)
    threading.Timer(1.5, detener.set).start()
    assert api.enviar("/api/telemetria", {}) is None
    api.cerrar()

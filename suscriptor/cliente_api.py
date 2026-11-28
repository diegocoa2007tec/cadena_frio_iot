"""Cliente HTTP de la API (httpx). Único canal del suscriptor hacia los datos.

Reintenta sin límite, con backoff exponencial (1, 2, 4... tope backoff_max s),
cuando hay error de conexión, timeout, 5xx, 401, 408 o 429. Un 401 se
reintenta porque es un error de configuración (API_KEY), no del dato: así el
mensaje no se confirma al broker ni se pierde mientras se corrige el .env.
Cualquier otra respuesta (2xx o 4xx definitivo) se devuelve al llamador.
"""
from __future__ import annotations

import logging
import threading
from dataclasses import dataclass
from typing import Any, Optional

import httpx

log = logging.getLogger("suscriptor.api")

_REINTENTABLES_4XX = {408, 429}


@dataclass
class Respuesta:
    status: int
    texto: str

    @property
    def ok(self) -> bool:
        return 200 <= self.status < 300


class ClienteAPI:
    def __init__(self, base_url: str, api_key: str, timeout: float = 10.0,
                 backoff_max: float = 30.0, detener: Optional[threading.Event] = None):
        self.base_url = base_url.rstrip("/")
        self.backoff_max = backoff_max
        self.detener = detener or threading.Event()
        self._http = httpx.Client(
            timeout=timeout,
            headers={"X-API-Key": api_key, "Content-Type": "application/json"},
        )

    def cerrar(self) -> None:
        self._http.close()

    def enviar(self, ruta: str, cuerpo: Any, contexto: str = "") -> Optional[Respuesta]:
        """POST con reintentos. Devuelve None solo si se pidió detener el proceso."""
        url = self.base_url + ruta
        espera = 1.0
        intento = 0
        while not self.detener.is_set():
            intento += 1
            motivo = None
            try:
                r = self._http.post(url, json=cuerpo)
            except httpx.TimeoutException as e:
                motivo = "timeout (%s)" % type(e).__name__
            except httpx.HTTPError as e:
                motivo = "error de conexion (%s: %s)" % (type(e).__name__, e)
            else:
                if r.status_code == 401:
                    log.error("%s | API_KEY incorrecta, revisar .env (HTTP 401); "
                              "reintento %d en %.0f s", contexto or ruta, intento, espera)
                    if self.detener.wait(espera):
                        break
                    espera = min(espera * 2, self.backoff_max)
                    continue
                if r.status_code >= 500 or r.status_code in _REINTENTABLES_4XX:
                    motivo = "HTTP %d %s" % (r.status_code, r.text[:300])
                else:
                    return Respuesta(r.status_code, r.text)
            log.warning("%s | reintento %d en %.0f s: %s %s", contexto or ruta,
                        intento, espera, ruta, motivo)
            if self.detener.wait(espera):
                break
            espera = min(espera * 2, self.backoff_max)
        return None

"""Configuración del suscriptor, leída de suscriptor/.env (o del entorno).

El suscriptor solo necesita el broker MQTT y la URL + llave de la API.
No tiene ni debe tener credenciales de la base de datos.
"""
from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

DIRECTORIO = Path(__file__).resolve().parent
ARCHIVO_ENV = DIRECTORIO / ".env"
ARCHIVO_LOG = DIRECTORIO / "suscriptor.log"


@dataclass(frozen=True)
class Config:
    mqtt_host: str
    mqtt_port: int
    mqtt_user: str
    mqtt_password: str
    mqtt_client_id: str
    topic_prefix: str
    api_url: str
    api_key: str
    http_timeout: float
    backoff_max: float

    def resumen(self) -> str:
        """Texto seguro para el log (sin contraseña ni llave)."""
        return "broker=%s:%d usuario=%s client_id=%s prefijo=%s api=%s" % (
            self.mqtt_host, self.mqtt_port, self.mqtt_user or "(sin usuario)",
            self.mqtt_client_id, self.topic_prefix, self.api_url,
        )


def cargar() -> Config:
    load_dotenv(ARCHIVO_ENV)
    faltan = [k for k in ("API_URL", "API_KEY", "TOPIC_PREFIX") if not os.getenv(k)]
    if faltan:
        raise SystemExit("Faltan variables en %s: %s" % (ARCHIVO_ENV, ", ".join(faltan)))
    return Config(
        mqtt_host=os.getenv("MQTT_HOST", "broker.hivemq.com"),
        mqtt_port=int(os.getenv("MQTT_PORT", "1883")),
        mqtt_user=os.getenv("MQTT_USER", "").strip(),
        mqtt_password=os.getenv("MQTT_PASSWORD", ""),
        mqtt_client_id=os.getenv("MQTT_CLIENT_ID", "thermaguard-XXXX-suscriptor"),
        topic_prefix=os.getenv("TOPIC_PREFIX", "").strip().rstrip("/"),
        api_url=os.getenv("API_URL", "").rstrip("/"),
        api_key=os.getenv("API_KEY", ""),
        http_timeout=float(os.getenv("HTTP_TIMEOUT", "10")),
        backoff_max=float(os.getenv("BACKOFF_MAX", "30")),
    )

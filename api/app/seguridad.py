"""Autenticación de los POST con el header X-API-Key."""
import logging
import secrets
from typing import Optional

from fastapi import HTTPException, Security
from fastapi.security import APIKeyHeader

from .config import obtener_config

log = logging.getLogger("api.seguridad")

esquema_api_key = APIKeyHeader(
    name="X-API-Key",
    auto_error=False,
    description="Llave compartida con el suscriptor MQTT (API_KEY en api/.env).",
)


def verificar_api_key(llave: Optional[str] = Security(esquema_api_key)) -> None:
    esperada = obtener_config().api_key
    if not esperada:
        log.error("API_KEY no está configurada: se rechazan todos los POST")
        raise HTTPException(status_code=401, detail="X-API-Key inválida o ausente")
    if not llave or not secrets.compare_digest(llave.encode("utf-8"), esperada.encode("utf-8")):
        raise HTTPException(status_code=401, detail="X-API-Key inválida o ausente")

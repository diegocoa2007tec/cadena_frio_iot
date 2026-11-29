"""Configuración de la API. Se lee de variables de entorno y de api/.env.

Las variables de entorno tienen prioridad sobre el archivo .env.
"""
from functools import lru_cache
from pathlib import Path
from typing import List

from pydantic_settings import BaseSettings, SettingsConfigDict

RUTA_ENV = Path(__file__).resolve().parent.parent / ".env"


class Configuracion(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(RUTA_ENV), env_file_encoding="utf-8", extra="ignore"
    )

    db_host: str = "localhost"
    db_port: int = 3306
    db_name: str = "iot"
    db_user: str = "mcu"
    db_password: str = ""

    api_key: str = ""
    envio_id: str = ""
    cors_origins: str = "http://localhost:5173,http://localhost:3000"
    log_level: str = "INFO"
    # Segundos sin mensajes para que un nodo deje de contar como en línea
    en_linea_seg: int = 120

    @property
    def lista_cors(self) -> List[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache()
def obtener_config() -> Configuracion:
    return Configuracion()

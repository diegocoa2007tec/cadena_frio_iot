"""Modelos Pydantic de entrada y salida (aparecen documentados en /docs)."""
from typing import Any, List, Optional

from pydantic import BaseModel, ConfigDict, Field


class TelemetriaEntrada(BaseModel):
    model_config = ConfigDict(json_schema_extra={
        "example": {
            "nodo_id": 1,
            "topico": "thermaguard-XXXX/cadenafrio/v1/contenedor_01/nodo_1/telemetria",
            "lineas": [
                {"nodo_id": 1, "seq": 1528, "timestamp": "2026-11-26T20:05:00Z",
                 "sync": True, "temp": 4.6, "hum": 61.2, "bat": 3.91},
                {"nodo_id": 1, "seq": 1529, "timestamp": "2026-11-26T20:05:10Z",
                 "sync": True, "temp": 4.7, "hum": 61.0, "bat": 3.91},
            ],
        }
    })

    nodo_id: int = Field(..., ge=1, le=255, description="Nodo que manda el bloque (sale del tópico)")
    topico: Optional[str] = Field(None, max_length=255, description="Tópico MQTT de origen (opcional, para registros_rechazados)")
    lineas: List[Any] = Field(..., min_length=1, max_length=200,
                              description="Líneas del bloque. Cada una es un objeto con nodo_id, seq, "
                                          "timestamp (ISO 8601, UTC con Z), sync opcional y las variables "
                                          "del nodo. Lo que no sea objeto se rechaza.")


class RespuestaTelemetria(BaseModel):
    insertadas: int = Field(..., description="Filas nuevas guardadas (una por variable)")
    repetidas: int = Field(..., description="Filas que ya estaban guardadas igual (reenvío QoS 1)")
    conflictos: int = Field(..., description="Mismo (nodo, seq, variable) con otro valor u hora: no se sobrescribe")
    rechazadas: int = Field(..., description="Líneas completas rechazadas (van a registros_rechazados)")
    ignoradas: int = Field(..., description="Variables desconocidas o que no le tocan al nodo")


class RespuestaAlarma(BaseModel):
    insertadas: int
    repetidas: int
    conflictos: int
    rechazadas: int


class RespuestaEstado(BaseModel):
    insertadas: int
    rechazadas: int


class EnvioActivo(BaseModel):
    id_envio: int
    codigo: str
    estado: str


class Salud(BaseModel):
    status: str = Field(..., description="Siempre 'ok' si la API responde")
    db: str = Field(..., description="'ok' o 'error'")
    envio_activo: Optional[EnvioActivo] = Field(None, description="Envío configurado en ENVIO_ID, si existe")
    catalogo: dict = Field(..., description="Estado del cache del catálogo")
    hora_utc: str


class Lectura(BaseModel):
    nodo_id: int
    variable: str
    valor: float
    unidad: str
    seq: int
    sync: Optional[int] = None
    ts_nodo: str = Field(..., description="Hora del nodo, ISO 8601 UTC con Z")
    ts_recepcion: str = Field(..., description="Hora de recepción, ISO 8601 UTC con Z")


class RespuestaUltima(BaseModel):
    envio: str
    lecturas: List[Lectura]


class RespuestaMediciones(BaseModel):
    envio: str
    total: int
    mediciones: List[Lectura]


class Alarma(BaseModel):
    nodo_id: int
    aseq: int
    tipo: str
    valor: Optional[float] = None
    umbral: Optional[float] = None
    sync: Optional[int] = None
    ts_nodo: Optional[str] = None
    ts_recepcion: str


class RespuestaAlarmas(BaseModel):
    envio: str
    total: int
    alarmas: List[Alarma]

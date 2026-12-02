"""Modelos Pydantic de entrada y salida (aparecen documentados en /docs)."""
from typing import Any, Dict, List, Optional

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


_LECTURA_EJEMPLO = {"nodo_id": 1, "variable": "temp", "valor": 4.6, "unidad": "°C", "seq": 1528,
                    "sync": 1, "ts_nodo": "2026-11-28T20:05:00.000Z",
                    "ts_recepcion": "2026-11-28T20:05:01.234Z"}


class Lectura(BaseModel):
    nodo_id: int
    variable: str
    valor: float
    unidad: str
    seq: int
    sync: Optional[int] = None
    ts_nodo: str = Field(..., description="Hora del nodo, ISO 8601 UTC con Z")
    ts_recepcion: str = Field(..., description="Hora de recepción, ISO 8601 UTC con Z")


class LecturaNodo(Lectura):
    nombre: str = Field(..., description="Nombre del nodo (tabla nodos)")


class RespuestaUltima(BaseModel):
    model_config = ConfigDict(json_schema_extra={"example": {
        "envio": "ENV-PRUEBAS",
        "lecturas": [dict(_LECTURA_EJEMPLO, nombre="Termómetro A"),
                     dict(_LECTURA_EJEMPLO, nombre="Termómetro A", variable="bat", valor=3.91, unidad="V")],
    }})

    envio: str
    lecturas: List[LecturaNodo]


class RespuestaMediciones(BaseModel):
    model_config = ConfigDict(json_schema_extra={"example": {
        "envio": "ENV-PRUEBAS", "total": 2,
        "mediciones": [_LECTURA_EJEMPLO,
                       dict(_LECTURA_EJEMPLO, seq=1529, valor=4.7, ts_nodo="2026-11-28T20:05:10.000Z",
                            ts_recepcion="2026-11-28T20:05:11.002Z")],
    }})

    envio: str
    total: int
    mediciones: List[Lectura] = Field(..., description="De la más vieja a la más nueva (ts_nodo)")


class Alarma(BaseModel):
    nodo_id: int = Field(..., description="Nodo que publicó la alarma")
    aseq: int
    tipo: str
    valor: Optional[float] = None
    umbral: Optional[float] = None
    sync: Optional[int] = None
    ts_nodo: Optional[str] = None
    ts_recepcion: str
    nodo_afectado: Optional[int] = Field(
        None, description="Nodo al que se refiere la alarma: `valor` si el tipo es sin_comunicacion, "
                          "si no el propio nodo_id")


class RespuestaAlarmas(BaseModel):
    model_config = ConfigDict(json_schema_extra={"example": {
        "envio": "ENV-PRUEBAS", "total": 2,
        "alarmas": [
            {"nodo_id": 5, "aseq": 31, "tipo": "sin_comunicacion", "valor": 3.0, "umbral": 35.0,
             "sync": 1, "ts_nodo": "2026-11-28T20:09:00.000Z", "ts_recepcion": "2026-11-28T20:09:01.100Z",
             "nodo_afectado": 3},
            {"nodo_id": 1, "aseq": 12, "tipo": "temperatura", "valor": 8.6, "umbral": 8.0,
             "sync": 1, "ts_nodo": "2026-11-28T20:07:00.000Z", "ts_recepcion": "2026-11-28T20:07:00.950Z",
             "nodo_afectado": 1},
        ],
    }})

    envio: str
    total: int
    alarmas: List[Alarma] = Field(..., description="De la más reciente a la más vieja")


# ----------------------------------------------------------------- dashboard

class PuntoSerie(BaseModel):
    t: str = Field(..., description="Inicio del intervalo (minuto u hora), ISO 8601 UTC con Z")
    min: float
    max: float
    prom: float = Field(..., description="Promedio, redondeado a 3 decimales")
    n: int = Field(..., description="Número de lecturas en el intervalo")


class SerieNodo(BaseModel):
    nodo_id: int
    nombre: str
    puntos: List[PuntoSerie]


class RespuestaSeries(BaseModel):
    model_config = ConfigDict(json_schema_extra={"example": {
        "envio": "ENV-PRUEBAS", "variable": "temp", "unidad": "°C", "intervalo": "minuto",
        "desde": "2026-11-28T14:00:00.000Z", "hasta": "2026-11-28T20:00:00.000Z",
        "series": [{"nodo_id": 1, "nombre": "Termómetro A", "puntos": [
            {"t": "2026-11-28T19:58:00.000Z", "min": 4.5, "max": 4.8, "prom": 4.65, "n": 6},
            {"t": "2026-11-28T19:59:00.000Z", "min": 4.6, "max": 4.9, "prom": 4.75, "n": 6}]}],
    }})

    envio: str
    variable: str
    unidad: str
    intervalo: str = Field(..., description="minuto u hora")
    desde: str
    hasta: str
    series: List[SerieNodo] = Field(..., description="Una por nodo con datos, ordenada por nodo_id")


class EstadoFila(BaseModel):
    nodo_id: int
    estado: str = Field(..., description="en_linea, desconexion_anormal, bateria_baja, dormido o actuando:<tipo>")
    seq: Optional[int] = None
    pendientes: Optional[int] = None
    deriva_s: Optional[float] = None
    bat: Optional[float] = None
    sync: Optional[int] = None
    ts_nodo: Optional[str] = Field(None, description="NULL en el LWT (desconexion_anormal)")
    ts_recepcion: str


class RespuestaEstados(BaseModel):
    model_config = ConfigDict(json_schema_extra={"example": {
        "envio": "ENV-PRUEBAS", "total": 2,
        "estados": [
            {"nodo_id": 5, "estado": "actuando:apertura", "seq": 88, "pendientes": None, "deriva_s": None,
             "bat": 3.8, "sync": 1, "ts_nodo": "2026-11-28T20:07:01.000Z",
             "ts_recepcion": "2026-11-28T20:07:01.400Z"},
            {"nodo_id": 1, "estado": "desconexion_anormal", "seq": None, "pendientes": None,
             "deriva_s": None, "bat": None, "sync": None, "ts_nodo": None,
             "ts_recepcion": "2026-11-28T20:06:40.010Z"},
        ],
    }})

    envio: str
    total: int
    estados: List[EstadoFila] = Field(..., description="De la más reciente a la más vieja (ts_recepcion)")


class UltimoEstado(BaseModel):
    estado: str
    ts_nodo: Optional[str] = None
    ts_recepcion: str


class SinComunicacion(BaseModel):
    activa: bool = Field(..., description="El nodo 5 reportó que este nodo no se comunica, en las últimas "
                                          "24 h y después del último mensaje del nodo")
    ts: Optional[str] = Field(None, description="Recepción de esa alarma (solo si está activa)")
    umbral: Optional[float] = Field(None, description="Segundos de espera que reportó el nodo 5")


class EstadoNodo(BaseModel):
    nodo_id: int
    nombre: str
    ultimo_estado: Optional[UltimoEstado] = None
    ultimo_mensaje: Optional[str] = Field(None, description="Recepción más reciente de telemetría o estado")
    segundos_desde: Optional[float] = Field(None, description="Segundos desde ultimo_mensaje")
    bat: Optional[float] = Field(None, description="Última batería (telemetría o estado, la más nueva)")
    en_linea: bool
    sin_comunicacion: SinComunicacion


class RespuestaNodosEstado(BaseModel):
    model_config = ConfigDict(json_schema_extra={"example": {
        "envio": "ENV-PRUEBAS", "hora_utc": "2026-11-28T20:10:00.000Z", "en_linea_seg": 120,
        "nodos": [
            {"nodo_id": 1, "nombre": "Termómetro A",
             "ultimo_estado": {"estado": "en_linea", "ts_nodo": "2026-11-28T20:09:30.000Z",
                               "ts_recepcion": "2026-11-28T20:09:30.500Z"},
             "ultimo_mensaje": "2026-11-28T20:09:50.200Z", "segundos_desde": 9.8, "bat": 3.91,
             "en_linea": True, "sin_comunicacion": {"activa": False, "ts": None, "umbral": None}},
            {"nodo_id": 3, "nombre": "Termómetro + fotosensor", "ultimo_estado": None,
             "ultimo_mensaje": "2026-11-28T20:01:10.000Z", "segundos_desde": 530.0, "bat": 3.7,
             "en_linea": False,
             "sin_comunicacion": {"activa": True, "ts": "2026-11-28T20:02:00.300Z", "umbral": 35.0}},
        ],
    }})

    envio: str
    hora_utc: str
    en_linea_seg: int = Field(..., description="Valor de EN_LINEA_SEG")
    nodos: List[EstadoNodo]


class ConteoNodo(BaseModel):
    nodo_id: int
    nombre: str
    n: int


class TempFueraRango(BaseModel):
    minimo: float
    maximo: float
    total: int
    por_nodo: List[ConteoNodo] = Field(..., description="Solo nodos con al menos una lectura fuera de rango")


class Alarmas24h(BaseModel):
    total: int
    por_tipo: Dict[str, int]


class UltimaTemp(BaseModel):
    nodo_id: int
    nombre: str
    valor: float
    ts_nodo: str


class Resumen(BaseModel):
    model_config = ConfigDict(json_schema_extra={"example": {
        "envio": "ENV-PRUEBAS", "hora_utc": "2026-11-28T20:10:00.000Z",
        "desde_24h": "2026-11-27T20:10:00.000Z", "nodos_total": 5, "nodos_en_linea": 4,
        "temp_fuera_rango_24h": {"minimo": 20.0, "maximo": 25.0, "total": 3, "por_nodo": [
            {"nodo_id": 2, "nombre": "Termómetro B", "n": 3}]},
        "alarmas_24h": {"total": 4, "por_tipo": {"apertura": 1, "sin_comunicacion": 1, "temperatura": 2}},
        "ultima_temp": [{"nodo_id": 1, "nombre": "Termómetro A", "valor": 4.6,
                         "ts_nodo": "2026-11-28T20:09:50.000Z"}],
    }})

    envio: str
    hora_utc: str
    desde_24h: str = Field(..., description="Inicio de la ventana de 24 h (por ts_recepcion)")
    nodos_total: int
    nodos_en_linea: int
    temp_fuera_rango_24h: TempFueraRango
    alarmas_24h: Alarmas24h
    ultima_temp: List[UltimaTemp] = Field(..., description="Última temp de cada nodo (por ts_nodo)")

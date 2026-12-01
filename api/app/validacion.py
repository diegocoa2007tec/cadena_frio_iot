"""Validación de líneas de telemetría, alarmas y estados.

Funciones puras (no tocan la base), para poder probarlas con pytest.
"""
import json
import logging
import math
import re
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Dict, Iterable, List, Optional, Tuple

log = logging.getLogger("api.validacion")

SEQ_MAX = 4294967295  # INT UNSIGNED

# Contrato v3: tipos de alarma y estados acordados. Lo que no esté aquí se
# guarda igual, pero deja un WARNING en el log.
TIPOS_ALARMA = ("temperatura", "apertura", "impacto", "orientacion", "bateria", "sin_comunicacion")
# "dormido": el nodo 1 o 2 avisa antes de su turno de descanso (se desconecta limpio, sin LWT)
ESTADOS_ACORDADOS = ("en_linea", "desconexion_anormal", "bateria_baja", "dormido")
PREFIJO_ACTUANDO = "actuando:"


@dataclass(frozen=True)
class Regla:
    minimo: Optional[float]
    maximo: Optional[float]
    binaria: bool = False


# Rangos físicos (iguales a min_valido/max_valido de sql/02_seed.sql)
REGLAS: Dict[str, Regla] = {
    "temp": Regla(-40.0, 80.0),
    "hum": Regla(0.0, 100.0),
    "accel": Regla(None, None),
    "inclinacion": Regla(0.0, 180.0),
    "apertura": Regla(0.0, 1.0, binaria=True),
    "luz": Regla(0.0, 1.0, binaria=True),
    "distancia": Regla(2.0, 400.0),
    "presencia": Regla(0.0, 1.0, binaria=True),
    "bat": Regla(2.5, 4.3),
}

# Campos de control de una línea (no son variables)
CAMPOS_CONTROL = {"nodo_id", "seq", "timestamp", "sync"}


class RechazoLinea(Exception):
    def __init__(self, motivo: str):
        super().__init__(motivo)
        self.motivo = motivo


@dataclass
class LineaValida:
    seq: int
    ts_nodo: datetime  # naive, UTC, a milisegundos
    sync: Optional[int]
    valores: Dict[str, float] = field(default_factory=dict)


# ----------------------------------------------------------------- tiempo

def ahora_utc() -> datetime:
    """Hora actual en UTC, naive y truncada a milisegundos (DATETIME(3))."""
    return a_milisegundos(datetime.now(timezone.utc).replace(tzinfo=None))


def a_milisegundos(dt: datetime) -> datetime:
    return dt.replace(microsecond=(dt.microsecond // 1000) * 1000)


_RE_FRACCION = re.compile(r"^(.*T\d{2}:\d{2}:\d{2})\.(\d+)(.*)$")


def parsear_timestamp(valor: Any) -> datetime:
    """ISO 8601 -> datetime naive en UTC truncado a milisegundos.

    - Acepta "Z" (Python < 3.11 no la acepta en fromisoformat: se cambia
      por "+00:00").
    - Acepta cualquier número de decimales en los segundos.
    - Sin zona horaria se asume UTC.
    """
    if not isinstance(valor, str) or not valor.strip():
        raise ValueError("timestamp debe ser un texto ISO 8601")
    texto = valor.strip()
    if texto[-1] in "zZ":
        texto = texto[:-1] + "+00:00"
    m = _RE_FRACCION.match(texto)
    if m:
        texto = "{}.{}{}".format(m.group(1), (m.group(2) + "000000")[:6], m.group(3))
    try:
        dt = datetime.fromisoformat(texto)
    except ValueError:
        raise ValueError("timestamp no es ISO 8601 válido: {!r}".format(valor))
    try:
        if dt.tzinfo is not None:
            dt = dt.astimezone(timezone.utc).replace(tzinfo=None)
    except (OverflowError, ValueError):
        raise ValueError("timestamp fuera de rango: {!r}".format(valor))
    if dt.year < 1000:
        raise ValueError("timestamp fuera del rango de DATETIME: {!r}".format(valor))
    return a_milisegundos(dt)


def a_iso_z(dt: Optional[datetime]) -> Optional[str]:
    """datetime naive UTC -> '2026-11-26T20:05:03.000Z'."""
    if dt is None:
        return None
    if dt.tzinfo is not None:
        dt = dt.astimezone(timezone.utc).replace(tzinfo=None)
    return dt.isoformat(timespec="milliseconds") + "Z"


# ----------------------------------------------------------------- tipos

def es_entero(v: Any) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def validar_sync(v: Any) -> Optional[int]:
    """sync opcional: true/false o 0/1 -> 0/1. Ausente/None -> None."""
    if v is None:
        return None
    if isinstance(v, bool):
        return int(v)
    if es_entero(v) and v in (0, 1):
        return v
    raise ValueError("sync debe ser true/false o 0/1")


def validar_valor(nombre: str, v: Any) -> float:
    """Valida el valor de una variable conocida y lo regresa como float."""
    regla = REGLAS[nombre]
    if v is None:
        raise ValueError("{}: valor nulo".format(nombre))
    if isinstance(v, bool):
        if not regla.binaria:
            raise ValueError("{}: no acepta true/false".format(nombre))
        return float(int(v))
    if not isinstance(v, (int, float)):
        raise ValueError("{}: no es número ({!r})".format(nombre, v))
    x = float(v)
    if not math.isfinite(x):
        raise ValueError("{}: no es un número finito".format(nombre))
    if regla.binaria:
        if x not in (0.0, 1.0):
            raise ValueError("{}={} debe ser 0/1 o true/false".format(nombre, v))
        return x
    if regla.minimo is not None and x < regla.minimo:
        raise ValueError("{}={} fuera de rango [{:g}, {:g}]".format(nombre, v, regla.minimo, regla.maximo))
    if regla.maximo is not None and x > regla.maximo:
        raise ValueError("{}={} fuera de rango [{:g}, {:g}]".format(nombre, v, regla.minimo, regla.maximo))
    return x


def validar_seq(v: Any, campo: str = "seq") -> int:
    if not es_entero(v):
        raise ValueError("{} debe ser entero".format(campo))
    if v < 0 or v > SEQ_MAX:
        raise ValueError("{}={} fuera de rango [0, {}]".format(campo, v, SEQ_MAX))
    return v


# ----------------------------------------------------------------- telemetría

def validar_linea(
    linea: Any,
    nodo_id_bloque: int,
    permitidas: Optional[Iterable[str]] = None,
) -> Tuple[LineaValida, List[Tuple[str, str]]]:
    """Valida una línea de telemetría.

    Regresa (LineaValida, ignoradas) donde `ignoradas` es una lista de
    (variable, razón) para las variables desconocidas o que no le tocan al
    nodo (`permitidas`). Estas NO rechazan la línea.

    Lanza RechazoLinea si falta algo o si alguna variable está fuera de
    rango: en ese caso se rechaza la línea completa.
    """
    if not isinstance(linea, dict):
        raise RechazoLinea("la línea no es un objeto JSON")

    faltan = [c for c in ("nodo_id", "seq", "timestamp") if c not in linea]
    if faltan:
        raise RechazoLinea("faltan campos: " + ", ".join(faltan))

    errores: List[str] = []
    nodo = linea["nodo_id"]
    if not es_entero(nodo):
        errores.append("nodo_id debe ser entero")
    elif nodo != nodo_id_bloque:
        errores.append("nodo_id={} distinto al del bloque ({})".format(nodo, nodo_id_bloque))

    seq = None
    try:
        seq = validar_seq(linea["seq"])
    except ValueError as e:
        errores.append(str(e))

    ts = None
    try:
        ts = parsear_timestamp(linea["timestamp"])
    except ValueError as e:
        errores.append(str(e))

    sync = None
    try:
        sync = validar_sync(linea.get("sync"))
    except ValueError as e:
        errores.append(str(e))

    permitidas_set = set(permitidas) if permitidas is not None else None
    valores: Dict[str, float] = {}
    ignoradas: List[Tuple[str, str]] = []
    for clave, v in linea.items():
        if clave in CAMPOS_CONTROL:
            continue
        if clave not in REGLAS:
            ignoradas.append((clave, "variable desconocida"))
            continue
        if permitidas_set is not None and clave not in permitidas_set:
            ignoradas.append((clave, "no corresponde al nodo {}".format(nodo_id_bloque)))
            continue
        try:
            valores[clave] = validar_valor(clave, v)
        except ValueError as e:
            errores.append(str(e))

    if errores:
        raise RechazoLinea("; ".join(errores))
    assert seq is not None and ts is not None
    return LineaValida(seq=seq, ts_nodo=ts, sync=sync, valores=valores), ignoradas


# ----------------------------------------------------------------- fase 2

def _numero_opcional(d: Dict[str, Any], campo: str, errores: List[str]) -> Optional[float]:
    v = d.get(campo)
    if v is None:
        return None
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(float(v)):
        errores.append("{} debe ser número".format(campo))
        return None
    return float(v)


def _ts_opcional(d: Dict[str, Any], errores: List[str]) -> Optional[datetime]:
    if d.get("timestamp") is None:
        return None
    try:
        return parsear_timestamp(d["timestamp"])
    except ValueError as e:
        errores.append(str(e))
        return None


def _texto(d: Dict[str, Any], campo: str, maximo: int, errores: List[str]) -> Optional[str]:
    v = d.get(campo)
    if not isinstance(v, str) or not v.strip():
        errores.append("falta {} (texto)".format(campo))
        return None
    v = v.strip()
    if len(v) > maximo:
        errores.append("{} demasiado largo (máximo {})".format(campo, maximo))
        return None
    return v


def _nodo(d: Dict[str, Any], errores: List[str]) -> Optional[int]:
    v = d.get("nodo_id")
    if not es_entero(v) or not (0 < v < 256):
        errores.append("nodo_id debe ser entero entre 1 y 255")
        return None
    return v


def validar_alarma(d: Any) -> Dict[str, Any]:
    if not isinstance(d, dict):
        raise RechazoLinea("la alarma no es un objeto JSON")
    errores: List[str] = []
    nodo = _nodo(d, errores)
    aseq = None
    if "aseq" not in d:
        errores.append("falta aseq")
    else:
        try:
            aseq = validar_seq(d["aseq"], "aseq")
        except ValueError as e:
            errores.append(str(e))
    tipo = _texto(d, "tipo", 40, errores)
    valor = _numero_opcional(d, "valor", errores)
    umbral = _numero_opcional(d, "umbral", errores)
    try:
        sync = validar_sync(d.get("sync"))
    except ValueError as e:
        errores.append(str(e))
        sync = None
    ts = _ts_opcional(d, errores)
    if errores:
        raise RechazoLinea("; ".join(errores))
    return {"nodo_id": nodo, "aseq": aseq, "tipo": tipo, "valor": valor,
            "umbral": umbral, "sync": sync, "ts_nodo": ts}


def validar_estado(d: Any) -> Dict[str, Any]:
    """Estado del nodo. El LWT {"nodo_id":N,"estado":"desconexion_anormal"}
    no trae timestamp: ts_nodo queda en None."""
    if not isinstance(d, dict):
        raise RechazoLinea("el estado no es un objeto JSON")
    errores: List[str] = []
    nodo = _nodo(d, errores)
    estado = _texto(d, "estado", 40, errores)
    seq = pendientes = None
    for campo in ("seq", "pendientes"):
        if d.get(campo) is not None:
            try:
                val = validar_seq(d[campo], campo)
            except ValueError as e:
                errores.append(str(e))
                val = None
            if campo == "seq":
                seq = val
            else:
                pendientes = val
    deriva = _numero_opcional(d, "deriva_s", errores)
    bat = None
    if d.get("bat") is not None:
        try:
            bat = validar_valor("bat", d["bat"])
        except ValueError as e:
            errores.append(str(e))
    try:
        sync = validar_sync(d.get("sync"))
    except ValueError as e:
        errores.append(str(e))
        sync = None
    ts = _ts_opcional(d, errores)
    if errores:
        raise RechazoLinea("; ".join(errores))
    if estado not in ESTADOS_ACORDADOS and not estado.startswith(PREFIJO_ACTUANDO):
        log.warning("estado fuera del contrato v3 nodo=%s estado=%r (se guarda igual)", nodo, estado)
    return {"nodo_id": nodo, "estado": estado, "seq": seq, "pendientes": pendientes,
            "deriva_s": deriva, "bat": bat, "sync": sync, "ts_nodo": ts}


# ----------------------------------------------------------------- utilidades

def serializar_linea(linea: Any, maximo: int = 60000) -> str:
    """Texto JSON de la línea original para registros_rechazados."""
    try:
        texto = json.dumps(linea, ensure_ascii=False, default=str)
    except (TypeError, ValueError):
        texto = repr(linea)
    return texto[:maximo]


def recortar(texto: str, maximo: int = 255) -> str:
    return texto if len(texto) <= maximo else texto[: maximo - 3] + "..."


def mismos_valores(a: Optional[float], b: Optional[float], tol: float = 1e-9) -> bool:
    if a is None or b is None:
        return a is None and b is None
    return abs(float(a) - float(b)) <= tol

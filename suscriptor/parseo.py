"""Parseo de tópicos y payloads MQTT de la cadena de frío.

Funciones puras (sin red), para poder probarlas con pytest.
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Tuple


class Topicos:
    """Tópicos bajo un prefijo configurable (TOPIC_PREFIX del .env)."""

    def __init__(self, prefijo: str):
        self.prefijo = prefijo.strip().rstrip("/")
        if not self.prefijo:
            raise ValueError("TOPIC_PREFIX vacio")
        self.suscripcion = self.prefijo + "/#"
        self._re = re.compile("^" + re.escape(self.prefijo)
                              + r"/nodo_(\d+)/(telemetria|alarma|estado)$")

    def parsear(self, topico: str) -> Optional[Tuple[int, str]]:
        """Devuelve (nodo_id, tipo) o None si no es telemetria/alarma/estado de un nodo."""
        m = self._re.match(topico)
        if not m:
            return None
        return int(m.group(1)), m.group(2)


def _es_entero(v: Any) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


@dataclass
class Rechazo:
    linea: str
    motivo: str


@dataclass
class ResultadoTelemetria:
    validas: List[Dict[str, Any]] = field(default_factory=list)
    rechazos: List[Rechazo] = field(default_factory=list)


def _validar_objeto(obj: Any, nodo_topico: int) -> Optional[str]:
    """Devuelve el motivo de rechazo, o None si la línea es válida."""
    if not isinstance(obj, dict):
        return "no es un objeto JSON"
    if "nodo_id" not in obj:
        return "falta nodo_id"
    if not _es_entero(obj["nodo_id"]):
        return "nodo_id no es entero"
    if obj["nodo_id"] != nodo_topico:
        return "nodo_id %r no coincide con el del topico (%d)" % (obj["nodo_id"], nodo_topico)
    return None


def parsear_telemetria(payload: bytes, nodo_topico: int) -> ResultadoTelemetria:
    """Separa un payload NDJSON (o un solo JSON) en líneas válidas y rechazadas."""
    res = ResultadoTelemetria()
    try:
        texto = payload.decode("utf-8")
    except UnicodeDecodeError as e:
        res.rechazos.append(Rechazo(repr(payload[:200]), "no es UTF-8 (%s)" % e))
        return res

    # Un solo JSON (aunque venga en varias líneas, o una lista de objetos).
    candidatos: List[Tuple[str, Any]] = []
    try:
        todo = json.loads(texto)
    except ValueError:
        todo = None
        entero_ok = False
    else:
        entero_ok = True

    if entero_ok and isinstance(todo, list):
        candidatos = [(json.dumps(o, ensure_ascii=False), o) for o in todo]
    elif entero_ok and isinstance(todo, dict):
        candidatos = [(texto.strip(), todo)]
    else:
        for linea in texto.splitlines():
            linea = linea.strip()
            if not linea:
                continue
            try:
                obj = json.loads(linea)
            except ValueError as e:
                res.rechazos.append(Rechazo(linea, "no es JSON (%s)" % e))
                continue
            candidatos.append((linea, obj))

    for linea, obj in candidatos:
        motivo = _validar_objeto(obj, nodo_topico)
        if motivo:
            res.rechazos.append(Rechazo(linea, motivo))
        else:
            res.validas.append(obj)
    return res


def parsear_evento(payload: bytes, nodo_topico: int) -> Tuple[Optional[Dict[str, Any]], Optional[str]]:
    """Alarma o estado: (objeto, None) si es válido, o (None, motivo)."""
    try:
        obj = json.loads(payload.decode("utf-8"))
    except (UnicodeDecodeError, ValueError) as e:
        return None, "no es JSON UTF-8 (%s)" % e
    if not isinstance(obj, dict):
        return None, "no es un objeto JSON"
    if "nodo_id" in obj and obj["nodo_id"] != nodo_topico:
        return None, "nodo_id %r no coincide con el del topico (%d)" % (obj["nodo_id"], nodo_topico)
    return obj, None


def rango_seq(lineas: List[Dict[str, Any]]) -> str:
    """'seq=min–max', 'seq=N' o 'seq=?' si ninguna línea trae seq entero."""
    seqs = [l["seq"] for l in lineas if _es_entero(l.get("seq"))]
    if not seqs:
        return "seq=?"
    lo, hi = min(seqs), max(seqs)
    return "seq=%d" % lo if lo == hi else "seq=%d–%d" % (lo, hi)


def partir_en_tandas(lineas: List[Dict[str, Any]], tamano: int = 200) -> List[List[Dict[str, Any]]]:
    """Parte la lista en trozos de `tamano` (el último puede ser menor), en el mismo orden."""
    if tamano < 1:
        raise ValueError("tamano debe ser >= 1")
    return [lineas[i:i + tamano] for i in range(0, len(lineas), tamano)]

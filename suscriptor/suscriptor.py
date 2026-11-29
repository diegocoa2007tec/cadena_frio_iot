"""Suscriptor MQTT -> API HTTP de la cadena de frío.

Solo habla MQTT (paho-mqtt 2.x) y HTTP (httpx). No accede a la base de datos:
todo dato pasa por la API, que es la única que la toca.

Garantía de entrega (QoS 1 + manual_ack):
  - on_message solo encola el mensaje; NO se manda el PUBACK todavía.
  - Un hilo trabajador hace el POST a la API con reintentos.
  - El PUBACK (client.ack(mid, qos)) se manda solo cuando la API responde 2xx
    o un 4xx definitivo distinto de 401 (que se loguea como ERROR con el payload completo; el 401 se reintenta).
  - Un bloque de telemetría con más de 200 líneas válidas se manda en tandas de
    200 POST; el PUBACK sale solo si todas las tandas tuvieron respuesta.
  - Si el proceso se cae antes, el broker reentrega el mensaje gracias a la
    sesión persistente (clean_session=False + client_id fijo).

Los tópicos salen de TOPIC_PREFIX (.env): suscripción a TOPIC_PREFIX/# y
procesamiento de TOPIC_PREFIX/nodo_N/(telemetria|alarma|estado).

Uso:  python suscriptor.py      (Ctrl+C para salir)
"""
from __future__ import annotations

import json
import logging
import queue
import signal
import sys
import threading
import time
from dataclasses import dataclass
from datetime import datetime, timezone

import paho.mqtt.client as mqtt
from paho.mqtt.enums import CallbackAPIVersion

import config
import parseo
from cliente_api import ClienteAPI, Respuesta

log = logging.getLogger("suscriptor")

RUTAS = {"telemetria": "/api/telemetria", "alarma": "/api/alarmas", "estado": "/api/estado"}
TAMANO_TANDA = 200  # máximo de líneas por POST que acepta /api/telemetria (contrato v3)


# ---------------------------------------------------------------- logging
class FormatoUTC(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        hora = datetime.fromtimestamp(record.created, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        nivel = "" if record.levelno == logging.INFO else record.levelname + " | "
        return "%s | %s%s" % (hora, nivel, record.getMessage())


def configurar_log() -> None:
    fmt = FormatoUTC()
    raiz = logging.getLogger()
    raiz.setLevel(logging.INFO)
    for h in (logging.StreamHandler(sys.stdout),
              logging.FileHandler(config.ARCHIVO_LOG, encoding="utf-8")):
        h.setFormatter(fmt)
        raiz.addHandler(h)
    # httpx/httpcore loguean cada request en INFO; no hace falta.
    logging.getLogger("httpx").setLevel(logging.WARNING)
    logging.getLogger("httpcore").setLevel(logging.WARNING)


# ---------------------------------------------------------------- mensajes
@dataclass
class Mensaje:
    topico: str
    payload: bytes
    mid: int
    qos: int
    conexion: int  # número de conexión en la que llegó (ver Suscriptor._ack)


def _cuerpo(r: Respuesta) -> str:
    return " ".join(r.texto.split())  # una sola línea en el log


class Suscriptor:
    def __init__(self, cfg: config.Config):
        self.cfg = cfg
        self.detener = threading.Event()
        self.cola: "queue.Queue[Mensaje]" = queue.Queue()
        self.conexion = 0
        self.topicos = parseo.Topicos(cfg.topic_prefix)
        self._conectado_desde = None          # time.monotonic() de la última conexión
        self._desconexiones = []              # horas (monotonic) de desconexiones recientes
        self.api = ClienteAPI(cfg.api_url, cfg.api_key, cfg.http_timeout,
                              cfg.backoff_max, self.detener)

        self.client = mqtt.Client(
            callback_api_version=CallbackAPIVersion.VERSION2,
            client_id=cfg.mqtt_client_id,
            clean_session=False,
            protocol=mqtt.MQTTv311,
            manual_ack=True,
        )
        if cfg.mqtt_user:  # broker público: sin usuario -> no se llama
            self.client.username_pw_set(cfg.mqtt_user, cfg.mqtt_password or None)
        self.client.reconnect_delay_set(min_delay=1, max_delay=30)
        self.client.on_connect = self.on_connect
        self.client.on_disconnect = self.on_disconnect
        self.client.on_subscribe = self.on_subscribe
        self.client.on_message = self.on_message

    # ---- callbacks MQTT (hilo de paho)
    def on_connect(self, client, userdata, flags, reason_code, properties):
        if reason_code.is_failure:
            log.error("conexion al broker rechazada rc=%s", reason_code)
            if "identifier" in str(reason_code).lower():
                log.warning("el broker rechazo el client_id %r: otro cliente podria estar "
                            "usando el mismo MQTT_CLIENT_ID", self.cfg.mqtt_client_id)
            return
        self.conexion += 1
        self._conectado_desde = time.monotonic()
        log.info("conectado al broker %s:%d rc=%s session_present=%s (%s)",
                 self.cfg.mqtt_host, self.cfg.mqtt_port, reason_code, flags.session_present,
                 "sesion persistente recuperada" if flags.session_present
                 else "sesion nueva: el broker no tenia sesion guardada para este client_id")
        client.subscribe(self.topicos.suscripcion, qos=1)

    def on_subscribe(self, client, userdata, mid, reason_code_list, properties):
        log.info("suscrito a %s qos=%s", self.topicos.suscripcion,
                 ",".join(str(rc) for rc in reason_code_list))

    def on_disconnect(self, client, userdata, flags, reason_code, properties):
        if self.detener.is_set():
            log.info("desconectado del broker (apagado) rc=%s", reason_code)
            return
        ahora = time.monotonic()
        duro = (ahora - self._conectado_desde) if self._conectado_desde else None
        self._conectado_desde = None
        # Solo cuentan las caídas de una sesión ya establecida (no los fallos de red al conectar).
        self._desconexiones = [t for t in self._desconexiones if ahora - t < 300]
        if duro is not None:
            self._desconexiones.append(ahora)
        log.warning("desconectado del broker rc=%s (%s); reconectando...", reason_code,
                    "tras %.0f s conectado" % duro if duro is not None else "sin llegar a conectar")
        if duro is not None and (len(self._desconexiones) >= 3 or duro < 10):
            log.warning("desconexiones repetidas (%d en 5 min): otro cliente podria estar "
                        "usando el mismo client_id %r en el broker", len(self._desconexiones),
                        self.cfg.mqtt_client_id)

    def on_message(self, client, userdata, msg):
        # Solo encolar: el ack lo manda el trabajador cuando la API confirma.
        self.cola.put(Mensaje(msg.topic, bytes(msg.payload), msg.mid, msg.qos, self.conexion))

    # ---- ack manual
    def _ack(self, m: Mensaje) -> None:
        if m.qos == 0:
            return
        if m.conexion != self.conexion or not self.client.is_connected():
            # El PUBACK de una conexión anterior ya no sirve: el broker reentrega
            # el mensaje en la nueva sesión y la API lo contará como repetido.
            log.warning("%s | sin ack (la conexion cambio); el broker lo reentregara", m.topico)
            return
        self.client.ack(m.mid, m.qos)

    # ---- trabajador
    def trabajador(self) -> None:
        while not self.detener.is_set():
            try:
                m = self.cola.get(timeout=0.5)
            except queue.Empty:
                continue
            try:
                if self.procesar(m):
                    self._ack(m)
            except Exception:  # nunca matar el hilo; sin ack -> se reentrega
                log.exception("%s | error inesperado procesando mid=%d", m.topico, m.mid)

    def procesar(self, m: Mensaje) -> bool:
        """Devuelve True si el mensaje ya se puede confirmar (ack)."""
        t = self.topicos.parsear(m.topico)
        if t is None:
            log.info("%s | ignorado (topico sin procesamiento)", m.topico)
            return True
        nodo, tipo = t

        if tipo == "telemetria":
            res = parseo.parsear_telemetria(m.payload, nodo)
            for r in res.rechazos:
                log.warning("%s | nodo=%d | linea rechazada: %s | motivo: %s",
                            m.topico, nodo, r.linea, r.motivo)
            if not res.validas:
                log.warning("%s | nodo=%d | sin lineas validas; no se envia", m.topico, nodo)
                return True
            return self._enviar_telemetria(m.topico, nodo, res.validas)

        obj, motivo = parseo.parsear_evento(m.payload, nodo)
        if obj is None:
            log.warning("%s | nodo=%d | %s rechazado: %s | payload: %s", m.topico, nodo,
                        tipo, motivo, m.payload.decode("utf-8", "replace"))
            return True
        etiqueta = ("aseq=%s" % obj.get("aseq")) if tipo == "alarma" else \
                   ("estado=%s" % obj.get("estado"))
        prefijo = "%s | nodo=%d | %s" % (m.topico, nodo, etiqueta)
        return self._enviar(RUTAS[tipo], obj, prefijo, tipo)

    def _enviar_telemetria(self, topico: str, nodo: int, validas: list) -> bool:
        """Manda las líneas válidas en tandas de TAMANO_TANDA (la API acepta 1..200).

        Solo devuelve True (ack) si todas las tandas tuvieron respuesta (2xx o 4xx
        definitivo). Si una tanda no la tiene (apagado), no se confirma: el broker
        reentrega el mensaje y las tandas ya guardadas salen como `repetidas`.
        """
        tandas = parseo.partir_en_tandas(validas, TAMANO_TANDA)
        n = len(tandas)
        for i, lineas in enumerate(tandas, 1):
            etiqueta = parseo.rango_seq(lineas)
            if n > 1:
                etiqueta = "tanda %d/%d | %s" % (i, n, etiqueta)
            prefijo = "%s | nodo=%d | %s" % (topico, nodo, etiqueta)
            if not self._enviar(RUTAS["telemetria"], {"nodo_id": nodo, "lineas": lineas},
                                prefijo, "telemetria"):
                if i < n:
                    log.info("%s | quedan %d tanda(s) sin mandar; se reenvia todo el mensaje",
                             prefijo, n - i)
                return False
        return True

    def _enviar(self, ruta: str, cuerpo, prefijo: str, tipo: str) -> bool:
        """Un POST a la API con su línea de log. False solo si no hubo respuesta (apagado)."""
        r = self.api.enviar(ruta, cuerpo, contexto=prefijo)
        if r is None:  # apagando: sin ack, el broker lo reentrega después
            log.info("%s | interrumpido por apagado, sin ack", prefijo)
            return False
        if r.ok:
            log.info("%s | %d %s", prefijo, r.status, _cuerpo(r))
        elif r.status == 404 and tipo != "telemetria":
            log.info("%s | 404 endpoint aun no disponible | mensaje: %s",
                     prefijo, json.dumps(cuerpo, ensure_ascii=False))
        else:
            log.error("%s | %d %s | payload: %s", prefijo, r.status, _cuerpo(r),
                      json.dumps(cuerpo, ensure_ascii=False))
        return True

    # ---- ciclo de vida
    def correr(self) -> None:
        log.info("iniciando suscriptor: %s", self.cfg.resumen())
        hilo = threading.Thread(target=self.trabajador, name="trabajador", daemon=True)
        hilo.start()
        self.client.connect_async(self.cfg.mqtt_host, self.cfg.mqtt_port, keepalive=60)
        self.client.loop_start()  # reintenta la primera conexión y reconecta solo
        try:
            while not self.detener.is_set():
                time.sleep(0.5)
        except KeyboardInterrupt:
            pass
        log.info("apagando (Ctrl+C)... pendientes en cola: %d (sin ack, se reentregan)",
                 self.cola.qsize())
        self.detener.set()
        hilo.join(timeout=15)
        self.client.disconnect()
        self.client.loop_stop()
        self.api.cerrar()
        log.info("suscriptor detenido")


def main() -> None:
    configurar_log()
    cfg = config.cargar()
    s = Suscriptor(cfg)
    if hasattr(signal, "SIGTERM"):
        signal.signal(signal.SIGTERM, lambda *_: s.detener.set())
    s.correr()


if __name__ == "__main__":
    main()

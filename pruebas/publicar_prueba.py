"""Publica mensajes de prueba con el formato del contrato v3 y (opcional) verifica por la API.

Simula a los nodos: publica en TOPIC_PREFIX/nodo_N/(telemetria|alarma|estado) con
QoS 1, SIN retain, y espera el PUBACK de cada mensaje. El suscriptor los recibe y
los manda a la API; con --verificar este script consulta la API (solo GET) para
comprobar que llegaron.

Lee TOPIC_PREFIX, MQTT_HOST, MQTT_PORT, API_URL y MQTT_CLIENT_ID de suscriptor/.env
(o de --env). El client_id es <parte del prefijo antes de la primera "/">-prueba-<6 hex>,
distinto al del suscriptor y al de cualquier nodo.

Uso (con el python del venv del suscriptor, que ya trae paho-mqtt 2.x):
  Windows:  suscriptor\\.venv\\Scripts\\python.exe pruebas\\publicar_prueba.py --escenario todo --verificar
  Linux:    suscriptor/.venv/bin/python pruebas/publicar_prueba.py --escenario todo --verificar

Escenarios:  telemetria | bloque | alarmas | estados | prueba4 | todo
seq y aseq parten de --seq-base (900200 por defecto):
  telemetria  nodos 1-4, seq = base
  bloque      nodo 1, lista JSON seq base+10..12 y NDJSON seq base+13..15
  prueba4     nodo 1, seq base+20 y base+21, el mismo payload publicado dos veces
  alarmas     aseq = base (nodo 4: base y base+1)
  estados     seq = base; el LWT desconexion_anormal va sin seq ni timestamp
Si se repite en el mismo envío, usa otro --seq-base: el mismo seq con otra hora
cuenta como conflicto y no se guarda.

Códigos de salida: 0 todo bien, 1 falta algo en la API, 2 error de configuración o de broker.
"""
from __future__ import annotations

import argparse
import json
import re
import secrets
import sys
import threading
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
ENV_POR_DEFECTO = RAIZ / "suscriptor" / ".env"
ESCENARIOS = ("telemetria", "bloque", "alarmas", "estados", "prueba4")


# ------------------------------------------------------------------ configuración
def leer_env(ruta: Path) -> dict:
    """Lee CLAVE=valor sin ejecutar nada (ignora comentarios y quita comillas)."""
    datos = {}
    for linea in ruta.read_text(encoding="utf-8-sig").splitlines():
        linea = linea.strip()
        if not linea or linea.startswith("#") or "=" not in linea:
            continue
        clave, valor = linea.split("=", 1)
        valor = valor.strip()
        if len(valor) >= 2 and valor[0] == valor[-1] and valor[0] in "\"'":
            valor = valor[1:-1]
        datos[clave.strip()] = valor
    return datos


def armar_client_id(prefijo: str, prohibidos: set) -> str:
    base = prefijo.split("/", 1)[0]
    while True:
        cid = "%s-prueba-%s" % (base, secrets.token_hex(3))
        if cid not in prohibidos:
            return cid


# ------------------------------------------------------------------ mensajes
def iso(dt: datetime, decimales: bool = False) -> str:
    dt = dt.astimezone(timezone.utc)
    if decimales:
        return dt.strftime("%Y-%m-%dT%H:%M:%S.") + "%03dZ" % (dt.microsecond // 1000)
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")


class Plan:
    """Lo que se publica y lo que se espera encontrar después en la API."""

    def __init__(self):
        self.publicaciones = []   # (sufijo_topico, payload_texto, descripcion, pausar_antes)
        self.mediciones = []      # (nodo, seq, timestamp, [variables])
        self.alarmas = []         # (nodo, aseq, tipo, timestamp)
        self.estados = []         # (nodo, estado, seq o None, timestamp o None)


def lectura(nodo, seq, ts, **variables):
    d = {"nodo_id": nodo, "seq": seq, "timestamp": ts, "sync": True}
    d.update(variables)
    return d


VARIABLES_POR_NODO = {   # contrato v3, sección 5
    1: dict(temp=4.6, hum=58.2, bat=3.91),
    2: dict(temp=5.1, hum=60.0, bat=3.88),
    3: dict(temp=4.9, luz=0, bat=3.85),
    4: dict(temp=5.0, accel=1.02, inclinacion=3.5, bat=3.80),
}


def esc_telemetria(p: Plan, base: int, ahora: datetime):
    ts = iso(ahora)
    for nodo, variables in VARIABLES_POR_NODO.items():
        l = lectura(nodo, base, ts, **variables)
        p.publicaciones.append(("nodo_%d/telemetria" % nodo, json.dumps(l),
                                "telemetria nodo %d seq=%d" % (nodo, base), False))
        p.mediciones.append((nodo, base, ts, sorted(variables)))


def esc_bloque(p: Plan, base: int, ahora: datetime):
    lista = [lectura(1, base + 10 + i, iso(ahora - timedelta(seconds=50 - 10 * i), decimales=(i == 1)),
                     temp=4.5 + i / 10, hum=58.0, bat=3.91) for i in range(3)]
    nd = [lectura(1, base + 13 + i, iso(ahora - timedelta(seconds=20 - 10 * i), decimales=(i == 0)),
                  temp=4.8 + i / 10, bat=3.90) for i in range(3)]
    p.publicaciones.append(("nodo_1/telemetria", json.dumps(lista),
                            "bloque lista JSON nodo 1 seq=%d-%d" % (base + 10, base + 12), False))
    p.publicaciones.append(("nodo_1/telemetria", "\n".join(json.dumps(l) for l in nd),
                            "bloque NDJSON nodo 1 seq=%d-%d" % (base + 13, base + 15), False))
    for l in lista + nd:
        p.mediciones.append((1, l["seq"], l["timestamp"],
                             sorted(k for k in l if k not in ("nodo_id", "seq", "timestamp", "sync"))))


def esc_prueba4(p: Plan, base: int, ahora: datetime):
    s1, s2 = base + 20, base + 21
    l1 = lectura(1, s1, iso(ahora - timedelta(seconds=5)), temp=4.6, hum=58.2, bat=3.91)
    l2 = lectura(1, s2, iso(ahora), temp=4.7, hum=58.0, bat=3.91)
    payload = json.dumps(l1) + "\n" + json.dumps(l2)
    for i in (1, 2):   # pausa antes de la 2a para que en el log se vean dos entradas separadas
        p.publicaciones.append(("nodo_1/telemetria", payload,
                                "prueba 4, publicacion %d/2 nodo 1 seq=%d-%d" % (i, s1, s2), i == 2))
    p.mediciones.append((1, s1, l1["timestamp"], ["bat", "hum", "temp"]))
    p.mediciones.append((1, s2, l2["timestamp"], ["bat", "hum", "temp"]))


def esc_alarmas(p: Plan, base: int, ahora: datetime):
    ts = iso(ahora)
    filas = [  # (nodo, aseq, tipo, valor, umbral)  contrato v3, sección 3 y 5
        (1, base, "temperatura", 8.6, 8.0),
        (2, base, "bateria", 3.25, 3.30),
        (3, base, "apertura", 1, 1),
        (4, base, "impacto", 3.4, 3.0),
        (4, base + 1, "orientacion", 52.0, 45.0),
        (5, base, "sin_comunicacion", 2, 35),   # valor = nodo perdido, umbral = segundos
    ]
    for nodo, aseq, tipo, valor, umbral in filas:
        a = {"nodo_id": nodo, "aseq": aseq, "tipo": tipo, "valor": valor, "umbral": umbral,
             "sync": True, "timestamp": ts}
        p.publicaciones.append(("nodo_%d/alarma" % nodo, json.dumps(a),
                                "alarma %s nodo %d aseq=%d" % (tipo, nodo, aseq), False))
        p.alarmas.append((nodo, aseq, tipo, ts))


def esc_estados(p: Plan, base: int, ahora: datetime):
    ts = iso(ahora)
    filas = [
        {"nodo_id": 1, "estado": "en_linea", "seq": base, "pendientes": 0, "bat": 3.9,
         "sync": True, "timestamp": ts},
        {"nodo_id": 2, "estado": "bateria_baja", "seq": base, "bat": 3.25, "sync": True,
         "timestamp": ts},
        {"nodo_id": 5, "estado": "actuando:apertura", "seq": base, "bat": 3.95, "sync": True,
         "timestamp": ts},
        {"nodo_id": 4, "estado": "desconexion_anormal"},   # como el Last Will: sin timestamp
    ]
    for e in filas:
        p.publicaciones.append(("nodo_%d/estado" % e["nodo_id"], json.dumps(e),
                                "estado %s nodo %d" % (e["estado"], e["nodo_id"]), False))
        p.estados.append((e["nodo_id"], e["estado"], e.get("seq"), e.get("timestamp")))


FUNCIONES = {"telemetria": esc_telemetria, "bloque": esc_bloque, "alarmas": esc_alarmas,
             "estados": esc_estados, "prueba4": esc_prueba4}


# ------------------------------------------------------------------ MQTT
def publicar(cfg: dict, plan: Plan, pausa_prueba4: float) -> None:
    try:
        import paho.mqtt.client as mqtt
        from paho.mqtt.enums import CallbackAPIVersion
    except ImportError:
        raise SystemExit("ERROR: falta paho-mqtt 2.x. Corre este script con el python del venv "
                         "del suscriptor (suscriptor\\.venv\\Scripts\\python.exe).")

    conectado = threading.Event()
    estado = {"rc": None}

    def on_connect(client, userdata, flags, reason_code, properties):
        estado["rc"] = reason_code
        conectado.set()

    client = mqtt.Client(callback_api_version=CallbackAPIVersion.VERSION2,
                         client_id=cfg["client_id"], clean_session=True, protocol=mqtt.MQTTv311)
    if cfg["usuario"]:
        client.username_pw_set(cfg["usuario"], cfg["contrasena"] or None)
    client.on_connect = on_connect
    print("Conectando a %s:%d como %s ..." % (cfg["host"], cfg["port"], cfg["client_id"]))
    try:
        client.connect(cfg["host"], cfg["port"], keepalive=30)
    except Exception as e:   # DNS, sin red, puerto cerrado, firewall
        raise SystemExit("ERROR: no se pudo conectar al broker %s:%d (%s: %s). Revisa la red, "
                         "MQTT_HOST y MQTT_PORT en el .env y que el firewall deje salir el puerto."
                         % (cfg["host"], cfg["port"], type(e).__name__, e))
    client.loop_start()
    try:
        if not conectado.wait(15):
            raise SystemExit("ERROR: el broker %s:%d no respondio al CONNECT en 15 s."
                             % (cfg["host"], cfg["port"]))
        if estado["rc"].is_failure:
            raise SystemExit("ERROR: el broker rechazo la conexion: %s" % estado["rc"])
        for sufijo, payload, desc, pausar in plan.publicaciones:
            if pausar:
                time.sleep(pausa_prueba4)
            topico = cfg["prefijo"] + "/" + sufijo
            info = client.publish(topico, payload.encode("utf-8"), qos=1, retain=False)
            try:
                info.wait_for_publish(timeout=15)
            except (RuntimeError, ValueError) as e:
                raise SystemExit("ERROR: no se pudo publicar %s (%s)" % (desc, e))
            if not info.is_published():
                raise SystemExit("ERROR: el broker no confirmo (PUBACK) %s en 15 s" % desc)
            print("  publicado (PUBACK) %-45s -> .../%s" % (desc, sufijo))
    finally:
        client.disconnect()
        client.loop_stop()


# ------------------------------------------------------------------ verificación por la API
def get_json(url: str):
    with urllib.request.urlopen(url, timeout=10) as r:
        return json.loads(r.read().decode("utf-8"))


def leer_iso(texto: str) -> datetime:
    """ISO 8601 con Z y cualquier número de decimales (fromisoformat de 3.10 no los acepta)."""
    t = re.sub(r"\.(\d+)", lambda m: "." + (m.group(1) + "000000")[:6], texto.strip().replace("Z", "+00:00"))
    d = datetime.fromisoformat(t)
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def mismo_instante(a, b) -> bool:
    if a is None or b is None:
        return a is None and b is None
    try:
        return abs((leer_iso(a) - leer_iso(b)).total_seconds()) < 0.002
    except (ValueError, AttributeError):
        return False


def revisar(api: str, plan: Plan, inicio: datetime) -> list:
    """Devuelve una lista de (ok, texto) con el resultado de cada cosa esperada."""
    res = []
    por_nodo = {}
    for nodo, seq, ts, variables in plan.mediciones:
        if nodo not in por_nodo:
            try:
                por_nodo[nodo] = get_json("%s/api/mediciones?nodo_id=%d&limite=50" % (api, nodo))
            except Exception as e:
                por_nodo[nodo] = e
        d = por_nodo[nodo]
        nombre = "medicion nodo %d seq=%d" % (nodo, seq)
        if isinstance(d, Exception):
            res.append((False, "FALTA  %s (la API no respondio: %s)" % (nombre, d)))
            continue
        filas = [m for m in d.get("mediciones", []) if m.get("seq") == seq]
        if not filas:
            res.append((False, "FALTA  %s" % nombre))
            continue
        if not any(mismo_instante(m.get("ts_nodo"), ts) for m in filas):
            res.append((False, "FALTA  %s (el seq existe pero con otra hora: es de una corrida "
                               "anterior; usa otro --seq-base)" % nombre))
            continue
        vistas = sorted({m.get("variable") for m in filas if mismo_instante(m.get("ts_nodo"), ts)})
        faltan = [v for v in variables if v not in vistas]
        if faltan:
            res.append((False, "FALTA  %s variables %s (llegaron %s; el catalogo no las tiene "
                               "asignadas?)" % (nombre, ",".join(faltan), ",".join(vistas))))
        else:
            res.append((True, "OK     %s (%s)" % (nombre, ",".join(vistas))))

    if plan.alarmas:
        try:
            d = get_json("%s/api/alarmas?limite=200" % api)
            lista = d.get("alarmas", [])
        except Exception as e:
            lista = e
        for nodo, aseq, tipo, ts in plan.alarmas:
            nombre = "alarma %s nodo %d aseq=%d" % (tipo, nodo, aseq)
            if isinstance(lista, Exception):
                res.append((False, "FALTA  %s (la API no respondio: %s)" % (nombre, lista)))
                continue
            f = [a for a in lista if a.get("nodo_id") == nodo and a.get("aseq") == aseq]
            if not f:
                res.append((False, "FALTA  %s" % nombre))
            elif not any(a.get("tipo") == tipo and mismo_instante(a.get("ts_nodo"), ts) for a in f):
                res.append((False, "FALTA  %s (el aseq existe con otro contenido: corrida anterior; "
                                   "usa otro --seq-base)" % nombre))
            else:
                res.append((True, "OK     %s" % nombre))

    if plan.estados:
        try:
            d = get_json("%s/api/estados?limite=200" % api)
            lista = d.get("estados", [])
        except Exception as e:
            lista = e
        for nodo, est, seq, ts in plan.estados:
            nombre = "estado %s nodo %d" % (est, nodo)
            if isinstance(lista, Exception):
                res.append((False, "FALTA  %s (la API no respondio: %s)" % (nombre, lista)))
                continue

            def coincide(e):
                if e.get("nodo_id", nodo) != nodo or e.get("estado") != est:
                    return False
                if ts is not None:
                    return e.get("seq") == seq and mismo_instante(e.get("ts_nodo"), ts)
                # LWT: sin seq ni hora del nodo; se reconoce por la hora de recepción
                if e.get("ts_nodo") is not None or not e.get("ts_recepcion"):
                    return False
                try:
                    return leer_iso(e["ts_recepcion"]) >= inicio - timedelta(seconds=120)
                except (ValueError, AttributeError):
                    return False

            if any(coincide(e) for e in lista):
                res.append((True, "OK     %s" % nombre))
            else:
                res.append((False, "FALTA  %s" % nombre))
    return res


# ------------------------------------------------------------------ main
def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Publica mensajes de prueba (contrato v3) al broker.")
    ap.add_argument("--escenario", choices=ESCENARIOS + ("todo",), default="todo")
    ap.add_argument("--seq-base", type=int, default=900200,
                    help="primer seq/aseq (por defecto 900200)")
    ap.add_argument("--env", type=Path, default=ENV_POR_DEFECTO,
                    help="archivo .env del suscriptor (por defecto suscriptor/.env)")
    ap.add_argument("--verificar", action="store_true",
                    help="despues de publicar, consultar la API y decir OK/FALTA por cada cosa")
    ap.add_argument("--espera", type=float, default=30.0,
                    help="segundos maximos esperando a que todo aparezca en la API (por defecto 30)")
    ap.add_argument("--pausa-prueba4", type=float, default=3.0, help=argparse.SUPPRESS)
    a = ap.parse_args(argv)

    if not a.env.is_file():
        print("ERROR: no existe %s" % a.env, file=sys.stderr)
        return 2
    env = leer_env(a.env)
    prefijo = env.get("TOPIC_PREFIX", "").strip().rstrip("/")
    api = env.get("API_URL", "").strip().rstrip("/")
    if not prefijo:
        print("ERROR: TOPIC_PREFIX vacio en %s" % a.env, file=sys.stderr)
        return 2
    base_id = prefijo.split("/", 1)[0]
    cid_suscriptor = env.get("MQTT_CLIENT_ID", "").strip()
    prohibidos = {cid_suscriptor} | {"%s-nodo%d" % (base_id, n) for n in range(1, 6)}
    try:
        port = int(env.get("MQTT_PORT", "") or 1883)
    except ValueError:
        print("ERROR: MQTT_PORT no es un numero en %s" % a.env, file=sys.stderr)
        return 2
    cfg = {
        "host": env.get("MQTT_HOST", "").strip() or "broker.hivemq.com",
        "port": port,
        "usuario": env.get("MQTT_USER", "").strip(),
        "contrasena": env.get("MQTT_PASSWORD", ""),
        "prefijo": prefijo,
        "client_id": armar_client_id(prefijo, prohibidos),
    }

    escenarios = ESCENARIOS if a.escenario == "todo" else (a.escenario,)
    inicio = datetime.now(timezone.utc)
    plan = Plan()
    for e in escenarios:
        FUNCIONES[e](plan, a.seq_base, inicio)

    print("Broker : %s:%d (QoS 1, sin retain)" % (cfg["host"], cfg["port"]))
    print("Prefijo: %s" % prefijo)
    print("Escenario(s): %s   seq-base: %d   hora: %s" % (",".join(escenarios), a.seq_base, iso(inicio)))
    try:
        publicar(cfg, plan, a.pausa_prueba4)
    except SystemExit as e:
        print(e, file=sys.stderr)
        return 2
    print("Publicados %d mensajes." % len(plan.publicaciones))

    if not a.verificar:
        return 0
    if not api:
        print("ERROR: API_URL vacio en %s; no se puede verificar" % a.env, file=sys.stderr)
        return 1
    print()
    print("Verificando por la API (%s), hasta %.0f s ..." % (api, a.espera))
    limite = time.monotonic() + a.espera
    time.sleep(min(3.0, a.espera))
    while True:
        res = revisar(api, plan, inicio)
        if all(ok for ok, _ in res) or time.monotonic() >= limite:
            break
        time.sleep(3)
    for _, texto in res:
        print("  " + texto)
    faltan = sum(1 for ok, _ in res if not ok)
    print()
    if faltan:
        print("RESULTADO: FALTAN %d de %d. Revisa suscriptor\\suscriptor.log y el log de la API."
              % (faltan, len(res)))
        return 1
    print("RESULTADO: OK, las %d cosas esperadas estan en la API." % len(res))
    return 0


if __name__ == "__main__":
    sys.exit(main())

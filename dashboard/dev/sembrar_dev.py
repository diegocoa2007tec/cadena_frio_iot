"""Llena la base de DESARROLLO (cadenafrio_dev) con datos de ejemplo, por la API LOCAL.

No se conecta a MySQL: hace POST a la API que levanta dashboard/dev/levantar_api_dev.sh
(127.0.0.1:8000, ENVIO_ID=ENV-PRUEBAS), igual que el suscriptor y que
api/tests/test_dashboard_mysql.py. Solo acepta una API en localhost o 127.0.0.1.

Uso (desde la raíz del repo; solo biblioteca estándar):
  python3 dashboard/dev/sembrar_dev.py                 # dry-run: dice qué mandaría, no se conecta a nada
  python3 dashboard/dev/sembrar_dev.py --apply         # manda todo
  python3 dashboard/dev/sembrar_dev.py --apply --vivo  # y luego sigue mandando lecturas cada 15 s (Ctrl+C)
  python3 dashboard/dev/sembrar_dev.py --apply --solo-vivo  # solo las lecturas cada 15 s (ya sembrado)

Qué manda:
  1. Los bloques de pruebas/ (bloque_valido dos veces, bloque_conflicto y bloque_invalido),
     como las pruebas 1, 2, 2b y 3 de correr_pruebas.sh.
  2. --dias (7) de telemetría de los nodos 1 a 4, una lectura por minuto, con las variables
     del catálogo v3: ratos fuera de 2 a 8 °C, aperturas de puerta, un impacto y una inclinación.
  3. Alarmas de los 6 tipos y estados (en_linea, bateria_baja, actuando:<tipo>).
  4. Al final: el nodo 4 se calla, manda su LWT y el nodo 5 reporta sin_comunicacion del 4.

Los seq/aseq salen del minuto y los valores son deterministas: si se vuelve a correr, lo ya
guardado sale como "repetidas" (no como conflicto). Los estados sí se duplican (la API no
detecta estados repetidos), por eso solo se mandan los de las últimas 24 h.
"""
from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlparse

DIR_DEV = Path(__file__).resolve().parent
RAIZ = DIR_DEV.parent.parent
ENV_DEV = DIR_DEV / ".env.dev"
HOSTS_PERMITIDOS = ("127.0.0.1", "localhost")
ENVIO_ESPERADO = "ENV-PRUEBAS"
EPOCA = datetime(2026, 1, 1, tzinfo=timezone.utc)   # seq = minutos desde aquí
SEQ_VIVO = 10_000_000                               # seq de --vivo: 10 000 000 + (segundos // 15)
TANDA = 200                                         # máximo de líneas por POST


# ------------------------------------------------------------------ configuración
def leer_env(ruta: Path) -> dict:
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


def iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def minuto_de(dt: datetime) -> int:
    return int((dt - EPOCA).total_seconds() // 60)


def hora_de(m: int) -> datetime:
    return EPOCA + timedelta(minutes=m)


# ------------------------------------------------------------------ datos deterministas
def ruido(nodo: int, m: int, k: int) -> float:
    """Número entre -0.5 y 0.5 que depende solo de (nodo, minuto, k)."""
    return ((nodo * 7919 + m * 104729 + k * 1299709) % 1000) / 1000 - 0.5


def onda_diaria(m: int) -> float:
    # sube y baja una vez al día (sin math: un triángulo basta)
    x = (m % 1440) / 1440
    return 4 * x - 1 if x < 0.5 else 3 - 4 * x   # -1 → 1 → -1


def excursion(nodo: int, m: int) -> float:
    d = m % 1440
    if nodo == 2 and 800 <= d < 830:        # nodo 2 se calienta 30 min al día (> 8 °C)
        return 4.6
    if nodo == 1 and 300 <= d < 312:        # nodo 1 baja de 2 °C 12 min al día
        return -3.8
    return 0.0


def puerta_abierta(m: int) -> bool:
    return m % 240 < 3                       # nodo 3: la puerta se abre 3 min cada 4 h


def lectura(nodo: int, m: int) -> dict:
    base = {1: 5.0, 2: 4.6, 3: 5.4, 4: 4.2}[nodo]
    temp = base + 1.1 * onda_diaria(m + nodo * 90) + 0.3 * ruido(nodo, m, 1) + excursion(nodo, m)
    if nodo == 3 and puerta_abierta(m):
        temp += 1.5
    bat = 4.15 - ((m + nodo * 3000) % 20160) / 20160 * 0.45   # baja en 14 días y "se recarga"
    if nodo == 2:
        bat -= 0.55                                            # nodo 2 con batería baja (~3.2-3.6 V)
    l = {"nodo_id": nodo, "seq": m, "timestamp": iso(hora_de(m)), "sync": True,
         "temp": round(temp, 2), "bat": round(bat, 2)}
    if nodo in (1, 2):
        l["hum"] = round(60 + 6 * ruido(nodo, m, 2) + 3 * onda_diaria(m), 1)
    if nodo == 3:
        abierta = 1 if puerta_abierta(m) else 0
        l["luz"] = abierta
        l["apertura"] = abierta
    if nodo == 4:
        l["accel"] = round(3.6 if m % 1000 == 7 else 1.0 + 0.04 * ruido(nodo, m, 3), 3)
        l["inclinacion"] = round(38.0 if 1000 <= m % 1440 < 1005 else 3.0 + ruido(nodo, m, 4), 1)
    return l


def alarmas_de(nodo: int, m: int, anterior: dict | None, l: dict) -> list:
    """Alarmas que mandaría el nodo al ver la lectura l (solo en los cambios)."""
    sal = []
    ts = l["timestamp"]
    fuera = l["temp"] < 2 or l["temp"] > 8
    fuera_antes = anterior is not None and (anterior["temp"] < 2 or anterior["temp"] > 8)
    if fuera and not fuera_antes:
        sal.append({"nodo_id": nodo, "aseq": m * 10 + 1, "tipo": "temperatura", "valor": l["temp"],
                    "umbral": 8.0 if l["temp"] > 8 else 2.0, "sync": True, "timestamp": ts})
    if nodo == 3 and l.get("apertura") == 1 and (anterior is None or anterior.get("apertura") == 0):
        sal.append({"nodo_id": 3, "aseq": m * 10 + 2, "tipo": "apertura", "valor": 1, "umbral": 1,
                    "sync": True, "timestamp": ts})
    if nodo == 4 and l.get("accel", 0) > 3:
        sal.append({"nodo_id": 4, "aseq": m * 10 + 3, "tipo": "impacto", "valor": l["accel"], "umbral": 3.0,
                    "sync": True, "timestamp": ts})
    if nodo == 4 and l.get("inclinacion", 0) > 30 and (anterior is None or anterior.get("inclinacion", 0) <= 30):
        sal.append({"nodo_id": 4, "aseq": m * 10 + 4, "tipo": "orientacion", "valor": l["inclinacion"],
                    "umbral": 30.0, "sync": True, "timestamp": ts})
    if nodo == 2 and l["bat"] < 3.3 and (anterior is None or anterior["bat"] >= 3.3):
        sal.append({"nodo_id": 2, "aseq": m * 10 + 5, "tipo": "bateria", "valor": l["bat"], "umbral": 3.3,
                    "sync": True, "timestamp": ts})
    return sal


# ------------------------------------------------------------------ plan
def armar_plan(ahora: datetime, dias: int) -> dict:
    fin = minuto_de(ahora)
    inicio = fin - dias * 1440
    silencio_4 = fin - 10                    # el nodo 4 deja de mandar 10 min antes del final
    bloques = []
    for nombre in ("bloque_valido.json", "bloque_valido.json", "bloque_conflicto.json", "bloque_invalido.json"):
        bloques.append((nombre, json.loads((RAIZ / "pruebas" / nombre).read_text(encoding="utf-8"))))

    telemetria, alarmas, estados = {}, [], []
    hace_24h = fin - 1440
    for nodo in (1, 2, 3, 4):
        lineas, anterior = [], None
        ultimo = silencio_4 if nodo == 4 else fin
        for m in range(inicio, ultimo + 1):
            l = lectura(nodo, m)
            lineas.append(l)
            for a in alarmas_de(nodo, m, anterior, l):
                alarmas.append(a)
                # el nodo 5 activa el actuador (solo se registran los de las últimas 24 h)
                if m >= hace_24h:
                    estados.append({"nodo_id": 5, "estado": "actuando:" + a["tipo"], "bat": 3.8, "sync": True,
                                    "timestamp": iso(hora_de(m) + timedelta(seconds=1))})
            anterior = l
        telemetria[nodo] = lineas

    # sin_comunicacion vieja (el nodo 3 sí volvió a hablar después: no queda activa)
    m_sc = fin - 2 * 1440 + 30
    alarmas.append({"nodo_id": 5, "aseq": m_sc * 10 + 6, "tipo": "sin_comunicacion", "valor": 3, "umbral": 35,
                    "sync": True, "timestamp": iso(hora_de(m_sc))})
    estados.sort(key=lambda e: e["timestamp"])
    estados.append({"nodo_id": 2, "estado": "bateria_baja", "bat": 3.25, "sync": True,
                    "timestamp": iso(hora_de(fin - 20))})
    for nodo in (1, 2, 3, 5):
        estados.append({"nodo_id": nodo, "estado": "en_linea", "seq": fin, "pendientes": 0, "deriva_s": 0.3,
                        "bat": 3.9 if nodo != 2 else 3.25, "sync": True, "timestamp": iso(hora_de(fin))})

    # Al final, en este orden (por ts_recepcion): LWT del 4 y sin_comunicacion del 4
    final = [
        ("/api/estado", {"nodo_id": 4, "estado": "desconexion_anormal"}),
        ("/api/alarmas", {"nodo_id": 5, "aseq": fin * 10 + 7, "tipo": "sin_comunicacion", "valor": 4,
                          "umbral": 35, "sync": True, "timestamp": iso(hora_de(fin))}),
    ]
    return {"bloques": bloques, "telemetria": telemetria, "alarmas": alarmas, "estados": estados,
            "final": final, "inicio": hora_de(inicio), "fin": hora_de(fin)}


# ------------------------------------------------------------------ HTTP
class Api:
    def __init__(self, base: str, llave: str):
        self.base = base.rstrip("/")
        self.llave = llave

    def _pedir(self, metodo: str, ruta: str, cuerpo=None):
        datos = None if cuerpo is None else json.dumps(cuerpo).encode("utf-8")
        req = urllib.request.Request(self.base + ruta, data=datos, method=metodo)
        req.add_header("Content-Type", "application/json")
        if metodo == "POST":
            req.add_header("X-API-Key", self.llave)
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.status, json.loads(r.read().decode("utf-8") or "null")
        except urllib.error.HTTPError as e:
            return e.code, e.read().decode("utf-8", "replace")

    def get(self, ruta):
        return self._pedir("GET", ruta)

    def post(self, ruta, cuerpo):
        estado, resp = self._pedir("POST", ruta, cuerpo)
        if estado == 401:
            sys.exit("ALTO: 401. DEV_API_KEY de .env.dev no coincide con la API (¿la levantaste con levantar_api_dev.sh?)")
        if estado != 200:
            sys.exit("ALTO: {} {} respondió {}: {}".format("POST", ruta, estado, resp))
        return resp


def sumar(total: dict, resp: dict):
    for k, v in resp.items():
        if isinstance(v, int):
            total[k] = total.get(k, 0) + v


def vivo(api: Api):
    print("\nModo vivo: lecturas de los nodos 1, 2 y 3 cada 15 s; el nodo 4 sigue callado. Ctrl+C para salir.")
    vuelta = 0
    while True:
        ahora = datetime.now(timezone.utc).replace(microsecond=0)
        m = minuto_de(ahora)
        seq = SEQ_VIVO + int(ahora.timestamp()) // 15
        for nodo in (1, 2, 3):
            l = lectura(nodo, m)
            l["seq"], l["timestamp"] = seq, iso(ahora)
            api.post("/api/telemetria", {"nodo_id": nodo, "topico": "dashboard/dev/sembrar_dev.py", "lineas": [l]})
        if vuelta % 4 == 0:
            api.post("/api/estado", {"nodo_id": 5, "estado": "en_linea", "bat": 3.8, "sync": True,
                                     "timestamp": iso(ahora)})
        print("  {} enviado (seq {})".format(iso(ahora), seq))
        vuelta += 1
        time.sleep(15)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--apply", action="store_true", help="mandar de verdad (sin esto es dry-run)")
    ap.add_argument("--vivo", action="store_true", help="después, seguir mandando lecturas cada 15 s")
    ap.add_argument("--solo-vivo", action="store_true",
                    help="no sembrar: solo mandar lecturas cada 15 s (para una base ya sembrada)")
    ap.add_argument("--api", default="http://127.0.0.1:8000", help="API local (solo localhost o 127.0.0.1)")
    ap.add_argument("--dias", type=int, default=7, help="días de telemetría (1 a 14)")
    args = ap.parse_args()

    url = urlparse(args.api)
    if url.scheme != "http" or url.hostname not in HOSTS_PERMITIDOS:
        print("ALTO: --api={} . Solo se permite una API local (http://127.0.0.1 o http://localhost).".format(args.api))
        return 3
    if not 1 <= args.dias <= 14:
        print("ALTO: --dias debe estar entre 1 y 14.")
        return 2

    plan = armar_plan(datetime.now(timezone.utc), args.dias)
    if args.solo_vivo:
        print("API:        {}  (envío esperado {})".format(args.api, ENVIO_ESPERADO))
        print("Solo vivo:  una lectura de los nodos 1, 2 y 3 cada 15 s y en_linea del nodo 5 cada minuto; sin siembra.")
        if not args.apply:
            print("\nDRY-RUN: no se mandó nada ni se conectó a la API. Para mandarlo: --apply --solo-vivo")
            return 0
    lineas = sum(len(v) for v in plan["telemetria"].values())
    posts_tele = sum((len(v) + TANDA - 1) // TANDA for v in plan["telemetria"].values())
    print("API:        {}  (envío esperado {})".format(args.api, ENVIO_ESPERADO))
    print("Periodo:    {} a {} (UTC)".format(iso(plan["inicio"]), iso(plan["fin"])))
    print("Bloques de pruebas/: {}".format(", ".join(n for n, _ in plan["bloques"])))
    print("Telemetría: {} líneas de los nodos 1-4 en {} POST de hasta {}".format(lineas, posts_tele, TANDA))
    tipos = {}
    for a in plan["alarmas"]:
        tipos[a["tipo"]] = tipos.get(a["tipo"], 0) + 1
    print("Alarmas:    {} ({})".format(len(plan["alarmas"]) + 1,
                                       ", ".join("{} {}".format(n, t) for t, n in sorted(tipos.items()))
                                       + ", +1 sin_comunicacion del nodo 4"))
    print("Estados:    {} (+ LWT del nodo 4)".format(len(plan["estados"])))

    if not args.apply:
        print("\nDRY-RUN: no se mandó nada ni se conectó a la API. Para mandarlo: --apply")
        return 0

    if not ENV_DEV.exists():
        print("Falta {}. Copia .env.dev.example a .env.dev y llénalo.".format(ENV_DEV))
        return 1
    llave = leer_env(ENV_DEV).get("DEV_API_KEY", "")
    if not llave:
        print("Falta DEV_API_KEY en .env.dev")
        return 1
    api = Api(args.api, llave)

    try:
        estado, salud = api.get("/api/health")
    except urllib.error.URLError as e:
        print("No se pudo conectar a {}: {}. ¿Está corriendo levantar_api_dev.sh?".format(args.api, e.reason))
        return 1
    codigo = (salud.get("envio_activo") or {}).get("codigo") if isinstance(salud, dict) else None
    if estado != 200 or salud.get("db") != "ok" or codigo != ENVIO_ESPERADO:
        print("ALTO: /api/health no está listo o el envío activo no es {}: {}".format(ENVIO_ESPERADO, salud))
        return 1
    print("\n/api/health: db=ok, envío {}".format(codigo))

    if args.solo_vivo:
        try:
            vivo(api)
        except KeyboardInterrupt:
            print("\nModo vivo detenido.")
        return 0

    print("\n1. Bloques de pruebas/")
    for nombre, cuerpo in plan["bloques"]:
        print("   {:24} {}".format(nombre, api.post("/api/telemetria", cuerpo)))

    print("2. Telemetría")
    for nodo, lineas_nodo in plan["telemetria"].items():
        total = {}
        for i in range(0, len(lineas_nodo), TANDA):
            sumar(total, api.post("/api/telemetria", {"nodo_id": nodo, "topico": "dashboard/dev/sembrar_dev.py",
                                                      "lineas": lineas_nodo[i:i + TANDA]}))
        print("   nodo {}: {}".format(nodo, total))

    print("3. Alarmas y estados")
    total = {}
    for a in plan["alarmas"]:
        sumar(total, api.post("/api/alarmas", a))
    print("   alarmas: {}".format(total))
    total = {}
    for e in plan["estados"]:
        sumar(total, api.post("/api/estado", e))
    print("   estados: {}".format(total))

    print("4. Nodo 4 desconectado")
    for ruta, cuerpo in plan["final"]:
        print("   {} {}: {}".format(ruta, cuerpo.get("estado") or cuerpo.get("tipo"), api.post(ruta, cuerpo)))

    print("\nListo. Abre http://localhost:5173 (sin --vivo, los nodos pasan a 'fuera de línea' en 2 min).")
    if args.vivo:
        try:
            vivo(api)
        except KeyboardInterrupt:
            print("\nModo vivo detenido.")
    return 0


if __name__ == "__main__":
    sys.exit(main())

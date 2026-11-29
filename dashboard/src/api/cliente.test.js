import { describe, expect, it, vi } from "vitest";
import {
  ErrorConexion, ErrorHttp, alarmas, armarUrl, interpretarSalud, mediciones, pedir, salud, series,
} from "./cliente.js";

const DIR = "https://x.trycloudflare.com";

function respuesta(status, cuerpo) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => {
      if (cuerpo === undefined) throw new SyntaxError("no JSON");
      return cuerpo;
    },
  };
}

describe("pedir", () => {
  it("solo hace GET, sin headers ni cuerpo", async () => {
    const fetchFn = vi.fn(async () => respuesta(200, { status: "ok" }));
    await pedir(DIR, "/api/health", {}, { fetchFn });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, opciones] = fetchFn.mock.calls[0];
    expect(url).toBe(`${DIR}/api/health`);
    expect(opciones.method).toBe("GET");
    expect(opciones.headers).toBeUndefined();
    expect(opciones.body).toBeUndefined();
  });

  it("un error de red (CORS, túnel caído) se vuelve ErrorConexion con la dirección", async () => {
    const fetchFn = vi.fn(async () => { throw new TypeError("Failed to fetch"); });
    const e = await pedir(DIR, "/api/resumen", {}, { fetchFn }).catch((x) => x);
    expect(e).toBeInstanceOf(ErrorConexion);
    expect(e.direccion).toBe(DIR);
    expect(e.message).toContain(DIR);
  });

  it("503 y 422 se vuelven ErrorHttp con el detail de la API", async () => {
    let fetchFn = vi.fn(async () => respuesta(503, { detail: "base de datos no disponible" }));
    let e = await pedir(DIR, "/api/resumen", {}, { fetchFn }).catch((x) => x);
    expect(e).toBeInstanceOf(ErrorHttp);
    expect(e.status).toBe(503);
    expect(e.detalle).toBe("base de datos no disponible");

    fetchFn = vi.fn(async () => respuesta(422, { detail: "rango demasiado grande para intervalo=minuto: máximo 48 h" }));
    e = await pedir(DIR, "/api/series", {}, { fetchFn }).catch((x) => x);
    expect(e.status).toBe(422);
    expect(e.detalle).toMatch(/48 h/);
  });

  it("los errores de validación de FastAPI (lista) se leen en texto", async () => {
    const fetchFn = vi.fn(async () => respuesta(422, { detail: [{ loc: ["query", "limite"], msg: "debe ser ≤ 5000" }] }));
    const e = await pedir(DIR, "/api/mediciones", {}, { fetchFn }).catch((x) => x);
    expect(e.detalle).toBe("limite: debe ser ≤ 5000");
  });

  it("una respuesta 200 que no es JSON (p. ej. página del túnel) es ErrorConexion", async () => {
    const fetchFn = vi.fn(async () => respuesta(200, undefined));
    await expect(pedir(DIR, "/api/health", {}, { fetchFn })).rejects.toBeInstanceOf(ErrorConexion);
  });

  it("el timeout aborta y da ErrorConexion", async () => {
    const fetchFn = (url, { signal }) => new Promise((_, rechazar) => {
      signal.addEventListener("abort", () => rechazar(new DOMException("abortado", "AbortError")));
    });
    await expect(pedir(DIR, "/api/health", {}, { fetchFn, timeoutMs: 10 })).rejects.toBeInstanceOf(ErrorConexion);
  });
});

describe("parámetros de los endpoints", () => {
  it("armarUrl omite null, undefined y vacío", () => {
    expect(armarUrl(DIR, "/api/alarmas", { tipo: "", nodo_id: undefined, limite: 50, desde: null }))
      .toBe(`${DIR}/api/alarmas?limite=50`);
  });

  it("series, mediciones y alarmas mandan sus parámetros en la URL", async () => {
    const fetchFn = vi.fn(async () => respuesta(200, {}));
    await series(DIR, { variable: "temp", intervalo: "hora", desde: "2026-11-21T20:00:00.000Z", hasta: "2026-11-28T20:00:00.000Z" }, { fetchFn });
    await mediciones(DIR, { nodoId: 3, variable: "luz", desde: "2026-11-28T19:00:00.000Z" }, { fetchFn });
    await alarmas(DIR, { tipo: "sin_comunicacion" }, { fetchFn });
    const urls = fetchFn.mock.calls.map((c) => new URL(c[0]));
    expect(urls[0].pathname).toBe("/api/series");
    expect(Object.fromEntries(urls[0].searchParams)).toEqual({
      variable: "temp", intervalo: "hora", desde: "2026-11-21T20:00:00.000Z", hasta: "2026-11-28T20:00:00.000Z",
    });
    expect(Object.fromEntries(urls[1].searchParams)).toEqual({
      nodo_id: "3", variable: "luz", desde: "2026-11-28T19:00:00.000Z", limite: "5000",
    });
    expect(Object.fromEntries(urls[2].searchParams)).toEqual({ tipo: "sin_comunicacion", limite: "500" });
    for (const c of fetchFn.mock.calls) expect(c[1].method).toBe("GET");
  });
});

describe("interpretarSalud", () => {
  const ok = {
    status: "ok", db: "ok", envio_activo: { id_envio: 2, codigo: "ENV-PRUEBAS", estado: "en_transito" },
    catalogo: { cargado: true, detalle: null },
  };

  it("conectado", async () => {
    const fetchFn = vi.fn(async () => respuesta(200, ok));
    const datos = await salud(DIR, { fetchFn });
    expect(interpretarSalud(datos, null)).toEqual({ clave: "conectado", texto: "Conectado", envio: "ENV-PRUEBAS", detalle: null });
  });

  it("sin base de datos (db=error o sin envío activo)", () => {
    const r = interpretarSalud({ ...ok, db: "error", envio_activo: null, catalogo: { detalle: "no se pudo conectar a MySQL al arrancar" } }, null);
    expect(r).toMatchObject({ clave: "sin_base", texto: "Sin base de datos", detalle: "no se pudo conectar a MySQL al arrancar" });
    expect(interpretarSalud({ ...ok, envio_activo: null }, null).clave).toBe("sin_base");
  });

  it("sin conexión", () => {
    expect(interpretarSalud(null, new ErrorConexion(DIR)).clave).toBe("sin_conexion");
  });
});

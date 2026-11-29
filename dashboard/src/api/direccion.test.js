import { describe, expect, it } from "vitest";
import {
  CLAVE_STORAGE, DIRECCION_LOCAL, borrarDireccion, direccionPorDefecto, esContenidoMixto, guardarDireccion,
  leerDireccion, normalizarDireccion,
} from "./direccion.js";

function storageFalso(inicial = {}) {
  const datos = new Map(Object.entries(inicial));
  return {
    getItem: (k) => (datos.has(k) ? datos.get(k) : null),
    setItem: (k, v) => datos.set(k, String(v)),
    removeItem: (k) => datos.delete(k),
    datos,
  };
}

const storageQueTruena = {
  getItem() { throw new Error("SecurityError"); },
  setItem() { throw new Error("QuotaExceededError"); },
  removeItem() { throw new Error("SecurityError"); },
};

describe("direccionPorDefecto", () => {
  it("sin VITE_API_URL → http://127.0.0.1:8000", () => {
    expect(direccionPorDefecto({})).toBe(DIRECCION_LOCAL);
    expect(direccionPorDefecto(undefined)).toBe(DIRECCION_LOCAL);
    expect(direccionPorDefecto({ VITE_API_URL: "" })).toBe(DIRECCION_LOCAL);
  });

  it("con VITE_API_URL la usa (normalizada)", () => {
    expect(direccionPorDefecto({ VITE_API_URL: "https://algo.trycloudflare.com/" })).toBe("https://algo.trycloudflare.com");
  });

  it("una VITE_API_URL inválida no rompe: usa la local", () => {
    expect(direccionPorDefecto({ VITE_API_URL: "algo.trycloudflare.com" })).toBe(DIRECCION_LOCAL);
  });
});

describe("normalizarDireccion", () => {
  it("quita espacios, barra final y /docs o /api", () => {
    expect(normalizarDireccion("  https://a-b-c.trycloudflare.com/  ").valor).toBe("https://a-b-c.trycloudflare.com");
    expect(normalizarDireccion("https://a-b-c.trycloudflare.com/docs").valor).toBe("https://a-b-c.trycloudflare.com");
    expect(normalizarDireccion("https://a-b-c.trycloudflare.com/api/").valor).toBe("https://a-b-c.trycloudflare.com");
    expect(normalizarDireccion("http://127.0.0.1:8000").valor).toBe("http://127.0.0.1:8000");
    expect(normalizarDireccion("HTTP://LOCALHOST:8000/").valor).toBe("http://localhost:8000");
  });

  it("conserva una ruta base que no sea /api ni /docs", () => {
    expect(normalizarDireccion("https://dominio.com/cadena/").valor).toBe("https://dominio.com/cadena");
  });

  it("rechaza vacío, sin esquema y texto inválido", () => {
    expect(normalizarDireccion("").ok).toBe(false);
    expect(normalizarDireccion("   ").ok).toBe(false);
    expect(normalizarDireccion("a-b-c.trycloudflare.com").error).toMatch(/http/);
    expect(normalizarDireccion("ftp://x.com").ok).toBe(false);
    expect(normalizarDireccion("https://").ok).toBe(false);
    expect(normalizarDireccion(null).ok).toBe(false);
  });
});

describe("leer, guardar y borrar en el storage", () => {
  it("sin nada guardado usa el valor por defecto", () => {
    expect(leerDireccion(storageFalso(), "http://127.0.0.1:8000")).toBe("http://127.0.0.1:8000");
    expect(leerDireccion(null, "https://x.com")).toBe("https://x.com");
  });

  it("guarda normalizada y la vuelve a leer", () => {
    const s = storageFalso();
    const r = guardarDireccion(s, " https://nueva.trycloudflare.com/ ");
    expect(r).toMatchObject({ ok: true, valor: "https://nueva.trycloudflare.com", guardada: true });
    expect(s.datos.get(CLAVE_STORAGE)).toBe("https://nueva.trycloudflare.com");
    expect(leerDireccion(s, DIRECCION_LOCAL)).toBe("https://nueva.trycloudflare.com");
  });

  it("no guarda una dirección inválida", () => {
    const s = storageFalso();
    expect(guardarDireccion(s, "sin-esquema.com")).toMatchObject({ ok: false, guardada: false });
    expect(s.datos.size).toBe(0);
  });

  it("ignora un valor guardado que no es válido", () => {
    const s = storageFalso({ [CLAVE_STORAGE]: "basura" });
    expect(leerDireccion(s, DIRECCION_LOCAL)).toBe(DIRECCION_LOCAL);
  });

  it("borrar regresa al valor por defecto", () => {
    const s = storageFalso({ [CLAVE_STORAGE]: "https://vieja.trycloudflare.com" });
    expect(borrarDireccion(s)).toBe(true);
    expect(leerDireccion(s, DIRECCION_LOCAL)).toBe(DIRECCION_LOCAL);
  });

  it("un storage que lanza errores no rompe nada", () => {
    expect(leerDireccion(storageQueTruena, DIRECCION_LOCAL)).toBe(DIRECCION_LOCAL);
    expect(guardarDireccion(storageQueTruena, "https://x.com")).toMatchObject({ ok: true, valor: "https://x.com", guardada: false });
    expect(borrarDireccion(storageQueTruena)).toBe(false);
  });
});

describe("esContenidoMixto", () => {
  it("https + http se bloquea; lo demás no", () => {
    expect(esContenidoMixto("https:", "http://127.0.0.1:8000")).toBe(true);
    expect(esContenidoMixto("https:", "https://x.trycloudflare.com")).toBe(false);
    expect(esContenidoMixto("http:", "http://127.0.0.1:8000")).toBe(false);
  });
});

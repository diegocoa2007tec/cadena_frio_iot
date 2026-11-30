import { describe, expect, it } from "vitest";
import { compararAlarmas, nodosSinReportar, temperaturaAhora, veredicto } from "./resumen.js";

const nodo = (id, extra = {}) => ({
  nodo_id: id, nombre: `N${id}`, ultimo_estado: null, ultimo_mensaje: "2026-11-28T20:09:50.200Z",
  segundos_desde: 10, bat: 3.9, en_linea: true, sin_comunicacion: { activa: false, ts: null, umbral: null }, ...extra,
});

describe("temperaturaAhora", () => {
  it("cuenta los nodos dentro de 2–8 °C y da mínima y máxima", () => {
    const r = temperaturaAhora([
      { nodo_id: 1, valor: 5.0 }, { nodo_id: 2, valor: 9.1 }, { nodo_id: 3, valor: 4.2 }, { nodo_id: 4, valor: 8.0 },
    ]);
    expect(r).toEqual({
      total: 4, dentro: 3, fuera: [{ nodo_id: 2, valor: 9.1 }],
      min: { nodo_id: 3, valor: 4.2 }, max: { nodo_id: 2, valor: 9.1 },
    });
  });

  it("sin lecturas", () => {
    expect(temperaturaAhora([])).toEqual({ total: 0, dentro: 0, fuera: [], min: null, max: null });
    expect(temperaturaAhora([{ nodo_id: 1, valor: null }]).total).toBe(0);
  });
});

describe("veredicto", () => {
  const temps = [{ nodo_id: 1, valor: 5 }, { nodo_id: 2, valor: 4 }];

  it("todo en orden", () => {
    const v = veredicto({ ultimaTemp: temps, nodos: [nodo(1), nodo(2)] });
    expect(v.nivel).toBe("bien");
    expect(v.partes).toEqual(["Temperaturas en 2–8 °C", "2 de 2 nodos reportando"]);
  });

  it("temperatura fuera de rango y sin comunicación son alerta", () => {
    const v = veredicto({
      ultimaTemp: [{ nodo_id: 1, valor: 5 }, { nodo_id: 2, valor: 9.13 }],
      nodos: [nodo(1), nodo(2), nodo(4, { en_linea: false, sin_comunicacion: { activa: true, ts: "x", umbral: 35 } })],
    });
    expect(v.nivel).toBe("alerta");
    expect(v.partes).toEqual(["Nodo 2 a 9.1 °C", "Nodo 4 sin comunicación"]);
  });

  it("fuera de línea, sin datos o batería baja son aviso", () => {
    const v = veredicto({
      ultimaTemp: temps,
      nodos: [
        nodo(1, { ultimo_estado: { estado: "bateria_baja" } }),
        nodo(2, { en_linea: false }),
        nodo(3, { ultimo_mensaje: null, en_linea: false }),
      ],
    });
    expect(v.nivel).toBe("aviso");
    expect(v.partes).toEqual(["Nodo 1 con batería baja", "Nodo 2 fuera de línea", "Nodo 3 sin datos"]);
  });
});

describe("veredicto con batería crítica", () => {
  it("una batería Crítica sale en Atención, como sin comunicación", () => {
    const v = veredicto({ ultimaTemp: [{ nodo_id: 1, valor: 5 }], nodos: [nodo(1), nodo(2, { bat: 3.45 })] });
    expect(v.nivel).toBe("alerta");
    expect(v.partes).toEqual(["Nodo 2 con batería crítica (≈ 8 %)"]);
  });

  it("una batería Baja (no crítica) no es alerta", () => {
    expect(veredicto({ ultimaTemp: [{ nodo_id: 1, valor: 5 }], nodos: [nodo(1, { bat: 3.7 })] }).nivel).toBe("bien");
  });
});

describe("veredicto sin temperatura", () => {
  it("no afirma que todo está en rango si no hay lecturas", () => {
    const v = veredicto({ ultimaTemp: [], nodos: [nodo(1)] });
    expect(v).toMatchObject({ nivel: "aviso", partes: ["Sin lecturas de temperatura"] });
  });
});

describe("nodosSinReportar", () => {
  it("lista los que no están en línea", () => {
    expect(nodosSinReportar([nodo(1), nodo(4, { en_linea: false }), nodo(5)])).toEqual([4]);
    expect(nodosSinReportar(undefined)).toEqual([]);
  });
});

describe("compararAlarmas", () => {
  const desde24h = "2026-11-28T20:00:00.000Z";
  const a = (ts) => ({ ts_recepcion: ts });

  it("cuenta las de las 24 h anteriores y la diferencia", () => {
    const lista = [a("2026-11-28T21:00:00.000Z"), a("2026-11-28T19:59:59.000Z"), a("2026-11-28T08:00:00.000Z")];
    expect(compararAlarmas(lista, desde24h, 4, 500)).toEqual({ actuales: 4, previas: 2, diferencia: 2, completa: true });
  });

  it("si la API llegó al límite, la comparación no es completa", () => {
    const lista = Array.from({ length: 500 }, () => a("2026-11-28T21:00:00.000Z"));
    expect(compararAlarmas(lista, desde24h, 500, 500).completa).toBe(false);
  });
});

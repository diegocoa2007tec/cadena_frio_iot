import { describe, expect, it } from "vitest";
import {
  MAXIMO_MS, RANGOS, formatearEje, formatearFechaHora, formatearHora, formatearHoraSeg, haceCuanto, rangoDesde,
} from "./tiempo.js";

describe("horas en Monterrey", () => {
  it("convierte UTC con Z a la hora de Monterrey (UTC-6)", () => {
    expect(formatearHora("2026-11-28T20:05:00.000Z")).toBe("14:05");
    expect(formatearHoraSeg("2026-11-28T20:05:09.000Z")).toBe("14:05:09");
  });

  it("también es UTC-6 en verano (México ya no cambia de horario)", () => {
    expect(formatearHora("2026-07-15T18:30:00Z")).toBe("12:30");
  });

  it("cambia de día al cruzar la medianoche de Monterrey", () => {
    const texto = formatearFechaHora("2026-11-29T03:10:00.000Z");
    expect(texto).toContain("28");
    expect(texto).toContain("21:10:00");
    expect(texto).toMatch(/nov/i);
    expect(formatearFechaHora("2026-11-28T20:05:09.000Z")).toBe("28 nov 2026, 14:05:09");
  });

  it("acepta Date y milisegundos (eje de Recharts)", () => {
    const ms = Date.UTC(2026, 10, 28, 20, 5);
    expect(formatearHora(new Date(ms))).toBe("14:05");
    expect(formatearEje(ms)).toBe("14:05");
    expect(formatearEje(ms, true)).toMatch(/^28 nov 14:05$/i);
  });

  it("valores vacíos o inválidos no truenan", () => {
    expect(formatearHora(null)).toBe("—");
    expect(formatearHora(undefined)).toBe("—");
    expect(formatearFechaHora("no es fecha")).toBe("—");
    expect(formatearEje(null)).toBe("");
  });
});

describe("haceCuanto", () => {
  it("segundos, minutos, horas y días", () => {
    expect(haceCuanto(9.8)).toBe("hace 10 s");
    expect(haceCuanto(0)).toBe("hace 0 s");
    expect(haceCuanto(59)).toBe("hace 59 s");
    expect(haceCuanto(60)).toBe("hace 1 min");
    expect(haceCuanto(530)).toBe("hace 8 min");
    expect(haceCuanto(3600)).toBe("hace 1 h");
    expect(haceCuanto(47 * 3600)).toBe("hace 47 h");
    expect(haceCuanto(3 * 86400)).toBe("hace 3 d");
  });

  it("null o basura → sin datos; negativos se tratan como 0", () => {
    expect(haceCuanto(null)).toBe("sin datos");
    expect(haceCuanto(undefined)).toBe("sin datos");
    expect(haceCuanto("abc")).toBe("sin datos");
    expect(haceCuanto(-3)).toBe("hace 0 s");
  });
});

describe("rangoDesde", () => {
  const ahora = new Date("2026-11-28T20:00:00.000Z");

  it("elige minuto para 1 h, 6 h y 24 h, y hora para 7 días", () => {
    expect(rangoDesde("1h", ahora)).toEqual({
      desde: "2026-11-28T19:00:00.000Z", hasta: "2026-11-28T20:00:00.000Z", intervalo: "minuto", ms: 3600000,
    });
    expect(rangoDesde("6h", ahora).desde).toBe("2026-11-28T14:00:00.000Z");
    expect(rangoDesde("6h", ahora).intervalo).toBe("minuto");
    expect(rangoDesde("24h", ahora).desde).toBe("2026-11-27T20:00:00.000Z");
    expect(rangoDesde("24h", ahora).intervalo).toBe("minuto");
    expect(rangoDesde("7d", ahora)).toMatchObject({ desde: "2026-11-21T20:00:00.000Z", intervalo: "hora" });
  });

  it("todos los rangos caben en los límites de /api/series (48 h minuto, 90 d hora)", () => {
    expect(MAXIMO_MS.minuto).toBe(48 * 3600 * 1000);
    expect(MAXIMO_MS.hora).toBe(90 * 24 * 3600 * 1000);
    for (const r of RANGOS) {
      const x = rangoDesde(r.id, ahora);
      const ms = new Date(x.hasta) - new Date(x.desde);
      expect(ms).toBeLessThanOrEqual(MAXIMO_MS[x.intervalo]);
      expect(x.desde.endsWith("Z") && x.hasta.endsWith("Z")).toBe(true);
    }
  });

  it("un rango desconocido lanza error", () => {
    expect(() => rangoDesde("30d", ahora)).toThrow(/desconocido/);
  });
});

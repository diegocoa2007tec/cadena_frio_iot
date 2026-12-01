import { describe, expect, it } from "vitest";
import {
  combinarSeries, eventosImpacto, periodosApertura, puntosMediciones, resumenCaja, resumenSeries, serieApertura, serieCaja,
  serieImpacto,
} from "./series.js";

describe("combinarSeries", () => {
  it("junta las series por nodo en filas por t, ordenadas", () => {
    const series = [
      { nodo_id: 1, nombre: "Termómetro A", puntos: [
        { t: "2026-11-28T19:59:00.000Z", min: 4.6, max: 4.9, prom: 4.75, n: 6 },
        { t: "2026-11-28T19:58:00.000Z", min: 4.5, max: 4.8, prom: 4.65, n: 6 },
      ] },
      { nodo_id: 2, nombre: "Termómetro B", puntos: [
        { t: "2026-11-28T19:59:00.000Z", min: 1.5, max: 1.5, prom: 1.5, n: 1 },
      ] },
    ];
    const t58 = Date.parse("2026-11-28T19:58:00.000Z");
    const t59 = Date.parse("2026-11-28T19:59:00.000Z");
    expect(combinarSeries(series)).toEqual([
      { t: t58, n1: 4.65, n1_min: 4.5, n1_max: 4.8 },
      { t: t59, n1: 4.75, n1_min: 4.6, n1_max: 4.9, n2: 1.5, n2_min: 1.5, n2_max: 1.5 },
    ]);
  });

  it("vacío o null → []", () => {
    expect(combinarSeries([])).toEqual([]);
    expect(combinarSeries(null)).toEqual([]);
  });
});

describe("puntosMediciones", () => {
  it("usa ts_nodo como t en milisegundos", () => {
    expect(puntosMediciones([{ ts_nodo: "2026-11-28T20:05:00.000Z", valor: 4.6 }]))
      .toEqual([{ t: Date.parse("2026-11-28T20:05:00.000Z"), valor: 4.6 }]);
  });
});

describe("resumenSeries", () => {
  it("último, mínimo, máximo y promedio ponderado por nodo", () => {
    const r = resumenSeries([
      { nodo_id: 1, nombre: "A", puntos: [
        { t: "2026-11-28T19:58:00.000Z", min: 4.0, max: 5.0, prom: 4.5, n: 2 },
        { t: "2026-11-28T19:59:00.000Z", min: 6.0, max: 9.0, prom: 7.5, n: 1 },
      ] },
      { nodo_id: 2, nombre: "B", puntos: [] },
    ]);
    expect(r).toEqual([{ nodo_id: 1, nombre: "A", ultimo: 7.5, min: 4, max: 9, prom: 5.5 }]);
  });
});

describe("carrusel", () => {
  const pt = (t, prom, n = 1, min = prom, max = prom) => ({ t, prom, n, min, max });

  it("serieCaja junta los nodos 1 y 2 en una sola línea e ignora los demás", () => {
    const series = [
      { nodo_id: 1, puntos: [pt("2026-11-28T20:00:00Z", 5), pt("2026-11-28T20:01:00Z", 6, 1)] },
      { nodo_id: 2, puntos: [pt("2026-11-28T20:01:00Z", 9, 3, 8, 10), pt("2026-11-28T20:02:00Z", 7)] },
      { nodo_id: 3, puntos: [pt("2026-11-28T20:00:00Z", 30)] },
    ];
    const f = serieCaja(series);
    expect(f.map((x) => [x.temp, x.nodos])).toEqual([[5, [1]], [(6 + 27) / 4, [1, 2]], [7, [2]]]);
    expect(f[1]).toMatchObject({ min: 6, max: 10 });
    expect(resumenCaja(f)).toMatchObject({ ultimo: 7, nodo: 2, min: 5, max: 10 });
    expect(resumenCaja([])).toBeNull();
  });

  it("serieImpacto usa el máximo de accel e inclinación del nodo 4, y eventosImpacto marca golpes y mala orientación", () => {
    const accel = { series: [{ nodo_id: 4, puntos: [pt("2026-11-28T20:00:00Z", 1, 1, 1, 3.5), pt("2026-11-28T20:01:00Z", 1)] }] };
    const incl = { series: [{ nodo_id: 4, puntos: [pt("2026-11-28T20:01:00Z", 30, 1, 20, 60)] }] };
    const f = serieImpacto(accel, incl);
    expect(f.map((x) => [x.accel, x.inclinacion])).toEqual([[3.5, null], [1, 60]]);
    const e = eventosImpacto(f, 3, 45);
    expect(e.map((x) => [x.golpe, x.mala])).toEqual([[false, true], [true, false]]);
  });

  it("serieApertura y periodosApertura juntan los minutos seguidos con la caja abierta", () => {
    const luz = { series: [{ nodo_id: 3, puntos: [
      pt("2026-11-28T20:00:00Z", 0), pt("2026-11-28T20:01:00Z", 0.2, 5, 0, 1), pt("2026-11-28T20:02:00Z", 1),
      pt("2026-11-28T20:03:00Z", 0), pt("2026-11-28T20:05:00Z", 1),
    ] }] };
    const f = serieApertura([luz, { series: [] }]);
    expect(f.map((x) => x.abierta)).toEqual([0, 1, 1, 0, 1]);
    const p = periodosApertura(f, 60000);
    expect(p.map((x) => [new Date(x.desde).toISOString(), x.intervalos])).toEqual([
      ["2026-11-28T20:05:00.000Z", 1], ["2026-11-28T20:01:00.000Z", 2],
    ]);
    expect(p[1].hasta - p[1].desde).toBe(120000);
  });
});

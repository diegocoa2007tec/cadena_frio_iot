import { describe, expect, it } from "vitest";
import { combinarSeries, puntosMediciones, resumenSeries } from "./series.js";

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

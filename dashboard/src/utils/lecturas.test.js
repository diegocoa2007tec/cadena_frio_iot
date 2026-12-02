import { describe, expect, it } from "vitest";
import {
  lecturaApertura, lecturaImpacto, lecturaTemperatura, lecturasDeNodo, ultimaActivacion,
} from "./lecturas.js";

describe("columna Lectura", () => {
  it("temperatura: valor y si está en 20–25 °C", () => {
    expect(lecturaTemperatura(22.43)).toEqual({ valor: "22.4 °C", estado: { nivel: "bien", texto: "En rango" } });
    expect(lecturaTemperatura(25.2).estado).toEqual({ nivel: "alerta", texto: "Fuera de rango" });
    expect(lecturaTemperatura(null)).toBeNull();
  });

  it("apertura: abierta si luz o apertura lo dicen", () => {
    expect(lecturaApertura(0, null).valor).toBe("Cerrada");
    expect(lecturaApertura(0, 1).valor).toBe("Abierta");
    expect(lecturaApertura(null, undefined)).toBeNull();
  });

  it("impacto: golpe o en reposo, y orientación", () => {
    expect(lecturaImpacto(1.02, 50).valor).toBe("En reposo · Mala orientación");
    expect(lecturaImpacto(1.02, 50).estado.nivel).toBe("alerta");
    expect(lecturaImpacto(3.4, 10).valor).toBe("Golpe · Bien orientada");
    expect(lecturaImpacto(2.5, 45).valor).toBe("Movimiento brusco · Bien orientada");
    expect(lecturaImpacto(1.0, null)).toMatchObject({ valor: "En reposo", estado: { nivel: "bien", texto: "1.00 g" } });
    expect(lecturaImpacto(null, null)).toBeNull();
  });

  it("actuadores: la activación más reciente de /api/estados", () => {
    const estados = [
      { estado: "en_linea", ts_nodo: "2026-11-28T20:10:00.000Z" },
      { estado: "actuando:apertura", ts_nodo: "2026-11-28T20:05:00.000Z" },
      { estado: "actuando:impacto", ts_nodo: "2026-11-28T19:00:00.000Z" },
    ];
    expect(ultimaActivacion(estados)).toEqual({ tipo: "apertura", ts: "2026-11-28T20:05:00.000Z" });
    expect(ultimaActivacion([{ estado: "en_linea" }])).toBeNull();
  });

  it("lecturasDeNodo agrupa por variable", () => {
    const l = [{ nodo_id: 4, variable: "accel", valor: 1 }, { nodo_id: 3, variable: "luz", valor: 0 }];
    expect(Object.keys(lecturasDeNodo(l, 4))).toEqual(["accel"]);
  });
});

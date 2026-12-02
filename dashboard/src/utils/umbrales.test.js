import { describe, expect, it } from "vitest";
import {
  BATERIA_CURVA, estadoAceleracion, estadoApertura, estadoBateria, estadoHumedad, estadoInclinacion,
  estadoTemperatura, interpretar, porcentajeBateria, voltajeParaPorcentaje,
} from "./umbrales.js";

const clave = (r) => [r.nivel, r.texto];

describe("estadoTemperatura", () => {
  it("Normal de 20.5 a 26.5 °C (límites incluidos)", () => {
    expect(clave(estadoTemperatura(22.5))).toEqual(["bien", "Normal"]);
    expect(clave(estadoTemperatura(20.5))).toEqual(["bien", "Normal"]);
    expect(clave(estadoTemperatura(26.5))).toEqual(["bien", "Normal"]);
    expect(estadoTemperatura(22.5).significado).toBe("Dentro del rango seguro");
  });

  it("Cerca del límite entre 20 y 20.5 y entre 26.5 y 27 °C", () => {
    expect(clave(estadoTemperatura(20))).toEqual(["aviso", "Cerca del límite"]);
    expect(clave(estadoTemperatura(20.49))).toEqual(["aviso", "Cerca del límite"]);
    expect(clave(estadoTemperatura(26.51))).toEqual(["aviso", "Cerca del límite"]);
    expect(clave(estadoTemperatura(27))).toEqual(["aviso", "Cerca del límite"]);
  });

  it("Fuera de rango con menos de 20 o más de 27 °C", () => {
    expect(clave(estadoTemperatura(19.99))).toEqual(["alerta", "Fuera de rango"]);
    expect(clave(estadoTemperatura(27.01))).toEqual(["alerta", "Fuera de rango"]);
    expect(estadoTemperatura(28).significado).toMatch(/Más de 27/);
    expect(estadoTemperatura(5).significado).toMatch(/Menos de 20/);
  });

  it("sin dato", () => {
    expect(estadoTemperatura(null)).toMatchObject({ nivel: null, texto: "Sin dato" });
    expect(estadoTemperatura("abc").texto).toBe("Sin dato");
  });
});

describe("porcentajeBateria (curva 18650)", () => {
  it("cada punto de la tabla da su porcentaje exacto", () => {
    for (const [v, p] of BATERIA_CURVA) expect(porcentajeBateria(v)).toBeCloseTo(p, 6);
  });

  it("interpola en línea recta entre puntos", () => {
    expect(porcentajeBateria(3.85)).toBeCloseTo(57.5, 6);   // entre 3.80 (50) y 3.90 (65)
    expect(porcentajeBateria(3.65)).toBeCloseTo(27.5, 6);   // entre 3.60 (20) y 3.70 (35)
    expect(porcentajeBateria(3.35)).toBeCloseTo(2.5, 6);
  });

  it("no es una regla de tres", () => {
    // con regla de tres 3.80 V daría (3.8-3.3)/(4.2-3.3) = 55.6 %
    expect(porcentajeBateria(3.8)).toBe(50);
  });

  it("se limita a 0 y 100", () => {
    expect(porcentajeBateria(4.3)).toBe(100);
    expect(porcentajeBateria(3.1)).toBe(0);
    expect(porcentajeBateria(null)).toBeNull();
  });

  it("voltajeParaPorcentaje es el inverso de la curva", () => {
    expect(voltajeParaPorcentaje(80)).toBeCloseTo(4.0, 6);
    expect(voltajeParaPorcentaje(50)).toBeCloseTo(3.8, 6);
    expect(voltajeParaPorcentaje(20)).toBeCloseTo(3.6, 6);
    expect(voltajeParaPorcentaje(0)).toBeCloseTo(3.3, 6);
    expect(voltajeParaPorcentaje(57.5)).toBeCloseTo(3.85, 6);
  });
});

describe("estadoBateria", () => {
  it("Alta con 80 % o más", () => {
    expect(estadoBateria(4.0)).toMatchObject({ nivel: "bien", texto: "Alta", porcentaje: 80 });
    expect(estadoBateria(4.2)).toMatchObject({ texto: "Alta", porcentaje: 100 });
  });

  it("Media de 50 a 80 %", () => {
    expect(estadoBateria(3.9)).toMatchObject({ nivel: "bien", texto: "Media", porcentaje: 65 });
    expect(estadoBateria(3.8)).toMatchObject({ texto: "Media", porcentaje: 50 });
    expect(estadoBateria(3.99).texto).toBe("Media");
  });

  it("Baja de 20 a 50 %", () => {
    expect(estadoBateria(3.79)).toMatchObject({ nivel: "aviso", texto: "Baja" });
    expect(estadoBateria(3.6)).toMatchObject({ texto: "Baja", porcentaje: 20 });
  });

  it("Crítica con menos de 20 %, con texto de cambiar pronto", () => {
    expect(estadoBateria(3.59)).toMatchObject({ nivel: "alerta", clave: "critica", texto: "Crítica, cambiar pronto" });
    expect(estadoBateria(3.25)).toMatchObject({ clave: "critica", porcentaje: 0 });
  });

  it("sin dato", () => {
    expect(estadoBateria(null)).toMatchObject({ texto: "Sin dato", porcentaje: null });
  });
});

describe("estadoInclinacion", () => {
  it("Nivelada con menos de 20°", () => {
    expect(clave(estadoInclinacion(3))).toEqual(["bien", "Nivelada"]);
    expect(clave(estadoInclinacion(19.9))).toEqual(["bien", "Nivelada"]);
  });

  it("Inclinada de 20° a 45°", () => {
    expect(clave(estadoInclinacion(20))).toEqual(["aviso", "Inclinada"]);
    expect(clave(estadoInclinacion(45))).toEqual(["aviso", "Inclinada"]);
  });

  it("Mala orientación con más de 45° y De cabeza con más de 150°", () => {
    expect(clave(estadoInclinacion(45.1))).toEqual(["alerta", "Mala orientación"]);
    expect(clave(estadoInclinacion(150))).toEqual(["alerta", "Mala orientación"]);
    expect(clave(estadoInclinacion(150.1))).toEqual(["alerta", "De cabeza"]);
    expect(estadoInclinacion(60).significado).toBe("Revisar la orientación de la caja");
  });
});

describe("estadoAceleracion", () => {
  it("En reposo con menos de 2 g", () => {
    expect(clave(estadoAceleracion(1.02))).toEqual(["bien", "En reposo"]);
    expect(clave(estadoAceleracion(1.99))).toEqual(["bien", "En reposo"]);
  });

  it("Movimiento brusco de 2 a 3 g", () => {
    expect(clave(estadoAceleracion(2))).toEqual(["aviso", "Movimiento brusco"]);
    expect(clave(estadoAceleracion(3))).toEqual(["aviso", "Movimiento brusco"]);
  });

  it("Impacto con más de 3 g", () => {
    expect(clave(estadoAceleracion(3.01))).toEqual(["alerta", "Impacto"]);
  });
});

describe("estadoHumedad", () => {
  it("Normal hasta 60 % y Humedad alta con más", () => {
    expect(clave(estadoHumedad(55))).toEqual(["bien", "Normal"]);
    expect(clave(estadoHumedad(60))).toEqual(["bien", "Normal"]);
    expect(clave(estadoHumedad(60.1))).toEqual(["aviso", "Humedad alta"]);
  });
});

describe("estadoApertura (luz y apertura)", () => {
  it("Cerrada es normal y Abierta es rojo", () => {
    expect(clave(estadoApertura(0))).toEqual(["bien", "Cerrada"]);
    expect(clave(estadoApertura(false))).toEqual(["bien", "Cerrada"]);
    expect(clave(estadoApertura(1))).toEqual(["alerta", "Abierta"]);
    expect(clave(estadoApertura(true))).toEqual(["alerta", "Abierta"]);
    expect(estadoApertura(null).texto).toBe("Sin dato");
  });
});

describe("interpretar", () => {
  it("elige la regla de cada variable", () => {
    expect(interpretar("temp", 9).texto).toBe("Fuera de rango");
    expect(interpretar("bat", 3.9).texto).toBe("Media");
    expect(interpretar("inclinacion", 160).texto).toBe("De cabeza");
    expect(interpretar("accel", 3.6).texto).toBe("Impacto");
    expect(interpretar("hum", 70).texto).toBe("Humedad alta");
    expect(interpretar("luz", 1).texto).toBe("Abierta");
    expect(interpretar("apertura", 0).texto).toBe("Cerrada");
    expect(interpretar("distancia", 10)).toBeNull();
  });
});

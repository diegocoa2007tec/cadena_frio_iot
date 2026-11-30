import { describe, expect, it } from "vitest";
import {
  detalleAlarma, estadoNodo, filtrarPorNodo, formatearValor, fueraDeRango, formatearMedidaAlarma, promedioTemp, textoAbierta, textoEstado,
} from "./nodos.js";

const base = {
  nodo_id: 1, nombre: "Termómetro A", ultimo_estado: null, ultimo_mensaje: "2026-11-28T20:09:50.200Z",
  segundos_desde: 9.8, bat: 3.91, en_linea: true, sin_comunicacion: { activa: false, ts: null, umbral: null },
};

describe("estadoNodo", () => {
  it("en línea", () => {
    expect(estadoNodo(base)).toEqual({ clave: "en_linea", texto: "En línea", sinComunicacion: false });
  });

  it("fuera de línea", () => {
    expect(estadoNodo({ ...base, en_linea: false }).clave).toBe("fuera_de_linea");
  });

  it("sin datos cuando nunca mandó nada", () => {
    const e = estadoNodo({ ...base, ultimo_mensaje: null, segundos_desde: null, bat: null, en_linea: false });
    expect(e).toMatchObject({ clave: "sin_datos", texto: "Sin datos" });
    expect(estadoNodo(null).clave).toBe("sin_datos");
  });

  it("marca sin_comunicacion activa (ejemplo del README, nodo 3)", () => {
    const n3 = { ...base, nodo_id: 3, en_linea: false, segundos_desde: 530,
      sin_comunicacion: { activa: true, ts: "2026-11-28T20:02:00.300Z", umbral: 35 } };
    expect(estadoNodo(n3)).toEqual({ clave: "fuera_de_linea", texto: "Fuera de línea", sinComunicacion: true });
  });
});

describe("fueraDeRango (2 a 8 °C)", () => {
  it("2 y 8 están dentro; justo afuera no", () => {
    expect(fueraDeRango(2)).toBe(false);
    expect(fueraDeRango(8)).toBe(false);
    expect(fueraDeRango(4.6)).toBe(false);
    expect(fueraDeRango(1.99)).toBe(true);
    expect(fueraDeRango(8.01)).toBe(true);
    expect(fueraDeRango(-5)).toBe(true);
  });

  it("sin valor no se marca", () => {
    expect(fueraDeRango(null)).toBe(false);
    expect(fueraDeRango(undefined)).toBe(false);
  });
});

describe("luz y apertura", () => {
  it("1/true = Abierta, 0/false = Cerrada", () => {
    expect(textoAbierta(1)).toBe("Abierta");
    expect(textoAbierta(1.0)).toBe("Abierta");
    expect(textoAbierta(true)).toBe("Abierta");
    expect(textoAbierta(0)).toBe("Cerrada");
    expect(textoAbierta(false)).toBe("Cerrada");
    expect(textoAbierta(null)).toBe("—");
  });

  it("formatearValor usa Abierta/Cerrada para luz y apertura, y unidades para lo demás", () => {
    expect(formatearValor("luz", 1)).toBe("Abierta");
    expect(formatearValor("apertura", 0)).toBe("Cerrada");
    expect(formatearValor("temp", 4.63, "°C")).toBe("4.6 °C");
    expect(formatearValor("bat", 3.9)).toBe("3.90 V");
    expect(formatearValor("hum", 61.2, "%")).toBe("61 %");
    expect(formatearValor("temp", null)).toBe("—");
  });
});

describe("textoEstado", () => {
  it("actuando:<tipo> → Actuador activado por <tipo>", () => {
    expect(textoEstado("actuando:apertura")).toEqual({
      texto: "Actuador activado por apertura", actuador: true, tipo: "apertura",
    });
    expect(textoEstado("actuando:temperatura").texto).toBe("Actuador activado por temperatura");
  });

  it("estados del contrato y desconocidos", () => {
    expect(textoEstado("en_linea")).toEqual({ texto: "En línea", actuador: false });
    expect(textoEstado("desconexion_anormal").texto).toBe("Desconexión anormal (LWT)");
    expect(textoEstado("bateria_baja").texto).toBe("Batería baja");
    expect(textoEstado("otro_estado").texto).toBe("otro_estado");
  });
});

describe("alarmas", () => {
  const sc = { nodo_id: 5, aseq: 31, tipo: "sin_comunicacion", valor: 3, umbral: 35, nodo_afectado: 3 };
  const temp = { nodo_id: 1, aseq: 12, tipo: "temperatura", valor: 8.6, umbral: 8, nodo_afectado: 1 };

  it("sin_comunicacion muestra el nodo perdido", () => {
    expect(detalleAlarma(sc)).toBe("Nodo 3 sin comunicación (35 s)");
    expect(detalleAlarma(temp)).toBe("8.6 °C (umbral 8)");
  });

  it("el filtro de nodo incluye al nodo afectado", () => {
    const lista = [sc, temp];
    expect(filtrarPorNodo(lista, "3")).toEqual([sc]);
    expect(filtrarPorNodo(lista, "5")).toEqual([sc]);
    expect(filtrarPorNodo(lista, "1")).toEqual([temp]);
    expect(filtrarPorNodo(lista, "")).toEqual(lista);
  });
});

describe("promedioTemp", () => {
  it("promedia la última temperatura de los nodos con dato", () => {
    expect(promedioTemp([{ valor: 4 }, { valor: 6 }, { valor: 5 }])).toBe(5);
    expect(promedioTemp([{ valor: 4 }, { valor: null }, {}])).toBe(4);
  });

  it("sin datos → null", () => {
    expect(promedioTemp([])).toBeNull();
    expect(promedioTemp(undefined)).toBeNull();
  });
});

describe("formatearMedidaAlarma", () => {
  it("unidad y decimales fijos por tipo", () => {
    expect(formatearMedidaAlarma("temperatura", "valor", 8.6)).toBe("8.6 °C");
    expect(formatearMedidaAlarma("temperatura", "umbral", 8)).toBe("8.0 °C");
    expect(formatearMedidaAlarma("bateria", "valor", 3.25)).toBe("3.25 V");
    expect(formatearMedidaAlarma("impacto", "valor", 3.6)).toBe("3.60 g");
    expect(formatearMedidaAlarma("orientacion", "valor", 38)).toBe("38.0°");
    expect(formatearMedidaAlarma("sin_comunicacion", "umbral", 35)).toBe("35 s");
    expect(formatearMedidaAlarma("sin_comunicacion", "valor", 3)).toBe("—");
    expect(formatearMedidaAlarma("apertura", "valor", 1)).toBe("Abierta");
    expect(formatearMedidaAlarma("temperatura", "valor", null)).toBe("—");
  });
});

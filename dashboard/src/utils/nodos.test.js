import { describe, expect, it } from "vitest";
import {
  descripcionNodo, detalleAlarma, enModoDormir, estadoNodo, etiquetaNodo, filtrarPorNodo, nombreNodo, formatearValor, fueraDeRango, formatearMedidaAlarma, promedioTemp, textoAbierta, textoEstado,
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

describe("nombres de los sensores", () => {
  it("número más nombre, y descripción por lo que mide", () => {
    expect(etiquetaNodo(3)).toBe("Nodo 3 · Apertura");
    expect(nombreNodo(4)).toBe("Impacto");
    expect(descripcionNodo(3)).toBe("Fotorresistencia · si la caja se abrió");
    expect(etiquetaNodo(9)).toBe("Nodo 9");
  });
});

describe("modo dormir (nodos 1 y 2 por turnos)", () => {
  const aviso = { estado: "dormido", ts_nodo: "2026-11-28T20:09:50.000Z", ts_recepcion: "2026-11-28T20:09:50.200Z" };
  const n1 = { ...base, nodo_id: 1 };
  const n2 = { ...base, nodo_id: 2, en_linea: false, ultimo_mensaje: null, segundos_desde: null };

  it("el que no está en línea mientras su compañero sí, está en modo dormir", () => {
    expect(estadoNodo(n2, [n1, n2])).toMatchObject({ clave: "modo_dormir", texto: "Modo dormir" });
    expect(estadoNodo(n1, [n1, n2]).clave).toBe("en_linea");
  });

  it("el aviso \"dormido\" cuenta aunque siga dentro de los 120 s de en_linea", () => {
    const d = { ...n1, ultimo_estado: aviso };
    expect(enModoDormir(d, [d])).toBe(true);
  });

  it("si mandó algo después del aviso, ya despertó", () => {
    const d = { ...n1, ultimo_estado: aviso, ultimo_mensaje: "2026-11-28T20:10:30.000Z" };
    expect(enModoDormir(d, [d])).toBe(false);
  });

  it("una desconexión anormal (LWT) sigue siendo Fuera de línea", () => {
    const lwt = { ...n2, ultimo_mensaje: "2026-11-28T20:00:00.000Z",
      ultimo_estado: { estado: "desconexion_anormal", ts_recepcion: "2026-11-28T20:00:00.000Z" } };
    expect(estadoNodo(lwt, [n1, lwt]).clave).toBe("fuera_de_linea");
  });

  it("sin compañero en línea es Fuera de línea, y los nodos 3 a 5 nunca duermen", () => {
    const off1 = { ...n1, en_linea: false };
    expect(estadoNodo(off1, [off1, n2]).clave).toBe("fuera_de_linea");
    const n3 = { ...base, nodo_id: 3, en_linea: false };
    expect(enModoDormir(n3, [n1, n3])).toBe(false);
  });
});

describe("fueraDeRango (20 a 27 °C)", () => {
  it("20 y 27 están dentro; justo afuera no", () => {
    expect(fueraDeRango(20)).toBe(false);
    expect(fueraDeRango(27)).toBe(false);
    expect(fueraDeRango(22.6)).toBe(false);
    expect(fueraDeRango(19.99)).toBe(true);
    expect(fueraDeRango(27.01)).toBe(true);
    expect(fueraDeRango(5)).toBe(true);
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

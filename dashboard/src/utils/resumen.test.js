import { describe, expect, it } from "vitest";
import { compararAlarmas, nodosReportando, temperaturaCaja, veredicto } from "./resumen.js";

const nodo = (id, extra = {}) => ({
  nodo_id: id, nombre: `N${id}`, ultimo_estado: null, ultimo_mensaje: "2026-11-28T20:09:50.200Z",
  segundos_desde: 10, bat: 3.9, en_linea: true, sin_comunicacion: { activa: false, ts: null, umbral: null }, ...extra,
});

const dormido = (id) => nodo(id, {
  en_linea: true, ultimo_mensaje: "2026-11-28T20:09:50.200Z",
  ultimo_estado: { estado: "dormido", ts_nodo: "2026-11-28T20:09:50.000Z", ts_recepcion: "2026-11-28T20:09:50.200Z" },
});
const cinco = (cambios = {}) => [1, 2, 3, 4, 5].map((id) => cambios[id] ?? nodo(id));

describe("temperaturaCaja", () => {
  const temps = [
    { nodo_id: 1, valor: 22.4, ts_nodo: "2026-11-28T20:09:00.000Z" },
    { nodo_id: 2, valor: 23.0, ts_nodo: "2026-11-28T19:00:00.000Z" },
    { nodo_id: 3, valor: 12.0, ts_nodo: "2026-11-28T20:09:30.000Z" },
  ];

  it("toma el nodo de temperatura despierto, aunque otro nodo tenga una lectura más nueva", () => {
    const nodos = cinco({ 2: nodo(2, { en_linea: false, ultimo_mensaje: null }) });
    expect(temperaturaCaja(temps, nodos)).toEqual({
      nodo_id: 1, valor: 22.4, ts_nodo: "2026-11-28T20:09:00.000Z", fuera: false, despierto: true,
    });
  });

  it("si el nodo 1 está dormido y el 2 despierto, usa el 2", () => {
    const r = temperaturaCaja(temps, cinco({ 1: dormido(1) }));
    expect(r).toMatchObject({ nodo_id: 2, valor: 23.0, despierto: true });
  });

  it("sin ninguno en línea usa la lectura más reciente y lo marca", () => {
    const off = (id) => nodo(id, { en_linea: false });
    const r = temperaturaCaja([{ nodo_id: 1, valor: 28.1, ts_nodo: "2026-11-28T20:00:00.000Z" }, temps[1]],
      cinco({ 1: off(1), 2: off(2) }));
    expect(r).toMatchObject({ nodo_id: 1, valor: 28.1, fuera: true, despierto: false });
  });

  it("sin lecturas de los nodos 1 y 2", () => {
    expect(temperaturaCaja([{ nodo_id: 3, valor: 5 }], cinco())).toBeNull();
    expect(temperaturaCaja([], cinco())).toBeNull();
  });
});

describe("nodosReportando", () => {
  it("la meta es 4 de 4: los nodos 1 y 2 cuentan como uno", () => {
    const nodos = cinco({ 2: nodo(2, { en_linea: false, ultimo_mensaje: null }) });
    expect(nodosReportando(nodos)).toEqual({ reportando: 4, meta: 4, faltan: [] });
  });

  it("falta la temperatura si ninguno de los dos está despierto", () => {
    const off = (id) => nodo(id, { en_linea: false });
    expect(nodosReportando(cinco({ 1: off(1), 2: off(2), 4: off(4) }))).toEqual({
      reportando: 2, meta: 4, faltan: ["Temperatura (Nodos 1 y 2)", "Nodo 4 · Impacto"],
    });
  });

  it("el que avisó que se durmió no cuenta como reportando", () => {
    expect(nodosReportando(cinco({ 1: dormido(1), 2: nodo(2, { en_linea: false }) })).faltan)
      .toEqual(["Temperatura (Nodos 1 y 2)"]);
  });
});

describe("veredicto", () => {
  const temps = [{ nodo_id: 1, valor: 22, ts_nodo: "2026-11-28T20:09:00.000Z" }];

  it("todo en orden, con el nodo 2 en modo dormir", () => {
    const v = veredicto({ ultimaTemp: temps, nodos: cinco({ 2: nodo(2, { en_linea: false, ultimo_mensaje: null }) }) });
    expect(v.nivel).toBe("bien");
    expect(v.partes).toEqual(["Caja en 20–27 °C", "4 de 4 nodos reportando"]);
  });

  it("caja fuera de rango y sin comunicación son alerta", () => {
    const v = veredicto({
      ultimaTemp: [{ nodo_id: 1, valor: 28.13, ts_nodo: "2026-11-28T20:09:00.000Z" }],
      nodos: [nodo(1), nodo(4, { en_linea: false, sin_comunicacion: { activa: true, ts: "x", umbral: 35 } })],
    });
    expect(v.nivel).toBe("alerta");
    expect(v.partes).toEqual(["Caja a 28.1 °C (Nodo 1 · Temperatura 1)", "Nodo 4 · Impacto sin comunicación"]);
  });

  it("la temperatura de los nodos 3 y 4 no cuenta para la caja", () => {
    const v = veredicto({ ultimaTemp: [...temps, { nodo_id: 3, valor: 12 }], nodos: [nodo(1), nodo(3)] });
    expect(v.nivel).toBe("bien");
  });

  it("fuera de línea, sin datos o batería baja son aviso", () => {
    const v = veredicto({
      ultimaTemp: temps,
      nodos: [
        nodo(1, { ultimo_estado: { estado: "bateria_baja" } }),
        nodo(3, { en_linea: false }),
        nodo(4, { ultimo_mensaje: null, en_linea: false }),
      ],
    });
    expect(v.nivel).toBe("aviso");
    expect(v.partes).toEqual(["Nodo 1 · Temperatura 1 con batería baja", "Nodo 3 · Apertura fuera de línea", "Nodo 4 · Impacto sin datos"]);
  });

  it("un nodo de temperatura caído con LWT sigue siendo aviso, aunque el otro esté despierto", () => {
    const lwt = nodo(1, { en_linea: false, ultimo_estado: { estado: "desconexion_anormal", ts_recepcion: "2026-11-28T20:09:50.200Z" } });
    const v = veredicto({ ultimaTemp: [{ nodo_id: 2, valor: 22, ts_nodo: "2026-11-28T20:09:00.000Z" }], nodos: [lwt, nodo(2)] });
    expect(v).toMatchObject({ nivel: "aviso", partes: ["Nodo 1 · Temperatura 1 fuera de línea"] });
  });
});

describe("veredicto con batería crítica", () => {
  it("una batería Crítica sale en Atención, como sin comunicación", () => {
    const v = veredicto({ ultimaTemp: [{ nodo_id: 1, valor: 22 }], nodos: [nodo(1), nodo(3, { bat: 3.45 })] });
    expect(v.nivel).toBe("alerta");
    expect(v.partes).toEqual(["Nodo 3 · Apertura con batería crítica (≈ 8 %)"]);
  });

  it("una batería Baja (no crítica) no es alerta", () => {
    expect(veredicto({ ultimaTemp: [{ nodo_id: 1, valor: 22 }], nodos: [nodo(1, { bat: 3.7 })] }).nivel).toBe("bien");
  });
});

describe("veredicto sin temperatura", () => {
  it("no afirma que todo está en rango si no hay lecturas", () => {
    const v = veredicto({ ultimaTemp: [], nodos: [nodo(1)] });
    expect(v).toMatchObject({ nivel: "aviso", partes: ["Sin lecturas de temperatura"] });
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

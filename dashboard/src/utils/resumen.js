// Cálculos de la vista principal. Solo usan lo que ya mandan /api/resumen,
// /api/nodos/estado y /api/alarmas: no inventan umbrales.

import { NODOS_TEMPERATURA, estadoNodo, etiquetaNodo, fueraDeRango } from "./nodos.js";
import { RANGO_TEMP, estadoBateria } from "./umbrales.js";

const esTemperatura = (nodoId) => NODOS_TEMPERATURA.includes(nodoId);
const nombreTemperatura = `Temperatura (Nodos ${NODOS_TEMPERATURA.join(" y ")})`;

/**
 * Temperatura de la caja: la última lectura del nodo de temperatura despierto (1 o 2).
 * Si ninguno está en línea, la más reciente de los dos (despierto=false).
 * Regresa { nodo_id, valor, ts_nodo, fuera, despierto } o null si no hay lectura.
 */
export function temperaturaCaja(ultimaTemp, nodos) {
  const lecturas = (ultimaTemp ?? []).filter((t) => t && esTemperatura(t.nodo_id)
    && t.valor !== null && t.valor !== undefined && Number.isFinite(Number(t.valor)));
  if (!lecturas.length) return null;
  const enLinea = new Set((nodos ?? []).filter((n) => estadoNodo(n, nodos).clave === "en_linea").map((n) => n.nodo_id));
  const recientes = [...lecturas].sort((a, b) => new Date(b.ts_nodo ?? 0) - new Date(a.ts_nodo ?? 0));
  const t = recientes.find((x) => enLinea.has(x.nodo_id)) ?? recientes[0];
  const valor = Number(t.valor);
  return { nodo_id: t.nodo_id, valor, ts_nodo: t.ts_nodo ?? null, fuera: fueraDeRango(valor), despierto: enLinea.has(t.nodo_id) };
}

/**
 * Nodos que deben reportar: los nodos 1 y 2 cuentan como uno solo (el que está
 * despierto), porque el otro está dormido por turno. Con los 5 nodos la meta es 4.
 * Regresa { reportando, meta, faltan: [texto...] }.
 */
export function nodosReportando(nodos) {
  const lista = nodos ?? [];
  const temp = lista.filter((n) => esTemperatura(n.nodo_id));
  const otros = lista.filter((n) => !esTemperatura(n.nodo_id));
  const faltan = [];
  let reportando = 0;
  if (temp.length) {
    if (temp.some((n) => estadoNodo(n, lista).clave === "en_linea")) reportando++;
    else faltan.push(nombreTemperatura);
  }
  for (const n of otros) {
    if (n.en_linea) reportando++;
    else faltan.push(etiquetaNodo(n.nodo_id));
  }
  return { reportando, meta: (temp.length ? 1 : 0) + otros.length, faltan };
}

/**
 * Respuesta a "¿todo en rango (RANGO_TEMP) y todos reportando?":
 * { nivel: "bien" | "aviso" | "alerta", texto, partes: [texto...] }
 * - alerta: la temperatura de la caja fuera de rango, un nodo con sin_comunicacion
 *   activa o con batería Crítica (umbrales.js).
 * - aviso: un nodo fuera de línea o sin datos (el de temperatura en modo dormir no
 *   cuenta), o con estado bateria_baja.
 */
export function veredicto({ ultimaTemp, nodos }) {
  const alertas = [];
  const avisos = [];
  const lista = nodos ?? [];
  const caja = temperaturaCaja(ultimaTemp, lista);
  if (!caja) avisos.push("Sin lecturas de temperatura");
  else if (caja.fuera) alertas.push(`Caja a ${caja.valor.toFixed(1)} °C (${etiquetaNodo(caja.nodo_id)})`);

  const temp = lista.filter((n) => esTemperatura(n.nodo_id));
  const algunaTempEnLinea = temp.some((n) => estadoNodo(n, lista).clave === "en_linea");
  for (const n of lista) {
    const e = estadoNodo(n, lista);
    const nombre = etiquetaNodo(n.nodo_id);
    if (e.sinComunicacion) alertas.push(`${nombre} sin comunicación`);
    else if (e.clave === "fuera_de_linea") avisos.push(`${nombre} fuera de línea`);
    // Un nodo de temperatura que nunca reportó es normal si el otro está despierto
    else if (e.clave === "sin_datos" && !(esTemperatura(n.nodo_id) && algunaTempEnLinea)) avisos.push(`${nombre} sin datos`);
    const bat = estadoBateria(n.bat);
    if (bat.clave === "critica") alertas.push(`${nombre} con batería crítica (≈ ${bat.porcentaje} %)`);
    else if (n.ultimo_estado?.estado === "bateria_baja") avisos.push(`${nombre} con batería baja`);
  }
  const r = nodosReportando(lista);
  if (alertas.length) return { nivel: "alerta", texto: "Atención", partes: [...alertas, ...avisos] };
  if (avisos.length) return { nivel: "aviso", texto: "Revisar", partes: avisos };
  return {
    nivel: "bien",
    texto: "Todo en orden",
    partes: [`Caja en ${RANGO_TEMP}`, `${r.reportando} de ${r.meta} nodos reportando`],
  };
}

/**
 * Alarmas de las últimas 24 h contra las 24 h anteriores.
 * alarmas48h: respuesta de /api/alarmas?desde=<−48 h>&limite=<limite> (por ts_recepcion).
 * Regresa { actuales, previas, diferencia, completa }; completa=false si la API cortó en el límite.
 */
export function compararAlarmas(alarmas48h, desde24h, actuales, limite) {
  const lista = alarmas48h ?? [];
  const corte = new Date(desde24h).getTime();
  const previas = lista.filter((a) => new Date(a.ts_recepcion).getTime() < corte).length;
  const completa = lista.length < limite;
  return { actuales, previas, diferencia: actuales - previas, completa };
}

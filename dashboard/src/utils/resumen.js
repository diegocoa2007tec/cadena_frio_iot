// Cálculos de la vista principal. Solo usan lo que ya mandan /api/resumen,
// /api/nodos/estado y /api/alarmas: no inventan umbrales.

import { estadoNodo, fueraDeRango } from "./nodos.js";
import { estadoBateria } from "./umbrales.js";

function nombreCorto(nodoId) {
  return `Nodo ${nodoId}`;
}

/**
 * Temperatura ahora, con ultima_temp de /api/resumen:
 * { total, dentro, fuera: [{nodo_id, valor}], min, max } (min/max: {nodo_id, valor}).
 */
export function temperaturaAhora(ultimaTemp) {
  const lecturas = (ultimaTemp ?? []).filter((t) => t && t.valor !== null && t.valor !== undefined
    && Number.isFinite(Number(t.valor)));
  if (!lecturas.length) return { total: 0, dentro: 0, fuera: [], min: null, max: null };
  const fuera = lecturas.filter((t) => fueraDeRango(t.valor))
    .map((t) => ({ nodo_id: t.nodo_id, valor: Number(t.valor) }));
  const orden = [...lecturas].sort((a, b) => Number(a.valor) - Number(b.valor));
  const min = { nodo_id: orden[0].nodo_id, valor: Number(orden[0].valor) };
  const ult = orden[orden.length - 1];
  const max = { nodo_id: ult.nodo_id, valor: Number(ult.valor) };
  return { total: lecturas.length, dentro: lecturas.length - fuera.length, fuera, min, max };
}

/** Nodos que no están en línea (por /api/nodos/estado), en orden. */
export function nodosSinReportar(nodos) {
  return (nodos ?? []).filter((n) => !n.en_linea).map((n) => n.nodo_id);
}

/**
 * Respuesta a "¿todo en 2–8 °C y todos reportando?":
 * { nivel: "bien" | "aviso" | "alerta", texto, partes: [texto...] }
 * - alerta: alguna temperatura fuera de rango, un nodo con sin_comunicacion activa o
 *   con batería Crítica (umbrales.js).
 * - aviso: un nodo fuera de línea o sin datos, o con estado bateria_baja.
 */
export function veredicto({ ultimaTemp, nodos }) {
  const alertas = [];
  const avisos = [];
  const temp = temperaturaAhora(ultimaTemp);
  if (!temp.total) avisos.push("Sin lecturas de temperatura");
  for (const t of temp.fuera) {
    alertas.push(`${nombreCorto(t.nodo_id)} a ${t.valor.toFixed(1)} °C`);
  }
  for (const n of nodos ?? []) {
    const e = estadoNodo(n);
    if (e.sinComunicacion) alertas.push(`${nombreCorto(n.nodo_id)} sin comunicación`);
    else if (e.clave === "fuera_de_linea") avisos.push(`${nombreCorto(n.nodo_id)} fuera de línea`);
    else if (e.clave === "sin_datos") avisos.push(`${nombreCorto(n.nodo_id)} sin datos`);
    const bat = estadoBateria(n.bat);
    if (bat.clave === "critica") alertas.push(`${nombreCorto(n.nodo_id)} con batería crítica (≈ ${bat.porcentaje} %)`);
    else if (n.ultimo_estado?.estado === "bateria_baja") avisos.push(`${nombreCorto(n.nodo_id)} con batería baja`);
  }
  const total = (nodos ?? []).length;
  const reportando = total - nodosSinReportar(nodos).length;
  if (alertas.length) return { nivel: "alerta", texto: "Atención", partes: [...alertas, ...avisos] };
  if (avisos.length) return { nivel: "aviso", texto: "Revisar", partes: avisos };
  return {
    nivel: "bien",
    texto: "Todo en orden",
    partes: [`Temperaturas en 2–8 °C`, `${reportando} de ${total} nodos reportando`],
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

// Columna "Lectura" de la tabla Estado por nodo: lo que mide cada sensor, en palabras.
// Los límites vienen de umbrales.js.

import { fueraDeRango } from "./nodos.js";
import { ACELERACION, INCLINACION, estadoApertura } from "./umbrales.js";

const PEOR = { alerta: 3, aviso: 2, bien: 1 };
const peor = (...niveles) => niveles.filter(Boolean).sort((a, b) => (PEOR[b] ?? 0) - (PEOR[a] ?? 0))[0] ?? null;
const numero = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

/** Temperatura de la caja: "5.4 °C" + En rango / Fuera de rango (RANGO_TEMP). */
export function lecturaTemperatura(valor) {
  const t = numero(valor);
  if (t === null) return null;
  const fuera = fueraDeRango(t);
  return {
    valor: `${t.toFixed(1)} °C`,
    estado: fuera ? { nivel: "alerta", texto: "Fuera de rango" } : { nivel: "bien", texto: "En rango" },
  };
}

/** Apertura (nodo 3): luz y apertura; la caja está abierta si cualquiera de las dos lo dice. */
export function lecturaApertura(luz, apertura) {
  const valores = [luz, apertura].filter((v) => v !== null && v !== undefined);
  if (!valores.length) return null;
  const abierta = valores.some((v) => estadoApertura(v).clave === "abierta");
  return abierta
    ? { valor: "Abierta", estado: { nivel: "alerta", texto: "La caja está abierta" } }
    : { valor: "Cerrada", estado: { nivel: "bien", texto: "La caja está cerrada" } };
}

/** Golpe (> 3 g), movimiento brusco (2–3 g) o en reposo. */
export function textoGolpe(accel) {
  const a = numero(accel);
  if (a === null) return null;
  if (a > ACELERACION.IMPACTO) return { texto: "Golpe", nivel: "alerta" };
  if (a >= ACELERACION.BRUSCO) return { texto: "Movimiento brusco", nivel: "aviso" };
  return { texto: "En reposo", nivel: "bien" };
}

/** Orientación correcta (≤ 45°) o mala orientación. */
export function textoOrientacion(inclinacion) {
  const g = numero(inclinacion);
  if (g === null) return null;
  return g > INCLINACION.MALA_ORIENTACION
    ? { texto: "Mala orientación", nivel: "alerta" }
    : { texto: "Bien orientada", nivel: "bien" };
}

/** Impacto (nodo 4): "En reposo · Mala orientación". */
export function lecturaImpacto(accel, inclinacion) {
  const golpe = textoGolpe(accel);
  const orient = textoOrientacion(inclinacion);
  if (!golpe && !orient) return null;
  const partes = [golpe, orient].filter(Boolean);
  const nivel = peor(...partes.map((p) => p.nivel));
  return {
    valor: partes.map((p) => p.texto).join(" · "),
    estado: {
      nivel,
      texto: [numero(accel) === null ? null : `${Number(accel).toFixed(2)} g`,
        numero(inclinacion) === null ? null : `${Number(inclinacion).toFixed(1)}°`].filter(Boolean).join(" · "),
    },
  };
}

/** Última activación del nodo 5 en /api/estados (estado "actuando:<tipo>"), o null. */
export function ultimaActivacion(estados) {
  const e = (estados ?? []).find((x) => typeof x?.estado === "string" && x.estado.startsWith("actuando:"));
  if (!e) return null;
  return { tipo: e.estado.slice("actuando:".length) || "desconocido", ts: e.ts_nodo ?? e.ts_recepcion ?? null };
}

/** Lecturas de /api/nodos/ultima de un nodo, como { variable: lectura }. */
export function lecturasDeNodo(lecturas, nodoId) {
  const mapa = {};
  for (const l of lecturas ?? []) if (l.nodo_id === nodoId) mapa[l.variable] = l;
  return mapa;
}

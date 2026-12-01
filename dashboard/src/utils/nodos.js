// Reglas y textos de los nodos, variables, estados y alarmas (contrato v3).

import { TEMPERATURA } from "./umbrales.js";

// Los límites viven en umbrales.js
export const TEMP_MIN = TEMPERATURA.MIN;
export const TEMP_MAX = TEMPERATURA.MAX;
export const NODOS = [1, 2, 3, 4, 5];

// Nombre de cada nodo por lo que mide. Se usa en todo el dashboard en lugar del
// `nombre` que manda la API (el catálogo de la base trae descripciones viejas).
export const SENSORES = {
  1: { nombre: "Temperatura 1", sensor: "Termómetro", vigila: "Temperatura y humedad de la caja" },
  2: { nombre: "Temperatura 2", sensor: "Termómetro", vigila: "Temperatura y humedad de la caja" },
  3: { nombre: "Apertura", sensor: "Fotorresistencia", vigila: "Si la caja se abrió" },
  4: { nombre: "Impacto", sensor: "Acelerómetro", vigila: "Golpes y orientación de la caja" },
  5: { nombre: "Actuadores", sensor: "Buzzer y motor de vibración", vigila: "Avisos físicos de alarma" },
};

// Los nodos 1 y 2 trabajan por turnos: solo uno reporta y el otro duerme.
export const NODOS_TEMPERATURA = [1, 2];
export const ESTADO_DORMIDO = "dormido";
const ESTADO_LWT = "desconexion_anormal";

/** "Apertura"; un nodo fuera del catálogo queda como "Nodo N". */
export function nombreNodo(nodoId) {
  return SENSORES[nodoId]?.nombre ?? `Nodo ${nodoId}`;
}

/** "Nodo 3 · Apertura" */
export function etiquetaNodo(nodoId) {
  return SENSORES[nodoId] ? `Nodo ${nodoId} · ${SENSORES[nodoId].nombre}` : `Nodo ${nodoId}`;
}

/** "Fotorresistencia · si la caja se abrió" */
export function descripcionNodo(nodoId) {
  const s = SENSORES[nodoId];
  return s ? `${s.sensor} · ${s.vigila.charAt(0).toLowerCase()}${s.vigila.slice(1)}` : "";
}

const ms = (iso) => (iso ? new Date(iso).getTime() : NaN);

/** true si el último mensaje del nodo es su aviso de "dormido" (nada llegó después). */
function avisoDormir(nodo) {
  const e = nodo?.ultimo_estado;
  if (e?.estado !== ESTADO_DORMIDO) return false;
  return !(ms(nodo.ultimo_mensaje) > ms(e.ts_recepcion));
}

/**
 * true si el nodo de temperatura (1 o 2) está en su turno de descanso:
 *  - publicó "dormido" antes de dormir y no ha mandado nada después, o
 *  - no está en línea, su compañero sí, y no se cayó con el LWT (una
 *    desconexión anormal sigue siendo "Fuera de línea").
 */
export function enModoDormir(nodo, nodos = []) {
  if (!nodo || !NODOS_TEMPERATURA.includes(nodo.nodo_id)) return false;
  if (avisoDormir(nodo)) return true;
  if (nodo.en_linea || nodo.ultimo_estado?.estado === ESTADO_LWT) return false;
  const companero = (nodos ?? []).find((n) => NODOS_TEMPERATURA.includes(n.nodo_id) && n.nodo_id !== nodo.nodo_id);
  return Boolean(companero?.en_linea && !avisoDormir(companero));
}

/** true si la temperatura está fuera de 2 a 8 °C (2 y 8 cuentan como dentro). */
export function fueraDeRango(temp) {
  if (temp === null || temp === undefined || Number.isNaN(Number(temp))) return false;
  const t = Number(temp);
  return t < TEMP_MIN || t > TEMP_MAX;
}

/** Promedio de la última temperatura de cada nodo (ultima_temp de /api/resumen); null si no hay. */
export function promedioTemp(ultimas) {
  const valores = (ultimas ?? [])
    .filter((t) => t?.valor !== null && t?.valor !== undefined)
    .map((t) => Number(t.valor))
    .filter((v) => Number.isFinite(v));
  if (!valores.length) return null;
  return valores.reduce((a, b) => a + b, 0) / valores.length;
}

/**
 * Estado de un nodo de /api/nodos/estado:
 *  { clave: "en_linea" | "modo_dormir" | "fuera_de_linea" | "sin_datos", texto, sinComunicacion }
 * `nodos` (la lista completa) hace falta para saber si el nodo 1 o 2 está en su turno de dormir.
 */
export function estadoNodo(nodo, nodos = []) {
  const sinComunicacion = Boolean(nodo?.sin_comunicacion?.activa);
  if (enModoDormir(nodo, nodos)) return { clave: "modo_dormir", texto: "Modo dormir", sinComunicacion };
  if (!nodo || nodo.ultimo_mensaje === null || nodo.ultimo_mensaje === undefined) {
    return { clave: "sin_datos", texto: "Sin datos", sinComunicacion };
  }
  if (nodo.en_linea) return { clave: "en_linea", texto: "En línea", sinComunicacion };
  return { clave: "fuera_de_linea", texto: "Fuera de línea", sinComunicacion };
}

export const VARIABLES = {
  temp: { nombre: "Temperatura", unidad: "°C", decimales: 1 },
  hum: { nombre: "Humedad", unidad: "%", decimales: 0 },
  luz: { nombre: "Luz (puerta)", unidad: "", binaria: true },
  apertura: { nombre: "Apertura", unidad: "", binaria: true },
  accel: { nombre: "Aceleración", unidad: "g", decimales: 2 },
  inclinacion: { nombre: "Inclinación", unidad: "°", decimales: 1 },
  bat: { nombre: "Batería", unidad: "V", decimales: 2 },
};

// Orden en que se muestran las variables en el detalle
export const ORDEN_VARIABLES = ["temp", "hum", "luz", "apertura", "accel", "inclinacion", "bat"];

export function esBinaria(variable) {
  return Boolean(VARIABLES[variable]?.binaria);
}

/** luz y apertura: 1 o true = "Abierta", 0 o false = "Cerrada". */
export function textoAbierta(valor) {
  if (valor === null || valor === undefined) return "—";
  const v = valor === true || valor === "true" || Number(valor) === 1;
  return v ? "Abierta" : "Cerrada";
}

export function nombreVariable(variable) {
  return VARIABLES[variable]?.nombre ?? variable;
}

/** Texto del valor de una variable con su unidad ("4.6 °C", "Abierta"). */
export function formatearValor(variable, valor, unidad) {
  if (valor === null || valor === undefined || Number.isNaN(Number(valor))) {
    return esBinaria(variable) ? textoAbierta(valor) : "—";
  }
  if (esBinaria(variable)) return textoAbierta(valor);
  const conf = VARIABLES[variable];
  const dec = conf?.decimales ?? 2;
  const u = unidad ?? conf?.unidad ?? "";
  const n = Number(valor).toFixed(dec);
  return u ? `${n} ${u}` : n;
}

export const TIPOS_ALARMA = {
  temperatura: "Temperatura",
  apertura: "Apertura",
  impacto: "Impacto",
  orientacion: "Orientación",
  bateria: "Batería",
  sin_comunicacion: "Sin comunicación",
};

export function textoTipoAlarma(tipo) {
  return TIPOS_ALARMA[tipo] ?? tipo;
}

/** Descripción corta de una alarma para la tabla. */
export function detalleAlarma(a) {
  if (a.tipo === "sin_comunicacion") {
    const nodo = a.nodo_afectado ?? a.valor;
    const seg = a.umbral === null || a.umbral === undefined ? "" : ` (${Number(a.umbral)} s)`;
    return nodo === null || nodo === undefined
      ? `Un nodo sin comunicación${seg}`
      : `Nodo ${nodo} sin comunicación${seg}`;
  }
  if (a.tipo === "apertura") return a.valor == null ? "Apertura" : `Puerta ${textoAbierta(a.valor).toLowerCase()}`;
  if (a.tipo === "temperatura" && a.valor != null) return `${Number(a.valor).toFixed(1)} °C (umbral ${a.umbral ?? "—"})`;
  return "";
}

/**
 * Valor o umbral de una alarma, con la unidad de su tipo y decimales fijos:
 * temperatura °C (1), bateria V (2), impacto g (2), orientacion ° (1),
 * sin_comunicacion: umbral en s (0); el valor es el nodo perdido (va en otra columna).
 * apertura: el valor es Abierta/Cerrada.
 */
export function formatearMedidaAlarma(tipo, campo, numero) {
  if (numero === null || numero === undefined || Number.isNaN(Number(numero))) return "—";
  const v = Number(numero);
  switch (tipo) {
    case "temperatura": return `${v.toFixed(1)} °C`;
    case "bateria": return `${v.toFixed(2)} V`;
    case "impacto": return `${v.toFixed(2)} g`;
    case "orientacion": return `${v.toFixed(1)}°`;
    case "sin_comunicacion": return campo === "umbral" ? `${Math.round(v)} s` : "—";
    case "apertura": return campo === "valor" ? textoAbierta(v) : "—";
    default: return String(v);
  }
}

/** Filtro de nodo en Alarmas: el que publicó la alarma o el nodo al que se refiere (sin_comunicacion). */
export function filtrarPorNodo(lista, nodo) {
  if (nodo === "" || nodo === null || nodo === undefined) return lista;
  const n = Number(nodo);
  return lista.filter((a) => a.nodo_id === n || a.nodo_afectado === n);
}

/** Texto de un estado de la bitácora; marca los actuando:<tipo> del nodo 5. */
export function textoEstado(estado) {
  if (typeof estado !== "string") return { texto: String(estado ?? "—"), actuador: false };
  if (estado.startsWith("actuando:")) {
    const tipo = estado.slice("actuando:".length) || "desconocido";
    return { texto: `Actuador activado por ${tipo}`, actuador: true, tipo };
  }
  const textos = {
    en_linea: "En línea",
    desconexion_anormal: "Desconexión anormal (LWT)",
    bateria_baja: "Batería baja",
    [ESTADO_DORMIDO]: "Modo dormir (avisó antes de dormir)",
    "respaldo_activo:bateria": "Respaldo activo: el nodo 1 tiene batería baja",
    "respaldo_activo:sin_latido": "Respaldo activo: el nodo 1 dejó de responder",
  };
  return { texto: textos[estado] ?? estado, actuador: false };
}

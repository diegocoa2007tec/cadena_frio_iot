// Reglas y textos de los nodos, variables, estados y alarmas (contrato v3).

export const TEMP_MIN = 2;
export const TEMP_MAX = 8;
export const NODOS = [1, 2, 3, 4, 5];

/** true si la temperatura está fuera de 2 a 8 °C (2 y 8 cuentan como dentro). */
export function fueraDeRango(temp) {
  if (temp === null || temp === undefined || Number.isNaN(Number(temp))) return false;
  const t = Number(temp);
  return t < TEMP_MIN || t > TEMP_MAX;
}

/**
 * Estado de un nodo de /api/nodos/estado:
 *  { clave: "en_linea" | "fuera_de_linea" | "sin_datos", texto, sinComunicacion }
 */
export function estadoNodo(nodo) {
  const sinComunicacion = Boolean(nodo?.sin_comunicacion?.activa);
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
  };
  return { texto: textos[estado] ?? estado, actuador: false };
}

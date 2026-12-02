// =====================================================================
// umbrales.js  TODOS los límites con los que el dashboard interpreta cada dato.
//
// Para ajustar un límite, cambia el número aquí y corre `npm test`: las
// pruebas de umbrales.test.js dicen qué cambió. Ninguna otra parte del código
// tiene estos números escritos.
//
// Cada función regresa { nivel, clave, texto, significado }:
//   nivel        "bien" | "aviso" | "alerta"  (verde / ámbar / rojo; siempre con ícono y texto)
//   clave        identificador corto del estado (para íconos y pruebas)
//   texto        el estado en palabras ("Fuera de rango")
//   significado  una línea de qué quiere decir o qué hacer
// =====================================================================

// ------------------------------------------------------------ temperatura (°C)
// Rango seguro: 20 a 27 °C (la librería ThermaGuard alarma con 20 a 25 °C
// en TG_TEMP_ALARMA_MIN/MAX). Dentro del rango hay un margen de 0.5 °C junto a cada límite
// que se marca como "Cerca del límite".
export const TEMPERATURA = {
  MIN: 20.0,          // por debajo: fuera de rango
  MAX: 27.0,          // por encima: fuera de rango
  NORMAL_MIN: 20.5,   // de 20.0 a < 20.5: cerca del límite
  NORMAL_MAX: 26.5,   // de > 26.5 a 27.0: cerca del límite
};

/** El rango para los textos: "20–25 °C". */
export const RANGO_TEMP = `${TEMPERATURA.MIN}–${TEMPERATURA.MAX} °C`;

// ------------------------------------------------------------ batería
// Celda 18650 de ion de litio: 4.2 V llena; el nodo se apaga en 3.3 V.
// Curva de descarga típica (voltaje → % aproximado). Entre dos puntos se
// interpola en línea recta. Debe ir de mayor a menor voltaje.
export const BATERIA_CURVA = [
  [4.20, 100],
  [4.10, 90],
  [4.00, 80],
  [3.90, 65],
  [3.80, 50],
  [3.70, 35],
  [3.60, 20],
  [3.50, 10],
  [3.40, 5],
  [3.30, 0],
];

// Estados por porcentaje (límite inferior incluido)
export const BATERIA = {
  ALTA: 80,    // 80 % o más
  MEDIA: 50,   // de 50 a < 80 %
  BAJA: 20,    // de 20 a < 50 %; menos de 20 %: crítica
};

// ------------------------------------------------------------ inclinación (grados)
export const INCLINACION = {
  INCLINADA: 20,         // de 20° a 45°: inclinada
  MALA_ORIENTACION: 45,  // más de 45°: mala orientación
  DE_CABEZA: 150,        // más de 150°: de cabeza
};

// ------------------------------------------------------------ aceleración (g)
// En reposo el acelerómetro mide cerca de 1 g (la gravedad).
export const ACELERACION = {
  BRUSCO: 2,    // de 2 a 3 g: movimiento brusco
  IMPACTO: 3,   // más de 3 g: impacto
};

// ------------------------------------------------------------ humedad (%)
export const HUMEDAD = {
  ALTA: 60,     // más de 60 %: humedad alta
};

// =====================================================================

const SIN_DATO = { nivel: null, clave: "sin_dato", texto: "Sin dato", significado: "Todavía no hay lectura." };

function numero(valor) {
  if (valor === null || valor === undefined || valor === "" || typeof valor === "boolean") return null;
  const n = Number(valor);
  return Number.isFinite(n) ? n : null;
}

/** Temperatura: Normal (2.5–7.5), Cerca del límite (2–2.5 y 7.5–8) o Fuera de rango. */
export function estadoTemperatura(valor) {
  const t = numero(valor);
  if (t === null) return SIN_DATO;
  if (t < TEMPERATURA.MIN || t > TEMPERATURA.MAX) {
    return {
      nivel: "alerta", clave: "fuera", texto: "Fuera de rango",
      significado: t > TEMPERATURA.MAX
        ? `Más de ${TEMPERATURA.MAX} °C: revisar la caja y las vacunas`
        : `Menos de ${TEMPERATURA.MIN} °C: revisar la caja`,
    };
  }
  if (t < TEMPERATURA.NORMAL_MIN || t > TEMPERATURA.NORMAL_MAX) {
    return {
      nivel: "aviso", clave: "cerca", texto: "Cerca del límite",
      significado: `En rango, pero a menos de ${(TEMPERATURA.NORMAL_MIN - TEMPERATURA.MIN).toFixed(1)} °C del límite`,
    };
  }
  return { nivel: "bien", clave: "normal", texto: "Normal", significado: "Dentro del rango seguro" };
}

/** Porcentaje aproximado de una 18650 según la curva de descarga (0 a 100). */
export function porcentajeBateria(voltaje) {
  const v = numero(voltaje);
  if (v === null) return null;
  const [maxV, maxP] = BATERIA_CURVA[0];
  const [minV, minP] = BATERIA_CURVA[BATERIA_CURVA.length - 1];
  if (v >= maxV) return maxP;
  if (v <= minV) return minP;
  for (let i = 0; i < BATERIA_CURVA.length - 1; i++) {
    const [v1, p1] = BATERIA_CURVA[i];
    const [v2, p2] = BATERIA_CURVA[i + 1];
    if (v <= v1 && v >= v2) return p2 + ((v - v2) / (v1 - v2)) * (p1 - p2);
  }
  return null;
}

/** Voltaje que corresponde a un porcentaje (inverso de la curva; para las franjas de la gráfica). */
export function voltajeParaPorcentaje(porcentaje) {
  const p = Math.min(100, Math.max(0, Number(porcentaje)));
  for (let i = 0; i < BATERIA_CURVA.length - 1; i++) {
    const [v1, p1] = BATERIA_CURVA[i];
    const [v2, p2] = BATERIA_CURVA[i + 1];
    if (p <= p1 && p >= p2) return p1 === p2 ? v1 : v2 + ((p - p2) / (p1 - p2)) * (v1 - v2);
  }
  return BATERIA_CURVA[BATERIA_CURVA.length - 1][0];
}

/** Batería: Alta, Media, Baja o Crítica; incluye el porcentaje aproximado redondeado. */
export function estadoBateria(voltaje) {
  const pct = porcentajeBateria(voltaje);
  if (pct === null) return { ...SIN_DATO, porcentaje: null };
  const porcentaje = Math.round(pct);
  if (pct >= BATERIA.ALTA) return { nivel: "bien", clave: "alta", texto: "Alta", porcentaje, significado: "Carga suficiente" };
  if (pct >= BATERIA.MEDIA) return { nivel: "bien", clave: "media", texto: "Media", porcentaje, significado: "Carga a la mitad" };
  if (pct >= BATERIA.BAJA) return { nivel: "aviso", clave: "baja", texto: "Baja", porcentaje, significado: "Planear el cambio de batería" };
  return {
    nivel: "alerta", clave: "critica", texto: "Crítica, cambiar pronto", porcentaje,
    significado: `El nodo se apaga en ${BATERIA_CURVA[BATERIA_CURVA.length - 1][0].toFixed(1)} V`,
  };
}

/** Inclinación: Nivelada, Inclinada, Mala orientación o De cabeza. */
export function estadoInclinacion(valor) {
  const g = numero(valor);
  if (g === null) return SIN_DATO;
  if (g > INCLINACION.DE_CABEZA) return { nivel: "alerta", clave: "de_cabeza", texto: "De cabeza", significado: "La caja está volteada: enderezarla" };
  if (g > INCLINACION.MALA_ORIENTACION) {
    return { nivel: "alerta", clave: "mala", texto: "Mala orientación", significado: "Revisar la orientación de la caja" };
  }
  if (g >= INCLINACION.INCLINADA) return { nivel: "aviso", clave: "inclinada", texto: "Inclinada", significado: "La caja no está derecha" };
  return { nivel: "bien", clave: "nivelada", texto: "Nivelada", significado: "La caja está derecha" };
}

/** Aceleración: En reposo, Movimiento brusco o Impacto. */
export function estadoAceleracion(valor) {
  const a = numero(valor);
  if (a === null) return SIN_DATO;
  if (a > ACELERACION.IMPACTO) return { nivel: "alerta", clave: "impacto", texto: "Impacto", significado: "Golpe fuerte: revisar la caja y su contenido" };
  if (a >= ACELERACION.BRUSCO) return { nivel: "aviso", clave: "brusco", texto: "Movimiento brusco", significado: "Manejo brusco de la caja" };
  return { nivel: "bien", clave: "reposo", texto: "En reposo", significado: "Sin golpes ni sacudidas" };
}

/** Humedad: Normal o Humedad alta. */
export function estadoHumedad(valor) {
  const h = numero(valor);
  if (h === null) return SIN_DATO;
  if (h > HUMEDAD.ALTA) return { nivel: "aviso", clave: "alta", texto: "Humedad alta", significado: "Puede haber condensación dentro de la caja" };
  return { nivel: "bien", clave: "normal", texto: "Normal", significado: "Humedad adecuada" };
}

/** Luz y apertura: 1/true = Abierta (rojo), 0/false = Cerrada (normal). */
export function estadoApertura(valor) {
  if (valor === null || valor === undefined) return SIN_DATO;
  const abierta = valor === true || valor === "true" || Number(valor) === 1;
  return abierta
    ? { nivel: "alerta", clave: "abierta", texto: "Abierta", significado: "La caja está abierta: cerrarla" }
    : { nivel: "bien", clave: "cerrada", texto: "Cerrada", significado: "La caja está cerrada" };
}

/** Interpretación de cualquier variable del contrato v3; null si no tiene regla. */
export function interpretar(variable, valor) {
  switch (variable) {
    case "temp": return estadoTemperatura(valor);
    case "bat": return estadoBateria(valor);
    case "inclinacion": return estadoInclinacion(valor);
    case "accel": return estadoAceleracion(valor);
    case "hum": return estadoHumedad(valor);
    case "luz":
    case "apertura": return estadoApertura(valor);
    default: return null;
  }
}

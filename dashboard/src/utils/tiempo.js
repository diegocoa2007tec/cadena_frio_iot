// Horas: la API entrega todo en UTC con Z. Aquí se muestran siempre en la
// hora de Monterrey, aunque el navegador esté en otra zona.

export const ZONA = "America/Monterrey";

const fmtHora = new Intl.DateTimeFormat("es-MX", {
  timeZone: ZONA, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const fmtHoraSeg = new Intl.DateTimeFormat("es-MX", {
  timeZone: ZONA, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});
const fmtPartes = new Intl.DateTimeFormat("es-MX", {
  timeZone: ZONA, day: "2-digit", month: "short", year: "numeric",
});

function aFecha(valor) {
  if (valor === null || valor === undefined || valor === "") return null;
  const d = valor instanceof Date ? valor : new Date(valor);
  return Number.isNaN(d.getTime()) ? null : d;
}

// Día, mes corto y año en Monterrey. Se arma a mano porque cada motor de Intl
// une "28 nov" distinto ("28-nov", "28 nov.").
function partesFecha(d) {
  const p = Object.fromEntries(fmtPartes.formatToParts(d).map((x) => [x.type, x.value]));
  return { dia: p.day, mes: String(p.month).replace(/\./g, "").toLowerCase(), anio: p.year };
}

/** "14:05" */
export function formatearHora(valor) {
  const d = aFecha(valor);
  return d ? fmtHora.format(d) : "—";
}

/** "14:05:09" */
export function formatearHoraSeg(valor) {
  const d = aFecha(valor);
  return d ? fmtHoraSeg.format(d) : "—";
}

/** "28 nov 2026, 14:05:09" */
export function formatearFechaHora(valor) {
  const d = aFecha(valor);
  if (!d) return "—";
  const f = partesFecha(d);
  return `${f.dia} ${f.mes} ${f.anio}, ${fmtHoraSeg.format(d)}`;
}

/** Etiqueta del eje X: solo hora en rangos cortos, fecha y hora en rangos largos. */
export function formatearEje(valor, largo = false) {
  const d = aFecha(valor);
  if (!d) return "";
  if (!largo) return fmtHora.format(d);
  const f = partesFecha(d);
  return `${f.dia} ${f.mes} ${fmtHora.format(d)}`;
}

/** "hace 9 s", "hace 3 min", "hace 2 h", "hace 4 d"; null → "sin datos". */
export function haceCuanto(segundos) {
  if (segundos === null || segundos === undefined || Number.isNaN(Number(segundos))) return "sin datos";
  const s = Math.max(0, Math.round(Number(segundos)));
  if (s < 60) return `hace ${s} s`;
  const min = Math.floor(s / 60);
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return `hace ${h} h`;
  return `hace ${Math.floor(h / 24)} d`;
}

const HORA_MS = 3600 * 1000;

// Límites de /api/series: 48 h con minuto, 90 días con hora
export const MAXIMO_MS = { minuto: 48 * HORA_MS, hora: 90 * 24 * HORA_MS };

export const RANGOS = [
  { id: "1h", texto: "Última hora", frase: "la última hora", ms: HORA_MS, intervalo: "minuto" },
  { id: "6h", texto: "6 horas", frase: "las últimas 6 horas", ms: 6 * HORA_MS, intervalo: "minuto" },
  { id: "24h", texto: "24 horas", frase: "las últimas 24 horas", ms: 24 * HORA_MS, intervalo: "minuto" },
  { id: "7d", texto: "7 días", frase: "los últimos 7 días", ms: 7 * 24 * HORA_MS, intervalo: "hora" },
];

/**
 * Rango de fechas para un id de RANGOS: { desde, hasta (ISO con Z), intervalo, ms }.
 * Lanza un error si el id no existe o si el rango no cabe en el límite de la API.
 */
export function rangoDesde(id, ahora = new Date()) {
  const r = RANGOS.find((x) => x.id === id);
  if (!r) throw new Error(`rango desconocido: ${id}`);
  if (r.ms > MAXIMO_MS[r.intervalo]) throw new Error(`el rango ${id} pasa el máximo de la API`);
  const hasta = aFecha(ahora);
  const desde = new Date(hasta.getTime() - r.ms);
  return { desde: desde.toISOString(), hasta: hasta.toISOString(), intervalo: r.intervalo, ms: r.ms };
}

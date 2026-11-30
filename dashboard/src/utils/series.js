// Combina las series de /api/series (una por nodo) en filas para Recharts:
// [{ t: <ms>, n1: prom, n1_min, n1_max, n2: ... }], ordenadas por t.

export function claveNodo(nodoId) {
  return `n${nodoId}`;
}

export function combinarSeries(series) {
  const filas = new Map();
  for (const s of series ?? []) {
    const k = claveNodo(s.nodo_id);
    for (const p of s.puntos ?? []) {
      const t = new Date(p.t).getTime();
      if (Number.isNaN(t)) continue;
      const fila = filas.get(t) ?? { t };
      fila[k] = p.prom;
      fila[`${k}_min`] = p.min;
      fila[`${k}_max`] = p.max;
      filas.set(t, fila);
    }
  }
  return [...filas.values()].sort((a, b) => a.t - b.t);
}

/** Mediciones crudas de /api/mediciones → [{ t: <ms>, valor }]. */
export function puntosMediciones(mediciones) {
  return (mediciones ?? [])
    .map((m) => ({ t: new Date(m.ts_nodo).getTime(), valor: m.valor }))
    .filter((p) => !Number.isNaN(p.t));
}

/**
 * Resumen por nodo de /api/series para "Ver como tabla" y el texto alternativo:
 * [{ nodo_id, nombre, ultimo, min, max, prom }] (prom ponderado por el número de lecturas).
 */
export function resumenSeries(series) {
  return (series ?? []).filter((s) => s.puntos?.length).map((s) => {
    let suma = 0;
    let n = 0;
    let min = Infinity;
    let max = -Infinity;
    for (const p of s.puntos) {
      suma += p.prom * p.n;
      n += p.n;
      min = Math.min(min, p.min);
      max = Math.max(max, p.max);
    }
    return {
      nodo_id: s.nodo_id, nombre: s.nombre, ultimo: s.puntos[s.puntos.length - 1].prom,
      min, max, prom: n ? suma / n : null,
    };
  });
}

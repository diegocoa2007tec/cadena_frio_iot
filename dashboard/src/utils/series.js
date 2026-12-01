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

// ------------------------------------------------------------ carrusel de gráficas

const aMs = (t) => new Date(t).getTime();

/** Puntos de un nodo en una respuesta de /api/series (vacío si no está). */
export function puntosDeNodo(datos, nodoId) {
  return (datos?.series ?? []).find((s) => s.nodo_id === nodoId)?.puntos ?? [];
}

/**
 * Temperatura de la caja: una sola línea con las lecturas de los nodos de
 * temperatura (1 y 2), según cuál esté despierto. Si en un mismo intervalo
 * reportan los dos (el relevo), se promedian ponderando por lecturas.
 * → [{ t, temp, min, max, nodos: [ids] }] ordenado por t.
 */
export function serieCaja(series, nodosTemp = [1, 2]) {
  const filas = new Map();
  for (const s of series ?? []) {
    if (!nodosTemp.includes(s.nodo_id)) continue;
    for (const p of s.puntos ?? []) {
      const t = aMs(p.t);
      if (Number.isNaN(t) || p.prom == null) continue;
      const n = p.n ?? 1;
      const f = filas.get(t);
      if (!f) {
        filas.set(t, { t, suma: p.prom * n, n, min: p.min ?? p.prom, max: p.max ?? p.prom, nodos: [s.nodo_id] });
      } else {
        f.suma += p.prom * n;
        f.n += n;
        f.min = Math.min(f.min, p.min ?? p.prom);
        f.max = Math.max(f.max, p.max ?? p.prom);
        f.nodos.push(s.nodo_id);
      }
    }
  }
  return [...filas.values()].sort((a, b) => a.t - b.t)
    .map(({ t, suma, n, min, max, nodos }) => ({ t, temp: suma / n, min, max, nodos: nodos.sort() }));
}

/** Última, mínima, máxima y promedio de la serie de la caja; null si está vacía. */
export function resumenCaja(filas) {
  if (!filas?.length) return null;
  let min = Infinity;
  let max = -Infinity;
  let suma = 0;
  for (const f of filas) {
    min = Math.min(min, f.min);
    max = Math.max(max, f.max);
    suma += f.temp;
  }
  const ult = filas[filas.length - 1];
  return { ultimo: ult.temp, nodo: ult.nodos.at(-1), min, max, prom: suma / filas.length };
}

/**
 * Impacto y orientación del nodo 4: máximo de aceleración (g) e inclinación (°)
 * por intervalo. → [{ t, accel, inclinacion }] ordenado por t (null donde falta).
 */
export function serieImpacto(datosAccel, datosIncl, nodoId = 4) {
  const filas = new Map();
  const poner = (puntos, campo) => {
    for (const p of puntos) {
      const t = aMs(p.t);
      if (Number.isNaN(t)) continue;
      const f = filas.get(t) ?? { t, accel: null, inclinacion: null };
      f[campo] = p.max ?? p.prom;
      filas.set(t, f);
    }
  };
  poner(puntosDeNodo(datosAccel, nodoId), "accel");
  poner(puntosDeNodo(datosIncl, nodoId), "inclinacion");
  return [...filas.values()].sort((a, b) => a.t - b.t);
}

/** Intervalos con golpe (accel > impactoG) o mala orientación (inclinación > malaGrados), del más reciente al más viejo. */
export function eventosImpacto(filas, impactoG, malaGrados) {
  return (filas ?? [])
    .filter((f) => (f.accel != null && f.accel > impactoG) || (f.inclinacion != null && f.inclinacion > malaGrados))
    .map((f) => ({ ...f, golpe: f.accel != null && f.accel > impactoG, mala: f.inclinacion != null && f.inclinacion > malaGrados }))
    .reverse();
}

/**
 * Apertura del nodo 3: 1 si la caja estuvo abierta en algún momento del intervalo
 * (máximo de luz y apertura), 0 si estuvo cerrada. → [{ t, abierta }] ordenado por t.
 */
export function serieApertura(respuestas, nodoId = 3) {
  const filas = new Map();
  for (const datos of respuestas ?? []) {
    for (const p of puntosDeNodo(datos, nodoId)) {
      const t = aMs(p.t);
      if (Number.isNaN(t)) continue;
      const v = Number(p.max ?? p.prom) >= 0.5 ? 1 : 0;
      filas.set(t, { t, abierta: Math.max(filas.get(t)?.abierta ?? 0, v) });
    }
  }
  return [...filas.values()].sort((a, b) => a.t - b.t);
}

/**
 * Periodos con la caja abierta: intervalos seguidos con abierta=1 se juntan.
 * pasoMs: largo del intervalo (60 000 por minuto, 3 600 000 por hora).
 * → [{ desde, hasta, intervalos }] del más reciente al más viejo; `hasta` es el fin del último intervalo.
 */
export function periodosApertura(filas, pasoMs) {
  const periodos = [];
  let actual = null;
  for (const f of filas ?? []) {
    if (f.abierta) {
      if (actual && f.t - actual.ultimo <= pasoMs) {
        actual.ultimo = f.t;
        actual.intervalos++;
      } else {
        actual = { desde: f.t, ultimo: f.t, intervalos: 1 };
        periodos.push(actual);
      }
    } else {
      actual = null;
    }
  }
  return periodos.map((p) => ({ desde: p.desde, hasta: p.ultimo + pasoMs, intervalos: p.intervalos })).reverse();
}

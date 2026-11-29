// Cliente de la API: SOLO lectura. Únicamente hace GET, sin headers especiales
// y sin llave; los endpoints que escriben son del suscriptor, no del dashboard.

export const TIMEOUT_MS = 10000;

/** No se pudo leer la respuesta: API apagada, túnel caído o cambiado, o CORS. */
export class ErrorConexion extends Error {
  constructor(direccion, causa) {
    super(`No se pudo leer la API en ${direccion}`);
    this.name = "ErrorConexion";
    this.direccion = direccion;
    this.causa = causa;
  }
}

/** La API contestó con un código que no es 2xx. */
export class ErrorHttp extends Error {
  constructor(status, detalle, direccion) {
    super(`HTTP ${status}${detalle ? `: ${detalle}` : ""}`);
    this.name = "ErrorHttp";
    this.status = status;
    this.detalle = detalle;
    this.direccion = direccion;
  }
}

/** Arma la URL con los parámetros que no son null, undefined ni "". */
export function armarUrl(direccion, ruta, params = {}) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== null && v !== undefined && v !== "") qs.set(k, String(v));
  }
  const texto = qs.toString();
  return `${direccion}${ruta}${texto ? `?${texto}` : ""}`;
}

function textoDetalle(cuerpo) {
  if (!cuerpo) return "";
  const d = cuerpo.detail;
  if (typeof d === "string") return d;
  if (Array.isArray(d)) {
    // errores de validación de FastAPI: [{loc, msg}, ...]
    return d.map((e) => `${(e.loc ?? []).slice(1).join(".") || "parámetro"}: ${e.msg}`).join("; ");
  }
  return d ? JSON.stringify(d) : "";
}

/** GET a la API. Lanza ErrorConexion o ErrorHttp. */
export async function pedir(direccion, ruta, params = {}, { fetchFn = globalThis.fetch, timeoutMs = TIMEOUT_MS, signal } = {}) {
  const url = armarUrl(direccion, ruta, params);
  const control = new AbortController();
  const reloj = setTimeout(() => control.abort(), timeoutMs);
  const cancelarExterno = () => control.abort();
  signal?.addEventListener?.("abort", cancelarExterno);
  let res;
  try {
    res = await fetchFn(url, { method: "GET", signal: control.signal });
  } catch (e) {
    if (signal?.aborted) throw e; // cancelada a propósito (cambio de pantalla)
    throw new ErrorConexion(direccion, e);
  } finally {
    clearTimeout(reloj);
    signal?.removeEventListener?.("abort", cancelarExterno);
  }
  let cuerpo = null;
  try {
    cuerpo = await res.json();
  } catch {
    cuerpo = null;
  }
  if (!res.ok) throw new ErrorHttp(res.status, textoDetalle(cuerpo), direccion);
  if (cuerpo === null) throw new ErrorConexion(direccion, new Error("la respuesta no es JSON"));
  return cuerpo;
}

// ------------------------------------------------------------ endpoints (README §10)

export const salud = (dir, op) => pedir(dir, "/api/health", {}, op);
export const resumen = (dir, op) => pedir(dir, "/api/resumen", {}, op);
export const nodosEstado = (dir, op) => pedir(dir, "/api/nodos/estado", {}, op);
export const nodosUltima = (dir, op) => pedir(dir, "/api/nodos/ultima", {}, op);

export const mediciones = (dir, { nodoId, variable, desde, hasta, limite = 5000 } = {}, op) =>
  pedir(dir, "/api/mediciones", { nodo_id: nodoId, variable, desde, hasta, limite }, op);

export const series = (dir, { variable = "temp", intervalo = "minuto", desde, hasta } = {}, op) =>
  pedir(dir, "/api/series", { variable, intervalo, desde, hasta }, op);

export const alarmas = (dir, { desde, tipo, nodoId, limite = 500 } = {}, op) =>
  pedir(dir, "/api/alarmas", { desde, tipo, nodo_id: nodoId, limite }, op);

export const estados = (dir, { nodoId, limite = 200 } = {}, op) =>
  pedir(dir, "/api/estados", { nodo_id: nodoId, limite }, op);

/** Resultado de /api/health para el indicador: conectado | sin_base | sin_conexion. */
export function interpretarSalud(datos, error) {
  if (error || !datos) return { clave: "sin_conexion", texto: "Sin conexión", envio: null, detalle: null };
  const envio = datos.envio_activo?.codigo ?? null;
  if (datos.db !== "ok" || !envio) {
    return {
      clave: "sin_base", texto: "Sin base de datos", envio,
      detalle: datos.catalogo?.detalle ?? (datos.db !== "ok" ? "MySQL no responde" : "no hay envío activo"),
    };
  }
  return { clave: "conectado", texto: "Conectado", envio, detalle: null };
}

// Dirección (base URL) de la API. El túnel rápido de Cloudflare cambia de URL
// cada vez que se reinicia, así que se puede cambiar desde la pantalla de
// Configuración y queda guardada en el navegador (localStorage).
//
// Todas las funciones reciben el storage como parámetro para poder probarlas;
// si el storage no existe o lanza un error, se usa el valor por defecto.

export const CLAVE_STORAGE = "thermaguard.api_url";
export const DIRECCION_LOCAL = "http://127.0.0.1:8000";

/** VITE_API_URL si existe y es válida; si no, http://127.0.0.1:8000. */
export function direccionPorDefecto(env = {}) {
  const r = normalizarDireccion(env?.VITE_API_URL ?? "");
  return r.ok ? r.valor : DIRECCION_LOCAL;
}

/**
 * Limpia lo que se pegó: espacios, "/" final y un "/docs" o "/api" al final
 * (por si se copió la dirección de Swagger). Regresa { ok, valor, error }.
 */
export function normalizarDireccion(texto) {
  let t = String(texto ?? "").trim();
  if (!t) return { ok: false, valor: "", error: "Escribe la dirección de la API." };
  if (!/^https?:\/\//i.test(t)) {
    return { ok: false, valor: t, error: "La dirección debe empezar con http:// o https://" };
  }
  let url;
  try {
    url = new URL(t);
  } catch {
    return { ok: false, valor: t, error: "No parece una dirección válida." };
  }
  if (!url.hostname) return { ok: false, valor: t, error: "Falta el nombre del servidor." };
  let ruta = url.pathname.replace(/\/+$/, "");
  ruta = ruta.replace(/\/(docs|api)$/i, "").replace(/\/+$/, "");
  const valor = `${url.protocol}//${url.host}${ruta}`;
  return { ok: true, valor, error: null };
}

/** La dirección guardada (normalizada) o el valor por defecto. */
export function leerDireccion(storage, porDefecto = DIRECCION_LOCAL) {
  try {
    const guardada = storage?.getItem(CLAVE_STORAGE);
    if (guardada) {
      const r = normalizarDireccion(guardada);
      if (r.ok) return r.valor;
    }
  } catch {
    // storage bloqueado (modo privado, permisos): se usa el valor por defecto
  }
  return porDefecto;
}

/** Guarda la dirección. Regresa { ok, valor, error, guardada }. */
export function guardarDireccion(storage, texto) {
  const r = normalizarDireccion(texto);
  if (!r.ok) return { ...r, guardada: false };
  try {
    storage?.setItem(CLAVE_STORAGE, r.valor);
    return { ...r, guardada: Boolean(storage) };
  } catch {
    return { ...r, guardada: false };
  }
}

export function borrarDireccion(storage) {
  try {
    storage?.removeItem(CLAVE_STORAGE);
    return true;
  } catch {
    return false;
  }
}

/** true si la página es https y la API es http (el navegador lo bloquea). */
export function esContenidoMixto(protocoloPagina, direccion) {
  return protocoloPagina === "https:" && /^http:\/\//i.test(direccion ?? "");
}

/** localStorage del navegador, o null si no hay (pruebas, modo privado estricto). */
export function storageDelNavegador() {
  try {
    return typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Carga datos con `cargar(signal)` cuando cambian `deps`.
 * - intervaloMs > 0: vuelve a cargar cada intervaloMs (salvo en pausa o con la pestaña oculta).
 * - Si una recarga falla, se conservan los últimos datos buenos y se expone el error.
 * - Al cambiar `deps` (otro nodo, otro rango) se descartan los datos anteriores.
 */
export function usePeticion(cargar, deps, { intervaloMs = 0, pausado = false } = {}) {
  const [estado, setEstado] = useState({ datos: null, error: null, cargando: true, actualizado: null });
  const [contador, setContador] = useState(0);
  const cargarRef = useRef(cargar);
  cargarRef.current = cargar;
  const clave = JSON.stringify(deps);
  const claveAnterior = useRef(clave);

  const recargar = useCallback(() => setContador((c) => c + 1), []);

  useEffect(() => {
    const control = new AbortController();
    const cambioDeps = claveAnterior.current !== clave;
    claveAnterior.current = clave;
    setEstado((e) => (cambioDeps
      ? { datos: null, error: null, cargando: true, actualizado: null }
      : { ...e, cargando: true }));
    cargarRef.current(control.signal)
      .then((datos) => {
        if (!control.signal.aborted) setEstado({ datos, error: null, cargando: false, actualizado: new Date() });
      })
      .catch((error) => {
        if (!control.signal.aborted) setEstado((e) => ({ ...e, error, cargando: false }));
      });
    return () => control.abort();
  }, [clave, contador]);

  useEffect(() => {
    if (!intervaloMs || pausado) return undefined;
    const oculta = () => typeof document !== "undefined" && document.hidden;
    const id = setInterval(() => {
      if (!oculta()) recargar();
    }, intervaloMs);
    const alVolver = () => {
      if (!oculta()) recargar();
    };
    document.addEventListener("visibilitychange", alVolver);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", alVolver);
    };
  }, [intervaloMs, pausado, recargar]);

  return { ...estado, recargar };
}

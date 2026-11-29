import { useCallback, useState } from "react";
import { storageDelNavegador } from "../api/direccion.js";

// Preferencia del usuario guardada en localStorage (tema, refresco en pausa).
// Si el navegador bloquea el storage, funciona igual pero no se recuerda.

function leer(clave, inicial) {
  try {
    const v = storageDelNavegador()?.getItem(clave);
    return v === null || v === undefined ? inicial : JSON.parse(v);
  } catch {
    return inicial;
  }
}

export function usePreferencia(clave, inicial) {
  const [valor, setValor] = useState(() => leer(clave, inicial));
  const cambiar = useCallback((nuevo) => {
    setValor((anterior) => {
      const v = typeof nuevo === "function" ? nuevo(anterior) : nuevo;
      try {
        storageDelNavegador()?.setItem(clave, JSON.stringify(v));
      } catch {
        // no se pudo guardar; se queda solo en memoria
      }
      return v;
    });
  }, [clave]);
  return [valor, cambiar];
}

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import {
  borrarDireccion, direccionPorDefecto, guardarDireccion, leerDireccion, storageDelNavegador,
} from "../api/direccion.js";
import { interpretarSalud, salud } from "../api/cliente.js";
import { useTema } from "../hooks/useTema.js";

const ApiContexto = createContext(null);
const INTERVALO_SALUD_MS = 30000;

export function ProveedorApi({ children }) {
  const porDefecto = direccionPorDefecto(import.meta.env);
  const [direccion, setDireccion] = useState(() => leerDireccion(storageDelNavegador(), porDefecto));
  const [estadoSalud, setEstadoSalud] = useState({ clave: "revisando", texto: "Revisando…", envio: null, detalle: null });
  const [contadorSalud, setContadorSalud] = useState(0);
  const { tema, alternar } = useTema();

  const cambiarDireccion = useCallback((texto) => {
    const r = guardarDireccion(storageDelNavegador(), texto);
    if (r.ok) setDireccion(r.valor);
    return r;
  }, []);

  const restablecerDireccion = useCallback(() => {
    borrarDireccion(storageDelNavegador());
    setDireccion(porDefecto);
  }, [porDefecto]);

  const revisarSalud = useCallback(() => setContadorSalud((c) => c + 1), []);

  // /api/health al arrancar, al cambiar la dirección y cada 30 s
  useEffect(() => {
    const control = new AbortController();
    setEstadoSalud((e) => ({ ...e, clave: e.clave === "conectado" ? e.clave : "revisando" }));
    salud(direccion, { signal: control.signal })
      .then((datos) => setEstadoSalud(interpretarSalud(datos, null)))
      .catch((e) => {
        if (!control.signal.aborted) setEstadoSalud(interpretarSalud(null, e));
      });
    const id = setInterval(revisarSalud, INTERVALO_SALUD_MS);
    return () => {
      control.abort();
      clearInterval(id);
    };
  }, [direccion, contadorSalud, revisarSalud]);

  const valor = useMemo(() => ({
    direccion, porDefecto, cambiarDireccion, restablecerDireccion,
    salud: estadoSalud, revisarSalud, tema, alternarTema: alternar,
  }), [direccion, porDefecto, cambiarDireccion, restablecerDireccion, estadoSalud, revisarSalud, tema, alternar]);

  return <ApiContexto.Provider value={valor}>{children}</ApiContexto.Provider>;
}

export function useApi() {
  const v = useContext(ApiContexto);
  if (!v) throw new Error("useApi fuera de ProveedorApi");
  return v;
}

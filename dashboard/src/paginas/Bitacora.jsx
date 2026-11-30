import { Unplug } from "lucide-react";
import { useState } from "react";
import { estados } from "../api/cliente.js";
import {
  AvisoError, CabezaPagina, ChipNodo, EsqueletoTabla, EstadoVacio, FiltrosActivos, IconoActuador, Nota, Tabla,
  textoActualizado,
} from "../componentes/comunes.jsx";
import { useApi } from "../contexto/ApiContexto.jsx";
import { usePeticion } from "../hooks/usePeticion.js";
import { NODOS, textoEstado } from "../utils/nodos.js";
import { formatearFechaHora } from "../utils/tiempo.js";

const LIMITE = 200;
const COLUMNAS = [
  { texto: "Recibido" }, { texto: "Nodo" }, { texto: "Estado" }, { texto: "Batería (V)", num: true }, { texto: "Hora del nodo" },
];

export default function Bitacora() {
  const { direccion } = useApi();
  const [nodo, setNodo] = useState("");
  const p = usePeticion(
    (signal) => estados(direccion, { nodoId: nodo || undefined, limite: LIMITE }, { signal }),
    [direccion, nodo],
  );
  const lista = p.datos?.estados ?? [];

  return (
    <>
      <CabezaPagina sub={`${textoActualizado(p.actualizado, p.cargando)} · últimos ${LIMITE} registros · hora de Monterrey · de lo más reciente a lo más viejo`}>
        <button type="button" className="btn" onClick={p.recargar} disabled={p.cargando}>Actualizar</button>
      </CabezaPagina>

      <form className="mb-2 flex flex-wrap items-end gap-4" onSubmit={(e) => e.preventDefault()} aria-label="Filtros de la bitácora">
        <label className="w-full sm:w-36">
          <span className="etiqueta-campo">Nodo</span>
          <select className="campo" value={nodo} onChange={(e) => setNodo(e.target.value)}>
            <option value="">Todos</option>
            {NODOS.map((n) => <option key={n} value={n}>Nodo {n}</option>)}
          </select>
        </label>
      </form>
      <div className="min-h-9 pt-2">
        <FiltrosActivos onLimpiar={() => setNodo("")} onQuitar={() => setNodo("")}
          filtros={[{ clave: "nodo", activo: Boolean(nodo), texto: `Nodo ${nodo}` }]} />
      </div>

      {p.error ? <AvisoError error={p.error} onReintentar={p.recargar} /> : null}
      {!p.datos && !p.error ? <EsqueletoTabla filas={10} columnas={5} /> : null}

      {p.datos && !lista.length ? (
        nodo ? (
          <EstadoVacio tipo="sin_resultados" onLimpiar={() => setNodo("")} titulo={`El nodo ${nodo} no tiene estados registrados.`}>
            Quita el filtro para ver los de todos los nodos.
          </EstadoVacio>
        ) : (
          <EstadoVacio titulo="Todavía no hay estados registrados.">
            Los estados llegan por el tópico …/nodo_N/estado: latidos, desconexiones (LWT) y activaciones del actuador.
          </EstadoVacio>
        )
      ) : null}

      {lista.length ? (
        <>
          <Tabla columnas={COLUMNAS} etiqueta="Bitácora de estados">
            {lista.map((e, i) => {
              const t = textoEstado(e.estado);
              const lwt = e.estado === "desconexion_anormal";
              return (
                <tr key={`${e.ts_recepcion}-${e.nodo_id}-${i}`}
                  className={t.actuador ? "bg-acento-suave" : "transition-colors hover:bg-superficie-2"}>
                  <td className="numero whitespace-nowrap px-4 py-2 text-texto">{formatearFechaHora(e.ts_recepcion)}</td>
                  <td className="whitespace-nowrap px-4 py-2"><ChipNodo nodoId={e.nodo_id} /></td>
                  <td className="px-4 py-2">
                    {t.actuador ? (
                      <span className="inline-flex items-center gap-2 font-medium text-texto">
                        <IconoActuador className="size-4 text-acento" aria-hidden="true" /> {t.texto}
                      </span>
                    ) : lwt ? (
                      <span className="inline-flex items-center gap-2 font-medium text-alerta">
                        <Unplug className="size-4" aria-hidden="true" /> {t.texto}
                      </span>
                    ) : (
                      <span className="text-texto-2">{t.texto}</span>
                    )}
                  </td>
                  <td className="numero px-4 py-2 text-right text-texto">{e.bat == null ? "—" : Number(e.bat).toFixed(2)}</td>
                  <td className="numero whitespace-nowrap px-4 py-2 text-texto-2">
                    {e.ts_nodo ? formatearFechaHora(e.ts_nodo) : "sin hora (LWT)"}
                  </td>
                </tr>
              );
            })}
          </Tabla>
          <Nota>
            {lista.length} registro{lista.length === 1 ? "" : "s"}
            {p.datos.total >= LIMITE ? ` (los ${LIMITE} más recientes)` : ""}.
          </Nota>
        </>
      ) : null}
    </>
  );
}

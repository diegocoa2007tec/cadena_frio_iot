import { useState } from "react";
import { estados } from "../api/cliente.js";
import { AvisoError, Cargando, EstadoVacio } from "../componentes/comunes.jsx";
import { useApi } from "../contexto/ApiContexto.jsx";
import { usePeticion } from "../hooks/usePeticion.js";
import { NODOS, formatearValor, textoEstado } from "../utils/nodos.js";
import { formatearFechaHora, formatearHoraSeg } from "../utils/tiempo.js";

const LIMITE = 200;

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
      <div className="pagina-cabeza">
        <div>
          <h1>Bitácora de estados</h1>
          <p className="pagina-sub">
            Latidos, desconexiones (LWT), batería baja y activaciones del actuador (nodo 5). De lo más reciente a lo más viejo.
          </p>
        </div>
        <div className="refresco">
          {p.actualizado ? <span className="refresco-texto">Actualizado a las {formatearHoraSeg(p.actualizado)}</span> : null}
          <button type="button" onClick={p.recargar} disabled={p.cargando}>Actualizar</button>
        </div>
      </div>

      <form className="filtros" onSubmit={(e) => e.preventDefault()}>
        <label>
          Nodo
          <select value={nodo} onChange={(e) => setNodo(e.target.value)}>
            <option value="">Todos</option>
            {NODOS.map((n) => <option key={n} value={n}>Nodo {n}</option>)}
          </select>
        </label>
      </form>

      <AvisoError error={p.error} onReintentar={p.recargar} />
      {!p.datos && !p.error ? <Cargando /> : null}

      {p.datos && !lista.length ? (
        <EstadoVacio titulo={nodo ? `El nodo ${nodo} no tiene estados registrados.` : "Todavía no hay estados registrados."}>
          Los estados llegan por el tópico …/nodo_N/estado (latidos, LWT y activaciones).
        </EstadoVacio>
      ) : null}

      {lista.length ? (
        <>
          <div className="tabla-caja">
            <table className="tabla">
              <thead>
                <tr>
                  <th>Recibido</th>
                  <th>Nodo</th>
                  <th>Estado</th>
                  <th className="num">Batería</th>
                  <th>Hora del nodo</th>
                </tr>
              </thead>
              <tbody>
                {lista.map((e, i) => {
                  const t = textoEstado(e.estado);
                  return (
                    <tr key={`${e.ts_recepcion}-${e.nodo_id}-${i}`}
                      className={t.actuador ? "fila-actuador" : e.estado === "desconexion_anormal" ? "fila-lwt" : ""}>
                      <td>{formatearFechaHora(e.ts_recepcion)}</td>
                      <td>Nodo {e.nodo_id}</td>
                      <td>{t.actuador ? <strong>🔔 {t.texto}</strong> : t.texto}</td>
                      <td className="num">{e.bat == null ? "—" : formatearValor("bat", e.bat)}</td>
                      <td>{e.ts_nodo ? formatearFechaHora(e.ts_nodo) : <small>sin hora (LWT)</small>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="nota">
            {lista.length} registro{lista.length === 1 ? "" : "s"}
            {p.datos.total >= LIMITE ? ` (los ${LIMITE} más recientes)` : ""}.
          </p>
        </>
      ) : null}
    </>
  );
}

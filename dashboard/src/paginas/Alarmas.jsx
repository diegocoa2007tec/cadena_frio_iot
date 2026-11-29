import { useState } from "react";
import { alarmas } from "../api/cliente.js";
import { AvisoError, Cargando, ControlRefresco, EstadoVacio } from "../componentes/comunes.jsx";
import { useApi } from "../contexto/ApiContexto.jsx";
import { usePeticion } from "../hooks/usePeticion.js";
import { usePreferencia } from "../hooks/usePreferencia.js";
import { NODOS, TIPOS_ALARMA, detalleAlarma, filtrarPorNodo, textoTipoAlarma } from "../utils/nodos.js";
import { formatearFechaHora } from "../utils/tiempo.js";

const REFRESCO_MS = 15000;
const LIMITE = 500; // máximo de /api/alarmas
const VENTANAS = [
  { id: "24h", texto: "Últimas 24 h", ms: 24 * 3600 * 1000 },
  { id: "7d", texto: "Últimos 7 días", ms: 7 * 24 * 3600 * 1000 },
  { id: "todo", texto: "Todas", ms: null },
];

export default function Alarmas() {
  const { direccion } = useApi();
  const [pausado, setPausado] = usePreferencia("thermaguard.pausa_alarmas", false);
  const [tipo, setTipo] = useState("");
  const [nodo, setNodo] = useState("");
  const [ventana, setVentana] = useState("24h");

  const p = usePeticion(
    async (signal) => {
      const v = VENTANAS.find((x) => x.id === ventana);
      const desde = v.ms ? new Date(Date.now() - v.ms).toISOString() : undefined;
      return alarmas(direccion, { desde, tipo: tipo || undefined, limite: LIMITE }, { signal });
    },
    [direccion, tipo, ventana],
    { intervaloMs: REFRESCO_MS, pausado },
  );

  const lista = p.datos ? filtrarPorNodo(p.datos.alarmas ?? [], nodo) : [];
  const textoVentana = VENTANAS.find((x) => x.id === ventana).texto.toLowerCase();

  return (
    <>
      <div className="pagina-cabeza">
        <div>
          <h1>Alarmas</h1>
          <p className="pagina-sub">De la más reciente a la más vieja. Horas de Monterrey.</p>
        </div>
        <ControlRefresco pausado={pausado} onPausar={setPausado} actualizado={p.actualizado}
          cargando={p.cargando} onActualizar={p.recargar} />
      </div>

      <form className="filtros" onSubmit={(e) => e.preventDefault()}>
        <label>
          Tipo
          <select value={tipo} onChange={(e) => setTipo(e.target.value)}>
            <option value="">Todos</option>
            {Object.entries(TIPOS_ALARMA).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
          </select>
        </label>
        <label>
          Nodo
          <select value={nodo} onChange={(e) => setNodo(e.target.value)}>
            <option value="">Todos</option>
            {NODOS.map((n) => <option key={n} value={n}>Nodo {n}</option>)}
          </select>
        </label>
        <label>
          Periodo
          <select value={ventana} onChange={(e) => setVentana(e.target.value)}>
            {VENTANAS.map((v) => <option key={v.id} value={v.id}>{v.texto}</option>)}
          </select>
        </label>
      </form>
      {nodo ? (
        <p className="nota">
          “Nodo {nodo}” incluye las alarmas que publicó y las de sin comunicación en las que el nodo 5 reporta haberlo perdido.
        </p>
      ) : null}

      <AvisoError error={p.error} onReintentar={p.recargar} />
      {!p.datos && !p.error ? <Cargando /> : null}

      {p.datos && !lista.length ? (
        <EstadoVacio titulo={`No hay alarmas ${tipo ? `de tipo “${textoTipoAlarma(tipo)}” ` : ""}${nodo ? `del nodo ${nodo} ` : ""}(${textoVentana}).`}>
          Cambia los filtros o el periodo para ver más.
        </EstadoVacio>
      ) : null}

      {lista.length ? (
        <>
          <div className="tabla-caja">
            <table className="tabla">
              <thead>
                <tr>
                  <th>Hora</th>
                  <th>Tipo</th>
                  <th>Publicó</th>
                  <th>Nodo afectado</th>
                  <th>Detalle</th>
                  <th className="num">Valor</th>
                  <th className="num">Umbral</th>
                </tr>
              </thead>
              <tbody>
                {lista.map((a) => (
                  <tr key={`${a.nodo_id}-${a.aseq}`} className={`alarma-${a.tipo}`}>
                    <td title={`Recibida: ${formatearFechaHora(a.ts_recepcion)}`}>
                      {formatearFechaHora(a.ts_nodo ?? a.ts_recepcion)}
                      {a.sync === 0 ? <small className="sin-sync"> hora del nodo sin sincronizar</small> : null}
                      {a.ts_nodo == null ? <small> (hora de recepción)</small> : null}
                    </td>
                    <td><span className={`insignia insignia-alarma tipo-${a.tipo}`}>{textoTipoAlarma(a.tipo)}</span></td>
                    <td>Nodo {a.nodo_id}</td>
                    <td>{a.nodo_afectado == null ? "—" : <strong>Nodo {a.nodo_afectado}</strong>}</td>
                    <td>{detalleAlarma(a)}</td>
                    <td className="num">{a.valor ?? "—"}</td>
                    <td className="num">{a.umbral ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="nota">
            {lista.length} alarma{lista.length === 1 ? "" : "s"}.
            {p.datos.total >= LIMITE ? ` La API regresa como máximo las ${LIMITE} más recientes; acorta el periodo si buscas algo más viejo.` : ""}
          </p>
        </>
      ) : null}
    </>
  );
}

import { Link } from "react-router-dom";
import { estadoNodo, formatearValor, fueraDeRango } from "../utils/nodos.js";
import { formatearFechaHora, formatearHora, haceCuanto } from "../utils/tiempo.js";

/** Tarjeta de un nodo de /api/nodos/estado, con su última temperatura (de /api/resumen). */
export default function TarjetaNodo({ nodo, temp }) {
  const est = estadoNodo(nodo);
  const fuera = temp ? fueraDeRango(temp.valor) : false;
  return (
    <Link to={`/nodo/${nodo.nodo_id}`} className={`tarjeta nodo estado-${est.clave}`}>
      <div className="nodo-cabeza">
        <span className="nodo-numero">Nodo {nodo.nodo_id}</span>
        <span className={`insignia insignia-${est.clave}`}>{est.texto}</span>
      </div>
      <h3 className="nodo-nombre">{nodo.nombre}</h3>

      {est.sinComunicacion ? (
        <p className="nodo-alerta" title={`Reportado a las ${formatearFechaHora(nodo.sin_comunicacion.ts)}`}>
          ⚠ Sin comunicación: el nodo 5 dejó de oírlo
          {nodo.sin_comunicacion.umbral != null ? ` (${nodo.sin_comunicacion.umbral} s)` : ""}
        </p>
      ) : null}

      <dl className="nodo-datos">
        {temp ? (
          <div>
            <dt>Temperatura</dt>
            <dd className={fuera ? "fuera-rango" : ""}>
              {formatearValor("temp", temp.valor)}
              <small> {formatearHora(temp.ts_nodo)}</small>
            </dd>
          </div>
        ) : null}
        <div>
          <dt>Último mensaje</dt>
          <dd title={formatearFechaHora(nodo.ultimo_mensaje)}>{haceCuanto(nodo.segundos_desde)}</dd>
        </div>
        <div>
          <dt>Batería</dt>
          <dd>{nodo.bat == null ? "—" : formatearValor("bat", nodo.bat)}</dd>
        </div>
      </dl>
    </Link>
  );
}

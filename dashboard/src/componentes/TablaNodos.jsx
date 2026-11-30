import { WifiOff } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { estadoNodo } from "../utils/nodos.js";
import { formatearFechaHora, formatearHora, haceCuanto } from "../utils/tiempo.js";
import { estadoBateria, estadoTemperatura } from "../utils/umbrales.js";
import { ChipNodo, EstadoDato, InsigniaEstado, Tabla, ValorBateria } from "./comunes.jsx";

const COLUMNAS = [
  { texto: "Nodo" }, { texto: "Conexión" }, { texto: "Temperatura", num: true }, { texto: "Batería", num: true },
];

/**
 * Estado por nodo: mismos datos de /api/nodos/estado y ultima_temp de /api/resumen.
 * Cada valor va con su estado en palabras (umbrales.js). Cada fila lleva al detalle.
 */
export default function TablaNodos({ nodos, temps }) {
  const navegar = useNavigate();
  return (
    <Tabla columnas={COLUMNAS} alto="" etiqueta="Estado por nodo">
      {nodos.map((n) => {
        const est = estadoNodo(n);
        const t = temps.get(n.nodo_id);
        const et = t ? estadoTemperatura(t.valor) : null;
        const eb = estadoBateria(n.bat);
        return (
          <tr key={n.nodo_id} onClick={() => navegar(`/nodo/${n.nodo_id}`)}
            className="cursor-pointer align-top transition-colors hover:bg-superficie-2">
            <td className="whitespace-nowrap px-3 py-2" title={n.nombre}>
              <Link to={`/nodo/${n.nodo_id}`} onClick={(e) => e.stopPropagation()} className="rounded-sm hover:underline">
                <ChipNodo nodoId={n.nodo_id} />
              </Link>
            </td>
            <td className="whitespace-nowrap px-3 py-2">
              <InsigniaEstado clave={est.clave} texto={est.texto} />
              <span className="numero block text-xs text-texto-2" title={formatearFechaHora(n.ultimo_mensaje)}>
                {haceCuanto(n.segundos_desde)}
              </span>
              {est.sinComunicacion ? (
                <span className="flex items-center gap-1 text-xs font-medium text-alerta"
                  title={`Reportado ${formatearFechaHora(n.sin_comunicacion.ts)}`}>
                  <WifiOff className="size-3.5" aria-hidden="true" /> Sin comunicación
                </span>
              ) : null}
            </td>
            <td className="px-3 py-2 text-right" title={t ? `Lectura de las ${formatearHora(t.ts_nodo)}` : undefined}>
              {t ? (
                <>
                  <span className={`numero block whitespace-nowrap font-semibold ${et.nivel === "alerta" ? "text-alerta" : "text-texto"}`}>
                    {Number(t.valor).toFixed(1)} °C
                  </span>
                  <EstadoDato estado={et} />
                </>
              ) : <span className="text-xs text-texto-2">{n.nodo_id === 5 ? "Sin sensor" : "Sin dato"}</span>}
            </td>
            <td className="px-3 py-2 text-right">
              {n.bat == null ? <span className="text-xs text-texto-2">Sin dato</span> : (
                <>
                  <span className="block font-semibold text-texto"><ValorBateria estado={eb} voltaje={n.bat} /></span>
                  <EstadoDato estado={eb} />
                </>
              )}
            </td>
          </tr>
        );
      })}
    </Tabla>
  );
}

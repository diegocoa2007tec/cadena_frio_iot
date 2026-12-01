import { WifiOff } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import {
  lecturaApertura, lecturaImpacto, lecturaTemperatura, lecturasDeNodo,
} from "../utils/lecturas.js";
import { NODOS_TEMPERATURA, estadoNodo, etiquetaNodo, textoTipoAlarma } from "../utils/nodos.js";
import { formatearFechaHora, formatearHora, haceCuanto } from "../utils/tiempo.js";
import { estadoBateria } from "../utils/umbrales.js";
import { ChipNodo, EstadoDato, InsigniaEstado, Tabla, ValorBateria } from "./comunes.jsx";

const COLUMNAS = [
  { texto: "Nodo" }, { texto: "Conexión" }, { texto: "Lectura", num: true }, { texto: "Batería", num: true },
];

/** Lo que va en la columna Lectura según el sensor del nodo: { valor, estado, ts } o null. */
function lecturaDe(nodoId, est, lecturas, activacion) {
  const l = lecturasDeNodo(lecturas, nodoId);
  if (NODOS_TEMPERATURA.includes(nodoId)) {
    if (est.clave === "modo_dormir") return { valor: "Modo dormir", estado: { nivel: null, texto: "Turno de descanso" } };
    const r = lecturaTemperatura(l.temp?.valor);
    return r && { ...r, ts: l.temp.ts_nodo };
  }
  if (nodoId === 3) {
    const r = lecturaApertura(l.luz?.valor, l.apertura?.valor);
    const ts = [l.luz?.ts_nodo, l.apertura?.ts_nodo].filter(Boolean).sort().at(-1);
    return r && { ...r, ts };
  }
  if (nodoId === 4) {
    const r = lecturaImpacto(l.accel?.valor, l.inclinacion?.valor);
    const ts = [l.accel?.ts_nodo, l.inclinacion?.ts_nodo].filter(Boolean).sort().at(-1);
    return r && { ...r, ts };
  }
  if (nodoId === 5) {
    if (activacion === undefined) return null;   // todavía no llega /api/estados
    if (!activacion) return { valor: "Sin activaciones", estado: { nivel: null, texto: "Buzzer y motor en reposo" } };
    return {
      valor: `Por ${textoTipoAlarma(activacion.tipo).toLowerCase()}`,
      estado: { nivel: "aviso", texto: `Activado ${formatearFechaHora(activacion.ts)}` },
      ts: activacion.ts,
    };
  }
  return null;
}

/**
 * Estado por nodo: /api/nodos/estado, las últimas lecturas de /api/nodos/ultima y la
 * última activación del nodo 5 (/api/estados). Cada fila lleva al detalle.
 */
export default function TablaNodos({ nodos, lecturas, activacion }) {
  const navegar = useNavigate();
  return (
    <Tabla columnas={COLUMNAS} alto="" etiqueta="Estado por nodo">
      {nodos.map((n) => {
        const est = estadoNodo(n, nodos);
        const lectura = lecturaDe(n.nodo_id, est, lecturas, activacion);
        const eb = estadoBateria(n.bat);
        return (
          <tr key={n.nodo_id} onClick={() => navegar(`/nodo/${n.nodo_id}`)}
            className="cursor-pointer align-top transition-colors hover:bg-superficie-2">
            <td className="whitespace-nowrap px-3 py-2">
              <Link to={`/nodo/${n.nodo_id}`} onClick={(e) => e.stopPropagation()} className="rounded-sm hover:underline">
                <ChipNodo nodoId={n.nodo_id}>{etiquetaNodo(n.nodo_id)}</ChipNodo>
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
            <td className="px-3 py-2 text-right" title={lectura?.ts ? `Lectura de las ${formatearHora(lectura.ts)}` : undefined}>
              {lectura ? (
                <>
                  <span className={`numero block font-semibold ${lectura.estado?.nivel === "alerta" ? "text-alerta" : "text-texto"}`}>
                    {lectura.valor}
                  </span>
                  <EstadoDato estado={lectura.estado} />
                </>
              ) : <span className="text-xs text-texto-2">Sin dato</span>}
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

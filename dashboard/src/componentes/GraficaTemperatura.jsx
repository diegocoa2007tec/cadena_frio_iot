import { useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useApi } from "../contexto/ApiContexto.jsx";
import { coloresGrafica } from "../hooks/useTema.js";
import { fueraDeRango } from "../utils/nodos.js";
import { claveNodo, combinarSeries, resumenSeries } from "../utils/series.js";
import { formatearEje, formatearFechaHora } from "../utils/tiempo.js";
import { CajaTooltip, FranjaTemp, dominioTemp, propsEjes } from "./GraficaVariable.jsx";
import { Tabla } from "./comunes.jsx";

const ALTO_ETIQUETA = 14; // px entre etiquetas directas para que no se encimen

function textoResumen(resumen) {
  if (!resumen.length) return "Sin lecturas.";
  return resumen.map((r) => `Nodo ${r.nodo_id}: último ${r.ultimo.toFixed(1)} °C, mínimo ${r.min.toFixed(1)}, máximo ${r.max.toFixed(1)}`
    + (fueraDeRango(r.min) || fueraDeRango(r.max) ? " (salió de 2–8 °C)" : "")).join(". ") + ".";
}

/**
 * Temperatura por nodo (/api/series): una línea por nodo con su color fijo, el
 * nombre al final de la línea (sin leyenda), franja de 2–8 °C y "Ver como tabla".
 */
export default function GraficaTemperatura({ datos, alto = 300, largo = false }) {
  const { tema } = useApi();
  const [comoTabla, setComoTabla] = useState(false);
  const c = coloresGrafica(tema);
  const { grid, eje } = propsEjes(c);
  const filas = combinarSeries(datos.series);
  const resumen = resumenSeries(datos.series);
  const dominioX = [new Date(datos.desde).getTime(), new Date(datos.hasta).getTime()];

  // Último índice con dato de cada nodo (ahí va su etiqueta)
  const ultimo = {};
  filas.forEach((f, i) => {
    for (const s of datos.series) if (f[claveNodo(s.nodo_id)] != null) ultimo[s.nodo_id] = i;
  });
  // Posición final de la etiqueta de cada nodo. Se guarda por nodo porque Recharts
  // vuelve a pintar las líneas (p. ej. al mover el mouse) sin volver a pintar este
  // componente; así la etiqueta no se recorre en cada repintado.
  const posiciones = new Map(); // nodoId → { y original, yy final }

  const etiqueta = (nodoId) => function EtiquetaDirecta({ x, y, index }) {
    if (index !== ultimo[nodoId] || x == null || y == null) return null;
    let yy = posiciones.get(nodoId)?.y === y ? posiciones.get(nodoId).yy : null;
    if (yy === null) {
      yy = y;
      const otras = [...posiciones].filter(([id]) => id !== nodoId).map(([, p]) => p.yy);
      while (otras.some((o) => Math.abs(o - yy) < ALTO_ETIQUETA)) yy += ALTO_ETIQUETA;
      posiciones.set(nodoId, { y, yy });
    }
    return (
      <text x={x + 6} y={yy} dy={4} fontSize={12} fontWeight={600} fill={c.serie(nodoId)}>
        Nodo {nodoId}
      </text>
    );
  };

  return (
    <div>
      {comoTabla ? (
        <Tabla etiqueta="Temperatura por nodo como tabla" alto="" columnas={[
          { texto: "Nodo" }, { texto: "Última (°C)", num: true }, { texto: "Mínima (°C)", num: true },
          { texto: "Máxima (°C)", num: true }, { texto: "Promedio (°C)", num: true },
        ]}>
          {resumen.map((r) => (
            <tr key={r.nodo_id}>
              <td className="px-4 py-2 text-texto">Nodo {r.nodo_id} · <span className="text-texto-2">{r.nombre}</span></td>
              {[r.ultimo, r.min, r.max, r.prom].map((v, i) => (
                <td key={i} className={`numero px-4 py-2 text-right ${fueraDeRango(v) ? "font-semibold text-alerta" : "text-texto"}`}>
                  {v == null ? "—" : v.toFixed(1)}{fueraDeRango(v) ? " ✕" : ""}
                </td>
              ))}
            </tr>
          ))}
        </Tabla>
      ) : (
        <div className="w-full min-w-0" role="img" aria-label={`Temperatura por nodo. ${textoResumen(resumen)}`}>
          <ResponsiveContainer width="100%" height={alto}>
            <LineChart data={filas} margin={{ top: 8, right: 64, bottom: 0, left: 0 }}>
              <CartesianGrid {...grid} />
              {FranjaTemp({ colores: c })}
              <XAxis dataKey="t" type="number" scale="time" domain={dominioX} {...eje}
                tickFormatter={(v) => formatearEje(v, largo)} minTickGap={56} />
              <YAxis {...eje} width={32} domain={dominioTemp} />
              <Tooltip cursor={{ stroke: c.texto, strokeOpacity: 0.4 }}
                content={<TooltipSeries nombres={Object.fromEntries(datos.series.map((s) => [claveNodo(s.nodo_id), s.nombre]))} />} />
              {datos.series.map((s) => (
                <Line key={s.nodo_id} dataKey={claveNodo(s.nodo_id)} name={claveNodo(s.nodo_id)}
                  stroke={c.serie(s.nodo_id)} strokeWidth={1.5} dot={false} activeDot={{ r: 3, strokeWidth: 0 }}
                  type="monotone" connectNulls isAnimationActive={false} label={etiqueta(s.nodo_id)} />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <p className="numero text-xs text-texto-2">
          {formatearFechaHora(datos.desde)} – {formatearFechaHora(datos.hasta)} · hora de Monterrey
        </p>
        <button type="button" className="text-xs font-medium text-acento hover:underline" onClick={() => setComoTabla((v) => !v)}
          aria-pressed={comoTabla}>
          {comoTabla ? "Ver como gráfica" : "Ver como tabla"}
        </button>
      </div>
    </div>
  );
}

function TooltipSeries({ active, payload, label, nombres }) {
  if (!active || !payload?.length) return null;
  const fila = payload[0].payload;
  return (
    <CajaTooltip titulo={formatearFechaHora(label)}>
      {payload.filter((x) => x.value != null).map((x) => {
        const k = x.dataKey;
        const fuera = fueraDeRango(x.value);
        return (
          <p key={k} className="numero flex items-center gap-2 py-0.5 text-texto-2">
            <span className="size-2 rounded-sm" style={{ background: x.color }} aria-hidden="true" />
            <span className="mr-2">{k.replace("n", "Nodo ")} · {nombres[k]}</span>
            <span className={`ml-auto font-semibold ${fuera ? "text-alerta" : "text-texto"}`}>
              {Number(x.value).toFixed(1)} °C{fuera ? " ✕" : ""}
            </span>
            {fila[`${k}_min`] != null
              ? <span className="text-texto-2">mín {Number(fila[`${k}_min`]).toFixed(1)} · máx {Number(fila[`${k}_max`]).toFixed(1)}</span>
              : null}
          </p>
        );
      })}
    </CajaTooltip>
  );
}

import {
  CartesianGrid, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { useApi } from "../contexto/ApiContexto.jsx";
import { coloresGrafica } from "../hooks/useTema.js";
import { TEMP_MAX, TEMP_MIN, esBinaria, formatearValor, nombreVariable, textoAbierta } from "../utils/nodos.js";
import { formatearEje, formatearFechaHora } from "../utils/tiempo.js";

/** Dominio Y de la temperatura: siempre incluye la franja de 2 a 8 °C con margen. */
export const dominioTemp = [
  (min) => Math.min(0, Math.floor(min - 1)),
  (max) => Math.max(10, Math.ceil(max + 1)),
];

/** Franja sombreada de 2 a 8 °C y sus límites. */
export function FranjaTemp({ colores }) {
  return [
    <ReferenceArea key="franja" y1={TEMP_MIN} y2={TEMP_MAX} fill={colores.franja} fillOpacity={0.12}
      stroke="none" ifOverflow="extendDomain" />,
    <ReferenceLine key="min" y={TEMP_MIN} stroke={colores.limite} strokeDasharray="4 4" strokeOpacity={0.7} />,
    <ReferenceLine key="max" y={TEMP_MAX} stroke={colores.limite} strokeDasharray="4 4" strokeOpacity={0.7} />,
  ];
}

/** Gráfica de una variable de un nodo (/api/mediciones). luz y apertura en escalón Abierta/Cerrada. */
export default function GraficaVariable({ variable, unidad, puntos, desde, hasta, color }) {
  const { tema } = useApi();
  const c = coloresGrafica(tema);
  const binaria = esBinaria(variable);
  const dominioX = [new Date(desde).getTime(), new Date(hasta).getTime()];
  const largo = dominioX[1] - dominioX[0] > 26 * 3600 * 1000;

  return (
    <div className="grafica-caja" role="img" aria-label={`Gráfica de ${nombreVariable(variable)}`}>
      <ResponsiveContainer width="100%" height={binaria ? 160 : 240}>
        <LineChart data={puntos} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid stroke={c.rejilla} vertical={false} />
          {variable === "temp" ? FranjaTemp({ colores: c }) : null}
          <XAxis
            dataKey="t" type="number" scale="time" domain={dominioX}
            tickFormatter={(v) => formatearEje(v, largo)} stroke={c.texto} fontSize={12} minTickGap={40}
          />
          <YAxis
            stroke={c.texto} fontSize={12} width={binaria ? 72 : 48}
            domain={binaria ? [0, 1] : variable === "temp" ? dominioTemp : ["auto", "auto"]}
            ticks={binaria ? [0, 1] : undefined}
            tickFormatter={binaria ? textoAbierta : undefined}
            allowDecimals={!binaria}
          />
          <Tooltip
            labelFormatter={(v) => formatearFechaHora(v)}
            formatter={(v) => [formatearValor(variable, v, unidad), nombreVariable(variable)]}
            contentStyle={{ background: c.fondo, borderColor: c.rejilla }}
          />
          <Line
            dataKey="valor" type={binaria ? "stepAfter" : "monotone"} stroke={color}
            strokeWidth={2} dot={false} isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

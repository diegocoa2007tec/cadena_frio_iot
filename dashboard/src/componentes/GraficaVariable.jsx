import {
  CartesianGrid, Label, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { useApi } from "../contexto/ApiContexto.jsx";
import { coloresGrafica } from "../hooks/useTema.js";
import { TEMP_MAX, TEMP_MIN, esBinaria, formatearValor, nombreVariable, textoAbierta } from "../utils/nodos.js";
import { formatearEje, formatearFechaHora } from "../utils/tiempo.js";
import { BATERIA, BATERIA_CURVA, RANGO_TEMP, voltajeParaPorcentaje } from "../utils/umbrales.js";

/** Dominio Y de la temperatura: siempre incluye la franja del rango seguro con margen. */
export const dominioTemp = [
  (min) => Math.min(TEMP_MIN - 2, Math.floor(min - 1)),
  (max) => Math.max(TEMP_MAX + 2, Math.ceil(max + 1)),
];

/** Estilo común de ejes y cuadrícula: casi invisibles. */
export function propsEjes(c) {
  return {
    grid: { stroke: c.rejilla, strokeDasharray: "3 3", vertical: false },
    eje: { stroke: c.texto, fontSize: 12, tickLine: false, axisLine: false, tick: { fill: c.texto } },
  };
}

/** Franja azul muy tenue del rango seguro con su etiqueta. */
export function FranjaTemp({ colores }) {
  return [
    <ReferenceArea key="franja" y1={TEMP_MIN} y2={TEMP_MAX} fill={colores.franja} fillOpacity={0.07}
      stroke="none" ifOverflow="extendDomain">
      <Label value={`Rango seguro ${RANGO_TEMP}`} position="insideTopLeft" fill={colores.franja} fontSize={12} offset={8} />
    </ReferenceArea>,
    <ReferenceLine key="min" y={TEMP_MIN} stroke={colores.franja} strokeDasharray="2 4" strokeOpacity={0.9} />,
    <ReferenceLine key="max" y={TEMP_MAX} stroke={colores.franja} strokeDasharray="2 4" strokeOpacity={0.9} />,
  ];
}

const V_LLENA = BATERIA_CURVA[0][0];
const V_VACIA = BATERIA_CURVA[BATERIA_CURVA.length - 1][0];

/** Dominio Y de la batería (V): siempre incluye de 3.3 a 4.2 V. */
export const dominioBateria = [
  (min) => Math.min(V_VACIA - 0.05, min - 0.05),
  (max) => Math.max(V_LLENA + 0.05, max + 0.05),
];

/** Franjas tenues de los cuatro estados de la batería (límites de umbrales.js), con su nombre. */
export function FranjasBateria({ colores }) {
  const v = (pct) => voltajeParaPorcentaje(pct);
  const franjas = [
    { clave: "alta", texto: "Alta", y1: v(BATERIA.ALTA), y2: V_LLENA, color: colores.estado.bien },
    { clave: "media", texto: "Media", y1: v(BATERIA.MEDIA), y2: v(BATERIA.ALTA), color: colores.estado.neutro },
    { clave: "baja", texto: "Baja", y1: v(BATERIA.BAJA), y2: v(BATERIA.MEDIA), color: colores.estado.aviso },
    { clave: "critica", texto: "Crítica", y1: V_VACIA, y2: v(BATERIA.BAJA), color: colores.estado.alerta },
  ];
  return franjas.map((f) => (
    <ReferenceArea key={f.clave} y1={f.y1} y2={f.y2} fill={f.color} fillOpacity={0.07} stroke="none" ifOverflow="extendDomain">
      <Label value={f.texto} position="insideRight" fill={f.color} fontSize={12} offset={8} />
    </ReferenceArea>
  ));
}

/** Recuadro del tooltip (mismo estilo en todas las gráficas). */
export function CajaTooltip({ titulo, children }) {
  return (
    <div className="rounded-lg border border-borde bg-superficie px-3 py-2 text-xs">
      <p className="numero mb-1 font-semibold text-texto">{titulo}</p>
      {children}
    </div>
  );
}

/** Gráfica de una variable de un nodo (/api/mediciones). luz y apertura en escalón Abierta/Cerrada. */
export default function GraficaVariable({ variable, unidad, puntos, desde, hasta, color }) {
  const { tema } = useApi();
  const c = coloresGrafica(tema);
  const { grid, eje } = propsEjes(c);
  const binaria = esBinaria(variable);
  const dominioX = [new Date(desde).getTime(), new Date(hasta).getTime()];
  const largo = dominioX[1] - dominioX[0] > 26 * 3600 * 1000;

  return (
    <div className="w-full min-w-0" role="img" aria-label={`Gráfica de ${nombreVariable(variable)}`}>
      <ResponsiveContainer width="100%" height={binaria ? 140 : 220}>
        <LineChart data={puntos} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid {...grid} />
          {variable === "temp" ? FranjaTemp({ colores: c }) : null}
          {variable === "bat" ? FranjasBateria({ colores: c }) : null}
          <XAxis
            dataKey="t" type="number" scale="time" domain={dominioX} {...eje}
            tickFormatter={(v) => formatearEje(v, largo)} minTickGap={48}
          />
          <YAxis
            {...eje} width={binaria ? 64 : 40}
            domain={binaria ? [0, 1] : variable === "temp" ? dominioTemp : variable === "bat" ? dominioBateria : ["auto", "auto"]}
            tickCount={variable === "bat" ? 6 : undefined}
            ticks={binaria ? [0, 1] : undefined}
            tickFormatter={binaria ? textoAbierta : variable === "bat" ? (x) => Number(x).toFixed(1) : undefined}
            allowDecimals={!binaria}
          />
          <Tooltip
            cursor={{ stroke: c.texto, strokeOpacity: 0.3 }}
            content={({ active, payload, label }) => (active && payload?.length ? (
              <CajaTooltip titulo={formatearFechaHora(label)}>
                <p className="numero text-texto-2">
                  {nombreVariable(variable)}: <span className="font-semibold text-texto">{formatearValor(variable, payload[0].value, unidad)}</span>
                </p>
              </CajaTooltip>
            ) : null)}
          />
          <Line
            dataKey="valor" type={binaria ? "stepAfter" : "monotone"} stroke={color}
            strokeWidth={1.5} dot={false} activeDot={{ r: 3, strokeWidth: 0 }} isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

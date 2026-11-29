import {
  CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { series } from "../api/cliente.js";
import { AvisoError, Cargando, EstadoVacio, SelectorRango } from "../componentes/comunes.jsx";
import { FranjaTemp, dominioTemp } from "../componentes/GraficaVariable.jsx";
import { useApi } from "../contexto/ApiContexto.jsx";
import { usePeticion } from "../hooks/usePeticion.js";
import { usePreferencia } from "../hooks/usePreferencia.js";
import { coloresGrafica } from "../hooks/useTema.js";
import { fueraDeRango } from "../utils/nodos.js";
import { claveNodo, combinarSeries } from "../utils/series.js";
import { RANGOS, formatearEje, formatearFechaHora, rangoDesde } from "../utils/tiempo.js";

export default function Grafica() {
  const { direccion, tema } = useApi();
  const [rango, setRango] = usePreferencia("thermaguard.rango_grafica", "6h");
  const rangoValido = RANGOS.some((r) => r.id === rango) ? rango : "6h";
  // El rango se calcula en cada petición: "Actualizar" lo recorre hasta ahora
  const p = usePeticion(
    async (signal) => {
      const r = rangoDesde(rangoValido);
      const datos = await series(direccion, { variable: "temp", intervalo: r.intervalo, desde: r.desde, hasta: r.hasta }, { signal });
      return { ...datos, rango: r };
    },
    [direccion, rangoValido],
  );

  const c = coloresGrafica(tema);
  const frase = RANGOS.find((r) => r.id === rangoValido).frase;

  let cuerpo;
  if (!p.datos) {
    cuerpo = p.error ? <AvisoError error={p.error} onReintentar={p.recargar} /> : <Cargando />;
  } else if (!p.datos.series?.length) {
    cuerpo = (
      <EstadoVacio titulo={`No hay lecturas de temperatura en ${frase}.`}>
        Prueba un rango más largo, o revisa en el Resumen si los nodos están mandando datos.
      </EstadoVacio>
    );
  } else {
    const filas = combinarSeries(p.datos.series);
    const dominioX = [new Date(p.datos.desde).getTime(), new Date(p.datos.hasta).getTime()];
    const largo = rangoValido === "7d";
    const nombres = Object.fromEntries(p.datos.series.map((s) => [claveNodo(s.nodo_id), s.nombre || `Nodo ${s.nodo_id}`]));
    cuerpo = (
      <>
        <div className="grafica-caja grande" role="img" aria-label="Temperatura por nodo con la franja de 2 a 8 °C">
          <ResponsiveContainer width="100%" height={380}>
            <LineChart data={filas} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
              <CartesianGrid stroke={c.rejilla} vertical={false} />
              {FranjaTemp({ colores: c })}
              <XAxis dataKey="t" type="number" scale="time" domain={dominioX}
                tickFormatter={(v) => formatearEje(v, largo)} stroke={c.texto} fontSize={12} minTickGap={40} />
              <YAxis stroke={c.texto} fontSize={12} width={44} domain={dominioTemp} unit=" °" />
              <Tooltip content={<TooltipSeries nombres={nombres} fondo={c.fondo} borde={c.rejilla} />} />
              <Legend formatter={(k) => nombres[k] ?? k} />
              {p.datos.series.map((s) => (
                <Line key={s.nodo_id} dataKey={claveNodo(s.nodo_id)} name={claveNodo(s.nodo_id)}
                  stroke={c.serie(s.nodo_id)} strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
        <p className="nota">
          Promedio por {p.datos.intervalo} de cada nodo (hora del nodo, en hora de Monterrey). La franja verde es el
          rango seguro de 2 a 8 °C. Del {formatearFechaHora(p.datos.desde)} al {formatearFechaHora(p.datos.hasta)}.
        </p>
      </>
    );
  }

  return (
    <>
      <div className="pagina-cabeza">
        <div>
          <h1>Temperatura</h1>
          <p className="pagina-sub">Una línea por nodo, con la franja segura de 2 a 8 °C.</p>
        </div>
        <div className="refresco">
          <SelectorRango rangos={RANGOS} valor={rangoValido} onCambiar={setRango} />
          <button type="button" onClick={p.recargar} disabled={p.cargando}>Actualizar</button>
        </div>
      </div>
      {p.datos && p.error ? <AvisoError error={p.error} onReintentar={p.recargar} /> : null}
      {cuerpo}
    </>
  );
}

function TooltipSeries({ active, payload, label, nombres, fondo, borde }) {
  if (!active || !payload?.length) return null;
  const fila = payload[0].payload;
  return (
    <div className="tooltip" style={{ background: fondo, borderColor: borde }}>
      <p className="tooltip-titulo">{formatearFechaHora(label)}</p>
      {payload.filter((x) => x.value != null).map((x) => {
        const k = x.dataKey;
        return (
          <p key={k} style={{ color: x.color }}>
            {nombres[k] ?? k}:{" "}
            <strong className={fueraDeRango(x.value) ? "fuera-rango" : ""}>{Number(x.value).toFixed(1)} °C</strong>
            {fila[`${k}_min`] != null ? ` (${fila[`${k}_min`]}–${fila[`${k}_max`]})` : ""}
          </p>
        );
      })}
    </div>
  );
}

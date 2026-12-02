// Carrusel de tres gráficas (Resumen y página Gráfica): temperatura de la caja,
// impacto y orientación (nodo 4) y apertura (nodo 3). Cada una con su periodo
// y su "Ver como tabla". Solo se pide a la API la gráfica que está a la vista.
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  Area, AreaChart, CartesianGrid, Label, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip,
  XAxis, YAxis,
} from "recharts";
import { series } from "../api/cliente.js";
import { useApi } from "../contexto/ApiContexto.jsx";
import { usePeticion } from "../hooks/usePeticion.js";
import { usePreferencia } from "../hooks/usePreferencia.js";
import { coloresGrafica } from "../hooks/useTema.js";
import { NODOS_TEMPERATURA, etiquetaNodo, fueraDeRango, textoAbierta } from "../utils/nodos.js";
import {
  eventosImpacto, periodosApertura, resumenCaja, resumenSeries, serieApertura, serieCaja, serieImpacto,
} from "../utils/series.js";
import { RANGOS, formatearEje, formatearFechaHora, rangoDesde } from "../utils/tiempo.js";
import { ACELERACION, INCLINACION, RANGO_TEMP } from "../utils/umbrales.js";
import { CajaTooltip, FranjaTemp, dominioTemp, propsEjes } from "./GraficaVariable.jsx";
import { AvisoError, EsqueletoGrafica, EstadoVacio, SelectorRango, Tabla, textoActualizado } from "./comunes.jsx";

const NODO_APERTURA = 3;
const NODO_IMPACTO = 4;
const MAX_FILAS_TABLA = 100;

const GRAFICAS = [
  {
    id: "caja",
    titulo: "Temperatura de la caja (°C)",
    sub: (intervalo, frase) => `Nodo 1 o 2, el que esté despierto · promedio por ${intervalo}, ${frase}`,
    cargar: async (dir, r, signal) => {
      const temp = await series(dir, { variable: "temp", intervalo: r.intervalo, desde: r.desde, hasta: r.hasta }, { signal });
      return { temp };
    },
  },
  {
    id: "impacto",
    titulo: "Impacto y orientación",
    sub: (intervalo, frase) => `Nodo 4 · acelerómetro, máximo por ${intervalo}, ${frase}`,
    cargar: async (dir, r, signal) => {
      const p = { intervalo: r.intervalo, desde: r.desde, hasta: r.hasta };
      const [accel, incl] = await Promise.all([
        series(dir, { ...p, variable: "accel" }, { signal }), series(dir, { ...p, variable: "inclinacion" }, { signal }),
      ]);
      return { accel, incl };
    },
  },
  {
    id: "apertura",
    titulo: "Apertura de la caja",
    sub: (intervalo, frase) => `Nodo 3 · fotorresistencia, por ${intervalo}, ${frase}`,
    cargar: async (dir, r, signal) => {
      const p = { intervalo: r.intervalo, desde: r.desde, hasta: r.hasta };
      const [luz, apertura] = await Promise.all([
        series(dir, { ...p, variable: "luz" }, { signal }), series(dir, { ...p, variable: "apertura" }, { signal }),
      ]);
      return { luz, apertura };
    },
  },
];

/**
 * prefijo: clave de las preferencias guardadas (gráfica visible y periodo).
 * refresco: { intervaloMs, pausado } de usePeticion (el Resumen refresca cada 15 s).
 * recarga: contador; cuando cambia, se vuelve a pedir la gráfica visible (botón Actualizar de la página).
 * conActualizar: muestra su propio botón Actualizar y la hora de los datos.
 */
export default function CarruselGraficas({ prefijo, alto = 300, refresco, recarga = 0, conActualizar = false }) {
  const { direccion } = useApi();
  const [indiceGuardado, setIndice] = usePreferencia(`${prefijo}.grafica`, 0);
  const [rango, setRango] = usePreferencia(`${prefijo}.rango`, "6h");
  const indice = Number.isInteger(indiceGuardado) && indiceGuardado >= 0 && indiceGuardado < GRAFICAS.length ? indiceGuardado : 0;
  const rangoValido = RANGOS.some((r) => r.id === rango) ? rango : "6h";
  const g = GRAFICAS[indice];
  const conf = RANGOS.find((r) => r.id === rangoValido);
  const intervalo = conf.intervalo === "hora" ? "hora" : "minuto";

  // El rango se calcula en cada petición: "Actualizar" lo recorre hasta ahora.
  // Los datos llevan el id de su gráfica: al cambiar de gráfica, el primer render
  // todavía trae los de la anterior y no deben pintarse con la gráfica nueva.
  const p = usePeticion(
    async (signal) => {
      const r = rangoDesde(rangoValido);
      return { ...(await g.cargar(direccion, r, signal)), rango: r, grafica: g.id };
    },
    [direccion, rangoValido, g.id], refresco,
  );

  const recargaAnterior = useRef(recarga);
  const { recargar } = p;
  useEffect(() => {
    if (recargaAnterior.current === recarga) return;
    recargaAnterior.current = recarga;
    recargar();
  }, [recarga, recargar]);

  const mover = (paso) => setIndice((indice + paso + GRAFICAS.length) % GRAFICAS.length);
  const datos = p.datos?.grafica === g.id ? p.datos : null;
  const props = { datos, alto, largo: rangoValido === "7d", frase: conf.frase, pasoMs: intervalo === "hora" ? 3600000 : 60000 };

  return (
    <section className="tarjeta p-4" aria-roledescription="carrusel" aria-label="Gráficas">
      <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="titulo-seccion" aria-live="polite">{g.titulo}</h2>
          <p className="text-sm text-texto-2">{g.sub(intervalo, conf.frase)}</p>
          {conActualizar ? <p className="numero text-xs text-texto-2">{textoActualizado(p.actualizado, p.cargando)}</p> : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SelectorRango rangos={RANGOS} valor={rangoValido} onCambiar={setRango} etiqueta="Periodo de la gráfica" />
          {conActualizar ? <button type="button" className="btn" onClick={p.recargar} disabled={p.cargando}>Actualizar</button> : null}
          <div className="inline-flex items-center gap-1" role="group" aria-label="Cambiar de gráfica">
            <button type="button" className="btn gap-1 px-2" onClick={() => mover(-1)} aria-label="Gráfica anterior">
              <ChevronLeft className="size-4" aria-hidden="true" /> Anterior
            </button>
            <span className="numero min-w-12 text-center text-xs text-texto-2">{indice + 1} de {GRAFICAS.length}</span>
            <button type="button" className="btn gap-1 px-2" onClick={() => mover(1)} aria-label="Gráfica siguiente">
              Siguiente <ChevronRight className="size-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {datos ? (
        <>
          {p.error ? <AvisoError compacto error={p.error} onReintentar={p.recargar} /> : null}
          {g.id === "caja" ? <GraficaCaja key={g.id} {...props} /> : null}
          {g.id === "impacto" ? <GraficaImpacto key={g.id} {...props} /> : null}
          {g.id === "apertura" ? <GraficaApertura key={g.id} {...props} /> : null}
        </>
      ) : p.error ? (
        <AvisoError compacto error={p.error} onReintentar={p.recargar} />
      ) : <EsqueletoGrafica alto={alto + 28} />}

      <div className="mt-3 flex justify-center gap-1.5" aria-hidden="true">
        {GRAFICAS.map((x, i) => (
          <span key={x.id} className={`h-1.5 rounded-full transition-all ${i === indice ? "w-4 bg-acento" : "w-1.5 bg-borde"}`} />
        ))}
      </div>
    </section>
  );
}

function Vacio({ alto, titulo, children }) {
  return (
    <div style={{ height: alto + 28 }}>
      <EstadoVacio compacto titulo={titulo}>{children}</EstadoVacio>
    </div>
  );
}

/** Pie de cada gráfica: rango de fechas y el botón "Ver como tabla". */
function Pie({ rango, comoTabla, onAlternar }) {
  return (
    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
      <p className="numero text-xs text-texto-2">
        {formatearFechaHora(rango.desde)} – {formatearFechaHora(rango.hasta)} · hora de Monterrey
      </p>
      <button type="button" className="text-xs font-medium text-acento hover:underline" onClick={onAlternar} aria-pressed={comoTabla}>
        {comoTabla ? "Ver como gráfica" : "Ver como tabla"}
      </button>
    </div>
  );
}

const fijo = (v, d = 1) => (v == null ? "—" : Number(v).toFixed(d));

// ------------------------------------------------------------ 1. temperatura de la caja

function GraficaCaja({ datos, alto, largo, frase }) {
  const { tema } = useApi();
  const [comoTabla, setComoTabla] = useState(false);
  const c = coloresGrafica(tema);
  const { grid, eje } = propsEjes(c);
  const lista = datos.temp?.series ?? [];
  const filas = serieCaja(lista, NODOS_TEMPERATURA);
  if (!filas.length) {
    return (
      <Vacio alto={alto} titulo={`No hay lecturas de temperatura de la caja en ${frase}.`}>
        Aparecerán en cuanto el Nodo 1 o el Nodo 2 manden telemetría.
      </Vacio>
    );
  }
  const caja = resumenCaja(filas);
  const porNodo = resumenSeries(lista.filter((s) => NODOS_TEMPERATURA.includes(s.nodo_id)));
  const dominioX = [new Date(datos.rango.desde).getTime(), new Date(datos.rango.hasta).getTime()];
  const texto = `Temperatura de la caja: última ${caja.ultimo.toFixed(1)} °C, mínima ${caja.min.toFixed(1)}, máxima ${caja.max.toFixed(1)}`
    + (fueraDeRango(caja.min) || fueraDeRango(caja.max) ? ` (salió de ${RANGO_TEMP}).` : ".");

  return (
    <div>
      {comoTabla ? (
        <Tabla etiqueta="Temperatura de la caja como tabla" alto="" columnas={[
          { texto: "Fuente" }, { texto: "Última (°C)", num: true }, { texto: "Mínima (°C)", num: true },
          { texto: "Máxima (°C)", num: true }, { texto: "Promedio (°C)", num: true },
        ]}>
          {[{ clave: "caja", texto: "Caja (Nodos 1 y 2)", ...caja },
            ...porNodo.map((r) => ({ clave: r.nodo_id, texto: etiquetaNodo(r.nodo_id), ...r }))].map((r) => (
            <tr key={r.clave}>
              <td className={`px-4 py-2 ${r.clave === "caja" ? "font-semibold text-texto" : "text-texto-2"}`}>{r.texto}</td>
              {[r.ultimo, r.min, r.max, r.prom].map((v, i) => (
                <td key={i} className={`numero px-4 py-2 text-right ${fueraDeRango(v) ? "font-semibold text-alerta" : "text-texto"}`}>
                  {fijo(v)}{fueraDeRango(v) ? " ✕" : ""}
                </td>
              ))}
            </tr>
          ))}
        </Tabla>
      ) : (
        <div className="w-full min-w-0" role="img" aria-label={texto}>
          <ResponsiveContainer width="100%" height={alto}>
            <LineChart data={filas} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
              <CartesianGrid {...grid} />
              {FranjaTemp({ colores: c })}
              <XAxis dataKey="t" type="number" scale="time" domain={dominioX} {...eje}
                tickFormatter={(v) => formatearEje(v, largo)} minTickGap={56} />
              <YAxis {...eje} width={32} domain={dominioTemp} />
              <Tooltip cursor={{ stroke: c.texto, strokeOpacity: 0.4 }} content={({ active, payload, label }) => {
                if (!active || !payload?.length) return null;
                const f = payload[0].payload;
                const fuera = fueraDeRango(f.temp);
                return (
                  <CajaTooltip titulo={formatearFechaHora(label)}>
                    <p className="numero text-texto-2">
                      Caja: <span className={`font-semibold ${fuera ? "text-alerta" : "text-texto"}`}>{f.temp.toFixed(1)} °C{fuera ? " ✕" : ""}</span>
                      <span className="ml-2">mín {f.min.toFixed(1)} · máx {f.max.toFixed(1)}</span>
                    </p>
                    <p className="text-texto-2">De {f.nodos.map(etiquetaNodo).join(" y ")}</p>
                  </CajaTooltip>
                );
              }} />
              <Line dataKey="temp" stroke={c.serie(1)} strokeWidth={1.75} dot={false} activeDot={{ r: 3, strokeWidth: 0 }}
                type="monotone" connectNulls isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
      <Pie rango={datos.rango} comoTabla={comoTabla} onAlternar={() => setComoTabla((v) => !v)} />
    </div>
  );
}

// ------------------------------------------------------------ 2. impacto y orientación

function GraficaImpacto({ datos, alto, largo, frase }) {
  const { tema } = useApi();
  const [comoTabla, setComoTabla] = useState(false);
  const c = coloresGrafica(tema);
  const { grid, eje } = propsEjes(c);
  const filas = serieImpacto(datos.accel, datos.incl, NODO_IMPACTO);
  if (!filas.length) {
    return (
      <Vacio alto={alto} titulo={`No hay lecturas del acelerómetro en ${frase}.`}>
        Aparecerán en cuanto el Nodo 4 (Impacto) mande telemetría.
      </Vacio>
    );
  }
  const eventos = eventosImpacto(filas, ACELERACION.IMPACTO, INCLINACION.MALA_ORIENTACION);
  const golpes = eventos.filter((e) => e.golpe).length;
  const malas = eventos.filter((e) => e.mala).length;
  const dominioX = [new Date(datos.rango.desde).getTime(), new Date(datos.rango.hasta).getTime()];
  const altoCada = Math.max(100, Math.round((alto - 24) / 2));
  const ejeX = (oculto) => (
    <XAxis dataKey="t" type="number" scale="time" domain={dominioX} {...eje} hide={oculto}
      tickFormatter={(v) => formatearEje(v, largo)} minTickGap={56} />
  );
  const tooltip = (
    <Tooltip cursor={{ stroke: c.texto, strokeOpacity: 0.4 }} content={({ active, payload, label }) => {
      if (!active || !payload?.length) return null;
      const f = payload[0].payload;
      return (
        <CajaTooltip titulo={formatearFechaHora(label)}>
          <p className="numero text-texto-2">Aceleración máx: <span className="font-semibold text-texto">{fijo(f.accel, 2)} g</span>
            {f.accel > ACELERACION.IMPACTO ? <span className="ml-1 font-semibold text-alerta">golpe</span> : null}</p>
          <p className="numero text-texto-2">Inclinación máx: <span className="font-semibold text-texto">{fijo(f.inclinacion)}°</span>
            {f.inclinacion > INCLINACION.MALA_ORIENTACION ? <span className="ml-1 font-semibold text-alerta">mala orientación</span> : null}</p>
        </CajaTooltip>
      );
    }} />
  );
  const resumen = `${golpes} ${golpes === 1 ? "intervalo con golpe" : "intervalos con golpe"} y ${malas} con mala orientación en ${frase}.`;

  return (
    <div>
      {comoTabla ? (
        eventos.length ? (
          <>
            <Tabla etiqueta="Golpes y mala orientación como tabla" alto="max-h-[420px]" columnas={[
              { texto: "Hora" }, { texto: "Aceleración máx (g)", num: true }, { texto: "Inclinación máx (°)", num: true }, { texto: "Qué pasó" },
            ]}>
              {eventos.slice(0, MAX_FILAS_TABLA).map((e) => (
                <tr key={e.t}>
                  <td className="numero whitespace-nowrap px-4 py-2 text-texto">{formatearFechaHora(e.t)}</td>
                  <td className={`numero px-4 py-2 text-right ${e.golpe ? "font-semibold text-alerta" : "text-texto"}`}>{fijo(e.accel, 2)}</td>
                  <td className={`numero px-4 py-2 text-right ${e.mala ? "font-semibold text-alerta" : "text-texto"}`}>{fijo(e.inclinacion)}</td>
                  <td className="px-4 py-2 text-texto-2">{[e.golpe && "Golpe", e.mala && "Mala orientación"].filter(Boolean).join(" · ")}</td>
                </tr>
              ))}
            </Tabla>
            <p className="mt-2 text-xs text-texto-2">
              {resumen}{eventos.length > MAX_FILAS_TABLA ? ` Se muestran los ${MAX_FILAS_TABLA} más recientes.` : ""}
            </p>
          </>
        ) : (
          <Vacio alto={alto} titulo={`Sin golpes ni mala orientación en ${frase}.`}>
            La caja estuvo en reposo y con inclinación de {INCLINACION.MALA_ORIENTACION}° o menos.
          </Vacio>
        )
      ) : (
        <div className="w-full min-w-0" role="img" aria-label={`Impacto y orientación del Nodo 4. ${resumen}`}>
          <p className="text-xs font-medium text-texto-2">Golpes · aceleración máxima (g)</p>
          <ResponsiveContainer width="100%" height={altoCada}>
            <LineChart data={filas} syncId="impacto" margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
              <CartesianGrid {...grid} />
              <ReferenceLine y={ACELERACION.IMPACTO} stroke={c.estado.alerta} strokeDasharray="4 4" ifOverflow="extendDomain">
                <Label value={`Golpe > ${ACELERACION.IMPACTO} g`} position="insideTopLeft" fill={c.estado.alerta} fontSize={12} />
              </ReferenceLine>
              {ejeX(true)}
              <YAxis {...eje} width={32} domain={[0, (max) => Math.max(ACELERACION.IMPACTO + 1, Math.ceil(max + 0.5))]} />
              {tooltip}
              <Line dataKey="accel" stroke={c.serie(NODO_IMPACTO)} strokeWidth={1.5} dot={false} activeDot={{ r: 3, strokeWidth: 0 }}
                type="monotone" connectNulls isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
          <p className="mt-2 text-xs font-medium text-texto-2">Orientación · inclinación máxima (°)</p>
          <ResponsiveContainer width="100%" height={altoCada}>
            <LineChart data={filas} syncId="impacto" margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
              <CartesianGrid {...grid} />
              <ReferenceArea y1={INCLINACION.MALA_ORIENTACION} y2={180} fill={c.estado.alerta} fillOpacity={0.07} stroke="none" ifOverflow="hidden">
                <Label value={`Mala orientación > ${INCLINACION.MALA_ORIENTACION}°`} position="insideTopLeft" fill={c.estado.alerta} fontSize={12} />
              </ReferenceArea>
              <ReferenceLine y={INCLINACION.MALA_ORIENTACION} stroke={c.estado.alerta} strokeDasharray="4 4" />
              {ejeX(false)}
              <YAxis {...eje} width={32} domain={[0, (max) => Math.min(180, Math.max(INCLINACION.MALA_ORIENTACION + 15, Math.ceil(max + 5)))]} />
              {tooltip}
              <Line dataKey="inclinacion" stroke={c.serie(NODO_IMPACTO)} strokeWidth={1.5} dot={false} activeDot={{ r: 3, strokeWidth: 0 }}
                type="monotone" connectNulls isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
      <Pie rango={datos.rango} comoTabla={comoTabla} onAlternar={() => setComoTabla((v) => !v)} />
    </div>
  );
}

// ------------------------------------------------------------ 3. apertura

function duracion(ms) {
  const min = Math.round(ms / 60000);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return min % 60 ? `${h} h ${min % 60} min` : `${h} h`;
}

function GraficaApertura({ datos, alto, largo, frase, pasoMs }) {
  const { tema } = useApi();
  const [comoTabla, setComoTabla] = useState(false);
  const c = coloresGrafica(tema);
  const { grid, eje } = propsEjes(c);
  const filas = serieApertura([datos.luz, datos.apertura], NODO_APERTURA);
  if (!filas.length) {
    return (
      <Vacio alto={alto} titulo={`No hay lecturas de la fotorresistencia en ${frase}.`}>
        Aparecerán en cuanto el Nodo 3 (Apertura) mande telemetría.
      </Vacio>
    );
  }
  const periodos = periodosApertura(filas, pasoMs);
  const dominioX = [new Date(datos.rango.desde).getTime(), new Date(datos.rango.hasta).getTime()];
  const resumen = periodos.length
    ? `La caja se abrió ${periodos.length} ${periodos.length === 1 ? "vez" : "veces"} en ${frase}.`
    : `La caja estuvo cerrada en ${frase}.`;

  return (
    <div>
      {comoTabla ? (
        periodos.length ? (
          <>
            <Tabla etiqueta="Aperturas como tabla" alto="max-h-[420px]" columnas={[
              { texto: "Abierta desde" }, { texto: "Hasta" }, { texto: "Duración aprox.", num: true },
            ]}>
              {periodos.slice(0, MAX_FILAS_TABLA).map((x) => (
                <tr key={x.desde}>
                  <td className="numero whitespace-nowrap px-4 py-2 text-texto">{formatearFechaHora(x.desde)}</td>
                  <td className="numero whitespace-nowrap px-4 py-2 text-texto">{formatearFechaHora(x.hasta)}</td>
                  <td className="numero px-4 py-2 text-right text-texto">{duracion(x.hasta - x.desde)}</td>
                </tr>
              ))}
            </Tabla>
            <p className="mt-2 text-xs text-texto-2">
              {resumen} La duración es por {pasoMs >= 3600000 ? "hora" : "minuto"} completo con la caja abierta en algún momento.
            </p>
          </>
        ) : (
          <Vacio alto={alto} titulo={resumen}>Ninguna lectura del Nodo 3 marcó la caja abierta.</Vacio>
        )
      ) : (
        <div className="w-full min-w-0" role="img" aria-label={`Apertura de la caja. ${resumen}`}>
          <ResponsiveContainer width="100%" height={alto}>
            <AreaChart data={filas} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
              <CartesianGrid {...grid} />
              <XAxis dataKey="t" type="number" scale="time" domain={dominioX} {...eje}
                tickFormatter={(v) => formatearEje(v, largo)} minTickGap={56} />
              <YAxis {...eje} width={64} domain={[0, 1]} ticks={[0, 1]} tickFormatter={textoAbierta} allowDecimals={false} />
              <Tooltip cursor={{ stroke: c.texto, strokeOpacity: 0.4 }} content={({ active, payload, label }) => (
                active && payload?.length ? (
                  <CajaTooltip titulo={formatearFechaHora(label)}>
                    <p className="text-texto-2">Caja: <span className={`font-semibold ${payload[0].value ? "text-alerta" : "text-texto"}`}>
                      {textoAbierta(payload[0].value)}</span></p>
                  </CajaTooltip>
                ) : null)} />
              <Area dataKey="abierta" type="stepAfter" stroke={c.estado.alerta} fill={c.estado.alerta} fillOpacity={0.15}
                strokeWidth={1.5} isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
      <Pie rango={datos.rango} comoTabla={comoTabla} onAlternar={() => setComoTabla((v) => !v)} />
    </div>
  );
}

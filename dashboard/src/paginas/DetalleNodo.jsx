import { WifiOff } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { mediciones, nodosEstado, nodosUltima } from "../api/cliente.js";
import {
  AvisoError, Cargando, ChipNodo, EstadoDato, EstadoVacio, Esqueleto, EsqueletoKpi, InsigniaEstado, Nota,
  SelectorRango, ValorBateria, textoActualizado,
} from "../componentes/comunes.jsx";
import GraficaVariable from "../componentes/GraficaVariable.jsx";
import { useApi } from "../contexto/ApiContexto.jsx";
import { usePeticion } from "../hooks/usePeticion.js";
import { usePreferencia } from "../hooks/usePreferencia.js";
import { coloresGrafica } from "../hooks/useTema.js";
import {
  ORDEN_VARIABLES, descripcionNodo, esBinaria, estadoNodo, etiquetaNodo, formatearValor, nombreNodo, nombreVariable,
  textoAbierta,
} from "../utils/nodos.js";
import { puntosMediciones } from "../utils/series.js";
import { RANGOS, formatearFechaHora, haceCuanto, rangoDesde } from "../utils/tiempo.js";
import { interpretar } from "../utils/umbrales.js";

// La API manda "grados" para la inclinación; en la tarjeta va el símbolo
const unidadCorta = (variable, unidad) => (variable === "inclinacion" ? "°" : unidad);

const RANGOS_DETALLE = RANGOS.filter((r) => r.id !== "7d");
const LIMITE = 5000; // máximo de /api/mediciones

function ordenar(variables) {
  const pos = (v) => (ORDEN_VARIABLES.indexOf(v) === -1 ? 99 : ORDEN_VARIABLES.indexOf(v));
  return [...variables].sort((a, b) => pos(a) - pos(b) || a.localeCompare(b));
}

export default function DetalleNodo() {
  const { id } = useParams();
  const nodoId = Number(id);
  const valido = Number.isInteger(nodoId) && nodoId >= 1 && nodoId <= 255;
  const { direccion, tema } = useApi();
  const [rango, setRango] = usePreferencia("thermaguard.rango_detalle", "6h");
  const rangoValido = RANGOS_DETALLE.some((r) => r.id === rango) ? rango : "6h";

  const p = usePeticion(
    async (signal) => {
      if (!valido) return null;
      const [ultima, estado] = await Promise.all([
        nodosUltima(direccion, { signal }), nodosEstado(direccion, { signal }),
      ]);
      const lecturas = (ultima.lecturas ?? []).filter((l) => l.nodo_id === nodoId);
      const nodo = (estado.nodos ?? []).find((n) => n.nodo_id === nodoId) ?? null;
      const r = rangoDesde(rangoValido);
      const variables = ordenar(lecturas.map((l) => l.variable));
      const porVariable = await Promise.all(variables.map((variable) => mediciones(
        direccion, { nodoId, variable, desde: r.desde, hasta: r.hasta, limite: LIMITE }, { signal },
      )));
      return {
        nodo, nodos: estado.nodos ?? [], lecturas, rango: r,
        graficas: variables.map((variable, i) => ({
          variable,
          unidad: lecturas.find((l) => l.variable === variable)?.unidad,
          puntos: puntosMediciones(porVariable[i].mediciones),
          cortada: porVariable[i].total >= LIMITE,
        })),
      };
    },
    [direccion, nodoId, rangoValido],
  );

  if (!valido) {
    return (
      <EstadoVacio titulo={`"${id}" no es un número de nodo válido.`}>
        <Link to="/" className="text-acento hover:underline">Volver al resumen</Link>
      </EstadoVacio>
    );
  }

  const c = coloresGrafica(tema);
  const nodo = p.datos?.nodo;
  const est = nodo ? estadoNodo(nodo, p.datos.nodos) : null;
  const frase = RANGOS.find((r) => r.id === rangoValido).frase;

  return (
    <>
      <nav className="mb-4 text-xs text-texto-3" aria-label="Ruta">
        <Link to="/" className="hover:text-texto">Resumen</Link>
        <span className="mx-1.5" aria-hidden="true">/</span>
        <span className="text-texto-2">{etiquetaNodo(nodoId)}</span>
      </nav>

      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <ChipNodo nodoId={nodoId}>{etiquetaNodo(nodoId)}</ChipNodo>
            {est ? <InsigniaEstado clave={est.clave} texto={est.texto} /> : null}
          </div>
          <h2 className="mt-1 titulo-seccion">{nombreNodo(nodoId)}</h2>
          {descripcionNodo(nodoId) ? <p className="text-sm text-texto-2">{descripcionNodo(nodoId)}</p> : null}
          <p className="numero mt-0.5 text-xs text-texto-2">
            {textoActualizado(p.actualizado, p.cargando)}
            {nodo?.ultimo_mensaje ? ` · último mensaje del nodo ${haceCuanto(nodo.segundos_desde)}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SelectorRango rangos={RANGOS_DETALLE} valor={rangoValido} onCambiar={setRango} />
          <button type="button" className="btn" onClick={p.recargar} disabled={p.cargando}>Actualizar</button>
        </div>
      </div>

      {est?.sinComunicacion ? (
        <div className="mb-6 flex items-center gap-3 rounded-xl border border-alerta/25 bg-alerta-suave px-4 py-3 text-sm text-alerta">
          <WifiOff className="size-4 shrink-0" aria-hidden="true" />
          <span>
            El nodo 5 reportó que perdió comunicación con este nodo ({formatearFechaHora(nodo.sin_comunicacion.ts)}).
          </span>
        </div>
      ) : null}

      <AvisoError error={p.error} onReintentar={p.recargar} />
      {!p.datos && !p.error ? (
        <Cargando>
          <div className="grid grid-cols-12 gap-4">
            {Array.from({ length: 4 }, (_, i) => <div key={i} className="col-span-12 sm:col-span-6 xl:col-span-3"><EsqueletoKpi /></div>)}
          </div>
          <div className="mt-8 grid gap-4 lg:grid-cols-2">
            <Esqueleto className="h-[276px] rounded-xl" />
            <Esqueleto className="h-[276px] rounded-xl" />
          </div>
        </Cargando>
      ) : null}

      {p.datos && !nodo ? (
        <EstadoVacio titulo={`El nodo ${nodoId} no está en el catálogo de la API.`}>
          Los nodos del contrato v3 son del 1 al 5.
        </EstadoVacio>
      ) : null}

      {p.datos && nodo && !p.datos.lecturas.length ? (
        <EstadoVacio titulo="Este nodo todavía no ha mandado lecturas en el envío activo.">
          {nodoId === 5
            ? "El nodo 5 (actuadores) solo manda batería; sus activaciones salen en la Bitácora."
            : "En cuanto llegue su primera telemetría aparecerán aquí sus valores y gráficas."}
        </EstadoVacio>
      ) : null}

      {p.datos?.lecturas.length ? (
        <>
          <h3 className="mb-2 titulo-seccion">Últimos valores</h3>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {ordenar(p.datos.lecturas.map((l) => l.variable)).map((v) => {
              const l = p.datos.lecturas.find((x) => x.variable === v);
              const estado = interpretar(v, l.valor);
              const bat = v === "bat";
              return (
                <section key={v} className="tarjeta flex flex-col p-4">
                  <h4 className="titulo-kpi">{nombreVariable(v)}</h4>
                  <p className={`cifra mt-2 ${estado?.nivel === "alerta" ? "text-alerta" : "text-texto"}`}>
                    {bat ? (
                      <ValorBateria estado={estado} voltaje={l.valor} />
                    ) : esBinaria(v) ? textoAbierta(l.valor) : (
                      <>
                        {formatearValor(v, l.valor, "").trim()}
                        {l.unidad ? <span className="ml-1 text-sm font-medium text-texto-2">{unidadCorta(v, l.unidad)}</span> : null}
                      </>
                    )}
                  </p>
                  {estado ? <EstadoDato estado={estado} className="mt-2 text-xs" /> : null}
                  {estado?.significado ? <p className="mt-1 text-xs text-texto-2">{estado.significado}</p> : null}
                  <p className="numero mt-auto pt-2 text-xs text-texto-2">
                    {bat ? `${Number(l.valor).toFixed(2)} V · ` : ""}
                    {formatearFechaHora(l.ts_nodo)}
                    {l.sync === 0 ? <span className="font-medium text-aviso"> · ⚠ hora sin sincronizar</span> : null}
                  </p>
                </section>
              );
            })}
          </div>

          <h3 className="mt-6 mb-2 titulo-seccion">
            Gráficas <span className="text-sm font-normal text-texto-2">· {frase}, hora del nodo en hora de Monterrey</span>
          </h3>
          <div className="grid gap-4 lg:grid-cols-2">
            {p.datos.graficas.map((g) => (
              <section key={g.variable} className="tarjeta p-4">
                <h4 className="mb-2 titulo-kpi">
                  {nombreVariable(g.variable)}
                  {g.unidad && !esBinaria(g.variable) ? ` (${g.unidad})` : esBinaria(g.variable) ? " (Abierta/Cerrada)" : null}
                </h4>
                {g.puntos.length ? (
                  <>
                    <GraficaVariable variable={g.variable} unidad={g.unidad} puntos={g.puntos}
                      desde={p.datos.rango.desde} hasta={p.datos.rango.hasta} color={c.serie(nodoId)} />
                    {g.cortada ? (
                      <Nota>Se muestran las primeras {LIMITE} lecturas del rango; elige un rango más corto para ver las más recientes.</Nota>
                    ) : null}
                  </>
                ) : (
                  <div className="flex h-40 flex-col items-center justify-center text-center text-sm">
                    <p className="font-medium text-texto">Sin lecturas en {frase}.</p>
                    <p className="mt-1 text-texto-2">
                      La última es del {formatearFechaHora(p.datos.lecturas.find((l) => l.variable === g.variable)?.ts_nodo)}.
                    </p>
                  </div>
                )}
              </section>
            ))}
          </div>
        </>
      ) : null}
    </>
  );
}

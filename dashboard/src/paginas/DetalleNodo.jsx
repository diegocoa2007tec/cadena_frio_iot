import { Link, useParams } from "react-router-dom";
import { mediciones, nodosEstado, nodosUltima } from "../api/cliente.js";
import { AvisoError, Cargando, EstadoVacio, SelectorRango } from "../componentes/comunes.jsx";
import GraficaVariable from "../componentes/GraficaVariable.jsx";
import { useApi } from "../contexto/ApiContexto.jsx";
import { usePeticion } from "../hooks/usePeticion.js";
import { usePreferencia } from "../hooks/usePreferencia.js";
import { coloresGrafica } from "../hooks/useTema.js";
import {
  ORDEN_VARIABLES, esBinaria, estadoNodo, formatearValor, fueraDeRango, nombreVariable,
} from "../utils/nodos.js";
import { puntosMediciones } from "../utils/series.js";
import { RANGOS, formatearFechaHora, haceCuanto, rangoDesde } from "../utils/tiempo.js";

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
        nodo, lecturas, rango: r,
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
    return <EstadoVacio titulo={`"${id}" no es un número de nodo válido.`}><Link to="/">Volver al resumen</Link></EstadoVacio>;
  }

  const c = coloresGrafica(tema);
  const nodo = p.datos?.nodo;
  const est = nodo ? estadoNodo(nodo) : null;
  const frase = RANGOS.find((r) => r.id === rangoValido).frase;

  return (
    <>
      <p className="migas"><Link to="/">Resumen</Link> / Nodo {nodoId}</p>
      <div className="pagina-cabeza">
        <div>
          <h1>{nodo?.nombre ?? `Nodo ${nodoId}`}</h1>
          <p className="pagina-sub">
            Nodo {nodoId}
            {est ? <> · <span className={`insignia insignia-${est.clave}`}>{est.texto}</span></> : null}
            {nodo?.ultimo_mensaje ? ` · último mensaje ${haceCuanto(nodo.segundos_desde)}` : ""}
          </p>
        </div>
        <div className="refresco">
          <SelectorRango rangos={RANGOS_DETALLE} valor={rangoValido} onCambiar={setRango} />
          <button type="button" onClick={p.recargar} disabled={p.cargando}>Actualizar</button>
        </div>
      </div>

      {est?.sinComunicacion ? (
        <div className="aviso aviso-alerta">
          ⚠ El nodo 5 reportó que perdió comunicación con este nodo
          ({formatearFechaHora(nodo.sin_comunicacion.ts)}).
        </div>
      ) : null}

      <AvisoError error={p.error} onReintentar={p.recargar} />
      {!p.datos && !p.error ? <Cargando /> : null}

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
          <h2 className="subtitulo">Últimos valores</h2>
          <div className="rejilla-datos">
            {ordenar(p.datos.lecturas.map((l) => l.variable)).map((v) => {
              const l = p.datos.lecturas.find((x) => x.variable === v);
              const fuera = v === "temp" && fueraDeRango(l.valor);
              return (
                <section key={v} className={`tarjeta dato ${fuera ? "tono-alerta" : ""}`}>
                  <h3>{nombreVariable(v)}</h3>
                  <p className={`dato-valor ${fuera ? "fuera-rango" : ""}`}>{formatearValor(v, l.valor, l.unidad)}</p>
                  <p className="dato-detalle">{formatearFechaHora(l.ts_nodo)}{l.sync === 0 ? " · hora sin sincronizar" : ""}</p>
                </section>
              );
            })}
          </div>

          <h2 className="subtitulo">Gráficas ({frase})</h2>
          <div className="rejilla-graficas">
            {p.datos.graficas.map((g) => (
              <section key={g.variable} className="tarjeta">
                <h3>{nombreVariable(g.variable)}{g.unidad && !esBinaria(g.variable) ? ` (${g.unidad})` : ""}</h3>
                {g.puntos.length ? (
                  <>
                    <GraficaVariable variable={g.variable} unidad={g.unidad} puntos={g.puntos}
                      desde={p.datos.rango.desde} hasta={p.datos.rango.hasta} color={c.serie(nodoId)} />
                    {g.cortada ? (
                      <p className="nota">Se muestran las primeras {LIMITE} lecturas del rango; elige un rango más corto para ver las más recientes.</p>
                    ) : null}
                  </>
                ) : (
                  <EstadoVacio titulo={`Sin lecturas en ${frase}.`}>
                    La última es del {formatearFechaHora(p.datos.lecturas.find((l) => l.variable === g.variable)?.ts_nodo)}.
                  </EstadoVacio>
                )}
              </section>
            ))}
          </div>
        </>
      ) : null}
    </>
  );
}

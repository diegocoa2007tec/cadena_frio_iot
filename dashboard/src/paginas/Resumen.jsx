import { Link } from "react-router-dom";
import { alarmas, nodosEstado, resumen, series } from "../api/cliente.js";
import {
  AvisoError, CabezaPagina, Cargando, ControlRefresco, EsqueletoGrafica, EsqueletoKpi, EsqueletoTabla, EstadoVacio,
  Esqueleto, TarjetaDato, Veredicto, textoActualizado,
} from "../componentes/comunes.jsx";
import GraficaTemperatura from "../componentes/GraficaTemperatura.jsx";
import TablaNodos from "../componentes/TablaNodos.jsx";
import { useApi } from "../contexto/ApiContexto.jsx";
import { usePeticion } from "../hooks/usePeticion.js";
import { usePreferencia } from "../hooks/usePreferencia.js";
import { textoTipoAlarma } from "../utils/nodos.js";
import { compararAlarmas, nodosSinReportar, temperaturaAhora, veredicto } from "../utils/resumen.js";
import { formatearFechaHora, rangoDesde } from "../utils/tiempo.js";

const REFRESCO_MS = 15000;
const LIMITE_ALARMAS = 500;     // máximo de /api/alarmas
const HORA_MS = 3600 * 1000;

const lista = (ids) => ids.map((id) => `Nodo ${id}`).join(", ");

export default function Resumen() {
  const { direccion } = useApi();
  const [pausado, setPausado] = usePreferencia("thermaguard.pausa_resumen", false);
  const refresco = { intervaloMs: REFRESCO_MS, pausado };

  // 1. KPIs, veredicto y tabla de nodos (las mismas llamadas de antes)
  const p = usePeticion(
    async (signal) => {
      const [r, e] = await Promise.all([resumen(direccion, { signal }), nodosEstado(direccion, { signal })]);
      return { resumen: r, nodos: e.nodos ?? [], enLineaSeg: e.en_linea_seg };
    },
    [direccion], refresco,
  );
  // 2. Tendencia de las últimas 6 h (la misma llamada de la pantalla Gráfica)
  const g = usePeticion(
    (signal) => {
      const r = rangoDesde("6h");
      return series(direccion, { variable: "temp", intervalo: r.intervalo, desde: r.desde, hasta: r.hasta }, { signal });
    },
    [direccion], refresco,
  );
  // 3. Alarmas de 48 h, para comparar las últimas 24 h contra las 24 h anteriores
  const a = usePeticion(
    (signal) => alarmas(direccion, {
      desde: new Date(Date.now() - 48 * HORA_MS).toISOString(), limite: LIMITE_ALARMAS,
    }, { signal }),
    [direccion], refresco,
  );

  const recargarTodo = () => {
    p.recargar();
    g.recargar();
    a.recargar();
  };
  const cargando = p.cargando || g.cargando || a.cargando;
  const r = p.datos?.resumen;
  const v = p.datos ? veredicto({ ultimaTemp: r.ultima_temp, nodos: p.datos.nodos }) : null;

  return (
    <>
      <CabezaPagina sub={
        r ? `${textoActualizado(p.actualizado)} · ventana de 24 h desde ${formatearFechaHora(r.desde_24h)} · envío ${r.envio}`
          : textoActualizado(p.actualizado, p.cargando)
      }>
        <ControlRefresco pausado={pausado} onPausar={setPausado} cargando={cargando} onActualizar={recargarTodo} />
      </CabezaPagina>

      {p.error ? <AvisoError error={p.error} onReintentar={p.recargar} /> : null}

      {/* Veredicto */}
      {v ? <Veredicto nivel={v.nivel} titulo={v.texto} partes={v.partes} /> : !p.error ? <Cargando><Esqueleto className="mb-4 h-12 w-full rounded-xl" /></Cargando> : null}

      {/* KPIs */}
      <div className="grid grid-cols-12 gap-4">
        {p.datos ? <Kpis datos={p.datos} alarmas48h={a} /> : !p.error ? (
          Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="col-span-12 sm:col-span-6 xl:col-span-3"><Cargando><EsqueletoKpi /></Cargando></div>
          ))
        ) : null}
      </div>

      {/* Tendencia y estado por nodo */}
      <div className="mt-4 grid grid-cols-12 gap-4">
        <section className="tarjeta col-span-12 p-4 xl:col-span-7" aria-labelledby="titulo-tendencia">
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="titulo-tendencia" className="titulo-seccion">
              Temperatura por nodo (°C) <span className="text-sm font-normal text-texto-2">· promedio por minuto, últimas 6 h</span>
            </h2>
            <Link to="/grafica" className="text-xs font-medium text-acento hover:underline">Más rangos</Link>
          </div>
          {g.datos ? (
            g.datos.series?.length
              ? <GraficaTemperatura datos={g.datos} alto={240} />
              : (
                <div className="h-[268px]">
                  <EstadoVacio compacto titulo="Todavía no hay lecturas de temperatura en las últimas 6 horas.">
                    Aparecerán en cuanto los nodos 1 a 4 manden telemetría.
                  </EstadoVacio>
                </div>
              )
          ) : g.error ? (
            <AvisoError compacto error={g.error} onReintentar={g.recargar} />
          ) : <EsqueletoGrafica alto={268} />}
        </section>

        <section className="col-span-12 xl:col-span-5" aria-labelledby="titulo-nodos">
          <div className="mb-2 flex items-baseline justify-between gap-2 px-1">
            <h2 id="titulo-nodos" className="titulo-seccion">Estado por nodo</h2>
            <span className="text-xs text-texto-2">Elige un nodo para ver su detalle</span>
          </div>
          {p.datos ? (
            p.datos.nodos.every((n) => n.ultimo_mensaje == null) ? (
              <EstadoVacio titulo="Ningún nodo ha mandado datos todavía.">
                El envío activo es {r.envio}. Aparecerán aquí en cuanto llegue el primer mensaje.
              </EstadoVacio>
            ) : <TablaNodos nodos={p.datos.nodos} temps={new Map((r.ultima_temp ?? []).map((t) => [t.nodo_id, t]))} />
          ) : !p.error ? <EsqueletoTabla filas={5} columnas={4} /> : null}
        </section>
      </div>
    </>
  );
}

function Kpis({ datos, alarmas48h }) {
  const r = datos.resumen;
  const temp = temperaturaAhora(r.ultima_temp);
  const faltan = nodosSinReportar(datos.nodos);
  const sinCom = datos.nodos.filter((n) => n.sin_comunicacion?.activa).map((n) => n.nodo_id);
  const fuera = r.temp_fuera_rango_24h ?? { total: 0, por_nodo: [] };
  const al = r.alarmas_24h ?? { total: 0, por_tipo: {} };
  const tipos = Object.entries(al.por_tipo ?? {}).sort((x, y) => y[1] - x[1]);
  const comp = alarmas48h.datos
    ? compararAlarmas(alarmas48h.datos.alarmas, r.desde_24h, al.total, LIMITE_ALARMAS) : null;

  let estadoAlarmas;
  if (al.total === 0) estadoAlarmas = { nivel: "bien", texto: "Sin alarmas en 24 h" };
  else if (!comp) {
    estadoAlarmas = { nivel: "aviso", texto: alarmas48h.error ? "Comparación no disponible" : "Comparando con las 24 h previas…" };
  } else if (!comp.completa) {
    estadoAlarmas = { nivel: "aviso", texto: `Comparación no disponible (más de ${LIMITE_ALARMAS} alarmas)` };
  } else if (comp.diferencia > 0) {
    estadoAlarmas = { nivel: "aviso", texto: `▲ ${comp.diferencia} más que las 24 h previas (${comp.previas})` };
  } else if (comp.diferencia < 0) {
    estadoAlarmas = { nivel: "bien", texto: `▼ ${-comp.diferencia} menos que las 24 h previas (${comp.previas})` };
  } else {
    estadoAlarmas = { nivel: "aviso", texto: `Igual que las 24 h previas (${comp.previas})` };
  }

  const celda = "col-span-12 sm:col-span-6 xl:col-span-3";
  return (
    <>
      <div className={celda}>
        <TarjetaDato
          titulo="Temperatura ahora"
          valor={temp.total ? `${temp.dentro} de ${temp.total}` : "—"}
          unidad={temp.total ? "nodos en 2–8 °C" : null}
          estado={!temp.total ? { nivel: "aviso", texto: "Sin lecturas de temperatura" }
            : temp.fuera.length
              ? { nivel: "alerta", texto: `${lista(temp.fuera.map((t) => t.nodo_id))} fuera de rango` }
              : { nivel: "bien", texto: "Todos dentro del rango" }}
          comparacion={temp.total
            ? `mín ${temp.min.valor.toFixed(1)} °C (Nodo ${temp.min.nodo_id}) · máx ${temp.max.valor.toFixed(1)} °C (Nodo ${temp.max.nodo_id})`
            : null}
        />
      </div>
      <div className={celda}>
        <TarjetaDato
          titulo="Nodos reportando"
          valor={`${r.nodos_en_linea} de ${r.nodos_total}`}
          estado={faltan.length
            ? { nivel: sinCom.length ? "alerta" : "aviso", texto: `Sin reportar: ${lista(faltan)}` }
            : { nivel: "bien", texto: "Todos reportando" }}
          comparacion={`Meta ${r.nodos_total} de ${r.nodos_total} · mensaje en los últimos ${datos.enLineaSeg ?? 120} s`}
        />
      </div>
      <div className={celda}>
        <TarjetaDato
          titulo="Lecturas fuera de 2–8 °C · 24 h"
          valor={fuera.total}
          estado={fuera.total > 0 ? { nivel: "alerta", texto: "Sobre la meta de 0" } : { nivel: "bien", texto: "En la meta de 0" }}
          comparacion={fuera.por_nodo?.length
            ? [...fuera.por_nodo].sort((x, y) => y.n - x.n).map((x) => `Nodo ${x.nodo_id}: ${x.n}`).join(" · ")
            : "Ningún nodo salió del rango"}
        />
      </div>
      <div className={celda}>
        <TarjetaDato
          titulo="Alarmas · 24 h"
          valor={al.total}
          estado={estadoAlarmas}
          comparacion={tipos.length
            ? tipos.map(([t, n]) => `${n} ${textoTipoAlarma(t).toLowerCase()}`).join(" · ") : "Ningún tipo"}
        />
      </div>
    </>
  );
}

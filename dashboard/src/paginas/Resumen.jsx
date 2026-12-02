import { useState } from "react";
import { alarmas, estados, nodosEstado, nodosUltima, resumen } from "../api/cliente.js";
import CarruselGraficas from "../componentes/CarruselGraficas.jsx";
import {
  AvisoError, CabezaPagina, Cargando, ControlRefresco, EsqueletoKpi, EsqueletoTabla, EstadoVacio,
  Esqueleto, TarjetaDato, Veredicto, textoActualizado,
} from "../componentes/comunes.jsx";
import TablaNodos from "../componentes/TablaNodos.jsx";
import { useApi } from "../contexto/ApiContexto.jsx";
import { usePeticion } from "../hooks/usePeticion.js";
import { usePreferencia } from "../hooks/usePreferencia.js";
import { ultimaActivacion } from "../utils/lecturas.js";
import { etiquetaNodo, textoTipoAlarma } from "../utils/nodos.js";
import { RANGO_TEMP } from "../utils/umbrales.js";
import { compararAlarmas, nodosReportando, temperaturaCaja, veredicto } from "../utils/resumen.js";
import { formatearFechaHora, formatearHora } from "../utils/tiempo.js";

const REFRESCO_MS = 15000;
const LIMITE_ALARMAS = 500;     // máximo de /api/alarmas
const HORA_MS = 3600 * 1000;
const NODO_ACTUADORES = 5;
const LIMITE_ESTADOS = 200;     // estados del nodo 5 en los que se busca la última activación

export default function Resumen() {
  const { direccion } = useApi();
  const [pausado, setPausado] = usePreferencia("thermaguard.pausa_resumen", false);
  const refresco = { intervaloMs: REFRESCO_MS, pausado };

  // 1. KPIs, veredicto y tabla de nodos
  const p = usePeticion(
    async (signal) => {
      const [r, e, u] = await Promise.all([
        resumen(direccion, { signal }), nodosEstado(direccion, { signal }), nodosUltima(direccion, { signal }),
      ]);
      return { resumen: r, nodos: e.nodos ?? [], enLineaSeg: e.en_linea_seg, lecturas: u.lecturas ?? [] };
    },
    [direccion], refresco,
  );
  // 2. Última activación del buzzer (nodo 5), para la columna Lectura
  const act = usePeticion(
    (signal) => estados(direccion, { nodoId: NODO_ACTUADORES, limite: LIMITE_ESTADOS }, { signal }),
    [direccion], refresco,
  );
  // El carrusel pide sus propias series; este contador lo hace recargar con "Actualizar"
  const [recargaGraficas, setRecargaGraficas] = useState(0);
  // 3. Alarmas de 48 h, para comparar las últimas 24 h contra las 24 h anteriores
  const a = usePeticion(
    (signal) => alarmas(direccion, {
      desde: new Date(Date.now() - 48 * HORA_MS).toISOString(), limite: LIMITE_ALARMAS,
    }, { signal }),
    [direccion], refresco,
  );

  const recargarTodo = () => {
    p.recargar();
    act.recargar();
    a.recargar();
    setRecargaGraficas((n) => n + 1);
  };
  const cargando = p.cargando || act.cargando || a.cargando;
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

      {/* Gráficas y estado por nodo */}
      <div className="mt-4 grid grid-cols-12 gap-4">
        <div className="col-span-12 min-w-0 xl:col-span-6">
          <CarruselGraficas prefijo="thermaguard.carrusel_resumen" alto={240} refresco={refresco} recarga={recargaGraficas} />
        </div>

        <section className="col-span-12 min-w-0 xl:col-span-6" aria-labelledby="titulo-nodos">
          <div className="mb-2 flex items-baseline justify-between gap-2 px-1">
            <h2 id="titulo-nodos" className="titulo-seccion">Estado por nodo</h2>
            <span className="text-xs text-texto-2">Elige un nodo para ver su detalle</span>
          </div>
          {p.datos ? (
            p.datos.nodos.every((n) => n.ultimo_mensaje == null) ? (
              <EstadoVacio titulo="Ningún nodo ha mandado datos todavía.">
                El envío activo es {r.envio}. Aparecerán aquí en cuanto llegue el primer mensaje.
              </EstadoVacio>
            ) : (
              <TablaNodos nodos={p.datos.nodos} lecturas={p.datos.lecturas}
                activacion={act.datos ? ultimaActivacion(act.datos.estados) : undefined} />
            )
          ) : !p.error ? <EsqueletoTabla filas={5} columnas={4} /> : null}
        </section>
      </div>
    </>
  );
}

function Kpis({ datos, alarmas48h }) {
  const r = datos.resumen;
  const caja = temperaturaCaja(r.ultima_temp, datos.nodos);
  const reporte = nodosReportando(datos.nodos);
  const sinCom = datos.nodos.some((n) => n.sin_comunicacion?.activa);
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
          valor={caja ? caja.valor.toFixed(1) : "—"}
          unidad={caja ? "°C" : null}
          estado={!caja ? { nivel: "aviso", texto: "Sin lecturas de temperatura" }
            : caja.fuera
              ? { nivel: "alerta", texto: `Fuera de rango (${RANGO_TEMP})` }
              : { nivel: "bien", texto: `En rango (${RANGO_TEMP})` }}
          comparacion={caja
            ? `${etiquetaNodo(caja.nodo_id)}${caja.despierto ? "" : " (fuera de línea)"} · ${formatearHora(caja.ts_nodo)}`
            : null}
        />
      </div>
      <div className={celda}>
        <TarjetaDato
          titulo="Nodos reportando"
          valor={`${reporte.reportando} de ${reporte.meta}`}
          estado={reporte.faltan.length
            ? { nivel: sinCom ? "alerta" : "aviso", texto: `Sin reportar: ${reporte.faltan.join(", ")}` }
            : { nivel: "bien", texto: "Todos reportando" }}
          comparacion={`Meta ${reporte.meta} de ${reporte.meta} · sin contar el nodo dormido`}
        />
      </div>
      <div className={celda}>
        <TarjetaDato
          titulo={`Lecturas fuera de ${RANGO_TEMP} · 24 h`}
          valor={fuera.total}
          estado={fuera.total > 0 ? { nivel: "alerta", texto: "Sobre la meta de 0" } : { nivel: "bien", texto: "En la meta de 0" }}
          comparacion={fuera.por_nodo?.length
            ? [...fuera.por_nodo].sort((x, y) => y.n - x.n).map((x) => `${etiquetaNodo(x.nodo_id)}: ${x.n}`).join(" · ")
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

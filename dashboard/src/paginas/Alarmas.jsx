import { useState } from "react";
import { alarmas } from "../api/cliente.js";
import {
  AvisoError, CabezaPagina, ChipNodo, ControlRefresco, EsqueletoTabla, EstadoVacio, EtiquetaAlarma, FiltrosActivos,
  Nota, Tabla, textoActualizado,
} from "../componentes/comunes.jsx";
import { useApi } from "../contexto/ApiContexto.jsx";
import { usePeticion } from "../hooks/usePeticion.js";
import { usePreferencia } from "../hooks/usePreferencia.js";
import { NODOS, TIPOS_ALARMA, filtrarPorNodo, formatearMedidaAlarma, textoAbierta, textoTipoAlarma } from "../utils/nodos.js";
import { formatearFechaHora } from "../utils/tiempo.js";

const REFRESCO_MS = 15000;
const LIMITE = 500; // máximo de /api/alarmas
const VENTANAS = [
  { id: "24h", texto: "Últimas 24 h", ms: 24 * 3600 * 1000 },
  { id: "7d", texto: "Últimos 7 días", ms: 7 * 24 * 3600 * 1000 },
  { id: "todo", texto: "Todas", ms: null },
];
const VENTANA_INICIAL = "24h";

const COLUMNAS = [
  { texto: "Hora" }, { texto: "Tipo" }, { texto: "Publicó" }, { texto: "Nodo afectado" },
  { texto: "Detalle" }, { texto: "Valor", num: true }, { texto: "Umbral", num: true },
];

/** Solo lo que no es un número (los números van en Valor y Umbral). */
function detalle(a) {
  if (a.tipo === "sin_comunicacion") return a.nodo_afectado == null ? "Nodo perdido" : `Nodo ${a.nodo_afectado} sin comunicación`;
  if (a.tipo === "apertura") return a.valor == null ? "" : `Puerta ${textoAbierta(a.valor).toLowerCase()}`;
  return "";
}

export default function Alarmas() {
  const { direccion } = useApi();
  const [pausado, setPausado] = usePreferencia("thermaguard.pausa_alarmas", false);
  const [tipo, setTipo] = useState("");
  const [nodo, setNodo] = useState("");
  const [ventana, setVentana] = useState(VENTANA_INICIAL);

  const p = usePeticion(
    async (signal) => {
      const v = VENTANAS.find((x) => x.id === ventana);
      const desde = v.ms ? new Date(Date.now() - v.ms).toISOString() : undefined;
      return alarmas(direccion, { desde, tipo: tipo || undefined, limite: LIMITE }, { signal });
    },
    [direccion, tipo, ventana],
    { intervaloMs: REFRESCO_MS, pausado },
  );

  const lista = p.datos ? filtrarPorNodo(p.datos.alarmas ?? [], nodo) : [];
  const conf = VENTANAS.find((x) => x.id === ventana);
  const hayFiltros = Boolean(tipo || nodo || ventana !== VENTANA_INICIAL);
  const limpiar = () => {
    setTipo("");
    setNodo("");
    setVentana(VENTANA_INICIAL);
  };
  const quitar = (clave) => ({ tipo: () => setTipo(""), nodo: () => setNodo(""), ventana: () => setVentana(VENTANA_INICIAL) })[clave]();

  return (
    <>
      <CabezaPagina sub={`${textoActualizado(p.actualizado, p.cargando)} · ${conf.texto.toLowerCase()} · hora de Monterrey · de la más reciente a la más vieja`}>
        <ControlRefresco pausado={pausado} onPausar={setPausado} cargando={p.cargando} onActualizar={p.recargar} />
      </CabezaPagina>

      <form className="mb-2 flex flex-wrap items-end gap-4" onSubmit={(e) => e.preventDefault()} aria-label="Filtros de alarmas">
        <label className="w-full sm:w-48">
          <span className="etiqueta-campo">Tipo</span>
          <select className="campo" value={tipo} onChange={(e) => setTipo(e.target.value)}>
            <option value="">Todos</option>
            {Object.entries(TIPOS_ALARMA).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
          </select>
        </label>
        <label className="w-[calc(50%-0.5rem)] sm:w-52">
          <span className="etiqueta-campo">Nodo (publicó o afectado)</span>
          <select className="campo" value={nodo} onChange={(e) => setNodo(e.target.value)}>
            <option value="">Todos</option>
            {NODOS.map((n) => <option key={n} value={n}>Nodo {n}</option>)}
          </select>
        </label>
        <label className="w-[calc(50%-0.5rem)] sm:w-44">
          <span className="etiqueta-campo">Periodo</span>
          <select className="campo" value={ventana} onChange={(e) => setVentana(e.target.value)}>
            {VENTANAS.map((v) => <option key={v.id} value={v.id}>{v.texto}</option>)}
          </select>
        </label>
      </form>
      <div className="min-h-9 pt-2">
        <FiltrosActivos onLimpiar={limpiar} onQuitar={quitar} filtros={[
          { clave: "tipo", activo: Boolean(tipo), texto: `Tipo: ${textoTipoAlarma(tipo)}` },
          { clave: "nodo", activo: Boolean(nodo), texto: `Nodo ${nodo}` },
          { clave: "ventana", activo: ventana !== VENTANA_INICIAL, texto: `Periodo: ${conf.texto}` },
        ]} />
      </div>

      {p.error ? <AvisoError error={p.error} onReintentar={p.recargar} /> : null}
      {!p.datos && !p.error ? <EsqueletoTabla filas={10} columnas={6} /> : null}

      {p.datos && !lista.length ? (
        hayFiltros ? (
          <EstadoVacio tipo="sin_resultados" onLimpiar={limpiar} titulo="Ninguna alarma coincide con estos filtros.">
            No hay alarmas de este tipo, nodo o periodo. Limpia los filtros para ver las de las últimas 24 h.
          </EstadoVacio>
        ) : (
          <EstadoVacio titulo={`No hay alarmas en ${conf.id === "todo" ? "el envío activo" : conf.texto.toLowerCase()}.`}>
            Las alarmas llegan cuando un nodo detecta temperatura fuera de rango, apertura, impacto, orientación,
            batería baja o pérdida de comunicación.
          </EstadoVacio>
        )
      ) : null}

      {lista.length ? (
        <>
          <Tabla columnas={COLUMNAS} etiqueta="Alarmas">
            {lista.map((a) => (
              <tr key={`${a.nodo_id}-${a.aseq}`} className="transition-colors hover:bg-superficie-2">
                <td className="numero whitespace-nowrap px-4 py-2 text-texto" title={`Recibida: ${formatearFechaHora(a.ts_recepcion)}`}>
                  {formatearFechaHora(a.ts_nodo ?? a.ts_recepcion)}
                  {a.sync === 0 ? <span className="block text-xs font-medium text-aviso">⚠ hora del nodo sin sincronizar</span> : null}
                  {a.ts_nodo == null ? <span className="block text-xs text-texto-2">hora de recepción</span> : null}
                </td>
                <td className="px-4 py-2"><EtiquetaAlarma tipo={a.tipo} /></td>
                <td className="whitespace-nowrap px-4 py-2"><ChipNodo nodoId={a.nodo_id} /></td>
                <td className="whitespace-nowrap px-4 py-2">
                  {a.nodo_afectado == null ? <span className="text-texto-2">—</span> : <ChipNodo nodoId={a.nodo_afectado} />}
                </td>
                <td className="px-4 py-2 text-texto-2">{detalle(a)}</td>
                <td className="numero whitespace-nowrap px-4 py-2 text-right text-texto">{formatearMedidaAlarma(a.tipo, "valor", a.valor)}</td>
                <td className="numero whitespace-nowrap px-4 py-2 text-right text-texto-2">{formatearMedidaAlarma(a.tipo, "umbral", a.umbral)}</td>
              </tr>
            ))}
          </Tabla>
          <Nota>
            {lista.length} alarma{lista.length === 1 ? "" : "s"}.
            {p.datos.total >= LIMITE ? ` La API regresa como máximo las ${LIMITE} más recientes; acorta el periodo si buscas algo más viejo.` : ""}
          </Nota>
        </>
      ) : null}
    </>
  );
}

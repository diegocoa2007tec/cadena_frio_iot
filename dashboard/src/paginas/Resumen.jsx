import { nodosEstado, resumen } from "../api/cliente.js";
import { AvisoError, Cargando, ControlRefresco, EstadoVacio, TarjetaDato } from "../componentes/comunes.jsx";
import TarjetaNodo from "../componentes/TarjetaNodo.jsx";
import { useApi } from "../contexto/ApiContexto.jsx";
import { usePeticion } from "../hooks/usePeticion.js";
import { usePreferencia } from "../hooks/usePreferencia.js";
import { formatearValor, fueraDeRango, textoTipoAlarma } from "../utils/nodos.js";
import { formatearHora } from "../utils/tiempo.js";

const REFRESCO_MS = 15000;

export default function Resumen() {
  const { direccion } = useApi();
  const [pausado, setPausado] = usePreferencia("thermaguard.pausa_resumen", false);
  const p = usePeticion(
    async (signal) => {
      const [r, e] = await Promise.all([resumen(direccion, { signal }), nodosEstado(direccion, { signal })]);
      return { resumen: r, nodos: e.nodos ?? [] };
    },
    [direccion],
    { intervaloMs: REFRESCO_MS, pausado },
  );

  const control = (
    <ControlRefresco pausado={pausado} onPausar={setPausado} actualizado={p.actualizado}
      cargando={p.cargando} onActualizar={p.recargar} />
  );

  if (!p.datos) {
    return (
      <>
        <Titulo envio={null}>{control}</Titulo>
        {p.error ? <AvisoError error={p.error} onReintentar={p.recargar} /> : <Cargando />}
      </>
    );
  }

  const { resumen: r, nodos } = p.datos;
  const temps = new Map((r.ultima_temp ?? []).map((t) => [t.nodo_id, t]));
  const fuera = r.temp_fuera_rango_24h ?? { total: 0, por_nodo: [] };
  const alarmas = r.alarmas_24h ?? { total: 0, por_tipo: {} };
  const tipos = Object.entries(alarmas.por_tipo ?? {}).sort((a, b) => b[1] - a[1]);
  const sinDatos = nodos.every((n) => n.ultimo_mensaje == null);

  return (
    <>
      <Titulo envio={r.envio}>{control}</Titulo>
      <AvisoError error={p.error} onReintentar={p.recargar} />

      <div className="rejilla-datos">
        <TarjetaDato
          titulo="Nodos en línea"
          valor={`${r.nodos_en_linea} de ${r.nodos_total}`}
          tono={r.nodos_en_linea < r.nodos_total ? "aviso" : "bien"}
        >
          {r.nodos_en_linea < r.nodos_total ? "Revisa las tarjetas de abajo." : "Todos reportando."}
        </TarjetaDato>

        <TarjetaDato
          titulo="Lecturas fuera de 2–8 °C (24 h)"
          valor={fuera.total}
          tono={fuera.total > 0 ? "alerta" : "bien"}
        >
          {fuera.por_nodo?.length ? (
            <ul className="lista-corta">
              {fuera.por_nodo.map((x) => <li key={x.nodo_id}>{x.nombre || `Nodo ${x.nodo_id}`}: {x.n}</li>)}
            </ul>
          ) : "Ninguna lectura fuera de rango."}
        </TarjetaDato>

        <TarjetaDato titulo="Alarmas (24 h)" valor={alarmas.total} tono={alarmas.total > 0 ? "aviso" : "bien"}>
          {tipos.length ? (
            <ul className="lista-corta">
              {tipos.map(([tipo, n]) => <li key={tipo}>{textoTipoAlarma(tipo)}: {n}</li>)}
            </ul>
          ) : "Sin alarmas en las últimas 24 horas."}
        </TarjetaDato>

        <TarjetaDato titulo="Última temperatura" valor={temps.size ? "" : "—"}>
          {temps.size ? (
            <ul className="lista-corta">
              {[...temps.values()].map((t) => (
                <li key={t.nodo_id}>
                  {t.nombre || `Nodo ${t.nodo_id}`}:{" "}
                  <strong className={fueraDeRango(t.valor) ? "fuera-rango" : ""}>
                    {formatearValor("temp", t.valor)}
                  </strong>{" "}
                  <small>{formatearHora(t.ts_nodo)}</small>
                </li>
              ))}
            </ul>
          ) : "Ningún nodo ha mandado temperatura todavía."}
        </TarjetaDato>
      </div>

      <h2 className="subtitulo">Nodos</h2>
      {sinDatos ? (
        <EstadoVacio titulo="Ningún nodo ha mandado datos todavía.">
          El envío activo es {r.envio}. En cuanto llegue la primera lectura aparecerá aquí.
        </EstadoVacio>
      ) : null}
      <div className="rejilla-nodos">
        {nodos.map((n) => <TarjetaNodo key={n.nodo_id} nodo={n} temp={temps.get(n.nodo_id)} />)}
      </div>
    </>
  );
}

function Titulo({ envio, children }) {
  return (
    <div className="pagina-cabeza">
      <div>
        <h1>Resumen</h1>
        <p className="pagina-sub">
          Contenedor de vacunas, rango seguro de 2 a 8 °C{envio ? ` · envío ${envio}` : ""}. Horas de Monterrey.
        </p>
      </div>
      {children}
    </div>
  );
}

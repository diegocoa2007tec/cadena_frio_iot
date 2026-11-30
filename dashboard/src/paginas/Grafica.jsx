import { series } from "../api/cliente.js";
import {
  AvisoError, CabezaPagina, EsqueletoGrafica, EstadoVacio, SelectorRango, textoActualizado,
} from "../componentes/comunes.jsx";
import GraficaTemperatura from "../componentes/GraficaTemperatura.jsx";
import { useApi } from "../contexto/ApiContexto.jsx";
import { usePeticion } from "../hooks/usePeticion.js";
import { usePreferencia } from "../hooks/usePreferencia.js";
import { RANGOS, rangoDesde } from "../utils/tiempo.js";

const ALTO = 420;

export default function Grafica() {
  const { direccion } = useApi();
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

  const conf = RANGOS.find((r) => r.id === rangoValido);
  const intervalo = conf.intervalo === "hora" ? "hora" : "minuto";

  let cuerpo;
  if (p.datos) {
    cuerpo = p.datos.series?.length
      ? <GraficaTemperatura datos={p.datos} alto={ALTO} largo={rangoValido === "7d"} />
      : (
        <div style={{ height: ALTO + 28 }}>
          <EstadoVacio compacto titulo={`No hay lecturas de temperatura en ${conf.frase}.`}>
            Prueba un rango más largo o revisa en el Resumen si los nodos están reportando.
          </EstadoVacio>
        </div>
      );
  } else {
    cuerpo = p.error ? <AvisoError compacto error={p.error} onReintentar={p.recargar} /> : <EsqueletoGrafica alto={ALTO + 28} />;
  }

  return (
    <>
      <CabezaPagina sub={textoActualizado(p.actualizado, p.cargando)}>
        <button type="button" className="btn" onClick={p.recargar} disabled={p.cargando}>Actualizar</button>
      </CabezaPagina>
      {p.datos && p.error ? <AvisoError error={p.error} onReintentar={p.recargar} /> : null}

      <section className="tarjeta p-4" aria-labelledby="titulo-grafica">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 id="titulo-grafica" className="titulo-seccion">
            Temperatura por nodo (°C) <span className="text-sm font-normal text-texto-2">· promedio por {intervalo}, {conf.frase}</span>
          </h2>
          {/* Filtro de este widget: justo encima de la gráfica */}
          <SelectorRango rangos={RANGOS} valor={rangoValido} onCambiar={setRango} etiqueta="Periodo de la gráfica" />
        </div>
        {cuerpo}
      </section>
    </>
  );
}

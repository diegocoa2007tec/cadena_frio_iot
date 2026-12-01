import {
  Battery, BatteryFull, BatteryLow, BatteryMedium, BatteryWarning, BellRing, CircleAlert, CircleCheck, DoorOpen,
  RotateCw, Thermometer, TriangleAlert, WifiOff, Zap,
} from "lucide-react";
import { Link } from "react-router-dom";
import { ErrorConexion, ErrorHttp } from "../api/cliente.js";
import { useApi } from "../contexto/ApiContexto.jsx";
import { colorNodo } from "../hooks/useTema.js";
import { textoTipoAlarma } from "../utils/nodos.js";
import { formatearFechaHora } from "../utils/tiempo.js";

// Solo hay íconos donde informan un estado (bien / aviso / alerta, tipo de
// alarma, batería, conexión). Verde, ámbar y rojo siempre van con ícono y texto.

// ------------------------------------------------------------ estado (ícono + texto)

const ESTADO = {
  bien: { icono: CircleCheck, texto: "text-bien", fondo: "bg-bien-suave", borde: "border-bien/30" },
  aviso: { icono: TriangleAlert, texto: "text-aviso", fondo: "bg-aviso-suave", borde: "border-aviso/30" },
  alerta: { icono: CircleAlert, texto: "text-alerta", fondo: "bg-alerta-suave", borde: "border-alerta/30" },
};

export function IconoEstado({ nivel, className = "size-4" }) {
  const conf = ESTADO[nivel];
  if (!conf) return null;
  const Icono = conf.icono;
  return <Icono className={`${className} shrink-0 ${conf.texto}`} aria-hidden="true" />;
}

/** Texto de estado con su ícono: "✓ En meta", "⚠ 1 sin reportar". */
export function TextoEstado({ nivel, children, className = "" }) {
  const conf = ESTADO[nivel];
  return (
    <span className={`inline-flex items-center gap-1.5 font-medium ${conf?.texto ?? "text-texto-2"} ${className}`}>
      <IconoEstado nivel={nivel} className="size-3.5" />
      {children}
    </span>
  );
}

/** Estado interpretado de un dato (umbrales.js): ícono + palabra, nunca solo color. */
export function EstadoDato({ estado, className = "text-xs" }) {
  if (!estado?.nivel) return <span className={`text-texto-2 ${className}`}>{estado?.texto ?? "—"}</span>;
  return <TextoEstado nivel={estado.nivel} className={className}>{estado.texto}</TextoEstado>;
}

const ICONO_BATERIA = { alta: BatteryFull, media: BatteryMedium, baja: BatteryLow, critica: BatteryWarning };

/** Batería: ícono con nivel + "≈ 65 %"; el voltaje exacto va en el tooltip. */
export function ValorBateria({ estado, voltaje }) {
  const Icono = ICONO_BATERIA[estado?.clave] ?? Battery;
  const color = { bien: "text-bien", aviso: "text-aviso", alerta: "text-alerta" }[estado?.nivel] ?? "text-texto-2";
  return (
    <span className="numero inline-flex items-center gap-1.5 whitespace-nowrap"
      title={voltaje == null ? "Sin dato" : `${Number(voltaje).toFixed(2)} V`}>
      <Icono className={`size-4 ${color}`} aria-hidden="true" />
      {estado?.porcentaje == null ? "—" : `≈ ${estado.porcentaje} %`}
    </span>
  );
}

/** Franja que responde la pregunta principal. */
export function Veredicto({ nivel, titulo, partes }) {
  const conf = ESTADO[nivel] ?? ESTADO.aviso;
  return (
    <section className={`mb-4 flex min-h-12 items-center gap-3 rounded-xl border px-4 py-3 ${conf.fondo} ${conf.borde}`}
      role="status" aria-live="polite">
      <IconoEstado nivel={nivel} className="size-5" />
      <p className="text-sm text-texto">
        <span className={`font-semibold ${conf.texto}`}>{titulo}</span>
        {partes?.length ? <span className="text-texto"> · {partes.join(" · ")}</span> : null}
      </p>
    </section>
  );
}

// ------------------------------------------------------------ carga, vacío y error

export function Esqueleto({ className = "" }) {
  return <div className={`animate-pulse rounded-md bg-superficie-2 ${className}`} aria-hidden="true" />;
}

/** Contenedor accesible para un skeleton con la forma final del widget. */
export function Cargando({ texto = "Cargando…", children }) {
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">{texto}</span>
      {children}
    </div>
  );
}

export function EsqueletoKpi() {
  return (
    <div className="tarjeta h-[132px] p-4">
      <Esqueleto className="h-3 w-28" />
      <Esqueleto className="mt-3 h-8 w-24" />
      <Esqueleto className="mt-3 h-3 w-36" />
      <Esqueleto className="mt-2 h-3 w-24" />
    </div>
  );
}

export function EsqueletoGrafica({ alto = 300 }) {
  return (
    <Cargando>
      <div className="flex flex-col gap-2" style={{ height: alto }}>
        <Esqueleto className="h-full w-full" />
        <Esqueleto className="h-3 w-full" />
      </div>
    </Cargando>
  );
}

export function EsqueletoTabla({ filas = 8, columnas = 5 }) {
  return (
    <Cargando>
      <div className="tarjeta divide-y divide-borde">
        <div className="h-9 bg-superficie-2" />
        {Array.from({ length: filas }, (_, i) => (
          <div key={i} className="flex h-10 items-center gap-4 px-4">
            {Array.from({ length: columnas }, (_, j) => <Esqueleto key={j} className="h-3 flex-1" />)}
          </div>
        ))}
      </div>
    </Cargando>
  );
}

/**
 * Estado vacío. tipo:
 *  - "sin_datos": todavía no hay datos (explica por qué).
 *  - "sin_resultados": el filtro no tiene resultados (botón para limpiar).
 */
export function EstadoVacio({ titulo, children, tipo = "sin_datos", onLimpiar, compacto = false }) {
  return (
    <div className={`flex flex-col items-center justify-center text-center ${compacto ? "h-full min-h-32 px-4 py-6" : "tarjeta px-6 py-10"}`}>
      <p className="text-sm font-semibold text-texto">{titulo}</p>
      {children ? <div className="mt-1 max-w-md text-sm text-texto-2">{children}</div> : null}
      {tipo === "sin_resultados" && onLimpiar ? (
        <button type="button" className="btn mt-3" onClick={onLimpiar}>Limpiar filtros</button>
      ) : null}
    </div>
  );
}

/** Error de la API: mensaje corto y "Reintentar"; nunca deja la pantalla en blanco. */
export function AvisoError({ error, onReintentar, compacto = false }) {
  const { direccion } = useApi();
  if (!error) return null;
  let titulo = "No se pudieron leer los datos.";
  let texto = error.message;
  let irAConfig = false;

  if (error instanceof ErrorConexion) {
    titulo = `Sin conexión con la API (${error.direccion || direccion}).`;
    texto = "Revisa la dirección en Configuración: la URL del túnel de Cloudflare cambia cada vez que se reinicia. "
      + `Si es correcta, la API puede estar apagada o este sitio (${window.location.origin}) no está en CORS_ORIGINS.`;
    irAConfig = true;
  } else if (error instanceof ErrorHttp && error.status === 503) {
    titulo = "La API no ve la base de datos.";
    texto = error.detalle || "Reintenta en unos segundos.";
  } else if (error instanceof ErrorHttp && error.status === 422) {
    titulo = "La API rechazó la consulta.";
    texto = error.detalle || "Parámetro inválido.";
  } else if (error instanceof ErrorHttp && error.status === 404) {
    titulo = "La API no tiene esa ruta.";
    texto = "¿La dirección apunta a la API de ThermaGuard? Revísala en Configuración.";
    irAConfig = true;
  } else if (error instanceof ErrorHttp) {
    titulo = `La API respondió con un error (HTTP ${error.status}).`;
    texto = error.detalle || "Reintenta en unos segundos.";
  }

  return (
    <div className={`flex gap-3 rounded-xl border border-alerta/30 bg-alerta-suave p-4 ${compacto ? "" : "mb-4"}`} role="alert">
      <IconoEstado nivel="alerta" className="mt-0.5 size-4" />
      <div className="min-w-0">
        <p className="text-sm font-semibold text-texto">{titulo}</p>
        <p className="mt-1 text-xs text-texto-2">{texto}</p>
        {onReintentar || irAConfig ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {onReintentar ? <button type="button" className="btn" onClick={onReintentar}>Reintentar</button> : null}
            {irAConfig ? <Link className="btn" to="/configuracion">Ir a Configuración</Link> : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

// ------------------------------------------------------------ cabecera y controles

/** Fila superior de cada pantalla: periodo y última actualización a la izquierda, controles a la derecha. */
export function CabezaPagina({ sub, children }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <p className="numero min-w-0 text-xs text-texto-2">{sub}</p>
      {children ? <div className="flex flex-wrap items-center gap-2">{children}</div> : null}
    </div>
  );
}

/** "Datos al 29 nov 2026, 14:05:09" o, si una recarga falló, lo dice. */
export function textoActualizado(actualizado, cargando) {
  if (!actualizado) return cargando ? "Cargando datos…" : "Sin datos todavía";
  return `Datos al ${formatearFechaHora(actualizado)}`;
}

export function ControlRefresco({ pausado, onPausar, cargando, onActualizar, segundos = 15 }) {
  return (
    <>
      <span className="text-xs text-texto-2">{pausado ? "Refresco en pausa" : `Se actualiza cada ${segundos} s`}</span>
      <button type="button" className="btn" onClick={onActualizar} disabled={cargando}>Actualizar</button>
      <button type="button" className="btn" onClick={() => onPausar(!pausado)} aria-pressed={pausado}>
        {pausado ? "Reanudar" : "Pausar"}
      </button>
    </>
  );
}

export function SelectorRango({ rangos, valor, onCambiar, etiqueta = "Rango" }) {
  return (
    <div className="inline-flex rounded-lg border border-borde bg-superficie-2 p-0.5" role="group" aria-label={etiqueta}>
      {rangos.map((r) => {
        const activo = r.id === valor;
        return (
          <button
            key={r.id}
            type="button"
            aria-pressed={activo}
            onClick={() => onCambiar(r.id)}
            className={`h-7 rounded-md px-3 text-xs font-medium transition-colors ${
              activo ? "border border-borde bg-superficie text-texto" : "text-texto-2 hover:text-texto"}`}
          >
            {r.texto}
          </button>
        );
      })}
    </div>
  );
}

/** Filtros activos como chips, con botón para limpiarlos todos. */
export function FiltrosActivos({ filtros, onQuitar, onLimpiar }) {
  const activos = filtros.filter((f) => f.activo);
  if (!activos.length) return null;
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2" aria-label="Filtros activos">
      <span className="text-xs text-texto-2">Filtros:</span>
      {activos.map((f) => (
        <button key={f.clave} type="button" onClick={() => onQuitar(f.clave)}
          className="inline-flex h-7 items-center gap-1.5 rounded-full border border-borde bg-superficie px-3 text-xs text-texto hover:bg-superficie-2"
          aria-label={`Quitar filtro ${f.texto}`}>
          {f.texto} <span aria-hidden="true" className="text-texto-2">×</span>
        </button>
      ))}
      <button type="button" className="text-xs font-medium text-acento hover:underline" onClick={onLimpiar}>
        Limpiar filtros
      </button>
    </div>
  );
}

// ------------------------------------------------------------ indicadores

/**
 * KPI: título, cifra grande, contra qué se compara y si va bien o mal.
 * estado: { nivel: "bien" | "aviso" | "alerta", texto }.
 */
export function TarjetaDato({ titulo, valor, unidad, estado, comparacion, children }) {
  return (
    <section className="tarjeta flex h-[132px] flex-col p-4" aria-label={titulo}>
      <h2 className="titulo-kpi">{titulo}</h2>
      <p className={`cifra mt-2 ${estado?.nivel === "alerta" ? "text-alerta" : "text-texto"}`}>
        {valor}
        {unidad ? <span className="ml-1 text-sm font-medium text-texto-2">{unidad}</span> : null}
      </p>
      {estado ? <TextoEstado nivel={estado.nivel} className="mt-2 text-xs">{estado.texto}</TextoEstado> : null}
      {comparacion ? <p className="numero mt-1 truncate text-xs text-texto-2" title={typeof comparacion === "string" ? comparacion : undefined}>{comparacion}</p> : null}
      {children}
    </section>
  );
}

// ------------------------------------------------------------ etiquetas

const ESTILO_PUNTO = { en_linea: "bg-bien", modo_dormir: "bg-acento", fuera_de_linea: "bg-alerta", sin_datos: "bg-texto-3" };
const ESTILO_INSIGNIA = {
  en_linea: "text-bien",
  modo_dormir: "text-acento",
  fuera_de_linea: "text-alerta",
  sin_datos: "text-texto-2",
};

/** Estado de un nodo: punto de color + texto (nunca solo color). */
export function InsigniaEstado({ clave, texto }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium ${ESTILO_INSIGNIA[clave] ?? ESTILO_INSIGNIA.sin_datos}`}>
      <span className={`size-2 shrink-0 rounded-full ${ESTILO_PUNTO[clave] ?? "bg-texto-3"}`} aria-hidden="true" />
      {texto}
    </span>
  );
}

/** Chip con el color fijo del nodo (el mismo de las gráficas). */
export function ChipNodo({ nodoId, children }) {
  const { tema } = useApi();
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-texto">
      <span className="size-2.5 shrink-0 rounded-sm" style={{ background: colorNodo(tema, nodoId) }} aria-hidden="true" />
      {children ?? `Nodo ${nodoId}`}
    </span>
  );
}

const ALARMA = {
  temperatura: { icono: Thermometer, estilo: "bg-alerta-suave text-alerta" },
  sin_comunicacion: { icono: WifiOff, estilo: "bg-alerta-suave text-alerta" },
  apertura: { icono: DoorOpen, estilo: "bg-aviso-suave text-aviso" },
  impacto: { icono: Zap, estilo: "bg-aviso-suave text-aviso" },
  orientacion: { icono: RotateCw, estilo: "bg-aviso-suave text-aviso" },
  bateria: { icono: BatteryLow, estilo: "bg-aviso-suave text-aviso" },
};

/** Tipo de alarma: etiqueta tenue con ícono y texto. */
export function EtiquetaAlarma({ tipo }) {
  const conf = ALARMA[tipo] ?? { icono: TriangleAlert, estilo: "bg-superficie-2 text-texto-2" };
  const Icono = conf.icono;
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium ${conf.estilo}`}>
      <Icono className="size-3.5" aria-hidden="true" />
      {textoTipoAlarma(tipo)}
    </span>
  );
}

export const IconoActuador = BellRing;

// ------------------------------------------------------------ tablas

/**
 * Tabla con encabezado fijo y scroll propio (horizontal controlado en celular).
 * columnas: [{ texto, num }]: los números van a la derecha, también en el encabezado.
 */
export function Tabla({ columnas, children, alto = "max-h-[calc(100vh-16rem)]", etiqueta }) {
  return (
    <div className={`tarjeta overflow-auto ${alto}`} tabIndex={0} aria-label={etiqueta} role="region">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr>
            {columnas.map((c) => (
              <th key={c.texto} scope="col"
                className={`sticky top-0 z-10 whitespace-nowrap border-b border-borde bg-superficie-2 px-4 py-2 text-xs font-semibold text-texto-2 ${
                  c.num ? "text-right" : "text-left"}`}>
                {c.texto}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-borde">{children}</tbody>
      </table>
    </div>
  );
}

export function Nota({ children }) {
  return <p className="mt-2 text-xs text-texto-2">{children}</p>;
}

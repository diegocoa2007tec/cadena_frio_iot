// Navegación solo con texto (sin íconos decorativos). Los únicos íconos son
// controles: abrir/cerrar el menú en celular y cambiar el tema.
import { ChevronDown, Menu, Moon, Sun, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, NavLink, matchPath, useLocation } from "react-router-dom";
import { useApi } from "../contexto/ApiContexto.jsx";
import { colorNodo } from "../hooks/useTema.js";
import { NODOS, etiquetaNodo, nombreNodo } from "../utils/nodos.js";
import { RANGO_TEMP } from "../utils/umbrales.js";

const SECCIONES = [
  { to: "/", texto: "Resumen", end: true },
  { to: "/grafica", texto: "Gráfica" },
  { nodos: true, texto: "Sensores" },
  { to: "/alarmas", texto: "Alarmas" },
  { to: "/bitacora", texto: "Bitácora" },
  { to: "/configuracion", texto: "Configuración" },
];

/** Título de la sección según la ruta (va en el encabezado). */
export function tituloDeRuta(ruta) {
  const nodo = matchPath("/nodo/:id", ruta);
  if (nodo) return etiquetaNodo(Number(nodo.params.id));
  return {
    "/": "Resumen",
    "/grafica": "Gráficas",
    "/alarmas": "Alarmas",
    "/bitacora": "Bitácora de estados",
    "/configuracion": "Configuración",
  }[ruta] ?? "ThermaGuard";
}

const claseEnlace = ({ isActive }) =>
  `flex h-9 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors ${
    isActive ? "bg-acento-suave text-acento" : "text-texto-2 hover:bg-superficie-2 hover:text-texto"}`;

function Navegacion() {
  const { tema } = useApi();
  const { pathname } = useLocation();
  const enNodo = pathname.startsWith("/nodo/");
  const [abierto, setAbierto] = useState(enNodo);
  useEffect(() => {
    if (enNodo) setAbierto(true);
  }, [enNodo]);

  return (
    <nav aria-label="Secciones" className="flex flex-col gap-1">
      {SECCIONES.map((s) => {
        if (!s.nodos) {
          return (
            <NavLink key={s.to} to={s.to} end={s.end} className={claseEnlace}>
              {s.texto}
            </NavLink>
          );
        }
        return (
          <div key="nodos">
            <button
              type="button"
              onClick={() => setAbierto((v) => !v)}
              aria-expanded={abierto}
              className={`flex h-9 w-full items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors ${
                enNodo ? "text-acento" : "text-texto-2"} hover:bg-superficie-2 hover:text-texto`}
            >
              {s.texto}
              <ChevronDown className={`ml-auto size-4 transition-transform ${abierto ? "rotate-180" : ""}`} aria-hidden="true" />
            </button>
            {abierto ? (
              <div className="mt-1 ml-5 flex flex-col gap-0.5 border-l border-borde pl-3">
                {NODOS.map((n) => (
                  <NavLink
                    key={n}
                    to={`/nodo/${n}`}
                    className={({ isActive }) => `flex h-8 items-center gap-2.5 rounded-md px-2 text-sm transition-colors ${
                      isActive ? "bg-acento-suave font-medium text-acento" : "text-texto-2 hover:bg-superficie-2 hover:text-texto"}`}
                  >
                    <span className="size-2 rounded-sm" style={{ background: colorNodo(tema, n) }} aria-hidden="true" />
                    {nombreNodo(n)}
                  </NavLink>
                ))}
              </div>
            ) : null}
          </div>
        );
      })}
    </nav>
  );
}

function Marca() {
  return (
    <Link to="/" className="flex items-center px-3">
      <span className="leading-tight">
        <span className="block text-sm font-semibold text-texto">ThermaGuard</span>
        <span className="block text-xs text-texto-3">Cadena de frío · {RANGO_TEMP}</span>
      </span>
    </Link>
  );
}

function PieLateral() {
  const { direccion } = useApi();
  return (
    <div className="mt-auto border-t border-borde px-3 pt-4 text-xs text-texto-3">
      <p className="font-semibold text-texto-2">API</p>
      <p className="truncate" title={direccion}>{direccion.replace(/^https?:\/\//, "")}</p>
      <p className="mt-2">Solo lectura · hora de Monterrey</p>
    </div>
  );
}

/** Barra lateral fija en escritorio; en celular, panel que se abre con el botón de menú. */
export function BarraLateral({ abierta, onCerrar }) {
  const { pathname } = useLocation();
  const panel = useRef(null);
  useEffect(() => {
    onCerrar();
  }, [pathname, onCerrar]);
  // Menú de celular: Esc lo cierra y el foco se queda dentro mientras está abierto
  useEffect(() => {
    if (!abierta) return undefined;
    const enfocables = () => [...(panel.current?.querySelectorAll("a, button") ?? [])];
    enfocables()[0]?.focus();
    const tecla = (e) => {
      if (e.key === "Escape") onCerrar();
      if (e.key !== "Tab") return;
      const lista = enfocables();
      if (!lista.length) return;
      const primero = lista[0];
      const ultimo = lista[lista.length - 1];
      if (e.shiftKey && document.activeElement === primero) {
        e.preventDefault();
        ultimo.focus();
      } else if (!e.shiftKey && document.activeElement === ultimo) {
        e.preventDefault();
        primero.focus();
      }
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [abierta, onCerrar]);

  const contenido = (
    <div className="flex h-full flex-col gap-6 px-3 py-4">
      <Marca />
      <Navegacion />
      <PieLateral />
    </div>
  );

  return (
    <>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 border-r border-borde bg-superficie lg:block">
        {contenido}
      </aside>
      {abierta ? (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Menú">
          <div className="absolute inset-0 bg-black/40" onClick={onCerrar} aria-hidden="true" />
          <aside ref={panel} className="absolute inset-y-0 left-0 w-64 border-r border-borde bg-superficie">
            <button type="button" onClick={onCerrar} aria-label="Cerrar menú"
              className="absolute top-4 right-3 flex size-8 items-center justify-center rounded-lg text-texto-2 hover:bg-superficie-2">
              <X className="size-4" aria-hidden="true" />
            </button>
            {contenido}
          </aside>
        </div>
      ) : null}
    </>
  );
}

const PUNTO = {
  conectado: "bg-bien",
  sin_base: "bg-aviso",
  sin_conexion: "bg-alerta",
  revisando: "bg-texto-3",
};

export function IndicadorConexion() {
  const { salud, direccion } = useApi();
  const titulo = [salud.texto, salud.envio && `envío ${salud.envio}`, salud.detalle, direccion]
    .filter(Boolean).join(" · ");
  return (
    <Link to="/configuracion" title={titulo}
      className="inline-flex h-8 items-center gap-2 rounded-full border border-borde bg-superficie px-3 text-xs font-medium text-texto hover:bg-superficie-2">
      <span className={`size-2 rounded-full ${PUNTO[salud.clave] ?? PUNTO.revisando}`} aria-hidden="true" />
      <span>{salud.texto}</span>
      {salud.envio ? <span className="hidden text-texto-3 sm:inline">{salud.envio}</span> : null}
    </Link>
  );
}

export default function Encabezado({ onAbrirMenu, botonMenu }) {
  const { tema, alternarTema } = useApi();
  const { pathname } = useLocation();
  return (
    <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-borde bg-superficie px-4 sm:px-6">
      <button type="button" ref={botonMenu} onClick={onAbrirMenu} aria-label="Abrir menú"
        className="-ml-1 flex size-8 items-center justify-center rounded-lg text-texto-2 hover:bg-superficie-2 lg:hidden">
        <Menu className="size-5" aria-hidden="true" />
      </button>
      <h1 className="truncate text-base font-semibold tracking-tight text-texto">{tituloDeRuta(pathname)}</h1>
      <div className="ml-auto flex items-center gap-2">
        <IndicadorConexion />
        <button
          type="button"
          onClick={alternarTema}
          aria-label={tema === "oscuro" ? "Cambiar a modo claro" : "Cambiar a modo oscuro"}
          title={tema === "oscuro" ? "Modo claro" : "Modo oscuro"}
          className="flex size-8 items-center justify-center rounded-lg border border-borde bg-superficie text-texto-2 hover:bg-superficie-2 hover:text-texto"
        >
          {tema === "oscuro" ? <Sun className="size-4" aria-hidden="true" /> : <Moon className="size-4" aria-hidden="true" />}
        </button>
      </div>
    </header>
  );
}

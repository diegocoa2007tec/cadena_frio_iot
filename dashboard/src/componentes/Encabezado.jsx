import { Link, NavLink } from "react-router-dom";
import { useApi } from "../contexto/ApiContexto.jsx";

const ENLACES = [
  { to: "/", texto: "Resumen", end: true },
  { to: "/grafica", texto: "Gráfica" },
  { to: "/alarmas", texto: "Alarmas" },
  { to: "/bitacora", texto: "Bitácora" },
  { to: "/configuracion", texto: "Configuración" },
];

export function IndicadorConexion() {
  const { salud, direccion } = useApi();
  const titulo = [salud.texto, salud.envio && `envío ${salud.envio}`, salud.detalle, direccion]
    .filter(Boolean).join(" · ");
  return (
    <Link to="/configuracion" className={`indicador indicador-${salud.clave}`} title={titulo}>
      <span className="punto" aria-hidden="true" />
      <span>{salud.texto}</span>
      {salud.envio ? <span className="indicador-envio">{salud.envio}</span> : null}
    </Link>
  );
}

export default function Encabezado() {
  const { tema, alternarTema } = useApi();
  return (
    <header className="encabezado">
      <div className="encabezado-fila">
        <Link to="/" className="marca">
          <span className="marca-icono" aria-hidden="true">❄</span>
          <span>ThermaGuard</span>
          <span className="marca-sub">cadena de frío 2–8 °C</span>
        </Link>
        <div className="encabezado-acciones">
          <IndicadorConexion />
          <button
            type="button"
            className="boton-tema"
            onClick={alternarTema}
            aria-label={tema === "oscuro" ? "Cambiar a modo claro" : "Cambiar a modo oscuro"}
            title={tema === "oscuro" ? "Modo claro" : "Modo oscuro"}
          >
            {tema === "oscuro" ? "☀" : "☾"}
          </button>
        </div>
      </div>
      <nav className="navegacion" aria-label="Secciones">
        {ENLACES.map((e) => (
          <NavLink key={e.to} to={e.to} end={e.end}>{e.texto}</NavLink>
        ))}
      </nav>
    </header>
  );
}

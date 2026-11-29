import { Link } from "react-router-dom";
import { ErrorConexion, ErrorHttp } from "../api/cliente.js";
import { useApi } from "../contexto/ApiContexto.jsx";
import { formatearHoraSeg } from "../utils/tiempo.js";

export function Cargando({ texto = "Cargando…" }) {
  return <p className="cargando" role="status">{texto}</p>;
}

export function EstadoVacio({ titulo, children }) {
  return (
    <div className="vacio">
      <p className="vacio-titulo">{titulo}</p>
      {children ? <p className="vacio-texto">{children}</p> : null}
    </div>
  );
}

/** Mensaje claro para cualquier error de la API; nunca deja la pantalla en blanco. */
export function AvisoError({ error, onReintentar }) {
  const { direccion } = useApi();
  if (!error) return null;
  let titulo = "Algo falló al leer la API.";
  let texto = error.message;
  let irAConfig = false;

  if (error instanceof ErrorConexion) {
    titulo = `No se pudo leer la API en ${error.direccion || direccion}.`;
    texto = "Revisa la dirección de la API en Configuración: la URL del túnel de Cloudflare cambia cada "
      + "vez que se reinicia. Si la dirección es correcta, puede que la API esté apagada o que "
      + `este sitio (${window.location.origin}) no esté en CORS_ORIGINS del api/.env del servidor.`;
    irAConfig = true;
  } else if (error instanceof ErrorHttp && error.status === 503) {
    titulo = "La API está arriba pero no ve la base de datos.";
    texto = error.detalle || "Reintenta en unos segundos.";
  } else if (error instanceof ErrorHttp && error.status === 422) {
    titulo = "La API rechazó la consulta.";
    texto = error.detalle || "Parámetro inválido.";
  } else if (error instanceof ErrorHttp && error.status === 404) {
    titulo = "La API no tiene esa ruta.";
    texto = "¿La dirección apunta de verdad a la API de ThermaGuard? Revísala en Configuración.";
    irAConfig = true;
  } else if (error instanceof ErrorHttp) {
    titulo = `La API respondió con un error (HTTP ${error.status}).`;
    texto = error.detalle || "Reintenta en unos segundos.";
  }

  return (
    <div className="aviso aviso-error" role="alert">
      <p className="aviso-titulo">{titulo}</p>
      <p>{texto}</p>
      <div className="aviso-acciones">
        {onReintentar ? <button type="button" onClick={onReintentar}>Reintentar</button> : null}
        {irAConfig ? <Link className="boton" to="/configuracion">Ir a Configuración</Link> : null}
      </div>
    </div>
  );
}

export function ControlRefresco({ pausado, onPausar, actualizado, cargando, onActualizar, segundos = 15 }) {
  return (
    <div className="refresco">
      <span className="refresco-texto">
        {cargando ? "Actualizando…" : actualizado ? `Actualizado a las ${formatearHoraSeg(actualizado)}` : ""}
        {pausado ? " · en pausa" : ` · cada ${segundos} s`}
      </span>
      <button type="button" onClick={onActualizar} disabled={cargando}>Actualizar</button>
      <button type="button" onClick={() => onPausar(!pausado)} aria-pressed={pausado}>
        {pausado ? "Reanudar" : "Pausar"}
      </button>
    </div>
  );
}

export function SelectorRango({ rangos, valor, onCambiar, etiqueta = "Rango" }) {
  return (
    <div className="selector" role="group" aria-label={etiqueta}>
      {rangos.map((r) => (
        <button
          key={r.id}
          type="button"
          className={r.id === valor ? "activo" : ""}
          aria-pressed={r.id === valor}
          onClick={() => onCambiar(r.id)}
        >
          {r.texto}
        </button>
      ))}
    </div>
  );
}

export function TarjetaDato({ titulo, valor, tono, children }) {
  return (
    <section className={`tarjeta dato ${tono ? `tono-${tono}` : ""}`}>
      <h3>{titulo}</h3>
      <p className="dato-valor">{valor}</p>
      {children ? <div className="dato-detalle">{children}</div> : null}
    </section>
  );
}

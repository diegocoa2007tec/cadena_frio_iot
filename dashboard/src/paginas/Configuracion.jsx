import { useState } from "react";
import { interpretarSalud, salud } from "../api/cliente.js";
import { esContenidoMixto, normalizarDireccion } from "../api/direccion.js";
import { AvisoError, CabezaPagina, IconoEstado } from "../componentes/comunes.jsx";
import { useApi } from "../contexto/ApiContexto.jsx";

export default function Configuracion() {
  const { direccion, porDefecto, cambiarDireccion, restablecerDireccion, salud: estadoSalud, revisarSalud } = useApi();
  const [texto, setTexto] = useState(direccion);
  const [mensaje, setMensaje] = useState(null);
  const [prueba, setPrueba] = useState(null);
  const [probando, setProbando] = useState(false);

  const normal = normalizarDireccion(texto);
  const mixto = normal.ok && esContenidoMixto(window.location.protocol, normal.valor);

  async function probar() {
    if (!normal.ok) {
      setPrueba({ error: null, resultado: null, invalida: normal.error });
      return;
    }
    setProbando(true);
    setPrueba(null);
    try {
      const datos = await salud(normal.valor);
      setPrueba({ resultado: interpretarSalud(datos, null), error: null });
    } catch (e) {
      setPrueba({ resultado: interpretarSalud(null, e), error: e });
    } finally {
      setProbando(false);
    }
  }

  function guardar(e) {
    e.preventDefault();
    const r = cambiarDireccion(texto);
    if (!r.ok) {
      setMensaje({ tipo: "error", texto: r.error });
      return;
    }
    setTexto(r.valor);
    setMensaje(r.guardada
      ? { tipo: "bien", texto: `Guardada: ${r.valor}` }
      : { tipo: "aviso", texto: `Se usará ${r.valor} en esta pestaña, pero el navegador no deja guardarla (modo privado o almacenamiento bloqueado).` });
  }

  function restablecer() {
    restablecerDireccion();
    setTexto(porDefecto);
    setMensaje({ tipo: "bien", texto: `De vuelta al valor por defecto: ${porDefecto}` });
  }

  return (
    <>
      <CabezaPagina sub="Dirección de la API. Se guarda solo en este navegador; no hace falta volver a publicar." />

      <div className="grid max-w-3xl gap-6">
        <section className="tarjeta p-4 sm:p-6">
          <form onSubmit={guardar}>
            <label htmlFor="direccion" className="etiqueta-campo">Dirección de la API</label>
            <input
              id="direccion" type="url" inputMode="url" autoComplete="off" spellCheck="false"
              className="campo font-mono"
              placeholder="https://palabras-al-azar.trycloudflare.com"
              value={texto} onChange={(e) => { setTexto(e.target.value); setMensaje(null); setPrueba(null); }}
            />
            <p className="mt-2 text-xs text-texto-3">
              Pega la URL que imprimió <code>cloudflared</code> en el servidor (cambia cada vez que se reinicia el túnel).
              En tu Mac, con la API local: <code>http://127.0.0.1:8000</code>.
            </p>
            {!normal.ok && texto.trim() ? <Mensaje tipo="error">{normal.error}</Mensaje> : null}
            {mixto ? (
              <Mensaje tipo="aviso">
                Esta página se abrió con https y la dirección es http: el navegador va a bloquear las peticiones. Usa la URL https del túnel.
              </Mensaje>
            ) : null}
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" className="btn" onClick={probar} disabled={probando}>
                {probando ? "Probando…" : "Probar conexión"}
              </button>
              <button type="submit" className="btn btn-primario">
                Guardar
              </button>
              <button type="button" className="btn" onClick={restablecer}>
                Valor por defecto
              </button>
            </div>
          </form>

          {mensaje ? <Mensaje tipo={mensaje.tipo}>{mensaje.texto}</Mensaje> : null}

          {prueba?.invalida ? <Mensaje tipo="error">{prueba.invalida}</Mensaje> : null}
          {prueba?.resultado ? (
            prueba.resultado.clave === "conectado" ? (
              <Mensaje tipo="bien">
                La API responde y ve la base de datos. Envío activo: <strong>{prueba.resultado.envio}</strong>.
                {normal.valor !== direccion ? " Falta presionar Guardar." : ""}
              </Mensaje>
            ) : prueba.resultado.clave === "sin_base" ? (
              <Mensaje tipo="aviso">La API responde, pero sin base de datos: {prueba.resultado.detalle}.</Mensaje>
            ) : (
              <div className="mt-4"><AvisoError error={prueba.error} /></div>
            )
          ) : null}
        </section>

        <section className="tarjeta p-4 sm:p-6">
          <h2 className="mb-4 titulo-seccion">Estado actual</h2>
          <dl className="grid gap-3 text-sm sm:grid-cols-[180px_1fr]">
            <dt className="text-texto-3">Dirección en uso</dt>
            <dd className="min-w-0"><code className="text-texto">{direccion}</code></dd>
            <dt className="text-texto-3">Valor por defecto</dt>
            <dd className="min-w-0"><code className="text-texto-2">{porDefecto}</code></dd>
            <dt className="text-texto-3">Conexión</dt>
            <dd className="text-texto">
              {estadoSalud.texto}
              {estadoSalud.envio ? <span className="text-texto-2"> · envío {estadoSalud.envio}</span> : ""}
              {estadoSalud.detalle ? <span className="text-texto-2"> · {estadoSalud.detalle}</span> : ""}{" "}
              <button type="button" className="text-acento hover:underline" onClick={revisarSalud}>revisar ahora</button>
            </dd>
            <dt className="text-texto-3">Origen de este dashboard</dt>
            <dd className="min-w-0"><code className="text-texto">{window.location.origin}</code></dd>
          </dl>
          <p className="mt-4 border-t border-borde pt-4 text-xs text-texto-3">
            Si la conexión falla aunque la dirección sea correcta, el origen de arriba tiene que estar en
            <code> CORS_ORIGINS</code> del <code>api/.env</code> del servidor (exacto, sin “/” al final) y la API se tiene que reiniciar.
          </p>
        </section>
      </div>
    </>
  );
}

const MENSAJE = {
  bien: { nivel: "bien", estilo: "bg-bien-suave text-texto" },
  aviso: { nivel: "aviso", estilo: "bg-aviso-suave text-texto" },
  error: { nivel: "alerta", estilo: "bg-alerta-suave text-texto" },
};

/** Mensaje de estado: color tenue + ícono + texto. */
function Mensaje({ tipo, children }) {
  const conf = MENSAJE[tipo] ?? MENSAJE.aviso;
  return (
    <p className={`mt-4 flex items-start gap-2 rounded-lg px-3 py-2 text-sm ${conf.estilo}`}>
      <IconoEstado nivel={conf.nivel} className="mt-0.5 size-4" />
      <span>{children}</span>
    </p>
  );
}

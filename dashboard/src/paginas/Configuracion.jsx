import { useState } from "react";
import { interpretarSalud, salud } from "../api/cliente.js";
import { esContenidoMixto, normalizarDireccion } from "../api/direccion.js";
import { AvisoError } from "../componentes/comunes.jsx";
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
      <div className="pagina-cabeza">
        <div>
          <h1>Configuración</h1>
          <p className="pagina-sub">Dirección de la API. Se guarda solo en este navegador.</p>
        </div>
      </div>

      <section className="tarjeta config">
        <form onSubmit={guardar}>
          <label htmlFor="direccion">Dirección de la API</label>
          <input
            id="direccion" type="url" inputMode="url" autoComplete="off" spellCheck="false"
            placeholder="https://palabras-al-azar.trycloudflare.com"
            value={texto} onChange={(e) => { setTexto(e.target.value); setMensaje(null); setPrueba(null); }}
          />
          <p className="ayuda">
            Pega la URL que imprimió <code>cloudflared</code> en el servidor (cambia cada vez que se reinicia el túnel).
            En tu Mac, con la API local: <code>http://127.0.0.1:8000</code>.
          </p>
          {!normal.ok && texto.trim() ? <p className="mensaje mensaje-error">{normal.error}</p> : null}
          {mixto ? (
            <p className="mensaje mensaje-aviso">
              Esta página se abrió con https y la dirección es http: el navegador va a bloquear las peticiones. Usa la URL https del túnel.
            </p>
          ) : null}
          <div className="botones">
            <button type="button" onClick={probar} disabled={probando}>{probando ? "Probando…" : "Probar conexión"}</button>
            <button type="submit" className="primario">Guardar</button>
            <button type="button" onClick={restablecer}>Volver al valor por defecto</button>
          </div>
        </form>

        {mensaje ? <p className={`mensaje mensaje-${mensaje.tipo}`}>{mensaje.texto}</p> : null}

        {prueba?.invalida ? <p className="mensaje mensaje-error">{prueba.invalida}</p> : null}
        {prueba?.resultado ? (
          prueba.resultado.clave === "conectado" ? (
            <p className="mensaje mensaje-bien">
              La API responde y ve la base de datos. Envío activo: <strong>{prueba.resultado.envio}</strong>.
              {normal.valor !== direccion ? " Falta presionar Guardar." : ""}
            </p>
          ) : prueba.resultado.clave === "sin_base" ? (
            <p className="mensaje mensaje-aviso">
              La API responde, pero sin base de datos: {prueba.resultado.detalle}.
            </p>
          ) : (
            <AvisoError error={prueba.error} />
          )
        ) : null}
      </section>

      <section className="tarjeta config">
        <h2>Estado actual</h2>
        <dl className="pares">
          <div><dt>Dirección en uso</dt><dd><code>{direccion}</code></dd></div>
          <div><dt>Valor por defecto</dt><dd><code>{porDefecto}</code></dd></div>
          <div>
            <dt>Conexión</dt>
            <dd>
              {estadoSalud.texto}
              {estadoSalud.envio ? ` · envío ${estadoSalud.envio}` : ""}
              {estadoSalud.detalle ? ` · ${estadoSalud.detalle}` : ""}{" "}
              <button type="button" className="enlace" onClick={revisarSalud}>revisar ahora</button>
            </dd>
          </div>
          <div><dt>Origen de este dashboard</dt><dd><code>{window.location.origin}</code></dd></div>
        </dl>
        <p className="ayuda">
          Si la conexión falla aunque la dirección sea correcta, el origen de arriba tiene que estar en
          <code> CORS_ORIGINS</code> del <code>api/.env</code> del servidor (exacto, sin “/” al final) y la API se tiene que reiniciar.
        </p>
      </section>
    </>
  );
}

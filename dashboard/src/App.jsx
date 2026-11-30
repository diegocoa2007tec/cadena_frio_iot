import { useCallback, useRef, useState } from "react";
import { Link, Route, Routes } from "react-router-dom";
import Encabezado, { BarraLateral } from "./componentes/Encabezado.jsx";
import { EstadoVacio } from "./componentes/comunes.jsx";
import Alarmas from "./paginas/Alarmas.jsx";
import Bitacora from "./paginas/Bitacora.jsx";
import Configuracion from "./paginas/Configuracion.jsx";
import DetalleNodo from "./paginas/DetalleNodo.jsx";
import Grafica from "./paginas/Grafica.jsx";
import Resumen from "./paginas/Resumen.jsx";

export default function App() {
  const [menuAbierto, setMenuAbierto] = useState(false);
  const botonMenu = useRef(null);
  // Al cerrar el menú de celular, el foco regresa al botón que lo abrió
  const cerrarMenu = useCallback(() => {
    setMenuAbierto((abierto) => {
      if (abierto) setTimeout(() => botonMenu.current?.focus(), 0);
      return false;
    });
  }, []);

  return (
    <div className="min-h-screen">
      <BarraLateral abierta={menuAbierto} onCerrar={cerrarMenu} />
      <div className="flex min-h-screen flex-col lg:pl-60">
        <Encabezado onAbrirMenu={() => setMenuAbierto(true)} botonMenu={botonMenu} />
        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-4 sm:px-6 lg:py-6">
          <Routes>
            <Route path="/" element={<Resumen />} />
            <Route path="/grafica" element={<Grafica />} />
            <Route path="/nodo/:id" element={<DetalleNodo />} />
            <Route path="/alarmas" element={<Alarmas />} />
            <Route path="/bitacora" element={<Bitacora />} />
            <Route path="/configuracion" element={<Configuracion />} />
            <Route path="*" element={
              <EstadoVacio titulo="Esta página no existe.">
                <Link to="/" className="text-acento hover:underline">Volver al resumen</Link>
              </EstadoVacio>
            } />
          </Routes>
        </main>
      </div>
    </div>
  );
}

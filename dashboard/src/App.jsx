import { Link, Route, Routes } from "react-router-dom";
import Encabezado from "./componentes/Encabezado.jsx";
import { EstadoVacio } from "./componentes/comunes.jsx";
import Alarmas from "./paginas/Alarmas.jsx";
import Bitacora from "./paginas/Bitacora.jsx";
import Configuracion from "./paginas/Configuracion.jsx";
import DetalleNodo from "./paginas/DetalleNodo.jsx";
import Grafica from "./paginas/Grafica.jsx";
import Resumen from "./paginas/Resumen.jsx";

export default function App() {
  return (
    <div className="app">
      <Encabezado />
      <main className="contenido">
        <Routes>
          <Route path="/" element={<Resumen />} />
          <Route path="/grafica" element={<Grafica />} />
          <Route path="/nodo/:id" element={<DetalleNodo />} />
          <Route path="/alarmas" element={<Alarmas />} />
          <Route path="/bitacora" element={<Bitacora />} />
          <Route path="/configuracion" element={<Configuracion />} />
          <Route path="*" element={
            <EstadoVacio titulo="Esta página no existe."><Link to="/">Volver al resumen</Link></EstadoVacio>
          } />
        </Routes>
      </main>
      <footer className="pie">ThermaGuard-IoT · dashboard de solo lectura · horas en America/Monterrey</footer>
    </div>
  );
}

import CarruselGraficas from "../componentes/CarruselGraficas.jsx";

const ALTO = 420;

/** Página Gráfica: el mismo carrusel de tres gráficas del Resumen, más alto. */
export default function Grafica() {
  return <CarruselGraficas prefijo="thermaguard.carrusel_grafica" alto={ALTO} conActualizar />;
}

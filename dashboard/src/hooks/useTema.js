import { useEffect, useState } from "react";
import { usePreferencia } from "./usePreferencia.js";

// Tema claro/oscuro. Sin preferencia guardada sigue al sistema
// (prefers-color-scheme). Pone data-tema en <html> para el CSS.

function temaDelSistema() {
  try {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "oscuro" : "claro";
  } catch {
    return "claro";
  }
}

export function useTema() {
  const [elegido, setElegido] = usePreferencia("thermaguard.tema", null);
  const [sistema, setSistema] = useState(temaDelSistema);

  useEffect(() => {
    let mq;
    try {
      mq = window.matchMedia("(prefers-color-scheme: dark)");
    } catch {
      return undefined;
    }
    const cambio = (e) => setSistema(e.matches ? "oscuro" : "claro");
    mq.addEventListener?.("change", cambio);
    return () => mq.removeEventListener?.("change", cambio);
  }, []);

  const tema = elegido ?? sistema;

  useEffect(() => {
    document.documentElement.dataset.tema = tema;
  }, [tema]);

  const alternar = () => setElegido(tema === "oscuro" ? "claro" : "oscuro");
  return { tema, alternar };
}

// Un color fijo por nodo, el mismo en todas las pantallas (5 categorías, máximo 6).
// Ninguno es el azul del acento ni verde, ámbar o rojo (esos son de estado).
// Contraste contra la superficie ≥ 3:1 en los dos temas. Recharts necesita
// colores reales, no var().
const PALETA = {
  claro: ["#4f46e5", "#9333ea", "#0e7490", "#c026d3", "#57534e"],   // índigo, púrpura, cian, magenta, piedra
  oscuro: ["#818cf8", "#c084fc", "#22d3ee", "#e879f9", "#a8a29e"],
};

// texto = etiquetas de ejes (≥ 4.5:1); franja = acento (2 a 8 °C)
const EJES = {
  claro: {
    texto: "#4b5563", rejilla: "#eceff3", franja: "#0b6fb3", fondo: "#ffffff", borde: "#e4e7ec",
    estado: { bien: "#15803d", aviso: "#a14a06", alerta: "#c62828", neutro: "#5f6b7a" },
  },
  oscuro: {
    texto: "#a3acba", rejilla: "#222934", franja: "#4fb3f0", fondo: "#161b22", borde: "#262d38",
    estado: { bien: "#4ade80", aviso: "#f4b740", alerta: "#f87171", neutro: "#8b96a6" },
  },
};

export function colorNodo(tema, nodoId) {
  const t = tema === "oscuro" ? "oscuro" : "claro";
  return PALETA[t][(((Number(nodoId) - 1) % 5) + 5) % 5];
}

export function coloresGrafica(tema) {
  const t = tema === "oscuro" ? "oscuro" : "claro";
  return { ...EJES[t], limite: EJES[t].franja, serie: (nodoId) => colorNodo(t, nodoId) };
}

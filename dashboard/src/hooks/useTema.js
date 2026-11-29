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

// Colores de las series por nodo (Recharts necesita colores reales, no var()).
const PALETA = {
  claro: ["#2563eb", "#c2410c", "#0f766e", "#7c3aed", "#be185d"],
  oscuro: ["#60a5fa", "#fb923c", "#2dd4bf", "#a78bfa", "#f472b6"],
};

const EJES = {
  claro: { texto: "#475569", rejilla: "#e2e8f0", franja: "#16a34a", limite: "#15803d", fondo: "#ffffff" },
  oscuro: { texto: "#94a3b8", rejilla: "#1e293b", franja: "#22c55e", limite: "#4ade80", fondo: "#0f172a" },
};

export function coloresGrafica(tema) {
  const t = tema === "oscuro" ? "oscuro" : "claro";
  return { ...EJES[t], serie: (nodoId) => PALETA[t][(Number(nodoId) - 1 + 5) % 5] };
}

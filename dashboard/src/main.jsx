import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App.jsx";
import { ProveedorApi } from "./contexto/ApiContexto.jsx";
import "@fontsource-variable/inter";
import "./estilos.css";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <BrowserRouter>
      <ProveedorApi>
        <App />
      </ProveedorApi>
    </BrowserRouter>
  </StrictMode>,
);

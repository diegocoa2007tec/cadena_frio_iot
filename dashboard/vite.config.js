import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";

// El puerto 5173 en "localhost" coincide con el CORS_ORIGINS por defecto de la
// API (http://localhost:5173). strictPort: si está ocupado, falla en vez de
// usar otro puerto que la API no aceptaría.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { host: "localhost", port: 5173, strictPort: true },
  build: {
    // Bibliotecas aparte: cambian poco y el navegador las guarda en caché
    rollupOptions: {
      output: {
        manualChunks: {
          react: ["react", "react-dom", "react-router-dom"],
          graficas: ["recharts"],
        },
      },
    },
  },
  preview: { host: "localhost", port: 5173, strictPort: true },
  test: { environment: "node", include: ["src/**/*.test.js"] },
});

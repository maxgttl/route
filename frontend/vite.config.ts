import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  server: {
    // Beim Entwickeln leitet Vite alle /api-Anfragen an FastAPI weiter.
    proxy: { "/api": { target: "http://127.0.0.1:8766", changeOrigin: true } },
  },
});

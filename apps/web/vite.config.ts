import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Em desenvolvimento, o Vite roda em 5178 e repassa /api para o `serve` (5177).
export default defineConfig({
  root: import.meta.dirname,
  plugins: [react()],
  server: { port: 5178, proxy: { "/api": { target: "http://127.0.0.1:5177", changeOrigin: true } } },
  build: { outDir: "dist", emptyOutDir: true },
});

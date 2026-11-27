import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// En desarrollo, /api va al servidor Python (python servidor.py).
export default defineConfig({
  plugins: [react()],
  server: { proxy: { "/api": "http://localhost:8000" } },
});

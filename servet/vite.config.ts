import path from "node:path";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  base: "/servet/",
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      "@domain": path.resolve(import.meta.dirname, "../src/servet/domain.ts"),
      "@server": path.resolve(import.meta.dirname, "../src/servet"),
    },
  },
  build: { outDir: "../public/servet", emptyOutDir: true },
  server: { proxy: { "/api": "http://localhost:8787" } },
});

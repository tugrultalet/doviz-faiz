import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // Same alias as servet/vite.config.ts so servet code that imports "@server/*" is testable from here.
  resolve: { alias: {
      "@server": path.resolve(import.meta.dirname, "src/servet"),
      "@domain": path.resolve(import.meta.dirname, "src/servet/domain.ts"),
    } },
});

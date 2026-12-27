import { defineConfig } from "vitest/config";

export default defineConfig({
  root: "web",
  base: "./",
  build: { outDir: "../dist", emptyOutDir: true, assetsInlineLimit: 0 },
  test: { root: ".", include: ["tests/**/*.test.ts"] },
});

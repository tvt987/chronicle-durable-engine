import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss()],
  optimizeDeps: {
    exclude: ["@electric-sql/pglite"],
  },
  worker: {
    format: "es",
  },
  build: {
    target: "esnext",
    rollupOptions: {
      output: {
        manualChunks(id) {
          const n = id.split("\\").join("/");
          if (n.includes("node_modules/@electric-sql/pglite/")) return "vendor-pglite";
          if (
            n.includes("node_modules/react/") ||
            n.includes("node_modules/react-dom/") ||
            n.includes("node_modules/scheduler/")
          ) {
            return "vendor-react";
          }
          if (
            n.includes("node_modules/three/") ||
            n.includes("src/graphics/") ||
            n.includes("src/components/ChronicleVaultStage3D")
          ) {
            return "graphics-aaa";
          }
          if (
            n.includes("src/components/DeepWorkbench") ||
            n.includes("src/components/tabs/") ||
            n.includes("src/i18n/") ||
            n.includes("src/engines/pgliteEngine") ||
            n.includes("src/engines/durableParityEngine")
          ) {
            return "workbench-deep";
          }
          return undefined;
        },
      },
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    testTimeout: 30_000,
  },
});

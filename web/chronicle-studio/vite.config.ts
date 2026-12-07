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
    modulePreload: {
      resolveDependencies(_filename, deps) {
        return deps.filter(
          (dep) =>
            !dep.includes("ProjectDocsDrawer") &&
            !dep.includes("workbench-deep") &&
            !dep.includes("postprocessing") &&
            !dep.includes("three-postprocessing") &&
            !dep.includes("vendor-pglite"),
        );
      },
    },
    rollupOptions: {
      output: {
        manualChunks(id) {
          const n = id.split("\\").join("/");
          if (n.includes("node_modules/@electric-sql/pglite/")) return "vendor-pglite";
          if (
            n.includes("vite/preload-helper") ||
            n.includes("\0vite/preload-helper") ||
            n.includes("commonjsHelpers") ||
            n.includes("node_modules/react/") ||
            n.includes("node_modules/react-dom/") ||
            n.includes("node_modules/scheduler/") ||
            n.includes("node_modules/lucide-react/") ||
            n.includes("src/engines/chronicleEngine") ||
            n.includes("src/engines/timersFencingEngine")
          ) {
            return "vendor-react";
          }
          if (
            n.includes("three/examples/jsm/postprocessing/") ||
            n.includes("postprocessing")
          ) {
            return "three-postprocessing";
          }
          if (
            n.includes("node_modules/three/") ||
            n.includes("src/graphics/") ||
            n.includes("src/components/ChronicleVaultStage3D") ||
            n.includes("src/engines/chronicleActivityDirector") ||
            n.includes("src/engines/chronicleAudioFoley") ||
            n.includes("src/engines/chronicleGuidedTour")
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

import { defineConfig } from "vite";
import type { Connect, Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { GET as newModels } from "./api/new-models.js";

// The day this build was made, for whole-day countdowns that must say how
// old they are ("as of <build date>") on a static site. A CI build may pin
// it; otherwise it is today's date in UTC.
process.env.VITE_BUILD_DATE ??= new Date().toISOString().slice(0, 10);

// A clean copy runs its own backend on a free port (SPEC §8, step 3), so its
// dev server must not proxy to the shared one on 4318.
const backendPort = process.env.ATLAS_BACKEND_PORT || "4318";

// Vercel runs api/ itself. Locally the dev and preview servers answer the same
// path with the same function, before the proxy below sees it.
const serveNewModels: Connect.NextHandleFunction = (request, response) => {
  const url = new URL(request.originalUrl ?? "/", "http://localhost");
  void newModels(new Request(url)).then(async (answer) => {
    response.statusCode = answer.status;
    answer.headers.forEach((value, name) => response.setHeader(name, value));
    response.end(await answer.text());
  });
};
const localApi: Plugin = {
  name: "unibench-local-api",
  configureServer: (server) => {
    server.middlewares.use("/api/new-models", serveNewModels);
  },
  configurePreviewServer: (server) => {
    server.middlewares.use("/api/new-models", serveNewModels);
  },
};

export default defineConfig({
  plugins: [react(), localApi],
  server: {
    watch: {
      // Browser traces contain HTML; they must not reload the app under test.
      ignored: ["**/artifacts/**", "**/test-results*/**", "**/playwright-report/**", "**/research/**", "**/data/**/raw/**", "**/.cache/**"],
    },
    proxy: {
      "/api": { target: `http://127.0.0.1:${backendPort}`, changeOrigin: false },
    },
  },
  build: {
    chunkSizeWarningLimit: 800,
    // scripts/check-budgets.mjs reads the manifest to tell the entry, its
    // static imports and each lazy chunk apart.
    manifest: true,
    rollupOptions: {
      output: {
        // Only the modules named below go into these chunks. Without this,
        // Rollup also pulls each named module's static dependencies in, and a
        // lazy view that loads data by import() then drags Vite's preload
        // helper into its own chunk, which the entry imports on every view.
        onlyExplicitManualChunks: true,
        manualChunks(id) {
          if (id.includes("/data/raw/atlas.json")) return "catalog";
          if (id.includes("/data/scores/openai.json")) return "scores-openai";
          if (id.includes("/data/scores/frontier.json"))
            return "scores-frontier";
          // Cosmic data and views load only where they are used, each in a
          // chunk of its own name so the budgets can find it.
          if (id.includes("/data/releases/ledger.json")) return "release-ledger";
          if (id.includes("/data/releases/ledger-index.json"))
            return "release-index";
          if (id.includes("/data/benchmarks/families.json")) return "families";
          if (id.includes("/data/availability/models.json"))
            return "availability-detail";
          if (id.includes("/src/cosmic/forge/")) return "cosmic-forge";
          if (id.includes("/src/cosmic/field/")) return "cosmic-field";
          if (
            id.includes("/src/components/lineage/") ||
            id.includes("/src/lib/lineageLayout.ts")
          )
            return "lineage";
          if (id.includes("/src/components/launches/")) return "launches";
          if (id.includes("/src/story/")) return "story";
          if (id.includes("/node_modules/three/")) return "three";
          if (id.includes("/node_modules/")) return "vendor";
        },
      },
    },
  },
});

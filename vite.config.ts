import { defineConfig, type Plugin, type Rollup } from "vite";
import react from "@vitejs/plugin-react";
import { firstPlaceModules, firstPlaceScript } from "./src/firstPlace";

/**
 * Writes the code of a place that loads on first use into index.html, so a
 * link straight to it renders as soon after the page's load event as a view in
 * the entry (src/firstPlace.ts).
 * The dev server serves each module at its own path; a build names the chunk
 * each module became and preloads the chunks it imports beyond the entry's.
 */
function firstPlace(): Plugin {
  let base = "/";
  return {
    name: "unibench:first-place",
    configResolved(config) {
      base = config.base;
    },
    transformIndexHtml: {
      order: "post",
      handler(_html, ctx) {
        const scripts: Record<string, string[]> = {};
        const preload: Record<string, string[]> = {};
        const bundle = ctx.bundle;
        if (!bundle) {
          for (const [view, modules] of Object.entries(firstPlaceModules))
            scripts[view] = modules.map((module) => base + module);
        } else {
          const chunks = new Map<string, Rollup.OutputChunk>();
          for (const output of Object.values(bundle))
            if (output.type === "chunk") chunks.set(output.fileName, output);
          const reach = (fileName: string, seen = new Set<string>()) => {
            if (seen.has(fileName)) return seen;
            seen.add(fileName);
            for (const next of chunks.get(fileName)?.imports ?? [])
              reach(next, seen);
            return seen;
          };
          const entry = [...chunks.values()].find((chunk) => chunk.isEntry);
          if (!entry) throw new Error("unibench:first-place: no entry chunk");
          const inEntry = reach(entry.fileName);
          for (const [view, modules] of Object.entries(firstPlaceModules)) {
            const own = modules.map((module) => {
              const chunk = [...chunks.values()].find((candidate) =>
                candidate.facadeModuleId
                  ?.replace(/\\/g, "/")
                  .endsWith(`/${module}`),
              );
              if (!chunk)
                throw new Error(`unibench:first-place: no chunk for ${module}`);
              return chunk.fileName;
            });
            const deps = new Set<string>();
            for (const fileName of own)
              for (const dep of reach(fileName))
                if (!inEntry.has(dep) && !own.includes(dep)) deps.add(dep);
            scripts[view] = own.map((fileName) => base + fileName);
            preload[view] = [...deps].map((fileName) => base + fileName);
          }
        }
        return [
          {
            tag: "script",
            children: firstPlaceScript(scripts, preload),
            injectTo: "body",
          },
        ];
      },
    },
  };
}

// The day this build was made, for whole-day countdowns that must say how
// old they are ("as of <build date>") on a static site. A CI build may pin
// it; otherwise it is today's date in UTC.
process.env.VITE_BUILD_DATE ??= new Date().toISOString().slice(0, 10);

// A clean copy runs its own backend on a free port (SPEC §8, step 3), so its
// dev server must not proxy to the shared one on 4318.
const backendPort = process.env.ATLAS_BACKEND_PORT || "4318";

export default defineConfig({
  plugins: [react(), firstPlace()],
  server: {
    watch: {
      // Browser traces contain HTML; they must not reload the app under test.
      ignored: [
        "**/artifacts/**",
        "**/test-results*/**",
        "**/playwright-report/**",
        "**/research/**",
        "**/data/**/raw/**",
        "**/.cache/**",
      ],
    },
    proxy: {
      "/api": {
        target: `http://127.0.0.1:${backendPort}`,
        changeOrigin: false,
      },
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
          if (id.includes("/data/releases/ledger.json"))
            return "release-ledger";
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
          if (id.includes("/node_modules/three/")) return "three";
          if (id.includes("/node_modules/")) return "vendor";
        },
      },
    },
  },
});

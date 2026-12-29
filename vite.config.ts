import { readFileSync } from "node:fs";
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

/** Shaders are text to the bundler: their notes, indents and spaces would be sent too. */
const smallShaders: Plugin = {
  name: "unibench-small-shaders",
  apply: "build",
  enforce: "pre",
  transform(code, id) {
    if (
      !/\/src\/(space\/(gl|wall)|story\/solid|lib\/crystalGlsl|pulse\/(marks|solid))\.ts$/.test(
        id,
      )
    )
      return;
    return {
      code: code.replace(/`[^`]*`/g, (text) =>
        text.includes(";")
          ? text
              .replace(/[ \t]*\/\/[^\n]*/g, "")
              .replace(/\n\s+/g, "\n")
              .replace(/ ?([=*?:,;{}()<>/&|]) ?/g, "$1")
              .replace(/ ([+-]) (?![+-])/g, "$1")
              .replace(/([;{}])\n(?!#)/g, "$1")
              // three.js reads its own includes, and wants the space.
              .replace(/#include</g, "#include <")
          : text,
      ),
      map: null,
    };
  },
};

/**
 * The entry only tells the front door and the Pulse film from the product
 * (src/main.tsx). The page's head names the files of whichever it is, so
 * nothing waits for the entry to ask for them: a small page's sheet is there
 * before its words paint, and once it is idle it fetches the product, so the
 * next page opens at once.
 */
const pageFiles: Plugin = {
  name: "unibench-page-files",
  apply: "build",
  transformIndexHtml: {
    order: "post",
    handler(_html, { bundle }) {
      const chunks = Object.values(bundle ?? {}).flatMap((file) =>
        file.type === "chunk" ? [file] : [],
      );
      const closure = (name: string, seen = new Set<string>()) => {
        if (!seen.has(name)) {
          seen.add(name);
          chunks
            .find((c) => c.fileName === name)
            ?.imports.forEach((next) => closure(next, seen));
        }
        return seen;
      };
      const entry = closure(chunks.find((c) => c.isEntry)!.fileName);
      const filesOf = (module: string) => {
        const chunk = chunks.find((c) =>
          c.moduleIds.some((id) => id.endsWith(module)),
        );
        if (!chunk) throw new Error(`no chunk holds ${module}`);
        const js = [...closure(chunk.fileName)].filter((f) => !entry.has(f));
        const css = js.flatMap((name) => [
          ...(chunks.find((c) => c.fileName === name)?.viteMetadata
            ?.importedCss ?? []),
        ]);
        return { js: js.map((f) => `/${f}`), css: css.map((f) => `/${f}`) };
      };
      const [front, film, product] = [
        filesOf("/src/front/Front.tsx"),
        filesOf("/src/pulse/Film.tsx"),
        filesOf("/src/product.tsx"),
      ].map((files) => JSON.stringify(files));
      return [
        {
          tag: "script",
          injectTo: "head",
          children: `(function(front,film,product){
  function add(rel,file,as){var l=document.createElement("link");l.rel=rel;l.href=file;if(as)l.as=as;l.crossOrigin="";document.head.append(l)}
  function hint(files,js,css){files.js.forEach(function(f){add(js,f,js==="prefetch"&&"script")});files.css.forEach(function(f){add(css,f,"style")})}
  var on=document.documentElement.dataset,small="front" in on?front:"film" in on&&film;
  if(!small)return hint(product,"modulepreload","preload");
  small.css.forEach(function(f){document.write('<link rel="stylesheet" crossorigin href="'+f+'">')});
  small.js.forEach(function(f){add("modulepreload",f)});
  if(!(navigator.connection||{}).saveData)addEventListener("load",function(){setTimeout(hint,2500,product,"prefetch","prefetch")});
})(${front},${film},${product})`,
        },
      ];
    },
  },
};

/** The icons src/front/Front.tsx names, by their files: "arrow-up-right". */
const frontIcons = new Set(
  /import \{([^}]*)\} from "lucide-react"/
    .exec(
      readFileSync(new URL("./src/front/Front.tsx", import.meta.url), "utf8"),
    )![1]
    .split(",")
    .map((name) =>
      name
        .trim()
        .replace(/(?<!^)[A-Z]/g, "-$&")
        .toLowerCase(),
    ),
);

export default defineConfig({
  plugins: [smallShaders, react(), localApi, pageFiles],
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
          if (id.includes("/src/story/")) return "story";
          // One small file every picture shares, on every page.
          if (/\/src\/(space\/(comb|pace)|lib\/crystalGlsl)\.ts/.test(id))
            return "comb";
          // The front page draws with these and nothing else of the space.
          if (/\/src\/space\/(gl|lens|words)\.ts/.test(id)) return "painter";
          if (
            id.includes("/src/space/") ||
            id.includes("/data/independent/models.json")
          )
            return "space";
          if (id.includes("/node_modules/three/")) return "three";
          // The front page waits for its own few icons, not for the app's.
          const icon = /lucide-react\/.*\/icons\/([\w-]+)\.js/.exec(id)?.[1];
          if (icon && !frontIcons.has(icon)) return "icons";
          if (id.includes("/node_modules/")) return "vendor";
        },
      },
    },
  },
});

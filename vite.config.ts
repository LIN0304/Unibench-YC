import { readFileSync } from "node:fs";
import { defineConfig, type Plugin, type Rolldown } from "vite";
import react from "@vitejs/plugin-react";
import { dashboardViews, viewModules } from "./src/lib/routes.ts";

/** The files a page bundle needs: its chunk, the chunks it imports, their CSS. */
function pageFiles(bundle: Rolldown.OutputBundle, entry: string) {
  const chunks = Object.values(bundle).filter(
    (file): file is Rolldown.OutputChunk => file.type === "chunk",
  );
  // The chunk that holds the page module (it need not be the chunk's facade).
  const start = chunks.find((chunk) =>
    chunk.moduleIds.some((id) => id.endsWith(`/${entry}`)),
  );
  if (!start) throw new Error(`No bundle was built for ${entry}`);
  const js = new Set<string>();
  const css = new Set<string>();
  const visit = (chunk: Rolldown.OutputChunk) => {
    if (js.has(chunk.fileName)) return;
    js.add(chunk.fileName);
    chunk.viteMetadata?.importedCss.forEach((file) => css.add(file));
    for (const name of chunk.imports) {
      const next = bundle[name];
      if (next?.type === "chunk") visit(next);
    }
  };
  visit(start);
  return [...js, ...css];
}

/**
 * main.tsx chooses the page bundle only once it runs, a round trip after the
 * HTML. This inline script starts the same downloads while the HTML parses,
 * with the same route rule, so neither page waits and `/` never fetches the
 * dashboard. On the dashboard it also fetches the first view's own code
 * (lib/workspaces), which would otherwise wait for the dashboard bundle to
 * ask for it. CSS is preloaded, not applied: main.tsx's import still applies
 * it before the page renders. The script goes ahead of the entry's tags: an
 * inline script after a stylesheet waits for that stylesheet to load.
 */
function preloadPageBundle(): Plugin {
  return {
    name: "unibench-preload-page-bundle",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(html, { bundle }) {
        if (!bundle) return html;
        const files = (entry: string) =>
          pageFiles(bundle, entry).filter((file) => !html.includes(file));
        const dashboard = files("src/dashboard.tsx");
        const views = Object.fromEntries(
          Object.entries(viewModules).map(([view, modules]) => [
            view,
            [
              ...new Set(modules.flatMap((module) => files(`src/${module}`))),
            ].filter((file) => !dashboard.includes(file)),
          ]),
        );
        const script = `(() => {
  const view = new URLSearchParams(location.search).get("view");
  const views = ${JSON.stringify(views)};
  const dashboard = location.pathname.replace(/\\/$/, "") === "/dashboard" || ${JSON.stringify(dashboardViews)}.includes(view);
  const files = dashboard ? ${JSON.stringify(dashboard)}.concat(views[view] || views.dashboard) : ${JSON.stringify(files("src/site-home.tsx"))};
  for (const file of files) {
    const link = document.createElement("link");
    if (file.endsWith(".css")) Object.assign(link, { rel: "preload", as: "style" });
    else link.rel = "modulepreload";
    link.crossOrigin = "";
    link.href = "/" + file;
    document.head.append(link);
  }
})();`;
        const entry = html.indexOf('<script type="module"');
        if (entry < 0) throw new Error("index.html has no entry script");
        return `${html.slice(0, entry)}<script>${script}</script>\n    ${html.slice(entry)}`;
      },
    },
  };
}

/**
 * The dashboard's cascade is the order of dashboard.tsx's stylesheet imports.
 * A sheet that on-demand code also imports takes the bundler's order instead,
 * so the build stops if the emitted order is not dashboard.tsx's.
 */
function checkDashboardCascade(): Plugin {
  let root = "";
  return {
    name: "unibench-dashboard-cascade",
    apply: "build",
    configResolved(config) {
      root = config.root;
    },
    generateBundle(_, bundle) {
      const entry = `${root}/src/dashboard.tsx`;
      const expected = [
        ...readFileSync(entry, "utf8").matchAll(/^import "\.\/(.+\.css)";$/gm),
      ].map(([, sheet]) => `${root}/src/${sheet}`);
      const chunk = Object.values(bundle).find(
        (file): file is Rolldown.OutputChunk =>
          file.type === "chunk" && file.moduleIds.includes(entry),
      );
      const built = chunk?.moduleIds.filter((id) => id.endsWith(".css")) ?? [];
      if (built.join("\n") !== expected.join("\n"))
        this.error(
          `The dashboard's stylesheets are not in dashboard.tsx's order; import each only there.\nExpected:\n${expected.join("\n")}\nBuilt:\n${built.join("\n")}`,
        );
    },
  };
}

export default defineConfig({
  plugins: [react(), preloadPageBundle(), checkDashboardCascade()],
  server: {
    watch: {
      // Browser traces contain HTML; they must not reload the app under test.
      ignored: ["**/artifacts/**", "**/test-results*/**", "**/playwright-report/**", "**/research/**", "**/data/**/raw/**", "**/.cache/**"],
    },
    proxy: {
      "/api": { target: "http://127.0.0.1:4318", changeOrigin: false },
    },
  },
  build: {
    chunkSizeWarningLimit: 800,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              debugName: "data and vendor chunks",
              name(id) {
                if (id.includes("/data/raw/atlas.json")) return "catalog";
                if (id.includes("/data/scores/openai.json"))
                  return "scores-openai";
                if (id.includes("/data/scores/frontier.json"))
                  return "scores-frontier";
                if (id.includes("/node_modules/three/")) return "three";
                // Font faces stay with the entry; React is all the home page needs.
                if (id.endsWith(".css")) return null;
                if (/\/node_modules\/(react|react-dom|scheduler)\//.test(id))
                  return "react";
                if (id.includes("/node_modules/")) return "vendor";
                return null;
              },
            },
          ],
        },
      },
    },
  },
});

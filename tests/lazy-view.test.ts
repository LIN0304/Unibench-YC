import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { lazyView } from "../src/components/LazyView";

// lazyView is how App names a view's chunk (SPEC §3.1 Work 2). A visit
// renders without a fallback exactly when loaded() is true, so these pin
// when it flips and that a view keeps one component once it is in.
const View = () => null;
const Named = () => null;

describe("lazyView", () => {
  it("is not loaded until its chunk is in, then returns the same component", async () => {
    let calls = 0;
    const view = lazyView(async () => {
      calls += 1;
      return { default: View };
    });
    expect(view.loaded()).toBe(false);
    expect(view.module()).toBeNull();
    await view.preload();
    expect(view.loaded()).toBe(true);
    expect(view.module()).toBe(View);
    await view.preload();
    expect(view.module()).toBe(View);
    expect(calls).toBe(1);
  });

  it("joins a load already running instead of starting another", async () => {
    let calls = 0;
    let finish: (value: { default: typeof View }) => void = () => undefined;
    const view = lazyView(() => {
      calls += 1;
      return new Promise<{ default: typeof View }>((resolve) => {
        finish = resolve;
      });
    });
    const first = view.preload();
    const second = view.preload();
    expect(second).toBe(first);
    finish({ default: View });
    await Promise.all([first, second]);
    expect(calls).toBe(1);
    expect(view.loaded()).toBe(true);
  });

  it("reads a named export through pick", async () => {
    const view = lazyView(
      async () => ({ Named, Other: View }),
      (module) => module.Named,
    );
    await view.preload();
    expect(view.module()).toBe(Named);
  });

  it("rejects a failed load, stays unloaded, and tries again on the next preload", async () => {
    let calls = 0;
    const view = lazyView(async () => {
      calls += 1;
      if (calls === 1) throw new Error("offline");
      return { default: View };
    });
    await expect(view.preload()).rejects.toThrow("offline");
    expect(view.loaded()).toBe(false);
    expect(view.module()).toBeNull();
    await view.preload();
    expect(calls).toBe(2);
    expect(view.module()).toBe(View);
  });

  it("keeps the error when a retry fails and the error names no module URL", async () => {
    const view = lazyView(async (): Promise<{ default: typeof View }> => {
      throw new Error("Importing a module script failed.");
    });
    await expect(view.preload()).rejects.toThrow("module script failed");
    await expect(view.preload()).rejects.toThrow("module script failed");
    expect(view.loaded()).toBe(false);
  });

  it("fails rather than render nothing when the export is missing", async () => {
    const view = lazyView(
      async () => ({ Other: View }),
      (module: { Other: typeof View; Missing?: typeof View }) =>
        module.Missing as typeof View,
    );
    await expect(view.preload()).rejects.toThrow("no such export");
    expect(view.loaded()).toBe(false);
  });
});

// scripts/check-budgets.mjs caps what each lazy view's first visit adds to
// every page's CSS and JS (SPEC §3.1 Work 7, A-LAZY-3). These drive it on
// fixture builds: a manifest and its files, written to a scratch folder.
const script = fileURLToPath(
  new URL("../scripts/check-budgets.mjs", import.meta.url),
);
/** Every capped lazy entry, by the source file its manifest record names. */
const LAZY_ENTRIES: Record<string, string> = {
  "src/components/lineage/BenchmarkGraphView.tsx": "lineage",
  "src/components/launches/ModelReleasesView.tsx": "launches",
  "src/components/live/LiveSources.tsx": "LiveSources",
  "src/components/reviews/ReviewWorkspace.tsx": "ReviewWorkspace",
  "src/components/frontier/FrontierLab.tsx": "FrontierLab",
  "src/components/monitor/AgentMonitor.tsx": "AgentMonitor",
  "src/components/galaxy/BenchmarkGalaxy.tsx": "BenchmarkGalaxy",
};
type Chunk = {
  file: string;
  name?: string;
  src?: string;
  isEntry?: boolean;
  isDynamicEntry?: boolean;
  imports?: string[];
  css?: string[];
};

/**
 * Writes a build where the entry has one sheet and every capped entry is
 * lazy with one small sheet of its own, lets `edit` change the manifest and
 * the files, and runs check-budgets on it.
 */
function budgets(
  edit: (
    manifest: Record<string, Chunk>,
    asset: (name: string, bytes: number) => string,
  ) => void = () => undefined,
  args: string[] = [],
) {
  const dir = mkdtempSync(join(tmpdir(), "unibench-budgets-"));
  try {
    mkdirSync(join(dir, ".vite"));
    mkdirSync(join(dir, "assets"));
    const asset = (name: string, bytes: number) => {
      writeFileSync(join(dir, "assets", name), "x".repeat(bytes));
      return `assets/${name}`;
    };
    const manifest: Record<string, Chunk> = {
      "index.html": {
        file: asset("index.js", 100),
        name: "index",
        src: "index.html",
        isEntry: true,
        css: [asset("index.css", 1000)],
      },
    };
    for (const [src, name] of Object.entries(LAZY_ENTRIES))
      manifest[src] = {
        file: asset(`${name}.js`, 100),
        name,
        src,
        isDynamicEntry: true,
        imports: ["index.html"],
        css: [asset(`${name}.css`, 1000)],
      };
    // The Plex Mono faces the budgets also check.
    asset("ibm-plex-mono-latin-400-normal.woff2", 1);
    asset("ibm-plex-mono-latin-700-normal.woff2", 1);
    edit(manifest, asset);
    writeFileSync(
      join(dir, ".vite", "manifest.json"),
      JSON.stringify(manifest),
    );
    const run = spawnSync(process.execPath, [script, "--dist", dir, ...args], {
      encoding: "utf8",
    });
    return { status: run.status, out: `${run.stdout}${run.stderr}` };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
/** The printed row for `name`, its status word first. */
const row = (out: string, name: string) =>
  out.split("\n").find((line) => line.slice(6).startsWith(`${name} `)) ?? "";

describe("check-budgets: lazy views", () => {
  it("passes when every capped lazy entry is built and within its caps", () => {
    const { status, out } = budgets();
    expect(row(out, "Lazy CSS monitor (raw)")).toMatch(/^ok {2}.* 1\.0 kB/);
    expect(
      row(out, "Arrival JS live: entry + its static imports (gz)"),
    ).toMatch(/^ok /);
    expect(status).toBe(0);
  });

  it("fails a lazy entry whose sheet no cap covers", () => {
    const { status, out } = budgets((manifest, asset) => {
      manifest["src/components/extra/Extra.tsx"] = {
        file: asset("Extra.js", 100),
        name: "Extra",
        src: "src/components/extra/Extra.tsx",
        isDynamicEntry: true,
        imports: ["index.html"],
        css: [asset("Extra.css", 500)],
      };
    });
    expect(row(out, "Lazy CSS src/components/extra/Extra.tsx (raw)")).toMatch(
      /^FAIL .*uncapped lazy CSS: src\/components\/extra\/Extra\.tsx/,
    );
    expect(status).toBe(1);
  });

  it("fails a cap whose entry is missing from the build", () => {
    const { status, out } = budgets((manifest) => {
      delete manifest["src/components/monitor/AgentMonitor.tsx"];
    });
    for (const name of [
      "Lazy CSS monitor (raw)",
      "Arrival JS monitor: entry + its static imports (gz)",
    ])
      expect(row(out, name)).toMatch(
        /^FAIL .*missing: no dynamic entry src\/components\/monitor\/AgentMonitor\.tsx/,
      );
    expect(status).toBe(1);
  });

  it("passes an entry with no sheet of its own and says so", () => {
    const { status, out } = budgets((manifest) => {
      delete manifest["src/components/lineage/BenchmarkGraphView.tsx"].css;
    });
    expect(row(out, "Lazy CSS lineage (raw)")).toMatch(
      /^ok .*no sheet of its own/,
    );
    expect(status).toBe(0);
  });

  it("counts what a view's static imports bring, once per view, never a sheet every page loads", () => {
    const { status, out } = budgets(
      (manifest, asset) => {
        // A chunk two lazy views share, with a sheet and a data chunk
        // under it, and the entry's own sheet imported again.
        manifest._shared = {
          file: asset("shared.js", 300),
          name: "shared",
          imports: ["_data", "index.html"],
          css: [asset("shared.css", 2000), "assets/index.css"],
        };
        manifest._data = { file: asset("data.js", 5000), name: "data" };
        for (const view of [
          "src/components/live/LiveSources.tsx",
          "src/components/reviews/ReviewWorkspace.tsx",
        ])
          manifest[view].imports!.push("_shared");
      },
      ["--measure"],
    );
    expect(status).toBe(0);
    const { lazy } = JSON.parse(out) as {
      lazy: Record<
        string,
        { cssBytes: number; sheets: string[]; arrivalGz: number }
      >;
    };
    // Its arrival JS is its own chunk and what it imports, never the entry.
    const gz = (bytes: number) =>
      gzipSync("x".repeat(bytes), { level: 9 }).length;
    expect(lazy["src/components/live/LiveSources.tsx"].arrivalGz).toBe(
      gz(100) + gz(300) + gz(5000),
    );
    expect(lazy["src/components/monitor/AgentMonitor.tsx"].arrivalGz).toBe(
      gz(100),
    );
    for (const [view, own] of [
      ["src/components/live/LiveSources.tsx", "assets/LiveSources.css"],
      [
        "src/components/reviews/ReviewWorkspace.tsx",
        "assets/ReviewWorkspace.css",
      ],
    ]) {
      expect(lazy[view].cssBytes).toBe(1000 + 2000);
      expect(lazy[view].sheets.sort()).toEqual(
        [own, "assets/shared.css"].sort(),
      );
    }
    expect(lazy["src/components/monitor/AgentMonitor.tsx"].cssBytes).toBe(1000);
  });

  it("fails a view whose sheets, its own and its imports', pass the cap", () => {
    const { status, out } = budgets((manifest, asset) => {
      manifest._shared = {
        file: asset("shared.js", 300),
        name: "shared",
        css: [asset("shared.css", 37_000)],
      };
      manifest["src/components/live/LiveSources.tsx"].imports!.push("_shared");
    });
    expect(row(out, "Lazy CSS live (raw)")).toMatch(
      /^FAIL .*38\.0 kB \(budget 37\.0 kB\)/,
    );
    expect(status).toBe(1);
  });
});

#!/usr/bin/env node
/*
 * Performance budgets for the cosmic redesign (docs/COSMIC.md, budgets;
 * SPEC §2.5). Reads the Vite manifest of a production build and fails when
 * a budget is exceeded:
 *
 *   node scripts/check-budgets.mjs            check dist/ (run npm run build first)
 *   node scripts/check-budgets.mjs --dist d   check another build directory
 *   node scripts/check-budgets.mjs --measure  print the numbers only
 *
 * Sizes are gzip level 9 of the emitted file, so the baseline below and a
 * new build are measured the same way. The baseline was measured once at
 * 71f1918 (the commit the redesign started from) with
 *   npx vite build --manifest
 * and is recorded here; it never moves. U19 tightens the budgets.
 *
 * Views that load on first visit are measured by their dynamic entry: the
 * sheets and JS their first visit adds to what every page already loads
 * (LAZY_ENTRIES, BUDGET.lazyCss, BUDGET.arrivalGz). `--measure` lists every
 * lazy entry under `lazy`.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { join, relative } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const args = process.argv.slice(2);
const distArg = args.indexOf("--dist");
const dist = distArg >= 0 ? args[distArg + 1] : join(root, "dist");
const measureOnly = args.includes("--measure");

/** Measured at 71f1918; bytes (gzip level 9 for JS, raw for CSS). */
const BASELINE = {
  commit: "71f1918",
  entryGz: 415572,
  initialGz: 577807,
  cssBytes: 695425,
  /* Of which every page loaded (the rest was the lazy galaxy's sheet). */
  initialCssBytes: 677944,
};

const KB = 1000;
const BUDGET = {
  /* Main entry JS: baseline + 40 kB gz (U0 itself stays within + 15). */
  entryGz: BASELINE.entryGz + 40 * KB,
  /* Entry plus every chunk it imports statically. */
  initialGz: BASELINE.initialGz + 60 * KB,
  /* Lazy chunks, by manualChunks name. cosmic-forge is measured without
     three, which is its own chunk. */
  chunks: {
    lineage: 70,
    launches: 60,
    "cosmic-field": 14,
    "cosmic-forge": 120,
  },
  /* Data files on disk (raw kB). */
  data: {
    "data/releases/ledger.json": 400,
    "data/releases/ledger-index.json": 40,
    "data/benchmarks/families.json": 180,
    "data/benchmarks/record-families.json": 25,
    "data/availability/status.json": 60,
    "data/availability/models.json": 300,
  },
  cosmicCssLines: 2400,
  /* CSS every page loads: the entry's sheets and those of the chunks it
     imports statically, capped at the baseline's own figure + 10%. */
  initialCssBytes: Math.round(BASELINE.initialCssBytes * 1.1),
  /* A lazy view's own sheets load only on that view, so each has its own cap
     instead of counting against every page (raw kB). */
  lazyCss: {
    lineage: 20,
    launches: 20,
    /* The four secondary views that load on first visit (src/App.tsx
       lazyViews): measured in a lazy build + 25 %, rounded up to a kB. */
    live: 37,
    reviews: 38,
    frontier: 45,
    monitor: 52,
    /* The catalog's galaxy map, lazy before these caps existed: 17,481 B
       measured + 25 %, so a lazy sheet is never left without a cap. */
    galaxy: 22,
  },
  /* What a lazy view's first visit downloads beyond the initial set (gz kB):
     its dynamic entry and every chunk that entry imports statically. A
     named chunk's own size hides the data chunks it pulls in. */
  arrivalGz: {
    live: 16,
    reviews: 17,
    frontier: 20,
    monitor: 29,
    lineage: 110,
    launches: 130,
  },
};

/* Which dynamic entry each lazy cap above belongs to: the module the view
   imports, as the manifest names it (`src`). A dynamic entry without a
   `src` (a manual chunk such as cosmic-field) goes by its chunk name. */
const LAZY_ENTRIES = {
  lineage: "src/components/lineage/BenchmarkGraphView.tsx",
  launches: "src/components/launches/ModelReleasesView.tsx",
  live: "src/components/live/LiveSources.tsx",
  reviews: "src/components/reviews/ReviewWorkspace.tsx",
  frontier: "src/components/frontier/FrontierLab.tsx",
  monitor: "src/components/monitor/AgentMonitor.tsx",
  galaxy: "src/components/galaxy/BenchmarkGalaxy.tsx",
};

const gz = (path) => gzipSync(readFileSync(path), { level: 9 }).length;
const kb = (bytes) => `${(bytes / KB).toFixed(1)} kB`;

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}

/** Strips comments so a word in prose (a ported header) never counts as code. */
const code = (text) =>
  text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");

function measure(dir) {
  const manifestPath = join(dir, ".vite", "manifest.json");
  if (!existsSync(manifestPath))
    throw new Error(
      `no Vite manifest at ${manifestPath}: run npm run build first`,
    );
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  const entries = Object.entries(manifest);
  const [, entry] = entries.find(([, chunk]) => chunk.isEntry) ?? [];
  if (!entry) throw new Error("the manifest has no entry chunk");
  const seen = new Set();
  const visit = (key) => {
    if (seen.has(key)) return;
    seen.add(key);
    for (const next of manifest[key]?.imports ?? []) visit(next);
  };
  const entryKey = entries.find(([, chunk]) => chunk === entry)[0];
  visit(entryKey);
  const initialGz = [...seen]
    .map((key) => manifest[key].file)
    .filter((file) => file.endsWith(".js"))
    .reduce((sum, file) => sum + gz(join(dir, file)), 0);
  const chunks = {};
  for (const [, chunk] of entries)
    if (chunk.name && chunk.file.endsWith(".js"))
      chunks[chunk.name] =
        (chunks[chunk.name] ?? 0) + gz(join(dir, chunk.file));
  const size = (file) => statSync(join(dir, file)).size;
  const initialCss = new Set(
    [...seen].flatMap((key) => manifest[key].css ?? []),
  );
  const initialCssBytes = [...initialCss].reduce(
    (sum, file) => sum + size(file),
    0,
  );
  // Every lazy entry (a dynamic import's target that no page loads up
  // front): what its first load brings beyond the initial set. That is the
  // entry and every chunk it imports statically, transitively; their
  // sheets that no page already loads are its lazy CSS, and their JS its
  // arrival JS. A sheet or chunk two lazy views share counts in each.
  const lazy = {};
  for (const [key, chunk] of entries) {
    if (!chunk.isDynamicEntry || seen.has(key)) continue;
    const closure = new Set();
    const reach = (next) => {
      if (closure.has(next)) return;
      closure.add(next);
      for (const imported of manifest[next]?.imports ?? []) reach(imported);
    };
    reach(key);
    const sheets = new Set(
      [...closure]
        .flatMap((k) => manifest[k]?.css ?? [])
        .filter((file) => !initialCss.has(file)),
    );
    lazy[chunk.src ?? chunk.name ?? key] = {
      file: chunk.file,
      sheets: [...sheets],
      cssBytes: [...sheets].reduce((sum, file) => sum + size(file), 0),
      arrivalGz: [...closure]
        .filter((k) => !seen.has(k) && manifest[k]?.file.endsWith(".js"))
        .reduce((sum, k) => sum + gz(join(dir, manifest[k].file)), 0),
    };
  }
  // Only what Vite emits: public/ (Frontier Pulse's own sheets and fonts)
  // is copied through untouched and has its own owner.
  const files = walk(join(dir, "assets"));
  const cssBytes = files
    .filter((file) => file.endsWith(".css"))
    .reduce((sum, file) => sum + statSync(file).size, 0);
  const fonts = files
    .filter((file) => /ibm-plex-mono-.*\.woff2$/.test(file))
    .map((file) => relative(dir, file));
  return {
    entryGz: gz(join(dir, entry.file)),
    initialGz,
    chunks,
    cssBytes,
    initialCssBytes,
    lazy,
    fonts,
  };
}

function cosmicCssLines() {
  const dir = join(root, "src", "cosmic");
  if (!existsSync(dir)) return 0;
  return walk(dir)
    .filter((file) => file.endsWith(".css"))
    .reduce(
      (sum, file) => sum + readFileSync(file, "utf8").split("\n").length,
      0,
    );
}

function randomUses() {
  const targets = [
    join(root, "src", "cosmic"),
    join(root, "src", "lib", "lineageLayout.ts"),
  ];
  const hits = [];
  for (const target of targets) {
    if (!existsSync(target)) continue;
    const files = statSync(target).isDirectory() ? walk(target) : [target];
    for (const file of files)
      if (
        /\.(ts|tsx)$/.test(file) &&
        /Math\.random\s*\(/.test(code(readFileSync(file, "utf8")))
      )
        hits.push(relative(root, file));
  }
  return hits;
}

const m = measure(dist);
if (measureOnly) {
  console.log(
    JSON.stringify({ ...m, cosmicCssLines: cosmicCssLines() }, null, 2),
  );
  process.exit(0);
}

const rows = [];
const check = (name, value, limit, show = kb) =>
  rows.push({
    name,
    value: show(value),
    limit: show(limit),
    ok: value <= limit,
  });
const skip = (name, why) =>
  rows.push({ name, value: why, limit: "", ok: true });

check("Main entry JS (gz)", m.entryGz, BUDGET.entryGz);
check("Initial JS: entry + static imports (gz)", m.initialGz, BUDGET.initialGz);
for (const [name, limit] of Object.entries(BUDGET.chunks))
  if (name in m.chunks)
    check(`Lazy chunk ${name} (gz)`, m.chunks[name], limit * KB);
  else skip(`Lazy chunk ${name} (gz)`, "skipped: not yet built");
for (const [file, limit] of Object.entries(BUDGET.data)) {
  const path = join(root, file);
  if (existsSync(path)) check(file, statSync(path).size, limit * KB);
  else skip(file, "skipped: not yet built");
}
check(
  "CSS on every page: entry + static imports (raw)",
  m.initialCssBytes,
  BUDGET.initialCssBytes,
);
// Lazy caps never pass by default: a capped entry missing from the build
// fails (a renamed view would otherwise lose its cap without a word), and
// so does a lazy sheet that no cap covers.
const lazyEntry = (id) => m.lazy[LAZY_ENTRIES[id] ?? id];
const missing = (name, id) =>
  rows.push({
    name,
    value: `missing: no dynamic entry ${LAZY_ENTRIES[id] ?? id} in the manifest`,
    limit: "",
    ok: false,
  });
for (const [id, limit] of Object.entries(BUDGET.lazyCss)) {
  const name = `Lazy CSS ${id} (raw)`;
  const entry = lazyEntry(id);
  if (!entry) missing(name, id);
  else if (entry.cssBytes) check(name, entry.cssBytes, limit * KB);
  else skip(name, "no sheet of its own");
}
const capped = new Set(
  Object.keys(BUDGET.lazyCss).map((id) => LAZY_ENTRIES[id] ?? id),
);
for (const [key, entry] of Object.entries(m.lazy))
  if (entry.cssBytes && !capped.has(key))
    rows.push({
      name: `Lazy CSS ${key} (raw)`,
      value: `uncapped lazy CSS: ${key} (${kb(entry.cssBytes)})`,
      limit: "",
      ok: false,
    });
for (const [id, limit] of Object.entries(BUDGET.arrivalGz)) {
  const name = `Arrival JS ${id}: entry + its static imports (gz)`;
  const entry = lazyEntry(id);
  if (!entry) missing(name, id);
  else check(name, entry.arrivalGz, limit * KB);
}
rows.push({
  name: "CSS emitted, all sheets (raw, for information)",
  value: kb(m.cssBytes),
  limit: "",
  ok: true,
});
check(
  "src/cosmic/** CSS lines",
  cosmicCssLines(),
  BUDGET.cosmicCssLines,
  String,
);
const weights = new Set(m.fonts.map((f) => f.match(/-(\d00)-/)?.[1]));
rows.push({
  name: "Plex Mono faces (400 and 700 only)",
  value: [...weights].sort().join(", ") || "none",
  limit: "400, 700",
  ok: weights.has("400") && weights.has("700") && weights.size === 2,
});
const random = randomUses();
rows.push({
  name: "No Math.random in src/cosmic/** or lineageLayout.ts",
  value: random.join(", ") || "none",
  limit: "none",
  ok: random.length === 0,
});

const width = Math.max(...rows.map((row) => row.name.length));
for (const row of rows)
  console.log(
    `${row.ok ? "ok  " : "FAIL"}  ${row.name.padEnd(width)}  ${row.value}${row.limit ? ` (budget ${row.limit})` : ""}`,
  );
console.log(
  `Baseline ${BASELINE.commit}: entry ${kb(BASELINE.entryGz)}, initial ${kb(BASELINE.initialGz)}, CSS ${kb(BASELINE.cssBytes)} (${kb(BASELINE.initialCssBytes)} on every page).`,
);
const failed = rows.filter((row) => !row.ok);
if (failed.length) {
  console.error(`${failed.length} budget(s) exceeded.`);
  process.exit(1);
}

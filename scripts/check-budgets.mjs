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
  /* The front door ("/"): everything it loads before it can be used.
     100 kB until its picture got a lens (glow, depth of field, film), which
     is 4 kB of it. React is two thirds of the rest. */
  frontGz: 105 * KB,
  frontCssBytes: 50 * KB,
  /* Frontier Pulse ("/pulse"): the same, with every release's name in it.
     125 kB until the film got its second half (nine scenes on where a number
     comes from, their words and their figures), which is 10 kB of it. */
  filmGz: 136 * KB,
  filmCssBytes: 50 * KB,
  /* The app behind it (src/product.tsx), which was the entry until the front
     door got its own. Main JS: baseline + 40 kB gz (U0 itself stays within + 15). */
  entryGz: BASELINE.entryGz + 40 * KB,
  /* Entry plus every chunk it imports statically. */
  initialGz: BASELINE.initialGz + 60 * KB,
  /* Lazy chunks, by manualChunks name. cosmic-forge is measured without
     three, which is its own chunk. */
  chunks: {
    lineage: 70,
    launches: 60,
    // Every simple page and essay, and the WebGL stage they are drawn on: one
    // file, fetched once, in place of a chart library.
    story: 48,
    space: 45,
    // The film's solid cells, without three, which is its own chunk.
    solid: 8,
    // The Leaderboard: six pictures and their words; its cells are the film's.
    Board: 16,
    // The pages told on one pinned stage, and the stage itself.
    TaleStage: 6,
    StudioPage: 13,
    AgentsPage: 12,
    // The same job with everything on it, and what it costs with each of the
    // two teams. What both pages show is a chunk of its own, fetched once.
    AgentMonitor: 17,
    RouterPage: 8,
    EvidencePage: 8,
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
    "data/independent/models.json": 80,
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
    story: 20,
    space: 20,
  },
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
  const jsOf = (keys) =>
    [...keys]
      .map((key) => manifest[key].file)
      .filter((file) => file.endsWith(".js"))
      .reduce((sum, file) => sum + gz(join(dir, file)), 0);
  const cssOf = (keys) =>
    [...new Set([...keys].flatMap((key) => manifest[key].css ?? []))].reduce(
      (sum, file) => sum + statSync(join(dir, file)).size,
      0,
    );
  // Each address loads the entry and then its own page (src/main.tsx).
  // (Lazy views import from the product too, so the manifest may list a page
  // as a shared chunk: it is found by its name.)
  const pageOf = (name) => {
    const [key] =
      entries.find(
        ([, chunk]) => chunk.name === name && chunk.file.endsWith(".js"),
      ) ?? [];
    if (!key) throw new Error(`the manifest has no ${name} chunk`);
    return key;
  };
  const entryOnly = [...seen];
  const [front, film] = ["Front", "Film"].map((name) => {
    const page = new Set(entryOnly);
    const walkPage = (key) => {
      if (page.has(key)) return;
      page.add(key);
      for (const next of manifest[key]?.imports ?? []) walkPage(next);
    };
    walkPage(pageOf(name));
    return page;
  });
  const app = manifest[pageOf("product")];
  visit(pageOf("product"));
  const initialGz = jsOf(seen);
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
  // A lazy chunk's sheets that no page already loads.
  const lazyCss = {};
  for (const [, chunk] of entries)
    if (chunk.name && !initialCss.has(chunk.file))
      for (const file of chunk.css ?? [])
        if (!initialCss.has(file))
          lazyCss[chunk.name] = (lazyCss[chunk.name] ?? 0) + size(file);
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
    frontGz: jsOf(front),
    frontCssBytes: cssOf(front),
    filmGz: jsOf(film),
    filmCssBytes: cssOf(film),
    entryGz: gz(join(dir, app.file)),
    initialGz,
    chunks,
    cssBytes,
    initialCssBytes,
    lazyCss,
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

check("Front door JS: entry + static imports (gz)", m.frontGz, BUDGET.frontGz);
check("Front door CSS (raw)", m.frontCssBytes, BUDGET.frontCssBytes);
check("Pulse film JS: entry + static imports (gz)", m.filmGz, BUDGET.filmGz);
check("Pulse film CSS (raw)", m.filmCssBytes, BUDGET.filmCssBytes);
check("App JS (gz)", m.entryGz, BUDGET.entryGz);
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
for (const [name, limit] of Object.entries(BUDGET.lazyCss))
  if (name in m.lazyCss)
    check(`Lazy CSS ${name} (raw)`, m.lazyCss[name], limit * KB);
  else skip(`Lazy CSS ${name} (raw)`, "skipped: no sheet of its own");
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

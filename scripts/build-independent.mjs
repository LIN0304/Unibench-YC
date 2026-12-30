#!/usr/bin/env node
/*
 * One file of what people outside the AI companies measured, joined with what
 * each model costs:
 *
 *   node scripts/build-independent.mjs --epoch benchmark_data.zip --metr benchmark_results_1_1.yaml
 *   node scripts/build-independent.mjs --check
 *
 * Epoch AI ran every test here itself, the same way for every model, so its
 * numbers for one test compare. Only its own runs are read: the files it
 * collected from others (*_external.csv) keep those owners' licences.
 * METR's task lengths come from METR's own file. Prices are typed in from the
 * makers' price pages (prices.json), never converted between currencies.
 * Nothing is averaged: a model stands at the best setting Epoch ran, by name.
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { unzipSync } from "fflate";
import { createServer } from "vite";

const root = new URL("..", import.meta.url);
// The site's own rule for how far back "recent" reaches.
const server = await createServer({
  root: fileURLToPath(root),
  configFile: false,
  appType: "custom",
  logLevel: "error",
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
});
const { recentRange } = await server.ssrLoadModule("/src/lib/releasePace.ts");
await server.close();

const read = (path) => JSON.parse(readFileSync(new URL(path, root), "utf8"));
const OUT = "data/independent/models.json";
const prices = read("data/independent/prices.json");

/** Short name, what it asks, how many tasks, and Epoch's page for it. */
const TESTS = [
  [
    "maths",
    "frontiermath_tiers_1_3_v2",
    "Hard maths",
    "FrontierMath, tiers 1 to 3",
    "Problems written by mathematicians. Many take an expert hours.",
    "frontiermath-tiers-1-3-v2",
  ],
  [
    "research",
    "frontiermath_tier_4_v2",
    "Research maths",
    "FrontierMath, tier 4",
    "Research-level problems. Some take an expert days.",
    "frontiermath-tier-4-v2",
  ],
  [
    "contest",
    "otis_mock_aime_2024_2025",
    "Contest maths",
    "OTIS Mock AIME",
    "45 school contest problems.",
    "otis-mock-aime-2024-2025",
  ],
  [
    "science",
    "gpqa_diamond",
    "Science",
    "GPQA Diamond",
    "198 expert questions in biology, chemistry and physics.",
    "gpqa-diamond",
  ],
  [
    "facts",
    "simpleqa_verified",
    "Facts",
    "SimpleQA Verified",
    "1,000 short questions with one right answer, from memory.",
    "simple-qa-verified",
  ],
  [
    "program",
    "mirrorcode",
    "Coding",
    "MirrorCode",
    "Rebuild a whole program without seeing its code.",
    "mirrorcode",
  ],
  [
    "chess",
    "chess_puzzles",
    "Chess",
    "Chess Puzzles",
    "100 new positions, one best move each.",
    "chess-puzzles",
  ],
  [
    "game",
    "mystery_game_puzzles",
    "Unknown game",
    "Mystery Game Puzzles",
    "100 positions from a game Epoch keeps secret.",
    "mystery-game-puzzles",
  ],
  [
    "furniture",
    "furniture_assembly",
    "Seeing",
    "Furniture Assembly",
    "Find the mistake in a photo of half-built furniture.",
    "furniture-assembly",
  ],
  [
    "learning",
    "ebr_bench",
    "Learning",
    "EBR-bench",
    "Get better at a little-known board game by playing it.",
    "ebr-bench",
  ],
];
const MAKERS = {
  "Z.ai (Zhipu AI)": "Z.ai",
  "Google DeepMind": "Google",
  "Google DeepMind,Google": "Google",
  "Meta AI": "Meta",
  Moonshot: "Moonshot AI",
  Nvidia: "NVIDIA",
  "Thinking Machines": "Thinking Machines Lab",
  xAI: "SpaceXSI",
  "Microsoft Research": "Microsoft",
  "Allen Institute for AI": "Ai2",
};
/** One made by several stands with the first that is named, as in the list since ChatGPT. */
const makerOf = (organization) => {
  const [first] = organization.split(",");
  return MAKERS[first] ?? first;
};
/** METR's names for models Epoch ran too. */
const METR = {
  gpt_4: "GPT-4 (Mar 2023)",
  gpt_4o_inspect: "GPT-4o (May 2024)",
  claude_3_5_sonnet_20241022_inspect: "Claude 3.5 Sonnet (October 2024)",
  o1_inspect: "o1",
  claude_3_7_sonnet_inspect: "Claude 3.7 Sonnet",
  o3_inspect: "o3",
  claude_4_opus_inspect: "Claude Opus 4",
  claude_4_1_opus_inspect: "Claude Opus 4.1",
  gpt_5_2025_08_07_inspect: "GPT-5",
  gemini_3_pro: "Gemini 3 Pro",
  claude_opus_4_5_inspect: "Claude Opus 4.5",
  gpt_5_2: "GPT-5.2",
  claude_opus_4_6_inspect: "Claude Opus 4.6",
  gemini_3_1_pro: "Gemini 3.1 Pro",
  gpt_5_4: "GPT-5.4",
};

const plain = (name) => name.toLowerCase().replace(/[^a-z0-9.]/g, "");
const round = (n, digits) => Number(n.toFixed(digits));
const fail = (why) => {
  console.error(`independent data: ${why}`);
  process.exitCode = 1;
};

function rowsOf(text) {
  const rows = [[""]];
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    const row = rows.at(-1);
    if (quoted) {
      if (c !== '"') row[row.length - 1] += c;
      else if (text[i + 1] === '"') row[row.length - 1] += text[(i += 1)];
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ",") row.push("");
    else if (c === "\n") rows.push([""]);
    else if (c !== "\r") row[row.length - 1] += c;
  }
  const [head, ...body] = rows;
  return body
    .filter((row) => row.length === head.length)
    .map((row) => Object.fromEntries(head.map((name, i) => [name, row[i]])));
}

/** "gpt-6-astra_xhigh" ran at the setting "xhigh". */
function settingOf(version) {
  const last = version.includes("_") ? version.split("_").at(-1) : "";
  if (last === "promax") return "pro, max";
  if (/^\d+K$/.test(last)) return `${last.toLowerCase()} thinking`;
  return /^(none|minimal|low|medium|high|xhigh|max)$/.test(last) ? last : "";
}

/** METR's file is flat YAML: a model, then its metrics by indentation. */
function horizonsOf(text) {
  const found = {};
  const path = [];
  for (const line of text.split("\n")) {
    const hit = /^( *)([\w.]+):\s*(.*)$/.exec(line);
    if (!hit) continue;
    const depth = hit[1].length / 2;
    path.length = depth;
    path[depth] = hit[2];
    const [, model, , metric, part] = path;
    if (depth === 4 && metric === "p50_horizon_length")
      (found[model] ??= {})[part] = Number(hit[3]);
  }
  return found;
}

function build(zipPath, metrPath) {
  const zip = readFileSync(zipPath);
  const files = unzipSync(new Uint8Array(zip));
  const csv = (name) => rowsOf(new TextDecoder().decode(files[`${name}.csv`]));
  const known = new Map(
    csv("model_metadata").map((row) => [row.model_version, row]),
  );
  const models = new Map();
  TESTS.forEach(([test, file]) => {
    for (const row of csv(file)) {
      const version = row["Model version"];
      const about = known.get(version);
      const name = about?.model_group;
      const value = row["Best score (across scorers)"];
      if (!name || !value || !row["Release date"] || !row.Organization)
        continue;
      // The same model squeezed smaller, and systems nobody can use.
      if (/GGUF|INT4|QAT/.test(name) || about.accessibility === "Unreleased")
        continue;
      const model = models.get(name) ?? {
        name,
        maker: makerOf(row.Organization),
        date: row["Release date"],
        ...(/^Open weights/.test(about.accessibility) && { open: true }),
        scores: {},
      };
      models.set(name, model);
      if (row["Release date"] < model.date) model.date = row["Release date"];
      const run = [
        round(Number(value) * 100, 1),
        row.stderr ? round(Number(row.stderr) * 100, 1) : null,
        // A run that may hand over to another model counts only alone.
        [settingOf(version), /fallback/.test(version) && "with fallback"]
          .filter(Boolean)
          .join(", "),
      ];
      const old = model.scores[test];
      const alone = (r) => !r[2].includes("fallback");
      if (!old || (alone(run) === alone(old) ? run[0] > old[0] : alone(run)))
        model.scores[test] = run;
    }
  });

  const metr = readFileSync(metrPath, "utf8");
  const horizons = horizonsOf(metr);
  for (const [id, name] of Object.entries(METR)) {
    const model = models.get(name);
    const p50 = horizons[id];
    if (!model || !p50)
      return fail(`METR's ${id} has no partner: ${name} ${!!model} ${!!p50}`);
    model.minutes = [p50.estimate, p50.ci_low, p50.ci_high].map((n) =>
      round(n, 1),
    );
  }
  for (const [name, price] of Object.entries(prices.models)) {
    const model = models.get(name);
    if (!model) return fail(`no Epoch run for the priced model ${name}`);
    model.price = price;
    if (prices.notes[name]) model.priceNote = prices.notes[name];
  }
  const ours = new Map(
    read("data/scores/frontier.json").models.map((m) => [plain(m.name), m.id]),
  );
  for (const model of models.values()) {
    const id = ours.get(plain(model.name));
    if (id) model.id = id;
  }
  const list = [...models.values()].sort(
    (a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name),
  );
  return {
    readAt: prices.readAt,
    pricePages: Object.fromEntries(
      Object.entries(prices.sources).map(([id, { name, url, readAt }]) => [
        id,
        { name, url, readAt },
      ]),
    ),
    recent: recentRange(
      list.map((m) => m.date),
      list.at(-1).date,
    ),
    sources: {
      epoch: {
        name: "Epoch AI",
        url: "https://epoch.ai/benchmarks",
        licence: "CC BY 4.0",
        sha256: createHash("sha256").update(zip).digest("hex"),
      },
      metr: {
        name: "METR",
        url: "https://metr.org/time-horizons/",
        licence: "CC BY 4.0",
        sha256: createHash("sha256").update(metr).digest("hex"),
      },
    },
    tests: TESTS.map(([id, , label, name, what, page]) => ({
      id,
      label,
      name,
      what,
      url: `https://epoch.ai/benchmarks/${page}`,
    })),
    models: list,
  };
}

const print = (data) =>
  JSON.stringify({ ...data, models: [] }, null, 1).replace(
    '"models": []',
    `"models": [\n${data.models.map((m) => `  ${JSON.stringify(m)}`).join(",\n")}\n ]`,
  ) + "\n";

function check() {
  const data = read(OUT);
  const names = new Set();
  const tests = new Set(data.tests.map((t) => t.id));
  let last = "";
  for (const model of data.models) {
    const { name, date, scores, price, minutes } = model;
    if (names.has(name)) fail(`${name} is listed twice`);
    names.add(name);
    if (!/^\d{4}-\d\d-\d\d$/.test(date) || date < last)
      fail(`${name} is out of order or has no whole date`);
    last = date;
    if (!Object.keys(scores).length) fail(`${name} has no result`);
    for (const [test, [value, error, setting]] of Object.entries(scores))
      if (
        !tests.has(test) ||
        !(value >= 0 && value <= 100) ||
        !(error === null || error >= 0) ||
        typeof setting !== "string"
      )
        fail(`${name} on ${test} is not a score`);
    if (String(price) !== String(prices.models[name]))
      fail(`${name}'s price is not the one in prices.json`);
    if (minutes && !(minutes[1] <= minutes[0] && minutes[0] <= minutes[2]))
      fail(`${name}'s task length is outside its own range`);
  }
  for (const name of Object.keys(prices.models))
    if (!names.has(name)) fail(`${name} has a price and no result`);
  const recent = recentRange(
    data.models.map((m) => m.date),
    last,
  );
  if (JSON.stringify(recent) !== JSON.stringify(data.recent))
    fail("the recent range is not the one the rule gives");
  if (!process.exitCode)
    console.log(
      `independent data: ${data.models.length} models, ${recent.releases} since ${recent.from}, ${Object.keys(prices.models).length} with a price`,
    );
}

const arg = (name) => process.argv[process.argv.indexOf(name) + 1];
if (process.argv.includes("--check")) check();
else {
  const data = build(arg("--epoch"), arg("--metr"));
  if (data) {
    writeFileSync(new URL(OUT, root), print(data));
    check();
  }
}

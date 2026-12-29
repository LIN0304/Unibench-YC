/*
 * The newest benchmark results, from the file Epoch AI rebuilds every day
 * (https://epoch.ai/benchmarks, CC BY 4.0: credit them wherever it shows).
 *
 * Rules:
 * - a test is read only when Epoch's own metadata names its score column and
 *   scale, or when Epoch ran it itself. No column is guessed;
 * - a model is one row per test: its best setting ("high", "max") counts;
 * - a test with a newer edition, or without a model of the last half year, is
 *   out: this list is about what is new.
 */
import { strFromU8, unzipSync } from "fflate";

export const EPOCH_URL = "https://epoch.ai/data/benchmark_data.zip";
const TIMEOUT_MS = 15000;
const HALF_YEAR_MS = 183 * 86400000;
/** Best models kept per test; a picture shows fewer. */
const KEPT = 10;
/** Epoch's own runs all keep their score in this column. */
const OWN_SCORE = "Best score (across scorers)";

const COMPANIES = {
  "Google DeepMind": "Google",
  "Meta AI": "Meta",
  Moonshot: "Moonshot AI",
  Nvidia: "NVIDIA",
  "Thinking Machines": "Thinking Machines Lab",
  xAI: "SpaceXSI",
  "Xiaomi Corp": "Xiaomi",
  "Z.ai (Zhipu AI)": "Z.ai",
  "Inception Labs": "Inception",
};

/** CSV rows as objects. Quoted fields may hold commas, quotes and lines. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') field += text[(i += 1)];
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n") {
      rows.push([...row, field]);
      row = [];
      field = "";
    } else if (c !== "\r") field += c;
  }
  if (field || row.length) rows.push([...row, field]);
  const [head = [], ...body] = rows;
  return body.map((cells) =>
    Object.fromEntries(head.map((name, i) => [name, cells[i] ?? ""])),
  );
}

const squash = (text) => text.toLowerCase().replace(/[^a-z0-9]/g, "");
const company = (text) => {
  const first = text.split(",")[0].trim();
  return COMPANIES[first] ?? (first || "Unknown");
};
const isDay = (text) => /^\d{4}-\d{2}-\d{2}$/.test(text ?? "");
const latest = (days) => days.filter(isDay).sort().at(-1) ?? null;
/** "FrontierMath-Tier-4-v2-Private" is a file's name, not a test's. */
const plain = (name) =>
  name.startsWith("FrontierMath-")
    ? name
        .replace(/-Private$/, "")
        .replace(/-(v\d+)$/, " $1")
        .replace(/^FrontierMath-(Tiers?-)?/, (_, tier) =>
          tier ? `FrontierMath ${tier.slice(0, -1)} ` : "FrontierMath ",
        )
    : name;

/** The zip's files as the tests and the index the bot shows. */
export function readEpoch(files, now = Date.now()) {
  const table = (name) => {
    if (!files[name]) throw new Error(`Epoch's file has no ${name}`);
    return parseCsv(strFromU8(files[name]));
  };
  const about = new Map(
    table("model_metadata.csv").map((row) => [row.model_version, row]),
  );
  const metadata = table("benchmark_metadata.csv");
  const known = new Set(metadata.map((row) => row.source_file));
  const tests = [];
  const read = (file, column, scale, test) => {
    const best = new Map();
    for (const row of table(file)) {
      const model = about.get(row["Model version"]);
      const name = model?.model_group || model?.display_name;
      const score = Number(row[column]) * scale * 100;
      if (!name || row[column] === "" || !(score >= 0 && score <= 100))
        continue;
      const out = isDay(row["Release date"]) ? row["Release date"] : model.date;
      const ran = (row["Started at"] || row["Run date"] || "").slice(0, 10);
      const had = best.get(name);
      best.set(name, {
        model: name,
        company: company(row.Organization || model.organization),
        score: Math.max(had?.score ?? 0, Math.round(score * 10) / 10),
        out: isDay(out) ? out : null,
        ran: latest([had?.ran, ran]),
      });
    }
    // Level scores: the newer model first.
    const rows = [...best.values()].sort(
      (a, b) =>
        b.score - a.score ||
        (b.out ?? "").localeCompare(a.out ?? "") ||
        a.model.localeCompare(b.model),
    );
    const until = latest(rows.map((row) => row.out));
    if (rows.length < 3 || !until || now - Date.parse(until) > HALF_YEAR_MS)
      return;
    const place = (row) => 1 + rows.filter((r) => r.score > row.score).length;
    // What came last: the newest run, and among those the newest model.
    const newest = rows.reduce((a, b) =>
      `${b.ran ?? ""}${b.out}` > `${a.ran ?? ""}${a.out}` ? b : a,
    );
    tests.push({
      id: file.replace(/(_external)?\.csv$/, ""),
      name: plain(test.benchmark),
      ran: latest(rows.map((row) => row.ran)),
      until,
      count: rows.length,
      rows: rows.slice(0, KEPT).map((row) => ({ ...row, place: place(row) })),
      newest: { ...newest, place: place(newest) },
    });
  };
  for (const test of metadata)
    if (test.source_file && files[test.source_file] && !test.superseded_by)
      read(test.source_file, test.score_column, Number(test.scale) || 1, test);
  for (const file of Object.keys(files)) {
    if (known.has(file) || file.includes("/") || !file.endsWith(".csv"))
      continue;
    const test = metadata.find(
      (row) => squash(row.benchmark) === squash(file.slice(0, -4)),
    );
    const [first] = test && !test.superseded_by ? table(file) : [];
    if (first?.[OWN_SCORE] !== undefined) read(file, OWN_SCORE, 1, test);
  }
  if (tests.length < 10) throw new Error("Epoch's file has too few tests");
  const day = (test) => test.ran ?? test.until;
  return {
    tests: tests.sort(
      (a, b) => day(b).localeCompare(day(a)) || a.name.localeCompare(b.name),
    ),
    index: table("epoch_capabilities_index/eci_scores.csv")
      .filter((row) => Number(row.eci) > 0 && isDay(row.date))
      .map((row) => ({
        model: row["Display name"],
        company: company(row.Organization),
        score: Math.round(Number(row.eci)),
        out: row.date,
      })),
  };
}

/** The results, fetched. `memory` keeps the last good answer. */
export async function loadTests({ fetch: get = fetch, memory = {} } = {}) {
  try {
    const response = await get(EPOCH_URL, {
      headers: memory.etag ? { "if-none-match": memory.etag } : {},
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status !== 304) {
      if (!response.ok) throw new Error(`Epoch answered ${response.status}`);
      const files = unzipSync(new Uint8Array(await response.arrayBuffer()), {
        filter: ({ name, originalSize }) =>
          name.endsWith(".csv") && originalSize < 2e6,
      });
      memory.data = readEpoch(files);
      memory.etag = response.headers.get("etag") ?? "";
    }
    return { ...memory.data, ok: true, checkedAt: new Date().toISOString() };
  } catch (error) {
    if (!memory.data) throw error;
    return { ...memory.data, ok: false, checkedAt: new Date().toISOString() };
  }
}

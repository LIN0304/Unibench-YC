// The app loads data/releases/model-dates.json instead of the whole release
// ledger: the confirmed release date of every scored model, and how far back
// "recent" reaches (src/lib/releasePace.ts). This writes it from the ledger
// index and the score files, with the site's own code.
// Usage: node scripts/build-model-dates.mjs [--check]
import { readFileSync, writeFileSync } from "node:fs";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
const target = `${root}data/releases/model-dates.json`;
const server = await createServer({
  root,
  configFile: false,
  appType: "custom",
  logLevel: "error",
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
});
const [{ recentRange }, { loadLedgerIndex }, scores] = await Promise.all(
  ["releasePace", "releases", "modelScores"].map((name) =>
    server.ssrLoadModule(`/src/lib/${name}.ts`),
  ),
);
const { entries } = await loadLedgerIndex();
await server.close();

const confirmed = new Map(
  entries
    .filter((e) => e.placementCheck === "confirmed" && e.placementDate)
    .map((e) => [e.id, e.placementDate]),
);
const dates = {};
for (const { id, releasedAt } of scores.frontierModels) {
  const date = confirmed.get(id) ?? releasedAt;
  if (date) dates[id] = date;
}
// The range ends at the newest model with a published number.
const scored = new Set(
  scores.scoreObservations
    .filter((o) => o.value !== null)
    .map((o) => o.modelId),
);
const newest = Object.entries(dates)
  .filter(([id, date]) => scored.has(id) && date.length > 7)
  .map(([, date]) => date)
  .sort()
  .at(-1);
const output = `${JSON.stringify(
  {
    recent: recentRange([...confirmed.values()], newest),
    dates: Object.fromEntries(Object.entries(dates).sort()),
  },
  null,
  1,
)}\n`;

if (process.argv.includes("--check")) {
  let current = "";
  try {
    current = readFileSync(target, "utf8");
  } catch {
    /* Reported below as out of date. */
  }
  if (current !== output) {
    console.error(
      "data/releases/model-dates.json is out of date; run npm run data:dates",
    );
    process.exit(1);
  }
  console.log("data/releases/model-dates.json is current");
} else {
  writeFileSync(target, output);
  console.log(`wrote data/releases/model-dates.json (${output.length} bytes)`);
}

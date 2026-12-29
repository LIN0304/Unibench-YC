// The front door loads src/front/data.json instead of every report. This
// writes it from the reports themselves, with the dashboard's own helpers
// (src/front/source.ts), loaded the way the site loads them.
// Usage: node scripts/build-front.mjs [--check]
import { readFileSync, writeFileSync } from "node:fs";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
const target = `${root}src/front/data.json`;
const server = await createServer({
  root,
  configFile: false,
  appType: "custom",
  logLevel: "error",
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
});
const { frontData } = await server.ssrLoadModule("/src/front/source.ts");
await server.close();
const output = `${JSON.stringify(frontData, null, 1)}\n`;

if (process.argv.includes("--check")) {
  let current = "";
  try {
    current = readFileSync(target, "utf8");
  } catch {
    /* Reported below as out of date. */
  }
  if (current !== output) {
    console.error("src/front/data.json is out of date; run npm run data:front");
    process.exit(1);
  }
  console.log("src/front/data.json is current");
} else {
  writeFileSync(target, output);
  console.log(`wrote src/front/data.json (${output.length} bytes)`);
}

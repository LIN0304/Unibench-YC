// The front door and Frontier Pulse load a data.json of their own instead of
// every report, and the simple Overview opens on a board of its own. This
// writes all three from the reports themselves, with the dashboard's own
// helpers (source.ts beside each page), loaded as the site does.
// Usage: node scripts/build-front.mjs [--check]
import { readFileSync, writeFileSync } from "node:fs";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
const server = await createServer({
  root,
  configFile: false,
  appType: "custom",
  logLevel: "error",
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
});
const [{ frontData, boards }, { pulseData }] = await Promise.all(
  ["front", "pulse"].map((page) =>
    server.ssrLoadModule(`/src/${page}/source.ts`),
  ),
);
await server.close();

for (const [name, data] of [
  ["src/front/data.json", frontData],
  ["src/story/boards.json", boards],
  ["src/pulse/data.json", pulseData],
]) {
  const target = `${root}${name}`;
  const output = `${JSON.stringify(data, null, 1)}\n`;
  if (process.argv.includes("--check")) {
    let current = "";
    try {
      current = readFileSync(target, "utf8");
    } catch {
      /* Reported below as out of date. */
    }
    if (current !== output) {
      console.error(`${name} is out of date; run npm run data:front`);
      process.exit(1);
    }
    console.log(`${name} is current`);
  } else {
    writeFileSync(target, output);
    console.log(`wrote ${name} (${output.length} bytes)`);
  }
}

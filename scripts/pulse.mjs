// Keep the committed Pulse page in step with the reviewed data before a dev server or build.
//
// With Rust 1.88 or later, `unibench build-pulse` regenerates public/continuum from the data.
// Without it (the Vercel build image has no Rust toolchain) the committed page is used only
// if it was generated from exactly the data files now present: the page records each
// input's SHA-256, so a deployment fails instead of serving figures from older data.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import process from "node:process";

const root = new URL("../", import.meta.url);
const MINIMUM_RUST = [1, 88];
const cargo = spawnSync("cargo", ["--version"], { encoding: "utf8" });
const version =
  cargo.status === 0 ? /^cargo (\d+)\.(\d+)/.exec(cargo.stdout) : null;
const [major, minor] = version
  ? [Number(version[1]), Number(version[2])]
  : [0, 0];
const usable =
  major > MINIMUM_RUST[0] ||
  (major === MINIMUM_RUST[0] && minor >= MINIMUM_RUST[1]);

if (usable) {
  const build = spawnSync(
    "cargo",
    ["run", "--quiet", "--release", "-p", "unibench", "--", "build-pulse"],
    { cwd: root, stdio: "inherit" },
  );
  process.exit(build.status ?? 1);
}

const page = readFileSync(new URL("public/continuum/pulse.html", root), "utf8");
const embedded = page.match(
  /<script type="application\/json" id="snapshot-data">([\s\S]*?)<\/script>/,
);
if (!embedded) {
  console.error(
    "public/continuum/pulse.html has no snapshot data; run npm run build:pulse with Rust installed.",
  );
  process.exit(1);
}
const recorded = new Map(
  JSON.parse(embedded[1]).manifest.integration.inputFiles.map(
    ({ path, sha256 }) => [path, sha256],
  ),
);
const inputs = [
  ...readdirSync(new URL("data/scores/", root))
    .filter((name) => name.endsWith(".json"))
    .map((name) => `data/scores/${name}`),
  "data/frontier/registry.json",
  "data/pricing/models.json",
  "data/live/source-registry.json",
];
const digest = (path) =>
  createHash("sha256")
    .update(readFileSync(new URL(path, root)))
    .digest("hex");
const reason = version
  ? `cargo ${major}.${minor} is older than the ${MINIMUM_RUST.join(".")} this project needs`
  : "Rust is not installed";
const stale = [
  ...inputs.filter((path) => recorded.get(path) !== digest(path)),
  ...[...recorded.keys()].filter((path) => !inputs.includes(path)),
];
if (stale.length > 0) {
  console.error(
    `The committed Pulse page was generated from different data (${stale.join(", ")}).\n` +
      `${reason}. Run npm run build:pulse with Rust ${MINIMUM_RUST.join(".")} or later and commit public/continuum.`,
  );
  process.exit(1);
}
console.log(
  `Pulse page matches its ${recorded.size} input files (${reason}, so it was not regenerated).`,
);

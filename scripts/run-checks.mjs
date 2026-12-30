#!/usr/bin/env node
/*
 * Data checks for the cosmic redesign's generated files (SPEC §7.5), run by
 * `npm run check:data` after the existing importers' checks. Each script
 * re-derives its output in memory and diffs it against the committed file.
 *
 * The scripts are written by later units (U3 and U4); one that does not
 * exist yet prints "skipped: not yet built" and does not fail the run. U19
 * removes that tolerance once every script has landed.
 */
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const CHECKS = [
  "scripts/import-history.py",
  "scripts/build-release-ledger.py",
  "scripts/build-benchmark-families.py",
  "scripts/build-lives.py",
  "scripts/check-api-availability.py",
];

let failed = 0;
for (const script of CHECKS) {
  if (!existsSync(join(root, script))) {
    console.log(`${script} --check: skipped: not yet built`);
    continue;
  }
  const run = spawnSync("python3", [script, "--check"], {
    cwd: root,
    stdio: "inherit",
  });
  if (run.status !== 0) {
    failed += 1;
    console.error(`${script} --check: failed (exit ${run.status})`);
  } else console.log(`${script} --check: ok`);
}
process.exit(failed ? 1 : 0);

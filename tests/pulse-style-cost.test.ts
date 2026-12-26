import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const dir = join(process.cwd(), "public/continuum/pulse");

describe("Frontier Pulse style cost", () => {
  // A rule that asks for "no class at all" makes every class change on the
  // page restyle every element of that tag, in every chapter: it was the
  // largest single cost of a chapter change. Name the part instead.
  it("no style rule matches on the class attribute itself", () => {
    const found = readdirSync(dir)
      .filter((file) => file.endsWith(".css"))
      .flatMap((file) =>
        readFileSync(join(dir, file), "utf8")
          .replace(/\/\*[\s\S]*?\*\//g, "")
          .split("\n")
          .filter((line) => /\[class[\]~|^$*=]/.test(line))
          .map((line) => `${file}: ${line.trim()}`),
      );
    expect(found).toEqual([]);
  });
});

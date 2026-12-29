import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EvidenceMark } from "../src/components/evidence/EvidenceMark";

// The marks take their fill and stroke from one rule of evidence.css. A shape
// that rule does not name is drawn black on black, so what each page draws and
// what the rule names must stay the same.
const css = readFileSync("src/components/evidence/evidence.css", "utf8");
const styled = /\.ev-mark :is\(([^)]+)\)/.exec(css)![1].split(/,\s*/);
const shapes = (markup: string) => [
  ...new Set(
    [...markup.matchAll(/<([a-z]+)/g)]
      .map((tag) => tag[1])
      .filter((tag) => !["svg", "title"].includes(tag)),
  ),
];
const STATES = [
  "numeric",
  "not-reported",
  "unlabeled-chart-point",
  "not-applicable",
  "absent",
] as const;

describe("evidence marks", () => {
  it("are drawn in shapes the stylesheet paints", () => {
    for (const state of STATES)
      for (const shape of shapes(
        renderToStaticMarkup(createElement(EvidenceMark, { state })),
      ))
        expect(styled, state).toContain(shape);
  });

  it("are the same shapes in Frontier Pulse, under the same stylesheet", () => {
    const pulse = readFileSync("public/continuum/integration.js", "utf8");
    const from = pulse.indexOf("kit.evidenceMark = ");
    const drawn = shapes(pulse.slice(from, pulse.indexOf("};", from)));
    expect(drawn.length).toBeGreaterThan(0);
    for (const shape of drawn) expect(styled).toContain(shape);
    expect(readFileSync("public/continuum/pulse/evidence.css", "utf8")).toBe(
      css,
    );
  });
});

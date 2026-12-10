import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { firstPlaceModules, firstPlaceScript } from "../src/firstPlace";

const root = new URL("../", import.meta.url);
const app = readFileSync(new URL("src/App.tsx", root), "utf8");

/** App's lazy views: constant name -> module path from the project root. */
function lazyViews() {
  const views = new Map<string, string>();
  for (const [, name, path] of app.matchAll(
    /const (\w+) = lazyView\(\s*"[^"]*",\s*\(\) =>\s*import\("\.\/([^"]+)"\)/g,
  ))
    views.set(name, `src/${path}.tsx`);
  return views;
}

/** App's placeCode: view -> the module paths of the lazy views it renders. */
function placeCode() {
  // The object after "= {" (the type annotation has braces of its own).
  const block = app.match(/const placeCode\b[^=]*= \{\n([\s\S]*?)\n\};/);
  if (!block) throw new Error("placeCode not found in App.tsx");
  const views = lazyViews();
  const places: Record<string, string[]> = {};
  for (const [, view, parts] of block[1].matchAll(
    /^\s*(\w+): \[([^\]]*)\],?$/gm,
  ))
    places[view] = parts
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const path = views.get(part);
        if (!path) throw new Error(`${part} is not a lazyView in App.tsx`);
        return path;
      });
  return places;
}

/** Runs the inline script for a query string; returns what it wrote. */
function write(script: string, search: string) {
  const written: string[] = [];
  runInNewContext(script, {
    location: { search },
    URLSearchParams,
    document: { write: (html: string) => written.push(html) },
  });
  return written.join("");
}

describe("first place", () => {
  it("lists exactly the modules App loads on first use, place by place", () => {
    expect(Object.keys(placeCode()).length).toBeGreaterThan(0);
    expect(placeCode()).toEqual(firstPlaceModules);
  });

  it("names modules that exist", () => {
    for (const modules of Object.values(firstPlaceModules))
      for (const module of modules)
        expect(existsSync(new URL(module, root)), module).toBe(true);
  });

  const script = firstPlaceScript(
    {
      model: ["/assets/ModelCard-a1.js"],
      observatory: [
        "/assets/KineticObservatory-b2.js",
        "/assets/EvidenceStrata-c3.js",
      ],
    },
    { model: ["/assets/shared-d4.js"] },
  );

  it("writes a place's preloads, then its module scripts in order", () => {
    expect(write(script, "?view=model&model=gpt-5-6-sol")).toBe(
      '<link rel="modulepreload" crossorigin href="/assets/shared-d4.js">' +
        '<script type="module" crossorigin src="/assets/ModelCard-a1.js"></script>',
    );
    expect(write(script, "?view=observatory")).toBe(
      '<script type="module" crossorigin src="/assets/KineticObservatory-b2.js"></script>' +
        '<script type="module" crossorigin src="/assets/EvidenceStrata-c3.js"></script>',
    );
  });

  it("writes nothing for a place in the entry, no place, or a name that is not a place", () => {
    for (const search of [
      "",
      "?view=dashboard",
      "?view=",
      "?view=__proto__",
      "?view=constructor",
      "?view=toString",
      "?view=<script>alert(1)</script>",
    ])
      expect(write(script, search), search).toBe("");
  });

  it("never contains a closing tag sequence that would end its own script element", () => {
    expect(script).not.toContain("</");
  });
});

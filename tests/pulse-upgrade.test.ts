import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Frontier Pulse upgrade: the contracts that hold by construction (spec
// .cache/pulse-design/PULSE-SPEC.md §8.3). The browser behaviour is in
// tests/e2e/pulse-upgrade.spec.ts; these read the shipped files only.

const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const PULSE = "public/continuum/pulse/";
const pulseFiles = readdirSync(new URL(PULSE, root)).sort();
// The previous integration.css, cut verbatim at its banners. Frozen: this
// test reports what they contain but never fails on them (§2.1).
const LEGACY = /^0[0-8]-.*\.css$/;

const stripCss = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
// Comments only: a "//" that follows a colon (a URL in a string) is kept.
const stripJs = (js: string) =>
  js.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[\s;{}(),])\/\/.*$/gm, "$1");

/** The custom properties declared in the first block that `head` opens. */
function declarations(css: string, head: string): Map<string, string> {
  const source = stripCss(css);
  const start = source.indexOf(head);
  expect(start, `block "${head}"`).toBeGreaterThanOrEqual(0);
  const open = source.indexOf("{", start);
  const close = source.indexOf("}", open);
  const out = new Map<string, string>();
  for (const part of source.slice(open + 1, close).split(";")) {
    const match = /^\s*(--[\w-]+)\s*:\s*([\s\S]+?)\s*$/.exec(part);
    if (match) out.set(match[1], match[2].replace(/\s+/g, " "));
  }
  return out;
}

/** Each `:is(…)` / `:where(…)` argument list, parentheses balanced. */
function isArguments(source: string): string[] {
  const out: string[] = [];
  for (const match of source.matchAll(/:(?:is|where)\(/g)) {
    let depth = 1;
    let at = match.index! + match[0].length;
    const from = at;
    while (at < source.length && depth > 0) {
      if (source[at] === "(") depth += 1;
      else if (source[at] === ")") depth -= 1;
      at += 1;
    }
    out.push(source.slice(from, at - 1));
  }
  return out;
}

describe("Pulse system tokens", () => {
  // The motion grammar and the break tokens are the dashboard's, so the
  // evidence primitives and every timing mean the same thing in the story.
  const shared = (name: string) =>
    /^--(motion-|ease-|ev-|z-)/.test(name) ||
    name === "--hang-lane" ||
    name === "--focus-ring";

  it("equal src/polish.css §1, name for name", () => {
    const pulse = declarations(read(`${PULSE}10-system.css`), ":root, body");
    const polish = declarations(read("src/polish.css"), ":root");
    const names = [...pulse.keys()].filter(shared);
    expect(names.length).toBeGreaterThanOrEqual(20);
    for (const name of names)
      expect(pulse.get(name), name).toBe(polish.get(name));
    // And the other way: no shared token of the dashboard is missing here.
    for (const name of [...polish.keys()].filter(shared))
      expect(pulse.has(name), `${name} in 10-system.css`).toBe(true);
  });

  // Pulse stands on the dashboard's cosmic ground (docs/COSMIC.md): one dark
  // theme, its colours and type taken from the dashboard's tokens by name.
  it("equal src/cosmic/tokens.css, colour for colour", () => {
    const pulse = declarations(
      read(`${PULSE}95-cosmic.css`),
      ":root, body, body[data-tone]",
    );
    const cosmic = declarations(read("src/cosmic/tokens.css"), ":root");
    const names =
      "bg surface surface-raised surface-sunken plate muted ember-text ember flare hot lock lock-ink rule-hi rule-lo line-mark".split(
        " ",
      );
    for (const name of names) {
      expect(cosmic.get(`--${name}`), name).toBeDefined();
      expect(pulse.get(`--${name}`), name).toBe(cosmic.get(`--${name}`));
    }
    // The story's own names for the dashboard's text inks.
    expect(pulse.get("--fg")).toBe(cosmic.get("--text"));
    expect(pulse.get("--mp-strong")).toBe(cosmic.get("--text-strong"));
    expect(pulse.get("--mp-subtle")).toBe(cosmic.get("--subtle"));
    expect(pulse.get("--accent")).toBe(cosmic.get("--accent"));
  });

  it("carry no light theme", () => {
    // evidence.css is the dashboard's own file, byte for byte.
    for (const name of pulseFiles.filter((file) => file !== "evidence.css"))
      expect(stripCss(read(`${PULSE}${name}`)), name).not.toMatch(
        /data-theme=["']?light/,
      );
    for (const path of [
      "public/continuum/integration.css",
      "public/continuum/integration.js",
    ])
      expect(read(path), path).not.toMatch(/data-theme=["']?light/);
  });
});

describe("Pulse shared copies", () => {
  it("serve the dashboard's evidence primitives byte for byte", () => {
    expect(readFileSync(new URL(`${PULSE}evidence.css`, root))).toEqual(
      readFileSync(new URL("src/components/evidence/evidence.css", root)),
    );
  });

  it("keep the generated cohort bundle current", () => {
    // Throws (and fails the test) when the check exits non-zero.
    const out = execFileSync(
      process.execPath,
      ["scripts/build-pulse-cohort.mjs", "--check"],
      { cwd: new URL(".", root), encoding: "utf8" },
    );
    expect(out).toMatch(/is current/);
  });
});

describe("Pulse integration.css manifest", () => {
  const ORDER = [
    "00-motion-switch.css",
    "01-editorial.css",
    "02-reader.css",
    "03-instrument.css",
    "04-midnight-pro.css",
    "05-polish.css",
    "06-studio.css",
    "07-radar.css",
    "08-reading-sweep.css",
    "10-system.css",
    "11-boot.css",
    "evidence.css",
    "20-chrome.css",
    "21-field.css",
    "22-origins-absence.css",
    "23-context-compare.css",
    "24-lineage-workflow.css",
    "25-scenario-closing.css",
    "90-motion.css",
    "95-cosmic.css",
    "96-compose.css",
    "97-scenes.css",
    "98-chapters.css",
    "99-kit.css",
  ];

  it("holds only comments and the §2.2 imports, in order", () => {
    const body = stripCss(read("public/continuum/integration.css"));
    const statements = body
      .split(";")
      .map((line) => line.trim())
      .filter(Boolean);
    expect(statements).toEqual(
      ORDER.map((name) => `@import url("/continuum/pulse/${name}")`),
    );
    // No @layer anywhere: the reference's unlayered rules would beat it.
    expect(body).not.toMatch(/@layer/);
  });

  it("imports only files that exist", () => {
    for (const name of ORDER)
      expect(existsSync(new URL(`${PULSE}${name}`, root)), name).toBe(true);
  });
});

describe("Pulse module loader", () => {
  const story = read("public/continuum/integration.js");
  // The loader is the last part of integration.js: the first list of
  // quoted names in it is the module list, each loaded as pulse/<name>.js.
  const block = story.slice(story.lastIndexOf("/* Per-area modules"));
  const loader = /\[\s*("[\w-]+"\s*,\s*)*"[\w-]+"\s*\]/.exec(block);

  it("loads every module under pulse/ in the spec's order, and nothing else", () => {
    expect(block).toContain("script.src = `/continuum/pulse/${name}.js`;");
    expect(block).toContain("script.async = false;");
    expect(loader, "the loader's list").not.toBeNull();
    const list = JSON.parse(loader![0]) as string[];
    expect(list).toEqual([
      "cohort",
      "motion",
      "chrome",
      "field",
      "origins-absence",
      "context-compare",
      "lineage-workflow",
      "scenario-closing",
      "scenes",
      "chapters",
      "galaxy",
    ]);
    const modules = pulseFiles
      .filter((name) => name.endsWith(".js"))
      .map((name) => name.slice(0, -3));
    expect([...list].sort()).toEqual(modules);
  });

  it("keeps PRESS, OPENS and SERIES in integration.js", () => {
    // tests/pulse.test.ts reads them by text with these exact indents, so
    // they must stay in this file, shaped as it expects.
    expect(story).toMatch(/const PRESS = \{([\s\S]*?)\n {2}\};/);
    expect(story).toMatch(/const OPENS = new Set\(\[([^\]]*)\]\)/);
    expect(story).toMatch(/const SERIES = \[([\s\S]*?)\n {4}\];/);
  });
});

describe("Pulse readiness", () => {
  const story = read("public/continuum/integration.js");
  const page = read("public/continuum/pulse.html");
  const count = (text: string, part: string) => text.split(part).length - 1;

  it("has the S8 init flag once, and the reference no longer raises data-ready itself", () => {
    expect(
      count(
        page,
        "startType(initial);document.body.dataset.pjInit='true';}catch(e){",
      ),
    ).toBe(1);
    expect(
      count(
        page,
        "startType(initial);document.body.dataset.ready='true';}catch(e){",
      ),
    ).toBe(0);
  });

  it("has the S9 early script once, right after <body>", () => {
    expect(count(page, "<body")).toBe(1);
    const at = page.indexOf("<body>");
    const early = page.slice(at, page.indexOf("</script>", at));
    expect(
      early.startsWith(
        "<body><script>(()=>{const b=document.body,d=document.documentElement;",
      ),
    ).toBe(true);
    expect(count(page, "<body><script>(()=>{")).toBe(1);
    expect(early).toContain("window.__PULSE_ENTRY__=location.hash;");
    expect(early).toContain(
      "b.classList.add('pulse-enhanced','cinematic','scene-architecture','pj-pending');",
    );
    // The fallbacks: one task after load, and the fail-safe timer.
    expect(early).toMatch(/addEventListener\('load',\(\)=>setTimeout\(/);
    expect(early).toMatch(/setTimeout\(\w+,4000\)/);
    expect(count(page, "window.__PULSE_ENTRY__=location.hash;")).toBe(1);
  });

  it("raises the ready signals only in the loader's load handler", () => {
    const code = stripJs(story);
    const handler =
      /window\.addEventListener\("load", \(\) => \{([\s\S]*?)\n {2}\}, \{ once: true \}\);/.exec(
        code,
      );
    expect(handler, "the loader's load handler").not.toBeNull();
    const inside = handler![1];
    const outside = code.replace(handler![0], "");
    expect(inside).toContain('postMessage({ type: "unibench:pulse-ready" }');
    expect(inside).toContain('classList.add("pulse-in-workspace")');
    expect(inside).toContain('dataset.ready = "true"');
    expect(outside).not.toContain("unibench:pulse-ready");
    expect(outside).not.toContain('classList.add("pulse-in-workspace")');
    expect(outside).not.toMatch(/dataset\.ready\s*=\s*"true"/);
  });

  it("has the readiness gate's four selectors in 90-motion.css", () => {
    const css = stripCss(read(`${PULSE}90-motion.css`));
    const lists = [...css.matchAll(/([^{}]+)\{/g)].map((rule) =>
      rule[1]
        .split(",")
        .map((selector) => selector.trim().replace(/\s+/g, " ")),
    );
    const gate = 'body[data-pj-motion="off"]';
    const four = [
      `${gate} *`,
      `${gate} *::before`,
      `${gate} *::after`,
      `${gate} *::backdrop`,
    ];
    expect(
      lists.some((list) => four.every((selector) => list.includes(selector))),
    ).toBe(true);
  });
});

describe("Pulse CSS that Chromium would drop", () => {
  // A pseudo-element inside :is() or :where() invalidates the whole selector
  // in Chromium, silently (§4.9 and the review's first finding).
  it("puts no pseudo-element inside :is() or :where() in a file after the legacy partials", () => {
    const legacy: string[] = [];
    for (const name of pulseFiles) {
      const raw = read(`${PULSE}${name}`);
      const source = name.endsWith(".js") ? stripJs(raw) : stripCss(raw);
      const bad = isArguments(source).filter((args) => args.includes("::"));
      if (LEGACY.test(name)) {
        if (bad.length) legacy.push(`${name}: ${bad.length}`);
        continue;
      }
      expect(bad, name).toEqual([]);
    }
    // Reported for the later orchestrator cleanup, never failed on.
    if (legacy.length)
      console.warn(`Legacy partials with ::inside :is(): ${legacy.join(", ")}`);
  });
});

describe("Pulse privacy", () => {
  // The Taste motion playbook is private: it is credited only generically.
  const ENTRY = /atlas\s*(entry\s*)?#?\d+/i;
  const walk = (dir: string): string[] =>
    readdirSync(new URL(dir, root), { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory()
        ? walk(`${dir}${entry.name}/`)
        : [`${dir}${entry.name}`],
    );

  it("names no atlas entry in Pulse's files or the docs", () => {
    const files = [...walk(PULSE), ...walk("docs/")].filter(
      (file) => !/\.(png|jpe?g|webp|woff2?)$/.test(file),
    );
    expect(files.length).toBeGreaterThan(20);
    for (const file of files) expect(ENTRY.test(read(file)), file).toBe(false);
  });
});

import { afterEach, expect, it, vi } from "vitest";
import { keepDepth, readDepth } from "../src/lib/depth";

const read = (search: string, hash = "") =>
  readDepth(new URLSearchParams(search), hash);

function browser() {
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  });
}
afterEach(() => vi.unstubAllGlobals());

it("opens simple first, then as the reader last chose", () => {
  browser();
  expect(read("view=evidence")).toBe("simple");
  keepDepth("full");
  expect(read("view=evidence")).toBe("full");
  // The link says it: whatever was chosen before.
  expect(read("view=evidence&depth=simple")).toBe("simple");
});

it("opens a link to one exact thing in full", () => {
  browser();
  expect(read("view=model&model=gpt-6-astra")).toBe("simple");
  expect(read("view=releases&report=R01")).toBe("full");
  expect(read("view=space&3d=1")).toBe("simple");
});

it("opens a link to a chapter of the first Pulse studio where it stands", () => {
  browser();
  const chapter = "#v=4&act=compare&score=S0015";
  expect(read("view=continuum", chapter)).toBe("full");
  expect(read("view=continuum")).toBe("simple");
  // Another page has no such chapters.
  expect(read("view=evidence", chapter)).toBe("simple");
});

it("works where the browser keeps nothing", () => {
  vi.stubGlobal("localStorage", {
    getItem: () => {
      throw new Error("denied");
    },
    setItem: () => {
      throw new Error("denied");
    },
  });
  expect(() => keepDepth("full")).not.toThrow();
  expect(read("view=evidence")).toBe("simple");
});

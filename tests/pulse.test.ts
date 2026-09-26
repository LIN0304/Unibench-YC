import { describe, expect, it } from "vitest";
import { chapterForHref, pulseChapters } from "../src/lib/pulse";

describe("chapterForHref", () => {
  it("maps every Frontier Pulse chapter link to its chapter", () => {
    expect(chapterForHref("/#v=4&act=compare")?.act).toBe(4);
    for (const chapter of pulseChapters)
      expect(chapterForHref(`/#v=4&act=${chapter.id}`)).toBe(chapter);
  });

  it("ignores links that are not a Frontier Pulse chapter", () => {
    expect(chapterForHref("/dashboard?view=models")).toBeNull();
    expect(chapterForHref("/#v=4&act=unknown")).toBeNull();
    expect(chapterForHref("https://example.com/#v=4&act=compare")).toBeNull();
  });
});

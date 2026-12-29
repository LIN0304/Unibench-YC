import { describe, expect, it } from "vitest";
import { marksIn, modelsIn, recordsOf, skillsIn } from "../src/lib/capability";
import { openingRows, reportsOf, resultsOf } from "../src/lib/compareLab";
import { benchmarks } from "../src/lib/catalog";
import {
  EARLIEST,
  PRESETS,
  RECENT,
  inRange,
  isOlder,
  outOfRange,
  presetRange,
  rangeParam,
  rangeWords,
  readRange,
  releaseWords,
  releasedOn,
} from "../src/lib/modelRange";
import { frontierModels, scoreObservations } from "../src/lib/modelScores";
import { placeNames } from "../src/lib/placeNames";
import {
  MOST_RELEASES,
  daysOf,
  monthsBefore,
  recentRange,
} from "../src/lib/releasePace";

/** One release every `gap` days, back from the last one. */
const steady = (to: string, gap: number, n = 400) =>
  Array.from({ length: n }, (_, i) =>
    new Date(Date.parse(to) - i * gap * 86_400_000).toISOString().slice(0, 10),
  );
const length = ({ from, to }: { from: string; to: string }) =>
  (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;

describe("how far back recent reaches", () => {
  const to = "2026-09-10";

  it("is three months while releases are few", () => {
    expect(recentRange(steady(to, 5), to).from).toBe("2026-06-11");
    expect(recentRange([], to).from).toBe("2026-06-11");
  });

  it("gets shorter as releases come faster, and never holds more than its limit", () => {
    const spans = [1.3, 1, 0.75, 0.6].map((gap) =>
      recentRange(steady(to, gap), to),
    );
    for (const span of spans)
      expect(span.releases).toBeLessThanOrEqual(MOST_RELEASES);
    const days = spans.map(length);
    expect([...days].sort((a, b) => b - a)).toEqual(days);
    expect(new Set(days).size).toBe(days.length);
  });

  it("never falls under a month, and never counts what comes after", () => {
    expect(length(recentRange(steady(to, 0.1, 3000), to))).toBe(30);
    expect(recentRange(["2026-09-11", "2026-10-01"], to).releases).toBe(0);
  });

  it("counts the same length of time before it", () => {
    const dates = ["2026-09-01", "2026-06-11", "2026-06-10", "2026-03-12"];
    expect(recentRange(dates, to)).toMatchObject({ releases: 2, before: 2 });
  });

  it("keeps the last day of a short month", () => {
    expect(monthsBefore("2026-05-31", 3)).toBe("2026-02-28");
    expect(monthsBefore("2026-01-15", 3)).toBe("2025-10-15");
    expect(daysOf("2026-02").map((d) => d - daysOf("2026-02-01")[0])).toEqual([
      0, 27,
    ]);
  });
});

describe("the models of a range", () => {
  it("opens on the recent range, which ends on the newest scored model", () => {
    const scored = new Set(
      scoreObservations.filter((o) => o.value !== null).map((o) => o.modelId),
    );
    const newest = frontierModels
      .filter((m) => scored.has(m.id) && releasedOn(m.id))
      .map((m) => releasedOn(m.id)!)
      .sort()
      .at(-1)!;
    expect(rangeWords(RECENT)).toContain(releaseWords(newest));
    expect(PRESETS[0].id).toBe("recent");
    expect(presetRange("recent")).toEqual(RECENT);
    expect(presetRange("all").from).toBe(EARLIEST);
  });

  it("agrees with the release dates the score files print", () => {
    for (const { id, releasedAt } of frontierModels)
      if (releasedAt) expect(releasedOn(id), id).toBe(releasedAt);
  });

  it("never calls a model without a date old, and never places it", () => {
    const undated = frontierModels.filter((m) => !releasedOn(m.id));
    expect(undated.length).toBeGreaterThan(0);
    for (const { id } of undated) {
      expect(inRange(id, presetRange("all"))).toBe(false);
      expect(outOfRange(id, RECENT)).toBe(false);
      expect(isOlder(id)).toBe(false);
    }
  });

  it("reads its own address back, and falls back to the recent range", () => {
    expect(rangeParam(RECENT)).toBeNull();
    const half = presetRange("half");
    expect(readRange(rangeParam(half))).toEqual(half);
    expect(rangeParam(presetRange("all"))).toBe("all");
    expect(readRange("all")).toEqual(presetRange("all"));
    for (const bad of [
      null,
      "",
      "x..y",
      "2026-09-10..2026-06-10",
      "2026-09-10",
    ])
      expect(readRange(bad)).toEqual(RECENT);
  });
});

describe("what they can do", () => {
  const presets = PRESETS.map(({ id }) => presetRange(id));

  it("shows a skill on one report's own table, for the range's models only", () => {
    for (const range of presets) {
      expect(modelsIn(range).length).toBeGreaterThan(0);
      for (const skill of skillsIn(range))
        for (const pair of skill.pairs) {
          expect(pair.test.domain).toBe(skill.id);
          const marks = marksIn(pair, range);
          expect(marks.length).toBeGreaterThan(0);
          for (const { observation: o, modelId, value } of marks) {
            expect([o.sourceId, o.benchmarkId]).toEqual([
              pair.report.id,
              pair.test.id,
            ]);
            expect(o.value).toBe(value);
            expect(inRange(modelId, range)).toBe(true);
          }
        }
    }
  });

  it("leaves no number out without saying so", () => {
    for (const skill of skillsIn(presetRange("all")))
      for (const pair of skill.pairs) {
        const all = scoreObservations.filter(
          (o) =>
            o.sourceId === pair.report.id &&
            o.benchmarkId === pair.test.id &&
            o.value !== null,
        );
        expect(pair.marks.length + pair.undated.length).toBe(all.length);
      }
  });

  it("steps the best so far only when a newer model beats it", () => {
    for (const skill of skillsIn(presetRange("all")))
      for (const pair of skill.pairs) {
        const steps = recordsOf(pair.marks, pair.test.direction);
        for (let i = 1; i < steps.length; i += 1) {
          expect(steps[i].day).toBeGreaterThan(steps[i - 1].day);
          const gain = steps[i].value - steps[i - 1].value;
          expect(
            pair.test.direction === "lower" ? -gain : gain,
          ).toBeGreaterThan(0);
        }
      }
  });
});

describe("the Comparison lab opens on recent models", () => {
  it("keeps the report's order and its best score, and hides no undated model as old", () => {
    let folded = 0;
    for (const { id } of benchmarks)
      for (const cohort of reportsOf(id)) {
        const results = resultsOf(cohort);
        const opening = openingRows(results);
        expect(opening.length).toBeGreaterThan(0);
        const at = opening.map((row) => results.rows.indexOf(row));
        expect([...at].sort((a, b) => a - b)).toEqual(at);
        const recent = results.rows.filter((r) => !isOlder(r.modelId));
        if (!recent.length) continue;
        for (const row of opening)
          expect(row.best || !isOlder(row.modelId)).toBe(true);
        const [first] = results.rows;
        if (first.best) expect(opening[0]).toBe(first);
        folded += Number(recent.length < results.rows.length);
      }
    expect(folded).toBeGreaterThan(0);
  });
});

describe("names on a chart", () => {
  const inside = { x1: 0, x2: 300, y1: 0, y2: 200 };

  it("never sets one across a mark, a line or another name", () => {
    const marks = Array.from({ length: 14 }, (_, i) => ({
      x: 20 + ((i * 67) % 260),
      y: 20 + ((i * 41) % 160),
      widths: [90, 50],
    }));
    const line = { x1: 0, x2: 300, y1: 100, y2: 100 };
    const boxes = placeNames(marks, { inside, lines: [line] }).flatMap(
      (place, i) => {
        if (!place) return [];
        const w = marks[i].widths[place.fit];
        const x1 = place.x - { start: 0, middle: w / 2, end: w }[place.align];
        return [{ x1, x2: x1 + w, y1: place.y - 9, y2: place.y + 9 }];
      },
    );
    expect(boxes.length).toBeGreaterThan(4);
    boxes.forEach((a, i) => {
      expect(a.x1).toBeGreaterThanOrEqual(inside.x1);
      expect(a.x2).toBeLessThanOrEqual(inside.x2);
      expect(a.y1 < 100 && a.y2 > 100).toBe(false);
      for (const b of boxes.slice(i + 1))
        expect(a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2).toBe(
          false,
        );
    });
  });

  it("offers the shorter name before it leaves one out", () => {
    const [place] = placeNames([{ x: 150, y: 100, widths: [400, 60] }], {
      inside,
    });
    expect(place?.fit).toBe(1);
    expect(placeNames([{ x: 150, y: 100, widths: [400] }], { inside })).toEqual(
      [null],
    );
  });
});

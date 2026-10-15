import { describe, expect, it } from "vitest";
import {
  atlas,
  benchmarks,
  emptyFilters,
  filterBenchmarks,
  releaseCoverage,
} from "../src/lib/catalog";
import { countScale } from "../src/lib/cohort";
import {
  assignSlots,
  capturedRecords,
  coverageBuckets,
  coverageCounts,
  coverageCsv,
  releaseCaptureState,
  reportDescription,
  reportsInDateOrder,
  scopeKicker,
  scopeMax,
  scopeSentence,
  scopeWords,
  selectorDateline,
  SELECTOR_DATELINE,
} from "../src/lib/releaseCoverage";

const QWEN = "Qwen3.8-Max-0902";
const VISION = "DeepSeek V4 Flash Vision Exp";
const limitationOf = (name: string) =>
  atlas.releases.find((release) => release.name === name)!.limitations;

// Parses the export back into cells (every cell is quoted, none holds a
// line break), so a test reads columns by name.
function parseCsv(csv: string) {
  const [head, ...rows] = csv
    .split("\r\n")
    .map((line) =>
      [...line.matchAll(/"((?:[^"]|"")*)"/g)].map((m) =>
        m[1].replace(/""/g, '"'),
      ),
    );
  return rows.map((row) =>
    Object.fromEntries(head.map((key, i) => [key, row[i]])),
  );
}

describe("releaseCaptureState: a report's state comes from its own record", () => {
  it("says Qwen3.8-Max-0902 has no benchmark table, in its own words", () => {
    expect(releaseCaptureState(QWEN)).toEqual({
      state: "no-table",
      words: "No benchmark table on the retrieved page",
      limitation: limitationOf(QWEN),
    });
  });

  it("says DeepSeek V4 Flash Vision Exp is outside the crosswalk, with its 33 cells", () => {
    const state = releaseCaptureState(VISION);
    expect(state.state).toBe("not-in-crosswalk");
    if (state.state !== "not-in-crosswalk") return;
    expect(state.cells).toBe(33);
    expect(state.words).toBe(
      "Not in the 6 Sep 2026 catalog crosswalk · 33 cells in Model scores",
    );
    expect(state.limitation).toBe(limitationOf(VISION));
    expect(state.sourceId).toBeTruthy();
  });

  it("counts the other 13 reports as captured, and never words a state as a failure", () => {
    const captured = atlas.releases.filter(
      (release) => releaseCaptureState(release.name).state === "captured",
    );
    expect(captured).toHaveLength(13);
    expect(captured.map((r) => r.name)).not.toContain(QWEN);
    expect(captured.map((r) => r.name)).not.toContain(VISION);
    for (const name of [QWEN, VISION]) {
      const text = JSON.stringify(releaseCaptureState(name));
      expect(text).not.toMatch(/Not captured|could not be retrieved/);
    }
  });
});

describe("coverage counts", () => {
  it("match the catalog's own count for every report and row", () => {
    const counts = coverageCounts(benchmarks);
    for (const release of atlas.releases)
      for (const bucket of coverageBuckets(benchmarks))
        expect(counts.get(release.name)?.get(bucket.id) ?? 0).toBe(
          releaseCoverage(benchmarks, release.name, bucket.id),
        );
  });

  it("count only records in scope under a domain filter", () => {
    const coding = filterBenchmarks(benchmarks, {
      ...emptyFilters,
      domain: "coding",
    });
    expect(coding).toHaveLength(144);
    const counts = coverageCounts(coding);
    for (const release of atlas.releases)
      for (const bucket of coverageBuckets(coding))
        expect(counts.get(release.name)?.get(bucket.id) ?? 0).toBe(
          releaseCoverage(coding, release.name, bucket.id),
        );
    // The drill-down lands on exactly the counted records.
    expect(counts.get("GPT-6 Astra")!.get("agents")).toBe(
      filterBenchmarks(coding, {
        ...emptyFilters,
        release: "GPT-6 Astra",
        domain: "agents",
      }).length,
    );
  });

  it("scopeMax covers every captured report, not only the selected ones", () => {
    for (const items of [
      benchmarks,
      filterBenchmarks(benchmarks, { ...emptyFilters, domain: "coding" }),
      filterBenchmarks(benchmarks, { ...emptyFilters, domain: "robotics" }),
    ]) {
      const counts = coverageCounts(items);
      const every = atlas.releases.flatMap((release) =>
        coverageBuckets(items).map(
          (bucket) => counts.get(release.name)?.get(bucket.id) ?? 0,
        ),
      );
      const max = scopeMax(items, counts);
      expect(max).toBe(Math.max(0, ...every));
      expect(countScale(max).max).toBeGreaterThanOrEqual(max);
    }
  });

  it("uses a singular for one record", () => {
    expect(capturedRecords(1)).toBe("1 captured record");
    expect(capturedRecords(0)).toBe("0 captured records");
    expect(capturedRecords(19)).toBe("19 captured records");
  });
});

describe("the scope in words", () => {
  it("is empty without filters and names each filter otherwise", () => {
    expect(scopeWords(emptyFilters)).toBe("");
    expect(scopeWords({ ...emptyFilters, domain: "coding" })).toBe(
      "Software engineering",
    );
    expect(
      scopeWords({ ...emptyFilters, domain: "coding", query: " swe " }),
    ).toBe("Software engineering · “swe”");
    expect(scopeWords({ ...emptyFilters, savedOnly: true })).toBe("watchlist");
    expect(scopeWords({ ...emptyFilters, cohort: "B0125,B0007,nope" })).toBe(
      "a scoped cohort of 2 records",
    );
    expect(scopeSentence(144, 527, "Software engineering")).toBe(
      "144 of 527 records · scoped to Software engineering",
    );
    expect(scopeSentence(527, 527, "")).toBe("All 527 catalog records");
  });

  it("gives the kicker a numeral from 10 up and words below it", () => {
    expect(scopeKicker(144, 527, "Software engineering")).toEqual({
      figure: 144,
      words: "of 527 records · scoped to Software engineering",
    });
    expect(scopeKicker(527, 527, "")).toEqual({
      figure: 527,
      words: "records · the whole catalog",
    });
    expect(scopeKicker(10, 527, "Safety")).toEqual({
      figure: 10,
      words: "of 527 records · scoped to Safety",
    });
    // Under 10, the count is a word and no numeral is drawn; a scope with
    // no records says so instead of printing a lone 0.
    expect(scopeKicker(4, 527, "Safety")).toEqual({
      figure: null,
      words: "Four of 527 records · scoped to Safety",
    });
    expect(scopeKicker(1, 527, "“agentic”")).toEqual({
      figure: null,
      words: "One of 527 records · scoped to “agentic”",
    });
    expect(scopeKicker(0, 527, "Robotics & embodiment")).toEqual({
      figure: null,
      words: "None of 527 records · scoped to Robotics & embodiment",
    });
    expect(scopeKicker(0, 0, "")).toEqual({
      figure: null,
      words: "No records · the whole catalog",
    });
  });
});

describe("slot assignment", () => {
  it("keeps a report's slot until it is deselected and reuses the lowest free slot", () => {
    let slots = assignSlots(new Map(), ["A", "B", "C"]);
    expect([...slots]).toEqual([
      ["A", 0],
      ["B", 1],
      ["C", 2],
    ]);
    slots = assignSlots(slots, ["B", "C"]);
    expect(slots.get("B")).toBe(1);
    expect(slots.get("C")).toBe(2);
    slots = assignSlots(slots, ["B", "C", "D"]);
    expect(slots.get("D")).toBe(0);
    slots = assignSlots(slots, ["B", "C", "D", "E"]);
    expect(slots.get("E")).toBe(3);
    expect(slots.get("B")).toBe(1);
  });

  it("leaves a retiring report's slot alone unless no other slot is free", () => {
    const start = assignSlots(new Map(), ["A", "B", "C"]);
    // A retires from slot 0: D takes slot 3, not A's.
    const next = assignSlots(start, ["B", "C", "D"], [0]);
    expect(next.get("D")).toBe(3);
    // Every other slot taken: the newest choice takes the retiring slot.
    const full = assignSlots(next, ["B", "C", "D", "E"], [0]);
    expect(full.get("E")).toBe(0);
  });
});

describe("CSV", () => {
  const reports = ["GPT-6 Astra", QWEN, VISION, "Kimi K3"];
  const counts = coverageCounts(benchmarks);
  const buckets = coverageBuckets(benchmarks);
  const csv = coverageCsv({
    buckets,
    counts,
    reports,
    scope: scopeSentence(527, 527, ""),
  });
  const rows = parseCsv(csv);

  it("keeps 61 lines for four reports with capture_state and scope columns", () => {
    expect(csv.split("\r\n")).toHaveLength(61);
    expect(Object.keys(rows[0])).toEqual([
      "domain",
      "report",
      "unique_catalog_records",
      "capture_state",
      "scope",
      "snapshot",
      "interpretation",
    ]);
    expect(rows.every((row) => row.scope === "All 527 catalog records")).toBe(
      true,
    );
    expect(csv).toContain(
      '"Captured benchmark mentions, not model performance"',
    );
  });

  it("leaves the count empty for the two reports without crosswalk rows", () => {
    const qwen = rows.filter((row) => row.report === QWEN);
    const vision = rows.filter((row) => row.report === VISION);
    expect(qwen).toHaveLength(15);
    expect(qwen.every((row) => row.unique_catalog_records === "")).toBe(true);
    expect(qwen.every((row) => row.capture_state === "no-table")).toBe(true);
    expect(vision.every((row) => row.unique_catalog_records === "")).toBe(true);
    expect(
      vision.every((row) => row.capture_state === "not-in-crosswalk"),
    ).toBe(true);
    const astra = rows.filter((row) => row.report === "GPT-6 Astra");
    expect(astra.every((row) => row.capture_state === "captured")).toBe(true);
    expect(
      astra.find((row) => row.domain === "Software engineering")!
        .unique_catalog_records,
    ).toBe("19");
  });
});

describe("the selector dateline", () => {
  const entries = reportsInDateOrder();

  it("orders reports by date with the two undated reports last", () => {
    expect(entries).toHaveLength(15);
    expect(entries.filter((e) => e.date)).toHaveLength(13);
    expect(entries.slice(-2).map((e) => e.name)).toEqual([
      "Inkling-Small",
      "GLM-5.3",
    ]);
    const days = entries.filter((e) => e.day != null).map((e) => e.day!);
    expect(days).toEqual([...days].sort((a, b) => a - b));
    expect(entries.map((e) => e.number)).toEqual(
      Array.from({ length: 15 }, (_, i) => i + 1),
    );
  });

  it("describes each report by date, count or state, and its own limitation", () => {
    const muse = entries.find((e) => e.name === "Muse Spark 1.3")!;
    expect(reportDescription(muse)).toMatch(
      /^2 Sep 2026\. 11 captured records in the catalog\. /,
    );
    const qwen = entries.find((e) => e.name === QWEN)!;
    expect(qwen.count).toBeNull();
    expect(reportDescription(qwen)).toContain(
      "No benchmark table on the retrieved page",
    );
    expect(reportDescription(qwen)).toContain(
      limitationOf(QWEN).replace(/\.$/, ""),
    );
    expect(reportDescription(qwen)).not.toMatch(/\b0 captured/);
  });

  it("lays out 13 dated slots and an Undated · 2 bin on a count head that contains its bars", () => {
    for (const width of [700, 900, 1150, 1600]) {
      const layout = selectorDateline(width, entries);
      const dated = layout.slots.filter((s) => s.date);
      expect(dated).toHaveLength(13);
      expect(layout.bin?.label).toBe("Undated · 2");
      expect(layout.scale.max).toBe(80);
      expect(layout.scale.ticks).toEqual([0, 20, 40, 60, 80]);
      const max = Math.max(...entries.map((e) => e.count ?? 0));
      expect(layout.scale.max).toBeGreaterThanOrEqual(max);
      for (const slot of layout.slots) {
        expect(slot.height).toBeCloseTo(
          ((slot.count ?? 0) / layout.scale.max) * SELECTOR_DATELINE.band,
          6,
        );
        expect(slot.x).toBeGreaterThanOrEqual(SELECTOR_DATELINE.lane);
        expect(slot.x).toBeLessThanOrEqual(width);
      }
      // Slots keep date order left to right; the ruler keeps true dates.
      const xs = layout.slots.map((s) => s.x);
      expect(xs).toEqual([...xs].sort((a, b) => a - b));
      const ruler = dated.map((s) => s.rulerX!);
      expect(ruler).toEqual([...ruler].sort((a, b) => a - b));
      // Month labels never overprint and stay on the dated span.
      layout.labels.forEach((label, i) => {
        expect(label.left).toBeGreaterThanOrEqual(0);
        expect(label.left + label.width).toBeLessThanOrEqual(
          layout.ruler!.datedEnd + 0.5,
        );
        if (i)
          expect(label.left).toBeGreaterThanOrEqual(
            layout.labels[i - 1].left + layout.labels[i - 1].width,
          );
      });
      // The bin label stays inside the dateline.
      expect(
        layout.bin!.labelLeft + layout.bin!.labelWidth,
      ).toBeLessThanOrEqual(width + 0.5);
    }
  });

  it("draws no bar for a report without crosswalk rows", () => {
    const layout = selectorDateline(1150, entries);
    for (const name of [QWEN, VISION])
      expect(layout.slots.find((s) => s.name === name)!.height).toBe(0);
  });
});

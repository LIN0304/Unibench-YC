import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as releases from "../src/lib/releases";
import {
  cadence,
  checkWords,
  countedReleases,
  countsBy,
  cumulative,
  cumulativeTotal,
  datedCount,
  dateStateOf,
  decodeLedger,
  decodeLedgerIndex,
  differenceWords,
  formatDate,
  periodKey,
  periodLabel,
  placementOf,
  providersWithoutConfirmedDates,
  releaseRows,
  releasesCsv,
  samePeriod,
  sameTimeLastYear,
  shiftPeriod,
  type Ledger,
} from "../src/lib/releases";

// The release ledger's counting rules (SPEC §5): a model counts once, at its
// placement; unverified dates count only when the reader asks, and apart;
// a period outside the survey is "Not surveyed", never 0; no averages.

const ledger = JSON.parse(
  readFileSync("tests/fixtures/ledger.fixture.json", "utf8"),
) as Ledger;

describe("periodKey", () => {
  it("bins a day into its month, quarter and year", () => {
    expect(periodKey("2025-08-20", "day", "month")).toBe("2025-08");
    expect(periodKey("2025-08-20", "day", "quarter")).toBe("2025-Q3");
    expect(periodKey("2025-08-20", "day", "year")).toBe("2025");
  });
  it("never bins a date finer than its precision", () => {
    expect(periodKey("2025-05", "month", "month")).toBe("2025-05");
    expect(periodKey("2025-05", "month", "quarter")).toBe("2025-Q2");
    expect(periodKey("2025", "year", "month")).toBeNull();
    expect(periodKey("2025", "year", "quarter")).toBeNull();
    expect(periodKey("2025-08-20", null, "month")).toBeNull();
  });
  it("names and steps periods", () => {
    expect(periodLabel("2025-Q2")).toBe("Q2 2025");
    expect(periodLabel("2025-06")).toBe("Jun 2025");
    expect(periodLabel("2025")).toBe("2025");
    expect(shiftPeriod("2025-Q1", 1)).toBe("2024-Q4");
    expect(shiftPeriod("2025-01", 1)).toBe("2024-12");
    expect(sameTimeLastYear("2025-Q3")).toBe("2024-Q3");
    expect(sameTimeLastYear("2025-07")).toBe("2024-07");
    expect(sameTimeLastYear("2025")).toBe("2024");
  });
});

describe("placement and counted units", () => {
  it("places a model at its earliest confirmed qualifying event; papers never place", () => {
    const three = ledger.models.find((m) => m.id === "a-three")!;
    expect(placementOf(three)?.event.kind).toBe("announcement");
    expect(placementOf(three)?.event.date).toBe("2025-05");
  });
  it("prefers confirmed, falls back to unverified, and places previews only with the toggle", () => {
    const four = ledger.models.find((m) => m.id === "a-four")!;
    expect(placementOf(four)).toMatchObject({
      check: "unverified",
      event: { date: "2025-08-20" },
    });
    expect(placementOf(four, { previews: true })).toMatchObject({
      check: "confirmed",
      event: { date: "2025-06-02" },
    });
  });
  it("counts models, with previews, snapshots and variants only on request", () => {
    const ids = (options = {}) =>
      countedReleases(ledger, options)
        .map((r) => r.key)
        .sort();
    expect(ids()).not.toContain("a-preview");
    expect(ids()).not.toContain("o-sol-0901");
    expect(ids({ previews: true })).toContain("a-preview");
    expect(ids({ snapshots: true })).toContain("o-sol-0901");
  });
  it("counts a co-announcement once when counting announcements", () => {
    const models = countedReleases(ledger, { providers: ["OpenAI"] });
    const announcements = countedReleases(ledger, {
      providers: ["OpenAI"],
      unit: "announcements",
    });
    expect(models.filter((r) => r.date === "2025-09-09")).toHaveLength(2);
    const omega = announcements.filter((r) => r.date === "2025-09-09");
    expect(omega).toHaveLength(1);
    expect(omega[0].modelIds.sort()).toEqual(["o-luna", "o-sol"]);
  });
});

describe("countsBy", () => {
  it("counts confirmed placements per provider and month", () => {
    const counts = countsBy(ledger, {
      period: "month",
      from: "2025-01-01",
      through: "2025-12-31",
    });
    expect(counts.cells.Anthropic["2025-02"]).toEqual({
      state: "counted",
      confirmed: 1,
      unverified: 0,
    });
    expect(counts.cells.Anthropic["2025-05"]).toEqual({
      state: "counted",
      confirmed: 1,
      unverified: 0,
    });
    // The unverified placement is not counted until the reader asks.
    expect(counts.cells.Anthropic["2025-08"]).toEqual({
      state: "counted",
      confirmed: 0,
      unverified: 0,
    });
    expect(counts.cells.OpenAI["2025-09"]).toEqual({
      state: "counted",
      confirmed: 2,
      unverified: 0,
    });
    // Off the axis, each with its reason: a-old has no event at all, and
    // o-disputed has only a rejected date ("Sources disagree").
    expect(counts.undated).toBe(1);
    expect(counts.rejected).toBe(1);
    expect(counts.unplaced).toBe(0);
  });
  it("keeps unverified dates apart when included", () => {
    const counts = countsBy(ledger, {
      period: "month",
      from: "2025-01-01",
      through: "2025-12-31",
      unverified: true,
    });
    expect(counts.cells.Anthropic["2025-08"]).toEqual({
      state: "counted",
      confirmed: 0,
      unverified: 1,
    });
    expect(releases.countWords(counts.cells.Anthropic["2025-08"], true)).toBe(
      "0 verified + 1 unverified",
    );
  });
  it("says Not surveyed outside a provider's survey, never 0", () => {
    const counts = countsBy(ledger, {
      period: "month",
      from: "2025-01-01",
      through: "2025-12-31",
    });
    expect(counts.cells.OpenAI["2025-03"]).toEqual({ state: "not-surveyed" });
    expect(counts.totals["2025-03"].notSurveyed).toEqual(["OpenAI"]);
    expect(releases.countWords(counts.cells.OpenAI["2025-03"])).toBe(
      "Not surveyed",
    );
    // A real zero inside the survey stays a zero.
    expect(counts.cells.OpenAI["2025-08"]).toEqual({
      state: "counted",
      confirmed: 0,
      unverified: 0,
    });
  });
  it("counts a month-precision date in months and quarters, never in a finer bin", () => {
    const quarters = countsBy(ledger, {
      period: "quarter",
      from: "2025-01-01",
      through: "2025-12-31",
    });
    expect(quarters.cells.Anthropic["2025-Q2"]).toEqual({
      state: "counted",
      confirmed: 1,
      unverified: 0,
    });
  });
  it("counts snapshots only with their toggle", () => {
    const off = countsBy(ledger, {
      period: "month",
      from: "2025-01-01",
      through: "2025-12-31",
    });
    const on = countsBy(ledger, {
      period: "month",
      from: "2025-01-01",
      through: "2025-12-31",
      snapshots: true,
    });
    expect(off.cells.OpenAI["2025-09"]).toMatchObject({ confirmed: 2 });
    expect(on.cells.OpenAI["2025-09"]).toMatchObject({ confirmed: 3 });
  });
});

describe("samePeriod", () => {
  it("prints signed count differences, never shares", () => {
    const rows = samePeriod(ledger, "2025-Q3", {
      providers: ["Anthropic", "OpenAI"],
    });
    const anthropic = rows.find((r) => r.provider === "Anthropic")!;
    expect(anthropic.difference).toBe(-1);
    expect(anthropic.words).toBe("−1 vs Q2 2025");
    // OpenAI's survey starts in July 2025: Q2 2025 is not surveyed.
    const openai = rows.find((r) => r.provider === "OpenAI")!;
    expect(openai.difference).toBeNull();
    expect(openai.words).toBe("Not surveyed in Q2 2025");
  });
  it("words every case", () => {
    expect(differenceWords(4, 2, "2025-Q2")).toBe("+2 vs Q2 2025");
    expect(differenceWords(2, 2, "2025-06")).toBe("No change vs Jun 2025");
    expect(differenceWords(2, null, "2024")).toBe("Not surveyed in 2024");
  });
  it("compares with the same period a year earlier only inside the survey", () => {
    const rows = samePeriod(ledger, "2025-Q3", { against: "last-year" });
    expect(rows.every((r) => r.words === "Not surveyed in Q3 2024")).toBe(true);
  });
});

describe("cumulative", () => {
  it("starts each provider's line at its surveyedFrom and never jumps for undated models", () => {
    const series = cumulative(ledger);
    const anthropic = series.find((s) => s.provider === "Anthropic")!;
    expect(anthropic.start).toBe("2025-01-01");
    expect(anthropic.points[0]).toEqual({
      date: "2025-01-01",
      confirmed: 0,
      withUnverified: 0,
    });
    expect(anthropic.points.at(-1)?.confirmed).toBe(3);
    expect(anthropic.undated).toBe(1);
    const openai = series.find((s) => s.provider === "OpenAI")!;
    expect(openai.start).toBe("2025-07-01");
    expect(openai.points.map((p) => p.confirmed)).toEqual([0, 2]);
  });
  it("adds unverified dates only as their own running count", () => {
    const anthropic = cumulative(ledger, { unverified: true }).find(
      (s) => s.provider === "Anthropic",
    )!;
    const last = anthropic.points.at(-1)!;
    expect(last).toEqual({
      date: "2025-08-20",
      confirmed: 3,
      withUnverified: 4,
    });
  });
  it("starts the total at the earliest survey and names later ones", () => {
    const total = cumulativeTotal(ledger);
    expect(total.start).toBe("2025-01-01");
    expect(total.surveyedLater).toEqual([
      { provider: "OpenAI", from: "2025-07-01" },
    ]);
  });
});

describe("cadence", () => {
  it("uses only confirmed, day-precision placements", () => {
    const anthropic = cadence(ledger).find((c) => c.provider === "Anthropic")!;
    // a-three is month precision and a-four unverified: one gap remains.
    expect(anthropic.gaps).toHaveLength(1);
    expect(anthropic.gaps[0].words).toBe("42 days, Alpha One to Alpha Two");
    const openai = cadence(ledger).find((c) => c.provider === "OpenAI")!;
    expect(openai.gaps[0].days).toBe(0);
  });
  it("says so when there are fewer than two", () => {
    const only = cadence(ledger, { providers: ["OpenAI"], unit: "models" });
    expect(only[0].note).toBeNull();
    const none = cadence({ ...ledger, models: ledger.models.slice(0, 1) });
    expect(none[0].note).toBe("Fewer than two confirmed releases");
  });
});

describe("words, tables and the index", () => {
  it("formats dates by precision and words each check", () => {
    expect(formatDate("2026-07-24", "day")).toBe("24 Jul 2026");
    expect(formatDate("2026-07", "month")).toBe("Jul 2026");
    expect(formatDate(null, null)).toBe("No date found");
    expect(checkWords("rejected")).toBe("Sources disagree");
    expect(checkWords("undated")).toBe("No date found");
    expect(
      checkWords("unverified", { dateBasis: "verifier-found" } as never),
    ).toMatch(/one source/);
  });
  it("lists every release: confirmed newest first, then unverified, then undated", () => {
    const rows = releaseRows(ledger);
    expect(rows.map((r) => r.check)).toEqual([
      "confirmed",
      "confirmed",
      "confirmed",
      "confirmed",
      "confirmed",
      "unverified",
      "rejected",
      "undated",
    ]);
    expect(rows[0].date >= rows[1].date).toBe(true);
    const csv = releasesCsv(rows);
    expect(csv.split("\n")[0]).toContain('"Check"');
    expect(csv).toContain("Not in score catalog");
  });
  it("names providers whose dates are all unverified, and the DATED meter counts", () => {
    expect(providersWithoutConfirmedDates(ledger)).toEqual([]);
    expect(datedCount(ledger)).toEqual({
      confirmed: 5,
      total: 8,
      words: "5 of 8 have a confirmed release date",
    });
  });
  it("never says No date found for a model that has a date, only not a release date", () => {
    const event = (kind: string, date: string, check = "confirmed") => ({
      kind,
      date,
      precision: "day",
      check,
      sources: [{ url: `https://example.org/${kind}`, origin: "history" }],
    });
    const model = (id: string, events: object[]) => ({
      id,
      name: id,
      provider: "Anthropic",
      family: null,
      apiIds: [],
      unit: "model",
      parentId: null,
      catalog: { modelCard: null, scoreIdentities: [] },
      events,
      placement: null,
      announcementId: null,
      notes: "",
    });
    const withExtra = {
      ...ledger,
      models: [
        ...ledger.models,
        model("a-paper", [event("paper", "2025-04-03")]),
        model("a-previewed", [event("preview", "2025-09-01", "unverified")]),
      ],
    } as Ledger;
    const paper = withExtra.models.find((m) => m.id === "a-paper")!;
    const previewed = withExtra.models.find((m) => m.id === "a-previewed")!;
    expect(dateStateOf(paper)).toBe("unplaced");
    expect(dateStateOf(previewed)).toBe("unplaced");
    expect(dateStateOf(previewed, { previews: true })).toBe("unverified");
    const rows = releaseRows(withExtra);
    const paperRow = rows.find((r) => r.id === "a-paper")!;
    expect(paperRow.check).toBe("unplaced");
    expect(checkWords(paperRow.check, paperRow.otherEvent)).toBe(
      "No release date found; paper published 3 Apr 2025",
    );
    const previewRow = rows.find((r) => r.id === "a-previewed")!;
    expect(checkWords(previewRow.check, previewRow.otherEvent)).toBe(
      "No release date found; preview 1 Sep 2025 (unverified)",
    );
    // Unplaced rows sit after the disputed ones and before the undated one.
    expect(rows.map((r) => r.check).slice(-4)).toEqual([
      "rejected",
      "unplaced",
      "unplaced",
      "undated",
    ]);
    expect(releasesCsv(rows)).toContain(
      "No release date found; paper published 3 Apr 2025",
    );
    const counts = countsBy(withExtra, {
      period: "month",
      from: "2025-01-01",
      through: "2025-12-31",
    });
    expect([counts.undated, counts.rejected, counts.unplaced]).toEqual([
      1, 1, 2,
    ]);
    const anthropic = cumulative(withExtra).find(
      (s) => s.provider === "Anthropic",
    )!;
    expect([anthropic.undated, anthropic.unplaced]).toEqual([1, 2]);
  });
  it("words a row's check from its own event in the table and the CSV alike", () => {
    const base = ledger.models[0];
    const dated = (
      id: string,
      check: "confirmed" | "unverified",
      verification: object,
    ) => ({
      ...base,
      id,
      name: id,
      unit: "model" as const,
      events: [
        {
          kind: "announcement" as const,
          date: "2025-03-04",
          precision: "day" as const,
          check,
          sources: [
            { url: `https://example.org/${id}`, origin: "history" as const },
          ],
          verification: verification as never,
        },
      ],
      placement: { eventIndex: 0, check },
    });
    const rows = releaseRows({
      ...ledger,
      models: [
        dated("one-source", "unverified", {
          status: "single-source",
          rawStatus: "corrected",
        }),
        dated("reviewed", "confirmed", { status: "reviewed" }),
        dated("corrected", "confirmed", {
          status: "corrected",
          url: "https://example.org/check",
        }),
      ],
    } as Ledger);
    const csv = releasesCsv(rows);
    expect(csv).toContain("Unverified: one source, no independent check yet");
    expect(csv).toContain(
      "Confirmed: reviewed release day in the UniBench registry",
    );
    expect(csv).toContain(
      "Confirmed: corrected by an independent second check",
    );
    for (const row of rows)
      expect(csv).toContain(checkWords(row.check, row.event));
  });
  it("puts back what the file leaves out to fit its budget", () => {
    const raw = {
      ...ledger,
      models: [
        {
          ...ledger.models[0],
          events: [
            {
              ...ledger.models[0].events[0],
              sources: [{ url: "https://example.org/a1" }],
            },
          ],
          announcementId: undefined,
          notes: undefined,
        },
      ],
    } as unknown as Ledger;
    const [model] = decodeLedger(raw).models;
    expect(model.events[0].sources[0].origin).toBe("history");
    expect(model.notes).toBe("");
    expect(model.announcementId).toBe(
      "Anthropic|2025-02-10|https://example.org/a1",
    );
  });
  it("decodes the compact index", () => {
    const index = decodeLedgerIndex({
      builtAt: "2025-12-31",
      counts: {
        confirmed: 1,
        unverified: 0,
        rejected: 0,
        unplaced: 0,
        undated: 1,
      },
      countsAllUnits: {
        confirmed: 1,
        unverified: 0,
        rejected: 0,
        unplaced: 0,
        undated: 2,
      },
      fields: [
        "id",
        "name",
        "provider",
        "apiIds",
        "placementDate",
        "placementCheck",
        "modelCard",
      ],
      providers: ["Anthropic"],
      providerSlugs: ["anthropic"],
      entries: [
        [
          "~claude-3-haiku-20240307",
          "Claude 3 Haiku",
          0,
          ["claude-3-haiku-20240307"],
          "2024-03-04",
          1,
          0,
        ],
        ["claude-opus-5", "Claude Opus 5", 0, [], null, null, 1],
        ["~claude-1.0", "Claude", 0, 1, null, null, 0],
      ],
    });
    expect(index.entries[0]).toEqual({
      id: "ledger:anthropic:claude-3-haiku-20240307",
      name: "Claude 3 Haiku",
      provider: "Anthropic",
      apiIds: ["claude-3-haiku-20240307"],
      placementDate: "2024-03-04",
      placementCheck: "confirmed",
      modelCard: null,
    });
    expect(index.entries[1]).toMatchObject({
      modelCard: "claude-opus-5",
      placementCheck: null,
    });
    // 1 in apiIds: the only API id is the id after "~".
    expect(index.entries[2]).toMatchObject({
      id: "ledger:anthropic:claude-1.0",
      apiIds: ["claude-1.0"],
    });
  });
});

describe("truth rules", () => {
  it("exports no aggregate statistic or share", () => {
    for (const name of Object.keys(releases))
      expect(name).not.toMatch(/mean|median|average|avg|percent|share|ratio/i);
  });
  it("does not import the availability module (U17 joins it at runtime)", () => {
    const source = readFileSync("src/lib/releases.ts", "utf8");
    expect(source).not.toMatch(/from\s+["'][^"']*availability/);
  });
  it("loads the committed ledger and index the same way the views will", async () => {
    const [full, index] = await Promise.all([
      releases.loadLedger(),
      releases.loadLedgerIndex(),
    ]);
    expect(index.entries).toHaveLength(full.models.length);
    const haiku = full.models.find(
      (m) => m.id === "ledger:anthropic:claude-3-haiku-20240307",
    )!;
    expect(haiku.catalog.modelCard).toBeNull();
    for (const model of full.models) {
      const placed = model.placement
        ? model.events[model.placement.eventIndex]
        : null;
      if (placed) expect(placed.sources[0].url).toMatch(/^https?:\/\//);
      expect(model.announcementId).toBe(
        placed
          ? `${model.provider}|${placed.date}|${placed.sources[0].url}`
          : null,
      );
      // "No date found" only for a model with no usable date at all.
      if (dateStateOf(model) === "undated")
        expect(
          model.events.filter((e) => e.date && e.check !== "rejected"),
          model.id,
        ).toEqual([]);
    }
    // The index counts agree with the ledger, state by state: over every
    // unit, and in the view's default unit (models only), so a "confirmed
    // releases" figure read from the index equals the view's own count.
    const states = full.models.map((model) => dateStateOf(model));
    for (const [state, n] of Object.entries(index.countsAllUnits))
      expect(states.filter((s) => s === state).length, state).toBe(n);
    const defaults = releases.countedReleases(full);
    for (const [state, n] of Object.entries(index.counts))
      expect(defaults.filter((row) => row.state === state).length, state).toBe(
        n,
      );
    // No two default rows read the same: a reader can tell them apart.
    const seen = new Set<string>();
    for (const row of defaults) {
      const key = `${row.provider}|${row.name.toLowerCase()}`;
      expect(seen.has(key), key).toBe(false);
      seen.add(key);
    }
    // A corrected date is sourced first to the page the second check used.
    for (const model of full.models)
      for (const event of model.events)
        if (
          event.verification?.status === "corrected" &&
          event.verification.url
        )
          expect(event.sources[0].url, model.id).toBe(event.verification.url);
    // Every API id is an id a provider serves: no placeholder or description.
    for (const model of full.models)
      for (const id of model.apiIds)
        expect(id, model.id).toMatch(/^[A-Za-z0-9][A-Za-z0-9._/@:+-]*$/);
    // Each API id belongs to one model, so a model is counted once (D-18).
    const owners = new Map<string, string>();
    for (const model of full.models)
      for (const id of model.apiIds) {
        const key = `${model.provider}|${id.toLowerCase()}`;
        expect(
          owners.get(key),
          `${id} in ${model.id} and ${owners.get(key)}`,
        ).toBeUndefined();
        owners.set(key, model.id);
      }
  });
});

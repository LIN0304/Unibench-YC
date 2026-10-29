import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  AVAILABILITY_CHECKS,
  FIRST_PARTY,
  availabilityRows,
  freshness,
  glyphFor,
  isUnavailable,
  type AvailabilityDetail,
  type AvailabilityRow,
  type ChecksFile,
} from "../src/lib/availability";
import {
  HOST_KINDS,
  READ_WORDS,
  SUMMARY_BATCHES,
  axisModel,
  coverage,
  coverageSentence,
  deprecationCell,
  discoveredWords,
  entryMixWords,
  evidenceSource,
  fillWord,
  firstHand,
  firstHandState,
  glyphRowWords,
  glyphRows,
  lastSupported,
  lastSupportedCell,
  nameLink,
  notAnnounced,
  openItems,
  packLane,
  providerCoverage,
  readModeOf,
  releaseHref,
  replacementCell,
  retirementCell,
  seedWords,
  statusCounts,
  totalsWords,
  unavailableDeck,
  type ListedSourceNote,
} from "../src/components/live/availabilityModel";

// The API availability tab's words and counts (SPEC §3.4), each recomputed
// here from the committed data files, never only from the helper that
// prints it.
const json = <T>(path: string): T =>
  JSON.parse(readFileSync(path, "utf8")) as T;
const rows = availabilityRows();
const detail = json<AvailabilityDetail>("data/availability/models.json");
const detailOf = new Map(detail.models.map((m) => [m.key, m]));
const notes = json<{ sources: ListedSourceNote[] }>(
  "data/availability/sources.json",
).sources;
const history = json<{
  providers: Record<string, { batch: string; gaps: string[] }>;
}>("data/history/coverage.json");
const ledger = json<{ models: { id: string; unit: string }[] }>(
  "data/releases/ledger.json",
);
const TODAY = "2026-10-28";

const kindOf = (row: AvailabilityRow) =>
  evidenceSource(row.firstEvidenceUrl)?.kind ?? null;
const modeOf = (row: AvailabilityRow) => readModeOf(detailOf.get(row.key));
const established = (row: AvailabilityRow) =>
  firstHand(kindOf(row), modeOf(row));

describe("coverage: which listed sources are read", () => {
  it("says the coverage line exactly against the committed data", () => {
    const sources = Object.entries(AVAILABILITY_CHECKS.sources);
    // Recomputed straight from the files.
    expect(sources).toHaveLength(42);
    expect(sources.filter(([, s]) => s.enabled)).toHaveLength(20);
    expect(new Set(rows.map((r) => r.provider)).size).toBe(15);
    expect(sources.filter(([id]) => id.startsWith("history-"))).toHaveLength(
      19,
    );
    expect(coverageSentence(coverage(rows, AVAILABILITY_CHECKS, notes))).toBe(
      "20 of 42 listed sources are enabled, covering 11 of the 15 providers with entries. " +
        "22 stay disabled: 2 provider pages whose URL has not been confirmed (Meta and Moonshot AI), " +
        "1 provider page without a reviewed adapter (MiniMax release notes) and 19 pages cited by the sourced history that no person has reviewed yet. " +
        "NVIDIA and Tencent have no listed source. " +
        "Thinking Machines Lab's 2 enabled sources cover Tinker only; its own 2 API entries have none. " +
        "2 of the 20 enabled sources have been read once, in a local run on 22 Oct 2026; 18 have not been read.",
    );
  });

  it("recomputes the line from a changed registry", () => {
    // Meta's page confirmed and enabled, and read by a scheduled run.
    const checks: ChecksFile = JSON.parse(JSON.stringify(AVAILABILITY_CHECKS));
    checks.sources["meta-models"].enabled = true;
    checks.sources["meta-models"].lastSuccessAt = "2026-11-02T06:23:00Z";
    checks.lastScheduledRunAt = "2026-11-02T06:23:00Z";
    const c = coverage(rows, checks, notes);
    expect(c.enabled).toBe(21);
    expect(c.covered).toBe(12);
    expect(c.unconfirmed).toEqual(["Moonshot AI"]);
    expect(c.read).toBe(3);
    expect(c.localRunOn).toBeNull();
    const words = coverageSentence(c);
    expect(words).toContain(
      "21 of 42 listed sources are enabled, covering 12 of the 15 providers with entries.",
    );
    expect(words).toContain(
      "21 stay disabled: 1 provider page whose URL has not been confirmed (Moonshot AI),",
    );
    expect(words).toContain(
      "3 of the 21 enabled sources have been read; 18 have not been read.",
    );
    expect(words).not.toContain("local run");
  });

  it("lists every provider and platform with its entries and sources", () => {
    const table = providerCoverage(rows, AVAILABILITY_CHECKS);
    expect(table).toHaveLength(17);
    expect(table.reduce((s, r) => s + r.entries, 0)).toBe(252);
    expect(table.reduce((s, r) => s + r.listed, 0)).toBe(42);
    expect(table.reduce((s, r) => s + r.enabled, 0)).toBe(20);
    expect(
      table.find((r) => r.key === "Thinking Machines Lab|tinker"),
    ).toMatchObject({
      entries: 20,
      enabled: 2,
    });
    expect(
      table.find((r) => r.key === `Thinking Machines Lab|${FIRST_PARTY}`),
    ).toMatchObject({
      entries: 2,
      enabled: 0,
      listed: 0,
    });
    expect(
      table.find((r) => r.key === `Anthropic|${FIRST_PARTY}`),
    ).toMatchObject({ read: 2 });
  });

  it("names the open items until the data closes them", () => {
    expect(openItems(rows, AVAILABILITY_CHECKS)).toBe(
      "Open items: the scheduled monitor has not run, so no status here was set by it; " +
        "18 of the 20 enabled sources have not been read; NVIDIA and Tencent have no listed source; " +
        "Meta's and Moonshot AI's listed sources are disabled; " +
        "Thinking Machines Lab's own API has no enabled source (2 entries).",
    );
  });
});

describe("where each date comes from", () => {
  it("knows the kind of every first-evidence host, with the counts the spec pins", () => {
    const status = json<{ tables: { firstEvidenceUrl: string[] } }>(
      "data/availability/status.json",
    );
    expect(status.tables.firstEvidenceUrl).toHaveLength(27);
    for (const url of status.tables.firstEvidenceUrl)
      expect(HOST_KINDS[new URL(url).hostname], url).toBeDefined();
    const byKind: Record<string, number> = {};
    for (const row of rows) {
      const kind = kindOf(row) ?? "none";
      byKind[kind] = (byKind[kind] ?? 0) + 1;
    }
    expect(byKind).toEqual({
      "provider documentation": 158,
      "provider announcement": 3,
      "provider forum": 10,
      "independent page": 15,
      none: 66,
    });
    // An unknown host is never called documentation.
    expect(evidenceSource("https://unknown.example/x")).toEqual({
      url: "https://unknown.example/x",
      host: "unknown.example",
      kind: null,
    });
  });

  it("reads the read mode from each batch's own notes", () => {
    const notesOf = (batch: string) =>
      Object.values(history.providers)
        .filter((p) => p.batch === batch)
        .flatMap((p) => p.gaps)
        .join("\n");
    for (const [batch, rule] of Object.entries(SUMMARY_BATCHES))
      expect(notesOf(batch), batch).toContain(rule.quote);
    // No other batch says its lifecycle evidence is search-result text.
    const batches = new Set(
      Object.values(history.providers).map((p) => p.batch),
    );
    for (const batch of batches)
      if (!(batch in SUMMARY_BATCHES))
        expect(notesOf(batch), batch).not.toMatch(
          /lifecycle row was taken from search|Evidence strings (for non-snapshot rows )?are (the )?text returned by (the )?WebSearch/i,
        );
    const modes: Record<string, number> = {};
    for (const row of rows) {
      const mode = modeOf(row) ?? "none";
      modes[mode] = (modes[mode] ?? 0) + 1;
    }
    expect(modes).toEqual({ read: 119, summary: 67, none: 66 });
    // The two batches give 54 and 13 of them.
    const summaryBatches = rows
      .filter((r) => modeOf(r) === "summary")
      .map((r) => detailOf.get(r.key)!.evidence[0].sourceId);
    expect(
      summaryBatches.filter((s) => s === "history:releases-openai"),
    ).toHaveLength(54);
    expect(
      summaryBatches.filter((s) => s === "history:releases-meta-xai"),
    ).toHaveLength(13);
    expect(READ_WORDS.summary).toBe(
      "quoted from a search summary; page not opened",
    );
    // A retained x.ai news page in the Meta/SpaceXAI batch counts as read.
    expect(
      readModeOf({
        evidence: [
          {
            sourceId: "history:releases-meta-xai",
            url: "https://x.ai/news/grok-3",
            sha256: null,
            checkedAt: null,
            snippet: "",
          },
        ],
      }),
    ).toBe("read");
  });

  it("draws a date filled only when the provider's own page was read", () => {
    const exact = (status: string) =>
      rows.filter(
        (r) =>
          r.status === status &&
          r.retirementDateKind === "exact" &&
          r.retirementDate,
      );
    const split = (list: AvailabilityRow[]) => [
      list.filter(established).length,
      list.filter((r) => !established(r)).length,
    ];
    expect(split(exact("retired"))).toEqual([44, 44]);
    expect(split(exact("deprecated"))).toEqual([3, 29]);
    expect(firstHand("provider forum", "read")).toBe(false);
    expect(firstHand("provider documentation", "summary")).toBe(false);
    expect(firstHand("provider announcement", "read")).toBe(true);
    // While the per-entry record is not loaded, a provider's own page is
    // neither read nor a summary as far as the page can say; another page
    // never is first-hand, record or not.
    expect(firstHandState("provider documentation", undefined)).toBeNull();
    expect(firstHandState("provider announcement", undefined)).toBeNull();
    expect(firstHandState("provider forum", undefined)).toBe(false);
    expect(firstHandState("independent page", undefined)).toBe(false);
    expect(firstHandState(null, undefined)).toBe(false);
    expect(firstHandState("provider documentation", "read")).toBe(true);
    expect(firstHandState("provider documentation", "summary")).toBe(false);
    expect(firstHandState("provider documentation", null)).toBe(false);
  });
});

describe("status per entry", () => {
  it("adds the provider rows up to every entry, with the totals and words the spec pins", () => {
    const glyphs = glyphRows(rows, AVAILABILITY_CHECKS, glyphFor);
    expect(glyphs).toHaveLength(17);
    expect(glyphs.reduce((s, r) => s + r.total, 0)).toBe(252);
    expect(glyphs.reduce((s, r) => s + [...r.glyphs].length, 0)).toBe(252);
    const counts = statusCounts(rows);
    expect(counts).toEqual({
      available: 25,
      deprecated: 46,
      retired: 102,
      unlisted: 0,
      unknown: 66,
      "not-applicable": 13,
    });
    expect(totalsWords(counts)).toBe(
      "25 available · 46 deprecated · 102 unavailable (retired or no longer listed) · 66 not checked · 13 evaluation configurations or base checkpoints = 252 entries",
    );
    expect(entryMixWords(rows)).toBe(
      "252 entries — one model or configuration on one platform each: 216 API entries on the makers' own APIs, 20 on Tinker, 3 on Vertex AI and 13 evaluation configurations or base checkpoints that are not API models.",
    );
    const openai = glyphs.find((r) => r.key === `OpenAI|${FIRST_PARTY}`)!;
    expect([...openai.glyphs]).toHaveLength(67);
    expect(glyphRowWords(openai)).toBe(
      "OpenAI: 67 entries — 28 deprecated, 26 unavailable (retired) and 13 not checked.",
    );
    // A row with no enabled source never reads as watched.
    expect(
      glyphRowWords(glyphs.find((r) => r.key === `NVIDIA|${FIRST_PARTY}`)!),
    ).toBe("NVIDIA: 3 entries — 3 not checked. No enabled source.");
  });

  it("prints Not checked and – in every date cell of unread entries, Not stated only after a read", () => {
    const today = TODAY;
    for (const row of rows) {
      const cells = [
        retirementCell(row),
        deprecationCell(row),
        replacementCell(row),
        lastSupportedCell(row, kindOf(row), modeOf(row), today),
      ];
      if (row.status === "unknown")
        for (const c of cells)
          expect(c).toEqual({ text: "Not checked", missing: true });
      else if (row.status === "not-applicable")
        for (const c of cells) expect(c).toEqual({ text: "–", missing: true });
      else for (const c of cells) expect(c.text).not.toMatch(/Not checked|^–$/);
    }
    expect(rows.filter((r) => r.status === "unknown")).toHaveLength(66);
    expect(rows.filter((r) => r.status === "not-applicable")).toHaveLength(13);
    // Every Not stated cell belongs to an entry whose source was read.
    for (const row of rows)
      if (retirementCell(row).text === "Not stated")
        expect(row.firstEvidenceUrl).toBeTruthy();
  });
});

describe("the retirement axis", () => {
  const model = axisModel(rows, established);
  const entries = model.lanes.flatMap((l) => l.marks.flatMap((m) => m.entries));
  const of = (kind: string) => entries.filter((e) => e.kind === kind);

  it("draws every dated entry once per date, filled or hollow by its source", () => {
    const split = (kind: string) => [
      of(kind).filter((e) => e.firstHand === true).length,
      of(kind).filter((e) => e.firstHand === false).length,
    ];
    expect(of("retired")).toHaveLength(88);
    expect(split("retired")).toEqual([44, 44]);
    expect(of("scheduled")).toHaveLength(32);
    expect(split("scheduled")).toEqual([3, 29]);
    expect(of("not-before")).toHaveLength(29);
    expect(
      of("not-before").filter((e) => e.row.status === "available"),
    ).toHaveLength(16);
    // Deprecation dates and not-before dates follow the same rule (R-6).
    expect(split("not-before")).toEqual([28, 1]);
    expect(of("deprecation")).toHaveLength(76);
    expect(split("deprecation")).toEqual([30, 46]);
    expect(of("last-supported")).toHaveLength(0);
    expect(model.from).toBe("2023-06-13");
    expect(model.to).toBe("2027-10-07");
    // The rows the axis draws are exactly the rows with any of those dates.
    const dated = rows.filter(
      (r) =>
        r.status !== "unknown" &&
        r.status !== "not-applicable" &&
        (r.deprecatedAt ||
          (r.retirementDateKind === "exact" && r.retirementDate) ||
          (r.retirementDateKind === "not-before" && r.retirementNotBefore)),
    );
    expect(model.dated.map((r) => r.key).sort()).toEqual(
      dated.map((r) => r.key).sort(),
    );
  });

  it("draws same-day batches as one plate", () => {
    const plates = model.lanes
      .flatMap((l) => l.marks)
      .filter((m) => m.entries.length > 1)
      .map((m) => `${m.lane} ${m.kind} ${m.date} ${m.entries.length}`);
    for (const plate of [
      "Thinking Machines Lab|tinker retired 2026-06-12 19",
      `OpenAI|${FIRST_PARTY} scheduled 2026-10-23 9`,
      `SpaceXAI|${FIRST_PARTY} retired 2026-05-15 8`,
      `Anthropic|${FIRST_PARTY} retired 2024-11-06 7`,
      `Google|${FIRST_PARTY} retired 2025-09-24 5`,
      `OpenAI|${FIRST_PARTY} retired 2026-07-23 5`,
      `OpenAI|${FIRST_PARTY} deprecation 2026-04-22 14`,
      `Anthropic|${FIRST_PARTY} deprecation 2024-09-04 7`,
    ])
      expect(plates).toContain(plate);
    // A plate's own fill is every entry's: no plate is part first-hand.
    const all = model.lanes.flatMap((l) => l.marks);
    for (const mark of all)
      for (const entry of mark.entries)
        expect(entry.firstHand).toBe(mark.firstHand);
    const fillOf = (lane: string, kind: string, date: string) =>
      all.find((m) => m.lane === lane && m.kind === kind && m.date === date)!
        .firstHand;
    expect(fillOf(`Anthropic|${FIRST_PARTY}`, "retired", "2024-11-06")).toBe(
      true,
    );
    expect(fillOf(`SpaceXAI|${FIRST_PARTY}`, "retired", "2026-05-15")).toBe(
      false,
    );
    expect(fillOf(`OpenAI|${FIRST_PARTY}`, "scheduled", "2026-10-23")).toBe(
      false,
    );
    expect(fillOf(`Google|${FIRST_PARTY}`, "retired", "2025-09-24")).toBe(
      false,
    );
    // Entries per drawn fill, over every mark (plates included): the split
    // the spec pins is drawn, not only computed.
    const drawn = (kind: string) => {
      const out = { filled: 0, hollow: 0, unknown: 0 };
      for (const mark of all.filter((m) => m.kind === kind))
        out[fillWord(mark.firstHand)] += mark.entries.length;
      return out;
    };
    expect(drawn("retired")).toEqual({ filled: 44, hollow: 44, unknown: 0 });
    expect(drawn("scheduled")).toEqual({ filled: 3, hollow: 29, unknown: 0 });
    // At HEAD no same-day batch mixes first-hand and other dates, so one
    // kind on one day in one lane is one mark.
    for (const lane of model.lanes) {
      const ids = lane.marks.map((m) => `${m.kind} ${m.date}`);
      expect(new Set(ids).size).toBe(ids.length);
    }
    // A batch that mixes them splits into a filled and a hollow plate.
    const batch = rows.filter(
      (r) =>
        r.provider === "Anthropic" &&
        r.platform === FIRST_PARTY &&
        r.status === "retired" &&
        r.retirementDate === "2024-11-06",
    );
    expect(batch).toHaveLength(7);
    const mixed = axisModel(batch, (r) => r.key !== batch[0].key);
    const retiredMarks = mixed.lanes[0].marks.filter(
      (m) => m.kind === "retired",
    );
    expect(retiredMarks.map((m) => [m.firstHand, m.entries.length])).toEqual([
      [true, 6],
      [false, 1],
    ]);
  });

  it("without the per-entry record, draws no date first-hand and calls no provider page's date unverified", () => {
    const unloaded = axisModel(rows, (r) =>
      firstHandState(kindOf(r), undefined),
    );
    const marks = unloaded.lanes.flatMap((l) => l.marks);
    const loose = marks.flatMap((m) => m.entries);
    expect(loose.filter((e) => e.firstHand === true)).toHaveLength(0);
    // Every date a provider's own page gives is unknown, never "hollow".
    for (const e of loose)
      expect(e.firstHand).toBe(
        kindOf(e.row) === "provider documentation" ||
          kindOf(e.row) === "provider announcement"
          ? null
          : false,
      );
    // The six single retirement marks drawn filled once the record is in
    // are, without it, unknown: never "unverified".
    const filledSingles = model.lanes
      .flatMap((l) => l.marks)
      .filter(
        (m) =>
          m.entries.length === 1 &&
          (m.kind === "retired" || m.kind === "scheduled") &&
          m.firstHand === true,
      )
      .map((m) => `${m.kind} ${m.entries[0].row.key}`);
    expect(filledSingles).toHaveLength(6);
    for (const id of filledSingles) {
      const mark = marks.find((m) =>
        m.entries.some((e) => `${m.kind} ${e.row.key}` === id),
      )!;
      expect(mark.firstHand, id).toBeNull();
    }
  });

  it("packs a lane so no two marks share a place on a sub-row", () => {
    const from = Date.parse(model.from);
    const xOf = (date: string) =>
      ((Date.parse(date) - from) / 86_400_000) * 0.6;
    for (const lane of model.lanes) {
      const placed = packLane(lane.marks, xOf);
      const byRow = new Map<number, number[]>();
      for (const p of placed)
        byRow.set(p.row, [...(byRow.get(p.row) ?? []), p.x]);
      for (const xs of byRow.values())
        for (let i = 1; i < xs.length; i++)
          expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(24);
    }
  });

  it("collects the entries with no retirement date announced", () => {
    const none = rows.filter(notAnnounced);
    expect(none).toHaveLength(18);
    const kinds = (status: string, ...k: string[]) =>
      none.filter(
        (r) => r.status === status && k.includes(r.retirementDateKind),
      ).length;
    expect(kinds("deprecated", "tba", "none")).toBe(14);
    expect(kinds("retired", "none")).toBe(1);
    expect(kinds("available", "tba")).toBe(3);
    expect(
      none.some((r) => r.status === "unknown" || r.status === "not-applicable"),
    ).toBe(false);
    expect(model.notAnnounced.reduce((s, g) => s + g.rows.length, 0)).toBe(18);
  });

  it("names the last-supported date from the provider's page read first-hand, and a printed one apart", () => {
    const retired = rows.find(
      (r) =>
        r.status === "retired" &&
        r.retirementDateKind === "exact" &&
        kindOf(r) === "provider documentation" &&
        modeOf(r) === "read",
    )!;
    const last = lastSupported(retired, kindOf(retired), "read", TODAY)!;
    expect(last.fromRetirement).toBe(true);
    expect(last.words).toMatch(/^Last supported \d{1,2} [A-Z][a-z]{2} \d{4}$/);
    const ahead = rows.find(
      (r) =>
        r.status === "deprecated" &&
        r.retirementDateKind === "exact" &&
        r.retirementDate! > TODAY &&
        kindOf(r) === "provider documentation" &&
        modeOf(r) === "read",
    )!;
    expect(lastSupported(ahead, kindOf(ahead), "read", TODAY)!.words).toMatch(
      /^Supported until /,
    );
    // A provider page known only through a search summary was not read: its
    // date stays a retirement date, never a last-supported one.
    const summary = rows.find(
      (r) =>
        r.retirementDateKind === "exact" &&
        kindOf(r) === "provider documentation" &&
        modeOf(r) === "summary",
    )!;
    expect(
      lastSupported(summary, kindOf(summary), "summary", TODAY),
    ).toBeNull();
    expect(
      lastSupportedCell(summary, kindOf(summary), "summary", TODAY),
    ).toEqual({ text: "Not read on a provider page", missing: true });
    // Before the per-entry record has loaded nothing is known to be read,
    // and a provider page is never said to be unread either.
    expect(
      lastSupported(retired, kindOf(retired), undefined, TODAY),
    ).toBeNull();
    expect(
      lastSupportedCell(retired, kindOf(retired), undefined, TODAY),
    ).toEqual({
      text: "Unknown: how the page was read is not loaded",
      missing: true,
    });
    // A forum's or an independent page's date is never a last-supported date.
    const forum = rows.find(
      (r) => r.retirementDateKind === "exact" && kindOf(r) === "provider forum",
    )!;
    expect(
      lastSupported(forum, kindOf(forum), modeOf(forum), TODAY),
    ).toBeNull();
    expect(
      lastSupportedCell(forum, kindOf(forum), modeOf(forum), TODAY),
    ).toEqual({
      text: "Not read on a provider page",
      missing: true,
    });
    // A forum is never a provider page, record or not.
    expect(lastSupportedCell(forum, kindOf(forum), undefined, TODAY)).toEqual({
      text: "Not read on a provider page",
      missing: true,
    });
    // A printed last-supported date is its own mark when it differs.
    const printed: AvailabilityRow = {
      ...retired,
      lastSupportedDate: "2023-12-29",
    };
    expect(lastSupported(printed, "independent page", "read", TODAY)).toEqual({
      date: "2023-12-29",
      words: "Last supported 29 Dec 2023",
      fromRetirement: false,
    });
    const fixture = axisModel([printed], () => true);
    expect(fixture.lanes[0].marks.map((m) => m.kind)).toContain(
      "last-supported",
    );
    // No entry prints a separate last-supported date at HEAD.
    expect(rows.filter((r) => r.lastSupportedDate)).toHaveLength(0);
  });
});

describe("unavailable entries", () => {
  it("links names by what exists, counted by kind", () => {
    const gone = rows.filter(isUnavailable);
    expect(gone).toHaveLength(102);
    const cards = new Set(rows.map((r) => r.catalogModelId).filter(Boolean));
    const unit = new Map(ledger.models.map((m) => [m.id, m.unit]));
    const kinds: Record<string, number> = {};
    for (const row of gone) {
      const link = nameLink(row, (id) => cards.has(id));
      const kind =
        link === "release" ? `ledger ${unit.get(row.modelId!)}` : link;
      kinds[kind] = (kinds[kind] ?? 0) + 1;
    }
    expect(kinds).toEqual({
      card: 3,
      "ledger model": 51,
      "ledger snapshot": 8,
      "ledger preview": 14,
      "ledger variant": 4,
      none: 22,
    });
    expect(releaseHref("ledger:openai:gpt-4")).toBe(
      "/dashboard?view=launches&rlRelease=ledger%3Aopenai%3Agpt-4",
    );
  });

  it("says how many rest on a second-hand page and how many are Tinker's own", () => {
    const gone = rows.filter(isUnavailable);
    const sourced = gone.filter((r) => r.firstEvidenceUrl);
    const deck = unavailableDeck(rows, established);
    expect(deck[0]).toBe(
      "Retired or no longer listed, according to the source in each row.",
    );
    // Recomputed: an entry rests on another page or a summary unless its
    // provider's own page was read.
    expect(sourced.filter((r) => !established(r))).toHaveLength(45);
    expect(deck).toContain(
      "45 of these 102 entries rest on a page other than the provider's own documentation or announcement, or on a search summary of it; their rows say which.",
    );
    expect(deck).toContain(
      "20 of them are retirements on Tinker only, not on the model maker's own API.",
    );
    // Vertex AI is Google's own platform: the deck names it and says
    // nothing about any other API (both rows are Google's, both retired).
    expect(
      gone.filter((r) => r.platform === "vertex").map((r) => r.provider),
    ).toEqual(["Google", "Google"]);
    expect(deck).toContain("2 of them are retirements on Vertex AI (Google).");
    expect(deck.join(" ")).not.toMatch(/Vertex AI only/);
    expect(deck.at(-1)).toBe(
      "Models UniBench never scored are included. A linked name opens its model card or its Model releases entry; a name without a page there is plain text.",
    );
    // Without the per-entry record, no provider page is known to be a
    // summary or read: the count is of other pages only, and the rest is
    // said to be unknown, never counted as second-hand.
    const unloaded = (r: AvailabilityRow) =>
      firstHandState(kindOf(r), undefined);
    const other = sourced.filter((r) => unloaded(r) === false).length;
    const unknown = sourced.filter((r) => unloaded(r) === null).length;
    expect([other, unknown]).toEqual([17, 85]);
    const failed = unavailableDeck(rows, unloaded);
    expect(failed).toContain(
      "17 of these 102 entries rest on a page other than the provider's own documentation or announcement; their rows say which.",
    );
    expect(failed).toContain(
      "For 85 entries on the provider's own documentation or announcement, how the page was read is not loaded.",
    );
    expect(failed.join(" ")).not.toMatch(/search summary/);
  });
});

describe("the change record", () => {
  it("says what the seed took each entry from, never a count of zero changes", () => {
    expect(detail.recentChanges).toEqual([]);
    const words = seedWords(detail.models);
    expect(words).toBe(
      "No change has been confirmed by the monitor yet. On 22 Oct 2026, 171 entries were seeded from sourced history, 13 from the pricing pages and 2 from an earlier UniBench freshness audit; 66 entries have no status yet.",
    );
    expect(words).not.toMatch(/\b0\b/);
  });

  it("says why no unmapped id is listed, by whether the scheduled monitor has run", () => {
    expect(discoveredWords(AVAILABILITY_CHECKS, 0)).toBe(
      "No unmapped id has been reported: the scheduled monitor has not run yet.",
    );
    expect(
      discoveredWords(
        { ...AVAILABILITY_CHECKS, lastScheduledRunAt: "2026-11-02T06:23:00Z" },
        0,
      ),
    ).toBe("No unmapped id has been seen.");
    expect(discoveredWords(AVAILABILITY_CHECKS, 2)).toBeNull();
  });

  it("takes the monitor's words from freshness(), the scheduled run's date and never a local read", () => {
    expect(freshness(AVAILABILITY_CHECKS)).toMatchObject({
      frame: "API DOCS MONITOR :: SEEDED 22 OCT 2026",
      words:
        "Seeded from sourced history on 22 Oct 2026; the scheduled monitor has not run yet.",
    });
    const scheduled: ChecksFile = {
      ...AVAILABILITY_CHECKS,
      lastScheduledRunAt: "2026-11-02T06:23:00Z",
      sources: {
        ...AVAILABILITY_CHECKS.sources,
        "anthropic-models-md": {
          ...AVAILABILITY_CHECKS.sources["anthropic-models-md"],
          lastSuccessAt: "2026-11-03T09:00:00Z",
        },
      },
    };
    const fresh = freshness(scheduled, new Date("2026-11-02T12:00:00Z"));
    expect(fresh.frame).toBe(
      "API DOCS MONITOR :: LAST SCHEDULED RUN 2 NOV 2026",
    );
    expect(fresh.words).toContain("Checked every 6 hours by a scheduled job");
    expect(fresh.words).not.toContain("Seeded");
  });
});

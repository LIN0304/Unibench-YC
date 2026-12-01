import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  availabilityFor,
  availabilityRows,
  availabilityWords,
  daysUntil,
  expandStatus,
  freshness,
  glyphFor,
  isUnavailable,
  lifecycleForLedger,
  platformNote,
  providerSummary,
  staleFor,
  unverifiedNote,
  type AvailabilityRow,
  type AvailabilityStatus,
  type ChecksFile,
} from "../src/lib/availability";
import { AvailabilityTag } from "../src/components/availability/AvailabilityTag";
import { AvailabilityPill } from "../src/components/availability/AvailabilityPill";

const TODAY = "2026-11-01";

const base: AvailabilityRow = {
  key: "acme:model-1",
  modelId: "ledger:acme:model-1",
  catalogModelId: null,
  provider: "Acme",
  platform: "first-party-api",
  skuKind: "api",
  apiIds: ["model-1"],
  status: "available",
  providerState: null,
  deprecatedAt: null,
  retirementDate: null,
  retirementDateKind: "none",
  retirementNotBefore: null,
  lastSupportedDate: null,
  replacement: null,
  routesTo: null,
  conflict: null,
  statusSince: null,
  lastCheckedAt: null,
  firstEvidenceUrl: "https://acme.example/docs/deprecations",
  origin: "history-confirmed",
};
const row = (fields: Partial<AvailabilityRow>): AvailabilityRow => ({
  ...base,
  ...fields,
});
const label = (fields: Partial<AvailabilityRow>, today = TODAY) =>
  availabilityWords(row(fields), today).label;

/** Every §6.2 row, with the exact words the reader sees. */
const CASES: [string, Partial<AvailabilityRow>, string, string[]][] = [
  [
    "available",
    { status: "available", providerState: "Active" },
    "Available",
    [],
  ],
  [
    "available legacy",
    { status: "available", providerState: "Legacy" },
    "Available",
    ["Legacy"],
  ],
  [
    "deprecated exact, far",
    {
      status: "deprecated",
      retirementDate: "2027-03-30",
      retirementDateKind: "exact",
    },
    "Deprecated · retires 30 Mar 2027",
    [],
  ],
  [
    "deprecated exact, under 30 days",
    {
      status: "deprecated",
      retirementDate: "2026-11-13",
      retirementDateKind: "exact",
    },
    "Deprecated · retires 13 Nov 2026",
    ["in 12 days"],
  ],
  [
    "deprecated exact, passed",
    {
      status: "deprecated",
      retirementDate: "2026-10-02",
      retirementDateKind: "exact",
    },
    "Deprecated · retires 2 Oct 2026",
    ["retirement date passed · not confirmed by a docs check"],
  ],
  [
    "deprecated not-before",
    {
      status: "deprecated",
      retirementNotBefore: "2026-10-15",
      retirementDateKind: "not-before",
    },
    "Deprecated · retirement not before 15 Oct 2026",
    [],
  ],
  [
    "deprecated tba",
    { status: "deprecated", retirementDateKind: "tba" },
    "Deprecated · retirement date not announced",
    [],
  ],
  [
    "retired exact",
    {
      status: "retired",
      retirementDate: "2026-04-20",
      retirementDateKind: "exact",
    },
    "Unavailable · retired 20 Apr 2026",
    [],
  ],
  [
    "retired, no date",
    { status: "retired" },
    "Unavailable · retirement date not published",
    [],
  ],
  [
    "retired with last supported and routing",
    {
      status: "retired",
      retirementDate: "2026-04-20",
      retirementDateKind: "exact",
      lastSupportedDate: "2026-04-19",
      routesTo: "DeepSeek-V4.1-Flash",
    },
    "Unavailable · retired 20 Apr 2026",
    [
      "Last supported 19 Apr 2026",
      "the provider's notice said requests to this id would be routed to DeepSeek-V4.1-Flash",
    ],
  ],
  [
    "unlisted",
    { status: "unlisted", statusSince: "2026-11-03T06:23:00Z" },
    "Unavailable · no longer listed since 3 Nov 2026",
    [],
  ],
  [
    "unknown",
    { status: "unknown", origin: "history-unverified" },
    "Not checked",
    [],
  ],
  [
    "not-applicable",
    { status: "not-applicable", skuKind: "harness-config", origin: "catalog" },
    "Not an API model",
    [],
  ],
];

describe("availabilityWords", () => {
  it.each(CASES)("%s", (_name, fields, expected, qualifiers) => {
    const words = availabilityWords(row(fields), TODAY);
    expect(words.label).toBe(expected);
    expect(words.qualifiers).toEqual(qualifiers);
  });

  it("says Unavailable only for retired and unlisted", () => {
    for (const [, fields] of CASES) {
      const words = availabilityWords(row(fields), TODAY);
      const all = [words.label, ...words.qualifiers, ...words.overlays].join(
        " ",
      );
      expect(all.includes("Unavailable")).toBe(isUnavailable(row(fields)));
    }
    for (const committed of availabilityRows()) {
      const words = availabilityWords(committed, TODAY);
      expect(words.label.startsWith("Unavailable")).toBe(
        isUnavailable(committed),
      );
    }
  });

  it("never prints Last supported without a lastSupportedDate", () => {
    for (const committed of availabilityRows()) {
      const words = availabilityWords(committed, TODAY);
      expect(
        [words.label, ...words.qualifiers].join(" ").includes("Last supported"),
      ).toBe(Boolean(committed.lastSupportedDate) && isUnavailable(committed));
    }
    expect(
      label({
        status: "retired",
        retirementDate: "2026-04-20",
        retirementDateKind: "exact",
      }),
    ).not.toMatch(/Last supported|19 Apr/);
  });

  it("leaves a passed not-before date alone", () => {
    const haiku = {
      status: "available" as const,
      providerState: "Active",
      retirementDateKind: "not-before" as const,
      retirementNotBefore: "2026-10-15",
    };
    const words = availabilityWords(row(haiku), "2026-12-31");
    expect(words.label).toBe("Available");
    expect(words.qualifiers).toEqual([]);
    expect(label({ ...haiku, status: "deprecated" }, "2026-12-31")).toBe(
      "Deprecated · retirement not before 15 Oct 2026",
    );
  });

  it("prints countdowns in whole days, as of the build date when it is old", () => {
    const fields = {
      status: "deprecated" as const,
      retirementDate: "2026-11-02",
      retirementDateKind: "exact" as const,
    };
    expect(availabilityWords(row(fields), TODAY).qualifiers).toEqual([
      "in 1 day",
    ]);
    expect(
      availabilityWords(row({ ...fields, retirementDate: TODAY }), TODAY)
        .qualifiers,
    ).toEqual(["today"]);
    expect(
      availabilityWords(row(fields), TODAY, { asOf: "2026-11-01" }).qualifiers,
    ).toEqual(["in 1 day as of 1 Nov 2026"]);
    expect(availabilityWords(row(fields), TODAY).soon).toBe(true);
  });

  it("adds the stale and conflict overlays with their own words", () => {
    const words = availabilityWords(
      row({ conflict: ["https://a.example", "https://b.example"] }),
      TODAY,
      {
        stale: { asOf: "2026-11-02T00:00:00Z", since: "2026-11-04T06:00:00Z" },
      },
    );
    expect(words.overlays).toEqual([
      "as of 2 Nov 2026 · docs unreachable since 4 Nov 2026",
      "sources disagree",
    ]);
  });

  it("treats a missing row as Not checked", () => {
    expect(availabilityWords(null, TODAY).label).toBe("Not checked");
  });
});

describe("dates and freshness", () => {
  it("counts whole days", () => {
    expect(daysUntil("2026-11-30", "2026-11-18")).toBe(12);
    expect(daysUntil("2026-03-01", "2026-02-28")).toBe(1);
    expect(daysUntil("2026-10-15", "2026-10-22")).toBe(-7);
  });

  const checks = (entries: Partial<ChecksFile>): ChecksFile => ({
    runAt: null,
    sources: {},
    ...entries,
  });
  const source = (fields: Record<string, unknown>) => ({
    provider: "Anthropic",
    platform: "first-party-api",
    role: "lifecycle",
    enabled: true,
    url: "https://x",
    lastCheckedAt: null,
    lastSuccessAt: null,
    status: "ok" as const,
    consecutiveFailures: 0,
    failingSince: null,
    sha256: null,
    error: null,
    ...fields,
  });

  it("says seeded before the first scheduled run", () => {
    const state = freshness(
      checks({
        seededAt: "2026-10-22T02:55:00Z",
        sources: { a: source({ lastSuccessAt: "2026-10-22T03:00:00Z" }) },
      }),
    );
    expect(state.state).toBe("seeded");
    expect(state.words).toBe(
      "Seeded from sourced history on 22 Oct 2026; the scheduled monitor has not run yet.",
    );
  });

  it("names the last scheduled run while fresh and after 48 hours", () => {
    const file = checks({
      lastScheduledRunAt: "2026-10-21T06:23:00Z",
      sources: { a: source({ lastSuccessAt: "2026-10-21T06:23:00Z" }) },
    });
    const fresh = freshness(file, new Date("2026-10-22T00:00:00Z"));
    expect(fresh.state).toBe("fresh");
    expect(fresh.frame).toBe(
      "API DOCS MONITOR :: LAST SCHEDULED RUN 21 OCT 2026",
    );
    expect(fresh.words).toBe(
      "Checked every 6 hours by a scheduled job; a change is recorded after two consecutive checks agree.",
    );
    const stale = freshness(file, new Date("2026-10-23T07:00:00Z"));
    expect(stale.words).toBe("No scheduled run since 21 Oct 2026.");
  });

  it("dates freshness by the scheduled run, not a newer local read", () => {
    // A local run writes lastSuccessAt too; it must not move the monitor's date.
    const file = checks({
      lastScheduledRunAt: "2026-10-21T06:23:00Z",
      sources: { a: source({ lastSuccessAt: "2026-10-25T09:00:00Z" }) },
    });
    const state = freshness(file, new Date("2026-10-26T00:00:00Z"));
    expect(state.state).toBe("stale");
    expect(state.frame).toBe(
      "API DOCS MONITOR :: LAST SCHEDULED RUN 21 OCT 2026",
    );
    expect(state.words).toBe("No scheduled run since 21 Oct 2026.");
    expect(state.checkedAt).toBe("2026-10-21T06:23:00Z");
  });

  it("marks rows stale only after 48 hours of failure on their own platform", () => {
    const file = checks({
      sources: {
        a: source({
          status: "error",
          lastSuccessAt: "2026-11-02T00:00:00Z",
          failingSince: "2026-11-03T00:00:00Z",
        }),
      },
    });
    expect(
      staleFor(
        { provider: "Anthropic", platform: "first-party-api" },
        file,
        new Date("2026-11-05T00:00:00Z"),
      ),
    ).toEqual({
      asOf: "2026-11-02T00:00:00Z",
      since: "2026-11-03T00:00:00Z",
    });
    expect(
      staleFor(
        { provider: "Anthropic", platform: "first-party-api" },
        file,
        new Date("2026-11-03T12:00:00Z"),
      ),
    ).toBeNull();
    expect(
      staleFor(
        { provider: "Anthropic", platform: "vertex" },
        file,
        new Date("2026-11-05T00:00:00Z"),
      ),
    ).toBeNull();
  });
});

describe("committed data", () => {
  it("expands every status.json row and finds rows by model id, key and API id", () => {
    const rows = availabilityRows();
    expect(rows.length).toBeGreaterThan(75);
    // The scheduled monitor may since have confirmed a change to either row with
    // its own evidence; the seed's facts are asserted only while they still stand.
    const haiku3 = availabilityFor("ledger:anthropic:claude-3-haiku-20240307");
    expect(haiku3?.key).toBe("anthropic:claude-3-haiku-20240307");
    if (haiku3?.origin !== "monitor") {
      expect(haiku3?.status).toBe("retired");
      expect(haiku3?.retirementDate).toBe("2026-04-20");
    }
    expect(availabilityFor("CLAUDE-3-HAIKU-20240307")).toBe(haiku3);
    const haiku45 = availabilityFor("claude-haiku-4-5");
    expect(haiku45?.catalogModelId).toBe("claude-haiku-4-5");
    if (haiku45?.origin !== "monitor")
      expect(haiku45?.retirementNotBefore).toBeTruthy();
    expect(availabilityFor("claude-haiku-4-5-20251001")).toBe(haiku45);
    expect(
      lifecycleForLedger(["claude-haiku-4-5-20251001", "claude-haiku-4-5"]),
    ).toEqual([haiku45]);
  });

  it("answers a model id with that model's own row, never another model's", () => {
    const groups = new Map<string, AvailabilityRow[]>();
    for (const committed of availabilityRows()) {
      if (!committed.modelId) continue;
      const id = `${committed.platform}|${committed.modelId}`;
      groups.set(id, [...(groups.get(id) ?? []), committed]);
    }
    for (const [id, members] of groups) {
      const [platform, modelId] = [
        id.slice(0, id.indexOf("|")),
        id.slice(id.indexOf("|") + 1),
      ];
      const found = availabilityFor(modelId, platform);
      expect(found?.modelId, id).toBe(modelId);
      if (members.length > 1) {
        // Several API ids of one release-ledger model: the row of the id it is named after.
        const tail = modelId.slice(modelId.lastIndexOf(":") + 1).toLowerCase();
        const named = members.find((member) =>
          member.apiIds.some((apiId) => apiId.toLowerCase() === tail),
        );
        if (named) expect(found, id).toBe(named);
      }
    }
    // Every answer is a row of an API id the ledger model itself holds (o3 answers
    // with its o3-2025-04-16 snapshot, never with o4-mini's row).
    const ledger = JSON.parse(
      readFileSync("data/releases/ledger.json", "utf8"),
    ) as {
      models: { id: string; apiIds?: string[] }[];
    };
    let checked = 0;
    for (const model of ledger.models) {
      const found = availabilityFor(model.id);
      if (!found || found.catalogModelId) continue;
      const held = (model.apiIds ?? []).map((id) => id.toLowerCase());
      expect(
        found.apiIds.some((id) => held.includes(id.toLowerCase())),
        model.id,
      ).toBe(true);
      checked += 1;
    }
    expect(checked).toBeGreaterThan(100);
  });

  it("never lets a third-party platform row answer for the model maker", () => {
    const tinker = availabilityFor("Kimi-K2.5", "tinker");
    expect(tinker?.provider).toBe("Thinking Machines Lab");
    expect(availabilityFor("Kimi-K2.5")?.platform ?? "first-party-api").toBe(
      "first-party-api",
    );
    for (const committed of availabilityRows())
      if (committed.platform !== "first-party-api") {
        expect(platformNote(committed)).not.toMatch(/first-party API/);
        expect(["Thinking Machines Lab", "Google"]).toContain(
          committed.provider,
        );
      }
    const summary = providerSummary();
    const tml = summary.find(
      (entry) => entry.provider === "Thinking Machines Lab",
    );
    expect(tml?.platforms.map((entry) => entry.platform)).toContain("tinker");
    expect(
      summary.every((entry) =>
        entry.platforms.every((nested) => nested.provider === entry.provider),
      ),
    ).toBe(true);
  });

  it("uses the provider's own platform sentence for Anthropic", () => {
    expect(
      platformNote({ provider: "Anthropic", platform: "first-party-api" }),
    ).toMatch(
      /^On Anthropic-operated platforms .*Bedrock and Google Cloud set their own dates\.$/,
    );
    expect(
      platformNote({ provider: "OpenAI", platform: "first-party-api" }),
    ).toBe("On the first-party API. Partner clouds set their own dates.");
  });

  it("summarises 15 provider tiles with counts that add up", () => {
    const summary = providerSummary();
    expect(summary).toHaveLength(15);
    const rows = availabilityRows();
    let total = 0;
    for (const entry of summary)
      for (const part of [entry, ...entry.platforms]) {
        const c = part.counts;
        total +=
          c.available +
          c.deprecated +
          c.unavailable +
          c.notChecked +
          c.notApplicable;
        expect(c.checked).toBeLessThanOrEqual(c.mapped);
      }
    expect(total).toBe(rows.length);
  });

  it("round-trips the columnar encoding", () => {
    const file = JSON.parse(
      readFileSync("data/availability/status.json", "utf8"),
    );
    const models = JSON.parse(
      readFileSync("data/availability/models.json", "utf8"),
    ).models;
    const rows = expandStatus(file);
    rows.forEach((compact, index) => {
      expect(compact.key).toBe(models[index].key);
      expect(compact.modelId).toBe(models[index].modelId ?? null);
      expect(compact.apiIds).toEqual(models[index].apiIds);
      expect(compact.status).toBe(models[index].status);
    });
  });

  it("writes the unverified history claim only inside the disclosure, marked", () => {
    const note = unverifiedNote({
      key: "x",
      status: "unknown",
      origin: "history-unverified",
      evidence: [],
      history: [],
      unverifiedClaim: {
        providerState: "Retired",
        deprecationDate: null,
        retirementDate: "2026-04-20",
        retirementDateKind: "exact",
        retirementNotBefore: null,
        sourceUrl: "https://x",
        snippet: "",
      },
    });
    expect(note).toBe(
      "Sourced history says retired (Unverified: 20 Apr 2026); not yet independently checked or seen by the monitor.",
    );
    expect(
      availabilityWords(
        row({ status: "unknown", origin: "history-unverified" }),
        TODAY,
      ).label,
    ).toBe("Not checked");
  });
});

const STATUSES: [AvailabilityStatus, Partial<AvailabilityRow>, string][] = [
  ["available", { status: "available" }, "Available"],
  [
    "deprecated",
    {
      status: "deprecated",
      retirementDate: "2026-11-30",
      retirementDateKind: "exact",
    },
    "Deprecated · retires 30 Nov 2026",
  ],
  [
    "retired",
    {
      status: "retired",
      retirementDate: "2026-04-20",
      retirementDateKind: "exact",
    },
    "Unavailable · retired 20 Apr 2026",
  ],
  [
    "unlisted",
    { status: "unlisted", statusSince: "2026-11-03" },
    "Unavailable · no longer listed since 3 Nov 2026",
  ],
  ["unknown", { status: "unknown" }, "Not checked"],
  [
    "not-applicable",
    { status: "not-applicable", skuKind: "base-checkpoint" },
    "Not an API model",
  ],
];

describe("AvailabilityTag and AvailabilityPill", () => {
  it.each(STATUSES)(
    "render [data-state], the glyph and the words for %s",
    (status, fields, words) => {
      const tag = renderToStaticMarkup(
        createElement(AvailabilityTag, { row: row(fields), today: TODAY }),
      );
      expect(tag).toContain(`data-state="${status}"`);
      expect(tag).toContain(`aria-hidden="true">${glyphFor(status)}</span>`);
      expect(tag).toContain(words);
      const pill = renderToStaticMarkup(
        createElement(AvailabilityPill, { row: row(fields), today: TODAY }),
      );
      expect(pill).toContain(`data-state="${status}"`);
      expect(pill).toContain(words);
      expect(pill).toContain("Partner clouds set their own dates.");
      expect(pill).toContain('href="https://acme.example/docs/deprecations"');
    },
  );

  it("shows nothing for a plain available model in dense tables", () => {
    expect(
      renderToStaticMarkup(
        createElement(AvailabilityTag, {
          row: row({ status: "available" }),
          today: TODAY,
          dense: true,
        }),
      ),
    ).toBe("");
    expect(
      renderToStaticMarkup(
        createElement(AvailabilityTag, {
          row: row({ status: "available", providerState: "Legacy" }),
          today: TODAY,
          dense: true,
        }),
      ),
    ).toContain("Legacy");
  });

  it("says every fact in the tag itself, in words", () => {
    const tag = (fields: Partial<AvailabilityRow>) =>
      renderToStaticMarkup(
        createElement(AvailabilityTag, { row: row(fields), today: TODAY }),
      );
    expect(tag({ status: "available", providerState: "Legacy" })).toContain(
      'Available<span class="cs-availability__aside"> · Legacy</span>',
    );
    const soon = tag({
      status: "deprecated",
      retirementDate: "2026-11-13",
      retirementDateKind: "exact",
    });
    expect(soon).toContain("in 12 days");
    expect(soon).toContain('data-soon="true"');
    // Twelve days left is four lit cells of ten, one per three days.
    expect(soon).toContain("--fuel:4");
    expect(
      tag({
        status: "deprecated",
        retirementDate: "2027-03-01",
        retirementDateKind: "exact",
      }),
    ).not.toContain("cs-availability__fuel");
    expect(
      tag({
        status: "retired",
        retirementDate: "2026-04-20",
        retirementDateKind: "exact",
        lastSupportedDate: "2026-04-19",
      }),
    ).toContain("Last supported 19 Apr 2026");
    // Overlays are words a sighted reader sees, not only a ▲.
    const conflicted = tag({
      status: "available",
      conflict: ["https://a.example/"],
    });
    expect(conflicted).toContain("sources disagree");
    expect(conflicted).not.toContain("cs-availability__sr");
  });

  it("reads the overlay words once in the pill", () => {
    const pill = renderToStaticMarkup(
      createElement(AvailabilityPill, {
        row: row({
          status: "available",
          conflict: ["https://a.example/", "https://b.example/"],
        }),
        today: TODAY,
      }),
    );
    expect(pill.split("sources disagree").length - 1).toBe(1);
    expect(pill).toContain('class="cs-availability-pill__link"');
  });

  it("prints the date line, overlays and both conflict links in the pill", () => {
    const pill = renderToStaticMarkup(
      createElement(AvailabilityPill, {
        row: row({
          status: "deprecated",
          retirementDate: "2026-11-13",
          retirementDateKind: "exact",
          conflict: ["https://a.example/", "https://b.example/"],
        }),
        today: TODAY,
      }),
    );
    expect(pill).toContain("in 12 days");
    expect(pill).toContain("sources disagree");
    expect(pill).toContain('href="https://a.example/"');
    expect(pill).toContain('href="https://b.example/"');
  });

  it("styles states without ember, gold or cursor tokens", () => {
    const css = readFileSync(
      "src/components/availability/availability.css",
      "utf8",
    ).replace(/\/\*[\s\S]*?\*\//g, "");
    expect(css).not.toMatch(
      /var\(--(ember|ember-text|flare|gold|lock|lock-soft|lock-glow|accent[\w-]*|rule-hi|rule-lo|bracket[\w-]*)\)/,
    );
    expect(css).not.toMatch(
      /#ff7a1a|#ff8a22|#ffb057|#ff8f3a|#ffd08a|255,\s*(122|138|176|208)/i,
    );
    for (const name of readdirSync("src/components/availability"))
      expect(name).toMatch(/^(Availability(Tag|Pill)\.tsx|availability\.css)$/);
  });
});

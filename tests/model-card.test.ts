import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  cardInputs,
  cohortPeers,
  getModelCard,
  identityName,
  identitySummaries,
} from "../src/lib/modelCardData";
import {
  buildModelCard,
  resolveCardRoute,
  validateCardCuration,
} from "../src/lib/modelCard";
import type { CardCuration, ModelCardInputs } from "../src/lib/modelCard";
import { jointBetween } from "../src/lib/cohort";
import type { ModelCard } from "../src/lib/modelCard.types";
import curationFile from "../data/frontier/card-curation.json";
import pricingSnapshot from "../data/pricing/models.json";

const REGISTRY_ONLY = [
  "gemini-3-8-live",
  "gemini-3-8-live-extended-thinking",
  "qwen3-8-omni-flash",
  "qwen3-8-livetranslate-flash-realtime",
  "qwen-mt-uni",
  "happyoyster-1-0-adventure",
];
const HARNESSES = [
  "claude-code",
  "codex",
  "opencode",
  "pi",
  "mini-swe",
  "dsh-minimal",
  "dsh-standard",
  "dsh-ptc",
].map((h) => `deepseek-v4-1-flash-harness-${h}`);
const DEEPSEEK_TABLE_SOURCE = "deepseek-v4-1-flash-2026-09-10";

const scoreIds = cardInputs.models.map((m) => m.id);
const allIds = [...scoreIds, ...REGISTRY_ONLY];

function buildAll(inputs: ModelCardInputs) {
  return new Map(
    allIds.map((id) => {
      const route = resolveCardRoute(id, inputs);
      if (route.kind === "unknown") throw new Error(`Unresolved ${id}`);
      return [id, buildModelCard(route, inputs)] as const;
    }),
  );
}
const cards = new Map(allIds.map((id) => [id, getModelCard(id).card!]));
const identityCards = scoreIds.map((id) => cards.get(id)!);
const card = (id: string) => cards.get(id)!;
const rendered = (c: ModelCard) => c.chapters.flatMap((ch) => ch.results);
const tally = <T extends string>(values: T[]) =>
  values.reduce<Record<string, number>>(
    (m, v) => ((m[v] = (m[v] ?? 0) + 1), m),
    {},
  );

function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

/** The same evidence with every cohort's numbers shuffled among its cells. */
function shuffledValues(seed: number): ModelCardInputs {
  const next = random(seed);
  const pools = new Map<string, number[]>();
  for (const o of cardInputs.observations)
    if (o.value !== null) {
      const key = `${o.sourceId}|${o.benchmarkId}`;
      pools.set(key, [...(pools.get(key) ?? []), o.value]);
    }
  for (const pool of pools.values())
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
  return {
    ...cardInputs,
    observations: cardInputs.observations.map((o) =>
      o.value === null
        ? o
        : { ...o, value: pools.get(`${o.sourceId}|${o.benchmarkId}`)!.pop()! },
    ),
  };
}

describe("routes", () => {
  it("resolves 75 identities, 6 registry-only releases and nothing else", () => {
    expect(scoreIds).toHaveLength(75);
    for (const id of scoreIds)
      expect(resolveCardRoute(id, cardInputs)).toEqual({
        kind: "identity",
        modelId: id,
      });
    for (const id of REGISTRY_ONLY)
      expect(resolveCardRoute(id, cardInputs)).toEqual({
        kind: "registry-only",
        registryId: id,
      });
    for (const id of [
      "nope",
      "",
      "deepseek-v4-1-flash-2026-09-10",
      "GPT-5.6 Sol",
    ])
      expect(resolveCardRoute(id, cardInputs)).toEqual({ kind: "unknown", id });
    // Every other registry id is a score id, so it resolves as an identity.
    for (const entry of cardInputs.registry.filter(
      (r) => r.scoreModelIds.length,
    ))
      expect(scoreIds).toContain(entry.id);
  });

  it("memoizes a card per id and builds none for an unknown id", () => {
    expect(getModelCard("gpt-5-6-sol")).toBe(getModelCard("gpt-5-6-sol"));
    expect(getModelCard("nope")).toEqual({
      route: { kind: "unknown", id: "nope" },
      card: null,
    });
  });

  it("builds all 81 cards in under a second", () => {
    // A fresh inputs object gets a fresh index, so this times a cold build.
    const started = performance.now();
    const built = buildAll({ ...cardInputs });
    expect(performance.now() - started).toBeLessThan(1000);
    expect(built.size).toBe(81);
  });
});

describe("totals and states", () => {
  it("counts 2,022 cells: 1,664 numeric and 358 without a number", () => {
    const sum = (f: (c: ModelCard) => number) =>
      identityCards.reduce((n, c) => n + f(c), 0);
    expect(sum((c) => c.coverage.cells)).toBe(2022);
    expect(sum((c) => c.coverage.numeric)).toBe(1664);
    expect(sum((c) => c.coverage.nonnumeric)).toBe(358);
    expect(sum((c) => c.coverage.notReported)).toBe(296);
    expect(sum((c) => c.coverage.unlabeled)).toBe(60);
    expect(sum((c) => c.coverage.notApplicable)).toBe(2);
    // Three results stood beside one that is not open to the public alone, so
    // they have nothing left to be ranked against.
    expect(sum((c) => c.coverage.rankable)).toBe(1647);
    expect(sum((c) => c.coverage.singleton)).toBe(17);
  });

  it("never draws a missing cell as zero", () => {
    let trueZeros = 0;
    for (const c of identityCards)
      for (const r of rendered(c)) {
        if (r.state === "numeric") {
          expect(r.value).not.toBeNull();
          expect(r.stateLabel).toBe("");
          if (r.isTrueZero) trueZeros++;
        } else {
          expect(r.value).toBeNull();
          expect(r.rank).toBeNull();
          expect(r.isTrueZero).toBe(false);
          expect(r.scale.kind).toBe("none");
          expect(r.stateLabel).not.toBe("");
        }
      }
    expect(trueZeros).toBe(4);
  });

  it("traces every figure to its report, date and verbatim text", () => {
    const observation = new Map(cardInputs.observations.map((o) => [o.id, o]));
    for (const c of identityCards) {
      expect(c.sources.map((s) => s.number)).toEqual(
        c.sources.map((_, i) => i + 1),
      );
      for (const r of rendered(c)) {
        const o = observation.get(r.observationId)!;
        const source = c.sources.find((s) => s.number === r.sourceNumber)!;
        expect(source.source.id).toBe(r.sourceId);
        expect(r.date).toBe(source.source.publishedAt);
        expect(r.displayValue).toBe(o.displayValue);
        expect(o.modelId).toBe(c.identity.id);
        for (const also of r.alsoReportedIn) {
          expect(also.sourceId).not.toBe(r.sourceId);
          expect(observation.get(also.observationId)!.modelId).toBe(
            c.identity.id,
          );
        }
      }
    }
  });

  it("numbers sources dated first by date, then undated by name", () => {
    for (const c of identityCards) {
      const dated = c.sources.filter((s) => s.dated);
      const undated = c.sources.filter((s) => !s.dated);
      expect(c.sources).toEqual([...dated, ...undated]);
      for (let i = 1; i < dated.length; i++)
        expect(
          dated[i].source.publishedAt! >= dated[i - 1].source.publishedAt!,
        ).toBe(true);
      for (let i = 1; i < undated.length; i++)
        expect(
          undated[i].source.name.localeCompare(undated[i - 1].source.name),
        ).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("identity metadata", () => {
  it("has release states 23 / 7 / 45 and never borrows a report date", () => {
    expect(tally(identityCards.map((c) => c.release.state))).toEqual({
      verified: 23,
      "recorded-unverified": 7,
      "not-established": 45,
    });
    expect(
      identityCards
        .filter((c) => c.release.state === "recorded-unverified")
        .map((c) => c.identity.id)
        .sort(),
    ).toEqual(
      [
        "gpt-5-6-sol",
        "gpt-5-6-luna",
        "gpt-5-6-terra",
        "gpt-5-6-sol-ultra",
        "deepseek-v4-1-flash-base",
        "deepseek-v4-flash-vision-exp",
        "deepseek-v4-pro-0813",
      ].sort(),
    );
    for (const c of identityCards) {
      const model = cardInputs.models.find((m) => m.id === c.identity.id)!;
      expect(c.release.releasedAt).toBe(model.releasedAt ?? null);
      if (c.release.state === "recorded-unverified")
        expect(c.release.recordedIn).toBe("score import");
      if (c.release.state !== "verified")
        expect(c.release.verifiedAt).toBeNull();
    }
    for (const id of REGISTRY_ONLY)
      expect(card(id).release.state).toBe("verified");
  });

  it("has roles 28 / 44 / 3 plus 6 registry-only", () => {
    expect(tally([...cards.values()].map((c) => c.identity.role))).toEqual({
      "current-registry": 28,
      "historical-comparator": 44,
      "base-checkpoint": 3,
      "registry-only": 6,
    });
  });

  it("has densities 37 / 17 / 16 / 1 / 4 / 6 and 45 numerals", () => {
    expect(tally([...cards.values()].map((c) => c.density))).toEqual({
      instrument: 37,
      compact: 17,
      specimen: 16,
      plotted: 1,
      registered: 4,
      "registry-only": 6,
    });
    expect(card("hy4-preview").density).toBe("plotted");
    const numerals = [...cards.values()].filter((c) => c.showNumeral);
    expect(numerals).toHaveLength(45);
    for (const c of cards.values())
      expect(c.showNumeral).toBe(c.coverage.numeric >= 10);
  });

  it("splits names losslessly and lists reported aliases with their reports", () => {
    for (const c of cards.values()) {
      const { base, separator, config } = c.identity.nameParts;
      expect(base + separator + (config ?? "")).toBe(c.identity.name);
    }
    const sol = card("gpt-5-6-sol");
    const maxLabel = sol.identity.aliases.find(
      (a) => a.label === "GPT 5.6 Sol (max)",
    );
    expect(maxLabel).toBeDefined();
    for (const alias of sol.identity.aliases)
      for (const n of alias.sourceNumbers)
        expect(sol.sources.find((s) => s.number === n)!.reportedAs).toContain(
          alias.label,
        );
  });

  it("names every identity cheaply and summarizes the 75 score ids", () => {
    for (const c of cards.values())
      expect(identityName(c.identity.id)).toBe(c.identity.name);
    expect(identityName("hy4-preview")).toBe("Hy4 Preview");
    expect(identityName("gemini-3-8-live")).toBe("Gemini 3.8 Live");
    expect(identityName("nope")).toBeNull();
    expect(identitySummaries.size).toBe(75);
    for (const c of identityCards)
      expect(identitySummaries.get(c.identity.id)).toEqual({
        id: c.identity.id,
        name: c.identity.name,
        provider: c.identity.provider,
        numeric: c.coverage.numeric,
        cells: c.coverage.cells,
        reports: c.coverage.reports,
      });
  });
});

describe("pricing", () => {
  const ledger = new Map(
    (
      pricingSnapshot.models as {
        modelId: string;
        currency: string;
        input: number | null;
        cachedInput: number | null;
        output: number | null;
        tiers: { currency: string }[];
      }[]
    ).map((p) => [p.modelId, p]),
  );

  it("has states 32 / 39 / 4 plus 6 not in the ledger", () => {
    expect(tally([...cards.values()].map((c) => c.pricing.state))).toEqual({
      verified: 32,
      unavailable: 39,
      "not-published": 4,
      "not-in-ledger": 6,
    });
    for (const id of REGISTRY_ONLY)
      expect(card(id).pricing.currency).toBeNull();
  });

  it("keeps each currency as published: USD 68, CNY 7, never converted", () => {
    expect(tally(identityCards.map((c) => c.pricing.currency!))).toEqual({
      USD: 68,
      CNY: 7,
    });
    for (const c of identityCards) {
      const entry = ledger.get(c.identity.id)!;
      expect(c.pricing.currency).toBe(entry.currency);
      // Tiers stay verbatim: MiMo's regional RMB tier keeps CNY under a
      // USD entry rather than being converted.
      expect(c.pricing.tiers).toEqual(entry.tiers);
      if (c.pricing.state === "verified")
        expect(c.pricing.standard).toEqual({
          input: entry.input,
          cachedInput: entry.cachedInput,
          output: entry.output,
        });
      else expect(c.pricing.standard).toBeNull();
    }
  });

  it("points the 8 harnesses at V4.1 Flash without copying a rate digit", () => {
    const numbers = (value: unknown): number[] =>
      typeof value === "number"
        ? [value]
        : value && typeof value === "object"
          ? Object.values(value).flatMap(numbers)
          : [];
    for (const id of HARNESSES) {
      const pricing = card(id).pricing;
      expect(pricing.state).toBe("unavailable");
      expect(pricing.reference).toEqual({
        modelId: "deepseek-v4-1-flash",
        name: "DeepSeek V4.1 Flash",
        state: "verified",
      });
      expect(pricing.standard).toBeNull();
      expect(pricing.tiers).toEqual([]);
      expect(numbers(pricing)).toEqual([]);
    }
    expect(numbers(card("deepseek-v4-1-flash").pricing).length).toBeGreaterThan(
      0,
    );
  });
});

describe("recorded grids and absences", () => {
  it("counts absences only where the report records its table grid", () => {
    for (const c of cards.values())
      for (const s of c.sources) {
        if (s.absentPairs !== null) {
          expect(s.source.id).toBe(DEEPSEEK_TABLE_SOURCE);
          expect(s.gridScope).toBe("table");
        } else expect(s.gridScope).toBe("not-recorded");
      }
    for (const c of identityCards)
      for (const row of c.coverageMatrix.rows)
        for (const cell of Object.values(row.cells))
          if (row.sourceId !== DEEPSEEK_TABLE_SOURCE)
            expect(cell.absent).toBeNull();
  });

  it("gives DeepSeek V4.1 Flash zero absent pairs", () => {
    const flash = card("deepseek-v4-1-flash");
    expect(flash.sources).toHaveLength(1);
    expect(flash.sources[0].absentPairs).toBe(0);
    expect(flash.coverage.absentPairs).toBe(0);
  });

  it("does not infer absences for Sol from reports without a recorded grid", () => {
    const sol = card("gpt-5-6-sol");
    for (const s of sol.sources)
      if (s.source.id !== DEEPSEEK_TABLE_SOURCE)
        expect(s.absentPairs).toBeNull();
    // The one recorded grid Sol appears in is DeepSeek's instruct table,
    // where it has a cell in every printed row (its paired HLE cell was
    // split into two evaluations, which is one printed position).
    const table = sol.sources.find(
      (s) => s.source.id === DEEPSEEK_TABLE_SOURCE,
    )!;
    expect(table.gridScope).toBe("table");
    expect(table.absentPairs).toBe(0);
    // A card total would read as complete, so it stays unknown.
    expect(sol.coverage.absentPairs).toBeNull();
  });

  it("applies one rule to every column of DeepSeek's recorded instruct table", () => {
    // Sol is a column of this table exactly as V4.1 Flash is: every one of
    // its cells in the report carries the table, row and column. Giving
    // one column null would print "Grid not recorded" for a grid the report
    // does record, so every column of the same table is treated alike.
    const instruct = cardInputs.observations.filter(
      (o) =>
        o.sourceId === DEEPSEEK_TABLE_SOURCE && o.sourceTable === "instruct",
    );
    const printedRows = new Set(instruct.map((o) => o.sourceRow));
    const columns = new Map<string, Set<number | undefined>>();
    for (const o of instruct)
      columns.set(
        o.modelId,
        (columns.get(o.modelId) ?? new Set()).add(o.sourceColumn),
      );
    expect(columns.size).toBe(7);
    expect([...columns.get("gpt-5-6-sol")!]).toEqual([2]);
    expect([...columns.get("deepseek-v4-1-flash")!]).toEqual([7]);
    const solInReport = cardInputs.observations.filter(
      (o) =>
        o.modelId === "gpt-5-6-sol" && o.sourceId === DEEPSEEK_TABLE_SOURCE,
    );
    expect(solInReport).toHaveLength(19);
    expect(solInReport.every((o) => o.sourceTable === "instruct")).toBe(true);
    for (const modelId of columns.keys()) {
      const rowsPrinted = new Set(
        instruct.filter((o) => o.modelId === modelId).map((o) => o.sourceRow),
      );
      expect(rowsPrinted).toEqual(printedRows);
      const s = card(modelId).sources.find(
        (x) => x.source.id === DEEPSEEK_TABLE_SOURCE,
      )!;
      expect(s.gridScope).toBe("table");
      expect(s.absentPairs).toBe(0);
    }
  });

  it("counts a printed row once when the import split it into two evaluations", () => {
    // DeepSeek prints HLE as one row: most columns give the full set, some
    // the text-only subset (marked †), and V4.1 Flash gives both. Each
    // column has a number in that row, so none of them is absent from it.
    const hle = cardInputs.observations.filter(
      (o) =>
        o.sourceId === DEEPSEEK_TABLE_SOURCE &&
        o.sourceTable === "instruct" &&
        o.benchmarkId.startsWith("hle-pass-1-instruct-"),
    );
    expect(new Set(hle.map((o) => o.sourceRow)).size).toBe(1);
    expect(new Set(hle.map((o) => o.benchmarkId)).size).toBe(2);
    const sol = hle.filter((o) => o.modelId === "gpt-5-6-sol");
    expect(sol.map((o) => o.displayValue)).toEqual(["44.5"]);
    const glm = hle.filter((o) => o.modelId === "glm-5-3");
    expect(glm.map((o) => o.displayValue)).toEqual(["42.0†"]);
    for (const id of ["gpt-5-6-sol", "glm-5-3", "deepseek-v4-1-flash"]) {
      const row = card(id).coverageMatrix.rows.find(
        (r) => r.sourceId === DEEPSEEK_TABLE_SOURCE,
      )!;
      for (const cell of Object.values(row.cells)) expect(cell.absent).toBe(0);
    }
  });

  it("counts a split printed row once when a column is absent from it", () => {
    // Take the HLE row out of two columns: Sol printed one evaluation in
    // it, V4.1 Flash printed both. Either way one printed row is missing,
    // so each column is one absence, filed under one capability.
    const isHle = (o: (typeof cardInputs.observations)[number]) =>
      o.sourceId === DEEPSEEK_TABLE_SOURCE &&
      o.sourceTable === "instruct" &&
      o.benchmarkId.startsWith("hle-pass-1-instruct-");
    const removed = new Set(["gpt-5-6-sol", "deepseek-v4-1-flash"]);
    const inputs: ModelCardInputs = {
      ...cardInputs,
      observations: cardInputs.observations.filter(
        (o) => !(isHle(o) && removed.has(o.modelId)),
      ),
    };
    const built = new Map(
      [...removed].map((id) => {
        const route = resolveCardRoute(id, inputs);
        if (route.kind === "unknown") throw new Error(`Unresolved ${id}`);
        return [id, buildModelCard(route, inputs)] as const;
      }),
    );
    for (const c of built.values()) {
      const s = c.sources.find((x) => x.source.id === DEEPSEEK_TABLE_SOURCE)!;
      expect(s.absentPairs).toBe(1);
      const row = c.coverageMatrix.rows.find(
        (r) => r.sourceId === DEEPSEEK_TABLE_SOURCE,
      )!;
      const perCapability = Object.values(row.cells).map((x) => x.absent ?? 0);
      expect(perCapability.reduce((a, b) => a + b, 0)).toBe(1);
    }
    expect(built.get("deepseek-v4-1-flash")!.coverage.absentPairs).toBe(1);
  });
});

describe("families and relations", () => {
  it("links the 8 harnesses to V4.1 Flash through the release registry", () => {
    const flash = card("deepseek-v4-1-flash");
    const registry = flash.family.edges.filter(
      (e) => e.basis === "release-registry",
    );
    expect(registry).toHaveLength(8);
    expect(registry.map((e) => e.from).sort()).toEqual([...HARNESSES].sort());
    for (const edge of registry) {
      expect(edge.to).toBe("deepseek-v4-1-flash");
      expect(edge.relation).toBe("harness-configuration-of");
      expect(edge.label).toBe("harness configuration of");
      expect(edge.basisLabel).toBe("Release registry");
    }
    expect(
      flash.family.edges.filter((e) => e.basis === "pricing-reference"),
    ).toHaveLength(8);
    expect(
      flash.family.edges.filter((e) => e.relation === "api-lifecycle-alias"),
    ).toHaveLength(5);
  });

  it("shows each node's own counts, never merged along an edge", () => {
    for (const c of cards.values()) {
      expect(c.family.nodes.filter((n) => n.current).map((n) => n.id)).toEqual([
        c.identity.id,
      ]);
      for (const node of c.family.nodes) {
        const own = cards.get(node.id)!;
        expect(node.numeric).toBe(own.coverage.numeric);
        expect(node.cells).toBe(own.coverage.cells);
      }
      for (const edge of c.family.edges) {
        const ids = c.family.nodes.map((n) => n.id);
        expect(ids).toContain(edge.from);
        expect(ids).toContain(edge.to);
      }
      for (const entry of c.family.providerIndex)
        expect(cards.get(entry.id)!.identity.provider).toBe(
          c.identity.provider,
        );
    }
    expect(card("hy4-preview").family.edges).toEqual([]);
  });

  it("writes the API lifecycle in words", () => {
    expect(card("deepseek-v4-flash").identity.apiLifecycle).toEqual({
      status: "retired-alias-routes-to-v4-1-flash",
      label: "Retired alias: routes to V4.1 Flash",
      sourceUrl: "https://www.deepseek.com/en/news/deepseek-v4-1-flash/",
    });
    expect(card("gpt-5-6-sol").identity.apiLifecycle).toBeNull();
  });

  it("pages through the provider, registry-only releases last", () => {
    expect(card("deepseek-v4-1-flash").pager.next).toEqual({
      id: "deepseek-v4-1-flash-harness-claude-code",
      name: "DeepSeek V4.1 Flash · Claude Code",
    });
    expect(card("deepseek-v4-1-flash").pager.scope).toBe("DeepSeek");
    // Gemini 3.8 Flash Cyber stands between them, and is not open to the public.
    expect(card("gemini-3-8-live").pager.previous?.id).toBe("gemini-3-8-flash");
    expect(card("gemini-3-8-live").pager.next?.id).toBe(
      "gemini-3-8-live-extended-thinking",
    );
    for (const c of cards.values()) {
      for (const link of [c.pager.previous, c.pager.next])
        if (link)
          expect(cards.get(link.id)!.identity.provider).toBe(
            c.identity.provider,
          );
    }
  });
});

describe("curation", () => {
  const curation = curationFile as CardCuration;

  it("seeds 15 lineage links and 18 report publishers", () => {
    expect(curation.schemaVersion).toBe(1);
    expect(curation.lineage).toHaveLength(15);
    for (const link of curation.lineage)
      expect(link.evidence.length).toBeGreaterThan(20);
    const publishers = Object.entries(curation.sourcePublishers);
    expect(publishers).toHaveLength(18);
    const providers = new Set(cardInputs.models.map((m) => m.provider));
    for (const [, publisher] of publishers)
      expect(providers).toContain(publisher);
    expect(Object.keys(curation.sourcePublishers).sort()).toEqual(
      cardInputs.sources.map((s) => s.id).sort(),
    );
    expect(validateCardCuration(curation, cardInputs)).toEqual([]);
  });

  it("rejects unknown ids, self-links and cycles", () => {
    const withLinks = (lineage: CardCuration["lineage"]): CardCuration => ({
      ...curation,
      lineage,
    });
    const link = (from: string, to: string) => ({
      from,
      to,
      relation: "variant-of" as const,
      evidence: "Test link with enough words to count as evidence.",
    });
    expect(
      validateCardCuration(
        withLinks([link("gpt-9", "gpt-5-6-sol")]),
        cardInputs,
      ),
    ).toEqual(["Unknown lineage id gpt-9"]);
    expect(
      validateCardCuration(
        withLinks([link("gpt-5-6-sol", "gpt-5-6-sol")]),
        cardInputs,
      ),
    ).toEqual(["Self-link gpt-5-6-sol → gpt-5-6-sol"]);
    expect(
      validateCardCuration(
        withLinks([
          link("gpt-5-6-sol", "gpt-5-6-luna"),
          link("gpt-5-6-luna", "gpt-5-6-terra"),
          link("gpt-5-6-terra", "gpt-5-6-sol"),
        ]),
        cardInputs,
      ).some((problem) => problem.startsWith("Lineage cycle")),
    ).toBe(true);
    expect(
      validateCardCuration(
        { ...curation, sourcePublishers: { "kimi-k3": "Moonshot" } },
        cardInputs,
      ),
    ).toEqual(["Publisher Moonshot is not a model provider"]);
  });

  it("marks the publisher's own reports", () => {
    const sol = card("gpt-5-6-sol");
    expect(
      sol.sources
        .filter((s) => s.ownProvider)
        .map((s) => s.source.id)
        .sort(),
    ).toEqual(["openai-gpt-5-6-2026-07-09", "openai-gpt-6-astra-2026-09-03"]);
    for (const c of identityCards)
      for (const r of rendered(c))
        expect(r.ownProviderReport).toBe(
          c.sources.find((s) => s.source.id === r.sourceId)!.ownProvider,
        );
  });
});

describe("GPT-5.6 Sol", () => {
  const sol = card("gpt-5-6-sol");

  it("reads its coverage exactly", () => {
    expect(sol.coverage).toMatchObject({
      cells: 201,
      numeric: 184,
      nonnumeric: 17,
      notReported: 13,
      unlabeled: 4,
      notApplicable: 0,
      reports: 9,
      datedReports: 6,
      undatedReports: 3,
      evaluations: 188,
      domains: 12,
    });
    expect(sol.chapters).toHaveLength(12);
    expect(sol.deck).toBe(
      "GPT-5.6 Sol appears in 9 of 18 reports: 6 dated, 9 Jul 2026 to 10 Sep 2026, and 3 undated. 184 of 201 cells are numeric, across 12 capabilities. Each result is compared only with the other models in the same report and evaluation.",
    );
    expect(sol.notEvaluatedIn.map((d) => d.id).sort()).toEqual([
      "efficiency",
      "robotics",
    ]);
  });

  it("picks its headline figures by comparison size", () => {
    expect(sol.headline.rule).toBe("comparison-size");
    expect(
      sol.headline.picks.map((p) => [
        p.evaluation.name,
        p.displayValue,
        p.rank!.label,
      ]),
    ).toEqual([
      // Counted among the models anyone can use.
      ["Gray Swan IPI attack success rate @15", "27.0%", "8 of 15"],
      ["Terminal-Bench 2.1", "88.8%", "2 of 8"],
      ["Agents' Last Exam (ALE-CLI)", "28.6", "1 of 8"],
      [
        "Artificial Analysis Intelligence Index v4.1",
        "58.9 Index score",
        "2 of 8",
      ],
      ["GDPval-AA v2", "1,747.8 Elo", "2 of 8"],
    ]);
    expect(sol.headline.picks[0].evaluation.direction).toBe("lower");
  });
});

describe("DeepSeek V4.1 Flash", () => {
  it("takes every headline figure from its own report", () => {
    const flash = card("deepseek-v4-1-flash");
    expect(flash.headline.picks).toHaveLength(5);
    for (const pick of flash.headline.picks) {
      expect(pick.ownProviderReport).toBe(true);
      expect(pick.rank!.rankable).toBe(true);
    }
  });
});

describe("rendered order", () => {
  it("never orders chapter rows by value (shuffled values keep every order)", () => {
    const orderOf = (built: Map<string, ModelCard>) =>
      [...built.values()].map((c) => ({
        chapters: c.chapters.map((ch) => [
          ch.domain.id,
          ch.results.map((r) => r.observationId),
        ]),
        picks: c.headline.picks.map((p) => p.observationId),
      }));
    const original = orderOf(cards);
    for (const seed of [1, 2, 3])
      expect(orderOf(buildAll(shuffledValues(seed)))).toEqual(original);
    const negated = buildAll({
      ...cardInputs,
      observations: cardInputs.observations.map((o) =>
        o.value === null ? o : { ...o, value: -o.value },
      ),
    });
    expect(orderOf(negated)).toEqual(original);
  });

  it("orders chapters by ontology, reports newest first, then report order", () => {
    const domainOrder = cardInputs.domains.map((d) => d.id);
    for (const c of identityCards) {
      const positions = c.chapters.map((ch) =>
        domainOrder.indexOf(ch.domain.id),
      );
      expect(positions).toEqual([...positions].sort((a, b) => a - b));
      for (const ch of c.chapters) {
        expect(ch.numeric + ch.nonnumeric).toBe(ch.results.length);
        for (let i = 1; i < ch.results.length; i++) {
          const a = ch.results[i - 1],
            b = ch.results[i];
          if (a.sourceId !== b.sourceId) {
            const sa = c.sources.find(
              (s) => s.source.id === a.sourceId,
            )!.source;
            const sb = c.sources.find(
              (s) => s.source.id === b.sourceId,
            )!.source;
            if (sa.publishedAt && sb.publishedAt)
              expect(sa.publishedAt >= sb.publishedAt).toBe(true);
            else expect(sb.publishedAt).toBeNull();
          } else expect(b.reportOrder).toBeGreaterThanOrEqual(a.reportOrder);
        }
      }
      expect(c.chapters.reduce((n, ch) => n + ch.results.length, 0)).toBe(
        c.coverage.cells,
      );
    }
  });

  it("joins a row continuously only on the same scale and report", () => {
    const joints: Record<string, number> = {};
    for (const c of identityCards) {
      const rows = rendered(c);
      rows.forEach((row, i) => {
        const prev = rows[i - 1];
        joints[row.joinTop] = (joints[row.joinTop] ?? 0) + 1;
        if (i === 0) expect(row.joinTop).toBe("break");
        else
          expect(row.joinTop).toBe(
            jointBetween(
              { scaleKey: prev.scale.key, sourceId: prev.sourceId },
              { scaleKey: row.scale.key, sourceId: row.sourceId },
            ),
          );
        if (row.joinTop === "continuous") {
          expect(row.scale.key).toBe(prev.scale.key);
          expect(row.sourceId).toBe(prev.sourceId);
          expect(row.scale.kind).not.toBe("none");
        }
        if (row.joinTop === "splice") {
          expect(row.scale.key).toBe(prev.scale.key);
          expect(row.sourceId).not.toBe(prev.sourceId);
        }
      });
    }
    expect(joints.continuous).toBeGreaterThan(0);
    expect(joints.splice).toBeGreaterThan(0);
  });
});

describe("empty and registry-only cards", () => {
  it("builds a registry-only card with explicit empty states", () => {
    for (const id of REGISTRY_ONLY) {
      const c = card(id);
      expect(c.route).toBe("registry-only");
      expect(c.chapters).toEqual([]);
      expect(c.sources).toEqual([]);
      expect(c.headline.picks).toEqual([]);
      expect(c.coverageMatrix).toEqual({ domains: [], rows: [] });
      expect(c.pricing.reference).toBeNull();
      expect(c.release.registry?.id).toBe(id);
    }
    expect(card("gemini-3-8-live").deck).toBe(
      "Gemini 3.8 Live is in the release registry (verified 19 Sep 2026). No benchmark observations or rates are imported for it.",
    );
  });

  it("names the retrieved report that printed no scores", () => {
    const c = card("qwen3-8-max-0902");
    expect(c.density).toBe("registered");
    expect(c.coverage.reports).toBe(0);
    expect(c.sources.map((s) => [s.source.id, s.cells, s.status])).toEqual([
      ["qwen3-8-max-0902", 0, "retrieved-no-scores"],
    ]);
    // The report is on the card as [1], so the deck names it rather than
    // claiming that no report includes this identity.
    expect(c.deck).toBe(
      "Qwen3.8-Max-0902 has no imported benchmark results: the one report about it in this snapshot, “Qwen3.8-Max-0902”, was retrieved and publishes no scores.",
    );
    expect(card("qwen3-8-flash").sources).toEqual([]);
    expect(card("qwen3-8-flash").deck).toBe(
      "Qwen3.8-Flash has no imported benchmark results: no report in this snapshot includes it.",
    );
  });

  it("offers a nonnumeric row its cohort peers without ranking it", () => {
    const hy4 = card("hy4-preview");
    const [row] = rendered(hy4);
    expect(row.state).toBe("unlabeled-chart-point");
    const peers = cohortPeers(row.sourceId, row.evaluation.id)!;
    expect(peers.cells.map((p) => p.observationId)).toContain(
      row.observationId,
    );
    expect(
      peers.cells.find((p) => p.observationId === row.observationId)!.value,
    ).toBeNull();
  });
});

describe("purity", () => {
  it("keeps the builders free of DOM, React and app data", () => {
    for (const file of ["src/lib/modelCard.ts", "src/lib/cohort.ts"]) {
      const source = readFileSync(file, "utf8");
      const imports = [
        ...source.matchAll(/^import\s+(type\s+)?[\s\S]*?from\s+"([^"]+)";/gm),
      ];
      for (const [, typeOnly, from] of imports) {
        expect([
          "./modelCard.types",
          "./modelScores",
          "./cohort",
          "./identityName",
        ]).toContain(from);
        if (from === "./modelScores") expect(typeOnly).toBeTruthy();
      }
      expect(source).not.toMatch(
        /\bdocument\.|\bwindow\.|from "react"|\.json"/,
      );
    }
  });
});

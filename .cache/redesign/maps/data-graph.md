# Data map: the Benchmark graph (view=lineage)

Read-only discovery at HEAD e26b58f, 28 Oct 2026. All counts were measured from the committed files
(Python over the JSON, and the real `deriveGraph()` + `layoutUniverse()` bundled with esbuild into the
scratchpad and run under Node). Nothing in the repo was edited or built.

---

## 0. The short version

- The graph does not have to start from nothing. `src/lib/benchmarkGraph.ts` (1,040 lines) and
  `src/lib/lineageLayout.ts` (557 lines) survived at HEAD, with their vitest specs
  (`tests/benchmark-graph.test.ts`, `tests/lineage-layout.test.ts`). They derive and lay out the whole
  graph from `data/benchmarks/families.json`. **No file in `src/` imports either of them at HEAD**
  (the view is still the U0 stub), and nothing imports `src/lib/recordFamily.ts` either.
- The derived graph has **15 domain nodes** (14 ontology domains + "unresolved"; efficiency and robotics
  are empty), **363 family nodes**, **54 version nodes**, **527 record nodes**, and **962 edges**.
- **Only 8 families have two or more drawn versions.** Terminal-Bench is one (2.0 → 2.1 → 3.0 → 4.0).
  **FrontierMath is not.** It has exactly one drawn version, v2. v3 and v4 have `existence: "unknown"`
  (nobody ran a web check, because the search budget ran out). v1 (original) has a confirmed date but its
  existence as a version is unverified, so it is not drawn either. The owner's example "FrontierMath
  v2/v3/v4 linked" **cannot be drawn truthfully from this data**. The library already says so:
  `frontierMathNote()` returns "v2 is the only version in this snapshot. Later versions: not confirmed by
  a sourced check."
- Release dates exist on 268 nodes. 76 are confirmed, 183 rest on one source, and 9 are disputed. 80 of
  them are month-only. **149 of the 363 families have no date at all.** Any timeline must show an
  "undated" group and must not place undated families at the axis origin.
- The version chain is ordered by **version number, not by release date**. Every curated order says
  "not a release chronology". A timeline places versions by date; the chain links them by number. These
  are two different encodings.
- Size headroom: `families.json` is 178,839 B against a 180,000 B budget, so there is **1,161 B left**.
  Any new field in that file has to be paid for.

---

## 1. Files at a glance

| File | Raw | gzip -9 | What it is | Read by (HEAD) |
|---|---|---|---|---|
| `data/benchmarks/families.json` | 178,839 B | 32,114 B | Generated. Families, versions, tracks, ports, checked dates | `benchmarkGraph.ts` only (and tests) |
| `data/benchmarks/record-families.json` | 21,718 B | 6,608 B | Generated. `{recordId: [familyId, familyLabel]}` | `recordFamily.ts` only (orphaned) |
| `data/benchmarks/curator.json` | 267,025 B | – | Hand-curated base: families, versions, tracks, ports, aliases | build script only |
| `data/history/benchmark-families.json` | 1,041,203 B | – | Imported benchmark-version history, full evidence | build script only |
| `data/history/releases.json` | 592,905 B | – | 427 model release rows (U17's input) | `build-release-ledger.py` |
| `data/history/lifecycle.json` | 322,856 B | – | 201 API deprecation/retirement rows | ledger / availability |
| `data/history/manifest.json` | 55,414 B | – | Import inputs, counts, dropped rows, per-batch verification notes | tests |
| `data/history/coverage.json` | 48,186 B | – | Per-provider survey window for model releases | ledger |
| `data/raw/atlas.json` | 623,404 B | 41,852 B | The catalog: 527 records, crosswalk, 15 reports, 27 platforms | `src/lib/catalog.ts` (entry) |
| `src/data/ontology.ts` | 1,843 lines | – | 14 domains, 122 capabilities, colours | everywhere |
| `src/data/classify.ts` | 1,133 lines | – | Rule classifier: record → primaryDomain, domains, leaves | `catalog.ts` |

---

## 2. `data/benchmarks/families.json`

### 2.1 Top level

`schemaVersion` 1, `ontologyVersion` "1.0.0", `builtAt` "2026-10-22", `historyImportedAt` "2026-10-21",
`inputs` (5 files with sha256: history, curator, atlas, research-seeds, epoch-reviews),
`families` (**363**), `aliases` (**90** slug→familyId), `scoreOnlyFamilies` (2: longbench "LongBench",
graphwalks "GraphWalks"), `records` (3 curator overrides: B0127→terminal-bench-science,
B0295→ai2-arc, B0420→svg-bench-starvector, each with a rationale), and `unresolved` (**46** top-level
strings such as "Aider polyglot (bench-coding-agents): no matching family").

The file is written one family per line (`dump_compact`). Empty optional keys are omitted, and the
reader fills in the defaults: kind `benchmark-family`, version kind `version`, `dateBasis` `source`.

### 2.2 Family entries (363)

| Key | Families with it |
|---|---|
| id, label, domain | 363 |
| maintainer | 211 |
| homepage | 181 |
| members (records hung on the family itself) | 177 |
| implementations (ports: Inspect, Vals, AA, …) | 168 |
| kind (non-default) | 141: implementation-only 137, platform-suite 4 (aa-media-arenas, designarena, inspect-india, lmarena) |
| seedIds | 116 |
| released (family-level date) | 95 |
| versions | 39 |
| tracks | 29 |
| unresolved (notes) | 22 |
| unplacedVersions | 20 |
| versionOrder | 8 |
| provenance (`orderBasis`) | 8 |
| hubRecord | 4 (frontiermath B0217, mteb B0400, terminal-bench B0126, webarena B0405) |
| related | 3 (svg-bench↔svg-bench-starvector, swe-bench↔swe-bench-pro, terminal-bench↔terminal-bench-science) |

Shapes: members only 150; implementations only 134; versions only 25; members+implementations 16;
members+tracks 9; tracks only 9; versions+implementations 8; tracks+implementations 5;
versions+tracks+implementations 4; members+tracks+implementations 1; versions+tracks 1; members+versions 1.

**Domains (`family.domain`)**: safety 91, coding 50, agents 45, professional 33, science 23,
multimodal 22, knowledge 20, creative 19, language 17, retrieval 16, reasoning 14, mathematics 9,
unresolved 4 (openness-index, protocolqa-open-ended, spacexai-mts-eval, vct). efficiency and robotics:
0. That is **12 populated ontology domains, plus unresolved**.

Records per family: **299 families have exactly one record; 64 have more than one** (largest:
designarena 31, lmarena 20, terminal-bench 9, swe-bench 8, then aa-media-arenas, hle, inspect-india and
vals-rsi with 6 each). Every family has at least one record. All 527 catalog records are placed, each in
exactly one family. No family is rule-derived at HEAD: all 363 are curator families.

### 2.3 Versions (54 entries in 39 families)

Keys: id, label, records (54); released 33; kind 4 ("edition": aime 2024/2025/2026, hmmt 2026);
reviewIds 3 (bfcl v4, deepswe v1.1, terminal-bench 4.0); sourcedOnly 2 and existence 2
(cyberseceval "1", simpleqa "SimpleQA (original)", both with a confirmed existence check and a
sourceUrl); aliases 1 (frontiermath v2); formerly 1 (terminal-bench 3.0 "FrontierBench").

Versions per family: 31 families have one version, 3 have two, 3 have three and 2 have four.
11 versions have `records: []` (aime ×3, cyberseceval ×4, frontiermath v2, lab-bench 2,
simpleqa original, tau-bench τ²). Their evidence is a port, a track, a review or a sourced check.
The build refuses a version with none of these.

**The 8 multi-version families**, in the order the graph draws them (date, then `check`):

| Family | Chain (curated number order) | Notes |
|---|---|---|
| terminal-bench (agents) | 2.0 (2025-11-07, confirmed) → 2.1 (2026-05-06, unverified) → 3.0 (2026-07 month, confirmed; formerly FrontierBench; day candidate 2026-07-22) → 4.0 (2026-08 month, confirmed; day candidates 08-25/08-26) | hub record B0126; versions B0450, B0451, B0452, B0125; ports Vals 2.1/2.0, AA 2.1, AA "Hard (AA)"; unplaced 1.0 (2025-05, confirmed date, existence unverified); family `released` 2025-05 (the 1.0 introduction) |
| arc-agi (reasoning) | 1 (2019-11, confirmed) → 2 (2025-03-24, confirmed) → 3 (2026-03-25, confirmed) | the only family where every version is confirmed-dated |
| osworld (agents) | 1 / Verified (2024-04-11, confirmed) → 2.0 (2026-06, confirmed) | 2 unplaced "2.0 release" rows (single-source) |
| tau-bench (agents) | τ² (2025-06, confirmed) → τ³ (2026-03-18, confirmed) | unplaced τ (original) |
| aa-intelligence-index (knowledge) | v4.1 (2026-06) → v4.1.1 (2026-08-06) → v4.2 (2026-09-04) | all unverified; unplaced v4.0 is disputed |
| cyberseceval (safety) | 2 (2024-04) → 3 (2024-07-23) → 4 (2025-04), all unverified; **1** (2023-12-07, confirmed, sourced-only) **is outside the order** | `unresolved`: "Order not established for: 1" |
| aime (mathematics) | 2024 → 2025 → 2026 (editions) | no dates |
| public-benefits-bench (professional) | v1 → v1.1 | no dates |

Every `provenance.orderBasis` reads "curator: version numbers …; not a release chronology".

**FrontierMath in full** (mathematics): versions = [v2] only (2026-06-12, day, confirmed, records []).
Tracks: "Tier 1–3" (version v2, no record, "score row only"), "Tier 4" (B0455, version v2, 2026-06-12
confirmed), "Open Problems" (B0215, no version, **disputed**: 2026-01-27 vs 2026-07). Hub record B0217.
unplacedVersions: "v1 (original)" (existence unverified; date 2024-11 confirmed, day candidates
2024-11-07/08), "v3" and "v4" (existence **unknown**, no date). `unresolved` says "v3 and v4: not
confirmed by a sourced check (D-17)". Note also that "Tier 4" is a difficulty tier, not version 4.
History's cross-batch FrontierMath check says outright that v3/v4 were "not checked: budget".

### 2.4 Tracks (86 in 29 families) and implementations (204 in 168 families)

Track relations: track-of 67, variant-of 13, subset-of 6. 30 tracks carry a date, and 2 are pinned to a version.
Implementations: 204 entries, 110 dated; 20 name a `track`, 12 name a `version`. In the 137
implementation-only families the port's date is in practice the **benchmark's paper or announcement
date** (60 paper/single-source, 22 announcement/single-source, 11 paper/confirmed, 3
announcement/confirmed, 1 disputed). Label it with its `dateKind` ("paper"), not as "port released".

### 2.5 unplacedVersions (26 in 20 families)

existence: unverified 24, unknown 2 (FrontierMath v3, v4). 20 carry a sourced date (10 confirmed,
8 single-source, 2 disputed). These versions are **not drawn**. `FamilyData` in benchmarkGraph.ts has no
`unplacedVersions` field, so the derivation drops them completely. They can only appear as words in a
family dossier ("also mentioned: v1 (original), existence not confirmed").

### 2.6 The `released` object and its status words

Fields: `date` ("YYYY-MM-DD" or "YYYY-MM"), `precision` (day | month), `dateKind` (paper |
announcement | leaderboard-launch in the data; the type also allows release | other), `check`,
`dateStatus`, `sourceUrl`, `sources[]` (other URLs), `evidence` (≤100 chars, verbatim, ends in …),
`dateBasis` (only when "verifier-found"), `dayCandidates[]` (days behind a month-only agreement),
`candidates[]` (every date a dispute is between, the drawn one first), `alternatives` (1 node).

| dateStatus (the dates pass's word) | check (D-21, what the graph draws by) | Meaning |
|---|---|---|
| confirmed | confirmed | a source URL plus an independent second check agreed |
| single-source | unverified | one source, no independent check |
| disputed | rejected | sources disagree; every candidate kept; never drawn as a single point |
| (absent) | undated | no date found; `released` omitted |

Counts over the 268 dated benchmark nodes (95 family, 33 version, 30 track, 110 implementation):
**confirmed 76, single-source 183, disputed 9**; precision **day 188, month 80** (36 month nodes keep day
candidates); dateKind paper 167, announcement 93, leaderboard-launch 8. Range 2018-02-24 → 2026-09-04.
dateBasis "verifier-found" appears on 33 dates, and the tests pin that none of them reads confirmed.

By node type: family confirmed 30 / single 59 / disputed 6; version 20 / 13 / 0 (21 undated);
track 8 / 20 / 2 (56 undated); implementation 18 / 91 / 1 (94 undated).

Dated nodes per year (all statuses): 2018 3, 2019 5, 2020 3, 2021 4, 2022 4, 2023 18, 2024 62,
2025 74, 2026 95.

Per domain: families / with any date / with any confirmed date:
agents 45/29/15, coding 50/18/7, creative 19/5/1, knowledge 20/17/5, language 17/11/1,
mathematics 9/6/3, multimodal 22/19/4, professional 33/22/1, reasoning 14/12/3, retrieval 16/14/7,
safety 91/43/7, science 23/18/7, unresolved 4/0/0. **Totals: 214 families with any date, 61 with a
confirmed date; 149 with none.** 157 families have no date that is not disputed.

Disputed nodes (9): frontiermath track Open Problems; kernelbench track public; family dates of
lmarena, mcp-atlas, scipredict, screenspot-pro, video-mme, worldvqa; noveltybench Inspect port.

Undated drawn versions (21): aa-coding-agent-index v1.4, aime ×3, caselaw v2, corpfin v2,
creative-writing v3, eq-bench 4, finance-agent v2, gdpval-aa v2, hackerbench v0.2, hmmt 2026,
judgemark v4, kernelbench Internal v1.1, proofbench v1.1, public-benefits-bench v1/v1.1,
spiral-bench v1.2, swe-marathon v1.1, taxeval v2, vibe-code-bench v1.1.

---

## 3. `data/benchmarks/record-families.json`

527 keys (B0001–B0527) → `[familyId, familyLabel]`, 363 distinct families, all of them in families.json.
It is written and `--check`ed by the same build. Its only reader is `src/lib/recordFamily.ts`
(`familyOfRecord(id)`, `recordsOfFamily(familyId)`), the cheap path for eager views such as the
catalog inspector and Benchmark intelligence. That file says it is "frozen after wave 1", and no `src`
file imports it at HEAD. Budget 25,000 B; headroom 3,282 B.

---

## 4. `data/history/*.json` (import date 2026-10-21; the research sources are gone)

All five files have `schemaVersion` 1 and `importedAt` "2026-10-21". **The source batches
(`.cache/redesign/history/*.verified.json`) were lost with the container.** `import-history.py --check`
therefore prints "skipped: source directory absent" and exits 0. The committed `data/history` is now the
only copy and cannot be re-imported.

- **benchmark-families.json**: 409 batch-family rows (397 distinct familyIds; 12 appear in two batches)
  from 6 batches (coding-agents 104, safety 91, multimodal-creative-professional 83,
  knowledge-language-retrieval 62, math-science-reasoning 47, unresolved-and-scores-only 22).
  Each row has familyId, label, domain, maintainer, homepage, catalogIds, related, implementations,
  flags (internalOnly 40, reportOnly 35, seedOnly 12, scoreOnly 7), notes, and versions.
  **563 version rows**, with `relation` same 145, implements 120, version-of 102, track-of 81,
  original 42, none 29, variant-of 15, self 10, subset-of 8, edition-of 4, and a few others.
  `existence`: catalog 467, unverified 92, confirmed 2, unknown 2. `check`: undated 225, unverified 221,
  confirmed 101, rejected 16 (`dateStatus` has the same counts under its own words). Every row keeps
  `fullLabel`, `orderIndex`/`orderBasis`, `dateStatusFrom` (which field the verdict was read from),
  `checkReason` ("no release date found by the dates pass" 225, "single source; no independent
  check" 198, "date found by a verifier; the source record had none" 23, "sources disagree" 16),
  `sourceUrls`, structured `dayCandidates`/`candidates` (with notes), up to 300 chars of `evidence`,
  `verification` {status, url, checkedOn, method, note} and `notes`.
  **Only 120 of 563 rows carry a `verification.checkedOn` (all "2026-10-22"); 443 have none.**
  families.json does not carry checkedOn at all.
- **manifest.json**: `from` (14 verified batch files with sha256, generated date, record count),
  `counts` (releases 380/33/13/1, lifecycle 179/21/1/0, benchmarkVersions 101/221/16/225 as
  confirmed/unverified/rejected/undated, and benchmarkVersionDates in the dates-pass words),
  `dropped` (3 ChatGPT-surface lifecycle rows, D-28), `unknownValues` [] (empty), and `summaries` per
  batch (each pass's scope, method and failures: the WebSearch budget ran out and some fetches were
  blocked by the proxy; plus counts and "invented: 0").
- **releases.json** (U17): 427 rows. Kind api-availability 142, announcement 107, ga 54, preview 53,
  open-weights 49, paper 22. Check confirmed 380, unverified 33, rejected 13, undated 1. 15 providers;
  2023–2026.
- **lifecycle.json** (U13/U17): 201 rows with providerState (free text; Retired 94, Deprecated 38,
  Active 17, …), deprecation and retirement dates, retirementDateKind, replacement, routesTo,
  platformScope, and check (confirmed 179, unverified 21, rejected 1).
- **coverage.json**: `surveyFrom` 2023-01-01; 15 providers each surveyed through 2026-10-21, with
  8–15 written gaps each. This is about model releases, not benchmarks.

"Verified" vs "unverified" for the graph: only `check: "confirmed"` may be drawn as a fact. single-source
is drawn as an open (hollow) mark labelled "unverified". disputed is never a single point. An import
date is not a check date.

---

## 5. Scripts

### `scripts/build-benchmark-families.py` (1,016 lines; `npm run data:families`)
- Inputs: curator.json, history/benchmark-families.json, raw/atlas.json, reviews/research-seeds.json,
  reviews/epoch-reviews.json. Outputs: families.json (dump_compact) and record-families.json.
- Modes: `--write`, `--check` (re-derives both outputs in memory and compares bytes; prints
  "out of date: …" and exits 1), `--seed-curator` (refuses to run if curator.json exists, unless
  `--force` is given).
- Rules: the family name rule `derive()` (mirrored in TS `familyKeyOf`); dates come only from history;
  a curated date is never overwritten (if history disagrees, the date becomes disputed with
  alternatives); two confirmed history dates that disagree → disputed with candidates (`pick_released`);
  a port's date stays on the port unless the history row dates the version it implements; a history
  version is added (`sourcedOnly`) only with existence confirmed **and** a sourceUrl, otherwise it goes
  to `unplacedVersions` + an "Unverified version" note; order comes only from `versionOrder`, and
  versions missing from it get "Order not established for: …".
- `BuildError` invariants (nothing is written): a record in two families; an override that contradicts
  curator placement; any catalog record without a family; a version with no record, port, track or
  review; a sourcedOnly version without a confirmed existence check; a family related to itself.
- Budget: the 180 kB is enforced by `scripts/check-budgets.mjs` (KB = 1000), not by the script. The
  script stays under it by shortening evidence to 100 chars (`EVIDENCE_SHORT`), dropping empty optional
  keys (`OPTIONAL_EMPTY`) and leaving defaults out. **Current size 178,839 B; headroom 1,161 B.**
- `python3 -B scripts/build-benchmark-families.py --check` → "clean" at HEAD.

### `scripts/import-history.py` (1,304 lines; `npm run data:history`)
- Reads `.cache/redesign/history` (or `--from`) and writes the five files above. Stdlib only. Accepts
  unknown enum values (mapped to other/none, listed in `manifest.unknownValues`). A wrong type fails
  with a `file:index:field` report. The dates pass is read from three places with a cautious-word
  tie-break.
- `--check` diffs the committed files, and is **skipped (exit 0) because the source directory is
  absent**.
- Both scripts run in `npm run check:data` through `scripts/run-checks.mjs`.

---

## 6. Catalog and ontology: the "category" level

- `atlas.json.benchmarks` holds 527 records with `category` (86 distinct free-text strings such as
  "Reasoning / interaction", "Provider-reported / unresolved"; these are **not** the ontology) and `kind`
  (benchmark 209, implementation 175, reported evaluation 66, leaderboard track 58, index 9, suite
  component 5, suite 2, and aggregate metric, benchmark suite, registry 1 each). `stats.count_warning`:
  "Records include datasets, suites, versions, tracks, ports, indices and report-only evaluations. This
  is NOT a count of independent benchmarks." `stats.snapshot_date` 2026-09-06.
- The graph's category level is the **ontology domain** (`src/data/ontology.ts` `domains`: 14 domains
  with id, label, shortLabel, colour and description; `capabilityCount` 122 leaves; `findDomain`,
  `findCapability`; `OntologyRelationType` includes version-of, track-of, subset-of, implements,
  related and derived-from). Domain colours: coding #8fa3ff, agents #c69bff, reasoning #83b6ff,
  knowledge #62c5df, science #75d8b0, multimodal #53bd7a, language #a7cd80, safety #e88795,
  professional #90beb7, retrieval #a5b8df, efficiency #c6c78d, robotics #d9a3bd, mathematics #6ecad0,
  creative #e8a8ee; unresolved is drawn as #bcc9d8.
- Per-record classification comes from `classifyBenchmark` (`src/data/classify.ts`, through
  `src/lib/catalog.ts` `benchmarks[].classification`): primaryDomain, domains[] (264 records
  belong to more than one domain), leaves[] (89 of 122 capabilities used; 13 records have none),
  confidence (**inferred 522, unresolved 5; none reviewed**).
- The path is **domain → family → version → record**. The family's domain is curated (`family.domain`),
  and it matches the majority record primaryDomain for all 363 families. 37 record nodes have a
  primaryDomain other than their family's domain; `layoutDomainBoard` draws these as cross-domain
  ghosts. Records per domain via family: coding 103, agents 69, reasoning 16, knowledge 32, science 26,
  multimodal 26, language 19, safety 110, professional 37, retrieval 23, mathematics 18, creative 43,
  unresolved 5 (= 527).

---

## 7. `src/lib` modules that already read this data

### `src/lib/benchmarkGraph.ts` (survivor; tested; not imported by any view)
Static imports: families.json, ontology, `./catalog` (atlas + classify), `./benchmarkReviews`
(epoch-reviews, research-seeds, research-sources JSON), `./cohort`, `./modelScores` (all data/scores via
`import.meta.glob`). The data/scores files alone are about 65 kB gz. At HEAD all of these are in the
entry bundle. **If PIN-LAZY moves Model scores, Benchmark intelligence or Overview out of the entry,
these dependencies follow the graph into a lazy chunk, which puts the lineage budget at risk.**

Exports, with line numbers:
- Types: `DateCheck`, `Released` (38–49; it lacks `dateStatus`, `sources`, `dayCandidates`, `candidates`,
  which the data has), `FamilyVersionData` 50, `FamilyTrackData` 62, `FamilyImplementationData` 72,
  `FamilyKind` 79, `FamilyData` 85 (no `unplacedVersions`), `FamiliesDocument` 104, `NodeKind` 212
  (domain|family|version|record), `EdgeType` 213 (broader, version-of, track-of, subset-of,
  implements, related, derived-from, precedes), `EdgeMethod` 222, `Counts` 224 (records, cohorts,
  observations, numeric, nonNumeric, reports, models), `NodeDates` 233 (firstReported, lastReported,
  reviewedAt[], released), `GraphNode` 239, `GraphEdge` 255, `VersionView` 264, `FamilyView` 278,
  `DomainView` 306, `LineageGraph` 314, `GraphInputs` 337, `LineageCoverage` 874, `FamilyRow` 931,
  `FamilySearchEntry` 969.
- Functions: `familySlug` 157, `familyKeyOf` 169 (the name rule, mirrored in Python), `stripProtocol`
  194, `deriveGraph` 406 (pure), `committedInputs` 818, `lineageGraph` 838 (memoised, built on the
  first call), `familyById` 843, `familyOfRecord` 847, `familiesByDomain` 853, `versionFamilies` 868,
  `lineageCoverage` 887, `frontierMathNote` 904, `releasedDate` 913 ("12 Feb 2025" / "Mar 2026" /
  "2025"), `versionWords` 922 ("2.0 · no date found", "2.1 · ◇ 12 Feb 2025 (day, unverified)",
  "· sources disagree"), `familyRows` 949, `familySearchEntries` 979, `familiesCsv` 1001
  (`unibench-benchmark-families.csv`; 11 columns; neutralises formula injection), `isGraphDomain` 1038.
- Rules it keeps: counts only, never a pooled score; score rows without a catalog link attach to the
  family as "unlinked", never to a version; `precedes` only within one family and only along the
  curated order (or when every version is confirmed-dated); a sourced-only version is drawn only with
  confirmed existence (`drawable` 400).

Measured output (`lineageGraph()` at HEAD): nodes domain 15, family 363, version 54, record 527.
Edges: broader 363, version-of 292, implements 204, track-of 79, subset-of 6, **precedes 14**,
derived-from 1, related 3 (962 in all; method curator 960, source-explicit 2). `lineageCoverage`: families 363,
versionFamilies 8, versions 54, confirmed 20, unverified 13, rejected 0, undated 21, sourcedOnly 2,
checkedThrough "2026-10-21". Score attachment, in cells: linked 1,084 + name-matched 832 + score-only 17 +
not in any family 89 = 2,022, from 316 score rows (165 + 131 + 3 + 17). 249 of 363 families have no
score cells. Terminal-Bench counts: records 9, cohorts 21, observations 129 (126 numeric), reports 16,
models 55, unlinked 2 rows / 14 cells. `firstReported`/`lastReported` (report and score dates) span only
**2026-06-01 → 2026-09-10** and exist for 173 families. Cold timing in Node: derive 75 ms, L0 layout
82 ms.

Truth problems found in the survivor:
1. **`checkedThrough` is the history import date** (`builtAt`/`historyImportedAt`, line 788; exposed
   by `lineageCoverage`). This is exactly the slip the brief lists ("an import date is not a check
   date"). Words for the page: "history imported 21 Oct 2026; families built 22 Oct 2026".
2. **Member and hub records hang off their family with edge type `version-of`** (line 690, rationale
   "the benchmark itself" / "family hub record"). A legend must not call these "version of". Name them
   "member" or "the benchmark itself".
3. `Released` and `FamilyData` drop `dateStatus`, `sources`, `dayCandidates`, `candidates` and
   `unplacedVersions`, although the data has them. The dossier needs those fields to say *why* a date is
   unverified or disputed.

### `src/lib/lineageLayout.ts` (survivor; tested; in the `lineage` manual chunk)
Pure and deterministic; `Math.random` is banned (check-budgets line 164). Exports: `VIEW` 1000,
`CENTER`, `MIN_GRAPH_PX` 700 (below this width chapter 01 becomes a list), `HIT` 35 (a 24 px target at
700 px), `Sector`, `FamilyPoint`, `Bead` (fill: filled = confirmed, hollow = otherwise, dashed =
sourced-only), `UniverseLayout`, `sectorsOf` 98 (sector width ∝ max(families, 4), 2° gaps, 6° for an
empty domain, starting at −90°), `sectorOrder` 127, `nodeRadius` 137, `layoutUniverse` 146 (cached per
graph in a WeakMap), `layoutDigest` 296, `UniverseFilters`/`Ink`/`universeVisibility` 327 (filters only
change opacity, 1 or 0.35, never positions), `BOARD`/`BoardRow`/`layoutDomainBoard` 369 (L1: one row per
family, version chain 64 units apart, satellites for tracks and ports, cross-domain ghosts),
`RELATION_STROKE` 431, `layoutFamily` 459 (L2: row 0 versions, row 1 tracks, row 2 ports, side column for
related and "formerly"), `nextTarget` 522, `universeTargets` 548.
Measured L0: 15 sectors, 363 points, 23 beads, 15 links, 64 focusable (multi-record), 145 labelled.
The agents board has 45 rows, height 2,200 units.

**Bug found:** `computeUniverse` (lines 213–215) and `layoutFamily` (lines 467–468) link *every*
consecutive version when `family.ordered` is true. The derivation (benchmarkGraph 620–631) links only the
versions the curated order names. For CyberSecEval the version list is [2, 3, 4, 1], so the layout
draws a **4 → 1 precedes link that the graph does not contain**: 15 layout links against 14 precedes
edges. That draw contradicts the family's own note "Order not established for: 1". The tests check only
Terminal-Bench, so they do not catch it. The fix is to draw links from `graph.edges` of type `precedes`,
or to filter by `versionOrder`.

### `src/lib/recordFamily.ts` (35 lines; frozen; currently orphaned)
`familyOfRecord`, `recordsOfFamily`, `RecordFamily`. Use it, not benchmarkGraph, from any eager view.

### Neighbours
`src/lib/motion.ts` already exports `useScrollReveal` (line 432) and `CHOREOGRAPHY` (346).
`src/lib/journalFigures.ts:60` and `src/lib/journal.ts:279` accept "lineage" as a figure destination;
`src/components/overview/Overview.tsx:275–279` has the "Explore further" shortcut, "Every family under its
capability, with versions linked in order".

---

## 8. The stub and how App.tsx mounts it

- `src/components/lineage/BenchmarkGraphView.tsx` (52 lines). It is a default export with props
  `{ onNavigate: (view: "explore") => void }`. It renders `section.panel.cs-empty.cs-bracketed`, a frame
  line "Research :: Benchmark graph", h2 "Arriving in this build", a "Open the Benchmark catalog" button,
  and a `role="status"` line. It listens for `window` `"unibench:export"` with `detail === "lineage"`
  and answers "Nothing to export yet: the family table arrives with the graph."
- `src/App.tsx`:
  - `lazy(() => import("./components/lineage/BenchmarkGraphView"))` at 145–147 (Model releases sits
    beside it at 148–150).
  - The `View` union includes "lineage" (168). Rail entry `{ id: "lineage", label: "Benchmark graph",
    icon: Share2 }` (183), in group "Research" (205). It is in `instrumentViews` (245), so it has no
    ontology sidebar and its URL drops `selected`.
  - Header copy at 342–345: "Every benchmark in the catalog, grouped by capability and family, with each
    family's versions linked in order." **Truth slip: these are 527 catalog records, not benchmarks**,
    and only 8 families have a linked order (by number, not date). Proposed words: "Every catalog record
    (527), under its family (363) and capability domain; the versions of the 8 families with more than
    one are linked in version order."
  - `viewSources.lineage` at 371 is "data/raw/atlas.json". The comment at 358–362 says it must become
    `data/benchmarks/families.json` when the graph reads it (U10 owns that line from wave 2).
  - Status pair at 1101/1115: "Catalog snapshot" with `atlas.stats.snapshot_date` (6 Sep 2026).
  - Header actions at 1660–1677: "Benchmark catalog" (`go("explore")`) and "Export families (CSV)",
    which dispatches `new CustomEvent("unibench:export", { detail: "lineage" })`. The view must listen
    and download `familiesCsv(familyRows())`.
  - Mount at 2410–2427: `<Suspense fallback={<p className="cs-loading" role="status"><span
    className="cs-spinner" aria-hidden="true"/> Loading Benchmark graph</p>}>` then
    `<BenchmarkGraphView onNavigate={(target) => go(target)} />`.
  - Cross-view navigation already in place: `openDestination(FigureDestination)` (775) and the
    `"unibench:open-destination"` event (988–997). FigureDestination is {view, label, params?, hash?}
    (`journalFigures.ts:62`). `go(view, focus, post, model, shared)` is at 648. The catalog inspector
    opens through `"unibench:open-inspector"`. URL state is written by the effect at 1007–1026, which
    keeps unknown params; a lineage deep link (e.g. `family=`) has to be read and written by the view
    itself through the URL.
- `src/main.tsx:49` imports `./cosmic/pages/lineage.css` **statically** (299 B now, an owner comment
  only). The lineage CSS must be imported from the lazy view so it counts under `lazyCss.lineage`
  (20 kB). Every-page CSS is 745,190 B against a budget of 745,738 B, so ~0.5 kB is left.
- `vite.config.ts` manualChunks: families.json → chunk "families" (line 46); `src/components/lineage/`
  and `src/lib/lineageLayout.ts` → "lineage" (52–55). `benchmarkGraph.ts` is not named, so with
  `onlyExplicitManualChunks` it gets Rollup's default placement (probably its own chunk, or the lineage
  dynamic entry's). Measure its real chunk after the first build.
- Budgets (`scripts/check-budgets.mjs`): `chunks.lineage` 70 kB gz (line 46), `data` families.json
  180 kB raw (55) and record-families.json 25 kB (56), `lazyCss.lineage` 20 kB (67), no Math.random in
  lineageLayout.ts (164/240). The `dist/` on disk (built 28 Oct 02:35; assumed to be HEAD) measures
  lineage 586 B gz, entry 449,698 B gz (budget 455,572 B), initial 612,065 B gz (budget 637,807 B),
  every-page CSS 745,190 B.

---

## 9. What the tests pin

**vitest, `tests/benchmark-graph.test.ts` (260 lines):** 527 records each in exactly one family; curator
exclusions (B0295 not arc-agi, B0127 not terminal-bench, B0451 is terminal-bench, matching
recordFamily.ts); every family has a valid domain and every version has evidence; Terminal-Bench is
2.0>2.1>3.0>4.0 with 3.0 formerly FrontierBench and counts {observations 129, cohorts 21, reports 16};
no precedes edge crosses families; 2,022 = 1,084 + 832 + 17 + 89 cells, notInAnyFamily {17 rows, 89
cells}, scoreOnly [graphwalks, longbench]; unlinked rows attach to the family, never a version; domains in
ontology order with unresolved last, and empty = [efficiency, robotics]; the TS name rule agrees with
record-families.json; a verifier-found date is never confirmed; lineageCoverage sums;
`versionWords` exact strings; FrontierMath shows only v2 plus the exact note, a sourced-only v3 with
confirmed existence would be drawn and an unverified v4 would not, and no precedes without an
order; familyRows/CSV (header has "Score cohorts", no `="` cells); search terms include "Terminal-Bench
2.1"; derive < 500 ms and memoised; **bundling**: only files under `src/components/lineage/` may
statically import benchmarkGraph or families.json, and only they and `src/components/CommandPalette.tsx`
may `import()` it.

**vitest, `tests/lineage-layout.test.ts` (148 lines):** a deterministic digest; sectors from −90° in
ontology order, 2° apart, 6° when empty, ending at 270°; every family inside its sector and between
radius 170 and 490; focusable nodes at least HIT apart, with more than 50 of them; Terminal-Bench beads
11 units apart with fills [filled, hollow, filled, filled] and 3 links; filters never move positions
(agents → terminal-bench opacity 1, hle 0.35; showSingles false hides drugdiscoverybench); layout < 200 ms
and cached; agents board first row terminal-bench, rows ≥ 36, chain step 64; L2 rows and strokes
(derived-from dash-dot, a related side node); arrow, Home and End keys.

**Python:** `tests/test_benchmark_families.py` checks the merge rules (fixtures), plus committed facts:
527 records; Terminal-Bench `versionOrder` and its exact dates/statuses, its unplaced 1.0 and family date
2025-05; FrontierMath versions == ["v2"], unplaced {v1 (original), v3, v4} with v3/v4 existence
"unknown" and no date, Open Problems disputed [2026-01-27, 2026-07]; every date carries a dates-pass
word that matches its check, and disputes keep at least 2 candidates; `--check` is clean.
`tests/test_import_history.py` covers the importer rules (fixtures), committed history facts, and
"check is clean or skipped".

**e2e that touch lineage:**
- `tests/e2e/cosmic-foundation.spec.ts`: "lineage" is in `VIEWS` (line 19). The per-view test at 71 checks
  a warm black ground rgb(14, 8, 4), **no non-zero border radius on any visible `.panel`, `.button` or
  input**, and Plex Mono 400/700 + Inter loaded. Registration test 108–160: h1 "Benchmark graph",
  crumb "Research", title "Benchmark graph — UniBench", rail order, the rail click opens
  `view=lineage`. **Line 124 asserts the stub's h2 "Arriving in this build" for both lineage and
  launches.** Header-actions test 163–198: export event detail "lineage" (177–178), **lines 179–182
  expect a status matching /Nothing to export yet/**, and "Benchmark catalog" → `view=explore`
  (183–184).
  When the real view lands, the stub-only assertions for lineage must be *replaced* by assertions on the
  real view: a real h2, and an export that actually downloads the CSV. Launches keeps its stub
  assertion until U17. The rest must be kept.
- `tests/e2e/cosmic-shell.spec.ts:457–484`: at 320 px, `view=lineage` shows `h1.page-title`, no sideways
  scroll, the ticker hidden, and `.page-trace` ending in an ellipsis inside its column.
- `tests/e2e/overview.spec.ts:561–572`: "Explore further" → Benchmark graph opens `view=lineage`, h1
  "Benchmark graph".
- `tests/e2e/cosmic-kit.spec.ts:126–140` checks the kit's LoadingPanel text "Loading Benchmark graph"
  (the kit harness, not the view).
- The smoke set (shell-navigation, page-header, readability, audit-helpers) does not list lineage today.
  `page-header.spec.ts` views (7–21) exclude it. Audit helpers available for new specs
  (`tests/e2e/helpers/audit.ts`): amberScan, chromeOnDataScan, cursorShape, contrastOf, overlaps,
  textFloor, targets, focusAudit, reducedMotionPass, sampleFrames.

---

## 10. What a node graph with a timeline can truthfully show

**Can show, as fact (with the unit word right):**
- 14 capability domains as the top level (12 populated, efficiency and robotics empty, plus 4 families in
  "unresolved"), with the 363 **families** under them and the 527 **catalog records** under those.
  Never call a record a benchmark; say "records". Platform suites (4) and implementation-only families
  (137, known here only through a port) are labelled as such.
- Version chains for **8 families** (23 version beads in all), linked in **curated version-number
  order** ("not a release chronology"). Terminal-Bench 2.0 → 2.1 → 3.0 → 4.0 with 3.0 "formerly
  FrontierBench". ARC-AGI 1 → 2 → 3 is the one chain where every link is confirmed-dated. CyberSecEval 1
  sits outside its order. AIME and Public Benefits Bench have chains but no dates.
- Tracks (86; track-of / variant-of / subset-of) and ports (204) as satellites; 3 "related" family
  links; 1 "formerly" link.
- A release-date timeline of **268 dated benchmark nodes** spanning 2018-02 to 2026-09. Each mark is
  coded by status (confirmed 76 filled; single-source 183 hollow, labelled "unverified"; disputed 9 drawn
  as a range or as candidate ticks, never one point) and by precision (80 month-only marks drawn as a
  month span, not a day). The dateKind word is kept (paper 167 / announcement 93 / leaderboard launch 8).
- Per-period comparisons as **counts of dated nodes or families**, by year (2023 18, 2024 62, 2025 74,
  2026 95 nodes) or by domain, always next to the **undated count** (149 families, 21 drawn versions).
- "First / last named in a report in this snapshot" (173 families, 2026-06-01 → 2026-09-10) as a
  separate, narrow evidence window, not as a release date. Epoch review dates (3 versions carry
  reviewIds).
- Counts per node: records, score cohorts, cells, reports, models, as counts only.

**Cannot show (or must say it does not know):**
- FrontierMath v3/v4: existence unknown, never checked. FrontierMath v1: existence unverified (its
  confirmed 2024-11 date can only appear in the dossier text). Show "v2 is the only version in this
  snapshot …" instead of a chain.
- Any of the 26 unplaced versions as nodes or as timeline marks.
- A release date for 149 families. They must not be drawn at zero or at the axis start; use an
  "undated" shelf.
- Chronological order from the chain (it is numeric), or a date for a version from its port's date.
- "Checked through <date>": no check date exists in families.json. 443 of 563 history rows carry no
  check date, and the rest say 2026-10-22. Say "history imported 21 Oct 2026".
- Pooled or averaged scores across versions or cohorts.
- Category counts from atlas `category` strings (86 free-text values, not the ontology). Classification is
  rule-inferred (522) or unresolved (5); none of it is reviewed.

**Budget and performance facts for the build:** families.json has 1,161 B of headroom; record-families
has 3,282 B; the lineage chunk is 70 kB gz with lazy CSS 20 kB; every-page CSS has about 0.5 kB left, so
lineage CSS must load with the lazy view, not from main.tsx. Derive + L0 layout take about 157 ms cold in
Node. The lost round's real view had a 1.7 s main-thread task, so the header, h2, export and table
should paint first, and the derivation and layout should be deferred, chunked or precomputed.

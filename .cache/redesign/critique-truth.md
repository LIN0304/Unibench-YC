# Critique of SPEC.md: truth and data

Judge: truth and data lens only. Read-only discovery at HEAD e26b58f. Every number below was
measured on 28 Oct 2026 by running the committed libraries (`src/lib/benchmarkGraph.ts`,
`src/lib/releases.ts`, `src/lib/availability.ts`) over the committed data in a scratchpad bundle,
or by reading the JSON directly. SPEC line numbers are those of `.cache/redesign/SPEC.md` as
written at 03:30 UTC.

What checked out (no finding): 363 families, 527 records, 54 versions (23 in 8 families), 14
precedes edges (no CyberSecEval 4 → 1), 3 related edges, 37 cross-domain records, 268 dated
entries (76 confirmed / 183 single-source / 9 disputed; 80 month-only; Feb 2018 - Sep 2026), 149
families with no date anywhere, 21 undated drawn versions, 26 unplaced versions in 20 families,
the FrontierMath and Terminal-Bench shelf words, Terminal-Bench dossier counts (9 / 21 / 129 / 16
/ 55; unlinked 2 rows, 14 cells), coding "50 families · 103 records", agents "45 families · 69
records"; ledger 415 / 502 (51 previews, 18 snapshots, 18 variants), 308 / 22 / 10 / 28 / 47, 244
confirmed announcements, 19 month-only placements, per-year 25 / 52 / 106 / 125, Q3 2025 32, Q3
2026 65, Q4 2026 5, model-card links 59 / 68 (356 of 415, 434 of 502 without); availability 252
entries = 25 / 46 / 102 / 66 / 13, 229 / 20 / 3 by platform, 0 last-supported dates, 88 exact
retired (4 Jan 2024 - 2 Oct 2026), 13 retired not-before, 32 deprecated-exact, 29 not-before, 6
tba, 97 none, 20 of 42 sources enabled over 11 providers, 3 + 19 disabled, 2 sources read once in
a local run, host map 161 / 10 / 15 / 66 over 20 hosts and 27 URLs, ledger join 212 resolved
(76 / 46 / 66 / 24) and 290 without a row, `lastScheduledRunAt` null.

---

## Blockers

### 1. Blocker — §3.3 item 6, A-U17-8; §3.4 items 3-5, A-U13-2; R-2, R-22. The required tag prints "now", and the files that print it are read-only

**Problem.** Both core units must render `AvailabilityTag` (U17 "One row → AvailabilityTag
dense"; U13 "status (AvailabilityTag + qualifiers)"), and both acceptance items forbid "now" on the
page. The tag's words come from `availabilityWords()`, which prints a present-tense routing claim
and a pending-check claim. R-22 makes `src/lib/availability.ts` and
`src/components/availability/*` read-only for every core unit, and committed tests pin the words.

**Evidence.**
- `src/lib/availability.ts:409-410`: `if (row?.routesTo && status === "retired")
  qualifiers.push(\`requests now served by ${row.routesTo}\`)`. Data: 3 retired rows carry
  `routesTo` (`deepseek:deepseek-v4-flash`, `deepseek:deepseek-v4-flash-0731`,
  `deepseek:deepseek-v4-flash-vision-exp`, all origin `history-confirmed` or
  `migrated-apiLifecycle`, never read by the monitor). The source snippet says the names
  "temporarily route to V4.1-Flash" (data/availability/models.json, evidence of
  `deepseek:deepseek-v4-flash`).
- Where it lands: U17 table, default unit 1 row (`deepseek-v4-flash`), all units 3 rows; U13
  "Every entry" 3 rows, "Unavailable" list 3 rows, pricing tab 3 rows (the only 3 pricing rows
  whose model is unavailable are exactly these, `data/pricing/models.json`).
- `src/lib/availability.ts:380`: "retirement date passed · awaiting docs confirmation" on 9 rows
  at a 28 Oct build. "Awaiting" says a check is pending; no scheduled check has ever run (R-8).
- Tests pin the words: `tests/availability.test.ts:101` expects "requests now served by
  DeepSeek-V4.1-Flash"; `:75` expects "retirement date passed · awaiting docs confirmation".

**Change.** Add a pin, owned by the orchestrator and landed before U17 (commit order §5.2), to
`src/lib/availability.ts:410` and `:380` with the matching edits to `tests/availability.test.ts:75`
and `:101` (changing an expected sentence to the corrected one is not weakening; say so in the
pin): routing → "the provider's page says requests to this id route to <routesTo>"; passed date →
"retirement date passed; the docs have not been read since". List it in §5.3 as P-AV-1. If the
orchestrator refuses the pin, the spec must instead say U13 and U17 render `extras={false}` and
print their own qualifier line from a helper in their own folder, and A-U13-2 / A-U17-8 must name
that helper. Either way the deny-list test must run on the U13 tab and the U17 table with all
units on.

### 2. Blocker — §3.3 item 4 (chart a, chart c), item 5, A-U17-2, Risks (SPEC 791-798, 858-859, 898-900); R-3. U17 charts draw not-surveyed periods as zero

**Problem.** Only the same-period table is told to use `survey-gaps.json`. The per-quarter chart,
the per-year counts, the running totals and the cadence strip are told to use library functions
that treat every provider as surveyed from 1 Jan 2023 to 21 Oct 2026, so a not-surveyed stretch
adds 0 to a column, starts a running total flat at 0, and stretches a cadence gap.

**Evidence.**
- `data/releases/ledger.json` `coverage.*`: all 15 providers `surveyedFrom 2023-01-01`,
  `surveyedThrough 2026-10-21`. `surveyed()` (`src/lib/releases.ts:469-476`) and `countsBy()`
  (`:506-563`) therefore mark every cell "counted"; measured: 0 not-surveyed cells in any year or
  quarter.
- Q3 2025's column of 32 includes 0 from Alibaba, MiniMax, NVIDIA, Tencent, Xiaomi and Z.ai, all
  of which the spec itself lists as not or partly surveyed then, and 0 from Thinking Machines Lab,
  whose notes say the same (finding 3).
- `cumulative()` (`:693-704`) starts every line at `coverage.surveyedFrom` (1 Jan 2023), so
  DeepSeek (not surveyed before 25 Jul 2024) and NVIDIA (not surveyed before 2026) run flat at 0.
  `cumulativeTotal().surveyedLater` (`:724`) is empty for the same reason, so "providers with
  surveyedLater named" (SPEC 795-796) names nobody.
- `cadence()` (`:753-781`) measures days between consecutive confirmed placements with no survey
  check, so a gap across a not-surveyed span reads as a long pause.
- The spec's own example "+33 vs Q3 2025" (SPEC 789) is 65 − 32 over all 15 providers, which its
  rule forbids. Over the compared set it names (Anthropic 5/2, Google 9/6, Meta 7/0, OpenAI 12/8,
  SpaceXAI 6/2) the words are "39 vs 18 models, +21 vs Q3 2025"; without SpaceXAI (finding 3)
  "33 vs 16, +17".

**Change.** Add to §3.3: "`ledgerModel.ts` derives each provider's survey state per period from
`survey-gaps.json` and every chart uses it." Then: (a) each per-quarter and per-year column says,
in its bar label, tip and table row, which providers are not or partly surveyed in that period,
and draws the missing part as a dashed `--missing` cap with the words "not surveyed: <names>";
(b) running-total lines start at the end of each provider's leading not-surveyed span, are dashed
through partly surveyed spans, and `surveyedLater` comes from `survey-gaps.json`; (c) a cadence gap
that overlaps a gap span is drawn hollow with "spans a survey gap" or left out with a tally.
Replace "+33 vs Q3 2025" with "computed, e.g. '+21 vs Q3 2025' over 5 providers". A-U17-2 gains:
"no column, line point or cadence mark counts a provider in a period its survey state marks not
or partly surveyed without saying so; a test mutates a gap and the words change".

---

## Major

### 3. Major — §3.3 `survey-gaps.json` minimum content (SPEC 738-751). The listed gaps understate the notes, and the pre-decided compared set is wrong

**Problem.** The spec says Anthropic, Google, Meta, OpenAI and SpaceXAI are "none-stated (their
gaps are named undated models, already in the undated tally)" and pre-states the compared set for
Q3 2026 vs Q3 2025. The notes in `data/history/coverage.json` say otherwise.

**Evidence** (`data/history/coverage.json` `providers.<name>.gaps`, ledger searched by name):
- Thinking Machines Lab, NVIDIA, Tencent, Xiaomi (one batch): "A follow-up run with search budget
  is needed to cover 2023-01-01..2026-05", and every row comes from pages "retrieved
  2026-09-12/20". So NVIDIA is not surveyed through May 2026 (spec: through 2025-12-31), and all
  four have no source after 20 Sep 2026 (spec: no late gap for any of them). The spec's "plus
  Thinking Machines Lab if its decision is none-stated" invites a wrong inclusion.
- SpaceXAI and Meta (one batch): "Web search budget ran out ... before these were checked: Grok 2.5
  open weights (Aug 2025), Grok 3 open weights, ...". Neither Grok 2.5 nor its open-weights event
  is in the ledger, dated or undated. Aug 2025 is in Q3 2025, the default comparison period.
- Google: "Not dated: gemini-exp-1206 ..."; no `1206` entry exists in the ledger.
- Moonshot AI: "Moonshot releases missing dates: the Kimi chat product and the moonshot-v1 API
  launch (2023), Kimi K2.7 Code, ... Kimi-Linear"; none is in the ledger.
- MiniMax: "The IR list snapshot starts 2026-01-27", so the partly-surveyed span runs to
  2026-01-26, not 2025-12-31.
- Ten of the 15 providers' release batches ran with no web search at all (DeepSeek, Moonshot AI,
  Mistral AI, MiniMax, Alibaba, Z.ai, NVIDIA, Tencent, Xiaomi, Thinking Machines Lab: "WebSearch
  was unavailable" / "budget ... already exhausted ... before this batch made any search").
- Scope limits that are not time gaps: Google "Imagen, Veo, Lyria, Gemini Embedding, TTS and
  Live/audio-native models are out of scope for this LLM batch"; Alibaba/Z.ai "out of this batch's
  Qwen/GLM scope".

**Change.** Replace the "Minimum content" paragraph with: NVIDIA, Tencent, Xiaomi, Thinking
Machines Lab not-surveyed 2023-01-01..2026-05-31 (quote "A follow-up run with search budget is
needed to cover 2023-01-01..2026-05") and 2026-09-21..2026-10-21 (quote "retrieved
2026-09-12/20"); MiniMax partly-surveyed to 2026-01-26; SpaceXAI partly-surveyed 2025-08-01..
2025-08-31 ("Grok 2.5 open weights (Aug 2025)"); Google partly-surveyed 2024-12 ("gemini-exp-1206");
Moonshot AI partly-surveyed 2023 ("moonshot-v1 API launch (2023)"). Add the rule: "a note that
names a missing release with a month or year marks that provider partly surveyed in that period;
'none-stated' is allowed only when every named item is in the ledger, and the test checks that by
name". Add a `scope` field per provider for the kind exclusions and print them under the deck.
Delete the sentence that fixes the compared set; A-U17-4 computes it. With the corrected list the
default compared set is Anthropic, Google, Meta, OpenAI (33 vs 16, +17).

### 4. Major — §3.3 items 1-2 (SPEC 756-766). The intro band and the deck state a uniform survey window that 8 providers do not have

**Problem.** "<n> models placed in the survey's last 30 days (22 Sep - 21 Oct 2026)" and
"Surveyed from 1 Jan 2023 to 21 Oct 2026, 15 providers" read as complete coverage.

**Evidence.** n = 10 (Anthropic 3, OpenAI 3, Google 2, Meta 2). For that window DeepSeek, Moonshot
AI, Mistral AI and MiniMax have no source after 12-20 Sep ("Any ... release ... from 2026-09-13 to
2026-10-21 is missing"), and NVIDIA, Tencent, Xiaomi, Thinking Machines Lab only pages retrieved
by 20 Sep. Four of the ten placements rest only on secondary pages (Muse Wonder and Muse Wonder
Full: businessinsider.jp; Gemini 4 Argon: en.wikipedia.org, which the Google notes call "internally
inconsistent"; GPT-6.1 Sol: siliconangle.com). 21 Oct 2026 is also the history import date
(`coverage.json importedAt`), not a survey end every batch reached.

**Change.** Band: "<n> models placed between 22 Sep and 21 Oct 2026, from the <k> providers
surveyed through that window (<names>); <names> were not surveyed after <date>." Deck: "Survey
window 1 Jan 2023 to 21 Oct 2026 (the import date). For <k> providers the newest source read is
from 12 or 20 Sep 2026; the timeline marks each provider's gaps." Both computed from
`survey-gaps.json`. Add both sentences to `tests/launches.test.ts` and the literal-phrase e2e.

### 5. Major — §3.3 item 3 marks (SPEC 769-776) against R-2 (SPEC 83-87). 56 confirmed release dates rest only on secondary pages and are drawn filled

**Problem.** R-2 says "A date only a non-provider page gives is drawn hollow and its row names the
page's kind." U17 says "filled confirmed". The two collide on 56 of the 308 default placements.

**Evidence.** `releaseRows(ledger)` with check confirmed: 249 cite at least one `type: primary`
source, 56 cite only `secondary` sources (e.g. Gemini 4 Argon 30 Sep 2026: en.wikipedia.org; Grok
4.7 21 Sep 2026: inside.com.tw; Grok Voice Transcribe 2.0: vpsranking.com), 3 cite only an
untyped source plus secondary pages. The OpenAI notes add: "Several historical dates rest on secondary sources only (GPT-4 launch
day, GPT-4 Turbo GA, GPT-4.5, GPT-5.2, ...)".

**Change.** State R-2's scope for release dates: a confirmed date whose sources are all secondary
keeps the confirmed fill but gets a dashed ring and the words "confirmed from secondary sources
only" in its tip, accessible name and table Check cell; the Key explains it; the frame and
CoverageStrip keep counting it as confirmed (it passed the second check) but the deck says "<k>
of them rest only on secondary pages". Add to A-U17-7 and the unit test (count 56 at HEAD).

### 6. Major — §3.3 item 6 API status, A-U17-8 (SPEC 805-813, 868-870). "Not checked" is miscounted, and `dense` blanks 19 known statuses

**Problem.** A-U17-8 pins "212 resolved; 290 'Not checked'". The 212 include 66 rows whose status
is `unknown`, which `availabilityWords()` also labels "Not checked" (`src/lib/availability.ts:368-369`).
And `AvailabilityTag dense` returns nothing for a plain available row
(`src/components/availability/AvailabilityTag.tsx:50-51`, pinned by
`tests/availability.test.ts:381-382`).

**Evidence.** Join over 502 entries: 212 with a row (retired 76, deprecated 46, unknown 66,
available 24), 290 without. On screen "Not checked" appears 356 times (66 + 290). With `dense`,
18 of the 21 available entries in the default rows (19 of 24 with all units) render an empty API
status cell, which reads as missing data next to "Not checked" cells.

**Change.** A-U17-8: "146 entries carry a status (retired 76, deprecated 46, available 24); 66
have an availability entry whose status is not checked; 290 have no availability entry". Words:
unknown row → "Not checked"; no row → "No availability entry" (still `?`, still never
"Available"). Do not pass `dense` in this column (and in U13's tables): an available row prints
"Available". The unit test asserts 146 / 66 / 290 and that no status cell is empty.

### 7. Major — §3.3 item 6 deep link, A-U17-11, A-U13-7 (SPEC 818-819, 875, 1055-1056); R-7. 26 Unavailable links point at rows the default table does not render

**Problem.** U13 links every first-party `ledger:` row to `?view=launches&rlRelease=<id>`, and
A-U13-7 says every such link "lands on the focused Model releases row". U17's table renders only
`unit: model` rows by default and its deep-link rule does not turn on the unit toggles.

**Evidence.** ModelCell kinds over the 102 unavailable entries: model card 3, `ledger:` model 51,
`ledger:` snapshot 8, preview 14, variant 4, plain 22. Over all 252 entries the non-model ledger
links are 39 (snapshot 13, preview 20, variant 6). `releaseRows()` skips previews unless
`previews`, snapshots and variants unless `snapshots` (`src/lib/releases.ts:407-411`).

**Change.** U17 item 6: "`rlRelease=<id>` first switches on the toggle its unit needs (previews, or
snapshots and variants) and clears the provider filter and year range, then scrolls to and focuses
the row; the unit words change with the toggle". A-U17-11 tests a model, a snapshot and a preview
id. A-U13-7 counts links by unit.

### 8. Major — §3.4 item 4 Retirement axis, A-U13-5 (SPEC 973-988, 1050-1053). Mislabelled ticks, dropped rows, a clipped range and an undefined "not announced" row

**Problem and evidence** (`availabilityRows()`):
- "Deprecation date as a ◐ tick" with "32 deprecation ticks": the 32 are deprecated rows with an
  exact retirement date (scheduled retirements, 23 Oct 2026 - 26 Feb 2027). Deprecation dates
  (`deprecatedAt`) exist on 76 rows (34 deprecated, 42 retired).
- A-U13-5 pins 13 not-before bands (the retired ones). 16 available Anthropic rows also carry a
  not-before date ("not sooner than"); they are neither drawn nor in the axis table ("every row the
  axis draws plus the not-announced rows").
- Range "Jan 2024 → Feb 2027": deprecation dates start 13 Jun 2023 (6 before Jan 2024, all OpenAI);
  not-before dates run to 7 Oct 2027 (11 after Feb 2027, all Anthropic available rows).
- "Date not announced" row is undefined. Kind `none` (97) includes 66 `unknown` rows (no source
  read) and 13 not-applicable configurations; calling them "no date announced" claims a reading
  that never happened. The same applies to "not stated" in the Every entry table and "Not stated"
  in the last-supported column for those 79 rows.

**Change.** Axis: scheduled retirement (deprecated, exact) as an open mark "retires <date>" (32);
retired exact as a filled/hollow mark (88); not-before as an open band for every row that has one
(29: 13 retired, 16 available, the latter labelled "not sooner than"); deprecation dates as ◐ ticks
(76). Range from the data (earliest `deprecatedAt` to latest not-before, today Jun 2023 → Oct
2027), or an edge arrow with a count for anything outside. "Date not announced" = deprecated with
kind tba or none (14) + retired with none (1) + available with tba (3) = 18; unknown rows read "Not
checked" and not-applicable rows "–" in every date cell, never "not stated". A-U13-5 pins 32 / 88 /
29 / 76 / 18.

### 9. Major — §3.2 chapter 04, A-U16-6 (SPEC 581-585, 665). "Never named in an imported report" is false for 11 records

**Problem.** The tally "+ <m> catalog records never named in an imported report" with n + m = 527
treats "named in a report with no date" as "never named".

**Evidence.** n = 173 records have a dated first mention (Jun 20, Jul 61, Aug 33, Sep 59), so m =
354. But 184 records are named in an imported report (crosswalk or a linked score row): 11 have
no date because `deriveGraph` keeps a crosswalk date only when the report has one
(`src/lib/benchmarkGraph.ts:502-508`) and `data/raw/atlas.json` `releases` gives "Inkling-Small"
and "GLM-5.3" an empty date (B0012, B0022, B0077, B0272, B0273, B0290, B0456, B0457, B0523 via
Inkling-Small; B0526 via GLM-5.3; B0415 via an undated score row). Only 343 are never named.

**Change.** Tally: "<a> catalog records named only in reports with no date (Inkling-Small,
GLM-5.3); <b> never named in an imported report" with n + a + b = 527 (173 + 11 + 343 at HEAD).
The span sentence adds "2 imported reports have no date". In `#lg-every` and the CSV, First/Last
named cells for those records read "Named in an undated report", not "—". Pin in
`tests/lineage-words.test.ts`.

### 10. Major — §3.2 chapter 03 per-year chart, A-U16-5 (SPEC 576-579, 663-664). The printed per-year counts break the spec's own disputed-year rule

**Problem.** The rule says a disputed date counts in a year only when all its candidates fall in
that year, else in a "years disagree" tally. The listed counts (sum 268) count every entry by its
`date` field's year.

**Evidence.** Of the 9 disputed entries in `data/benchmarks/families.json`, 3 have candidates in
two years: LMArena (3 May 2023 vs Dec 2024), KernelBench public track (Feb 2025 vs 3 Dec 2024 vs
14 Feb 2025), MCP Atlas (18 Dec 2025 vs 31 Jan 2026). Under the rule: 2018 3, 2019 5, 2020 3, 2021
4, 2022 4, 2023 17, 2024 62, 2025 72, 2026 95, years disagree 3.

**Change.** Replace the list with the corrected counts and name the three in the tally's words.
A-U16-5 pins them and the `dl` equivalent. Add a note under the chart: "Dates of this catalog's
families; earlier years hold only benchmarks still cited in 2026 reports. A count, not a release
rate."

### 11. Major — §3.2 chapter 03 timeline and table (SPEC 573-575, 647-650). 97 "port" dates are the benchmark's own date, not the port's

**Problem.** Rows "by node kind (family, version, track, port)" and the "Every dated entry" table
present 110 port dates as port dates.

**Evidence.** In `families.json`, 97 of the 110 dated implementations belong to
`kind: "implementation-only"` families (72 `dateKind: paper`, 25 announcement). The history notes
for these families say: "Catalogued only as an Inspect Evals port. The original benchmark
(paper/repo) is the release event to date; the port's own addition date is a separate, later event.
Neither was sourced." (`data/history/benchmark-families.json`, e.g. 3cb, agentdojo). Example:
AgentDojo "Inspect" dated 19 Jun 2024 from arXiv 2406.13352 is the paper's date.

**Change.** For implementation-only families, the entry is the family ("AgentDojo, known here
through its Inspect port") with the kind word "benchmark date (paper)" and never the word "port"
as the thing dated; the timeline row is the family row. Only the other 13 implementation dates may
be drawn as port rows, each with its date kind. A literal-phrase test covers one example.

### 12. Major — §3.2 chapter 05 and A-U16-2 (SPEC 586-589, 654-657). "Release date + date status" is undefined for 268 families

**Problem.** The family `released` field exists on 95 of 363 families. The table and CSV would
show no date for 268, while chapter 03 says only 149 families have no date.

**Evidence.** 119 families have no family-level date but have a dated version, track or port
(including the implementation-only families of finding 11).

**Change.** Define the cell: family date with status if present; else "No family date · <k> dated
parts, earliest <date> (<part>, <date kind>, <status>)"; else "Undated" in missing ink (149). CSV:
"Release date" = family date or empty, plus "Earliest dated part" and "Date status" columns, and the
header in A-U16-2 updated to match. Test: 95 / 119 / 149.

### 13. Major — §3.4 item 3 heading (SPEC 967-968); R-1. "One model on one platform each" counts 13 configurations as models

**Evidence.** The 13 not-applicable entries are all on the first-party platform and are
`skuKind` harness-config 8, base-checkpoint 3, internal-eval-config 2. So "229 on the makers' own
APIs" also includes 13 entries that are on no API.

**Change.** "252 entries — one model or configuration on one platform each: 216 API entries on the
makers' own APIs, 20 on Tinker, 3 on Vertex AI, and 13 evaluation configurations or base
checkpoints that are not API models." Computed; add to A-U13-4.

### 14. Major — §3.4 item 6 change feed (SPEC 993-996), A-U13-8. "Every status was seeded from sourced history" is false for 81 entries

**Evidence.** `data/availability/models.json` histories: 171 seeded from `history:` sources; 13
from `pricing:` (the catalog's not-applicable rows); 2 from `migrated:` (the freshness audit); 66
(44 `unchecked`, 22 `history-unverified`) have no seed entry and status unknown. The library's
seeded words (`freshness().words`, `src/lib/availability.ts:457`) have the same overreach.

**Change.** Empty state: "No change has been confirmed by the monitor yet. On 22 Oct 2026, 171
entries were seeded from sourced history and 15 from earlier UniBench notes; 66 have no status
yet." Every number computed from `origin`. Note in §3.4 item 1 that the seeded frame words are
the library's and cover all 252 rows loosely (finding 21).

### 15. Major — §3.4 cells, EvidenceLink host map and the hollow rule (SPEC 975-977, 1009-1016). The source kind ignores how the page was read

**Evidence.**
- `data/history/coverage.json` OpenAI: "Live fetch of developers.openai.com and platform.openai.com
  failed (proxy 403); every lifecycle row was taken from search-result snippets of the official
  deprecations page or from secondary sources." and "GPT-4o/GPT-4.1 API retirement (notice
  2026-10-14, shutdown 2027-01-14): ... the five affected ids and the gpt-6-luna replacement come
  from secondary sources." Those rows' first evidence URL is developers.openai.com, so the spec
  draws them filled as "provider documentation".
- www.deepseek.com (3 rows) is a news post (`/en/news/deepseek-v4-1-flash/`), not documentation.

**Change.** EvidenceLink kinds: "provider documentation", "provider announcement"
(www.deepseek.com news), "provider forum", "independent page", "No source recorded"; and a second
word for how it was read where the provider's notes say the page was not opened ("quoted from
search results; page not opened": every OpenAI row). The axis draws exact dates filled only for
provider documentation that was read; the five GPT-4o / GPT-4.1 rows are hollow with "affected ids
from secondary sources". Update the counts in A-U13-6 and the unit test.

### 16. Major — §0.3 (SPEC 46). "45 lifecycle-only ledger entries" are not all unavailable

**Evidence.** The 45 entries with note "Known from an API lifecycle notice; no release record found."
join to: retired 19 (14 models, 4 snapshots, 1 preview), deprecated 14 (13 models, 1 snapshot),
unknown 12 (10 models, 2 previews).

**Change.** "Retired models never listed before are kept as entries: 45 ledger entries come only
from lifecycle notices; 19 of them are unavailable (retired), 14 deprecated, 12 not checked."
Commit messages and the PR body must use these words.

### 17. Major — §4 U7 (SPEC 1122-1124); R-2. The dates U7 is told to name are seed, baseline and import dates

**Evidence.** `lastCheckedAt` exists on 51 rows: 36 = 2026-10-22T05:04:28Z (the local run that read
the two Anthropic sources: a local read, never the monitor, R-8), 15 = 2026-09-12 (pricing/catalog
baseline). `statusSince` = 2026-10-21 (the history import date) on 15 available rows and
2026-09-12 on 13 not-applicable rows.

**Change.** "`API STATUS :: <provider>` names a date only with its kind: 'read in a local run on
22 Oct 2026' for the 36; the baseline and import dates are never shown as a status date; a
`statusSince` equal to an import or baseline date is not printed."

### 18. Major — §4 U6 (SPEC 1110-1112); R-1. "All models [75 configs]" keeps the recorded truth slip

**Evidence.** The BRIEF lists '"All models [75]" for configurations' as a slip the commit audit
caught. `ModelWorkspace.tsx:660` labels the tab "All models" over `frontierModels.length` (75
score configurations).

**Change.** Tab "All configurations [75]" (sr "75 model configurations"); the deny-list in §6.6
already flags "models" within 3 words of 75.

### 19. Major — §0.2, §3.2, §3.3, §3.4 coverage of the three requests. Limits are stated, but no unit closes them

**Evidence.**
- Request 1: FrontierMath v3 and v4 were never checked ("v3/v4: not found in repo data; web check
  not performed (search budget exhausted)", `data/history/benchmark-families.json`); Terminal-Bench
  1.0 existence is unverified and 2.1's date is single-source.
- Request 2: 10 of 15 providers' release batches ran with no web search (finding 3); 107 of 415
  models have no confirmed date.
- Request 3: Meta and Moonshot AI have listed but disabled sources ("UNVERIFIED URL; disabled until
  the first dry run confirms it"), NVIDIA and Tencent have none, Thinking Machines Lab's own API has
  none; 18 of 20 enabled sources were never read; the workflow is not installed (`.github/` absent).

**Change.** Add to §4 a data unit (or U19 items with owners): check FrontierMath v3/v4 and
Terminal-Bench 1.0 existence and 2.1's date; re-run the ten no-search release batches; add NVIDIA
and Tencent sources and dry-run Meta and Moonshot. Until then, each view prints its open items in
one sentence, and the PR body lists them as not done. The spec must not describe any request as
"fully covered".

---

## Minor

### 20. Minor — §3.2 exact words (SPEC 603-606); R-1. Count words name sources, not dates

"9 sources disagree", "80 month only", "183 unverified (one source)" count dated entries. Use "9
dates where sources disagree", "80 dates known only to the month", "183 unverified dates (one
source)".

### 21. Minor — §3.4 item 1 and R-8 (SPEC 951-954, 102-104). The fresh/stale frame date can be a local read

`freshness()` takes the newest `lastSuccessAt` of any source (`src/lib/availability.ts:446-450`),
and a local run writes `lastSuccessAt` too (the two Anthropic sources at HEAD). Once a scheduled
run exists, "CHECKED <date>" or "Not checked since <date>" may show a local read. Say in §3.4 that
U13's frame uses `lastScheduledRunAt` for the date (or plan a U19 pin), and add a fixture with a
newer local read.

### 22. Minor — §3.3 item 2 deck (SPEC 762-763). "28 with no release date (only a paper or other date)"

The 28 are 22 paper, 4 preview, 2 other. Say "only a paper, preview or other date".

### 23. Minor — §3.2 chapter 02 order (SPEC 554-556). The stated rule does not give the stated order

"graph order: date, then check" does not produce Terminal-Bench, ARC-AGI, OSWorld, τ-bench, AA
Intelligence Index, CyberSecEval, AIME, Public Benefits Bench. The order matches: confirmed dates on
the chain (desc), then dated chain versions (desc), then label. State that rule so a test can pin
it.

### 24. Minor — §3.2 Key (SPEC 599-601) and C-7. "Dashed = sourced only" mixes an existence flag with a date status

`sourcedOnly` marks 2 drawn versions (CyberSecEval 1, SimpleQA (original)), both with confirmed
dates. Define "sourced only" as "version known only from a sourced check, no catalog record of its
own", drawn as a dashed bead outline, while its date keeps the status encoding.

### 25. Minor — §3.2 dossier (SPEC 593-594). Two missing why-words

39 single-source dates have `dateBasis: "verifier-found"`; give them "found by the checker alone,
one source". Several disputed candidates have `sourceUrl: null` (MCP Atlas 31 Jan 2026,
ScreenSpot-Pro 4 Jan 2025, Video-MME 3 Jun 2024, WorldVQA 28 Jan 2026, NoveltyBench 9 Aug 2025,
KernelBench 3 Dec 2024 and 14 Feb 2025); the tip must say "no source recorded" for that candidate.

### 26. Minor — §3.2 dossier words (SPEC 595). One unit, two words

"129 observations" includes the 14 unlinked "cells". Use one word ("score cells" or
"observations") and say the 14 are part of the 129.

### 27. Minor — §3.3 item 3 tip (SPEC 775-776). Untyped first sources

4 confirmed placements in the default rows (Grok 4.5, code-bison, code-gecko, codechat-bison: the
"corrected" dates) put the checker's source first with no `type`. The tip says "type not
recorded", never a default.

### 28. Minor — §3.4 item 5 deck (SPEC 989-992). Tinker retirements need their scope

20 of the 102 unavailable entries are Tinker rows. The notes say: "the Tinker rows are TML's own API
(Tinker) retiring third-party open-weights models. They do NOT mean the maker's API stopped serving
them." Add "<k> of them are retirements on Tinker only, not at the model's maker" (computed).

### 29. Minor — §3.4 item 2 coverage sentence (SPEC 957-960). The disabled reasons differ

`data/availability/sources.json` notes: meta-models and moonshot-platform "UNVERIFIED URL; disabled
until the first dry run confirms it"; minimax-release-notes "disabled until a reviewed adapter
exists"; the 19 history-cited ones "disabled until a human reviews it and picks an adapter". Also 8
of the 19 history-cited pages are on provider domains. Say "22 stay disabled: 2 provider pages
whose URL has not been confirmed, 1 awaiting an adapter, and 19 pages cited by the sourced history
awaiting review".

### 30. Minor — §3.4 restyle pricing (SPEC 929-941). Frame and date words for pricing

"75 MODEL CONFIGURATIONS" is the listed set; only 32 have verified rates (39 "Not verified", 4 "Not
published"). Frame: "75 MODEL CONFIGURATIONS :: 32 WITH VERIFIED RATES". Say how the 12 Sep 2026
`verifiedAt` is named ("rates verified 12 Sep 2026, pricing snapshot"), per R-2. At HEAD no
unavailable configuration has a listed rate, so the strike-through in A-U13-9 is fixture-only; say
so.

### 31. Minor — §3.2 status line (SPEC 534-536). The import date precedes the checks it holds

`data/history/benchmark-families.json` says `importedAt 2026-10-21`, yet its 120 verification
records carry `checkedOn 2026-10-22`, and `families.json` drops `checkedOn`. The status line is
true as written; the dossier must not name a check date it does not have ("checked" never
appears), and the spec should note the gap for a later data build.

### 32. Minor — §0.3 (SPEC 42) and `src/lib/availability.ts:4-5`. Present-tense monitor claims

"The API monitor runs every 6 h in GitHub Actions" and the committed comment "installed as a
GitHub workflow" contradict "Until installed, never say the scheduled monitor runs" (`.github/`
does not exist). Reword §0.3 to "is built to run every 6 h once ci/api-availability.yml is
installed", and add the comment fix to U19.

---

## Count by severity

- Blocker: 2
- Major: 17
- Minor: 13

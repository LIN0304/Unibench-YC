# Data map: Model releases timeline (view=launches)

Read-only discovery at HEAD e26b58f, 28 Oct 2026. Every count below was measured from the
committed files with Python (scratch scripts outside the repo); nothing in the repo was
changed. `build-release-ledger.py --check` is clean at HEAD.

---

## 0. Bottom line

- The ledger has **502 entries** (rows). Only **415 are models** (`unit: "model"`); the rest are
  51 previews, 18 snapshots and 18 variants. **13 configurations** (harness setups, base
  checkpoints, reduced-safeguards builds) are folded into 5 ledger models and are never
  counted. **244 announcements** sit behind the 308 confirmed model placements.
- Default view (models only, confirmed dates only): **308 models placed**, 2023-03-01 to
  2026-10-12. With "Include unverified": +22 (kept apart). Not on the axis: 10 "Sources
  disagree", 28 "No release date found" (they have a paper or other date), 47 "No date found".
  These numbers equal `ledger-index.json` `counts`, and a vitest test pins that they agree.
- Same-period comparisons are only partly honest with today's data. All 15 providers have the
  same survey window (2023-01-01 to 2026-10-21) in coverage.json, but their own gap notes say
  large stretches were **not surveyed** (DeepSeek before 2024-07-25; Mistral, MiniMax, DeepSeek
  and Moonshot after mid-September 2026; NVIDIA, Tencent, Xiaomi, Alibaba and Z.ai before 2026
  in practice). `countsBy()` only marks "Not surveyed" outside the window, so as things stand
  those gaps would be **drawn as 0**. The current period (Q4 2026, Oct 2026, 2026) is also
  **partial** (data stops 21 Oct) and `samePeriod()` does not know that. Section 8 says what
  can be shown and how.
- API availability join: every status at HEAD comes from **sourced history**, not from the docs
  monitor. The scheduled monitor has never run (`lastScheduledRunAt: null`; 2 of 42 sources
  read once, in a local run on 22 Oct). **No row has a `lastSupportedDate`** (0 of 252), so no
  "Last supported" date can be printed today. 88 retired rows do have an exact retirement date.
- The import step that made the history (`scripts/import-history.py`) can't be re-run. Its
  input folder `.cache/redesign/history` was lost with the container. Its `--check` exits 0
  with "skipped: source directory absent". `data/history/*.json` is now the only copy.

---

## 1. Files and shapes

### 1.1 `data/releases/ledger.json` (384,787 B raw, 49.8 kB gzip-9; budget 400 kB raw)

Top level (`schemaVersion: 1`):

| key | value at HEAD |
|---|---|
| `builtAt` | `"2026-10-22"`: the newest of the registry check, history import, identity-map curation and score-source retrieval days (`built_at()` L920). It is a build day, not a check day. |
| `historyImportedAt` | `"2026-10-21"`: an import day, not a check day. |
| `inputs` | 10 `{file, sha256}`: frontier/registry.json, frontier/card-curation.json, history/releases.json, history/lifecycle.json, history/coverage.json, releases/identity-map.json, scores/deepseek-v4-1.json, scores/frontier.json, scores/openai.json, scores/release-metadata.json |
| `coverage` | 15 providers → `{surveyedFrom, surveyedThrough, batch, gaps[] (each cut to 100 chars), models, confirmed, unverified, rejected, unplaced, undated}` |
| `notes` | 7 builder notes (2 "API ids not attached (curated targets)", 5 "lifecycle … names no single API id; not a model") |
| `models` | 502 rows, sorted by placement date, then provider, then name |

A model row has `id, name, provider, family, apiIds[], unit, parentId, catalog{modelCard,
scoreIdentities[]}, events[], placement` and an optional `notes` (present on 50 rows). The
file leaves some fields out to save space. `decodeLedger()` (src/lib/releases.ts L127) puts
back `notes: ""`, `source.origin: "history"` and
`announcementId = provider|placement date|first source URL`.

An event has `kind, date, precision, check, sources[], verification?`. It can also carry
`apiIds` (when one record named several models), `checkReason`, `dateBasis: "verifier-found"`,
`note`, and `labels` (only on the withheld registry date of one Mistral model). A source has
`url, title?, type? (primary|secondary), evidence? (≤180 chars), origin?
(registry|score-import; history is left out)`. `verification` has `status`, plus `checkedOn`,
`method` and `url` when they apply.

Measured:

| what | count |
|---|---|
| entries (rows) | 502: model 415 · preview 51 · snapshot 18 · variant 18 |
| entries with `parentId` | 39 (18 snapshots, 18 variants, 3 previews) |
| providers | 15: OpenAI 109 · Google 96 · Mistral AI 64 · Alibaba 49 · SpaceXAI 42 · Anthropic 36 · MiniMax 33 · Meta 21 · DeepSeek 19 · Moonshot AI 12 · Z.ai 10 · NVIDIA 5 · Tencent 2 · Thinking Machines Lab 2 · Xiaomi 2 |
| events | 518 · per entry: 0 events 54, 1 event 385, 2 events 56, 3 events 7 |
| event kinds | api-availability 164 · announcement 151 · preview 64 · ga 59 · open-weights 51 · paper 22 · other 7 (third-party platform listings) |
| event precision | day 493 · month 22 · none 3 (no quarter or year precision occurs) |
| event check | confirmed 456 · unverified 43 · rejected 17 · undated 2 |
| check × verification.status | confirmed: confirmed 431, reviewed 21 (registry), corrected 4 · unverified: unverified 28, single-source 8, none 6 (score-import dates), confirmed 1 · rejected: disputed 16, none 1 · undated: unverified 2 |
| earliest / latest event date | 2023-03-01 / 2026-10-13 |
| earliest / latest placement | 2023-03-01 / 2026-10-12 |
| placed entries | 363 (confirmed 336, unverified 27); 139 not placed |
| placing event kind (all units) | api-availability 134 · announcement 134 · ga 51 · open-weights 44 |
| first source type (all events) | primary 421 · secondary 97 · none 4 |
| Model Card link (`catalog.modelCard`) | 68 entries (59 models, 3 variants, 3 snapshots, 3 previews) |
| score identities | 75 across 62 entries; 13 of them are configurations folded into 5 models |
| API ids | 377 across 340 entries; 162 entries have none |
| families | 159 distinct; 55 entries have `family: null` |
| lifecycle-only entries (note "Known from an API lifecycle notice; no release record found.") | 45, with no events and no placement (37 models, 5 snapshots, 3 previews; MiniMax 14, OpenAI 14, Google 7, Anthropic 4, SpaceXAI 4, Mistral AI 2). This is the owner's "retired models never listed before are added". |
| verification.checkedOn present | 55 events, 2026-09-12 to 2026-10-21 |

Placement rule (`build-release-ledger.py` L796-817, matching `placementOf()` in releases.ts
L361): take the earliest **confirmed** dated event whose kind is announcement, ga,
api-availability or open-weights. If there is none, take the earliest **unverified** one.
Papers, previews (unless the reader turns previews on), "other" and rejected events never place
a model. The 21 reviewed registry days are copied exactly and count as confirmed. If a dated
history record contradicts one of them, the build stops (L709-726, `check_registry()` L1022).

### 1.2 `data/releases/ledger-index.json` (35,603 B; budget 40 kB)

`{builtAt, counts, countsAllUnits, fields, providers[15], providerSlugs[15], entries[502]}`.
Each row is an array:
`[id ("~" means "ledger:<slug>:"), name, providerIndex, apiIds (1 means "the id after ~"),
placementDate, placementCheck (1 confirmed / 0 unverified / null), modelCard (1 = same id /
0 = none / id)]`. `decodeLedgerIndex()` turns the rows back into objects (releases.ts L193).

- `counts` (unit = model only): confirmed 308 · unverified 22 · rejected 10 · unplaced 28 ·
  undated 47 (= 415).
- `countsAllUnits`: confirmed 336 · unverified 27 · rejected 10 · unplaced 73 · undated 56
  (= 502).
- Its only reader today: the Overview hero (`src/components/overview/Hero.tsx` L59-87). It loads
  the index with a dynamic import and prints `ledger :: 308 confirmed releases · 22 unverified`.
  Note that `entries` here means rows, not models.

### 1.3 `data/history/*` (written by import-history.py, importedAt 2026-10-21)

- `releases.json` (593 kB): `{schemaVersion, importedAt, releases[427]}`. Each record has 23
  fields: `batch, ref, provider, model, family, apiIds, kind, date, precision, check,
  checkReason, dateBasis, sourceUrl, sourceTitle, sourceType, evidence (≤300), platform,
  useAsRelease, inUniBench, uniBenchIds, verification{status,url,checkedOn,method,note}, notes,
  extra`. Counts: check confirmed 380 · unverified 33 · rejected 13 · undated 1. Kinds:
  api-availability 142 · announcement 107 · ga 54 · preview 53 · open-weights 49 · paper 22.
  Precision: day 410 · month 16 · none 1. Platform: first-party-api 420 · third-party Qwen AI
  platform 5 · vertex 2. Dates run 2023-03-01 to 2026-10-13. There are 8 batches, from
  `releases-google` (95) down to `releases-nvidia-tencent-xiaomi-tml` (8). A source provider
  "xAI" is already folded into SpaceXAI here.
- `lifecycle.json` (323 kB): `{schemaVersion, importedAt, lifecycle[201]}`. Each record has 26
  fields: `provider, modelMaker, apiId, model, providerState, deprecationDate, retirementDate,
  retirementDateKind (exact 136 / not-before 29 / none 29 / tba 6 / third-party-platform 1),
  retirementNotBefore, replacement, routesTo, conflict, platform (first-party-api 177 / tinker 21
  / vertex 3), platformScope, check (confirmed 179 / unverified 21 / rejected 1), source*,
  evidence, verification, notes, extra`. Retirement dates run 2024-01-04 to 2027-02-26;
  deprecation dates 2023-06-13 to 2026-10-19. **No last-supported field exists.** The ledger
  uses lifecycle rows only to create lifecycle-only identities (first-party rows with an API id;
  see L728-787). Availability statuses come to the page through `data/availability`.
- `coverage.json`: `{schemaVersion, importedAt, surveyFrom: "2023-01-01", providers{15}}`. Each
  provider has `{surveyedFrom: "2023-01-01", surveyedThrough: "2026-10-21", batch, gaps[]}`, and
  the window is the same for all 15. The full gap sentences are here; the ledger keeps only the
  first 100 characters of each. A narrowing hook exists: `data/history/coverage.overrides.json`
  is read by import-history.py L1223-1225 (`apply_overrides()` L1128; it can only narrow a
  window). The file does not exist, and the importer can't run now.
- `manifest.json`: counts (releases 380/33/13/1, lifecycle 179/21/1/0), dropped rows, unknown
  values. Its `inputs` list is empty.

### 1.4 `data/availability/*` (written by backend/availability.py and scripts/check-api-availability.py)

- `status.json` (45.9 kB; budget 60 kB) is imported statically by `src/lib/availability.ts`,
  which is already in the entry bundle through `src/lib/journalFigures.ts`. It has
  `builtAt 2026-10-22T05:04:28Z`, `seededAt 2026-10-22T05:04:17Z`, `platformScopes` (Anthropic
  only), 21 `columns`, 5 `tables` and **252 rows**. `expandStatus()` (availability.ts L128) turns
  a row into `AvailabilityRow`.
  - platform: first-party-api 229 · tinker 20 · vertex 3. There are 225 distinct model ids
    (156 `ledger:*` ids, all present in the ledger; 75 catalog ids; 21 rows with none).
  - status: retired 102 · unknown 66 · deprecated 46 · available 25 · not-applicable 13 ·
    **unlisted 0**.
  - origin: history-confirmed 171 · unchecked 44 · history-unverified 22 · catalog 13 ·
    migrated-apiLifecycle 2. **No row has origin "monitor".**
  - retirementDateKind by status: retired exact 88 / not-before 13 / none 1 · deprecated exact
    32 / none 11 / tba 3 · available not-before 16 / none 6 / tba 3.
  - **lastSupportedDate: 0 rows.** It is set only when a docs sentence next to the id says
    "last supported/available/day of support" (`last_supported()` backend/availability.py L297,
    phrase L54). `journalFigures.ts` L482-486 states that it is never inferred from a retirement
    date.
  - statusSince 165 rows · lastCheckedAt 51 rows (36 on 2026-10-22, 15 on 2026-09-12) ·
    conflict 2 rows.
  - skuKind: api 238 · harness-config 8 · base-checkpoint 3 · internal-eval-config 2 ·
    restricted 1.
- `checks.json`: 42 sources, **20 enabled** (11 providers: Alibaba, Anthropic, DeepSeek,
  Google, MiniMax, Mistral AI, OpenAI, SpaceXAI, Thinking Machines Lab, Xiaomi, Z.ai; none for
  Meta, Moonshot AI, NVIDIA or Tencent). Status: pending 40, ok 2 (both Anthropic, 2026-10-22).
  `lastRun` is `{id: "local-baseline-20261022", kind: "local"}` and **`lastScheduledRunAt` is
  null**, so `freshness()` (L444) returns state "seeded" with "the scheduled monitor has not run
  yet".
- `models.json` (240.5 kB; budget 300 kB) holds the evidence, snippets, per-row history and
  `unverifiedClaim`. It loads only through `loadAvailabilityDetail()` (L642), in the
  `availability-detail` chunk.
- `history.jsonl` is never imported. `identities.json` and `sources.json` are inputs for the
  monitor.

---

## 2. Build pipeline and checks

```
.cache/redesign/history/*  (research batches; LOST 23 Oct)
   └─ scripts/import-history.py (1,304 lines; --write | --check; skips --check when the source is absent)
        → data/history/{releases,lifecycle,benchmark-families,coverage,manifest}.json
data/frontier/registry.json (26 entries, 21 dated, verifiedAt 2026-09-19)
data/frontier/card-curation.json (lineage: dated-snapshot-of / preview-of / variant-of;
     base-checkpoint-of / reduced-safeguards-configuration-of are configurations)
data/scores/*.json (via scripts/score_merge.py merged_scores)
data/releases/identity-map.json (curatedOn 2026-10-22: catalogApiIds 42, names 10,
     thirdPartyRecords 1, units 5, registryConflicts 1)
   └─ scripts/build-release-ledger.py (1,059 lines; stdlib; --write | --check)
        → data/releases/ledger.json + ledger-index.json
```

- npm scripts (package.json L16-18): `data:history`, `data:ledger`. `check:data` runs
  `scripts/run-checks.mjs`, which runs `import-history.py --check` (a no-op now),
  `build-release-ledger.py --check`, `build-benchmark-families.py --check` and
  `check-api-availability.py --check`.
- Builder stages in `build()` L478, in order: configurations fold away (L489) → registry
  releases (L518) → score identities (L561) → history releases (L598) → history vs registry
  (L709) → lifecycle-only identities (L728) → unit overrides from identity-map (L789) →
  placement (L796) → coverage tally (L819). Then come `date_state()` L854 (DATE_STATES L851),
  `prune()` L864, `index_of()` L931 and `generate()` L1003.
- Things the builder refuses (each raises `LedgerError`, so nothing is written): a duplicate
  id, a non-canonical provider (`scripts/providers.py` `CANONICAL_PROVIDERS` L22, `ALIASES`
  L43), a dated event without a source URL, a configuration that became a model, and a changed
  registry date.
- **Availability is not joined in the builder** (docstring L19-21). The page joins it at runtime
  by API id, so a commit from the monitor never rebuilds the ledger.
- Consequence of the loss: `data/history/*.json` can only be changed by hand-editing the
  generated files. CI would not notice, because the importer check is skipped. The ledger can
  still be rebuilt from those files. A coverage narrowing needs one of two things: either
  build-release-ledger.py learns to read an overrides file itself, or coverage.json is edited
  directly. Both are code or data changes for a unit to decide.

---

## 3. `src/lib` modules the view can use

### `src/lib/releases.ts` (966 lines; already written, tested, and does not import availability)

Loading: `loadLedger()` L149 (a dynamic import, which puts ledger.json in the `release-ledger`
chunk) · `decodeLedger()` L127 · `loadLedgerIndex()` L231 · `decodeLedgerIndex()` L193.
Periods: `periodKey(date, precision, period)` L260 (returns null when the date's precision is
coarser than the period) · `periodLabel` L277 · `periodBounds` L292 · `shiftPeriod` L310 ·
`sameTimeLastYear` L323 · `periodRange` L329 (capped at 1,200 keys).
Counting (`CountOptions` L341: `unit "models"|"announcements"`, `previews`, `snapshots`,
`unverified`, `providers`):
- `placementOf` L361 · `unplacedEvent` L383 · `dateStateOf` L397 · `countedReleases` L431
  (models, or announcements that group co-announcements once).
- `surveyed(coverage, start, end)` L469 returns true when the windows **overlap**, so a period
  only partly inside the window still counts.
- `countsBy(ledger, {period, from="2023-01-01", through=ledger.builtAt, ...})` L506 returns
  `{periods, providers, cells[provider][period] = {state:"counted", confirmed, unverified} |
  {state:"not-surveyed"}, totals[period] = {confirmed, unverified, notSurveyed[]}, coarser,
  rejected, unplaced, undated}`.
- `countWords` L566 ("3" or "3 verified + 2 unverified" or "Not surveyed").
- `samePeriod(ledger, key, {against: "previous"|"last-year"})` L607 returns per-provider
  `{current, previous, difference|null, words}`. `differenceWords` L588 gives "+2 vs Q2 2025",
  "No change vs …" or "Not surveyed in …". It returns **no total row** and has **no idea of a
  partial period**.
- `cumulative` L693 and `cumulativeTotal` L711 draw step lines that start at each provider's
  surveyedFrom. Undated, rejected and unplaced models become tallies after the end, never a
  jump. `surveyedLater[]` names providers whose survey starts later.
- `cadence` L753 gives days between consecutive confirmed day-precision placements per provider,
  one mark per gap and no average.
- `providersWithoutConfirmedDates` L786 · `datedCount` L794 ("308 of 415 have a confirmed
  release date").
Table and CSV: `releaseRows` L891 (confirmed newest first, then unverified, rejected, unplaced,
undated) · `checkWords` L839 (e.g. "Confirmed: reviewed release day in the UniBench registry",
"Unverified: one source, no independent check yet", "Sources disagree", "No release date
found; paper published 24 Aug 2023", "No date found") · `formatDate` L868 · `releasesCsv` L931
(file name `unibench-model-releases.csv`; columns Provider, Model, API IDs, Unit, Release date,
Precision, Date kind, Check, Sources, Model Card; cells are guarded against spreadsheet
formulas) · `modelById` L964 (the comment mentions an `rlRelease=<id>` deep link that does not
exist yet).
Rules written in the header comment (L10-21): a model counts once; unverified dates only when
the reader asks, and kept apart; outside the survey reads "Not surveyed", never 0; no shares or
averages (tests ban those export names); rejected dates never count.

### `src/lib/availability.ts` (673 lines; eager)

`availabilityRows()` L189 · `availabilityFor(id, platform)` L198 (by model id, row key or
case-folded API id) · **`lifecycleForLedger(apiIds)` L208** (the join the ledger was designed
for) · `isUnavailable(row)` L221 (true only for retired or unlisted) · `availabilityWords(row,
today, opts)` L356 (headline Available / Deprecated / Unavailable / Not checked / Not an API
model; label "Unavailable · retired 20 Apr 2026"; qualifier "Last supported …" only when
`lastSupportedDate` is set) · `countdownToday()` L271 · `staleFor()` L294 · `freshness()` L444 ·
`providerSummary()` L558 (counts per provider; these count **entries**, not models) ·
`loadAvailabilityDetail()` L642 · `unverifiedNote()` L653. Components:
`src/components/availability/AvailabilityTag.tsx` (12px glyph plus words, with a `dense` mode)
and `AvailabilityPill.tsx`. **Neither is imported anywhere at HEAD**, because their consumers
were lost.

### Other

- Provider inks: `providerColor()` in `src/lib/modelScores.ts` L157-181 covers all 15 ledger
  providers (Tencent `#6aa5e0`). Rule 4 in docs/COSMIC.md: anything coloured by provider must
  also print the provider's name.
- Motion: `useScrollReveal(root, key)` (src/lib/motion.ts L432), `useCountUp` L249,
  `useReducedMotion` L123, `REPLAY_STEP_MS` L170. The cosmic kit (`src/cosmic/index.ts`)
  provides FrameLine, TraceRow, LcdMeter, PixelNumeral, SectionRail, CoverageStrip,
  EmptyPanel/LoadingPanel, asciiMeter/meterWords and useMotionFrame.

---

## 4. Current stub and App wiring

- `src/components/launches/ModelReleasesView.tsx` (51 lines) is the U0 stub. It takes the props
  `{onNavigate: (view: "frontier") => void}`, listens for the window event `unibench:export`
  with detail `"launches"` and then sets the status text "Nothing to export yet: the release
  ledger arrives with this view.". It renders a panel with the heading **"Arriving in this
  build"** and an "Open Frontier lab" button. It reads no data.
- `src/App.tsx`:
  - L143-150: `ModelReleasesView = lazy(() => import("./components/launches/ModelReleasesView"))`.
  - L169 View union · L177 rail entry `{id: "launches", label: "Model releases", icon:
    CalendarRange}` · L198 Discover group (after Frontier lab, before Observatory) · L246
    `instrumentViews` (no ontology sidebar).
  - L346-349 page subtitle: "Every sourced model release since 2023, by provider, with its
    source, whether the date has been independently checked, and whether the model is still on
    the API." **Truth risk:** the clause "whether … still on the API" states something the
    monitor has never checked. 290 of 502 entries have no first-party availability row, and
    every status that does exist comes from sourced history.
  - L358-366 `viewSources.launches = "data/frontier/registry.json"`. It drives the trace row; the
    comment there says it must change to `data/releases/ledger.json` when the real view lands.
  - L1099-1114 status pill: "Registry updated" plus `releaseRegistry.verifiedAt` (19 Sep 2026)
    for both frontier and launches. With the ledger, the honest day is the history import (21
    Oct) or the ledger build (22 Oct), each labelled as what it is. Neither is a check day.
  - L1678-1704 header actions: **"Export ledger (CSV)"** dispatches
    `CustomEvent("unibench:export", {detail: "launches"})`. **"API availability"** calls
    `openDestination({view: "live", label: "Fetch & pricing", params: {liveTab:
    "availability"}})` (L775). At HEAD, `LiveSources.tsx` has `type Tab = "sources" | "pricing"`
    (L480). An unknown `liveTab` falls back to "pricing", and the effect at L571-587 rewrites the
    URL to `liveTab=pricing`. The availability tab is U13's job and was lost.
  - L2410-2427: one `<Suspense>` for lineage and launches, with the fallback `<p
    class="cs-loading" role="status">` "Loading Model releases".
- Other links into the view: Overview "Explore further" shortcut (`Overview.tsx` L281-285,
  "Every sourced release since 2023, by provider and date"); Journal roundup button
  (`Journal.tsx` L519-533, a real `href="/dashboard?view=launches"`).
- Bundling (`vite.config.ts` L35-56, `onlyExplicitManualChunks`): `src/components/launches/*`
  goes to chunk **launches** (budget 60 kB gz). ledger.json goes to its own chunk
  **release-ledger**, which has no JS budget but a 400 kB raw data budget. ledger-index.json goes
  to **release-index**. models.json goes to **availability-detail**. Any new
  `src/lib/launches*.ts` would **not** go to the launches chunk unless the manualChunks rule is
  extended, the way lineage includes `lineageLayout.ts`.
- CSS: `src/cosmic/pages/launches.css` (6 lines, comment only) is **imported eagerly by
  `src/main.tsx` L50**, so every rule there counts against the every-page CSS budget (745.2 of
  745.7 kB used at HEAD). The view's own sheet should be imported from the launches chunk, which
  has its own lazy CSS cap of 20 kB (`check-budgets.mjs` L66-69, measured at L123-129). The
  cosmic CSS line budget is 2,400, and 1,714 lines are used.

---

## 5. What the tests pin

Unit (vitest):
- `tests/releases.test.ts` (418 lines, fixture `tests/fixtures/ledger.fixture.json` with 10
  models, coverage for Anthropic and OpenAI). Its groups: periodKey · placement and counted
  units (papers never place; previews only with the toggle; co-announcements once) · countsBy
  (unverified apart; Not surveyed never 0; month precision never in a finer bin; snapshots only
  with their toggle) · samePeriod (signed differences, never shares; same period a year earlier
  only inside the survey) · cumulative (starts at surveyedFrom; no jump for undated) · cadence
  (confirmed, day precision only) · words, tables and the index · **truth rules**: no export
  name may match `mean|median|average|avg|percent|share|ratio`; releases.ts must not import
  availability; the committed ledger and index agree state by state (`counts` equals the default
  `countedReleases`, and `countsAllUnits` equals all entries); no two default rows read the same;
  a corrected date's first source is the checker's URL; API ids are real ids, each owned by one
  model.
- `tests/availability.test.ts` covers the words, countdowns and freshness.

Python (`npm run test:python`): `tests/test_release_ledger.py` (538 lines, 40 tests). They pin:
registry dates survive exactly; the Mistral Medium 3.5 rejected registry event (3 labels, never
placed); configurations never become models and are all folded in; 68 Model Cards ("75 score
identities + 6 registry-only - 13 configurations"); the GPT-5.6 tiers are one announcement;
papers and third-party listings never place; confirmed beats unverified; Claude 3 Haiku is
ledger-only; every placed date has a URL; lifecycle-only identities become unplaced/undated
models; sizes (ledger ≤ 400,000 B, index ≤ 40,000 B, families.json ≤ 180,000 B,
record-families ≤ 25,000 B); `--check` is clean.

End-to-end specs that touch launches (all written against the stub):
- `tests/e2e/cosmic-foundation.spec.ts`. L10-29 `VIEWS` includes `launches`, and L71 checks
  every view for the warm ground (rgb(14,8,4)), Plex Mono 400/700 and Inter, and no rounded
  `.panel, .button, input, select, textarea`. L108-161 checks title "Model releases — UniBench",
  crumb "Discover", rail order, and **expects h2 "Arriving in this build"** (this assertion goes
  away when the real view replaces the stub; replace it with the real view's heading, don't
  weaken it). L163-207 checks that "Export ledger (CSV)" dispatches detail `"launches"`, and that
  "API availability" lands on `view=live` with h1 "Fetch & pricing" (the comment says U13 pins
  `liveTab=availability`).
- `tests/e2e/overview.spec.ts` L561-572: Overview "Explore further" opens Model releases (h1
  text).
- `tests/e2e/cosmic-shell.spec.ts` L456-485: at 320px, `launches` has no sideways scroll, the
  trace ends in an ellipsis inside its column, and the ticker is hidden.
- Not covered: `page-header.spec.ts` (its view list leaves out lineage and launches) and
  `shell-navigation.spec.ts` (its destinations leave out launches). The smoke set (BRIEF) still
  runs cosmic-foundation-style checks. Shared audits are in `tests/e2e/helpers/audit.ts`
  (`amberScan`, `chromeOnDataScan`, `cursorShape`, `contrastOf`, `textFloor`, `targets`,
  `focusAudit`, `reducedMotionPass`, `sampleFrames`). Don't weaken them.

---

## 6. Measured timeline numbers (default view: unit = model, confirmed only)

Per year: **2023 25 · 2024 52 · 2025 106 · 2026 125** (2026 runs only to 21 Oct). The
unverified count, kept apart, is 2024 5 · 2025 7 · 2026 10. With all units (snapshots, variants,
previews unplaced) the confirmed counts are 30 / 58 / 113 / 135. With previews on, every unit
together places 385 confirmed and 27 unverified.

Per quarter (confirmed): 2023 Q1 5 · Q2 4 · Q3 6 · Q4 10 · 2024 Q1 10 · Q2 12 · Q3 13 · Q4 17 ·
2025 Q1 17 · Q2 27 · Q3 32 · Q4 30 · 2026 Q1 20 · Q2 35 · Q3 65 · **Q4 5 (partial, 1-21 Oct)**.
Unverified: 2024 Q2 3 · Q4 2 · 2025 Q1 1 · Q2 2 · Q3 1 · Q4 3 · 2026 Q2 3 · Q3 7.

Per month: 41 months have at least one confirmed placement. The busiest are Jul 2026 (27), Sep
2026 (23) and Dec 2025 (16). The busiest days have 4 each: 2024-04-09, 2025-12-02, 2026-05-07,
2026-07-09. 19 default placements have month precision (for example 2023-09, 2023-12 ×2,
2025-03 ×3, 2025-04 ×2, and 2026-03 to 2026-08 for GLM, GPT-Realtime-2.1 and others). They
count in month, quarter and year bins but cannot sit on a day axis, so `periodKey` excludes them
from any bin finer than a month.

By provider (confirmed per year; first and last confirmed placement):

| provider | 2023 | 2024 | 2025 | 2026 | first | last | default states (conf/unv/rej/unplaced/undated) |
|---|---|---|---|---|---|---|---|
| Alibaba | – | – | – | 13 | 2026-05-21 | 2026-09-18 | 13/9/3/16/3 |
| Anthropic | 5 | 5 | 7 | 13 | 2023-03-14 | 2026-10-07 | 30/0/1/1/4 |
| DeepSeek | – | 3 | 7 | 2 | 2024-09-05 | 2026-09-10 | 12/0/0/0/1 |
| Google | 8 | 13 | 18 | 17 | 2023-05-10 | 2026-10-06 | 56/2/1/1/4 |
| Meta | 2 | 4 | 1 | 10 | 2023-07-18 | 2026-10-12 | 17/1/0/0/0 |
| MiniMax | – | – | – | 6 | 2026-02-12 | 2026-08-13 | 6/6/1/0/16 (its 2024-25 placements are all unverified) |
| Mistral AI | 4 | 15 | 30 | 12 | 2023-09-27 | 2026-08-04 | 61/0/0/0/2 |
| Moonshot AI | – | – | 4 | 3 | 2025-04-10 | 2026-07-16 | 7/1/1/2/0 |
| NVIDIA | – | – | – | 4 | 2026-06-04 | 2026-08-11 | 4/0/0/0/1 |
| OpenAI | 5 | 8 | 32 | 24 | 2023-03-01 | 2026-10-07 | 69/0/0/0/10 |
| SpaceXAI | 1 | 4 | 7 | 13 | 2023-11-03 | 2026-09-21 | 25/3/3/2/4 |
| Tencent | – | – | – | 2 | 2026-07-06 | 2026-08-28 | 2/0/0/0/0 |
| Thinking Machines Lab | – | – | – | 1 | 2026-07-30 | 2026-07-30 | 1/0/0/0/1 |
| Xiaomi | – | – | – | – | none | none | 0/0/0/1/1 |
| Z.ai | – | – | – | 5 | 2026-03 (month) | 2026-08 (month) | 5/0/0/5/0 |

A dash here means there is no confirmed placement. Section 8 explains why that is **not** the
same as zero.

Other facts for the timeline:
- Placing kinds among the 308: api-availability 110 · announcement 109 · ga 47 · open-weights
  42. Verification of those placements: confirmed 285 · reviewed (registry) 19 · corrected 4.
  The first source is primary for 248, **secondary for 56** (OpenAI 32, Google 10, Meta 8,
  SpaceXAI 6) and missing for 4. "Confirmed" means an independent second check agreed. It does
  not mean the source was primary.
- The 22 unverified placements: "not independently checked" 16, "date found by the verifier
  alone; no independent check" 6.
- The 10 rejected ("Sources disagree") models include well-known ones (one Claude 3.5 model, one
  Qwen3.8 model). The table must show them with that wording, never with a date.
- 59 entries have more than one dated kind (for example an announcement and later API
  availability). Only the placement counts. The other events are context for the inspector,
  never a second count.
- Comparing the same span of year: confirmed placements Jan-Sep 2025 = 76, Jan-Sep 2026 = 120;
  1 Jan-21 Oct 2025 = 80, 1 Jan-21 Oct 2026 = 125. For the five providers whose gap notes give no
  missing window (Anthropic, Google, Meta, OpenAI, SpaceXAI), Jan-Sep is 46 vs 72, and per year
  it is 21 / 34 / 65 / 77.

---

## 7. Units: what each number counts

| word to print | what it counts | source |
|---|---|---|
| **models** | ledger rows with `unit: "model"` (415). This is the view's default and what Hero and the index `counts` mean by "confirmed releases". | ledger |
| **entries** (or "rows") | all 502 ledger rows (models + previews + snapshots + variants). The index field `entries` has 502. **Never call 502 "models".** | ledger, index |
| previews / snapshots / variants | 51 / 18 / 18. They count only when their toggle is on. | ledger `unit` |
| **announcements** | distinct (provider, placement date, first source URL). 244 among the 308 confirmed models. | `countedReleases({unit:"announcements"})` |
| **configurations** | 13 score identities (harness setups, base checkpoints, reduced-safeguards builds) folded into 5 models. **Never counted and never called models.** "75" is score identities, not models. | `catalog.scoreIdentities` |
| availability **entries** | 252 status rows (one model on one platform). 229 are first-party. 225 distinct model ids. Never call them models. | status.json |
| Model Cards | 68 entries link to a card. **434 of 502 do not**, so the view can't say "opens in Model Card" for every row. | `catalog.modelCard` |

---

## 8. What a release timeline with same-period comparisons can truthfully show

**It can show:**
1. Every entry in a table or list (the accessible equivalent of the timeline), with name,
   provider, unit, the placement date at its own precision ("12 Oct 2026", "Mar 2026"), the date
   kind (announcement / GA / API availability / open weights), check words from `checkWords()`,
   and source links. Rows without a date are listed last with the reason: "Sources disagree"
   (10), "No release date found; <paper/preview/listing> <date>" (28), "No date found" (47), for
   the default unit.
2. Counts per period and provider, in **models**, confirmed only by default. Unverified counts
   are optional and always shown apart ("3 verified + 2 unverified"). Snapshots, variants and
   previews are included only by toggle, and the unit word changes to "entries" when they are.
3. Same-period comparisons as **signed count differences** only ("+33 vs Q3 2025"). No
   percentages, shares or averages; a test bans those export names. They are valid only for
   providers whose window really covers both periods (see 4), and both periods must be complete.
4. Step-cumulative lines per provider from their survey start, with undated, rejected and
   unplaced models as tallies after the end. Cadence gaps per provider count only confirmed
   day-precision placements.
5. API availability per row through `lifecycleForLedger(model.apiIds)`. That gives 188 entries
   with at least one first-party row: retired 75, deprecated 46, unknown 44, available 23. If
   `availabilityFor(model.id)` and the Model Card id are also tried, it gives 212 entries:
   retired 76, deprecated 46, unknown 66, available 24. For the default unit, retired is 48. Of
   the 75 retired entries, 64 have an exact retirement date that can be printed as "retired
   <date>". **None has a last-supported date**, so "Last supported" must not appear until the
   monitor reads one. Every status comes from sourced history (`origin: history-confirmed`), so
   the honest frame is "API status from sourced history, seeded 22 Oct 2026; the scheduled
   monitor has not run yet" (`freshness()`). Never write "now", "currently" or "no longer
   served". 290 entries resolve to no row and must read "Not checked", never "Available".

**Hazards in today's data, and how to handle them:**
- **Not-surveyed stretches would be drawn as 0.** coverage.json gives every provider 2023-01-01
  to 2026-10-21, so `countsBy()` marks every cell as counted. The gap notes in the same file say
  otherwise:
  - DeepSeek: "before 2024-07-25 is missing" and "2026-09-13 to 2026-10-21 is missing".
  - Moonshot AI: newest source 2026-09-12.
  - Mistral AI and MiniMax: "newest source is the 2026-09-12 snapshot … 2026-09-13 to
    2026-10-21 is missing". MiniMax pre-2026 history is undated or unverified.
  - NVIDIA: "all pre-2026 Nemotron releases" not covered.
  - Tencent and Xiaomi: largely not covered (Xiaomi has no maker release date at all).
  - Alibaba and Z.ai: most Qwen and GLM releases before 2026 are "Not dated (need search)", and
    Qwen AI platform dates begin 2026-05-15.
  - Thinking Machines Lab and the three providers above it rest on pages retrieved 12/20 Sep.

  For example, "Alibaba Q3 2026 vs Q3 2025" would print "+11", but Alibaba's 2025 was never dated.
  Before same-period figures ship, the windows must be narrowed with a sourced reason: either an
  overrides file the ledger builder reads (import-history can't run) or a reviewed edit to
  coverage.json. Otherwise the view must mark those providers and periods "Not surveyed" or
  "Partly surveyed" and leave them out of totals. A total row must list the providers left out
  (`totals[period].notSurveyed`). Only five providers (Anthropic, Google, Meta, OpenAI, SpaceXAI)
  have no stated missing window. Their gaps are undated individual models, which the
  "No date found" tally already covers.
- **The current period is partial.** The data ends 21 Oct 2026 (ledger built 22 Oct; today is 28
  Oct). Q4 2026 has 5 confirmed placements against 30 in Q4 2025, so a naive comparison prints
  "−25". `samePeriod()` and `surveyed()` treat any overlap as surveyed. Either compare only
  complete periods or compare equal spans ("1 Jan-21 Oct 2026: 125 vs 1 Jan-21 Oct 2025: 80"),
  and label the period "through 21 Oct 2026". A bin with month-precision dates has to stop at a
  month boundary (Jan-Sep: 120 vs 76).
- **Survey start is not a release history start.** Nothing before 2023-01-01 was surveyed; the
  earliest date is 2023-03-01. Say "since 2023", never "every model ever".
- **Same-day ties and co-announcements.** 244 announcements behind 308 models. If a chart's
  marks are announcements, label it in announcements.
- **Month precision.** 19 default placements have no day. Draw them as a band across the month
  or as a separate "month only" mark. Never place them at the 1st or the 15th.
- **Dates and labels.** The ledger build day (22 Oct) and the history import day (21 Oct) are
  build and import days, not check days. verification `checkedOn` exists on only 55 events
  (12 Sep-21 Oct 2026). The registry `verifiedAt` (19 Sep 2026) applies only to the 21 registry
  days.
- **Provider colour.** Use `providerColor()` and always print the name (COSMIC rule 4).
  Missing periods use a distinct "not surveyed" treatment (`MISSING #928474` in
  src/lib/inks.ts L19), never an empty bar at height 0.

---

## 9. Open items for U17 (and their neighbours)

1. Narrow the per-provider survey windows with sourced reasons (section 8), or render
   partly-surveyed cells. Decide who owns `coverage.overrides.json` now that import-history
   can't run.
2. Add partial-period handling. It belongs in the view's own lib, or as a releases.ts helper
   with tests.
3. Change `viewSources.launches` to `data/releases/ledger.json` and change the status-pill
   wording and day (App.tsx L366, L1099-1114). Reword the subtitle (L346-349) so it doesn't
   claim live API status.
4. Replace the stub assertion in cosmic-foundation.spec.ts L122-125 (h2 "Arriving in this
   build", checked for both lineage and launches) with the real view's heading. The launches
   export check (L186-198) only confirms that the event fires, so add a real CSV download check
   (`unibench-model-releases.csv`). The "Nothing to export yet" assertion (L179-182) is for
   lineage only.
5. The "API availability" destination (`liveTab=availability`) needs U13's tab. Until then it
   opens the pricing tab.
6. Put the view's CSS in the launches chunk (20 kB lazy cap). Keep `src/cosmic/pages/launches.css`
   (eager) empty. Add any `src/lib/launches*.ts` to the launches manualChunks rule, or accept
   that it lands in a shared chunk.
7. Keep the first screen cheap. The ledger chunk is 49.8 kB gzip and is parsed on visit, so
   derive per-period counts once and hand the table and header text over before the chart and
   the motion.

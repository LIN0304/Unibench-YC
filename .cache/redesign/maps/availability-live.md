# Map: Fetch & pricing (view=live) and the API availability tab

Read-only discovery at HEAD e26b58f, 28 Oct 2026. Every count below was measured from the files
at that commit. Line numbers are HEAD's.

## 0. The short version (what the tab may say)

| Fact | True value at HEAD | Say it as | Never say |
|---|---|---|---|
| Availability rows | 252 rows in status.json (229 on makers' own APIs, 20 Tinker, 3 Vertex AI) | "252 entries" / "229 entries on the makers' own APIs" | "252 models" (rows are API ids and configurations; 6 ledger models own 2 rows each; 21 rows have no model id at all) |
| Statuses (all 252) | 25 available, 46 deprecated, 102 retired, 0 unlisted, 66 unknown, 13 not-applicable | "Unavailable" = retired + unlisted = 102 entries | "no longer served" in the present tense: none of these statuses was set by the scheduled monitor |
| Where statuses came from (`origin`) | 171 history-confirmed, 22 history-unverified, 44 unchecked, 13 catalog, 2 migrated-apiLifecycle, **0 monitor** | "from sourced release history, seeded 22 Oct 2026" | "checked by the monitor", "as of today", "now" |
| Monitor runs | one local baseline run (`checks.json` lastRun `local-baseline-20261022`, kind `local`, 22 Oct 2026 05:04:28 UTC); `lastScheduledRunAt` = null | "The scheduled monitor has not run yet" (that is what `freshness()` already returns) | "checked every 6 hours", "monitored", "the monitor runs" |
| Monitor installed? | **No.** `.github/` does not exist; the workflow is only `ci/api-availability.yml` | "The monitor workflow is written but not installed" | anything implying a schedule is live |
| Sources | 42 listed in sources.json, **20 enabled**, 22 disabled | "20 of 42 listed sources are enabled" | "42 docs sources", "API docs sources" for the whole list |
| Disabled sources | 3 provider pages from the source table (MiniMax release notes, Meta models, Moonshot platform) + 19 pages cited by the sourced history | "pages cited by the history" | "provider docs" for the 19: 11 are independent sites (news, blogs, gateways, a GitHub issue), 2 are OpenAI community-forum threads, 6 are provider-owned pages |
| Providers | 15 providers have rows; 13 have listed sources; 11 have an enabled source; Meta and Moonshot AI have only disabled ones; NVIDIA and Tencent have none | "11 of the 15 providers have an enabled source" | a tile that implies NVIDIA/Tencent/Meta/Moonshot are watched |
| Sources that ever succeeded | 2 (both Anthropic, in the local run); 18 enabled sources are `pending` (never fetched) | "2 of 20 enabled sources have been read once, locally" | "healthy", "0 failing" as if checked |
| Last checked | `lastCheckedAt` set on 51 rows: 36 Anthropic rows = the local run; 13 not-applicable rows = the pricing review date 12 Sep 2026; 2 migrated rows = 12 Sep 2026 retained page | show a check date only for the 36, labelled as a local read | treat 12 Sep 2026 or the seed time as a docs check |
| Last-supported dates | 0 rows have `lastSupportedDate` | nothing (the line simply never appears) | an inferred date from a retirement date |
| Recent changes | `models.json.recentChanges` = [] ; history.jsonl = 186 seed lines, 0 monitor lines; discovered.json = [] | "No change has been confirmed by the monitor yet" | an empty feed drawn as "0 changes this week" |
| Pricing | 75 configurations; 32 verified, 39 unavailable, 4 not-published; all verified 12 Sep 2026 | "75 model configurations" | "75 models"; the 12 Sep date as a snapshot or check date of today |

## 1. Files and sizes

| File | Lines / bytes | Notes |
|---|---|---|
| src/components/live/LiveSources.tsx | 1826 lines | the whole view; one exported component `LiveSources` (l.483) |
| src/components/live/RateLadder.tsx | 401 lines | `RateLadder` (l.129) |
| src/components/live/SourceHealth.tsx | 150 lines | `STATE_WORDS` (l.9), `AsOf` (l.22), `SourceHealth` (l.70) |
| src/components/live/live.css | 1891 lines, 44,399 B | legacy + upgrade layers; no light-theme rules |
| src/cosmic/pages/live.css | 6 lines, 328 B | empty header only; owner U13; **imported eagerly** in src/main.tsx:46 |
| src/lib/liveSources.ts | 622 lines | pricing/source helpers; knows nothing about availability |
| src/lib/availability.ts | 673 lines | all availability words and readers (owned by U4, committed) |
| src/components/availability/AvailabilityTag.tsx | 90 lines | the 12px state tag |
| src/components/availability/AvailabilityPill.tsx | 81 lines | tag + date line + platform note |
| src/components/availability/availability.css | 227 lines, 6,768 B | header says "Owned by U4; frozen after wave 1" |
| backend/availability.py | 1180 lines | adapters, two-observation rule, derivations |
| scripts/check-api-availability.py | 877 lines | `--seed`, `--run`, `--check`, `--status` |
| ci/api-availability.yml / ci/README.md | 66 / 21 lines | not installed |
| data/availability/status.json | 45,938 B (5,490 gz) | budget 60 kB (scripts/check-budgets.mjs l.57) |
| data/availability/models.json | 240,544 B (18,375 gz) | budget 300 kB (l.58); own chunk `availability-detail` (vite.config.ts l.47) |
| data/availability/checks.json | 18,132 B | eager-imported by lib/availability |
| data/availability/sources.json | 25,274 B | not imported by any frontend file |
| data/availability/identities.json | 252 identities, reviewedOn 2026-10-22 | |
| data/availability/history.jsonl | 186 lines, 81,805 B | never imported |
| data/availability/discovered.json | `{"schemaVersion":1,"discovered":[]}` | |
| data/pricing/models.json | 124,411 B, 75 rows | bundled eagerly by LiveSources (l.65 `import.meta.glob(..., {eager:true})`) |
| data/pricing/sources.json | 16 sources, 15 providers | |
| data/pricing/raw/ | 2026-09-12 (22 pages + meta), 2026-09-20 (DeepSeek only) | |

## 2. The view today: LiveSources.tsx

Rendered by src/App.tsx:2290 (`{view === "live" && <LiveSources />}`), imported **statically**
at App.tsx:119, so live.css counts in every page's CSS until PIN-LAZY moves the view behind
React.lazy. Header strings for the view: App.tsx:1097 ("Official source paths") and 1111
("Local fetch"); header action at App.tsx:1635 ("Explore releases"). Rail entry
`{ id: "live", label: "Fetch & pricing", icon: Radio }` (App.tsx:178), group "Operations"
(App.tsx:207).

### 2.1 State and URL (l.483-588)
- URL params read on mount: `priceModel`, `liveSource`, `sourceKind`, `liveTab`.
- `type Tab = "sources" | "pricing"` (l.480), `const TABS: Tab[] = ["pricing", "sources"]` (l.481).
- Initial tab (l.549-556): `sources` when `liveTab=sources`, or when `liveTab` is not `pricing`
  and `liveSource`/`sourceKind` is present; otherwise `pricing`.
- The URL effect (l.572-588) always writes `liveTab=<tab>` with replaceState. So today
  **`?view=live&liveTab=availability` opens API pricing and the URL is rewritten to
  `liveTab=pricing`**. Two callers already link there: App.tsx:1693-1702 (the launches header
  button "API availability") and src/lib/journalFigures.ts:120-124 (`workspace.availability`, used
  by 10+ Journal figures, l.437-490). tests/e2e/cosmic-foundation.spec.ts:199-206 says the third tab
  "arrives with U13, which pins liveTab=availability".
- Polling (l.595-692): every 3 s while visible, `Promise.allSettled` of `/api/status`,
  `/api/sources?...`, `/api/prices`; results are hashed (`payloadKey`, `pricingKey`) so an idle
  poll does not re-render. `connection` = online | lost | unknown (l.888-893).
- Mutations (l.694-724): POST `/api/refresh` (`{scope}` or `{sourceIds}`) and `/api/monitor`;
  a command's state machine idle → requesting → working → done/error (l.99-103, 830-842).

### 2.2 Page sections, top to bottom (render l.1078-1825)
1. `.live-intro` (l.1085-1116): kicker "Source control · public evidence", h2 "A fixed source. A
   visible change.", `.live-connection` card ("Local service connected" / "SNAPSHOT MODE",
   `npm run dev`, "All {benchmarks.length} benchmark records retain fixed source mappings").
2. `.live-control-room` (l.1118-1277): scope select (`scopeNames` l.72-80: all, price, report,
   benchmark, release, review, research; **no availability scope**), "Fetch now" (`.live-primary`),
   interval select, Start/Stop monitoring (`.live-label-stack`), `.live-note` explaining that
   monitoring polls while the local service runs, progress bar, error and action messages.
   Note: this "monitoring" is the local service's poller, not the scheduled API-docs monitor.
3. `.live-figures` (l.1279-1306): four `Figure`s (Registered sources, Sources checked, Changed
   since baseline, Fetch errors; unknown prints "—"/"unknown", <10 prints words), then
   `<SourceHealth>`.
4. `.live-tabs` (l.1307-1352): role=tablist, `has-sliding-indicator` (`useSlidingIndicator`
   l.913), two buttons `#live-pricing-tab` "API pricing<span>{pricing?.models.length || 0}</span>"
   and `#live-sources-tab` "Source ledger<span>{count}</span>". Keyboard: `onTabKey` (l.1056-1072,
   Arrow/Home/End over `TABS`). Panels are hidden, not unmounted; returning to a tab finishes its
   entrance animations (l.1021-1052).
5. `#live-pricing-panel` (l.1354-1533): heading "Compare the actual billing units.", Export
   pricing, `.live-rate-status` (`checkLine`, `verificationLine`, as-of), `<RateLadder>`,
   exact-model filter line (`data-testid="price-model-filter"`), filters (search, Provider,
   "Rate availability" select labelled "Pricing availability"), `.live-price-result-count`
   ("{n} of {N} model configurations"), `<PriceRow>` list (memoised, l.237-444), empty state,
   `pricing.scope` note.
6. `#live-sources-panel` (l.1535-1809): "Every source has an address.", Export this page, exact
   source filter (`data-testid="live-source-filter"`), search + "Source kind", source rows (Inspect
   mapping, Fetch source), pagination (20 per page).
7. `details.live-events` (l.1811-1823): last 8 service events.

Truth slips already in the code to fix while restyling: the pricing tab badge and the result
count print `0` when there is no snapshot (`|| 0`, l.1323 and l.1487); the lost U13 fixed both
(no count without a snapshot).

### 2.3 Helpers it uses
- src/lib/liveSources.ts exports: types `SourceState`, `LiveSource`, `LiveStatus`, `PriceTier`,
  `ModelPrice`, `PricingSnapshot`, `SourceStatus`; `SOURCE_STATES` (l.29); `priceLabel` (142),
  `sourceTime` (163), `serviceClock` (175), `domId` (183), `priceRowId` (185), `countWords` (200),
  `lastSuccessLabel` (211), `rateGap` + `RateGapKind` (224-285), `PRICE_MAX_AGE_MS` (290),
  `expiryBucket` (292), `priceFreshness` (323), `verificationLine` (357), `checkLine` (396),
  `payloadKey` (437), `pricingKey` (450), `sourceHealth` (467), `logScale` (506), `logPosition`
  (525), `ladderVerified` (554), `rateLadders` (568), `liveRequest` (604, fetches `/api/<path>`).
- `countWords` and `formatDay`/`dayRangeLabel` (src/lib/modelCardLayout) are the house date and
  count words; lib/availability has its own `formatAvailabilityDate` ("20 Apr 2026").
- Cosmic kit available to the restyle (src/cosmic/index.ts): `FrameLine`/`TraceRow`/`frameDate`,
  `LcdMeter`/`lcdFill` (counts only), `CoverageStrip` (ASCII meter + "<count> of <total> …"),
  `EmptyPanel`/`LoadingPanel`, `PixelNumeral`, `SectionRail`, `TargetLock`, `Ticker`,
  `useDecode`, `useDitherArrive`, `asciiMeter`/`meterWords`.

### 2.4 CSS
- src/components/live/live.css section map: base and kickers l.1-600; phone rules l.597-708;
  "Source operations" upgrade layer l.709-1091; Motion (commands, progress, row acknowledgement,
  FLIP, sliding tab underline, disclosures) l.1092-1338; Service state / as-of l.1339-1463;
  Figures l.1464-1479; Source health l.1480-1600; Rate ladder l.1601-1878; health-strip arrival
  l.1879-1891. Amber is allowed only on `.live-primary`, `.live-tabs` and `.live-search:focus-within`
  (pinned by tests/e2e/live-upgrade.spec.ts:36-41).
- src/cosmic/pages/live.css: empty, eager. Every byte added there counts against the every-page
  CSS cap (745.7 kB; HEAD is at 745.2 kB, about 0.5 kB headroom). The lost U13 put its tab styles
  in a new src/components/live/availability-tab.css so they ride the view's own chunk once
  PIN-LAZY lands; check-budgets.mjs has lazyCss caps only for `lineage` and `launches` (l.66-69),
  so PIN-LAZY must add one for the live chunk.
- availability.css must not use ember/gold/cursor tokens (tests/availability.test.ts:428-433).

## 3. Availability code the tab can use (all committed by U4, none rendered yet)

Only src/lib/journalFigures.ts (l.31-34, 152-160, 437-490) imports lib/availability at HEAD.
`AvailabilityTag` and `AvailabilityPill` are rendered by tests only (the Model scores, Frontier lab
and Model Card units that would use them were lost).

### 3.1 src/lib/availability.ts
- Types: `AvailabilityStatus` (available | deprecated | retired | unlisted | unknown |
  not-applicable), `RetirementDateKind` (exact | not-before | tba | none), `AvailabilityOrigin`
  (monitor | history-confirmed | history-unverified | migrated-apiLifecycle | catalog | unchecked),
  `SkuKind`, `AvailabilityRow` (l.55-80, 21 fields), `SourceCheck`, `ChecksFile`,
  `AvailabilityWords`, `Freshness`, `AvailabilityCounts`, `ProviderSummary`,
  `AvailabilityEvidence`, `AvailabilityDetailRow`, `AvailabilityDetail`.
- Data: `availabilityRows()` (252 rows, eager), `AVAILABILITY_CHECKS`, `AVAILABILITY_BUILT_AT`
  ("2026-10-22T05:04:28Z"), `loadAvailabilityDetail()` (dynamic import of models.json, l.642).
- Lookup: `availabilityFor(id, platform = FIRST_PARTY)` (model id, row key or API id,
  case-folded; a Tinker/Vertex row never answers for the maker), `lifecycleForLedger(apiIds)`.
- Words: `availabilityWords(row, today, {asOf, stale})` (l.356) returns headline, label
  ("Unavailable · retired 20 Apr 2026"), qualifiers (Legacy, countdown under 30 days, "retirement
  date passed · awaiting docs confirmation", Last supported, "requests now served by …"), overlays
  ("as of … · docs unreachable since …", "sources disagree"), `soon`, `platformNote`.
  `isUnavailable` (retired or unlisted only), `glyphFor` (● ◐ ⊘ ◌ ? –), `OVERLAY_GLYPH` ▲,
  `formatAvailabilityDate`, `daysUntil`, `countdownToday()` (VITE_BUILD_DATE, set in
  vite.config.ts:7; "as of <build>" after 7 days), `staleFor` (enabled source failing > 48 h),
  `platformNote`, `unverifiedNote(detailRow)` (Why? line for the 22 history-unverified rows).
- Summary: `freshness()` (l.444): with `lastScheduledRunAt` null it returns state `seeded`, frame
  "API DOCS MONITOR :: SEEDED 22 OCT 2026", words "Seeded from sourced history on 22 Oct 2026;
  the scheduled monitor has not run yet." The `fresh` words ("Checked every 6 hours by a scheduled
  job…") only appear once a run under GitHub Actions has written `lastScheduledRunAt`.
- `AVAILABILITY_PROVIDERS` (15 names, l.479) and `providerSummary()` (l.558): per provider, counts
  for the first-party rows plus nested platform rows (Tinker under Thinking Machines Lab, Vertex
  AI under Google). **Caution:** `AvailabilityCounts.checked` means "status known" (not unknown),
  not "read by the monitor"; `mapped` means "not a configuration". Label them in words that say so.

### 3.2 Components
- `AvailabilityTag({row, today, asOf?, stale?, dense?, extras?, className?})`: span
  `.cs-availability[data-state]`, glyph + words; `dense` returns nothing for a plain available row;
  a 10-cell fuel strip under 30 days to an exact date.
- `AvailabilityPill({row, today, asOf?, stale?, showSource?, children?, className?})`: tag,
  qualifier line, overlays (conflict links "source 1", "source 2"), platform note, "API docs ↗"
  link to `firstEvidenceUrl`. **Caution:** that link label says "API docs" for every row, but the
  first evidence URL is an independent third-party page for 15 rows and a provider forum for 10
  (see 4.1).
- tests/availability.test.ts:433 pins the folder: src/components/availability may hold only
  AvailabilityTag.tsx, AvailabilityPill.tsx and availability.css, so new tab components go in
  src/components/live/.

### 3.3 Local service (backend/service.py)
- GET `/api/availability` (l.589-593 → `availability()` l.320-361): the committed status rows
  expanded, each with `stale`, `staleSources`, `localObservation` (what this machine's own check
  saw), merged `checks` (`checkedLocally: true` on sources read locally) and `evaluatedAt`.
  Local checks never change a status.
- GET `/api/sources?kind=availability` lists the 42 availability sources, named
  "`<provider>` API docs · `<id>`" (backend/sources.py:163). **That name is wrong for the 19
  history-cited pages**; do not print it as is.
- POST `/api/refresh` with `{scope: "availability"}` checks the 20 enabled sources
  (service.py:302-303), or `{sourceIds: ["availability-<id>"]}` one source. Event text:
  "API docs read locally; the committed status changes only after two scheduled checks agree".
- These sources are excluded from `counts.total` and `byStatus` (l.267-276), so the Source
  ledger figures stay the 529-source registry's.
- The frontend does not call `/api/availability` yet.

## 4. The data

### 4.1 status.json (eager, columnar)
- Top level: `schemaVersion` 1, `builtAt` 2026-10-22T05:04:28Z, `seededAt` 2026-10-22T05:04:17Z,
  `platformScopes` (one entry: Anthropic first-party = "Anthropic-operated platforms (Claude API,
  Claude Platform on AWS, Microsoft Foundry); Bedrock and Google Cloud set their own dates"),
  `columns` (21), `tables` (provider 15, platform 3, skuKind 4, origin 5, firstEvidenceUrl 27),
  `rows` 252. Decoded by `expandStatus` (TS) / `expand_status` (Python).
- By platform: first-party-api 229, tinker 20, vertex 3.
- By status: retired 102, unknown 66, deprecated 46, available 25, not-applicable 13, unlisted 0.
- Status × origin: available = 24 history-confirmed + 1 migrated; deprecated = 46
  history-confirmed; retired = 101 history-confirmed + 1 migrated; unknown = 44 unchecked + 22
  history-unverified; not-applicable = 13 catalog.
- skuKind: api 238, harness-config 8, base-checkpoint 3, internal-eval-config 2, restricted 1
  (the restricted row is unknown). The 13 non-API rows are all not-applicable (11 DeepSeek, 2
  Anthropic).
- What a row resolves to: 75 rows carry a score-catalog id (Model Card exists), 156 a
  release-ledger id (all 156 exist in data/releases/ledger.json), 21 have no model id (19 Tinker,
  2 Vertex AI). Of the 102 Unavailable rows: 3 catalog, 78 ledger, 21 neither. The ledger page
  (view=launches) is still U0's stub (src/components/launches/ModelReleasesView.tsx), so a ledger
  link lands on nothing real until U17 is rebuilt.
- Per provider (first-party unless noted; avail/dep/unavail/unknown/n.a.):
  Alibaba 0/0/0/7/0; Anthropic 15/2/19/0/2; DeepSeek 2/0/3/3/11; Google 5/2/20/8/0 plus Vertex AI
  1/0/2/0/0; Meta 0/0/3/2/0; MiniMax 2/10/0/10/0; Mistral AI 0/3/0/3/0; Moonshot AI 0/0/0/2/0;
  NVIDIA 0/0/0/3/0; OpenAI 0/28/26/13/0; SpaceXAI 0/1/9/6/0; Tencent 0/0/0/1/0; Thinking Machines
  Lab 0/0/0/2/0 plus Tinker 0/0/20/0/0; Xiaomi 0/0/0/2/0; Z.ai 0/0/0/4/0. Sum 252
  (tests/availability.test.ts:309 pins that the tiles add up to all rows).
- Dates: retirementDateKind exact 120, not-before 29, tba 6, none 97. Retired: 88 exact (2024-01-04
  to 2026-10-02; 12 in 2024, 19 in 2025, 57 in 2026), 13 not-before, 1 none. Deprecated: 32
  exact, 11 none, 3 tba. Of the 32 exact deprecated dates, **9 (all OpenAI, 23 Oct 2026) have
  passed** by 28 Oct (the words say "retirement date passed · awaiting docs confirmation"), 23 are
  ahead (2 Nov 2026 to 26 Feb 2027), 3 fall within the next 30 days. Available rows with
  not-before 16, tba 3.
- `statusSince` (165 non-null) means different things: retired = the retirement date (88), the
  not-before date (13) or the deprecation date; deprecated = the deprecation date (34); available =
  the history verifier's check day 2026-10-21 (15) or 2026-09-12 (1); not-applicable = the pricing
  review day 2026-09-12 (13). Only `unlisted` prints it ("no longer listed since"), and there are
  no unlisted rows. Do not print it as "since" for other statuses.
- `lastCheckedAt` (51 non-null): see table in §0.
- `lastSupportedDate`: 0 rows. `replacement` 73 (retired 53, deprecated 17, available 3).
  `routesTo` 4 (DeepSeek). `conflict` 2 (DeepSeek, two links each). `providerState` 173.
- `firstEvidenceUrl` hosts (186 rows; 66 unknown rows have none): provider docs 161
  (developers.openai.com 40, platform.claude.com 38, ai.google.dev 20,
  tinker-docs.thinkingmachines.ai 20, api-docs.deepseek.com 13, platform.minimax.io 12, docs.x.ai 9,
  docs.mistral.ai 3, cloud.google.com 2, docs.cloud.google.com 1, www.deepseek.com 3), provider
  forums 10 (discuss.ai.google.dev 7, community.openai.com 3), independent third-party 15
  (spheron.network 3, github.com 3, benchlm.ai 3, aiweekly.co 2, zilliz.com 2, layer3labs.io 1,
  releases.sh 1). So "from providers' own documentation" (journalFigures.ts:160) overstates 25 rows.

### 4.2 models.json (lazy detail)
- Top level: `builtAt`, `seededAt`, `policy` {minHoursBetweenObservations 5, staleAfterHours 48,
  massChangeShare 0.3, massChangeTotal 10}, `evidenceNotes` (4), `platformScopes`,
  `recentChanges` **[]**, `models` 252 (same order as status.json).
- Per row adds: `name` (all 252), `modelMaker` (20 Tinker rows: Alibaba 11, Meta 6, Moonshot AI 2,
  DeepSeek 1), `evidence` (0-3 entries: 147 rows one, 37 two, 2 three, 66 none), `history`
  (186 rows one seed step "unknown → status", runIds ["seed","seed"]), `firstSeen`/`lastSeen`
  (36 Anthropic rows), `unverifiedClaim` (22 rows, check "unverified"), `migratedFrom` (5 DeepSeek).
- Evidence `sourceId` kinds: `history:<batch>` 173, `pricing:<id>` 13, `migrated:freshness-audit` 5,
  monitor source `anthropic-deprecations-md` 36 (written by the local baseline run).

### 4.3 checks.json
- `runAt` 2026-10-22T05:04:28Z, `seededAt`, `lastRun` {id local-baseline-20261022, kind local},
  `lastScheduledRunAt` null, `sources` 42 entries {provider, platform, role, enabled, url,
  lastCheckedAt, lastSuccessAt, status ok|error|pending, consecutiveFailures, failingSince, sha256,
  error}.
- 20 enabled: 2 ok (anthropic-deprecations-md, anthropic-models-md, both 22 Oct 05:04:28 UTC), 18
  pending (never fetched). 22 disabled: all pending. No source is in error, so no row is stale.

### 4.4 sources.json (42)
- Fields: id, provider, platform, role (models-list | lifecycle | changelog), url, fallbackUrls,
  format, adapter, adapterVersion, allowHosts, enabled, misses, confirmedLive, needsApiKey, notes.
- 23 from `SOURCE_TABLE` (scripts/check-api-availability.py:47-70), 20 of them enabled; disabled:
  minimax-release-notes ("Layout never seen"), meta-models and moonshot-platform ("UNVERIFIED URL;
  disabled until the first dry run confirms it"). `confirmedLive` is a date for the 2 Anthropic
  sources only; null for 40.
- 19 `history-*` sources (built by `build_sources`, l.147-178): every one disabled, adapter
  `presence`, note "Lifecycle source cited by the sourced history; disabled until a human reviews it
  and picks an adapter." Hosts: www.anthropic.com 2, www.deepseek.com 1, notifications.google.com 1,
  discuss.ai.google.dev 1, docs.cloud.google.com 1 (Vertex), community.openai.com 2, and independent
  sites the-decoder.com, spheron.network, aiweekly.co, layer3labs.io, github.com, benchlm.ai,
  zilliz.com, llmgateway.io ×2, developersdigest.tech, releases.sh (11).
- Enabled by role: models-list 11, lifecycle 8, changelog 1. By platform: first-party 17, tinker 2,
  vertex 1. Enabled per provider: Google 4 (one Vertex), Anthropic 2, OpenAI 2, Alibaba 2,
  Mistral AI 2, Thinking Machines Lab 2 (both Tinker; its 2 first-party rows have no source),
  SpaceXAI 2, DeepSeek 1, MiniMax 1, Z.ai 1, Xiaomi 1. Listed per provider: OpenAI 9, Google 8,
  SpaceXAI 6, Anthropic 4, the rest 1-2; NVIDIA and Tencent 0.

### 4.5 history.jsonl, discovered.json, identities.json
- history.jsonl: 186 lines {at, key, from, to, sourceId, runIds, sha256, snippet, rawPath}, all at
  2026-10-22T05:04:17Z, all runIds ["seed","seed"], from "unknown" to retired 102 / deprecated 46 /
  available 25 / not-applicable 13. Zero monitor transitions. Check invariant 7 requires two run ids.
- discovered.json: empty list (ids a monitor run sees that no identity maps).
- identities.json: 252 identities (75 catalog, ledger-only ids from lifecycle rows, platform rows),
  each with `sourceIds`.

### 4.6 Pricing data
- data/pricing/models.json: `verifiedAt` and `lastCheckedAt` 2026-09-12T09:49:29Z, `scope`
  sentence ("All 75 exact model and configuration identities…"), 75 rows. priceStatus verified 32
  (USD 30, CNY 2), unavailable 39, not-published 4. Gap kinds (rateGap): unreconciled 26, reference
  8, not-published 4, base-checkpoint 3, internal-configuration 2. Currency USD 68 / CNY 7. Tiers:
  none 43, 1 10, 2 15, 4 2, 8 5. `freshness.status` source-checked 38, fresh 37; `stale` false on
  all. Every verified rate is older than 24 h, so `verificationLine` prints "Rates last verified 12
  Sep 2026 · a current check is needed".
- README: models.json is the immutable reviewed baseline; runtime fetches write a separate
  operational cache; 14 adapters in backend/pricing.py cover the 32 priced ids.

## 5. The monitor (what it checks and how)

- `scripts/check-api-availability.py --run` (`run()` l.546-675): for each **enabled** source, fetch
  (conditional GET, fallback URLs, allowHosts) and run its adapter (17 names in
  `backend/availability.py ADAPTERS` l.715-733: anthropic_md, anthropic_overview_md,
  google_deprecations_html, google_shutdown_sentence, openai_deprecations_html,
  openai_models_presence, vertex_model_versions_html, deepseek_pricing_text, qwen_deprecation_html,
  mistral_lifecycle_html, tinker_json, tinker_retired_html, minimax_html, xai_models_presence,
  xai_migration_md, meta_models_presence, presence). A changed page layout raises `LayoutError`
  and counts as a failed source, never as "no models listed".
- Observations: `lifecycle` (a page states a status/date), `presence` (a models list prints the id;
  only ever "available"), and a **miss** (a models-list page that no longer prints an id the row
  holds while it is available or deprecated → candidate `unlisted`). An id printed anywhere else on
  the page is neither a hit nor a miss. anthropic-models-md has `misses: false`.
- Two-observation rule (`reconcile`, backend/availability.py:838-934, SPEC D-23): a change becomes
  pending on the first run; it is confirmed only when the same source reports the same change
  (same fingerprint) in a second successful run at least 5 hours later (`MIN_GAP_HOURS`). So
  "unlisted" needs two consecutive misses ≥ 5 h apart. A failed fetch never counts as a miss and
  never advances or clears pending. Pending state lives in `.availability-state/` (actions/cache).
- Guards: leaving retired/unlisted needs `allow_reversal` (issue
  "availability-reinstate-review"); at most one change per row per run, explicit statement beats a
  miss, disagreeing statements apply nothing (`one_change_per_row`); circuit breaker trips when a
  provider would change > 30% of its mapped rows (min 2) or > 10 overall (`circuit_breaker`).
- Applying (`apply_confirmed` l.995-1032): writes the fields, `statusSince` = first sighting,
  `origin` = "monitor", `lastCheckedAt`, evidence (max 3), a history entry, a history.jsonl line
  and a `recentChanges` item (max 50). Rows are never removed (invariant 1). An `unlisted` change
  clears `lastSupportedDate`; a last-supported date is stored only when the page uses a
  last-supported phrase (`LAST_SUPPORTED_PHRASE` l.54; invariant 4).
- Stale: an enabled source failing for more than 48 h marks its provider+platform rows stale; they
  keep their last status. Two consecutive failures open "availability-source-broken" issues.
- `checks.json.lastScheduledRunAt` is written only when `GITHUB_ACTIONS == "true"` (l.638-643), so
  a local run can never make the site claim a scheduled check.
- `--check` (`check`, l.709-809) enforces invariants 1-12 (no removed rows vs HEAD, evidence with url+sha+
  snippet for every known status, date kinds, last-supported phrase, not-applicable ⇔ non-API SKU,
  rawPath sha, history two run ids, statusSince ≤ builtAt, no keyed-only evidence, no ChatGPT rows,
  identity mapping, status.json = derivation of models.json, status.json ≤ 60 kB).
- Seed (`seed_models` l.350-437, `status_from_lifecycle` backend l.1161): confirmed history rows
  set the status as of the build date (an exact retirement date on or before 22 Oct 2026 →
  retired); unverified claims stay `unknown` with `unverifiedClaim`; the 13 configurations are
  not-applicable from the pricing conditions; 5 DeepSeek apiLifecycle notes migrate.
- CI: ci/api-availability.yml runs `23 */6 * * *` plus manual dispatch (dry_run,
  allow_mass_change, allow_reversal); steps: checkout, Python 3.12, restore cache, `--run`,
  `test_availability*.py`, `--check`, save cache, scripts/availability-commit.sh (confirmed changes,
  or one checks.json heartbeat per UTC day, pushed by github-actions[bot] to the default branch),
  scripts/availability-issue.sh, upload run artifact (30 days). ci/README.md: copy to
  `.github/workflows/api-availability.yml` on the default branch to switch it on. **Neither
  `.github/` nor that file exists at HEAD** and git tracks no workflow file. Until it does, the tab
  must not say the scheduled monitor runs.

## 6. What tests pin

Unit (vitest):
- tests/availability.test.ts: the 13 §6.2 word cases (l.57-110) incl. "Unavailable · no longer
  listed since …", "Not checked", "Not an API model", countdown "in 12 days", passed date words;
  freshness seeded/fresh/stale; stale only after 48 h on its own platform; committed data lookups
  (one retired Anthropic row with an exact date, one not-before row, case-folded API id,
  `lifecycleForLedger`), a model id answers with its own row, platform rows never answer for the
  maker, Anthropic platform sentence, **15 provider tiles that add up to every row**, columnar
  round-trip, unverified claim only in the disclosure, tag/pill markup, and the
  availability folder holding only its three files with no ember/gold/cursor tokens.
- tests/live-sources.test.ts: missing price ≠ zero, small cache rates and currency, invalid times
  never "current", `lastSuccessLabel`, `sourceTime`/`serviceClock` day words, `countWords`,
  `priceRowId`, source-health partition (never derived by subtraction), price freshness lines,
  `pricingKey`.
- tests/rate-gap.test.ts: five gap kinds with the ledger's counts, fixed words, reference identity
  without borrowed digits, ladders per currency on a 1-2-5 log scale, sort, dates.
- tests/journal.test.ts:938-956: the availability figures sum to `availability-models`, retired
  dated + undated = unavailable.

Python (test:python, also run by the workflow):
- tests/test_availability_parsers.py (adapters against retained fixtures and synthetic layouts),
  tests/test_availability_state.py (two-observation rule incl. "hit, miss, miss unlists only on the
  second miss" and "two misses closer than five hours wait", failures never misses, reversal,
  breaker, run/commit, seed, committed data invariants), tests/test_availability_workflow.py
  (schedule, inputs, permissions, pinned action shas, step order; `test_the_installed_workflow_
  matches_the_shipped_copy` compares `.github/workflows/api-availability.yml` to ci/ only when it
  exists), tests/test_source_service.py:623+ (`/api/availability`, availability sources outside the
  fixed registry, local checks never write data/availability).

E2E (Playwright):
- tests/e2e/live-sources.spec.ts (344 lines): billing columns and tiers, Fetch progress and stale
  label, monitor start/stop, offline "SNAPSHOT MODE", readability loop over tabs `[/API pricing/,
  /Source ledger/]` at 320-1920 px (no horizontal scroll, 12px floor), pricing filters and empty
  state.
- tests/e2e/live-upgrade.spec.ts (1439 lines, dark only): gap words, lost-service as-of, unknown
  never zero, figure sizes, one stale line, rate ladder (3:1 marks, sticky head, skip link, tiers
  link), no replay on tab return, deep-link landing and focus, source-health partition, reduced
  motion marker, and **l.1389-1438: tabs follow the arrow keys with exactly two tabs** (from API
  pricing, ArrowRight → Source ledger; End → Source ledger). A third tab changes this order, so the
  spec must be extended (not weakened) with the new tab.
- tests/e2e/live-backend.spec.ts (real service prices and evidence paths), tests/e2e/ops-motion.spec.ts
  (command states, `?view=live&liveTab=sources`, monitor label width), tests/e2e/pulse-destinations.
  spec.ts (priceModel/liveSource/sourceKind deep links), tests/e2e/model-card-surfaces.spec.ts:287,
  tests/e2e/cosmic-foundation.spec.ts:199-206 (launches "API availability" button reaches view=live).
- Selectors the specs rely on: `data-testid` live-sources / price-model-filter /
  live-source-filter; `data-connected`, `data-price-model`, `data-source-id`; classes
  `.live-price-row`, `.live-source-row`, `.live-workspace`, `.live-connection`, `.live-tabs`,
  `#live-pricing-panel`, `#live-sources-tab`, `.live-state-stale`, `.live-stale-line`,
  `.live-check-line`, `.rate-ladder*`, `.source-health*`, `.live-row-ack`, `.live-updated`.
- The lost U13 added tests/e2e/api-availability.spec.ts (gone); it must be rewritten.

## 7. Notes for rebuilding U13

- Deep link: add `"availability"` to `Tab`/`TABS`, make the initial-tab parser accept
  `liveTab=availability`, give it `#live-availability-tab` / `#live-availability-panel`.
- Read from the eager `availabilityRows()`/`AVAILABILITY_CHECKS`; load `models.json` (evidence,
  Why?, unverified claims, recentChanges) only through `loadAvailabilityDetail()` when the tab is
  first shown. `checks.json` already carries all 42 sources with `enabled`, so "20 of 42" needs no
  sources.json import; tell history-cited pages apart by the `history-` id prefix and say what
  they are ("pages cited by the history"), not "docs".
- Keep the local service's Fetch/Start monitoring (fixed registry, local only) separate in words
  from the scheduled API-docs monitor (not installed). A local availability check
  (`scope: "availability"`) changes no status; say so.
- Units in words: entries (rows), configurations (pricing rows), sources (listed vs enabled),
  providers (15 with rows). Unknown is "Not checked", never drawn as zero; an empty change feed says
  no monitor change has been confirmed, and when (seed 22 Oct 2026).
- Unavailable list: 102 entries; 81 have a page id (3 Model Cards, 78 release-ledger ids, whose page
  is still a stub), 21 have none (Tinker/Vertex AI); a name without a page is plain text.
- The lost U13's file set (from the recovered transcript): LiveSources.tsx, live.css,
  AvailabilityTab.tsx, RetirementAxis.tsx, ChangeFeed.tsx, AvailabilityCells.tsx,
  availability-tab.css, liveSources.ts, cosmic/pages/live.css, api-availability.spec.ts,
  live-sources.spec.ts, live-upgrade.spec.ts, live-sources.test.ts. It passed its checks but would
  have put every-page CSS about 3 kB over the cap at e26b58f, so it waits for PIN-LAZY.

# UniBench cosmic redesign: the rebuilt spec (28 Oct 2026, HEAD e26b58f)

Built from `.cache/orchestrator/BRIEF.md` and the six maps in `.cache/redesign/maps/` (style,
data-graph, data-timeline, availability-live, shell-app, recovered-units). Every path is relative to
`/home/user/Unibench-YC`. Line numbers are HEAD e26b58f's. Every count was measured from the committed
files (the maps, re-checked today for the ones the acceptance criteria pin). Where a count is printed on a
page, the page computes it from data; the numbers here are what that computation must give at HEAD.

**Revision 2 (28 Oct 2026, after the truth, accessibility/performance and design critiques).** Every
finding was re-measured against HEAD and the committed data; `.cache/redesign/SPEC-CHANGES.md` lists each
one with its disposition and evidence. New in this revision: pin P-AV-1 (§5.3), recipes C-6a, C-17 and C-18
(§2), the PIN-LAZY ready/arrival design without Suspense (§3.1), chapter 02 as a version timeline and the
per-family year chart (§3.2), the provider × quarter grid replacing the running totals (§3.3), the
availability axis plates and read-mode words (§3.4), the U-DATA history refresh (§4), and a defined
performance statistic (R-17, §6.4).

---

## §0 Purpose, the owner's request, how to use this spec

### 0.1 Purpose
This spec replaces the judged SPEC lost on 23 Oct. Units are built from it, checked against its numbered
acceptance criteria, and committed only through its gates. It covers the core units in full (PIN-LAZY,
U16, U17, U13) and outlines the later ones (U6-U12, U18, U19) well enough to brief a builder.

### 0.2 The owner's request (in force)
1. A benchmark relationship node graph: categories, then benchmarks; versions of one family linked
   (FrontierMath v2/v3/v4 together; Terminal-Bench 2.1/4.0 together); a timeline, charts and motion design.
2. A model release timeline: every historical model's release date, same-period release-count comparisons,
   charts and motion design.
3. Monitor every company's API docs: unsupported models are marked unavailable, never deleted, with the
   last-supported date where the docs give one.
4. Every page of unibench-yc.vercel.app in the style and palette of ray-blog-theta.vercel.app/cosmic-scale.
"Use subagents and workflows as much as possible for the best result."

What the data allows (the spec draws only this; §3 says how each limit is shown):
- FrontierMath has exactly one drawn version (v2). v1 (original) has a confirmed date but unconfirmed
  existence as a version; v3 and v4 have existence `unknown` (never checked: "v3/v4: not found in repo data;
  web check not performed (search budget exhausted)", `data/history/benchmark-families.json`). They appear
  as words in a "Mentioned, not confirmed" shelf, never as linked nodes. Terminal-Bench is drawn
  2.0 → 2.1 → 3.0 → 4.0 (3.0 formerly FrontierBench); its 1.0 goes in the same shelf.
- Release dates start in 2023 (survey window 1 Jan 2023 - 21 Oct 2026, where 21 Oct is the history import
  date, not a date every batch reached). "Every historical model" is "every model the sourced history
  found since 2023", and the page says so. Ten of the 15 providers' release batches ran with no web search
  at all (DeepSeek, Moonshot AI, Mistral AI, MiniMax, Alibaba, Z.ai, NVIDIA, Tencent, Xiaomi, Thinking
  Machines Lab); their rows come only from pages retained in the repo, and their notes name what is missing.
- No availability row has a last-supported date (0 of 252), and the scheduled monitor has never run. The
  UI supports the date and the monitor's words, but shows them only when the data has them.
- Open limits of all three data requests, closed only by the U-DATA unit (§4): FrontierMath v3/v4 and
  Terminal-Bench 1.0 existence and 2.1's date; the ten no-search release batches; NVIDIA and Tencent have no
  availability source, Meta's and Moonshot AI's are disabled, Thinking Machines Lab's own API has none; 18 of
  the 20 enabled sources were never read; the workflow is not installed (`.github/` absent). Research
  gathered on 28 Oct (`.cache/redesign/research/*.json`, uncommitted) is U-DATA's input, not data. Until
  U-DATA lands, each view prints its open items in one sentence, the PR body lists them as not done, and
  nothing describes a request as "fully covered".

### 0.3 Owner decisions (in force)
- HYBRID style: cosmic ember chrome, monospace, warm dark ground; data keeps its categorical hues; no light
  theme.
- History comes from the web; every date is verified or marked unverified, never invented.
- The API monitor is built to run every 6 h in GitHub Actions once `ci/api-availability.yml` is
  installed, and to auto-commit after two consecutive misses. The workflow lives at
  `ci/api-availability.yml` (`.github/` does not exist; the app lacks `workflows` permission);
  `ci/README.md` has the install steps. Until a scheduled run has written `data/availability/checks.json`
  `lastScheduledRunAt`, nothing may say the scheduled monitor runs.
- Retired models never listed before are kept as entries: 45 ledger entries come only from lifecycle
  notices ("Known from an API lifecycle notice; no release record found."); 19 of them are unavailable
  (retired), 14 deprecated and 12 not checked. Commit messages and the PR body use these words.
- Rebuild core first; WIP snapshots go to `claude/exciting-hawking-5f3ppd-wip` via `wip-snapshot.sh` at
  every hourly check-in; `claude/exciting-hawking-5f3ppd` gets only verified commits.

### 0.4 How to use this spec
- Builders read §0-§2, their unit in §3 or §4, and §6. They write only their owner files. A change to a
  shared file is written as a pin (exact before/after hunk) in the unit's notes; the orchestrator applies
  pins at commit time, in commit order (§5.3).
- Checkers verify the unit's acceptance criteria by number (A-<UNIT>-n), run §6, and report each as pass
  or fail with evidence.
- The orchestrator runs the commit gate (§5.4), including the truth audit (§6.6).
- Old SPEC ids still cited in code comments (§8, §2.5, B-numbers, D-3, D-4, D-10, D-17, D-21, D-23, D-24,
  D-28, D-30, T-1..T-7, N4, N9) keep the meaning their comment or `docs/COSMIC.md` gives them; this spec
  does not reuse them. New ids: R-n (rules, §1), C-n (cosmic recipes, §2), A-<UNIT>-n (acceptance),
  P-<UNIT>-n (pins).
- The reference page (`cosmic-scale`) was unreachable from this session; style.md §15 summarises its
  source at `LIN0304/ray-blog@42a3fb2`, which every ported file cites.

---

## §1 Absolute rules (each is checkable)

### Truth
- **R-1 Units match what is counted.** The word printed next to a count names the thing counted:
  | Thing | Word | Never |
  |---|---|---|
  | 527 rows of `data/raw/atlas.json` `benchmarks` | "catalog records" / "records" | "benchmarks" |
  | 363 entries of `families.json` `families` | "families" | "benchmarks" |
  | 54 version entries (23 in the 8 multi-version families) | "versions" | |
  | 268 dated family/version/track/port nodes | "dated entries" / "dates" ("9 dates where sources disagree", "80 dates known only to the month", "183 unverified dates (one source)") | "benchmarks", "releases", "sources" as the counted thing |
  | 214 families with at least one date (by first dated appearance) | "families" | "benchmarks" |
  | 415 ledger rows with `unit:"model"` | "models" | |
  | 502 ledger rows | "entries" | "models" |
  | 244 distinct (provider, date, first source) | "announcements" | "models" |
  | 75 score identities / pricing rows | "model configurations" / "configurations" | "models" (incl. tab labels: "All configurations [75]") |
  | 252 availability rows | "entries" | "models" |
  | 13 availability rows with status `not-applicable` (harness-config 8, base-checkpoint 3, internal-eval-config 2) | "evaluation configurations or base checkpoints" | "API entries", "models" |
  | 42 availability sources (20 enabled) | "listed sources" | "docs sources", "API docs" for all |
  | `Counts.models` in `benchmarkGraph.ts` (score-row model ids) | "model configurations" | "models" |
  | Terminal-Bench's 129 score cells (14 of them in 2 unlinked score rows) | "score cells" | "observations" in one place and "cells" in another |
- **R-2 No unchecked or third-party date or status shown as fact.** An import date (21 Oct 2026), a build
  date (22 Oct 2026), a seed time (22 Oct 2026) or a pricing baseline (12 Sep 2026) is named as what it is,
  never as a check date. A status the scheduled monitor never read is never "now", "currently",
  "still served", "no longer served", "awaiting", "pending" or "as of today". Scope by date family:
  - **Availability dates** (U13, U7): a date only a non-provider page gives, or only a search summary of the
    provider's page (the batch notes say the page was not opened), is drawn hollow and its row names the
    page's kind and how it was read (§3.4 `EvidenceLink`).
  - **Release dates** (U17): the ledger's own check decides fill (confirmed filled, unverified hollow). A
    confirmed date whose sources are all typed `secondary` (56 of the 308 default placements) keeps the
    fill, gains the C-17 halo ring and says "confirmed from secondary sources only"; a first source with no
    `type` reads "source type not recorded", never a default.
  - **Benchmark dates** (U16): the family file's `dateStatus` decides (confirmed / single-source /
    disputed); the dossier names why.
- **R-3 Missing is never drawn as zero.** No data reads "—", "Undated", "Not surveyed", "Not checked",
  "No snapshot" in `--missing` ink with a dashed under-rule; a printed 0 is a real count of zero only. New
  code has no `|| 0` / `?? 0` on a count that can be missing (grep gate, §6.6).
- **R-4 Only counts may count.** Meters, LCD bars and count-ups show counts and count ratios, with words
  (T-3, T-4). No shares, percentages, averages or pooled scores (the release lib bans
  `mean|median|average|avg|percent|share|ratio` in export names; units keep that ban for new libs).
- **R-5 No fake telemetry.** Frames, traces, tickers and status lines are built from real data or are
  glyph-only and `aria-hidden` (T-1, T-2, T-6: computed `content` never matches
  `/LIVE|AGENT_STATE|SCENE_\d|T\+\d|LOREM|XXX/`).
- **R-6 Unverified and disputed dates look different and say so.** Confirmed = filled; unverified =
  hollow, with "unverified" in the accessible name (T-7); disputed = every candidate kept, never one
  point; month-only = a band across the month, never the 1st or 15th.
- **R-7 Links tell the truth for every row.** A sentence that says rows "open" somewhere is true for every
  row it covers, or names the rows that do not.
- **R-8 Monitor words are conditional.** Words that a scheduled job checks anything appear only when
  `AVAILABILITY_CHECKS.lastScheduledRunAt` is set (the `fresh`/`stale` branches of `freshness()`,
  `src/lib/availability.ts:444`). The local service's poller is never called the monitor.

### Privacy
- **R-9** Nothing shipped (code, CSS, comments, tests, data, commit messages, PR text) names the owner's
  private Taste atlas posts or creators. If motion needs a credit, the only allowed words are "the Taste
  motion playbook". The orchestrator greps every unit diff and message against its private list.
- **R-10** No model identifiers in commit subjects, bodies or PR text; the two trailer lines below are the
  only exception.

### Accessibility
- **R-11** Visible text ≥ 12px (`textFloor`, incl. SVG CTM); controls ≥ 14px; data cells (`.cs-table td`,
  `--type-data` 14px) ≥ 14px, asserted by each unit's e2e as a computed `font-size` on its own tables
  (`th` stays `--type-label` 12px); body copy uses `--type-body` 15px, while the test floor stays
  readability's 14px; targets ≥ 24 × 24 (`targets`, never with an `exempt` selector in these units).
- **R-12** Text ≥ 4.5:1, informative marks and lines ≥ 3:1 (`contrastOf`, which composites opacity); only
  `--line-mark #a35a22` and the categorical inks are informative line inks. A filter dims marks to opacity
  **.55** (the lowest at which all 14 ontology inks and unresolved `#bcc9d8` stay ≥ 3:1 on `--bg`: .55 gives
  3.06-4.12:1, .35 gave 1.89-2.30:1). Each unit's e2e audits contrast unfiltered and with one filter on.
- **R-13** Every interactive path works by keyboard with a visible focus (`--focus-ring`, cream, 2px on a
  2px gap, for HTML controls; SVG targets use C-6a); focus never lands under the sticky top bar
  (`scroll-margin-top: calc(var(--topbar-h) + 8px)`). A focus ring is proven by pixels or a visible
  reticle (C-6a), never by `focusAudit().ring` alone (it reads computed style, and SVG never paints
  `box-shadow`).
- **R-14** Reduced motion from the system query AND the dashboard switch (`:root.motion-reduced`) gives
  the final frame at once (`reducedMotionPass` under both paths).
- **R-15** Every graph, timeline and chart has a table or list equivalent holding the same items and words,
  in the DOM (not behind a fetch). Each unit proves it with an id-set check after `data-stage="complete"`
  (R-20): U16 graph `[data-family]` ids (or OutlineList's) = `#lg-every tbody tr[data-family]` ids (363);
  U17 timeline `data-release` ids = the table rows with a placed date under the same toggles; U13 axis mark
  ids = the dated rows of "Retirement dates".
- **R-16** States are words plus a glyph, never colour alone (`GLYPHS`, `src/lib/availability.ts:225-239`:
  ● available, ◐ deprecated, ⊘ retired, ◌ unlisted, ? not checked, – not applicable, ▲ overlay).

### Budgets (`scripts/check-budgets.mjs`; KB = 1000; never raised by a unit)
| Budget | Limit | HEAD |
|---|---|---|
| Entry JS (gz) | 455,572 B | 449,698 |
| Initial JS (gz) | 637,807 B | 612,065 |
| CSS on every page (raw) | 745,738 B | 745,190 |
| Lazy CSS lineage / launches (raw) | 20 kB each | no own sheet |
| Lazy chunk lineage / launches (gz) | 70 / 60 kB | 586 / 570 B |
| cosmic-field / cosmic-forge (gz) | 14 / 120 kB | 8,774 / 3,206 B |
| `data/benchmarks/families.json` | 180 kB | 178,839 B (1,161 B left) |
| `record-families.json` / ledger / ledger-index | 25 / 400 / 40 kB | 21.7 / 384.8 / 35.6 kB |
| availability `status.json` / `models.json` | 60 / 300 kB | 45.9 / 240.5 kB |
| `src/cosmic/**` CSS lines | 2,400 | 1,735 |
| Plex Mono faces | 400 and 700 only | ok |
| `Math.random` in `src/cosmic/**`, `lineageLayout.ts` | none | none |
| Lazy CSS live / reviews / frontier / monitor (raw, new with PIN-LAZY) | 37 / 38 / 45 / 52 kB | on every page; measured in a lazy build 29,211 / 29,835 / 35,768 / 41,054 B |
| Arrival JS per lazy view (gz, new with PIN-LAZY: the dynamic entry's static-import closure minus the initial set) | live 16 / reviews 17 / frontier 20 / monitor 29 kB (measured + 25 %, rounded up); lineage 110 kB; launches 130 kB | lazy build: 12.4 / 13.1 / 15.5 / 22.6 kB; lineage today 0.6 kB + 32.1 kB `families` after U16; launches 0.6 kB + 63 kB (`releases` 4.7, `release-ledger` 49.9, `release-index` 8.4) after U17 |
PIN-LAZY adds per-view lazy CSS caps and the arrival-JS report and caps (§3.1). An every-page CSS overage
that comes only from eager view sheets waits for PIN-LAZY; it is not trimmed by cutting a restyle (ruling
of 23 Oct). New caps are additions; no existing limit changes.

### Performance parity
- **R-17** A page slower than HEAD is a unit failure, never a reason to raise a timeout or a budget.
  Metrics, each the **median of at least 6 interleaved runs per copy** (§6.4): navigation → h1; navigation
  → `main[data-view-ready="<view>"]` (content); navigation → first enabled header action; rail click →
  `data-view-ready`; TaskDuration; LayoutCount; RecalcStyleCount; the per-run longest task (median of the
  per-run values, never maximum against maximum); and CLS (sum of `layout-shift` entries without recent
  input). "Slower" = a timing median above HEAD's by more than max(5 %, 30 ms); a count median above HEAD's
  by more than max(10 %, 10); CLS above HEAD's + 0.01. Any such result is re-run once with 12 runs per copy,
  interleaved, and the 12-run verdict stands. Maxima and the load average are reported for information.
- **R-18** Every lazy view arrives cheaply (C-12): counting only long tasks that start after
  `performance.mark("view:<id>:mounted")` (set by `LazyView` when the view's component first commits), the
  median of the per-run longest task is < 200 ms and no run exceeds 250 ms. For the four views PIN-LAZY
  moves (whose render code it does not own; at HEAD frontier 217 ms, live 299 ms), R-18 is "not above
  HEAD" under R-17.

### Tests
- **R-19** Never weaken `tests/e2e/helpers/audit.ts` or any spec to pass. Never raise a test timeout or
  add `test.setTimeout`. Splitting a test per view or per action is allowed. A stub assertion that the
  real view retires is replaced with an assertion of the real view, never deleted. Changing an expected
  sentence to a corrected, truer sentence (P-AV-1) is not weakening; the pin says so. No new wall-clock
  assertion in vitest (existing ones stay); timing lives in the §6.5 harness.
- **R-20** A spec that audits a lazy view waits for `main[data-view-ready="<view>"]` (A-LAZY-11) before
  its enable and arrival checks, and for the view root's `data-stage="complete"` before audits,
  `reducedMotionPass`, `sampleFrames`, keyboard paths and table counts (C-12.6). Auditing a loading
  fallback or a half-staged view is a vacuous pass and counts as weakening.

### Commit gates (detail in §5.4)
- **R-21** Commit only: an independent checker's clean verdict; a clean-copy check on the current HEAD
  (tsc, vitest, test:python, check:data, build, check-budgets, the unit's specs, the smoke set); a commit
  message fact-checked against the code; a truth audit of what the page says (§6.6) with no open item.
  Every persistent failure is A/B'd against a HEAD-only clean copy under the same conditions. Commit by
  explicit paths. Every commit ends with:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_014KyJhSwsqrodG1CmrKcL3E
  ```

### Ownership
- **R-22** A unit writes only its owner files. Untouchable except by U18: `public/continuum/**`,
  `docs/DESIGN.md`, `docs/PULSE_REFERENCE_INTEGRATION.md`, `scripts/pulse-session-hooks.py`, the untracked
  Pulse test files, `src/polish.css` §1 (lines 11-72, pinned byte for byte by
  `tests/cosmic-tokens.test.ts:191`), `src/components/evidence/evidence.css`, `src/lib/cohort.ts`.
  Read-only for every core unit: `src/lib/availability.ts` and `tests/availability.test.ts` (changed only
  by the orchestrator's pin P-AV-1, §5.3), `src/components/availability/*` (U4, committed;
  `tests/availability.test.ts:433` pins the folder to its three files), `src/lib/releases.ts` (its own
  `releases` chunk, loaded by a dynamic import from `src/components/overview/Hero.tsx:63` and shared with
  Overview; `tests/releases.test.ts` pins it), `src/cosmic/*` kit (U1), `src/lib/inks.ts`, every `data/**`
  file except the one new file U17 adds (U-DATA, §4, owns data changes).
- **R-23** Shared files are changed only by pins (§5.3): `src/App.tsx` outside PIN-LAZY's regions,
  `tests/e2e/cosmic-foundation.spec.ts` and `tests/e2e/shell-navigation.spec.ts` (orchestrator-owned),
  `src/lib/availability.ts` and `tests/availability.test.ts` (P-AV-1 only).

---

## §2 The cosmic language: recipes units must use

Source: `docs/COSMIC.md` (303 lines), `src/cosmic/*`, style.md. Recipes are numbered C-n.

### 2.1 Layers and where a unit's CSS goes
- **C-1 Sheets.** A view's skin lives in its own component sheet(s) under `src/components/<view>/`,
  imported by the view. `src/cosmic/pages/<view>.css` holds only the mono alias (D-3) and shell-level
  overrides, at most ~40 lines per core unit (the `src/cosmic/**` line budget has 665 lines left for all
  units):
  ```css
  .design-v2 .main-content[data-workspace="<view>"] { --sans: var(--font-mono); --mono: var(--font-mono); --code-font: var(--font-mono); font-family: var(--font-mono); font-synthesis: none; }
  ```
  A lazy view imports its page sheet from its own module (so it counts under its lazy CSS cap, not every
  page). No `!important`. No light-theme rules; delete the dead light rules in sheets you own.
- **C-2 Cascade.** An eager component sheet loads before the global layers and loses ties; a lazy one loads
  after them and wins ties. Raise specificity on purpose (the exemplar `.ov-kpi .ov-kpi-meter`), set only
  `background-color` on `.cs-bracketed` panels so the bracket `background-image` survives, never key on
  `[data-motion]` or `[class*="cs-"]`.
- **C-3 Tokens.** Use the tokens in `src/cosmic/tokens.css` (style.md §2) and polish §1 (motion, eases,
  `--z-*`, `--focus-ring`). Never redeclare `--motion-*`, `--ease-*`, `--ev-*`, `--z-*`, `--hang-lane`,
  `--focus-ring`; new motion tokens take `--cs-`. Radius 0 everywhere except true circles in charts,
  `CompanyMark` and the 7px rail cap.

### 2.2 The HYBRID colour rule (checked by `amberScan`, `chromeOnDataScan`, `cursorShape`, `tests/domain-colours.test.ts`)
- **C-4 Chrome is ember.** `--ember`, `--flare`, `--hot`, `--ember-text` paint only rules, brackets,
  frame lines, kickers, display ink, the grille and raster, glows ≤ .28 alpha, the fuse, the scrollbar and
  single-series **count** meters inside `[data-single-series]`. `--gold` paints only `background-clip:text`
  ink and backdrop glyphs, never a box.
- **C-5 Data keeps its hues.** Benchmark domains use the 14 ontology inks (`src/data/ontology.ts`;
  "unresolved" `#bcc9d8`); providers use `providerColor()` (`src/lib/modelScores.ts:157-180`, all 15 ledger
  providers covered); Journal categories use `categoryColors`. Every mark in a categorical ink sits next to
  its name or `CompanyMark` (rule 4). Ember never paints a categorical series, "top"/"best", or a warning,
  stale, deprecated, unavailable, unverified or disputed state. Mark every data element with
  `data-series`/`data-ink`/`data-state` so `chromeOnDataScan` can see it.
- **C-6 The cursor is LOCK.** `--lock #ffd08a` plus a shape marks only focus, the current place, the current
  selection and the one primary action per view: `.cs-lock` arms, a 2px left edge (rows), a dashed 2px
  underline (tabs), a solid cream fill with dark ink (primary, pressed), the focus ring, or the
  `TargetLock` reticle (`[data-cursor]`). Never colour alone.
- **C-6a Focus on SVG targets.** The shared ring (`src/polish.css:295-300`) is a `box-shadow`, which SVG
  content never paints (measured in the test Chromium on a focused `<g tabindex="0" role="button">`: 0 cream
  pixels with the shared rule, 368 with an outline). A focusable SVG target shows focus with
  `outline: 2px solid var(--lock); outline-offset: 2px; box-shadow: none` on its hit shape (C-18), or with a
  visible `TargetLock` reticle drawn around it. Each view sheet with SVG targets carries
  `.<view-root> svg :focus-visible { outline: 2px solid var(--lock); outline-offset: 2px; box-shadow: none }`
  at higher specificity than polish, with no `!important`. Each unit's e2e proves the ring by pixels
  (`amberPixels` over the focused target's box: 0 before focus, > 0 after) or by the reticle's box
  containing the target's box while visible.
- **C-7 States and evidence.** Status = glyph + word in a neutral text tier (`--text`, `--muted`); missing
  = `--missing #928474` + "—"/"Undated"/"Not surveyed" + dashed under-rule; a 0 that is a real count is a
  tick on the zero line. Date status inside charts follows C-17 exactly. Informative axes and gridlines use
  `--line-mark` / `--ev-spine`.

### 2.3 Components and classes (use these; do not re-implement)
- **C-8 Section head.** Every chapter: a `FrameLine` (decorative, `aria-hidden`) carrying a numbered,
  counted label from data, e.g. `02 :: VERSION FAMILIES :: 8 FAMILIES :: 23 VERSIONS`, then a real
  `h2.cs-display.cs-h2[data-cs-heading]` (the 4px progress underline), then a deck `p` (≥ 13px muted,
  62ch). Inside an instrument, a panel head is a 12px `.cs-label`/`.cs-kicker` (the monitor's inline
  `+--[ … ]` recipe, `monitor.css:71-99`, when the heading text itself is real). The title column has
  `container-type: inline-size` (for `useLongWordGuard`).
- **C-9 Kit.** `FrameLine`, `TraceRow`, `frameDate` (frames); `LcdMeter` (count + total + words; never a
  measured value); `CoverageStrip` (`<count> of <total> <words>` plus `notSurveyed[]`, `unverified` — the
  recipe for partial coverage); `PixelNumeral` (display counts, exact `.cs-sr` twin); `SectionRail`
  (chapter rail; batch reads before writes if a page has many sections, style.md §14); `TargetLock`
  (hover/focus reticle on graph and chart marks); `EmptyPanel` / `LoadingPanel` (empty, unknown and
  failed states, `role=status|alert`); `CosmicBackdrop` (at most one story band per page, imported
  directly from `src/cosmic/CosmicBackdrop.tsx`); `useDitherArrive` (late blocks CHOREOGRAPHY does not
  reach, ≤ a dozen per viewport); `asciiMeter`/`meterWords`. Classes: `.cs-bracketed` (+`data-run`),
  `.cs-panel`, `.cs-table` (+`tr.cs-unavailable`, `td[data-num]`), `.cs-tab`, `.cs-button` (+`.primary`),
  `.cs-input`, `.cs-tip`, `.cs-missing`, `.cs-sr`, `.cs-empty`, `.cs-num`, `.cs-model-name`,
  `[data-glyph-art][aria-hidden="true"]` (8px ramp glyphs only, no letters or digits). Noise only from
  `hash01`/`hashIndex01`/`hashString01`; no `Math.random`.
- **C-10 Plain-case regions.** Any new region a spec reads with `innerText` while CSS uppercases nearby
  text uses sentence case in source and, if needed, a pin to add it to the plain-case list
  (`primitives.css:517-575`, U1's; request through the orchestrator). Uppercase comes from
  `text-transform` only.

### 2.4 Motion rules
- **C-11 Arrival.** Blocks arrive through `useScrollReveal` (`src/lib/motion.ts:432`) by opting into an
  existing `CHOREOGRAPHY` selector (`.cs-dither` → dither; `.panel` → rise); units do not edit
  `CHOREOGRAPHY`. A block that mounts after the place commits (a lazy view, async data) calls
  `revealLate()` / `useRevealLate()` from PIN-LAZY so it arrives exactly as a synchronous block would.
  Marks inside a block grow on the block's own arrival, keyed on `.reveal-in:not([data-grown])` of the
  nearest revealed ancestor. A component-owned arrival (a graph's sector sweep) is one-shot per mount,
  marked `[data-arrival="playing"|"done"]`, ≤ 900 ms total. Spreads: column sweeps ≤ 320 ms, row cascades
  `min(i,8)*30ms`, sector or lane sweeps ≤ 600 ms. Instrument state changes move in `steps()`; values
  never overshoot (`--ease-spring` only on marks that carry no value); flashing < 3 per second; level or
  zoom changes ≤ `--motion-continuity` (340 ms) on `--ease-standard`; FLIP (`useFlip`, `src/lib/flip.ts`)
  only for HTML lists and tables that filter or sort (`FlipItem.el` is an `HTMLElement`, measured by
  `offsetLeft/offsetTop`, `flip.ts:42, :262-263`; all nine consumers are HTML). SVG marks move in data
  space: the old and new layouts are pure functions, so a mark that changes place tweens its `transform`
  in user units from the layout delta (no DOM reads), in `steps(6)` over ≤ 340 ms; added marks fade in
  `steps(3)`, removed marks fade out; a regroup that moves more than 100 marks swaps at once. The tween
  helper lives in each unit's own folder. Content that mounts after its block has already revealed (later
  than `useScrollReveal`'s `data-grown`, 1,200 ms after the block plays, `motion.ts` `play()`) appears at
  rest, never with a second arrival. Arrivals use `clip-path`/opacity/individual transform properties,
  never width or height. Ambient loops follow the whitelist (COSMIC.md:205-221); a page is still 14 s
  after the last input; `.cs-spinner` only while a real load runs.
- **C-12 Arrives cheaply** (every lazy view, every unit):
  1. First paint holds the page header (App's), the view's first h2, its actions (enabled only once they
     work), and the table/list equivalent or its first rows. Graph, timeline and chart areas reserve their
     final size (no layout jump) and say in words that they are being prepared (`role=status`, a real load).
  2. Heavy derivation and layout run after first paint in tasks that yield (`requestIdleCallback` with a
     deadline, `scheduler.yield()` where available, or `setTimeout(0)` slices), or are precomputed at
     build time if a data budget allows. Large React subtrees render under `startTransition`. Off-screen
     chapters compute when within 1.5 viewports or at idle.
  3. On arrival, R-18 holds (long tasks after the view's mount mark: median of per-run longest < 200 ms,
     none > 250 ms), and every later interaction (filter, level change, tab switch) has a median longest
     task < 200 ms; measured with CDP (§6.5) on the preview build at 1×, machine load < 4.
  4. Interactive targets do not exist until their data does: a graph is not focusable before its layout;
     key handlers read the current targets from a ref updated in the same commit as the DOM; focus
     targets keep stable keys across re-layout. The graph or timeline element carries `data-graph-ready`
     from the commit in which it becomes focusable.
  5. DOM carries information: no duplicate trees for desktop and phone; long tables render in chunks
     under `startTransition` and may use `content-visibility: auto` per row group.
  6. The view root carries `data-stage="complete"` once every deferred slice has run (graph or timeline
     laid out and focusable, every table row rendered, every chapter derived). Idle work has a deadline:
     everything is complete at most 2 s after `data-view-ready` on the preview build at 1×. Every
     `aria-live` region (status words, level announcer) is rendered empty at mount and filled afterwards,
     so its words are announced.
- **C-13 Reduced motion.** Under either trigger: no arrival, no sweep, no FLIP, no count-up, no backdrop
  motion (one still frame), selection and level changes instant; scroll-linked readouts (fuse, progress)
  still follow scroll. Page CSS gates its own animations with
  `@media (prefers-reduced-motion: no-preference) { :root:not(.motion-reduced) … }`; script checks
  `prefersReducedMotion()` / `useReducedMotion()`. Verified with `reducedMotionPass` (both paths).
- **C-14 No motion that hides data.** Tables, lists, headings, counts and words are never hidden waiting for
  an arrival longer than the arrival itself (≤ 900 ms); focus entering a block ends its arrival at once
  (`useScrollReveal` focus release); hover tips exist only while hovered or focused; a filter dims
  (opacity .55, R-12) but never moves or removes marks unless the filter's words say so; decode and scramble
  never touch values or data names (T-5); measured values never count, roll or decode (T-4).

### 2.5 Charts
- **C-15** Bars: label, track, value grid (`.ov-hbar` recipe): 12px track on `--surface-sunken` with a
  1px rule-lo inset, `background-color: var(--bar)` (categorical) + `background-image: var(--lcd)`, width
  `round(down, var(--share)*100%, 4px)` where `--share` is a count over its own total (a geometric length,
  never a printed share). Single-series count columns may be ember LCD inside `[data-single-series]`
  (Overview "Evidence over time" recipe: newest column with a 3px hot head; dashed `--missing` outline for
  the missing part; baseline in `--line-mark`; "Undated" columns after a dashed divider; a note
  "Spacing is ordinal, not to scale" when it is). A partial period is drawn with a dashed outline and
  labelled "through <date>". SVG labels stay ≥ 12px rendered: below the width where a chart would shrink
  them, the chart scrolls inside a focusable `.table-scroll` frame (no page overflow) or becomes its list.
  A bar that is a button is its whole row (label, track and value, ≥ 24 px tall, as in Overview
  `Charts.tsx:71, :277`) and does something stated in words (e.g. sets a table filter); a bar that does
  nothing is not a button and its value is in the chart's `dl` or table. Columns are ≥ 24 px wide; a chart
  that would go narrower scrolls inside a focusable `.table-scroll` frame.
- **C-16** Tooltips: `.cs-tip` plate or the `[data-tip]` recipe (`overview.css:1248-1296`), 12px mono,
  shown on hover and focus, with every fact the mark encodes in words.
- **C-17 Date marks and axes (U16, U17, U13; sizes at rendered px).** One dialect for every date axis:
  | Meaning | Mark | `data-mark` |
  |---|---|---|
  | confirmed, day | filled circle r 4, series ink | `confirmed-day` |
  | not established first-hand, day (unverified one-source date; for availability, a date given only by a non-provider page or a search summary) | hollow circle r 4, 1.5 stroke in series ink, `--bg` fill | `hollow-day` |
  | confirmed, month | solid bar spanning the month, 6 tall, full ink | `confirmed-month` |
  | not established first-hand, month | the same bar outlined 1.5 | `hollow-month` |
  | disputed | one 10 px tick per candidate, 1.5 stroke, joined by a dashed 1 px `--line-mark` bracket | `disputed` |
  | confirmed from secondary sources only (U17) | the confirmed mark plus a 1.5 px halo ring offset 2 px | `confirmed-secondary-<precision>` |
  | known only from a sourced check, no catalog record (U16 `sourcedOnly`) | dashed 1.5 px outline (2/2) around the bead; its date keeps its own encoding | `sourced-only` |
  | same-day batch (U13) or stack overflow (U17) | square plate with the count inside (12 px numeral) | `plate` |
  | not surveyed | `--missing` hatch at 4 px pitch, with words | `not-surveyed` |
  | partly surveyed | dashed `--missing` under-rule, with words | `partly-surveyed` |
  Axis: 1 px `--line-mark` baseline, 4 px ticks, 12 px `--muted` labels, `--ev-spine` gridlines; a
  build/import/data-end rule is 1 px dashed `--line-mark` with a 12 px label naming what the date is.
  Scale breaks are drawn as a double slash on the baseline with the words "scale break". Every mark has a
  C-18 hit shape and `TargetLock` pad 4. Each unit's e2e asserts, for every `data-mark` value it draws, the
  computed radius/height, stroke width and dash given here; U19 adds one cross-view check (`.lineage`,
  `.launches`, `.live-workspace`).
- **C-18 Interactive marks.** Each focusable mark is a transparent hit shape of at least 24 × 24 px at the
  drawn size (`HIT` units in the Universe, `lineageLayout.ts:31`), carrying `role`, `tabindex`, the
  accessible name and `data-*` ids; the drawn mark is its child with `pointer-events: none`. The SVG is
  `role="group"` with an `aria-label` naming what it shows; marks are `role="button"` with
  `aria-describedby` pointing to the Key; one Tab stop per graph or timeline (roving `tabindex`). Chip rows
  that filter are one `role="toolbar"` Tab stop with roving focus. Escape goes up a level; Backspace is never
  bound. Written Tab orders list interactive stops only.

---

## §3 Core units

Core = PIN-LAZY, U16, U17, U13. Their owner files are disjoint (table in §5.1).

### 3.1 PIN-LAZY: secondary views behind React.lazy, late-mount choreography, lazy CSS caps

**Why.** Every page loads 745,190 B of CSS against 745,738 B because `src/App.tsx` imports almost every
view statically (shell-app §4). `useScrollReveal` runs once per place and never sees blocks that mount
after the commit, so a lazy view's first visit would not arrive (shell-app §2). PIN-LAZY fixes both, and
must not break any first-visit arrival.

**Owner files.**
- `src/App.tsx`: the import region (lines 72-150), the render sites (2282-2440), intent props only on the
  controls that open a lazy view (rail 1156-1234, mobile drawer 1396, `.view-tabs` 1784, header actions
  "Fetch official data" 1631, "Explore releases" 1636, "Plan a task" 1648), the header actions of
  `lineage` and `launches` (1660-1704; enable state only), the `readyViews`/`exportReady` state and one new
  layout effect for `data-view-ready`. Nothing else in App.tsx.
- `src/lib/motion.ts` (late-mount API; `CHOREOGRAPHY` unchanged).
- `scripts/check-budgets.mjs` (lazy CSS measurement and caps).
- `vite.config.ts` (one line: add `/src/lib/benchmarkGraph.ts` to the `lineage` manualChunks rule,
  lines 51-55). Nothing else; never the harness `cacheDir`/`fs.allow`.
- `src/main.tsx` (delete lines 49-50, the comment-only `lineage.css` and `launches.css` imports; U16 and
  U17 import their page sheets from their views).
- `docs/COSMIC.md` (one paragraph in "## Budgets", line 253).
- New `src/components/LazyView.tsx`.
- `tests/e2e/reveal-revisit.spec.ts` (extend), new `tests/e2e/reveal-late.spec.ts`, new
  `tests/e2e/reveal-lazy-isolation.spec.ts`, new `tests/lazy-view.test.ts`.
- Pins P-LAZY-1 to `tests/e2e/cosmic-foundation.spec.ts` and P-LAZY-2 to
  `tests/e2e/shell-navigation.spec.ts` (below).
- A PIN-LAZY sheet for the fallback's reserved height (in `src/components/LazyView.tsx`'s own
  `lazy-view.css`, imported by it, so it lands in the entry's CSS: a few lines, counted in every-page CSS).

**Work.**
1. **Which views go lazy (this pin):** `LiveSources` (live, App.tsx:119), `ReviewWorkspace` (reviews,
   :120), `FrontierLab` (frontier, :109), `AgentMonitor` (monitor, :108, default export). Their own sheets
   (live.css 29,211 B, reviews.css 29,835, frontier.css 35,768, monitor.css 41,054 minified) leave every
   page; every-page CSS measured 609.3 kB in a lazy build (745.2 kB at HEAD). Their global-rule exposure is
   1, 0, 1, 4 (shell-app §4.2), the lowest of all views.
   Stay eager, with the reason written in COSMIC.md: the shell, Overview (landing), the inline Benchmark
   catalog, Inspector, CommandPalette, CompareTray, `CapabilityMap` (its `domainColor` feeds the sidebar
   and CompareTray), Journal (its sheet is shared with Overview: no CSS saving), Pulse studio, ModelCard
   (no page header: its own h1 is the focus target after navigation; U7 may propose it with focus proof),
   and the high-exposure group (Observatory 11, Report coverage 49, Model scores 54, Comparison lab 57,
   Ontology/Sources/Evidence 96). Each later unit may propose its own view lazy through a pin with the
   A/B in A-LAZY-14 (§4).
2. **`src/components/LazyView.tsx` (no Suspense at the top level).** React 19.2.8 holds a Suspense
   boundary's content back for at least 300 ms after its fallback showed
   (`react-dom-client.production.js:10791-10794`, `FALLBACK_THROTTLE_MS = 300` in the development build). A
   lazy build with Suspense measured content 100-240 ms later than HEAD (cold deep link frontier 604 → 710,
   reviews 544 → 719 ms; rail click reviews 242 → 484 ms, medians); the same chunks with a plain state swap
   measured at or under HEAD (frontier 605, reviews 485; rail 248 ms). So:
   - `lazyView(load: () => Promise<{ default: ComponentType<P> }>)` returns
     `{ preload(): Promise<void>, loaded(): boolean, module(): ComponentType<P> | null }`. Named exports use
     `() => import("./components/live/LiveSources").then((m) => ({ default: m.LiveSources }))`.
   - `<LazyView view label active props onReady />`:
     `const [Mod, setMod] = useState(() => (loaded() ? module() : null))`; while `Mod` is null it renders
     the existing fallback line `<p className="cs-loading"><span className="cs-spinner" aria-hidden="true" />
     Loading {label}</p>` and a passive effect runs `preload().then(() => setMod(() => module()), setError)`.
     A plain state update is not a Suspense retry, so React does not hold it back. A preloaded first visit
     commits synchronously, as at HEAD. `LazyView` renders no wrapper element, so DOM paths match HEAD.
   - The fallback reserves the view's height (`.main-content > .cs-loading { min-height: calc(100dvh -
     var(--topbar-h)) }` in `lazy-view.css`), so the footer (`App.tsx:2441`) does not jump; the lazy build
     measured CLS 0.045-0.086 from that jump.
   - Announcements: one persistent `.cs-sr[role=status]` region in `LazyView`, empty at mount, set to
     "Loading <label>" after mount while `Mod` is null and emptied once ready (the visible line carries no
     role, so nothing is announced twice).
   - In the loaded branch, a `Ready` child's `useLayoutEffect` (before paint) marks
     `performance.mark("view:<id>:mounted")` on the first commit, then, only while `active`
     (`view === currentView`), calls `revealLate(main)` and `kickScroll()` (so the scroll engine finds late
     `[data-cs-heading]`/`[data-cs-scene]`), and calls `onReady(view)` either way.
   - An error state (import rejected) shows `EmptyPanel` (`role="alert"`): frame `<label> :: NOT LOADED`,
     reason "<label> could not be loaded.", action "Try again", which re-runs the import with a
     cache-busting query if the engine cached the failure (A-LAZY-18 proves the retry). First page use of
     `EmptyPanel`.
   - `lineage`/`launches` move from the hand-written Suspense at 2410-2428 to `LazyView`.
   - Kept views: `frontierVisited && <div hidden={view !== "frontier"}><LazyView active={view ===
     "frontier"} …/></div>` (same for monitor), so the wrapper stays App's and `keptViews` keeps working.
3. **`data-view-ready` (App owns it).** `go()` sets `frontierVisited`/`monitorVisited` before
   `withViewTransition` (`App.tsx:655-656`, 681), so a preloaded kept view mounts inside its `[hidden]`
   wrapper while the place is still the old one (measured at HEAD: `.mission-command` attaches while
   `main[data-workspace="dashboard"]`), and on a revisit nothing mounts at all. Therefore:
   - App keeps `readyViews: Set<View>`; `onReady(view)` adds to it.
   - One App layout effect on `[placeKey, readyViews]` sets `main.dataset.viewReady = view` when the view is
     eager or `readyViews.has(view)`, and deletes it otherwise. `LazyView` never writes the attribute (a
     child layout effect runs before its parent's, so a child write would be erased).
   - Revisits of kept views set it again at once (the view is in `readyViews`); Overview never carries
     `data-view-ready="monitor"`.
4. **Intent preload.** One helper `intentProps(view)` (`onPointerEnter`, `onFocus`, `onPointerDown` →
   `preload()`), spread on every control that opens a lazy view: rail buttons, the mobile drawer (the only
   workspace navigation at 390 px), `.view-tabs`, and the header actions "Plan a task" (→ monitor), "Fetch
   official data" (→ live) and "Explore releases" (→ frontier). No idle preload of all views (it would put
   every lazy sheet on every page and undo the pin). A dev and preview probe
   `window.__unibenchLazy = { loaded: (view) => boolean }` lets tests wait for a preload to finish.
5. **Header actions of lazy views.** "Export families (CSV)" and "Export ledger (CSV)" stay focusable with
   `aria-disabled="true"` and `aria-describedby` pointing to the loading words, and ignore clicks, until the
   view is ready to export. The view signals readiness from the same `useEffect` that adds its
   `unibench:export` listener: it dispatches `unibench:export-ready` (detail: view) right after
   `addEventListener`, and `unibench:export-gone` in that effect's cleanup; App holds `exportReady:
   Set<View>`. So a click is never dispatched to a listener that is not there yet (today's stub adds its
   listener in a passive effect, `BenchmarkGraphView.tsx:20-29`).
6. **`src/lib/motion.ts`: late mount.**
   - Each `useScrollReveal` effect registers a session `{root, key, seen, targets, onPlace, observer, play,
     reduced}` in a module-level set and removes it on cleanup; `reduced` is captured when the session is
     created (HEAD returns before creating its observer under reduced motion, `motion.ts:476-477`).
   - New `export function revealLate(within: Element): void` and
     `export function useRevealLate(ref: RefObject<Element>, ready: boolean): void` (layout effect).
     `revealLate` finds the live session whose root contains `within`, queries `CHOREOGRAPHY` within
     `within` (including itself), and skips — without marking, recording in `onPlace` or adding to `seen` —
     every element for which `hiddenViewOf(el, root)` is not null (a kept view mounting hidden; the place's
     own `useScrollReveal` takes those blocks when the view is shown, exactly as at HEAD), plus `seen`,
     `SKIP` (`.frontier-lab, .continuum-host`) and kept views. It applies the same nested-fade rule against
     old and new targets and the same `STILL` rule, **reads every box before writing any `data-reveal` or
     class** (HEAD's session writes `data-reveal` at 489 before reading boxes at 515; `revealLate` must not
     copy that order), plays on-screen blocks (not direct children of `<main>`) with `90 + min(n,10)*55` ms
     from a fresh counter, marks blocks below `0.92 × innerHeight` pending on the session's observer,
     appends them to `targets` (cleanup) and `onPlace` (kept-view recording), and adds them to `seen`. It is
     synchronous (called from a layout effect, so no frame paints the blocks before they are marked),
     idempotent (StrictMode double effects), and a no-op without a session. Ordering it relies on:
     `useScrollReveal` is a layout effect (`motion.ts:433`) keyed on `placeKey` (`App.tsx:916`); in a
     synchronous (preloaded) commit the old place's layout cleanup runs before any new layout effect, and
     `Ready`'s layout effect (child) runs before App's `useScrollReveal` (parent), so `revealLate` finds no
     session and does nothing, and the new place's session takes the blocks. A-LAZY-8 pins it.
   - A session with `reduced` set only records `onPlace`, so a kept view first seen late still rests on
     revisit, and a Motion-switch change between the place commit and the chunk's arrival leaves nothing
     pending and nothing below opacity 1.
   - Dev-only probe `window.__unibenchReveal = { sessions: () => n, registered: () => m, observing: () => k }`
     (`observing` = pending targets observed across live sessions; 0 for a session that was left).
7. **`scripts/check-budgets.mjs`.**
   - Lazy CSS per view = the raw size of every CSS file reachable from a dynamic entry through its own
     `css` and the `css` of its static `imports` (transitively), minus the every-page set. Shared sheets
     count in each view that loads them.
   - Arrival JS per view (new, printed and capped, §1 Budgets) = the gzip of the dynamic entry's
     static-import closure minus the initial set (the same closure as lazy CSS). `chunks[name]`
     (`check-budgets.mjs:110-114`) counts only the named chunk, while data files go to their own manual
     chunks (`vite.config.ts:43-48`), so the named-chunk caps alone hide what a view really pulls.
   - Caps keyed by the dynamic entry's manifest `src` (`src/components/live/LiveSources.tsx`, …), printed
     with the view id; manual chunks without a `src` key fall back to the chunk name. Lazy CSS caps for the
     four new views: live 37, reviews 38, frontier 45, monitor 52 kB (measured + 25 %, rounded up to a whole
     kB). lineage and launches stay 20 kB (keyed by `src/components/lineage/BenchmarkGraphView.tsx` and
     `src/components/launches/ModelReleasesView.tsx`).
   - New checks: a dynamic entry with lazy CSS and no cap fails ("uncapped lazy CSS: <src>"); a cap whose
     entry is absent from the manifest fails (no silent "skipped"); an entry present with no own CSS prints
     "no sheet of its own" and passes.
   - `BUDGET.initialCssBytes` (line 63) and every other existing limit stay byte-for-byte as they are.
8. **`docs/COSMIC.md` "## Budgets"** gains one paragraph: which views load on first visit and why (the
   eager list above), that the four secondary views and lineage/launches load their own CSS on visit under
   per-view caps, that blocks mounting after the place commits are choreographed through `revealLate`, and
   that specs wait on `main[data-view-ready]`.

**Pin P-LAZY-1 (`tests/e2e/cosmic-foundation.spec.ts`, applied with PIN-LAZY's commit).**
- The per-view test (line 71) waits for `main[data-view-ready="<view>"]` before reading radii and fonts
  (strengthens; lineage and launches were vacuous at HEAD).
- The "registered" test (108-161) reads its first h2 from a map written one entry per line:
  ```ts
  const firstHeading = {
    lineage: "Arriving in this build",
    launches: "Arriving in this build",
  }[view];
  ```
  so P-U16-3 and P-U17-4 each change their own line.
- The combined header-actions test (163-207) is split into four tests, unchanged in substance, so P-U16-3,
  P-U17-4 and P-U13-1 each touch only their own test: "the Benchmark graph's export action", "the
  Benchmark graph's destination action opens the Benchmark catalog", "the Model releases export action",
  "the Model releases destination action opens Fetch & pricing".
- Each export test clicks only once the button has no `aria-disabled` (Work 5).

**Pin P-LAZY-2 (`tests/e2e/shell-navigation.spec.ts`, applied with PIN-LAZY's commit).** In both loops
(lines 34-50 desktop and 52-71 drawer), before the `scrollWidth <= innerWidth` read, wait for
`main[data-view-ready="<view>"]` to be attached (for every view but `continuum`). Without it, the 8 overflow
checks of live, reviews, frontier and monitor at 1440 and 390 would read the fallback line (R-20). This
strengthens the spec.

**Motion design.** None of its own; it preserves every existing arrival. A cold deep link shows the
fallback line in the view's reserved height, then the view's inner blocks arrive with the normal
choreography; a preloaded visit is indistinguishable from HEAD.

**Acceptance criteria.**
- A-LAZY-1 The build manifest has the four views as `isDynamicEntry`, unreachable from the entry by static
  imports; `live.css`, `reviews.css`, `frontier.css`, `monitor.css` are not in the every-page set.
- A-LAZY-2 check-budgets passes; every-page CSS, entry JS and initial JS are each lower than HEAD's and
  reported (measured in a lazy build: every-page CSS 745.2 → 609.3 kB; entry JS 449.7 → 390.3 kB gz, about
  59 kB lower; initial JS 612.1 → 552.6 kB gz).
- A-LAZY-3 Lazy CSS caps exist for the six lazy views as specified (live 37, reviews 38, frontier 45,
  monitor 52, lineage 20, launches 20 kB) and arrival-JS caps as in §1; a fixture manifest with an uncapped
  lazy entry, and one with a missing capped entry, both fail (`tests/lazy-view.test.ts` drives the
  measuring function by spawning `node scripts/check-budgets.mjs --dist <fixture>`).
- A-LAZY-4 `BUDGET.initialCssBytes` and all existing limits unchanged (diff shows no limit edits).
- A-LAZY-5 Cold deep link `?view=monitor`: `.mission-command` and `.mission-flight` get `data-reveal="rise"`
  and arrive (`.reveal-in`, or `.reveal-pending` then `.reveal-in` on scroll); same from the rail, cold and
  preloaded. The existing `reveal-revisit.spec.ts` tests pass unchanged.
- A-LAZY-6 Cold deep links to live, reviews, monitor under reduced motion (system and switch): no
  `[data-reveal]`, nothing pending, `reducedMotionPass` clean.
- A-LAZY-7 Revisits of monitor and frontier rest: no element gains `.reveal-in` again and their entrances are
  finished before the first frame (existing tests at reveal-revisit 203-398 pass).
- A-LAZY-8 No double choreography: on any place, each element receives `data-reveal` at most once (a
  MutationObserver counts writes), including under React StrictMode in dev and on the preloaded rail path
  to monitor (where the view mounts hidden inside the dashboard commit).
- A-LAZY-9 No leak: after leaving a lazy view, `__unibenchReveal.sessions()` is 1 (the new place's) and
  `__unibenchReveal.observing()` counts only the new place's pending targets.
- A-LAZY-10 On the rail, the mobile drawer and "Plan a task": hover or focus the control, wait for
  `__unibenchLazy.loaded(view)`, click; a MutationObserver installed by `addInitScript` records that no
  `p.cs-loading` ever attached; the view's blocks arrive once each (the `recordArrivals` pattern,
  `reveal-revisit.spec.ts:128-146`).
- A-LAZY-11 For all 18 views, `main[data-view-ready]` equals the view id once its content has committed,
  including after revisits of monitor and frontier; Overview never carries `data-view-ready="monitor"`.
- A-LAZY-12 On a cold `?view=lineage` with the view's chunk held by `page.route` until the assertion
  passes, "Export families (CSV)" has `aria-disabled="true"` and a click dispatches nothing; after release
  it loses `aria-disabled` and a click reaches the view's listener.
- A-LAZY-13 Isolation, one test per visited view (live, reviews, frontier, monitor, and "after Tab through
  the rail"): computed styles of the shell chrome, `dashboard` main and `explore` main (1440 × 1000) are
  identical on a fresh load and after the visit and coming back. Run under the Motion switch, after
  `document.fonts.ready`, after `data-view-ready` and `data-stage="complete"`, once
  `document.getAnimations().length === 0`, with `/api/**` mocked and `page.clock.install`; exclude `[hidden]`
  subtrees, `[aria-hidden="true"]` decoration and the ticker; key elements by a stable path (tag, id or
  testid, nth-of-type). Fits the default 30 s.
- A-LAZY-14 Harness A/B (not committed), with A-LAZY-13's preconditions: per lazy view, cold and warm, at
  1440 and 375, a dump of computed styles (all properties in a fixed list: font-*, color, background-*,
  border-*, padding-*, margin-*, display, grid-*, gap, width, height, position, opacity, transform,
  text-transform, letter-spacing, line-height) of every element in `main` equals HEAD's. Each difference is
  written as `selector · property · HEAD → unit · winning rule` in the unit's notes and fixed in
  App/LazyView order or, if it comes from a view sheet now winning a tie, reported to the orchestrator (the
  view stays eager rather than changing its sheet).
- A-LAZY-15 Green on a clean copy: the smoke set (134 with P-LAZY-1 and P-LAZY-2), `reveal-*`, `motion`, `monitor*`,
  `live*`, `frontier*`, `reviews*`, `ops-motion`, `button-contracts`, `pulse-destinations`,
  `model-card-surfaces`, `journal*` (Journal figures link to live), `cosmic-*`, `overview` (99-104 "Plan a
  task" → monitor; 335-360 a mission round trip), `spatial-motion` (69-76 frontier under reduced motion),
  `compare-lab-upgrade` (2017, the tray on reviews). The rule that defines the list: every spec that
  matches `view=(live|reviews|frontier|monitor)` or one of the four rail labels.
- A-LAZY-16 Performance parity (R-17, with content time and CLS) for live, reviews, frontier, monitor (cold
  deep link and rail click) and for dashboard and explore (which must not be slower; they should be faster
  with a smaller entry).
- A-LAZY-17 COSMIC.md paragraph present; main.tsx no longer imports `lineage.css`/`launches.css`;
  vite.config.ts diff is exactly the one rule line.
- A-LAZY-18 Error state: abort the monitor chunk once with `page.route`; expect `role=alert` with "Agent
  monitor could not be loaded." (the view's label) and "Try again"; restore the route and press Try again;
  the view renders, `data-view-ready` is set, and focus stays on a visible element.
- A-LAZY-19 Hold the chunk, toggle the Motion switch, release the chunk: nothing pending, nothing at
  opacity below 1.

**Tests to add.**
- `tests/e2e/reveal-late.spec.ts`: "a lazy view's blocks arrive on a cold deep link" (monitor, live,
  reviews); "a preloaded lazy view commits without a fallback" (rail, drawer, Plan a task); "a preloaded
  rail click to Agent monitor plays each block once"; "late blocks below the fold wait and arrive on
  scroll"; "focus into a late pending block shows it at once"; "nothing is choreographed twice"; "the late
  session is torn down when the place changes"; reduced-motion variants (both triggers) and A-LAZY-19;
  "data-view-ready names every view"; "Overview never carries data-view-ready=monitor"; "revisits of monitor
  and frontier set data-view-ready"; "lazy export actions are enabled only once their view is ready"
  (A-LAZY-12); A-LAZY-18.
- `tests/e2e/reveal-revisit.spec.ts` (+): "a kept view first loaded late rests on its revisit" (monitor
  cold deep link → dashboard → monitor); "a kept view whose chunk resolved while hidden arrives on its first
  real visit".
- `tests/e2e/reveal-lazy-isolation.spec.ts`: A-LAZY-13, one test per case.
- `tests/lazy-view.test.ts`: `lazyView()` returns the same component once loaded; `loaded()` flips;
  check-budgets fixtures (A-LAZY-3).

**Budgets.** As §1; no existing limit changes; the four new lazy CSS caps and the arrival-JS caps.

**Risks.**
- A lazy sheet now wins ties against global layers (exposure live 1, frontier 1, monitor 4). A-LAZY-14
  finds them; a view whose dump differs and cannot be fixed in App/LazyView stays eager.
- `withViewTransition` captures the fallback on cold visits (motion.ts:196-237); acceptable, the content
  follows. Preload removes it on intent-carrying controls.
- Tests run on the dev server, where a cold lazy module transforms on first request; under load a first
  visit is slower. That is a parity question for §6.4, never a timeout raise. Tests that need a preload
  wait on `__unibenchLazy.loaded`, never on a fixed delay.
- Preload on focus means a keyboard user who Tabs through the rail loads all four sheets; A-LAZY-13's
  "after Tab through the rail" case covers that state.

**Lessons applied.** The lost draft touched `monitor.css` and shipped harness lines in `vite.config.ts`:
both forbidden here. The pin lands before any eager restyle (the every-page CSS squeeze), and lands
first as an interface (§5.2). Late-mount choreography is explicit (a ready signal from the loaded view,
the attribute owned by App), not a page-wide MutationObserver, so a live view that re-renders every 3 s
(LiveSources polling) costs nothing.

---

### 3.2 U16 Benchmark graph (view=lineage)

**Goal.** Category (capability domain) → family → version → record, as a navigable node graph; version
families linked in their curated order and placed on a release timeline; a release-date timeline that
honours every date's status; charts; motion; keyboard path; CSV export; table and list equivalents. It
arrives cheaply from the start.

**Owner files.** `src/components/lineage/**` (BenchmarkGraphView.tsx replaces the 52-line stub),
`src/lib/benchmarkGraph.ts`, `src/lib/lineageLayout.ts`, `src/cosmic/pages/lineage.css`,
`tests/benchmark-graph.test.ts`, `tests/lineage-layout.test.ts`.
**New files.** In `src/components/lineage/`: `Universe.tsx` (L0 SVG + controls), `DomainBoard.tsx` (L1,
an HTML list), `FamilyDossier.tsx` (L2), `VersionTimeline.tsx` (chapter 02), `ReleaseDates.tsx`
(chapter 03), `ReportFirsts.tsx` (chapter 04), `FamilyTable.tsx` (chapter 05), `OutlineList.tsx` (narrow
list), `Key.tsx` (legend), `lineageState.ts` (URL state + staged arrival), `words.ts` (all sentences),
`tween.ts` (SVG data-space tween, C-11), `lineage-view.css`. Tests: `tests/e2e/benchmark-graph.spec.ts`,
`tests/lineage-words.test.ts`.
**Pins.** P-U16-1 App.tsx `viewTitles.lineage[1]` (line 342-345) →
"Catalog records under their benchmark families and capability domains, with each family's versions
linked in version-number order." P-U16-2 App.tsx `viewSources.lineage` (line 371) →
`"data/benchmarks/families.json"`, and the hand-over comment (357-362) updated for lineage.
P-U16-3 cosmic-foundation: its own line of the `firstHeading` map → `lineage: "Universe"`; its own two
tests from P-LAZY-1's split: the export test waits for `#lg-every tbody tr[data-family]` and for the button
to lose `aria-disabled`, expects the download `unibench-benchmark-families.csv` and the status
`/Exported 363 families as CSV/`; the destination test is unchanged in substance.

**Library work (owned).**
- `benchmarkGraph.ts`: rename `checkedThrough` → `historyImportedAt` (lines 334, 788, 883, 899; test
  :136); add to `Released` the fields the data has (`dateStatus`, `sources`, `dayCandidates`,
  `candidates`, `dateBasis`) and to `FamilyData` `unplacedVersions` (label, existence, released?) so the
  dossier can say why; add a cheap `familySummary()` that reads `families.json` only (counts for frames and
  the first table paint, no score attachment); add to `FamilyRow` and the CSV the columns "Release date"
  (the family's own date or empty), "Date status" (its status or empty) and "Earliest dated part" (when the
  family has no own date: "<part> · <date> · <date kind> · <status>"; else empty); carry, per record, a
  `namedUndated` flag for records named only in reports with no date (crosswalk mentions are dated only
  when the report has a date, `benchmarkGraph.ts:502-508`; `data/raw/atlas.json` `releases` gives
  "Inkling-Small" and "GLM-5.3" an empty date); keep the formula guard (`csvCell`).
- `lineageLayout.ts`:
  - Fix the precedes bug: `computeUniverse` (213-215) and `layoutFamily` (467-468) link every consecutive
    version when `family.ordered`; links must come from `graph.edges` of type `precedes` (14 edges).
    CyberSecEval's list is [2, 3, 4, 1]; the layout must not draw 4 → 1.
  - Split `layoutUniverse` into per-sector steps callable across idle slices (same output, same digest).
  - The view box becomes −120 … 1,120 (span 1,240), so the sector arcs (`ARC_R` 505) and label plates
    (`ARC_R + 26`, today x −26 … 1,030 and y −30 … 1,026, `lineageLayout.ts:23, :120-121`) sit inside it.
    `HIT` follows the span: `Math.ceil((24 * 1240) / MIN_GRAPH_PX)` = 43 units (24 px at the 700 px
    minimum); the layout digest changes and the test records the new one.
  - Version chains point inward (today 23 beads sit on an 11-unit tangent step centred on the family,
    `BEAD_STEP` :33, :197-200, so 13 of them lie inside their own family's disc and the 14 links are hidden
    under the point): each multi-version family's beads run along the radius toward the empty centre,
    starting just outside the family disc, one bead every `HIT` units, bead r = 5 units. Measured at HEAD
    with a 43-unit step: the 8 chains end at radius 59-194 (Terminal-Bench 66, CyberSecEval 59); one
    neighbouring family point lies within half a step of an OSWorld bead and one pair of chains comes within
    a step of each other near the centre. The layout resolves each conflict (rotate the chain up to ±4° or
    nudge the neighbour in `relax`), and a test asserts none remains.
  - Labels: the `labelled` flag (`:166`, `:183`: every multi-version family plus the 12 largest per
    sector, 145 families, with no placement rule; measured at 12 px rendered with outward placement: 81
    label/label and 174 label/mark overlaps at 1,000 px, 173 and 277 at 700 px) becomes a greedy placement
    at the drawn size, per width bucket (700, 840, 1,000, 1,190 px), computed in the layout's idle slices:
    priority order = the 8 version families, then by records; try outward, then the two tangent sides; a
    label that would touch another label or a mark is not drawn. Every family keeps its name in its tip and
    accessible name.
  - L2: unversioned ports wrap into rows of at most 6 (today `L2.left + k * 150 * 0.6`, `:476`, makes
    DesignArena's 31 records an L2 3,090 units wide). Variant-of tracks get their own word label (today they
    use the track-of stroke, `:480`; `RELATION_STROKE` has 6 strokes, `:431-438`).
- Edge naming: member and hub records hang off their family with type `version-of` (benchmarkGraph.ts:690);
  the legend and accessible names call them "member record", never "version of".

**What the page shows (view `.lineage`, under App's header h1 "Benchmark graph").** A `SectionRail`
"Benchmark graph chapters" (5 cells; all rect reads batched before any style write, style.md §14) runs
beside the chapters, as on Overview and the Journal.

0. **Status line** (12px, `role=note`): `Catalog snapshot 6 Sep 2026 · version history imported
   21 Oct 2026 — an import date, not a check date.` (`atlas.stats.snapshot_date`,
   `families.json.historyImportedAt`). Never "checked", "as of", "now". The dossier never names a check
   date: `data/history/benchmark-families.json` holds 120 verification records with `checkedOn
   2026-10-22`, later than its `importedAt`, and `families.json` drops `checkedOn` (a gap noted for U-DATA).
1. **Chapter 01 — h2 "Universe"** (first heading). Not a `.cs-dither` section: its frame head and deck use
   the normal choreography, and the graph owns its arrival (Motion). Frame
   `01 :: UNIVERSE :: 363 FAMILIES :: 527 RECORDS`. Deck: "527 catalog records in 363 families, under 14
   capability domains. A record is one catalog entry — a dataset, suite, version, track, port, index or
   report-only evaluation — so records are not a count of independent benchmarks. Efficiency and robotics
   hold no family yet; 4 families are not yet placed in a domain."
   - **Size.** The graph is square with side `min(100cqi, 100svh − var(--topbar-h) − 96px)`, never below
     700 px (`MIN_GRAPH_PX`); at 1440 × 1000 the main column is 1,190 px wide (1440 − 202 rail − 2 × 24
     padding, `design-v2.css:982-987`), so a full-width square would start ~450 px down and never be seen
     whole. At container widths ≥ 1,200 px the deck and controls sit beside the graph.
   - **Marks.** 15 sectors from −90° in ontology order (unresolved last, labelled "Not yet placed"), 363
     family points sized by records (`nodeRadius`), 23 version beads on the 8 multi-version families in
     inward chains (Library work), each precedes link a 2-unit stroke in the domain ink with an 8-unit open
     arrowhead (14 links), the 3 related links as chords between family points, 37 cross-domain records as
     ghosts on L1. Date status on beads follows C-17; `sourcedOnly` beads (2 drawn versions, CyberSecEval 1
     and SimpleQA (original), both with confirmed dates) get the dashed outline and keep their date's fill.
     Beads are not separate Tab stops at L0 (the family's accessible name lists its versions with dates and
     status); at L1 and L2 versions are targets.
   - **Controls.** The domain chips are one `role="toolbar"` (roving focus) rendered as legend bars: the
     domain ink square, the name, an 8 px LCD bar of its family count scaled to the largest domain (safety,
     91; a geometric length only), and the words "45 families · 69 records" — so the chips are the filter,
     the legend and the compare chart of the domains at once. Pressed = LOCK underline. Two toggles: "Show
     single-record families" (default on), "Only families with versions". Filters change opacity only
     (1 / .55, R-12), never positions; a words line says what is dimmed ("Showing 8 of 363 families: those
     with more than one version").
   - **Levels (inside the chapter-01 frame, which keeps the Universe's size).** L1 domain board is an HTML
     `ol` (`DomainBoard.tsx`), one row per family (label, a small inline SVG chain, counts), in
     `sectorOrder`, rendered in chunks under `startTransition`, with heading e.g. "Agentic execution: 45
     families · 69 records"; its rows are buttons in one roving group (Up/Down, Home/End, Enter opens L2).
     L2 is the family dossier (item 6). A level taller than the frame scrolls inside it (a focusable region
     with an accessible name), so nothing below moves (`layoutDomainBoard` measured safety 91 rows → 4,504
     units, coding 2,464, agents 2,200).
   - **Below 700 px** (a container-size state, switched in a transition): chapter 01 is `OutlineList` —
     15 domain headings "50 families · 103 records" (or "No families yet"), each with its families and their
     version words. At ≥ 700 px no outline list is in the DOM; `#lg-every` is the equivalent (C-12.5).
2. **Chapter 02 — h2 "Version families on the release timeline"** (`VersionTimeline.tsx`). Frame
   `02 :: VERSION FAMILIES :: 8 FAMILIES :: 23 VERSIONS`. Deck: "8 families have more than one version in
   this snapshot. Each lane places a family's versions at their dates and links them in the curated
   version-number order; in every dated chain the two orders agree. Hollow marks are dates from one source
   only."
   - One lane per family, in this order: Terminal-Bench, ARC-AGI, OSWorld, τ-bench, AA Intelligence Index,
     CyberSecEval, AIME, Public Benefits Bench. Rule (pinned by a test): confirmed dates on the chain
     (descending), then dated chain versions (descending), then label. (Terminal-Bench 3 confirmed / 4
     dated, ARC-AGI 3/3, OSWorld 2/2, τ-bench 2/2, AA Intelligence Index 0/3, CyberSecEval 0/3 on its chain,
     AIME 0/0, Public Benefits Bench 0/0.)
   - Shared date axis (C-17): a 2019 stub, a marked scale break, then Oct 2023 – Sep 2026 with ticks per
     quarter. Each version is a bead at its date (C-17: day circle or month bar; hollow when single-source),
     linked to the next in curated number order by a `--line-mark` arc with an arrowhead. Measured: in every
     dated chain number order equals date order (Terminal-Bench 2.0 Nov 2025 → 2.1 May 2026 → 3.0 Jul 2026 →
     4.0 Aug 2026; ARC-AGI 2019 → 2025 → 2026; OSWorld, τ-bench, AA Intelligence Index, CyberSecEval
     2 → 3 → 4 likewise), so links never cross. CyberSecEval 1 (7 Dec 2023, outside the curated order) sits
     on the axis unlinked, labelled "Order not established for: 1". The 5 versions without a date (AIME's 3,
     Public Benefits Bench's 2) sit in an "Undated" gutter after the axis end, still linked in order. With
     the break, the tightest consecutive versions are 24.4 px (AA-II v4.1 → v4.1.1) and 26.1 px
     (Terminal-Bench 3.0 → 4.0) apart at 900 px, 16.3 / 17.4 px at 600 px: when two consecutive beads would
     be closer than 24 px at the drawn width, that lane falls back to its ladder list.
   - Words per version from `versionWords()` (e.g. "2.1 · ◇ 6 May 2026 (day, unverified)", "3.0 · Jul 2026
     (month)"); 3.0 also reads "formerly FrontierBench"; each date carries its `dateKind` word (paper /
     announcement / leaderboard launch). The ladder list (one per family: version words + shelf) is the
     table equivalent and the narrow-width form.
   - **"Mentioned, not confirmed" shelf** (plates in `--missing` ink with dashed outline, no links, never on
     an axis), from `unplacedVersions` (26 in 20 families), shown for these 8 families and for FrontierMath.
     The FrontierMath card sits directly after the Terminal-Bench lane (the owner's two named examples side
     by side):
     - FrontierMath card: the exact `frontierMathNote()` sentence "v2 is the only version in this snapshot.
       Later versions: not confirmed by a sourced check." then plates "v1 (original) — dated Nov 2024
       (confirmed); not confirmed as a separate version", "v3 — not checked; no date", "v4 — not checked; no
       date", and the track note "Tier 4 is a difficulty tier, not version 4".
     - Terminal-Bench: "1.0 — dated May 2025 (confirmed); not confirmed as a separate version".
3. **Chapter 03 — h2 "Release dates".** Frame `03 :: RELEASE DATES :: 268 DATED :: 149 FAMILIES UNDATED`.
   Opens with `CoverageStrip` "214 of 363 families have at least one date" (meta line: "61 with a confirmed
   date"). Deck: "268 dates across families, versions, tracks and ports, Feb 2018 to Sep 2026: 76
   confirmed, 183 unverified dates (one source), 9 dates where sources disagree. 80 dates are known only to
   the month. 149 of 363 families have no date at all; they are listed apart, never placed at the start of
   the axis. 97 of the dates belong to benchmarks catalogued only through a port: each is the benchmark's
   own date (paper or announcement), not the port's."
   - **Timeline:** date axis 2018-2026 (linear by month), rows by node kind or by domain (toggle), marks in
     the domain ink with C-17 encodings; `dateKind` by a shape legend (paper / announcement / leaderboard
     launch). Kind rows: "Family" (95), "Family, known through its port" (97: the 97 dated implementations
     of `kind: "implementation-only"` families, whose history notes say "The original benchmark
     (paper/repo) is the release event to date; the port's own addition date is a separate, later event.
     Neither was sourced."; drawn on the family's row with the words "<Family>, known here through its
     <port> port · benchmark date (<date kind>)", never as a port date), "Version" (33), "Track" (30),
     "Port" (13: the only implementation dates drawn as ports, each with its date kind).
   - **Chart: "Benchmark families by first dated appearance, per year"** (one count per family: its
     earliest dated family, version, track or port date). Single series in ember LCD inside
     `[data-single-series]` (the Overview "Evidence over time" recipe): the confirmed part as filled cells,
     the unverified or same-year-disputed part as a hollow dashed cap above; a family whose earliest date is
     disputed across years goes to a "years disagree" tally beside the chart; 2026 drawn with a dashed
     outline and labelled "to the 21 Oct import"; the 149 undated families as a column after a dashed
     divider. Counts at HEAD: 2018 3, 2019 5, 2020 3, 2021 4, 2022 4, 2023 16, 2024 51, 2025 57, 2026 68,
     years disagree 3 (KernelBench: 3 Dec 2024 or Feb 2025; LMArena: 3 May 2023 or Dec 2024; MCP Atlas:
     18 Dec 2025 or 31 Jan 2026) = 214, plus 149 undated. Words: "<n> families first dated in <year>". Note
     under the chart: "Dates of this catalog's families; earlier years hold only benchmarks still cited in
     2026 reports. A count, not a release rate." Kinds are never summed into one column.
   - **Table "Dated entries per year, by kind"** (the 268 dates, disputed-year rule: a disputed date counts
     in a year only when all its candidates fall in that year, else in "years disagree"): Family 1 / 0 / 1 /
     0 / 2 / 3 / 14 / 28 / 44, disagree 2; Family, known through its port 2 / 4 / 2 / 3 / 2 / 9 / 36 / 25 /
     14; Version 0 / 1 / 0 / 0 / 0 / 1 / 4 / 5 / 22; Track 0 / 0 / 0 / 0 / 0 / 3 / 4 / 9 / 13, disagree 1;
     Port 0 / 0 / 0 / 1 / 0 / 1 / 4 / 5 / 2 (columns 2018 … 2026). Totals 3 / 5 / 3 / 4 / 4 / 17 / 62 / 72 /
     95, years disagree 3 = 268.
   - Undated shelf: "149 families and 21 drawn versions have no date" with the list one disclosure away.
4. **Chapter 04 — h2 "First named in a report".** Frame `04 :: FIRST NAMED IN A REPORT :: <n> RECORDS`.
   Columns "Catalog records first named in a model report, by month" (Jun-Sep 2026; September dashed and
   labelled "through 10 Sep", the last imported report date). Tally (n + a + b = 527, pinned; 173 + 11 + 343
   at HEAD): "<a> catalog records named only in reports with no date (Inkling-Small, GLM-5.3); <b> never
   named in an imported report". Note "a count, not a ranking", and "Imported reports span 1 Jun 2026 to
   10 Sep 2026; 2 imported reports have no date; this is when a report first names a record, not a release
   date." Column aria-labels and the month list say "catalog record(s)".
5. **Chapter 05 — h2 "Every family"** — the table `#lg-every` (`.cs-table`), caption
   "363 families · 527 catalog records", rows `tr[data-family=<id>]`: Domain, Family, Kind, Versions
   (version words), Release date, Tracks, Implementations (ports), Records, Score cohorts, Reports,
   First/last named in a report. The Release date cell: the family's own date with its status (95
   families); else "No family date · <k> dated parts, earliest <date> (<part>, <date kind>, <status>)" (119);
   else "Undated" in missing ink (149). First/last named: a family whose records are named only in undated
   reports reads "Named only in an undated report" (2 at HEAD: audiomultichallenge, zai-code-bench; builder
   confirms), never "—". Sortable headers (`aria-sort`); a family name opens L2 and scrolls up to it.
6. **L2 family dossier** (`FamilyDossier`, opens on selection or `?family=<id>`): label, domain, kind
   (platform suite / implementation-only: "known here only through its ports"), maintainer, homepage; the
   chain (`layoutFamily`: row 0 versions, row 1 tracks, row 2 ports wrapped ≤ 6 per row, side column related
   and formerly), every edge with a 12 px word label ("track of", "variant of", "port", "formerly", "member
   record"; the dash pattern is secondary); each date with its words and, for unverified/disputed, why:
   "one source, no independent check"; for the 39 single-source dates with `dateBasis: "verifier-found"`,
   "found by the checker alone, one source"; "sources disagree: 27 Jan 2026 or Jul 2026"; a candidate with
   `sourceUrl: null` (MCP Atlas 31 Jan 2026, ScreenSpot-Pro 4 Jan 2025, Video-MME 3 Jun 2024, WorldVQA 28 Jan
   2026, NoveltyBench 9 Aug 2025, KernelBench 3 Dec 2024 and 14 Feb 2025) says "no source recorded". The
   "Mentioned, not confirmed" shelf; counts with units: "9 catalog records · 21 score cohorts · 129 score
   cells (14 of them in 2 score rows not linked to a record) · 16 reports · 55 model configurations"
   (Terminal-Bench); member records listed with links to the catalog inspector
   (`openDestination({view:"explore", params:{selected:<id>}})`); Benchmark intelligence link for the 3
   versions with `reviewIds`.
7. **Key** (`Key.tsx`): the C-17 marks in words (filled = confirmed, hollow = unverified (one source),
   dashed outline = known only from a sourced check (no catalog record of its own; its date keeps its own
   mark), ticks with a bracket = sources disagree, bar = month only), and only the lines the current level
   draws: L0 precedes (version-number order), related; L1 precedes, track of, port; L2 every label it draws
   (precedes, track of, variant of, subset of, port, related, formerly, member record).

**Exact words for counts (computed, never literal in code).** "363 families", "527 catalog records",
"8 families with more than one version", "23 versions", "268 dated entries", "76 confirmed",
"183 unverified dates (one source)", "9 dates where sources disagree", "80 dates known only to the month",
"149 families undated", "214 of 363 families have at least one date", "55 model configurations" (never
"models"), "129 score cells", "Exported 363 families as CSV".

**Data joins.** `families.json` (via `benchmarkGraph.ts`) ↔ atlas records (`catalog.ts`) ↔ score rows
(`modelScores`, counts only) ↔ reviews (`benchmarkReviews`, 3 versions) ↔ ontology domains. No availability.

**Arrival plan (C-12, measured).**
1. Mount (one task ≤ 50 ms): status line; chapter shells with frames and h2s whose counts come from
   `familySummary()`; graph box at its final size with a `role=status` region (empty at mount, then
   "Preparing the graph of 363 families"); the first 40 table rows from `familySummary()` (score columns
   filled when the graph exists, cells reserved at final width).
2. Idle slice A: `lineageGraph()` (derive ≈ 75 ms in Node; target ≤ 120 ms in the browser; split by stage
   if over).
3. Remaining table rows under `startTransition` in chunks of 80.
4. Idle slices B..: `layoutUniverse` per sector (≈ 82 ms total in Node), then label placement for the
   current width bucket.
5. SVG render under `startTransition`; in the same commit the graph becomes focusable and carries
   `data-graph-ready`.
6. Chapters 02-04 derive when within 1.5 viewports or at idle (each ≤ 100 ms); a deep link or a
   SectionRail jump derives the target chapter first, then scrolls.
7. When every slice has run, `.lineage` carries `data-stage="complete"` (≤ 2 s after `data-view-ready`).
Export works from the moment the view signals export-ready (§3.1 Work 5): on click it calls
`familyRows(lineageGraph())` (memoised; derives synchronously if slice A has not run, ≤ 120 ms).

**Motion design.**
- Chapters 02-05 are `section.lg-chapter.cs-dither` (dither arrival through CHOREOGRAPHY, late via
  `revealLate`). Chapter 01 is a plain section (Item 1); its graph owns its arrival.
- Universe arrival (`[data-arrival]`, once per mount, ≤ 900 ms): plays once, the first time at least half
  of the graph box is in view after the SVG has committed; focus entering the graph, a level change or a
  deep link before then leaves it at rest. Schedule: sector arcs 0-360 ms (16 ms stagger, each
  `stroke-dashoffset` in `steps(8)` over 120 ms); family points 240-600 ms in 4 batches by the kit's
  `bayerAt()` of each point's 4 px cell (`steps(1)` opacity); precedes links 600-780 ms, all chains together,
  60 ms per link in chain order; labels 780-900 ms (`steps(3)`). Marks carry values only through position
  and size, which never animate.
- Level changes (≤ 340 ms, `--ease-standard`): L0 → L1, the Universe zooms toward the chosen sector's
  centroid (scale 1 → 1.6, opacity 1 → 0, 200 ms) while the first 8 rows arrive by `min(i,8)*30ms` (total
  ≤ 340 ms); L1 → L2 the same from the row's bounding box; back reverses in 200 ms. Focus moves in the same
  commit as the level change; key handlers act on the new level at once and never wait for an animation.
- Focus/hover: `TargetLock` reticle on the focused node (140 ms glide), `.cs-tip` with every fact in words.
- Chapter 02 lanes and chapter 03 marks sweep left → right on the chapter's arrival
  (`.reveal-in:not([data-grown])`), `steps(12)`, spread ≤ 320 ms; per-year columns `steps(12)`. Content
  that mounts after its chapter revealed appears at rest (C-11). The chapter-03 kind/domain regroup tweens
  marks in data space (C-11, `tween.ts`), or swaps at once when more than 100 marks move.
- Reduced motion: no arrival, no zoom, no tween, no sweep; levels swap instantly.

**Keyboard path (C-18).** Tab stops: header actions → domain toolbar (one stop) → the two toggles → the
graph (one stop, roving `tabindex`) → … → table. The SVG is `role="group"` named "Universe: 15 domains,
363 families"; sectors and focusable families are `role="button"` hit shapes (≥ `HIT`), `aria-describedby`
the Key. In the graph: arrows move between targets (`nextTarget`), Home/End first/last, Enter or Space
opens (domain → L1, family → L2), Escape goes up one level and restores focus to the item opened from; a
visible "Back to Universe" / "Back to <domain>" button does the same. An `aria-live=polite` line (empty at
mount) announces "Agentic execution: 45 families · 69 records". Every focusable node's accessible name
says the family, domain, records, versions and dates with status. `?family=` deep link opens L2 and
focuses the dossier heading. The graph is not focusable before layout (C-12.4). Chapter 02 lanes: one Tab
stop; arrows move along a lane's beads, Up/Down across lanes; Enter opens that family's L2.

**Table/list equivalents.** Universe → `#lg-every` (≥ 700 px) or `OutlineList` (< 700 px), never both in
the DOM; version timeline → a ladder list per family (version words + shelf); release timeline → "Every
dated entry" table (268 rows: entry, kind, family, date, precision, status, date kind, source host) in a
disclosure, plus the undated list; per-year chart → the same counts as a `dl` plus the by-kind table;
chapter 04 → month list.

**Acceptance criteria.**
- A-U16-1 First heading h2 "Universe"; header actions present; status line text exactly as in item 0.
- A-U16-2 Export downloads `unibench-benchmark-families.csv` with header
  `Domain,Family,Kind,Versions,Release date,Date status,Earliest dated part,Tracks,Implementations,Records,Score cohorts,Reports,First named in a report,Last named in a report`
  (order fixed by the test), 363 data rows (95 with a Release date, 119 with only an Earliest dated part,
  149 with neither), no cell starting with `=`, `+`, `@`, `-` unescaped; status "Exported 363 families as
  CSV" in `.lineage [role=status]`.
- A-U16-3 Universe draws 15 sectors, 363 family points, 23 beads, exactly 14 precedes links (no
  CyberSecEval 4 → 1); beads `HIT` units apart along the radius, none inside a family disc, no bead's hit
  circle overlapping another family point's or another chain's bead; each link ≥ 24 px centre to
  centre at the drawn size (43 units = 24.3 px at the 700 px minimum); sector arcs and label plates inside the view box; `layoutDigest` changes only by the bug fix, the
  view box and the chain and label placement (the test records the new digest).
- A-U16-4 Chapter 02 shows the 8 lanes in the stated order with the words above; Terminal-Bench reads 2.0,
  2.1 (unverified, hollow), 3.0 (formerly FrontierBench), 4.0, linked in that order; beads sit at their
  dates; links never cross; no undated version is on the axis (5 in the gutter); CyberSecEval 1 is unlinked
  with its words; FrontierMath shows only v2 plus the exact note and three shelf plates, directly after the
  Terminal-Bench lane; no shelf plate has a link or an axis position.
- A-U16-5 Chapter 03 counts equal `families.json` (268 / 76 / 183 / 9 / 80 / 149; 214 with a date, 61 with
  a confirmed date); the per-year families chart and its `dl` give 3 / 5 / 3 / 4 / 4 / 16 / 51 / 57 / 68,
  years disagree 3 (KernelBench, LMArena, MCP Atlas named), 149 undated; the by-kind table gives the
  numbers above; no implementation-only family's date is labelled as a port date; no undated item is drawn
  at the axis origin; disputed items are never a single point; month items are bars.
- A-U16-6 Chapter 04: n + a + b = 527 (173 + 11 + 343); September is dashed "through 10 Sep"; words say
  "catalog records".
- A-U16-7 No "benchmarks" next to a record count; no "checked" near the import date or in the dossier;
  `Counts.models` printed as "model configurations"; no "observations" beside "cells" for one count (truth
  audit + e2e words test).
- A-U16-8 Keyboard: Tab into the graph, arrows to Agents, Enter → L1 "Agentic execution", arrows to
  Terminal-Bench, Enter → L2 "Terminal-Bench", Escape → L1 with focus on the Terminal-Bench row, Escape →
  L0 with focus on the agents sector; nodes are reachable with `getByRole("button")`; a key pressed during
  a level transition acts on the new level. The committed e2e runs at 1×, waits on `data-graph-ready` with no
  fixed sleeps, and passes 3/3 alone (`nice -n -15`, machine load < 4). The 6× CPU-throttle proof (3/3) is a
  §6.5 harness run on the preview build, recorded in the unit's notes.
- A-U16-9 At 320, 375, 768, 1440: no page overflow, text ≥ 12px, targets ≥ 24px (hit shapes, no `exempt`),
  `.cs-table td` ≥ 14px, h1 within its column (cosmic-shell 457-484 stays green); below a 700 px container
  the outline list replaces the graph and `#lg-every` and the outline list are never both present at one
  width.
- A-U16-10 After `data-stage="complete"`, audits clean on `.lineage`: `amberScan`, `chromeOnDataScan`
  (domain inks on `[data-series]`), `cursorShape`, `weightAudit`, `textFloor`, `contrastOf` (marks ≥ 3:1,
  text ≥ 4.5:1, unfiltered and with "Only families with versions" on), `overlaps` (no drawn label over a
  label or a mark at 1440 and 320), focus by pixels (C-6a), `reducedMotionPass` (both), `sampleFrames`
  (still after 14 s), the C-17 `data-mark` geometry.
- A-U16-11 Arrival (R-18 on the preview build, 6 runs): median per-run longest task after the view's mount
  mark < 200 ms, none > 250 ms; nav → h2 "Universe" median within the PIN-LAZY HEAD stub's nav → h2 + 100
  ms; nav → enabled "Export families (CSV)" within the same bound; nav → `data-stage="complete"` median ≤
  `data-view-ready` + 2 s.
- A-U16-12 Budgets: lineage chunk ≤ 70 kB gz (lost round: 34.0), lineage arrival JS ≤ 110 kB gz, lazy CSS
  lineage ≤ 20 kB (lost: 14.4), every-page CSS and entry JS unchanged from the PIN-LAZY HEAD (± 0.1 kB),
  `families.json` unchanged.
- A-U16-13 Deep link `?view=lineage&family=frontiermath` opens L2 FrontierMath with the note; the URL
  keeps `family=` through level changes and drops it on Back to Universe.
- A-U16-14 cosmic-foundation (with P-U16-3), overview.spec 561-572, cosmic-shell 457-484 green.
- A-U16-15 R-15 id-set check: graph (or OutlineList) `[data-family]` ids = `#lg-every tbody
  tr[data-family]` ids (363); the precedes order shows in each row's Versions words.

**Tests to add or change.**
- `tests/benchmark-graph.test.ts`: rename assertion to `historyImportedAt`; `familySummary()` equals the
  graph's counts; `unplacedVersions` carried (FrontierMath v1/v3/v4 with existence); CSV header and 363
  rows with 95 / 119 / 149; `namedUndated` on 11 records (173 / 11 / 343); `Counts.models` documented as
  configurations; the disputed-year rule; the per-year family counts and the by-kind table.
- `tests/lineage-layout.test.ts`: links equal precedes edges (14), CyberSecEval has no 4 → 1; the steps
  cover the sectors exactly once, no step lays out more than one sector, and joining the steps gives the
  one-shot digest; the bead clauses of A-U16-3 replace the "11 units apart" pin (`:79-87`, which asserted
  the stub geometry the real view retires); placed labels never intersect each other or a mark at 700, 840
  and 1,000 px; label plates inside the view box. No new wall-clock assertion (the existing `< 200 ms` at
  `:112-114` stays).
- `tests/lineage-words.test.ts`: every sentence in `words.ts` against fixtures, including the status line,
  the shelf plates, the domain heading "50 families · 103 records", the chapter 04 tally, the
  implementation-only words, the verifier-found and no-source words, the Release date cell forms.
- `tests/e2e/benchmark-graph.spec.ts`: first paint order (h2 and table rows before the SVG); words
  (comparing to literal phrases, not only to the helpers); keyboard path (A-U16-8); export; deep link;
  filters never move positions (bounding boxes equal before/after); 320/375/768/1440 layout; audits
  (A-U16-10); focus pixels; reduced motion both triggers; "Mentioned, not confirmed" plates have no links;
  R-15 id sets; C-17 geometry.

**Budgets.** Lineage chunk 70 kB gz; lineage arrival JS 110 kB gz; lazy CSS 20 kB; `families.json` 180 kB
(no new fields; the dossier's extra fields are already in the file); zero every-page CSS; zero entry JS.

**Risks.** Derivation pulls `catalog`, `modelScores`, `benchmarkReviews` and `cohort` — all in the entry
today, so they cost the lineage chunk nothing; if a later pin moves Model scores out of the entry, they may
follow into the lineage chunk (re-measure then). Label crowding: the greedy placement drops labels rather
than overlapping them, and the accessible name always carries them. The inward chains reach radius 59 at a
43-unit step; nothing else may be drawn in the centre.

**Lessons applied.** The 1.7 s arrival task (staged arrival, measured gate, `data-stage`); the keyboard
race (no focus targets before layout, ref-read handlers, stable keys, focus moves in the level's commit,
6× throttle proof in the harness); "checked through" → import words and the field rename; "benchmarks" →
"catalog records"; bare numbers → "N families · M records"; unverified dates use the hollow C-17 marks, not
the confirmed solid span; the lost round's chapter-02 leader lines (knotted at 320 px, Terminal-Bench 4.0
unlabelled) are gone: beads sit on the axis and narrow lanes fall back to the ladder list; chapter 04 frame
label fits at 320 (shorter label on narrow containers via a container query, never a cut "REF+").

---

### 3.3 U17 Model releases (view=launches)

**Goal.** Every model in the release ledger on a timeline by release date, same-period release counts
compared in the right unit and only where the survey covers both periods, every provider's survey state
shown per period, API status joined truthfully, charts, motion, CSV export, table equivalent.

**Owner files.** `src/components/launches/**` (ModelReleasesView.tsx replaces the 51-line stub),
`src/cosmic/pages/launches.css`.
**New files.** In `src/components/launches/`: `ledgerModel.ts` (pure helpers: partial periods, survey
state per provider and period from `survey-gaps.json`, joins, words; lives here so it rides the `launches`
chunk, not the entry), `Intro.tsx` (story band), `Timeline.tsx`, `SamePeriod.tsx` (dumbbells),
`QuarterGrid.tsx` (provider × quarter grid), `Cadence.tsx`, `ReleaseTable.tsx`, `Controls.tsx`, `tween.ts`
(SVG data-space tween, C-11), `launches.css`. Data: `data/releases/survey-gaps.json` (hand-curated, below).
Tests: `tests/launches.test.ts`, `tests/e2e/model-releases.spec.ts`.
**Pins.** P-U17-1 App.tsx `viewTitles.launches[1]` (346-349) → "Model releases from sourced history, by
provider and date, each with its source and whether the date was independently checked." (drops the claim
"whether the model is still on the API"). P-U17-2 App.tsx `viewSources.launches` (365) →
`"data/releases/ledger.json"`. P-U17-3 App.tsx status pill (1090-1124): for `launches`, label
"Release ledger", value "Snapshot" (the ledger's build and import dates are in the view, each named; the
registry's 19 Sep 2026 applies only to 21 registry days). P-U17-4 cosmic-foundation: its own line of the
`firstHeading` map → `launches: "The release ledger"`; its own test "the Model releases export action"
(from P-LAZY-1's split) expects the download `unibench-model-releases.csv` and the status
`/Exported 415 models as CSV/` once the button has no `aria-disabled`.

**`data/releases/survey-gaps.json`** (new, ≤ 10 kB): `{schemaVersion:1, from:"data/history/coverage.json",
providers:{<15 providers>: {decision:"gaps"|"none-stated", scope?: string, gaps:[{from, through,
kind:"not-surveyed"|"partly-surveyed", quote}]}}}`. Every `quote` is a verbatim substring (≤ 160 chars) of
that provider's gap notes in `data/history/coverage.json`; every provider has a decision. The ledger
builder is not changed; `ledger.json` `coverage.*` gives every provider `surveyedFrom 2023-01-01` and
`surveyedThrough 2026-10-21`, so `surveyed()` and `countsBy()` (`src/lib/releases.ts:469-476, 506-563`)
mark every cell counted and must not be used for survey state.
- **Rule.** A note that names a release missing for want of a date, with a month or year, marks that
  provider partly surveyed in that period; a stated coverage cut-off marks it not surveyed after the cut-off;
  items a note explicitly classifies as not releases (feature upgrades, products, agents, low-reliability
  claims "not added") create no gap. "none-stated" is allowed only when every named item is in the ledger
  (dated or undated), and the unit test checks that by name.
- **Minimum content, from the notes** (the builder reads all 15 providers' notes, applies the rule and
  records each decision; the orchestrator reviews the file in the truth audit):
  - DeepSeek: not-surveyed 2023-01-01..2024-07-24 ("DeepSeek before 2024-07-25 is missing") and
    2026-09-13..2026-10-21.
  - Moonshot AI: not-surveyed 2026-09-13..2026-10-21; partly-surveyed 2023 ("moonshot-v1 API launch
    (2023)").
  - Mistral AI: not-surveyed 2026-09-13..2026-10-21; partly-surveyed Dec 2023 ("first Mistral Medium
    (2312") and Aug 2026 (the 2026-08-11 post "content not read").
  - MiniMax: not-surveyed 2026-09-13..2026-10-21; partly-surveyed 2023-01-01..2026-01-26 ("The IR list
    snapshot starts 2026-01-27").
  - NVIDIA, Tencent, Xiaomi, Thinking Machines Lab (one batch): not-surveyed 2023-01-01..2026-05-31 ("A
    follow-up run with search budget is needed to cover 2023-01-01..2026-05") and 2026-09-21..2026-10-21
    (rows come from pages "retrieved 2026-09-12/20"); partly-surveyed 2026-06-01..2026-09-20 (rows only from
    pages retained in the repo).
  - Alibaba: partly-surveyed 2023-01-01..2026-05-14 (the Qwen AI platform launched 2026-05-15; earlier API
    launches "are not covered").
  - Z.ai: partly-surveyed over the whole window ("Not dated (need search)").
  - SpaceXAI: partly-surveyed 2025-08-01..2025-08-31 ("Grok 2.5 open weights (Aug 2025)", not in the
    ledger).
  - Google: partly-surveyed 2024-12-01..2024-12-31 ("gemini-exp-1206", not in the ledger); `scope`: "Imagen,
    Veo, Lyria, Gemini Embedding, TTS and Live/audio-native models are out of scope for this LLM batch".
  - Anthropic, Meta, OpenAI: none-stated if the name check passes (their named undated models are in the
    ledger's undated tally; OpenAI's "Not recorded as releases" list is a classification, not a gap).
  - `scope` also for Alibaba/Z.ai ("out of this batch's Qwen/GLM scope"). Scopes print under the deck.
  With this list, the default comparison (Q3 2026 vs Q3 2025) compares Anthropic, Google, Meta and OpenAI:
  "Total, 4 providers: 33 vs 16 models, +17 vs Q3 2025" (Anthropic 5/2, Google 9/6, Meta 7/0, OpenAI 12/8).
  The page computes the set; A-U17-4 pins whatever the reviewed file gives.

**What the page shows (view `.launches`).** A `SectionRail` "Model releases chapters" (6 cells; reads
batched before writes) runs beside the chapters.
0. **Status line:** "Ledger built 22 Oct 2026 from sourced history imported 21 Oct 2026 — build and import
   dates, not check dates." (`ledger.builtAt`, `ledger.historyImportedAt`.)
1. **Intro band** (`CosmicBackdrop variant="field"`, `beacons` = models placed (confirmed) between 22 Sep
   and 21 Oct 2026, `release`; copy is `[data-fx-exclude]`): "<n> models placed between 22 Sep and 21 Oct
   2026, from the <k> providers surveyed through that window (<names>); <names> were not surveyed after
   <12 or 20 Sep 2026>." At HEAD n = 10 (Anthropic 3, OpenAI 3, Google 2, Meta 2); 4 of the 10 rest only on
   secondary pages and carry the halo (R-2). Computed from `survey-gaps.json`. If the atom/beacon cap is
   hit, the band says so in words (`drawnAtom()` rule).
2. **Chapter 01 — h2 "The release ledger"** (first heading). Frame
   `01 :: RELEASE LEDGER :: 415 MODELS :: 502 ENTRIES`. `CoverageStrip` "308 of 415 models have a confirmed
   release date" (`datedCount`). Deck: "22 more have a date from one source only (unverified); they appear
   only when you include them, and stay apart. 56 of the 308 rest only on secondary pages. Not on the
   timeline: 10 where sources disagree, 28 with no release date (only a paper, preview or other date), 47
   with no date found. Survey window 1 Jan 2023 to 21 Oct 2026 (the import date); nothing earlier was
   surveyed. For <k> providers the newest source read is from 12 or 20 Sep 2026, and ten providers' batches
   ran without web search; the timeline and the grid mark each provider's gaps. 13 model configurations are
   folded into 5 models and never counted. 502 entries include 51 previews, 18 snapshots and 18 variants,
   counted only when you include them." Then the providers' `scope` lines.
3. **Chapter 02 — h2 "Timeline".** Frame `02 :: TIMELINE :: <n> <UNIT> PLACED` (308 MODELS by default).
   - 15 provider lanes (provider ink + name + `CompanyMark`), ordered by first confirmed placement: OpenAI,
     Anthropic, Google, Meta, Mistral AI, SpaceXAI, DeepSeek, Moonshot AI, MiniMax, Z.ai, Alibaba, NVIDIA,
     Tencent, Thinking Machines Lab, then Xiaomi (no confirmed placement; its lane says so).
   - Day axis over the survey window (1 Jan 2023 – 21 Oct 2026), so Jan-Feb 2023 (surveyed, no confirmed
     release) shows as a true empty stretch, with a dashed "data ends 21 Oct 2026 (import date)" rule (C-17).
   - Marks (C-17): filled confirmed; hollow unverified only when "Include unverified" is on; 19 month-only
     placements as month bars; the halo on the 56 secondary-only confirmed dates. Within a lane, marks
     closer than one mark width stack upward in up to 4 tiers; a fifth becomes a "+n" plate (count in
     words in its tip). Lane height follows its deepest stack. (Measured at 940 px: 123 of 276 consecutive
     same-lane pairs closer than 8 px, runs of up to 8 for Mistral AI, 7 OpenAI, 6 Alibaba.) Every
     focusable mark or plate has a ≥ 24 × 24 px hit shape (C-18).
   - Survey state from `survey-gaps.json`: `not-surveyed` spans hatched in `--missing` with the words "Not
     surveyed" on the lane; `partly-surveyed` spans with a dashed under-rule and "Partly surveyed".
   - Tallies after the axis as a 3-column numeric block with one header row ("Sources disagree · No release
     date · No date"), one row per lane.
   - Controls (`Controls.tsx`): unit (Models / Announcements), Include previews, snapshots, variants (unit
     word becomes "entries"), Include unverified, provider filter, year range.
   - Hover/focus: `TargetLock` + tip: name, provider, date at its precision, date kind, check words
     (`checkWords()`; "confirmed from secondary sources only" where it applies), first source host and its
     type ("primary" / "secondary" / "source type not recorded" for the 4 untyped first sources: Grok 4.5,
     code-bison, code-gecko, codechat-bison), Model Card link if any.
   - Below 600 px the timeline sits behind a disclosure "Show the timeline (scrolls sideways)", and the
     per-quarter chart and the table lead.
4. **Chapter 03 — h2 "Same period, compared".** Frame `03 :: SAME PERIOD :: <PERIOD> VS <PERIOD>`.
   Controls: period (Quarter, default / Year / Month); against (Same period a year earlier, default /
   Previous period); "Complete periods only" (default on). Default: Q3 2026 vs Q3 2025.
   - A provider is compared only if neither period overlaps one of its `not-surveyed` or `partly-surveyed`
     spans; otherwise its row reads "Partly surveyed in Q3 2026" / "Not surveyed in Q3 2025" and it is left
     out of the total. The total row lists who is left out, in this form (every number computed):
     "Total, <k> providers: <a> vs <b> models, <signed difference> · left out: <provider> (partly surveyed
     in Q3 2025), …".
   - The current period is partial: "Q4 2026 (through 21 Oct): 5 models — incomplete, not compared". With
     "Complete periods only" off, an equal-span comparison is offered in whole months only:
     "Jan-Sep 2026 vs Jan-Sep 2025" (month-only dates force month boundaries).
   - Words are signed counts only, computed (`differenceWords`): e.g. "+17 vs Q3 2025" over the compared
     set, "No change vs Q3 2025", "Not surveyed in Q3 2025"; never percentages, shares or averages.
   - **(a) "Models placed per quarter"** — single-series LCD columns in `[data-single-series]`, Q4 2026
     dashed and labelled "through 21 Oct", unverified counts as a hollow cap only when included. Every
     quarter in which any provider is not or partly surveyed carries a fixed 8 px dashed `--missing` cap
     (its height is not a count); its tip, accessible name and the `dl` row name those providers ("not
     surveyed: …; partly surveyed: …"). No quarter is fully surveyed for all 15 providers, and the deck
     says so. Columns are not buttons; their counts are in the `dl`.
   - **(b) Dumbbells, one row per provider** (the owner's same-period comparison): one count axis; a small
     filled square for the comparison period and a filled circle for the current period, both in the
     provider ink, joined by a `--line-mark` rule; column heads name the periods ("■ Q3 2025 · ● Q3 2026");
     the signed difference in words at the row end ("+3 vs Q3 2025"); rows sorted by the signed difference;
     left-out providers as rows with a dashed `--missing` band and their words ("Not surveyed in Q3 2025").
     Each row is a button (C-15): it sets the Every entry table's provider filter to that provider and
     scrolls to the table, with the filter stated in words. Measured Q3 2025 / Q3 2026 (confirmed models):
     Alibaba 0/11, Anthropic 2/5, DeepSeek 2/2, Google 6/9, Meta 0/7, MiniMax 0/3, Mistral AI 10/3, Moonshot
     AI 2/1, NVIDIA 0/1, OpenAI 8/12, SpaceXAI 2/6, Tencent 0/2, Thinking Machines Lab 0/1, Z.ai 0/2.
   - **(c) "Releases per provider and quarter"** (`QuarterGrid.tsx`, replaces the running totals: fifteen
     step lines measured as a knot, seven end labels within 7 counts of each other on a 0-69 scale, and
     `cumulative()` starts every line at the uniform 1 Jan 2023): a `table` with 15 provider rows (row
     headers with ink square and name; each row header is a button like (b)) × 16 quarter columns (Q1 2023 –
     Q4 2026). Each cell prints its count over an ember LCD fill scaled to the grid's maximum (one series,
     inside `[data-single-series]`); a surveyed zero prints "0"; not-surveyed cells are hatched in
     `--missing` with "—" and the words in their accessible name; partly-surveyed cells keep their count
     with a dashed under-rule and "partly surveyed"; Q4 2026 column outlined dashed "through 21 Oct". The
     two periods being compared carry the LOCK dashed underline on their column heads. The grid is its own
     table equivalent. `cumulative()` and `cumulativeTotal()` are not used on the page.
5. **Chapter 04 — h2 "Gaps between releases".** Per provider, one mark per gap in days between consecutive
   confirmed day-precision placements (`cadence()`), a dot strip with the name; a gap whose span overlaps a
   `not-surveyed` or `partly-surveyed` span of that provider is drawn hollow with the words "spans a survey
   gap" (`cadence()` itself has no survey check, `releases.ts:753-781`). "No average is drawn."
6. **Chapter 05 — h2 "Every entry"** — `ReleaseTable` `#rl-every` (`.cs-table`), caption
   "415 models" (or "502 entries" with all units). Rows `tr[data-release=<id>]` from `releaseRows()`
   (confirmed newest first, then unverified, rejected, unplaced, undated): Provider, Model, Unit, Release
   date (own precision: "12 Oct 2026" / "Mar 2026"), Date kind, Check (`checkWords`, plus "confirmed from
   secondary sources only" where it applies), API status, Sources (links, host and type shown), Model card.
   Rows without a date are last, with the reason. All rows of the current filter are in the DOM (chunked
   render).
   - **API status column** header "API status (sourced history)"; under the caption the freshness words
     (`freshness().words`: today "Seeded from sourced history on 22 Oct 2026; the scheduled monitor has not
     run yet."). Join per entry: `availabilityFor(model.id)`, then the Model Card id, then
     `lifecycleForLedger(model.apiIds)` (first-party only). One row → `AvailabilityTag` without `dense`
     (`dense` returns nothing for a plain available row, `AvailabilityTag.tsx:50-51`, which would read as a
     missing cell), so an available row prints "Available"; several rows that agree → one tag; rows that
     disagree → one tag per API id with the id in `code`. A row with status `unknown` → "Not checked" (`?`);
     no row → "No availability entry" (`?`, U17's own words); never "Available" without a row, and no status
     cell is empty. Expected at HEAD: default rows (415 models) — 109 carry a status (retired 48, deprecated
     40, available 21), 55 not checked, 251 no availability entry; all units (502) — 146 carry a status
     (retired 76, deprecated 46, available 24), 66 not checked, 290 no availability entry. Retired reads
     "Unavailable · retired <date>" when the date is exact; "Last supported" never appears (0 rows have it).
     The routing and passed-date qualifiers use P-AV-1's words. Never "still on the API", "no longer
     served", "now".
   - **Model card column:** 68 entries link (`unibench:open-model-card`; 59 models, 3 variants, 3 snapshots,
     3 previews); the rest print "—" with `.cs-sr` "No model card". The caption, computed for the rows
     shown: "A linked name opens its model card; <k> of <n> <unit> have none." (default: "356 of 415 models
     have none"; all units: "434 of 502 entries have none").
   - Deep link `?view=launches&rlRelease=<ledger id>` first switches on the toggle the entry's unit needs
     (Include previews; or Include snapshots and variants), clears the provider filter and the year range
     (the unit words change with the toggle), then scrolls to the row, gives it the LOCK left edge and
     focuses it. (U13's Unavailable links include previews, snapshots and variants: over all 252
     availability entries the non-model `ledger:` links are 39 — snapshot 13, preview 20, variant 6 — and
     `releaseRows()` skips them unless toggled, `releases.ts:407-411`.)
7. **Export** "Export ledger (CSV)" → `releasesCsv(releaseRows(ledger, options))` →
   `unibench-model-releases.csv`; status "Exported <n> <unit> as CSV" ("Exported 415 models as CSV" by
   default). `releases.ts` is not edited.

**Data joins.** `loadLedger()` (release-ledger chunk, 49.9 kB gz) ↔ `survey-gaps.json` ↔
`src/lib/availability.ts` (eager rows; read only) ↔ `providerColor()` ↔ Model Card ids
(`catalog.modelCard`). `releases.ts` must not import availability (pinned by `tests/releases.test.ts`);
the join lives in `ledgerModel.ts`.

**Arrival plan.** Mount: status line, h2 and chapter shells, intro words (counts from `ledger-index.json`
`counts` via `loadLedgerIndex()` if the full ledger is not yet parsed — both are lazy); then the ledger
loads and decodes (one task, measure; split decode if > 120 ms); period counts and survey states for every
period computed once (memo) in an idle slice; table rows in chunks of 100 under `startTransition`;
timeline SVG (focusable with `data-graph-ready` in the same commit) and charts in idle slices; chapters
03-04 when within 1.5 viewports (a deep link derives its target first). Blocks that mount after the ledger
arrives call `useRevealLate`; content that mounts after its chapter revealed appears at rest. When every
slice has run, `.launches` carries `data-stage="complete"` (≤ 2 s after `data-view-ready`). Export is
enabled when the view signals export-ready and awaits the ledger promise on click.

**Motion design.**
- Chapters `.cs-dither`; intro band per `CosmicBackdrop` rules (settles 8 s after input; one still frame
  under reduced motion).
- Timeline: on the chapter's arrival, marks sweep in by date left → right, `steps(12)`, spread ≤ 480 ms;
  lanes reveal top → bottom `min(i,8)*30ms`. Toggling a unit or "Include unverified" tweens marks in data
  space (C-11, `tween.ts`, ≤ 340 ms; more than 100 moving marks swap at once); added marks fade in
  `steps(3)`; removed marks fade out; the frame count updates at once (no count-up of a changed value).
  The table's rows use `useFlip` (HTML).
- Columns grow with `steps(12)` on arrival and `steps(8)` 240 ms on period change; dumbbell marks move to
  their new counts in `steps(6)`; grid fills grow with the chapter's arrival (`steps(8)`).
- Reduced motion: everything final at once.

**Keyboard path (C-18).** Controls in order; the timeline is one Tab stop with roving focus over marks and
plates (arrows along a lane, Up/Down across lanes, Home/End); Enter on a mark focuses its table row;
Enter on a plate lists its models in the tip and moves focus to the first of them in the table; the tip
follows focus. Dumbbell rows and grid row headers are buttons with full accessible names ("Anthropic: 5
models in Q3 2026, 2 in Q3 2025, +3") that set the table's provider filter. Table: sortable headers with
`aria-sort`; filter and search; `rlRelease` deep link focus.

**Table/list equivalents.** Timeline → `#rl-every`; per-quarter chart → a `dl` (period, count, survey
words); dumbbells → a table "Same period, compared" (provider, period, comparison, difference words,
survey state); the grid is its own table; cadence → per-provider list of gaps in days with the
survey-gap words.

**Acceptance criteria.**
- A-U17-1 First heading h2 "The release ledger"; status line exact; frame counts 415 / 502.
- A-U17-2 Default counts equal `ledger-index.json` `counts` (308 / 22 / 10 / 28 / 47); per year confirmed
  2023 25, 2024 52, 2025 106, 2026 125; per quarter Q3 2025 32, Q3 2026 65, Q4 2026 5 (partial). No column,
  grid cell, dumbbell or cadence mark counts a provider in a period its survey state marks not or partly
  surveyed without saying so; a unit test mutates a gap in a fixture and the words change.
- A-U17-3 Unit words follow the toggles: "models" (default), "announcements" (244 behind the 308),
  "entries" with any of previews/snapshots/variants on; never "models" for 502.
- A-U17-4 Every `survey-gaps.json` quote is a verbatim substring of `coverage.json`; every provider has a
  decision; every "none-stated" provider's named items are found in the ledger by name; no compared cell
  overlaps a gap span; totals list every left-out provider; the default compared set and totals equal the
  file's computation (with the minimum list: Anthropic, Google, Meta, OpenAI; 33 vs 16, +17).
- A-U17-5 The partial current period is never compared; equal-span mode uses whole months.
- A-U17-6 No export name or on-screen word matches `percent|share|average|mean|median|ratio` (labels) and
  the lib keeps the export-name ban.
- A-U17-7 Month-only placements are bars, never on a day; rejected/unplaced/undated never on the axis; the
  56 secondary-only confirmed placements carry the halo and the words in tip, accessible name and Check
  cell; no first source without a type is given one.
- A-U17-8 API status join counts equal the data (default 109 / 55 / 251; all units 146 / 66 / 290); no
  status cell is empty; "No availability entry" only for rows without an entry and "Not checked" only for
  `unknown` rows; no "Available" for an entry without a row; no "Last supported"; the freshness words come
  from `freshness()`; no "now/currently/still/no longer served/awaiting" anywhere on the page, with all
  units on (the routed DeepSeek rows included).
- A-U17-9 Model card links: 59 in the default rows, 68 with all units; every other row prints "—" with its
  sr text; the caption sentence exact for both.
- A-U17-10 Export downloads `unibench-model-releases.csv` (10 columns per `releasesCsv`), 415 data rows by
  default, 502 with all units; formula cells guarded; status words exact.
- A-U17-11 `rlRelease=<id>` focuses the row for a model, a snapshot and a preview id (each switching on its
  toggle and clearing filters; U13 depends on it).
- A-U17-12 After `data-stage="complete"`, at 320/375/768/1440: no page overflow (the timeline scrolls inside
  a focusable frame below its minimum width; below 600 px it is behind the disclosure), text ≥ 12px,
  targets ≥ 24px (hit shapes, no `exempt`), `.cs-table td` ≥ 14px, no two drawn timeline marks of one lane
  overlap; audits clean on `.launches` (as A-U16-10, with provider inks on `[data-series]`, ember only inside
  `[data-single-series]`, contrast unfiltered and with a provider filter on, focus by pixels).
- A-U17-13 Arrival (R-18): median per-run longest task after the mount mark < 200 ms, none > 250 ms; nav →
  h2 within the PIN-LAZY HEAD stub + 100 ms; nav → enabled export within the same bound; nav →
  `data-stage="complete"` ≤ `data-view-ready` + 2 s; toggles: median longest task < 200 ms.
- A-U17-14 Budgets: launches chunk ≤ 60 kB gz; launches arrival JS ≤ 130 kB gz; lazy CSS launches ≤ 20 kB
  including shared sheets (`availability.css` 6.8 kB counts if `AvailabilityTag` is used); entry JS and
  every-page CSS unchanged (± 0.1 kB); `cosmic-field` chunk unchanged.
- A-U17-15 cosmic-foundation (with P-U17-4), overview.spec 561-572, cosmic-shell 456-485, journal roundup
  link (`Journal.tsx:519-533`) green.
- A-U17-16 Intro band and deck sentences equal the computed words (n = 10 at HEAD; the not-surveyed
  providers named; the survey window named as the import date); R-15 id sets (timeline marks = placed table
  rows under the same toggles).

**Tests to add.**
- `tests/launches.test.ts`: survey-gap quotes, decisions and the by-name check (A-U17-4); survey state per
  provider and period; compared-cell exclusion; the mutated-gap fixture (A-U17-2); partial period
  detection from `coverage.surveyedThrough`; equal-span month boundaries; join counts (A-U17-8, both unit
  sets); disagreeing API ids render per id; unit words per toggle; no banned export names; caption
  sentences; secondary-only count 56; cadence gaps across survey gaps; intro and deck sentences.
- `tests/e2e/model-releases.spec.ts`: first paint order; words (literal phrases); default counts;
  toggles change unit words; same-period dumbbells with left-out providers; the grid's not-surveyed cells
  read "—" with words and surveyed zeros read "0"; partial Q4 2026 not compared; month bar present for a
  month-only model (e.g. a GLM placement); export; `rlRelease` for three units; keyboard over timeline
  marks and plates; 320-1440 layout; audits; focus pixels; C-17 geometry; reduced motion both triggers;
  still after 14 s.

**Budgets.** As A-U17-14. `survey-gaps.json` ≤ 10 kB (not a check-budgets row; the vitest asserts it).

**Risks.** `countsBy()`, `surveyed()`, `cumulative()` and `cadence()` treat the uniform survey window as
complete; the view takes survey state only from `survey-gaps.json` (unit tests pin it). The ledger decode
may exceed 120 ms on a loaded machine: split it. Provider ink on 15 lanes: names are printed on every lane
(rule 4). The strict gap rule leaves only 4 providers in the default comparison; U-DATA (§4) re-runs the
ten no-search batches to widen it.

**Lessons applied.** The lost U17's open failure is unknown, so every acceptance item is pinned by a test.
Subtitle no longer claims API status; status pill no longer shows the registry date for the ledger; the
trace source follows the file the view reads; no running total implies a complete survey.

---

### 3.4 U13 Fetch & pricing restyle + the API availability tab (view=live)

**Goal.** Restyle the whole Fetch & pricing view in the cosmic language, and add a third tab, "API
availability": status per entry, a retirement axis with last-supported dates and their sources, a
coverage line with enabled vs listed sources and per-provider gaps, a change feed — with monitor words
conditional on a scheduled run having happened, and every date naming how its source was read.

**Owner files.** `src/components/live/LiveSources.tsx`, `RateLadder.tsx`, `SourceHealth.tsx`, `live.css`,
`src/lib/liveSources.ts` (only if needed: it is in the entry through `McRateCard.tsx:4`, so new helpers go
in the live folder), `src/cosmic/pages/live.css`, `tests/live-sources.test.ts`,
`tests/e2e/live-sources.spec.ts`, `tests/e2e/live-upgrade.spec.ts`.
**New files.** `src/components/live/AvailabilityTab.tsx`, `RetirementAxis.tsx`, `ChangeFeed.tsx`,
`AvailabilityCells.tsx`, `availabilityModel.ts` (pure helpers), `availability-tab.css`; tests
`tests/live-availability.test.ts`, `tests/e2e/api-availability.spec.ts`.
**Pins.** P-U13-1 cosmic-foundation: its own test "the Model releases destination action opens Fetch &
pricing" (from P-LAZY-1's split): the launches "API availability" button lands on `view=live` with
`liveTab=availability` and `#live-availability-tab[aria-selected=true]`. (The `VIEW[13]::LIVE` trace is
U10's, §4.) U13 depends on P-AV-1 (§5.3) for the routing, passed-date and freshness words.

**Restyle (all three tabs).**
- View root `.live-workspace` gets the D-3 mono alias (page sheet) and `container-type: inline-size`.
- Each section opens with a counted `FrameLine` and a real h2 (C-8): `01 :: SOURCE CONTROL :: <n>
  REGISTERED SOURCES`, `02 :: API PRICING :: 75 MODEL CONFIGURATIONS :: 32 WITH VERIFIED RATES` (or `02 ::
  API PRICING :: NO SNAPSHOT` when `pricing` is null; `priceStatus` at HEAD: 32 verified, 39 "Not verified",
  4 "Not published"), `03 :: SOURCE LEDGER :: <n> SOURCES`, `04 :: API AVAILABILITY :: 252 ENTRIES`. The
  pricing date is named "rates verified 12 Sep 2026 (pricing snapshot)" (R-2), never a check date.
- Tabs are `.cs-tab` (dashed cream underline on `aria-selected`), order "API pricing", "Source ledger",
  "API availability"; `#live-availability-tab` / `#live-availability-panel`; arrow/Home/End over three.
  One underline only: once the tab list has `[data-indicator=placed|ready]`, the tabs' own `::after`
  (`primitives.css:327-339`) is removed and the travelling indicator draws the dashed underline
  (`repeating-linear-gradient(90deg, var(--lock) 0 5px, transparent 5px 11px)`, radius 0), following the
  Journal precedent (`journal.css:222-238`); today the indicator draws a solid 2 px `--accent` bar with a
  2 px radius (`src/motion.css:329-337`; `LiveSources.tsx:913, :1308-1309`) under a tab that already has
  the dashed one.
- Figures: `LcdMeter` for counts with totals ("<n> of <N> sources checked"), "—"/"unknown" for unknown.
- Rows: `.cs-table`-style rows; the one primary action (Fetch now) keeps the cream fill.
- Fix at HEAD: tab badge `API pricing<span>{pricing?.models.length || 0}</span>` (line 1323) →
  `API pricing{pricing ? <span>{pricing.models.length}</span> : null}`; result count
  `{prices.length} of {pricing?.models.length || 0} model configurations` (1487) → printed only with a
  snapshot, else "No pricing snapshot".
- Retired or unlisted models in the pricing tab show `AvailabilityTag dense` and their listed rates struck
  through (`struck = unavailable && !gap`); a price gap keeps its own words. At HEAD the only 3 pricing rows
  whose model is unavailable (the routed DeepSeek V4 Flash ids) have no listed rate, so the strike-through
  is proven by a fixture only.
- `.live-note` adds: "This polls the fixed source registry while the local service runs. It is not the
  scheduled API-docs monitor."
- Legacy light-theme and dead rules in `live.css` are deleted; amber stays only on `.live-primary`,
  `.live-tabs` selection and `.live-search:focus-within` (live-upgrade 36-41).

**The API availability tab, section by section** (`AvailabilityTab.tsx`; data: eager
`availabilityRows()`, `AVAILABILITY_CHECKS`, `providerSummary()`, `freshness()`; lazy
`loadAvailabilityDetail()` on first show for evidence, Why?, `recentChanges`; `data/availability/
discovered.json` imported in the live chunk).
1. **Freshness.** `FrameLine` from `freshness().frame` ("API DOCS MONITOR :: SEEDED 22 OCT 2026") and
   `freshness().words`. While `lastScheduledRunAt` is null: "Seeded from sourced history on 22 Oct 2026;
   the scheduled monitor has not run yet." Only with it set may "Checked every 6 hours by a scheduled job;
   a change is recorded after two consecutive checks agree." appear (R-8), and after P-AV-1 the frame and
   words name the last scheduled run's date (`lastScheduledRunAt`), never the newest `lastSuccessAt` of any
   source, which a local run also writes (`availability.ts:446-450`; the two Anthropic sources at HEAD).
   Nothing says "installed". The seeded frame words are the library's and cover all 252 entries loosely
   (66 have no seed; section 6 says so precisely).
2. **Coverage line** (`p.av-coverage[data-coverage]`), computed from `AVAILABILITY_CHECKS.sources` (42,
   with `enabled`), `data/availability/sources.json` notes and the rows:
   "20 of 42 listed sources are enabled, covering 11 of the 15 providers with entries. 22 stay disabled: 2
   provider pages whose URL has not been confirmed (Meta, Moonshot AI), 1 provider page awaiting a reviewed
   adapter (MiniMax release notes), and 19 pages cited by the sourced history awaiting review. NVIDIA and
   Tencent have no listed source. Thinking Machines Lab's 2 enabled sources cover Tinker only; its own 2 API
   entries have none. 2 of the 20 enabled sources have been read once, in a local run on 22 Oct 2026; 18
   have not been read." History-cited sources are told apart by the `history-` id prefix and called "pages
   cited by the sourced history", never "docs" (8 of the 19 are on provider domains). A per-provider table
   follows (provider, entries, enabled sources, listed sources, read at least once), with platform sub-rows
   (Tinker, Vertex AI).
3. **Status per entry.** Heading words: "252 entries — one model or configuration on one platform each:
   216 API entries on the makers' own APIs, 20 on Tinker, 3 on Vertex AI, and 13 evaluation configurations
   or base checkpoints that are not API models." (computed; the 13 not-applicable entries are all on the
   first-party platform: harness-config 8, base-checkpoint 3, internal-eval-config 2). Then one row per
   provider and platform (17 rows), each a unit chart: one state glyph per entry (● ◐ ⊘ ◌ ? –) in the
   neutral text tier, grouped by state, `aria-hidden`, followed by the counts in words ("OpenAI: 67 entries
   — …"). The longest row is OpenAI's 67 glyphs (about 560 px at 14 px mono; wraps at 320). Totals at HEAD:
   25 available / 46 deprecated / 102 unavailable / 66 not checked / 13 not API models = 252. A row never
   implies a provider is watched when it has no enabled source (it prints "No enabled source").
   Below: the **Every entry** table (252 rows; filters provider, platform, status): model (ModelCell),
   provider, platform, status (`AvailabilityTag` with qualifiers, never `dense`), retirement date with its
   kind ("exact" / "not before" / "to be announced" / "not stated"), deprecation date, replacement, source
   (EvidenceLink). In every date cell an `unknown` row (66, no source read) reads "Not checked" and a
   not-applicable row (13) reads "–"; "not stated" is used only for rows whose source was read.
4. **Retirement axis** (`RetirementAxis.tsx`, SVG). Range from the data: earliest `deprecatedAt` (13 Jun
   2023) to the latest not-before date (7 Oct 2027); anything outside a later range is an edge arrow with a
   count. One row per provider (platform rows nested). Marks (C-17):
   - retired, exact date (88, 4 Jan 2024 – 2 Oct 2026): "retired <date>"; filled when the first evidence is
     the provider's documentation or announcement read directly (44 at HEAD), hollow otherwise (44: a forum,
     an independent page, or a provider page known only through a search summary), the row naming the kind
     and read mode;
   - scheduled retirement (deprecated, exact date; 32, 23 Oct 2026 – 26 Feb 2027): an open mark "retires
     <date>" (3 filled by read, 29 hollow; the five GPT-4o / GPT-4.1 rows also say "affected ids from
     secondary sources");
   - not-before: an open band with an open right end for every row that has one (29: 13 retired, 16
     available labelled "not sooner than");
   - deprecation date: a ◐ tick (76 rows have `deprecatedAt`: 34 deprecated, 42 retired);
   - marks of one kind on one day in one row draw as one plate with the count inside (12 px numeral, ⊘ or
     ◐ beside it); its tip lists every model; Enter filters the "Retirement dates" table to that row and day
     (the filter stated in words) and focuses its first row. Batches at HEAD: Thinking Machines Lab
     (Tinker) 19 on 12 Jun 2026, OpenAI 9 scheduled for 23 Oct 2026, SpaceXAI 8 on 15 May 2026, Anthropic 7
     on 6 Nov 2024, Google 5 on 24 Sep 2025, OpenAI 5 on 23 Jul 2026; deprecation ticks OpenAI 14 on 22 Apr
     2026, Anthropic 7 on 4 Sep 2024;
   - a "today" rule at `countdownToday()` labelled "as of <build date>" (passed scheduled dates read P-AV-1's
     "retirement date passed · not confirmed by a docs check"; at HEAD 9 OpenAI scheduled retirements of
     23 Oct 2026 have passed against a 28 Oct build);
   - a "No retirement date announced" row with one "?" plate per provider and its count ("<provider>: <n>
     entries, no retirement date announced", computed): 18 entries = deprecated with kind tba or none (14) +
     retired with none (1, "retirement date not published") + available with tba (3). `unknown` rows are
     never in it (they read "Not checked") and not-applicable rows never (they read "–").
   - **Last supported:** a row with `lastSupportedDate` draws a second, distinct mark "last supported
     <date>" with its source; at HEAD none does, and the axis says: "None of the 252 entries has a separate
     last-supported date. Retired entries show the retirement date their source gives." (See open question
     in SPEC-CHANGES.md.)
   Table equivalent "Retirement dates" lists every row the axis draws plus the not-announced rows: model,
   provider, platform, status, date and kind, deprecation date, last supported ("Not stated" in missing
   ink for rows whose source was read), replacement, source (host + kind + read mode). All rows rendered; at
   ≤ 480 px rows stack (label: value) instead of scrolling sideways.
5. **Unavailable** (102 entries, retired + unlisted). Deck: "Retired or no longer listed, according to the
   source in each row." then, computed: "<k> of these 102 entries rest on a page other than the provider's
   documentation, or on a search summary of it; their rows say which." then "<t> of them are retirements on
   Tinker only, not at the model's maker." (20 at HEAD; the notes say "the Tinker rows are TML's own API
   (Tinker) retiring third-party open-weights models. They do NOT mean the maker's API stopped serving
   them.") then "Models UniBench never scored are included. A linked name opens its model card or its Model
   releases entry; a name without a page there is plain text." The links are counted by kind in the
   unit test (at HEAD over the 102: model card 3, `ledger:` model 51, snapshot 8, preview 14, variant 4,
   plain 22).
6. **Change feed** (`ChangeFeed.tsx`). `recentChanges` from the lazy detail; while loading a `role=status`
   region (empty at mount) says "Loading the change record"; on failure `EmptyPanel role=alert` "The change
   record could not be loaded."; empty (HEAD): "No change has been confirmed by the monitor yet. On 22 Oct
   2026, 171 entries were seeded from sourced history, 13 from the pricing pages and 2 from an earlier
   UniBench freshness audit; 66 have no status yet." (every number computed from each entry's first history
   `sourceId` prefix and `origin`). Never "0 changes". Non-empty: from → to, date, source, run ids.
   **Discovered ids** (`discovered.json`, empty at HEAD): while `lastScheduledRunAt` is null "No unmapped
   id has been reported: the scheduled monitor has not run yet."; once set and empty "No unmapped id has
   been seen."
7. **Local overlay** (only when the local service is connected): "Local service connected: this machine can
   read the enabled sources once. A local read never changes a status." (no present-tense claim about a
   scheduled job).

**Cells (`AvailabilityCells.tsx`).**
- `ModelCell`: a `ModelCardLink` when `row.catalogModelId` has a card (`identityName`); else, for a
  first-party `ledger:` row, `a.av-link` to `/dashboard?view=launches&rlRelease=<id>` with `.cs-sr` " in
  Model releases" (U17 switches on the toggle a preview, snapshot or variant needs); else plain text, with
  `code.av-api-id` when the API id differs.
- `EvidenceLink`: the first evidence URL's host, its kind and how it was read, from maps in
  `availabilityModel.ts`.
  - Kind, covering all 20 hosts of the 27 `firstEvidenceUrl` values: "provider documentation" (10 hosts,
    158 rows: developers.openai.com, platform.claude.com, ai.google.dev, tinker-docs.thinkingmachines.ai,
    api-docs.deepseek.com, platform.minimax.io, docs.x.ai, docs.mistral.ai, cloud.google.com,
    docs.cloud.google.com), "provider announcement" (www.deepseek.com, a news post: 3 rows), "provider
    forum" (discuss.ai.google.dev, community.openai.com: 10 rows), "independent page" (www.spheron.network,
    github.com, benchlm.ai, aiweekly.co, zilliz.com, www.layer3labs.io, releases.sh: 15 rows); no URL (66
    rows) → "No source recorded" in `.cs-missing`. An unknown host fails the unit test (never defaults to
    "documentation").
  - Read mode, by the evidence's history batch, quoting that batch's note in `data/history/coverage.json`:
    the OpenAI batch ("every lifecycle row was taken from search-result snippets of the official
    deprecations page or from secondary sources": 54 rows) and the Meta/SpaceXAI batch ("Evidence strings
    for non-snapshot rows are text returned by WebSearch summaries"; none of its 13 first evidence URLs is a
    retained x.ai/news or research.meta.ai snapshot) read "quoted from a search summary; page not opened"
    (67 rows); every other row with a URL reads "read from the page". The map is data-driven and unit-tested
    against the notes.
  `AvailabilityPill`'s fixed "API docs ↗" label is not used here.

**Exact words for counts.** "252 entries", "216 API entries on the makers' own APIs", "13 evaluation
configurations or base checkpoints", "102 entries" (Unavailable), "20 of 42 listed sources are enabled",
"11 of the 15 providers with entries", "75 model configurations", "32 with verified rates", "No pricing
snapshot", "None of the 252 entries has a separate last-supported date."

**Arrival plan.** The tab's first show renders sections 1-5 from eager data (≤ 252 rows per table) under
`startTransition`; the detail chunk (`availability-detail`, 18.4 kB gz) loads on first show and fills Why?
and the feed; the panel carries `data-stage="complete"` when both are done; the longest task on tab switch
< 200 ms (median). The panel is hidden, not unmounted, on tab change, as today; returning finishes its
entrances (LiveSources.tsx:1021-1052).

**Motion design.** Sections `.cs-dither` on first show; provider glyph rows arrive with them; axis marks
sweep left → right `steps(12)` ≤ 480 ms on first show, the today rule last; the feed's rows cascade
`min(i,8)*30ms`; AvailabilityTag fuel strips are static; tab change uses the existing sliding indicator,
now drawing the dashed underline (Restyle). Reduced motion: final frames.

**Keyboard (C-18).** Tabs: arrows, Home, End over three (End → API availability). Axis: one Tab stop
(`role="group"` named "Retirement dates by provider"), arrows move along a provider's marks and plates,
Up/Down across providers, Enter on a mark scrolls to and focuses the table row, Enter on a plate filters the
table (item 4). Tables: filters, sortable headers. `liveTab=availability` deep link selects and focuses the
tab.

**URL.** `type Tab = "sources" | "pricing" | "availability"`; `TABS = ["pricing", "sources",
"availability"]`; the initial-tab parser (549-556) accepts `liveTab=availability`; the URL effect keeps
writing `liveTab=<tab>`. Journal figures (`journalFigures.ts:120-124`) and the launches header button then
land on the tab.

**Acceptance criteria.**
- A-U13-1 Three tabs in order; `?view=live&liveTab=availability` opens the third and keeps the param; the
  selected tab shows exactly one underline (dashed).
- A-U13-2 Freshness frame and words equal `freshness()` (after P-AV-1); with a fixture `lastScheduledRunAt`
  set, the fresh words appear and the seeded words do not; with a fixture whose newest `lastSuccessAt` is a
  local read after the scheduled run, the frame names the scheduled run's date; at HEAD no "every 6 hours",
  "monitored", "now", "currently", "no longer served", "awaiting", "installed" on the tab.
- A-U13-3 Coverage sentence exact against data (20, 42, 11, 15, 22 = 2 + 1 + 19, Meta/Moonshot AI,
  NVIDIA/Tencent, Thinking Machines Lab Tinker-only, 2 read once / 18 not read); a unit test recomputes it
  from a mutated fixture.
- A-U13-4 Glyph rows (17, with platform rows) add up to 252 entries; status totals 25/46/102/66/13; heading
  words 216 / 20 / 3 / 13 computed; no date cell says "not stated" for an `unknown` or not-applicable row.
- A-U13-5 Axis: 88 retired exact marks (44 filled / 44 hollow), 32 scheduled-retirement marks (3 / 29), 29
  not-before bands (16 "not sooner than"), 76 deprecation ticks, the not-announced row with 18 entries; no
  two marks of one row share an x position (same-day batches are plates); the range runs Jun 2023 → Oct
  2027 or shows edge arrows with counts; with a fixture `lastSupportedDate`, a last-supported mark and table
  cell appear with the source; at HEAD the "None of the 252 entries" sentence appears and no "Last
  supported" date anywhere.
- A-U13-6 Every row with a date names its source host, kind and read mode (158 / 3 / 10 / 15 by kind; 67
  "quoted from a search summary"); 66 rows read "No source recorded".
- A-U13-7 Unavailable: 102 rows; linked names = rows with a card or a first-party ledger id (computed, and
  counted by unit); the Tinker sentence names 20; every `rlRelease` link lands on the focused Model
  releases row, including a preview, a snapshot and a variant (requires U17).
- A-U13-8 Change feed empty-state words exact (171 / 13 / 2 / 66 computed); discovered words conditional
  (fixture both ways); no "0".
- A-U13-9 Pricing: "75 MODEL CONFIGURATIONS :: 32 WITH VERIFIED RATES" with a snapshot; with the snapshot
  mocked away, "NO SNAPSHOT", no badge, "No pricing snapshot" (no "0"); the pricing date named as a pricing
  snapshot; struck rates proven by a fixture (none at HEAD).
- A-U13-10 Existing live specs pass (live-sources, live-upgrade with the three-tab key test, live-backend,
  ops-motion, pulse-destinations liveSource/sourceKind/priceModel deep links, model-card-surfaces:287).
- A-U13-11 After the panel's `data-stage="complete"`, audits clean on `.live-workspace` per tab at 390 and
  1440 (`amberScan` with the existing allows, `chromeOnDataScan` on `.cs-availability`/`[data-state]`,
  `cursorShape`, `weightAudit`, `textFloor`, `contrastOf` unfiltered and with a provider filter on,
  `overlaps`, `targets` (hit shapes, no `exempt`), focus by pixels on axis marks (C-6a),
  `reducedMotionPass` both, `sampleFrames`, the C-17 `data-mark` geometry); `.cs-table td` ≥ 14px.
- A-U13-12 Arrival: view arrival not slower than the PIN-LAZY HEAD (R-17); tab switch to availability
  median longest task < 200 ms; at 320 no page overflow and tables stacked.
- A-U13-13 Budgets: lazy CSS for `src/components/live/LiveSources.tsx` within the 37 kB cap PIN-LAZY set
  (the restyle deletes dead legacy rules to make room; the cap is never raised); live arrival JS within its
  cap; entry JS and every-page CSS unchanged (± 0.1 kB); `status.json`/`models.json` unchanged.
- A-U13-14 R-15 id sets: axis mark ids = the dated rows of "Retirement dates".

**Tests to add or change.**
- `tests/live-availability.test.ts`: coverage sentence; host-kind map covers all 27 URLs with the counts
  158/3/10/15/66; read-mode map against the batch notes (67); hollow-mark rule (44/44, 3/29); plates;
  not-announced definition (18); last-supported fixture; freshness branches incl. the local-read fixture;
  change feed and discovered words; Unavailable link rule and the Tinker count; "Not checked"/"–" in date
  cells.
- `tests/live-sources.test.ts` (+): no count without a snapshot; pricing frame words.
- `tests/e2e/api-availability.spec.ts`: tab order and deep link; every section's words (literal phrases);
  axis marks and table rows agree (R-15); keyboard over the axis and plates; audits per section (the
  `targets` audit of the availability tab lives here, one test per width, so live-upgrade's two-width test
  does not time out — the lost round saw 54.7 s of 60 s); focus pixels; reduced motion; 320 stacked tables.
- `tests/e2e/live-upgrade.spec.ts` (1389-1438): the key test runs over three tabs (ArrowRight from Source
  ledger → API availability; End → API availability); its `targets` loop stays on pricing and sources.
- `tests/e2e/live-sources.spec.ts`: the readability loop covers the three tabs.

**Budgets.** As A-U13-13.

**Risks.** The live chunk carries `availability.css` (6.8 kB) and the new tab CSS; the lost U13 added
≈ 3.8 kB to live's CSS; the cap is 37 kB (29.2 kB measured + 25 %), so the restyle must also delete what it
replaces. The local service's figures (Registered sources …) count the 529-source registry; availability
sources are excluded from them (backend/service.py:267-276), so no figure mixes the two.

**Lessons applied.** "docs sources" → "listed sources"; "they open in Model releases" → the linked/plain
sentence; `|| 0` badges and counts fixed; "the scheduled job decides those" → no present-tense claim;
"12 rows + Show all N" → full tables; 320 retirement table stacks instead of side-scrolling; the
`targets` audit split per width; "awaiting docs confirmation" and "requests now served by" retired by
P-AV-1.

---

## §4 Later units (outlined; brief a builder from this plus the maps)

Common to all: §1 rules; §2 recipes; arrive cheaply; truth audit; a unit may propose its view lazy only
through an App.tsx pin with A-LAZY-14's A/B (computed-style dumps identical vs HEAD) and specs waiting on
`main[data-view-ready]`.

**U6 Model scores (view=models).** Owner: `src/components/models/*` (ModelWorkspace.tsx, ScoreStage.tsx,
SourceMatrix.tsx, SourceProfiles.tsx, Timeline.tsx, models.css, profiles.css, timeline.css, README.md),
`src/cosmic/pages/models.css`, tests `models.spec`, `timeline-upgrade.spec`, `visual-recovery.spec`,
`model-profiles.spec`; pin `model-card-surfaces.spec.ts:417`. Intent: restyle tabs "Bars", "All
configurations", "Every score", "Compare" with bracketed CSS-glyph badges; SourceProfiles lazy behind
`VisualPanelBoundary` with an honest wait and "Use score bars" recovery; preload profiles on hover/focus.
Truth: "Rank among N model configurations in this report · = marks a tie" (HEAD
`ModelWorkspace.tsx:852` says "models"); the tab "All models" over `frontierModels.length` (75 score
configurations, `ModelWorkspace.tsx:660`) becomes "All configurations [75]" (sr "75 model
configurations"; the BRIEF lists "All models [75]" as a caught slip); compare tray "n / 6
configurations"; retired rows "Historical scores — marked unavailable on the API" with ⊘/◌ glyph.
Lessons: values touching the theater border at 1440; placeholder truncation at 390/320; `profiles.css:290`
raw `#000` shadow; `amberScan` must allow the LOCK edges of `.timeline-v2-selection`; models is eager with
54 exposures — any lazy proposal needs the A/B; `shell-navigation.spec:92` asserts scrollY once.

**U7 Model Card (view=model).** Owner: `src/components/modelcard/*` (+ new McAvailability.tsx,
McFrames.tsx), `src/cosmic/pages/modelcard.css`, `src/lib/modelCard.ts`, `modelCard.types.ts`,
`modelCardData.ts`, `modelCardLayout.ts`, tests `model-card.spec`, `tests/model-card.test.ts`. Intent: each
section opens with a numbered frame line carrying one fact; a SectionRail in the same order; API aliases
labelled (retired: "API alias → <target>"); a "Why?" snippet = the verbatim passage the status rests on.
Truth: no date on the cover frame (`snapshotDate` is the hard-coded `"2026-09-12"` at `modelCard.ts:713,
:749`); `API STATUS :: <provider>` names a date only with its kind: "read in a local run on 22 Oct 2026"
for the 36 rows whose `lastCheckedAt` is `2026-10-22T05:04:28Z` (a local read, never the monitor, R-8); the
15 `lastCheckedAt` values of 12 Sep 2026 (the pricing/catalog baseline) and every `statusSince` equal to an
import or baseline date (2026-10-21 on 15 available rows, 2026-09-12 on 13 not-applicable rows) are never
shown as a status date; 87 rows have neither field; `McRateCard.tsx:232` "Baseline snapshot" stays named as
a baseline. The pill's routing and passed-date words come from P-AV-1. Lessons:
`model-card.test.ts:130` (81 cards < 1 s) failed at HEAD under load — A/B it; ModelCard stays eager unless
U7 proves the focus path (h1 focus after open, document.title) with a lazy proposal.

**U8 Frontier lab (view=frontier; lazy after PIN-LAZY).** Owner: `src/components/frontier/*` (+ new
FitFrame.tsx), `src/cosmic/pages/frontier.css`, `tests/e2e/frontier-upgrade.spec.ts`; restore
`artifacts/frontier/scenario-*.png` after runs. Intent: SectionRail "Frontier lab sections", registry
entries with availability words, arrival dither once (it is in `SKIP` and owns its reveals). Truth:
availability words per R-2/R-8. Lessons: ChapterRail interleaved `getBoundingClientRect` with
`style.setProperty('--fill')` on every scroll (TaskDuration +22-27%, LayoutCount 200 vs 167): read all
rects first (or cache on resize / IntersectionObserver), then write fills in one rAF pass; prove
LayoutCount and RecalcStyleCount within 5% of HEAD over `button-contracts:142`; keep `frontier.css`
prettier-clean.

**U9 Observatory (view=observatory).** Owner: `src/components/observatory/*` (KineticObservatory.tsx,
ObservatoryCanvas.tsx, EvidenceStrata.tsx, observatory.css, strata.css), `src/lib/observatory.ts`,
`src/cosmic/pages/observatory.css`, specs `observatory*`, `strata-upgrade`, `publication-strata`. Intent:
the rotation is one of the allowed infinite loops; restyle the instrument and strata. Truth: "every catalog
record" = 527 records; score cells in publication order are counts. Lessons: its design and the lost
failure are unknown; `shell-navigation:34` Observatory was load flake (27.8 s alone on both copies) — A/B.

**U10 Benchmark catalog and shell (view=explore; App.tsx owner after the core wave).** Owner: `src/App.tsx`
(everything outside PIN-LAZY's regions; takes the whole file after the core commits), `Inspector.tsx`,
`inspector.css`, `CapabilityMap.tsx`, `capability-map.css`, `src/charts.css`, `src/components/galaxy/*`,
`src/cosmic/pages/catalog.css`, specs `inspector-upgrade`, `explore-map-upgrade`, `galaxy*`. Intent: the
recovered diff (`cs-catalog` root class, sortable headers with `scope`/`aria-sort` via `sortAria`, memoised
`Stat` with PixelNumeral for whole counts, `SortButton` LOCK active state with ▲/▼ glyphs). Truth: sidebar
"All benchmarks" with a hard-coded `527` (App.tsx:1437, :1571) → "All records" computed; export modal's
hard-coded "Snapshot: September 6, 2026" → from `atlas.stats.snapshot_date`; trace token `VIEW[13]::live`
matches T-6 `/LIVE/i` (App.tsx:1611) → print "fetch" for live; header comment "VIEW[09]::EXPLORE" (354) is
08 now; U12's glow band over the Comparison lab's first h2 at 1440 × 900 (page header). Lessons: readability
explore tests wait for `galaxy-scene[data-count="527"]` (load-sensitive; A/B).

**U11 Benchmark intelligence (view=reviews; lazy after PIN-LAZY).** Owner: `src/components/reviews/*`
(+ new ReviewDesk.tsx), `src/lib/benchmarkReviews.ts`, `src/cosmic/pages/reviews.css`, specs `reviews*`.
Intent: the review desk. Truth: version-scoped review words; records vs benchmarks. Lessons: the lost desk
doubled DOM (905 vs 499 nodes) and slowed the deep link to "Trust has a version." (median 6.0-9.4 s vs
5.4-5.9 s; ops-motion allows 7 s): render the heading and first screen first, mount off-screen record rows
lazily or virtualise, no layout reads in render loops, no DOM without information; keep first-screen cost
near HEAD.

**U12 Reference group, Report coverage, Comparison lab (ontology/sources/evidence, releases, compare).**
Owner: `src/components/ReferenceViews.tsx`, `ComparisonView.tsx`, `ReleaseMatrix.tsx`,
`src/components/reference/*`, `comparison.css`, `release-matrix.css`,
`src/cosmic/pages/{reference,report-coverage,compare}.css`, specs `reference-upgrade`,
`report-coverage-upgrade`, `compare-lab-upgrade`. Intent: frame lines, bracket recipe, LCD bars and a
ruler, a hub ledger table, dither masks, LOCK chips, an empty lab, a dither key. Ruling kept: grouped bars
in each report's series ink, domain ink as an 8px square on each row label. Truth: "Source catalog · <atlas
snapshot>" for the lab; records not benchmarks. Lessons: it added 14.1 kB every-page CSS — fits after
PIN-LAZY; these views are the high-exposure group (49-96), so they stay eager unless the A/B is clean; their
specs pin first-visit arrivals (`.release-chart-panel.reveal-in` count 1, `arriveAll`).

**U18 Pulse (wave 3).** Owner: the untouchable list (R-22). Intent: the Pulse mirror of the redesign
(provider map in `public/continuum/integration.js`), "thesis-in-sight" follow-up. Keep
`cosmic-foundation.spec.ts:209` (unknown view → "Frontier Pulse — UniBench") green.

**U19 Integration (wave 3).** Owner: whatever the ledger items touch, by pin; `tests/e2e/cosmic-kit`
fixture removal (`?csKit=1`, App.tsx:2640-2745); D-3 mono alias moved to `:root`. Items: U1 ticker overlap;
U2 forge worker unmeasured by check-budgets, `harness.tsx`, `MAX_RECTS`; kit fuel-cell outline ≈ 2.6:1
(below 3:1), FrameLine truncating its date at 320; U5 two "snapshot" dates, US date format, hard-coded
"since 2023", rail targets 7 × 34; U15 "What's new" claims; U14 "Step n of 8" and "8 steps" hard-coded,
one lit LCD head at 0, flight panel growth, real-timer lamp test; U4 only 20 of 42 sources enabled,
`persist-credentials`, seed `verification.url` for corrected dates; AvailabilityTag "provider's docs"
wording audit; the cross-view C-17 `data-mark` geometry check (`.lineage`, `.launches`,
`.live-workspace`); the full suite at low load; the PR body update, which lists every open data limit of
§0.2 not closed by U-DATA as not done.

**U-DATA History refresh (data; after the core commits, before U19).** Owner: `data/history/**`,
`data/benchmarks/families.json` (through its builder), `data/releases/ledger.json` and
`ledger-index.json` (through the ledger builder), `data/availability/{models,status,sources}.json`
(through the availability seeding script), their builders and Python tests, plus pins to the core units'
count literals in their tests (each a truth-audited hunk). Inputs: the research gathered on 28 Oct in
`.cache/redesign/research/` (`frontiermath.json`, `terminalbench.json`, `chains.json`, `shutdowns-a.json`,
`shutdowns-b.json`), every claim carrying its source and how it was read. Work, each item with its own
verification: (1) FrontierMath v1 (Tiers 1-3, 7 Nov 2024) and Tier 4 v1 (11 Jul 2025) placed if the claims
hold; v3/v4 stay undrawn with the words "no v3 or v4 found on Epoch's pages (checked 28 Oct 2026, via search
summaries)"; Open Problems re-dated; (2) Terminal-Bench 1.0 existence and day date, 2.1's primary source,
4.0's day; (3) the other version chains (`chains.json`); (4) re-run the ten no-search release batches with
search budget and update `survey-gaps.json` decisions through U17's rule; (5) NVIDIA and Tencent sources,
dry runs of Meta and Moonshot AI, Thinking Machines Lab's own API; (6) last-supported dates per the owner's
answer (SPEC-CHANGES.md open question 1); (7) carry `checkedOn` into `families.json`. Fetches that the
proxy blocks are recorded as "read via search summary", never as read. Every count that changes is
re-pinned and re-audited in the same commit; the views compute from data and need no code change.

---

## §5 Build order, parallelism and gates

### 5.1 Owner files (core; disjoint)
| Unit | Owns |
|---|---|
| PIN-LAZY | `src/App.tsx` (72-150; intent props on 1156-1234, 1396, 1631, 1636, 1648, 1784; 1660-1704 enable state; 2282-2440; `readyViews`/`exportReady` state and one new effect), `src/lib/motion.ts`, `scripts/check-budgets.mjs`, `vite.config.ts` (one rule line), `src/main.tsx` (two lines), `docs/COSMIC.md` (one paragraph), `src/components/LazyView.tsx`, `src/components/lazy-view.css`, `tests/e2e/reveal-*.spec.ts`, `tests/lazy-view.test.ts` |
| U16 | `src/components/lineage/**`, `src/lib/benchmarkGraph.ts`, `src/lib/lineageLayout.ts`, `src/cosmic/pages/lineage.css`, `tests/benchmark-graph.test.ts`, `tests/lineage-layout.test.ts`, `tests/lineage-words.test.ts`, `tests/e2e/benchmark-graph.spec.ts` |
| U17 | `src/components/launches/**`, `src/cosmic/pages/launches.css`, `data/releases/survey-gaps.json`, `tests/launches.test.ts`, `tests/e2e/model-releases.spec.ts` |
| U13 | `src/components/live/**`, `src/lib/liveSources.ts`, `src/cosmic/pages/live.css`, `tests/live-sources.test.ts`, `tests/live-availability.test.ts`, `tests/e2e/live-sources.spec.ts`, `tests/e2e/live-upgrade.spec.ts`, `tests/e2e/api-availability.spec.ts` |
| Orchestrator | `tests/e2e/cosmic-foundation.spec.ts`, `tests/e2e/shell-navigation.spec.ts` and App.tsx text regions, by pins only; `src/lib/availability.ts` + `tests/availability.test.ts` by P-AV-1 only |

### 5.2 Order
- **PIN-LAZY lands first as an interface.** Its interface files — `src/lib/motion.ts` (`revealLate`,
  `useRevealLate`, the session registry and probes), `src/components/LazyView.tsx` (the `lazyView` /
  `LazyView` signatures of §3.1 Work 2), App's `data-view-ready` effect, the `unibench:export-ready` /
  `unibench:export-gone` events and `__unibenchLazy` — are drafted in the first hour and frozen. U16, U17
  and U13 build on a clean copy of HEAD plus that draft from their first hour (on HEAD alone their code
  does not compile and their specs wait forever on `data-view-ready`), and re-verify on the real PIN-LAZY
  commit before their own. If the interface must change after the freeze, the orchestrator re-issues the
  draft to all three units.
- **P-AV-1** (orchestrator) lands before U17, alone or with PIN-LAZY's commit.
- **Build in parallel:** PIN-LAZY, U16, U17, U13 (files disjoint). At most 2-3 clean copies with servers at
  once (4 CPUs, 15 GB).
- **Commit order:** PIN-LAZY (+ P-AV-1) → U17 → U16 → U13. (U13 after PIN-LAZY for CSS and after U17 for
  the `rlRelease` links; U16 and U17 may swap.)
- **Then:** U10 takes App.tsx; U6, U7, U8, U9, U11, U12 build in parallel (disjoint folders), each
  re-verified on the HEAD of the moment before commit. U-DATA after the core commits (its count changes
  re-pin the core tests). Wave 3: U18, U19.
- WIP snapshots of every unit's work to `claude/exciting-hawking-5f3ppd-wip` at every hourly check-in
  (`wip-snapshot.sh`); never to the real branch.

### 5.3 Pins
A pin is an exact hunk (file, before, after) in the unit's notes. The orchestrator applies a unit's pins on
the current HEAD in the commit that lands the unit, re-runs the affected specs, and includes the pinned
files by explicit path. Each pin touches its own lines (P-LAZY-1 writes the shared map one entry per line
and splits the shared test into four), so a later pin's "before" text is never stale. Pins in this spec:
P-LAZY-1, P-LAZY-2; P-AV-1; P-U16-1..3; P-U17-1..4; P-U13-1.

**P-AV-1 (orchestrator; `src/lib/availability.ts`, `tests/availability.test.ts`).** The tag words are
shared by U17's table, U13's tables and the Model Card pill, and today two of them make claims the
monitor never read:
- (a) `availability.ts:409-410` `requests now served by ${row.routesTo}` → `the provider's notice said
  requests to this id would be routed to ${row.routesTo}` (3 retired DeepSeek rows carry `routesTo`, all
  origin `history-confirmed` or `migrated-apiLifecycle`; the source says the names "temporarily route to
  V4.1-Flash"). Test `:101` changes its expected sentence to match.
- (b) `availability.ts:380` `retirement date passed · awaiting docs confirmation` → `retirement date passed
  · not confirmed by a docs check` ("awaiting" says a check is pending; no scheduled check has ever run;
  9 rows at a 28 Oct build). Test `:75` changes its expected sentence to match.
- (c) `freshness()` (`:444-476`): in the `fresh` and `stale` branches the frame, words and `checkedAt`
  name `lastScheduledRunAt` ("API DOCS MONITOR :: LAST SCHEDULED RUN <date>"; stale "No scheduled run since
  <date>."), not the newest `lastSuccessAt` of any source, which a local run also writes; a new test case
  with a local read newer than the scheduled run.
- (d) the header comment `:4-5` "installed as a GitHub workflow" → "built to run as a GitHub workflow once
  `ci/api-availability.yml` is installed (see ci/README.md)".
Changing an expected sentence to the corrected one is not weakening (R-19); the pin says so in its notes.
The truth audit runs the deny list over the U13 tab and the U17 table with all units on after it lands.

### 5.4 Per-unit commit gate (all must hold)
1. Independent checker: clean verdict over every A-<UNIT>-n.
2. Clean copy on the current HEAD + unit files + pins (§6.1): `npx tsc -b`, `npx vitest run` (785 at HEAD
   + new), `npm run test:python` (356 at HEAD + new), `npm run check:data`, build, `node
   scripts/check-budgets.mjs`, the unit's specs, the smoke set (§6.2). Every failure A/B'd (§6.3); a
   failure that does not reproduce on HEAD under the same conditions belongs to the unit.
3. Performance A/B (§6.4) for every page the unit's files load; R-17 and R-18 hold.
4. Truth audit (§6.6) with no open item.
5. Commit message fact-checked line by line against the diff (what the UI really does; counts as the code
   computes them); no model identifiers; the two trailers.
6. `git add` by explicit paths only; `git status` shows nothing else staged; `artifacts/` restored.

---

## §6 Verification method

### 6.1 Clean copy recipe
```bash
SCR=/tmp/claude-0/-home-user-Unibench-YC/206da187-6d34-5b69-bd09-cb2078c277f4/scratchpad
WT="$SCR/wt-<unit>"; VP=<vite port>; BP=<backend port>      # e.g. HEAD 4417/4418, units 4427/4428, 4437/4438
git -C /home/user/Unibench-YC worktree add --detach "$WT" HEAD
ln -s /home/user/Unibench-YC/node_modules "$WT/node_modules"
# copy the unit's owner files (exact list) into "$WT"; apply its pins
cat > "$WT/vite.harness.config.ts" <<'EOF'      # harness only; never committed
import { defineConfig, mergeConfig } from "vite";
import base from "./vite.config";
export default mergeConfig(base, defineConfig({
  cacheDir: ".vite-cache",
  server: { fs: { allow: [process.cwd(), "/home/user/Unibench-YC/node_modules"] } },
}));
EOF
cat > "$WT/playwright.harness.config.ts" <<'EOF'  # harness only: no webServer probing 4317
import base from "./playwright.config";
export default { ...base, webServer: undefined, outputDir: "test-results-harness", reporter: [["list"]] };
EOF
cd "$WT" && npm run build:pulse
( cd "$WT" && ATLAS_UI_PORT=$VP nohup python3 -m backend.service --port $BP >be.log 2>&1 & echo $! >be.pid )
( cd "$WT" && ATLAS_BACKEND_PORT=$BP nohup npx vite --config vite.harness.config.ts --host 127.0.0.1 --port $VP --strictPort >vite.log 2>&1 & echo $! >vite.pid )
# probe http://127.0.0.1:$VP/ and http://127.0.0.1:$BP/api/status
ATLAS_TEST_BASE_URL=http://127.0.0.1:$VP npx playwright test -c playwright.harness.config.ts --workers=3 <specs>
npx vite build --config vite.harness.config.ts && node scripts/check-budgets.mjs
```
Teardown: kill only the pids in `be.pid`/`vite.pid` after checking `/proc/<pid>/cwd` is `$WT`; never
`pkill`/`pgrep -f`; `git -C "$WT" checkout -- artifacts`; `git -C /home/user/Unibench-YC worktree remove
--force "${WT:?}"`. Nothing is built, staged or tested in `/home/user/Unibench-YC` itself.

### 6.2 The smoke set
`shell-navigation.spec.ts` (37), `page-header.spec.ts` (26), `readability.spec.ts` (17),
`audit-helpers.spec.ts` (25), `cosmic-foundation.spec.ts` (26): 131 tests, 131/131 at HEAD on a clean copy
with 3 workers at load < 8 (3.2 min). Run at load < 8; record the load average with the result. From
PIN-LAZY's commit on, shell-navigation carries P-LAZY-2 (it waits for `main[data-view-ready]` before its
overflow reads) and cosmic-foundation carries P-LAZY-1 (its combined header-actions test split into four: 134 in the set).

### 6.3 A/B against HEAD
For any failure: build a HEAD-only clean copy (same recipe, no unit files, own ports), run the failing
spec alone on both copies with `nice -n -15 … --workers=1`, 3 runs each, interleaved. The failure belongs to
the unit unless HEAD fails the same way under the same conditions. Known load-sensitive tests (recovered
§0.4) get no exemption; they get this A/B.

### 6.4 Performance A/B and parity
Both copies build with `npx vite build --config vite.harness.config.ts --outDir dist-ab` and serve with
`npx vite preview --config vite.harness.config.ts --outDir dist-ab --port <p> --strictPort` (the preview
proxy follows `server.proxy` to each copy's backend). Machine load < 4, measurement process under
`nice -n -15`, at least 6 runs per copy interleaved (HEAD, unit, HEAD, …), each in a fresh browser context
at 1440 × 1000. The statistic is R-17's: medians of each metric (the longest task as the median of per-run
longest), thresholds max(5 %, 30 ms) for timings, max(10 %, 10) for counts, HEAD + 0.01 for CLS; any result
over a threshold is re-run once with 12 runs per copy and the 12-run verdict stands. Report medians,
maxima and the load average. Gates: R-17, R-18. (Measured noise this lens must survive: an unchanged
explore page gave TaskDuration +6.1 % in one round of 5 and −2 % in the next round of 6.)

### 6.5 CDP measurement recipe (harness script in the scratchpad)
```js
// node measure.mjs <baseURL> <path> <view-id> <ready-selector> <action-name> [cpuRate]
import { chromium } from "@playwright/test";
const [base, path, view, ready, action, rate = "1"] = process.argv.slice(2);
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await ctx.newPage();
await page.addInitScript(() => {
  window.__tasks = []; window.__cls = 0;
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__tasks.push([e.startTime, e.duration]); })
    .observe({ type: "longtask", buffered: true });
  new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; })
    .observe({ type: "layout-shift", buffered: true });
});
const cdp = await ctx.newCDPSession(page);
await cdp.send("Performance.enable");
if (+rate > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: +rate });
const t0 = Date.now();
await page.goto(base + path, { waitUntil: "commit" });
await page.getByRole("heading", { level: 1 }).waitFor(); const h1 = Date.now() - t0;
await page.locator(`main[data-view-ready="${view}"]`).waitFor({ state: "attached" }); const content = Date.now() - t0;
await page.locator(ready).first().waitFor(); const first = Date.now() - t0;           // e.g. h2 "Universe"
const btn = page.getByRole("button", { name: action });
await btn.waitFor(); await page.waitForFunction((n) => [...document.querySelectorAll("button")]
  .some((b) => b.textContent?.includes(n) && !b.disabled && b.getAttribute("aria-disabled") !== "true"), action);
const act = Date.now() - t0;
const stage = await page.locator(`[data-stage="complete"]`).first().waitFor({ timeout: 10000 })
  .then(() => Date.now() - t0, () => null);                                            // views that stage
await page.waitForTimeout(4000);                                                       // settle
const m = Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((x) => [x.name, x.value]));
const { tasks, mounted, cls } = await page.evaluate((v) => ({ tasks: window.__tasks, cls: window.__cls,
  mounted: performance.getEntriesByName(`view:${v}:mounted`)[0]?.startTime ?? null }), view);
const longest = Math.max(0, ...tasks.map((t) => t[1]));
const longestAfterMount = mounted == null ? null : Math.max(0, ...tasks.filter((t) => t[0] >= mounted).map((t) => t[1]));
const tbt = tasks.reduce((s, t) => s + Math.max(0, t[1] - 50), 0);
console.log(JSON.stringify({ h1, content, first, act, stage, longest, longestAfterMount, tbt, cls,
  TaskDuration: m.TaskDuration, LayoutCount: m.LayoutCount, RecalcStyleCount: m.RecalcStyleCount,
  ScriptDuration: m.ScriptDuration }));
await browser.close();
```
Paths: lineage `/dashboard?view=lineage` (ready `h2:has-text("Universe")`, action "Export families (CSV)",
plus `#lg-every tbody tr[data-family]` count 363 time and `data-stage`); launches `/dashboard?view=launches`
(h2 "The release ledger", "Export ledger (CSV)"); live `/dashboard?view=live&liveTab=availability` (tab
panel visible); the four PIN-LAZY views by deep link and by rail click from `/dashboard?view=dashboard`
(for the preload case: hover the rail button, then wait for `__unibenchLazy.loaded(view)` before the
click, never a fixed delay; rail-click content time = click → `main[data-view-ready]`); dashboard and
explore for parity. Interactions (level change, tab switch, toggle) are measured by clearing `__tasks`
before the action and reading after 2 s. A longest task under 50 ms reads as "< 50 ms" (no long task).
U16's 6× keyboard proof runs here with `rate = 6` (3/3), recorded in the unit's notes.

### 6.6 Truth audit checklist (orchestrator, before every commit)
Collect for every view the unit touches, at 1440 and 375: `main.innerText`, every accessible name
(`aria-label`, `.cs-sr`), every `data-frame`/`data-trace` value, the CSV header and 3 sample rows, the
commit message. Then:
1. **Every number has its unit word** and the word matches R-1; recompute each number with a script over
   the data; list number, word, source, recomputed value.
2. **Deny-list hits reviewed one by one** (case-insensitive):
   `\b(now|currently|today|still (on|served|available)|no longer served|as of today|monitored|every 6 hours|installed|checked through|docs sources|API docs|NOT CHECKED|live|awaiting|pending|fully covered)\b`,
   `\bbenchmarks?\b` within 3 words of a number, `\bmodels?\b` within 3 words of 75, 252 or 502
   (tab labels included), `\bobservations?\b` and `\bcells?\b` for one count,
   `\bsources\b` as the counted thing beside a date count,
   `%|percent|share|average|mean|median`. Each hit is fixed or justified in writing. Run it with every
   toggle that adds rows on (U17 all units, U13 every tab), so routed or passed-date rows are included.
3. **Dates:** every date names what it is (release, retirement, deprecation, last supported, import,
   build, seed, snapshot, review, check); no import/build/seed/baseline date is called a check; grep new
   code for date literals (`/20\d\d-\d\d(-\d\d)?/`, month names) — each must come from data or be a test
   fixture.
4. **Missing ≠ zero:** grep new code for `|| 0`, `?? 0`, `.length || ` on counts that can be missing; mock
   the missing data (no pricing snapshot, no ledger, no detail chunk) and read the words.
5. **Status and monitor words:** with `lastScheduledRunAt` null, no scheduled-check claim; flip it in a
   fixture and confirm the claim appears only then; a local read is never called a scheduled check;
   "Not checked" appears only for `unknown` rows and "No availability entry" only for rows without one.
6. **Unverified/disputed/month-only:** hollow, ranged, banded (C-17), and the words say so; T-7 names
   contain "Unverified"; secondary-only release dates carry the halo and their words; availability dates
   name their source kind and read mode.
6a. **Survey state:** every period count names the providers not or partly surveyed in it; no
   comparison includes a provider in a gap; no sentence implies a uniform survey window.
7. **Links:** for every "opens …" sentence, count rows with and without a target; the sentence matches.
8. **Owner's request limits stated:** FrontierMath note and shelf; "since 2023"/survey window words; no
   last-supported date invented; each view's open-items sentence (§0.2) present until U-DATA closes it;
   nothing says a request is "fully covered".
9. **Privacy and identifiers:** the private Taste list grep over the diff and message; no model
   identifiers in the message or PR text.
10. **Words in tests:** at least one e2e test per unit compares on-screen sentences to literal phrases (not
    only to the helper that produced them), so a wrong helper cannot pass its own test.

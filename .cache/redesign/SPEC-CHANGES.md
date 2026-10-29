# SPEC changes after the three critiques (28 Oct 2026, HEAD e26b58f)

Inputs: `critique-truth.md` (2 blocker, 17 major, 13 minor), `critique-a11y-perf.md` (2 blocker, 12 major,
9 minor), `critique-design.md` (13 major, 10 minor): 78 findings. Each was re-checked against HEAD's code,
the committed data or the critics' recorded measurements before it was applied. Nothing in the repository
was edited, built or run; checks were read-only, with scratch bundles under
`/tmp/claude-0/-home-user-Unibench-YC/206da187-6d34-5b69-bd09-cb2078c277f4/scratchpad/arch2/`.

**Result:** 65 accepted as written; 13 accepted with changes (T1, T2, T3, T5, T14, T15, A3, A15, A21,
D1, D7, D12, D14); 0 rejected outright. Four sub-points were rejected, each with its reason below: the
"above HEAD's maximum" condition (A3), the Journal-figure preload (A21), the chart unit toggle (D7) and the
optional centre readout (D14). D12's cross-view check changed owner rather than being rejected.

SPEC section numbers below are those of the revised `SPEC.md`.

## Truth and data (critique-truth.md)

| # | Sev | Finding | Disposition | Where | Evidence checked |
|---|---|---|---|---|---|
| T1 | Blocker | The tag prints "requests now served by" and "awaiting docs confirmation", and the files are read-only | Accepted with changes: a new orchestrator pin, P-AV-1, rather than `extras={false}`, because the same words reach the Model Card pill on every page at HEAD. The wording also changed. The critic's routing sentence "says … route" was still present tense, so it is now "the provider's notice said requests to this id would be routed to X". "The docs have not been read since" implied an earlier read; the OpenAI docs were never opened. That sentence is now "not confirmed by a docs check". | §5.3 P-AV-1 (a, b), R-2, R-19, R-22, R-23, A-U17-8, A-U13-2 | `availability.ts:380, :409-410`; `tests/availability.test.ts:75, :101`. Three retired rows carry `routesTo`, with the snippet "temporarily route to V4.1-Flash". The phrases are used nowhere else. |
| T2 | Blocker | The U17 charts draw not-surveyed periods as zero | (a) Accepted with a change: the cap is a fixed 8 px dashed cap, because the missing amount has no height, and the tip, name and `dl` list the providers. (b) Superseded by D10: the running totals are removed. (c) Accepted: a cadence gap that crosses a survey gap is hollow and says "spans a survey gap". The "+33" example is replaced. | §3.3 survey-gaps, item 4 (a)(c), item 5, A-U17-2 | `ledger.json` `coverage` is uniform for all 15 providers. `surveyed()` is at `releases.ts:469-476`, `cumulative()` at `:693-704` and `cadence()` at `:753-781`. Q3 2025 32, Q3 2026 65 recomputed. |
| T3 | Major | The minimum survey gaps understate the notes, and the compared set was fixed in advance | Accepted with additions under the same rule: Mistral AI is partly surveyed in Dec 2023 ("first Mistral Medium (2312") and Aug 2026 ("content not read"). The NVIDIA/Tencent/Xiaomi/Thinking Machines Lab batch is partly surveyed from 1 Jun to 20 Sep 2026. Items a note classifies as not releases create no gap (OpenAI's "Not recorded as releases" list). The compared set is now computed, and with the minimum list it is Anthropic, Google, Meta and OpenAI (33 vs 16, +17). | §3.3 survey-gaps, A-U17-4 | `coverage.json` notes were read for all 15 providers. Grok 2.5, gemini-exp-1206, moonshot-v1, Kimi-Linear and Kimi K2.7 are absent from the ledger; the Claude 1.x models are present. Per-provider Q3 counts were recomputed. |
| T4 | Major | The intro and deck imply a uniform survey window | Accepted. | §3.3 items 1-2, A-U17-16 | n = 10 (Anthropic 3, OpenAI 3, Google 2, Meta 2). 4 of the 10 have only secondary sources (GPT-6.1 Sol, Gemini 4 Argon, Muse Wonder, Muse Wonder Full). |
| T5 | Major | 56 confirmed dates rest only on secondary pages but are drawn filled | Accepted with a change: a halo ring instead of a dashed ring, because a dashed outline already means "sourced-only existence" in C-17. | R-2, C-17, §3.3 items 2-3 and 6, A-U17-7 | 249 placements have a primary source, 56 only secondary sources, and 3 an untyped source plus secondary ones. The 3 untyped sources are cloud.google.com blog posts, so they are not counted as "secondary only". |
| T6 | Major | "Not checked" is miscounted, and `dense` blanks available rows | Accepted, with default-unit numbers added. | §3.3 item 6, A-U17-8 | Join re-run: all units 146 / 66 / 290; default 109 (48 / 40 / 21) / 55 / 251. `AvailabilityTag.tsx:50-51`. |
| T7 | Major | `rlRelease` links point to rows the default table hides | Accepted. | §3.3 item 6, A-U17-11, A-U13-7, §3.4 cells | `releases.ts:407-411` skips them. The 102 unavailable entries split card 3, model 51, snapshot 8, preview 14, variant 4, plain 22. |
| T8 | Major | Axis ticks are mislabelled, rows are dropped, the range is clipped and "not announced" is undefined | Accepted. The row is renamed "No retirement date announced". | §3.4 items 3-4, A-U13-4/5 | `deprecatedAt` 76 (34 deprecated, 42 retired). Not-before 29 (16 available, all Anthropic). Ranges 13 Jun 2023 and 7 Oct 2027. 18 not-announced entries. |
| T9 | Major | "Never named in an imported report" is false for 11 records | Accepted. At family level only 2 families are affected (audiomultichallenge, zai-code-bench). | §3.2 items 4-5, library work, A-U16-6 | 184 named, 173 dated, 11 named but undated. Atlas releases Inkling-Small and GLM-5.3 have no date. `benchmarkGraph.ts:502-508`. |
| T10 | Major | The per-year counts break the disputed-year rule | Accepted and merged with D7: the corrected counts live in the "Dated entries per year, by kind" table. | §3.2 item 3, A-U16-5 | Recomputed: 3/5/3/4/4/17/62/72/95, 3 years disagree (KernelBench, LMArena, MCP Atlas). |
| T11 | Major | 97 "port" dates are really the benchmark's own date | Accepted. | §3.2 item 3 timeline rows, A-U16-5 | The 97 ports belong to implementation-only families (72 paper, 25 announcement). 41 history notes carry the "Catalogued only as an Inspect Evals port" sentence. |
| T12 | Major | The "Release date" cell is undefined for 268 families | Accepted. The CSV gains "Earliest dated part". | §3.2 item 5, library work, A-U16-2 | 95 with a family date, 119 with only a dated part, 149 undated. |
| T13 | Major | "One model on one platform" counts 13 configurations as models | Accepted. | R-1, §3.4 item 3, A-U13-4 | The 13 not-applicable entries are all first-party: harness-config 8, base-checkpoint 3, internal-eval-config 2. |
| T14 | Major | "Every status was seeded from sourced history" is false | Accepted with changed words: "13 from the pricing pages and 2 from an earlier UniBench freshness audit" replaces "15 from earlier UniBench notes", which was vague. | §3.4 item 6, A-U13-8 | First `history` `sourceId` prefixes: history 171, pricing 13, migrated 2, none 66. |
| T15 | Major | The source kind ignores how the page was read | Accepted with changes. The read mode comes from the batch notes and also covers the Meta/SpaceXAI batch, whose notes say non-snapshot evidence is WebSearch summary text. That gives 54 + 13 = 67 rows. A provider's own announcement read directly counts as filled: R-2 hollows only non-provider pages and search summaries. | R-2, §3.4 item 4 and cells, A-U13-5/6 | The 252 entries split documentation 158, announcement 3, forum 10, independent 15, none 66. Retired-exact entries are 44 filled and 44 hollow; scheduled retirements 3 filled and 29 hollow. Per-row read methods are not recorded (`verification.method` is the verifier's). |
| T16 | Major | Not all 45 lifecycle-only entries are unavailable | Accepted. | §0.3 | Join gives retired 19, deprecated 14, unknown 12. |
| T17 | Major | U7 is told to name seed, baseline and import dates | Accepted. The spec's "two rows have neither" was also corrected to 87 rows. | §4 U7 | `lastCheckedAt`: 36 at 2026-10-22T05:04:28Z and 15 at 2026-09-12. `statusSince`: 2026-10-21 on 15 rows and 2026-09-12 on 13. 87 rows have neither. |
| T18 | Major | "All models [75]" repeats the slip | Accepted. | R-1, §4 U6 | `ModelWorkspace.tsx:660`. |
| T19 | Major | No unit closes the open limits | Accepted: new unit U-DATA, fed by the 28 Oct research in `.cache/redesign/research/`. Each view prints its open items until U-DATA lands. | §0.2, §4 U-DATA and U19, §5.2, §6.6 item 8 | The FrontierMath note says "v3/v4: not found … web check not performed". 10 batches ran with no web search. `.github/` is absent. |
| T20 | Minor | The count words name sources, not dates | Accepted. | R-1, §3.2 deck and exact words | — |
| T21 | Minor | The freshness date can come from a local read | Accepted and folded into P-AV-1 (c). | §5.3, §3.4 item 1, A-U13-2 | `availability.ts:446-450`. `checks.json` `lastRun.kind` is "local". |
| T22 | Minor | "Only a paper or other date" | Accepted. | §3.3 deck | The 28 split paper 22, preview 4, other 2. |
| T23 | Minor | The chapter 02 order rule does not give the stated order | Accepted. | §3.2 item 2 | Recomputed (confirmed on chain / dated): TB 3/4, ARC 3/3, OSWorld 2/2, τ 2/2, AA 0/3, CSE 0/3, AIME 0/0, PBB 0/0. |
| T24 | Minor | "Sourced only" mixes existence with date status | Accepted. | C-17, §3.2 item 1 and Key | `lineageLayout.ts:202-206` gives `sourcedOnly` priority over fill. |
| T25 | Minor | Two why-words are missing | Accepted. | §3.2 item 6 | 39 `verifier-found`. 7 candidates have `sourceUrl: null`. |
| T26 | Minor | One count is called both "observations" and "cells" | Accepted: "score cells". | R-1, §3.2 item 6 | — |
| T27 | Minor | Untyped first sources | Accepted. | R-2, §3.3 item 3 | 4 placements: Grok 4.5, code-bison, code-gecko, codechat-bison. |
| T28 | Minor | Tinker retirements need their scope | Accepted. | §3.4 item 5, A-U13-7 | 20 of the 102 are on Tinker. The notes are quoted. |
| T29 | Minor | The reasons sources are disabled differ | Accepted. | §3.4 item 2, A-U13-3 | `sources.json`: 19 / 2 / 1. 8 of the history-cited pages are on provider domains. |
| T30 | Minor | Pricing frame and date words | Accepted. | §3.4 restyle, A-U13-9 | `priceStatus`: verified 32, unavailable 39 (labelled "Not verified", `LiveSources.tsx:250`), not-published 4. |
| T31 | Minor | The import date precedes the checks it holds | Accepted, as a note plus the "no check date in the dossier" rule. The data fix goes to U-DATA. | §3.2 item 0, §4 U-DATA (7) | — |
| T32 | Minor | Present-tense monitor claims | Accepted. | §0.3, P-AV-1 (d) | `availability.ts:4-5`. |

## Accessibility, performance and testability (critique-a11y-perf.md)

| # | Sev | Finding | Disposition | Where | Evidence checked |
|---|---|---|---|---|---|
| A1 | Blocker | The ready signal and late choreography break on hidden mounts and on revisits | Accepted. A note on layout-effect ordering was also added so the preloaded path stays single. | §3.1 Work 2-3 and 6, A-LAZY-8/11 | `App.tsx:655-656` vs 681. `motion.ts:489` writes before reading at 515, and 520 skips 0×0 elements. `useScrollReveal` is a layout effect (`:433`). |
| A2 | Blocker | Suspense holds content 100-240 ms, and the parity gate cannot see it | Accepted: a state swap with no top-level Suspense, a reserved fallback height, and content time and CLS added to R-17. | §3.1 Work 2, R-17, §6.5 | `react-dom-client.production.js:10791-10794`; React 19.2.8. Medians recomputed from `deep4.jsonl` and `click.jsonl`. |
| A3 | Major | The parity rule has no statistic | Accepted with changes: median of 6 or more interleaved runs, thresholds max(5 %, 30 ms) and max(10 %, 10), longest task as the median of per-run values, a 12-run re-run, maxima reported. **Rejected:** "and above HEAD's maximum". The maximum of 6 runs is an outlier statistic, so one slow HEAD run would excuse a real regression (explore's HEAD maximum was 584 ms against a 544.5 ms median). Replication at n = 12 handles noise without that leniency. | R-17, §6.4 | `explore2.jsonl` round results. |
| A4 | Major | The longest task on a deep link measures App's boot | Accepted, with "none > 250 ms" kept, as the critic offered. | R-18, C-12.3, §6.5 | Stub medians 171 and 176 ms; HEAD frontier 217 and live 299 ms. |
| A5 | Major | Focus rings are not painted on SVG targets | Accepted: new C-6a. | C-6a, R-13 | `polish.css:295-300`; `audit.ts:1127-1129`. |
| A6 | Major | Dimming to .35 falls below 3:1 | Accepted, option 1 (dim to .55). This keeps dimmed marks informative and focusable, with no contrast-scope exemption. | R-12, C-14, §3.2 | Recomputed: .35 gives 1.89-2.30:1, .55 gives 3.06-4.12:1 over 15 inks. |
| A7 | Major | The ready signal fires before staged work finishes | Accepted: `data-stage="complete"` and `data-graph-ready`. | C-12.4/6, R-20, §3.2/3.3/3.4 arrival plans | — |
| A8 | Major | The preload test races | Accepted: the `__unibenchLazy.loaded` probe. | §3.1 Work 4, A-LAZY-10, §6.5 | — |
| A9 | Major | The computed-style dumps are not deterministic | Accepted. | A-LAZY-13/14 | `App.tsx:2291-2298, 2335-2339`. |
| A10 | Major | Smoke checks become vacuous, and some specs are missing | Accepted: new pin P-LAZY-2, a list rule, and 4 specs added. | §3.1, A-LAZY-15, §6.2 | `shell-navigation.spec.ts:34-71`; overview 99-104 and 335-360; spatial-motion 69-76; compare-lab 2017. |
| A11 | Major | A 30 ms wall-clock bound in vitest | Accepted. The existing bounds stay. | R-19, §3.2 tests | — |
| A12 | Major | The 6× throttle proof runs as a committed e2e | Accepted. | A-U16-8, §6.5 | `main.tsx:12-16` StrictMode. |
| A13 | Major | The graph has no ARIA pattern | Accepted (`role=button` nodes; toolbar; no Backspace). | C-18, §3.2 keyboard | — |
| A14 | Major | Marks fail the 24 px target rule | Accepted: C-18 hit shapes; buttons must act (C-15). | C-15, C-18 | `lineageLayout.ts:26-32, :137`. |
| A15 | Minor | Disabling the header actions | Accepted with a change: the view dispatches `unibench:export-ready` / `export-gone` from its listener effect instead of calling `registerExport()`, so views do not import App. | §3.1 Work 5, A-LAZY-12, §6.5 | `BenchmarkGraphView.tsx:20-29`; `App.tsx:1666-1704`. |
| A16 | Minor | The data-cell floor is checked by no helper | Accepted. | R-11 | `tokens.css:153-156`; `primitives.css:368`. |
| A17 | Minor | "Same items and words" cannot be checked | Accepted. | R-15, A-U16-15, A-U17-16, A-U13-14 | — |
| A18 | Minor | The real arrival cost is not reported; R-22 is wrong about `releases.ts` | Accepted: arrival-JS caps, and R-22 corrected. | §1 Budgets, §3.1 Work 7, R-22 | `Hero.tsx:63` dynamic import; `check-budgets.mjs:110-114`; `vite.config.ts:43-48`. |
| A19 | Minor | The expected numbers in A-LAZY-2 | Accepted: about 59 kB; caps 37/38/45/52 kB; frontier.css 35,768 B. | A-LAZY-2/3, §1 | 29,211 × 1.25 → 37 kB, and so on. |
| A20 | Minor | Three things tests cannot observe | Accepted: `observing()`, `page.route` hold, A-LAZY-18. | §3.1 Work 2 and 6, A-LAZY-9/12/18 | — |
| A21 | Minor | Preload covers only the rail | Accepted for the drawer, `.view-tabs`, "Plan a task", "Fetch official data" and "Explore releases". The PIN-LAZY App regions were extended. Journal figures (`unibench:open-destination`) were not added: that event fires at navigation, so a preload there gains nothing. | §3.1 owner files and Work 4, A-LAZY-10/13 | `App.tsx:1396, 1631, 1636, 1648, 1784`. |
| A22 | Minor | Which reduced-motion state a late block follows | Accepted. | §3.1 Work 6, A-LAZY-19 | `motion.ts:476-477`. |
| A23 | Minor | Loading words are not reliably announced | Accepted. | §3.1 Work 2, C-12.6 | — |

## Design and motion (critique-design.md)

| # | Sev | Finding | Disposition | Where | Evidence checked |
|---|---|---|---|---|---|
| D1 | Major | Version links cannot be seen at the Universe level | Accepted with a refinement. D14's view box makes `HIT` 43 units, and the chains end at radius 59-194. A stricter hit-circle check found 1 neighbouring family point near an OSWorld bead and 1 chain pair near the centre (the critic's projection check found 0). The layout must therefore resolve conflicts, and a test asserts none remain. | §3.2 library work and item 1, A-U16-3 | `lineageLayout.ts:31-33, :197-200`; re-measured with `arch2/chain.ts`. |
| D2 | Major | No view puts linked versions on a time axis | Accepted: chapter 02 is now "Version families on the release timeline". | §3.2 item 2, A-U16-4 | Number order equals date order in every dated chain. 5 undated versions. |
| D3 | Major | Universe labels collide by design | Accepted: greedy placement per width bucket. | §3.2 library work, A-U16-10, tests | `lineageLayout.ts:166, :183`. |
| D4 | Major | The level changes cannot be built as written | Accepted. L1 rows also form one roving group. | §3.2 item 1 and Motion, A-U16-8 | Board heights and L2 widths per the critique. |
| D5 | Major | `useFlip` cannot move SVG marks | Accepted. | C-11, §3.2/§3.3 Motion | `flip.ts:42, :262-263`. |
| D6 | Major | The graph's arrivals overlap and have no schedule | Accepted. | §3.2 item 1 and Motion, C-11 | `motion.ts` `play()` sets `data-grown` at delay + 1,200 ms. |
| D7 | Major | The per-year chart's unit answers no question | Accepted for the chart "Benchmark families by first dated appearance", in single-series ember with the disputed-year rule (3/5/3/4/4/16/51/57/68, 3 disagree, 149 undated). **Rejected:** the Families/Versions/Tracks/Ports toggle. It multiplies chart states to build and test, and the per-kind counts are carried by the "by kind" table, which also holds T10's numbers. Kinds are still never summed into one column. | §3.2 item 3, A-U16-5 | Recomputed from `families.json`. |
| D8 | Major | Timeline marks collide, and a focused mark cannot be 24 px | Accepted. | §3.3 item 3, A-U17-12 | — |
| D9 | Major | Paired bars cannot tell the periods apart | Accepted: dumbbells. | §3.3 item 4 (b) | Per-provider Q3 counts recomputed. |
| D10 | Major | Fifteen running totals tangle | Accepted: a provider × quarter grid. | §3.3 item 4 (c) | — |
| D11 | Major | The retirement axis stacks up to 19 deep | Accepted: plates. | §3.4 item 4, A-U13-5 | Tinker 19 on 12 Jun 2026; OpenAI 9 on 23 Oct 2026 (scheduled); SpaceXAI 8; Anthropic 7; deprecations OpenAI 14 on 22 Apr 2026. |
| D12 | Major | Four time axes with no shared geometry | Accepted: C-17. **Changed owner:** each unit asserts its own marks against C-17 in its own e2e at its commit, and U19 adds the cross-view check. A U19-owned check cannot run on the core units' commits. | C-17, §4 U19 | — |
| D13 | Major | The units cannot build on plain HEAD | Accepted: PIN-LAZY lands first as a frozen interface. | §5.2 | `motion.ts` has no `revealLate`; nothing sets `data-view-ready`. |
| D14 | Minor | The square Universe is too tall, and labels sit outside the view box | Accepted (side formula, view box −120 … 1,120, deck beside the graph at 1,200 px or wider). **Rejected:** the optional centre readout. With the view box change the inward chains reach radius 59, so the centre is no longer free. | §3.2 library work and item 1 | `lineageLayout.ts:23, :120-121`; `design-v2.css:982-987`. |
| D15 | Minor | The legend promises lines that are not drawn | Accepted. | §3.2 items 6-7, library work | `lineageLayout.ts:431-438, :480`. |
| D16 | Minor | Partial periods and coverage use neither kit recipe | Accepted. | §3.2 items 3-4 | 214 families with any date, 61 with a confirmed one; first-named dates run to 10 Sep. |
| D17 | Minor | No chapter rail; the domain chips are not a chart | Accepted. | §3.2 and §3.3 headers, §3.2 item 1 | Families per domain: safety 91 is the maximum. |
| D18 | Minor | Two underlines on the selected tab | Accepted. | §3.4 restyle, A-U13-1 | `primitives.css:327-339`; `motion.css:329-337`; `journal.css:222-238`. |
| D19 | Minor | Provider tiles are generic | Accepted: glyph unit-chart rows. | §3.4 item 3, A-U13-4 | 17 provider/platform rows; OpenAI has 67. |
| D20 | Minor | Axis start, lane order and tallies | Accepted. | §3.3 item 3 | Lane order recomputed; Xiaomi has no confirmed placement. |
| D21 | Minor | "Bars are buttons" must say what they do | Accepted. | C-15, §3.3 item 4 and keyboard | — |
| D22 | Minor | Two pairs of pins edit the same lines | Accepted: the map has one entry per line, and the test is split into four. | §3.1 P-LAZY-1, §5.3, P-U16-3/P-U17-4/P-U13-1 | `cosmic-foundation.spec.ts:108-207`. |
| D23 | Minor | Where the outline list sits in the DOM | Accepted. | §3.2 item 1, Table equivalents, A-U16-9 | — |

## Other corrections made while applying them
- §6.2: after P-LAZY-1 the smoke set is 134 tests (the one header-actions test becomes four), and
  A-LAZY-15 says so.
- §6.5: the measuring script now records content time, CLS, `data-stage`, the longest task after the mount
  mark, and `aria-disabled`.
- §6.6: the deny list gains "awaiting", "pending", "fully covered", observations/cells and sources as the
  counted thing. It runs with all row-adding toggles on, and a survey-state item was added.
- §3.3: the release-ledger chunk size reads 49.9 kB gz, as measured in a lazy build.

## Open questions only the owner can answer
1. **What counts as a "last-supported date"?** No entry has a separate last-supported field (0 of 252).
   The providers' pages give exact retirement dates for 88 retired and 32 scheduled entries, and the 28 Oct
   research (`shutdowns-a/b.json`) treats the shutdown date as the last-supported date. Should the pages
   label a provider's published retirement or shutdown date as "last supported", or show "last supported"
   only where a provider's page uses those words? The spec currently does the second: it shows the
   retirement date and says no entry has a separate last-supported date.
2. **FrontierMath v3 and v4.** The 28 Oct research (through search summaries, because epoch.ai could not be
   reached) finds only v1 and v2, and "Tier 4" is a difficulty tier. Did "v2/v3/v4" mean the tiers (Tiers
   1-3, Tier 4), or later versions seen elsewhere? Until the owner says, the graph shows v2, with v1, v3 and
   v4 as unconfirmed plates.
3. **When the history refresh lands.** Under the stricter survey-gap rule, the default Q3 2026 vs Q3 2025
   comparison includes only 4 of 15 providers until U-DATA re-runs the ten batches that had no web search.
   The spec follows "core first" and lands U-DATA after the core views. Does the owner want U-DATA first,
   so the views go out with wider coverage?

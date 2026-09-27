# Site and Journal upgrade — 26 September 2026

This pass audited every page of the site for consistency and logic, rebuilt the Journal as a publication with new essays, and made figures in Journal prose computed rather than typed. It did not change benchmark data, score importers, pricing parsers or the recovered Frontier Pulse story; the story's generated page is untouched and only its separately owned integration layer changed.

## What the audit found

| Finding | Why it mattered | Resolution |
| --- | --- | --- |
| *Where the scores come from* and *A guide to every visual* still stated the September 7 score layer: 1,812 observations from 17 reports, 60 identities, 327 missing cells, 14 known release dates. | Published articles contradicted the Overview (2,022 observations, 18 reports, 75 identities, 358 missing). | Both documents now state current counts, with the September 7 layer described as history. The *Where the scores come from* summary is computed from the snapshot, and a unit test compares both documents with the imported data. |
| "Journal" named two different places: the top bar's link to the home story and the rail's article index. The in-dashboard story was called "Continuum studio", an internal codename. | Readers could not tell the story from the articles. | One set of names: **Frontier Pulse** (story at `/`), **Pulse studio** (the story inside the dashboard), **Journal** (articles). The top bar's home link reads *Frontier Pulse*, with the accessible name *Back to Frontier Pulse* so the visible text is part of its name. |
| Browser titles cited "The frontier. In motion.", the tagline of a later deliverable the repository records as unrecovered; the dashboard used *UniBench Dashboard — …* with taglines such as *Frontier intelligence, mapped.* as page names. | Tabs, bookmarks and shared links named things that are not on the page. | *Frontier Pulse — UniBench* at `/`; workspaces use their navigation label (*Benchmark catalog — UniBench*); posts use their title (*… — UniBench Journal*). |
| The favicon was a red "U" square unrelated to the three amber bars used in the rail, the mobile top bar and Frontier Pulse. The mobile top bar spelled the brand *UNIBENCH*. | Inconsistent brand marks. | Favicon and a new 180px touch icon draw the three-bar glyph; the mobile top bar shows the glyph and *UniBench*. |
| The Help dialog was titled *A field guide to the atlas* everywhere and listed ⌘K as *Search benchmarks*. | ⌘K searches workspaces, chapters, reports, models, posts and benchmarks; `/` searches the catalog. | *Help & shortcuts* describes both shortcuts correctly, lists every workspace by group from the same navigation data, and links to the Start here guide. |
| 18 generated report digests visually dominated seven articles, which were repository documents with shell commands; on a 390px phone the Journal index was 12,229px tall. | The Journal did not read as a publication. | A front page (below) and seven essays written for readers. At 390px the front page is 7,159px tall while holding 33 posts instead of 25. |

## The Journal

- **Front page.** The release roundup leads, beside the newest report digest and the changelog. Then the four-part *Start here* series with read progress, essays and field notes, and a compact report desk. Every post appears exactly once (unit-tested); a filter or search shows one grid of matches.
- **New posts.** *Start here: UniBench in five minutes*; *How to read a benchmark score in five questions*; *Why we never average across benchmarks*; *Missing is a value*; *What an API price tells you — and what it doesn't*; *A review has a version*; *What's new in UniBench* (a changelog built from the repository's dated records); and *Frontier releases, June–September 2026*, a roundup regenerated from the release registry.
- **Live figures.** Essays cite `{{fig:key}}`, `{{obs:id}}` or `{{fig:price.model.tier.field}}` instead of typing numbers. Each renders as a chip with an evidence-cell glyph; hovering or focusing shows what it counts and its source; selecting it opens the exact workspace state (for an observation, the exact cell in Model scores). Unresolvable references fail `npm test`.
- **Reading.** Key points, pull quotes and notes, series navigation, three related posts, *Copy link* and *Cite*, read markers kept in this browser only, and print styles without the reading chrome.

Every quoted fact in the essays was checked against the checked-in data or a dated repository document. Observation values and prices are never typed by hand; historical counts in the changelog are labelled as of their date.

## Pulse studio

A second pass rebuilt **Pulse studio** (`/dashboard?view=continuum`), Frontier Pulse inside the dashboard. Every chapter and every story dialog was captured at 390, 1024, 1440 and 1920 px in both themes, with and without motion. As before, only the story's integration layer (`public/continuum/integration.css`, `integration.js`) and the dashboard's frame changed; the generated story page is untouched.

| Finding | Why it mattered | Resolution |
| --- | --- | --- |
| Two bars were stacked: the dashboard's top bar, then the story's own 54px tool row with a second **⌘K** search (*Search the evidence*) and a filled *Model scores* button. | The studio read as a second site pasted under the dashboard, and ⌘K meant different things depending on where the focus was. | One **studio bar**: a chapter stepper on the left, the story's tools on the right. The story search is *Find evidence* (`/`). ⌘K anywhere in the studio opens the dashboard's *Search everything*, and a chapter chosen there opens in place. *Scenario* (a chapter, not a tool) is dropped, and *Model scores* is a quiet tool. |
| The chapter index was a column of numbers (`00`–`07`) beside the dashboard's own rail; at 1024 and 390 px it sat on top of chapter text. | Two rails side by side, and text under the index. | The index is a **stepper** in the studio bar. Each chapter has a short track that fills as it is read, and the current chapter shows its name. On phones the stepper yields to the transport's scrubber. |
| Dialogs said *CONTINUUM / SEARCH*, the build's codename, and their backdrop dimmed only the pane while the dashboard's rail and top bar stayed sharp and clickable. | The codename contradicted the naming pass above, and dialogs did not read as dialogs. | Dialogs are named for their place and tool (*Pulse studio · Evidence ledger*; *Frontier Pulse · …* on the home page). While one is open, the dashboard veils its rail and top bar with the same backdrop, and a click there closes the dialog. |
| At 1024 px the field's counts were clipped under its call to action, and its release list ran into the lens switch. Chapter content (the Scenario studio's last line) sat under the transport, and at 1024 px the Origins view switch covered its own paragraph. | Overlaps at common window sizes. | Chapters start below the bar and end above a compact, centred transport. The field is one grid inside the pane: headline and promise beside the release rail, then figures and lenses, then providers. The Origins switch follows its paragraph. A new browser test checks that the key controls of every chapter clear both bars and are not covered, at 390, 1024 and 1440 px. |
| Segmented choices were separate outlined buttons that jumped. The Frontier timeline's rotated release names ran into their dates. A disabled *Export notebook* read as a dimmed accent. *Play tour* wore a link arrow. | Small defects on surfaces people use constantly. | Segmented controls share one track, with a thumb that slides to the pressed choice. Timeline names stop short of their dates. Disabled primary actions read as unavailable, and the tour button shows a play glyph. These apply on the home page too. |

**Motion.** The studio now has purposeful motion:
- **Arrival.** The tools and chapter steps settle in sequence and the transport rises, while the dashboard's loading intro completes its scan and lifts away.
- **Chapter change.** The current step's name slides in, and the tracks ease to their new fill.
- **Dialogs and toasts.** Dialogs rise over a fading backdrop, the dashboard's veil fades in with them, and the toast slides up.
- **Segmented controls.** The thumb springs between choices.

All of it runs only while the story's motion is on. That state already respects the operating system's reduced-motion setting, the story's motion menu and reading mode; a browser test checks both states.

## Third pass: motion, a chapter guide and a Journal series

A third pass added motion to every workspace and the Journal, a chapter guide beside Pulse studio's story, and a four-part Journal series about the story. As before, no data, importer or parser changed, and the story's generated page is untouched.

### Motion on every page

| Where | What moves |
| --- | --- |
| Every workspace and the Journal | Blocks below the fold wait, then arrive once as they are reached, each kind in its own way. Metric cards lift, section headings wipe up, and the two sides of a paired layout slide in from their own side. Charts, tables and diagrams come into focus, card grids and lists cascade, and panels rise. Blocks already on screen play at once, in document order. One observer per page marks them (`CHOREOGRAPHY` in `src/lib/motion.ts`); the first matching rule wins. Frontier lab and the story frame keep their own motion. |
| Charts | Catalog, domain and report-count bars sweep from their baseline. Publication density sweeps across and its events pop in. Review dots pop, and Observatory domain bands drop in sequence. Bars glide to new values instead of jumping. |
| Diagrams | The Evidence protocol flow and the Ontology diagram step in with their connectors drawing between steps. Agent monitor's plan draws its dependencies, then its queued steps pop in. |
| Headline numbers | The review inventory and the Fetch & pricing and Evidence metrics count up, as the Overview's figures already did. |
| Scrolling a page | A 2px line under the top bar tracks the page (Journal articles keep their own reading progress), and the page header recedes as the page moves on. |
| Articles | List items step in. |

Arrival motion uses clip paths and the individual `translate` and `scale` properties, never width or height, so layout sizes stay true while it plays. Blocks holding a slider, such as the publication timeline, only fade in, so a handle never moves under the pointer. Under reduced motion nothing is marked to wait, and every page renders complete and still.

### Pulse studio: a chapter guide

A guide now sits beside the story and follows the chapter being read.
- **Contents.** For each chapter: what it shows, three notes on how to read it, live figures from the snapshot, things to try in the story, Journal essays, and the chapter's workspace. The workspace link carries the story's report or cell along, as the chapter heading's own link does.
- **Try it in the story.** Each action presses one of a fixed set of story controls in its own chapter, or opens one of seven story tools. Examples: switching to the Sphere lens, drawing Compare as a spectrum, following the evidence in Lineage, and breaking the verifier in Workflow. The story ignores any other request, and a unit test checks every guide action against the story's own list.
- **Placement.** It docks beside the story wherever the story keeps at least 761px, covers the story below that, and is a sheet on phones. It opens by default from 1,600px and remembers the reader's choice. A *Guide* button in the studio bar shows whether it is open and returns focus when it closes. While a story dialog is open, the guide dims with the dashboard's rail and top bar, and a click on it closes the dialog.
- **Studio bar.** With the guide docked the story is narrower, so the studio bar compacts: search and the guide keep only icons, then the tour its glyph, then *Model scores* goes, since every chapter heading and the guide carry it. On phones the *Guide* button sits beside search.
- **Motion.** Chapter notes arrive from the side the reader is moving towards. Figures count up over meters that draw, and an action confirms with a check.

### A Journal series: Inside Frontier Pulse

Four new essays explain the story, and the Journal's front page places them before the report desk:
- *A guided tour of Frontier Pulse*
- *Trace a number to its source*
- *What a scenario can — and can’t — tell you*
- *Keep authority separate: the Workflow chapter*

Their counts and values are live figures. Quotations are the story's own text. The Scenario essay's worked example (a cutoff of about 72.0, two of four cells eligible, 36 to 72 call slots, $0.72 to $1.44) is recomputed from the snapshot by a unit test. Journal links can now open a Pulse studio chapter, for example `/dashboard?view=continuum#v=4&act=workflow`; an unknown chapter is dropped. The story's last chapter ends with the same four parts, on the home page and in the studio.

## Checks

Results are recorded exactly as executed, in a 4-CPU Linux container with Node 22, Python 3.11 and the preinstalled Chromium. Browser tests ran against the production build served by `python3 -m backend.service --port 4317`.

| Check | Result |
| --- | --- |
| `npm test` (Vitest) | 265 passed across 14 files. 249 existed before this change and still pass; 16 are new: quote and figure parsing, strict front matter, every live figure and essay link resolving, the one-post-once front page, the series, related posts, citations, price and observation figures, and the two published documents agreeing with the imported data. |
| `npm run test:python` | 137 passed. |
| `npm run check:data` | All four read-only reconstruction checks passed. |
| `npm run typecheck`, `npm run build` | Passed. Vite still warns about the main chunk: 1,290 kB (1,231 kB before). |
| `tests/e2e/journal.spec.ts` | 11 of 11 passed on the build before the final label and help changes. A twelfth case for the help dialog was added afterwards. |
| First full browser run (3 workers, pre-final build) | Stopped at test 202 of 319. Every test in the files alphabetically before `pulse-buttons.spec.ts` passed, about 187 cases. Four `pulse-buttons` cases exceeded their 30 s or 120 s budgets while three Chromium workers software-rendered the Pulse canvases at a load average near 11. None failed an assertion. The run was stopped so the final build could be tested. |
| Final build, general partition (3 workers) | **246 of 246 passed in 6.2 minutes.** These are the 19 spec files other than `homepage.spec.ts` and `pulse-*.spec.ts`, including the updated Journal (12 cases), shell navigation (37), dashboard, Overview, readability and review suites. |
| Final build, Pulse and homepage partition (1 worker) | **74 of 74 passed in 10.3 minutes**, including the four `pulse-buttons` cases that had exceeded their budgets under three-worker load. With the general partition, **all 320 cases in the suite passed against one build** (`index-0r6iUHak.js`, commit `1cfc7bd`). The Vercel preview of that commit served the same bundle hash. |
| Follow-up commit `0eee0df` (one CSS aspect ratio) | Rebuilt. `npm test`: 265 passed. Typecheck passed. `journal.spec.ts`: 12 of 12 passed; it checks the Journal pages at 320, 375, 768 and 1440 px. |
| Visual review | Journal front page, essays, roundup, Overview, Pulse studio and home were inspected at 375/390, 1024, 1440 and 1920 px, in both themes where colour changed. Figure chips and their evidence cards were inspected at 2× in both themes. |

### Second pass: Pulse studio

The same machine and method; browser tests ran against the build of commit `8382086` (`index-nGxSyC5T.js`).

| Check | Result |
| --- | --- |
| `npm test` (Vitest) | 267 passed across 15 files. The 2 new cases check that a chapter chosen in *Search everything* maps to its chapter. |
| `npm run typecheck`, `npm run build` | Passed. Main chunk 1,292 kB (1,290 kB after the first pass). |
| `npm run test:python`, `npm run check:data` | 137 passed; all four read-only reconstruction checks passed. No Python or data file changed in this pass. |
| `tests/e2e/pulse-studio.spec.ts` (new, 10 cases) | Checks the following; every case passed in both Pulse runs below. <ul><li>The stepper's place and state.</li><li>⌘K and `/` inside the studio.</li><li>A chapter from *Search everything* opening in place.</li><li>The dashboard veil and click-to-close.</li><li>Each chapter's key controls clearing both bars, uncovered, at 1440, 1024 and 390 px.</li><li>The field's rail staying beside the headline and above the lenses.</li><li>The segmented thumb.</li><li>Motion on and reduced.</li><li>Dialog names on the home page.</li></ul> |
| General partition (3 workers) | **245 of 246 passed in 6.1 minutes.** The failure was `live-sources.spec.ts:190`. It reads the recorded requests immediately after a click without retrying, while the page's request is recorded asynchronously, so it can lose that race under three-worker load. It passed when re-run alone (2.7 s) and passed in the first pass's full run, and neither the test nor the Fetch & pricing code changed here. The fix, left out of this change, is to poll: `await expect.poll(() => service.requests).toContainEqual(…)`. |
| Pulse and homepage partition (1 worker) | **84 of 84 passed in 10.9 minutes**: the homepage and the six Pulse spec files, including all 10 new studio cases and `pulse-destinations.spec.ts`. With the general partition, **329 of the suite's 330 cases passed against one build**; the one failure is the request race above. |
| Earlier Pulse run, on the build before two small fixes | 73 of 73 passed in 10.4 minutes. The two fixes were the ⌘K hand-off guard for a page opened on its own and press easing on segmented buttons. That run left out `pulse-destinations.spec.ts`; the final run includes it. |
| Visual review | Every Pulse studio chapter and story dialog at 390, 1024, 1440 and 1920 px in both themes, with and without motion. Filmstrips of the arrival, the segmented thumb and the stepper with motion on. The home page at 390 and 1440 px, checked for regressions. |

### Third pass: motion, the chapter guide and the Journal series

The same machine and method. The Pulse and homepage partition ran on build `index-CMQ7hkPE.js`. After it, one bullet was added to *A guided tour of Frontier Pulse* and `motion.css` was reformatted (the compiled stylesheet is byte-identical). Everything else ran on the final build of the committed tree, `index-CQ1tL_tF.js`.

| Check | Result |
| --- | --- |
| `npm test` (Vitest) | 277 passed across 15 files. The 10 new cases check:<ul><li>reading a story place from its hash;</li><li>that the guide covers every chapter in order;</li><li>that its figures and essays exist;</li><li>that every *Try it* action is on the story's own list, in its own chapter;</li><li>that each chapter's workspace carries the story's report or cell;</li><li>that the story's closing series matches the Journal's titles;</li><li>that Journal links and related buttons open a studio chapter, and an unknown chapter is dropped;</li><li>that the Scenario essay's worked example follows from the snapshot.</li></ul> |
| `npm run typecheck`, `npm run build` | Passed. Main chunk 1,328 kB (1,292 kB after the second pass): the guide, the four essays and the motion hooks. |
| `npm run test:python`, `npm run check:data` | 137 passed; all four read-only reconstruction checks passed. No Python or data file changed. |
| New `tests/e2e/pulse-guide.spec.ts` (8 cases) and `motion.spec.ts` (2 cases) | All 10 passed on the final build: the guide's 8 in 24 s, and the motion cases in the general partition. On their first run one guide case failed and exposed a real bug: a Journal link to a chapter opened Pulse studio on chapter 00, because writing the link's query parameters replaced the URL after the chapter hash was set. The hash is now set last. |
| General partition (3 workers) | **248 of 248 passed in 6.4 minutes**, including the two motion cases. An earlier run, on the build before the last fixes, failed two cases, both caused by this pass and both fixed:<ul><li>The Journal's Methodology filter now holds three more essays, so its count moved from 4 to 7.</li><li>A pointer drag on the publication timeline missed its handle because the block was still rising into place. Blocks holding a slider now only fade in, so a handle never moves under the pointer.</li></ul> |
| Pulse and homepage partition (1 worker) | **92 of 92 passed in 11.5 minutes**: the homepage and seven Pulse spec files, including the new guide spec. |
| Vercel preview | Ready for commit `12248b8`, serving the tested bundle (`index-CQ1tL_tF.js`, `index-kalDdl3D.css`). |
| Visual review | The guide at 1920, 1600, 1440, 1366, 1280, 1200, 1100, 1024, 900, 768 and 390 px: no page overflow at any width, and the studio bar's stepper clear of its tools at every width that shows it. It was also captured docked, as a drawer and as a sheet, in both themes, with a story dialog open, and at the story's end with the series cards. Motion filmstrips of the Overview, Evidence, Ontology, Benchmark intelligence, Model scores and an article. |

### Follow-up: Comparison lab motion and a six-part series

A motion audit loaded every workspace and listed large blocks with no scroll choreography on themselves, an ancestor or a descendant. None remained. Comparison lab and Agent monitor had the fewest animated blocks. Agent monitor's plan already draws itself; Comparison lab was filled in.

| Change | Detail |
| --- | --- |
| Comparison lab | The summary figures lift in, presence marks in the membership matrix pop in row by row, and each benchmark's report bars sweep in, total first. Like every chart, they wait until their section is revealed. |
| *Inside Frontier Pulse* in six parts | Two new essays: *Everything starts somewhere: the Origins chapter* and *One evaluation, three views: the Compare chapter*. The series now follows the story's order (tour, Origins, Compare, Lineage, Workflow, Scenario). The tour links each part by its new number, the chapter guide lists the new essays for Origins and Compare, and the story's last chapter shows six cards; their count and the "six-part" wording come from the list. The Journal lays this series out three across. |
| Per-report live figures | `{{fig:report.<source>.<cells|numeric|missing|models|evaluations>}}` counts one report's cells, so the Origins essay types no number. |
| Guide feedback | When a *Try it in the story* action presses a control, that control rings twice with the accent colour, only while the story's motion is on. |
| `live-sources.spec.ts` | Two assertions read the mock service's recorded requests right after a click, while the routed request is recorded asynchronously; this is the race behind the second pass's one failure. They now poll until the request arrives, with the same expected values. |

Every quotation in the two new essays was checked against the story's source, and the claims about what each control does were read from the story's own code. A unit test recomputes the Compare essay's worked distribution (1, 1, 0, 1 and 1 cells in five equal-width bins) from the snapshot.

| Check | Result |
| --- | --- |
| `npm test` (Vitest) | 279 passed across 15 files. The 2 new cases recompute the Compare essay's distribution and check that per-report figures resolve and reject malformed keys. |
| Targeted browser specs | On the final build (`index-7YV0tBAt.js`): `pulse-guide.spec.ts` 8 of 8, including the ring; `journal.spec.ts` and `motion.spec.ts` 14 of 14. Earlier in the follow-up: `live-sources`, `dashboard` and `shell-navigation` 73 of 73. |
| Full browser suite | On build `index-l0rqjtBq.js` (commit `fe6a189`): general partition **248 of 248** in 6.5 minutes. Pulse and homepage partition **91 of 92** in 11.7 minutes. The one failure was the new ring check: the run loaded it from the working tree while the build under test predated the ring, and it passes on the final build. After that run, the only changes were the ring and two one-sentence corrections to the new essays. |

### Second follow-up: the Field and Context chapters, and the release rail

Checking the chapter guide's notes against the story turned up one that was false. The guide says each release in the field's rail shows its evidence cells or *registry only*, but this integration layer had hidden that label from the start, leaving a list of names.

| Change | Detail |
| --- | --- |
| Release rail | Each of the eight newest releases now shows the story's own label (*36 evidence cells*, *registry only*) beside its name, or under it where the rail is 1,100px wide or less. Labels of releases with cells carry the accent; six of the eight are registry only. The studio's rail is size-contained so a long list scrolls, and containment held every row to its 34px minimum, so a second line would have overlapped the next row. Rows now take their own height, and the rail may grow to 400px so the list fits at 1440×900. |
| *Inside Frontier Pulse* in eight parts | Two new essays. *One mark, one original cell: the Field chapter* covers what decides a mark's position, the three lenses, the provider chips, the release rail and the labelled background layers. *Same cell, different perspective: the Context chapter* covers the original matrix, within-row tint and the protocol scanner's eleven recorded fields. The series now has one part per chapter, in story order, except Absence, which *Missing is a value* covers in Start here. The Journal and the story both lay the eight parts out four across. The series wording now takes its article from the count, so it reads "An eight-part series", not "A eight-part series". |
| Chapter guide | Chapters 00 and 03 list their new essays first. |

Every claim in the two essays was read from the story's code or its rendered page. Three were checked at run time:
- The rail's labels.
- The Context essay's tint example: in the MiniMax M3 report, Claude Opus 4.7 is the strongest BankerToolBench cell and the faintest BrowseComp cell.
- The protocol scanner's opening comparison: six fields the same, two different and three not established, where the two conditions differ only in their "Source column" phrase.

A unit test recomputes the tint example from the snapshot, and the new `tests/e2e/pulse-chapters.spec.ts` holds both examples to the story as it renders.

| Check | Result |
| --- | --- |
| `npm test` (Vitest) | 280 passed across 15 files. The new case recomputes the Context essay's tint example from the snapshot; the series and chapter-link cases now cover eight parts. |
| `npm run typecheck`, `npm run build` | Passed. Main chunk 1,352 kB, mostly the two essays. |
| General partition (3 workers) | **248 of 248 passed in 6.3 minutes** on `index-CPcLGo_V.js`. The only change after that build was two wording corrections in the Field essay: the helix winds around an upright axis, and the layers key's quoted line is its closing note. |
| Pulse and homepage partition, plus `journal.spec.ts` (1 worker) | **106 of 106 passed in 12.3 minutes** on the final build, `index-C2hQ18cT.js`. The run covered the homepage, eight Pulse spec files including the new `pulse-chapters.spec.ts`, and the Journal. |
| Visual review | The rail at 1920, 1440, 1024 and 390px, on the home page and in the studio, in both themes; both essays, with every live figure resolved; the eight-part grids in the Journal and at the story's end. |

### Third follow-up: the Absence chapter, uncaptured pairs and the changelog

With the Field and Context chapters covered, Absence was the only chapter without a part of its own. *Missing is a value*, in Start here, explains missing cells across the dashboard. It does not cover what the chapter separates: cells a report printed without a number, and pairs that have no cell at all.

| Change | Detail |
| --- | --- |
| *Absence is information: the Absence chapter* | The two fields (numeric cells on the left, nonnumeric on the right) and the kind filter; what a nonnumeric cell's label records, from its three kinds of dash to “Not numerically labeled”; and uncaptured combinations, the evaluation–configuration pairs in a report's grid with no cell, which the story keeps apart and never draws. |
| *Inside Frontier Pulse* in nine parts | One part per chapter after the tour, in story order. The Journal and the story lay the nine parts out three across, and the series reads "A nine-part series". The chapter guide lists the new essay first for chapter 02. |
| `{{fig:uncaptured}}` and `{{fig:report.<source>.uncaptured}}` | Count evaluation–configuration pairs inside each report's grid with no cell: 1,433 across the snapshot, 546 of them in the DeepSeek V4.1 Flash report, whose tables set different groups of models against different evaluations. A full grid, such as MiniMax M3's, has none. |
| Changelog | *What's new in UniBench* listed only the Journal's rebuild under September 26. It now also lists Pulse studio's rebuild, the chapter guide, the *Inside Frontier Pulse* series, the motion work and the release rail's labels. |

The essay's claims were checked against the data and the story:
- Most nonnumeric labels are dashes, in three characters.
- Each “Not numerically labeled” cell's conditions say the value was not read off the chart, in one of three phrasings.
- The two counts are the story's own.
- An uncaptured pair shows as a dash in Context's matrix.

Unit tests cover the first two and the new figures, and `pulse-chapters.spec.ts` covers the last two.

All 24 of the chapter guide's reading notes and its eight summaries were then reread against the story's code and rendered page. The release rail's note, fixed in the second follow-up, was the only false one.

| Check | Result |
| --- | --- |
| `npm test` (Vitest) | 282 passed across 15 files. The 2 new cases count uncaptured pairs independently of the figure (across the snapshot, in DeepSeek V4.1 Flash, and none in MiniMax M3's full grid), and check the essay's claims about labels: most are dashes, in three characters, and every "Not numerically labeled" cell says it was not read off a chart. |
| `npm run typecheck`, `npm run build` | Passed. Main chunk 1,358 kB. |
| General partition (3 workers) | **248 of 248 passed in 6.3 minutes** on `index-CdkTC7eE.js`. The only change after that build was the changelog entry. |
| Pulse and homepage partition, plus `journal.spec.ts` (1 worker) | **107 of 107 passed in 12.6 minutes** on the final build, `index-Ba5oCbVI.js`, including the new Absence case in `pulse-chapters.spec.ts`. |
| Visual review | The Absence essay, with every live figure resolved; the nine-part grids in the Journal and at the story's end; the changelog's new links. |

### Fourth follow-up: a glossary, and part links held to their parts

| Change | Detail |
| --- | --- |
| *A glossary of the evidence* | A Journal guide that defines each term the story and the dashboard use once, with its live figure and where to see it. It covers the evidence (cell, source report, configuration, evaluation, cohort, unit and direction, conditions, publisher-reported), what is not there (nonnumeric cell, uncaptured combination, registry only), reading the story (lens, tint, protocol scanner, selected cell, notebook, gate) and the record behind it (snapshot, recorded capture, frontier registry). The tour links it, and the chapter guide lists it for chapter 00. |
| Part links | A unit test checks that every `[Part N](journal:…)` link names the linked essay's own part, so renumbering a series cannot leave a cross-reference behind. The series was renumbered twice in these follow-ups and each link was fixed by hand. Breaking one link on purpose made the test fail. |

The glossary's definitions reuse wording already checked in the series. One claim was checked afresh against the data: configurations are exact setups, and their names show base models, harness runs (*DeepSeek V4.1 Flash · Codex*) and safeguard variants as separate configurations.

| Check | Result |
| --- | --- |
| `npm test` (Vitest) | 283 passed across 15 files, including the new part-link check. |
| `npm run typecheck`, `npm run build` | Passed. Main chunk 1,364 kB. |
| General partition, plus `pulse-guide`, `pulse-chapters` and `homepage` (3 workers) | **277 of 277 passed in 7.2 minutes** on `index-BvgNEiOa.js`. The only change after that build was the glossary's essay links, which now name each essay by its title rather than a part number the glossary sits outside of. |
| `journal.spec.ts` and `pulse-guide.spec.ts` (2 workers) | **20 of 20 passed** on the final build, `index-CABmhaJh.js`. |
| Visual review | The glossary, with all 24 live figures resolved; the chapter guide's four readings for chapter 00. |

### Fifth follow-up: Context at laptop heights

A visual pass over all eight studio chapters at 1440×900 and 390×844 found one layout problem the tests did not. Context's table pages six evaluations at a time, but on laptop screens its heading, tools, caption and baseline took most of the height.

Rows fully visible in the studio, before and after:

| Screen | Before | After |
| --- | --- | --- |
| 1280×720 | 2 of 6 | 3 of 6 |
| 1366×768 | 3 of 6 | 5 of 6 |
| 1280×800 | 3 of 6 | 5 of 6 |
| 1536×864 | 5 of 6 | 6 of 6 |
| 1440×900 | 5 of 6 | 6 of 6 |

The fix applies only to Context, and only on screens 900px tall or less. The report menu sits beside its label, the caption and baseline tighten, and rows slim to 37px (from 41–44px). Screens from 1680×1050 up already showed all six rows and are unchanged. The home page gains too: at 1366×768 it now shows all six rows, up from four. A new case in `pulse-chapters.spec.ts` checks 1440×900 and 1366×768, and fails on the previous stylesheet.

| Check | Result |
| --- | --- |
| Pulse and homepage partition (1 worker) | **96 of 96 passed in 12.1 minutes**, including the new laptop-height case. The stylesheet is a static file, so the JavaScript and CSS bundles are unchanged from the fourth follow-up (`index-CABmhaJh.js`). |
| The new case against the previous stylesheet | Fails as it should: 5 rows at 1440×900. |
| Visual review | Context at 1366×768 in the table and scanner views. The scanner still scrolls inside its space: its eleven-field table is taller than a laptop screen, and the same scanner opens as a full dialog. |

Some specs (`frontier`, `frontier-quality`, `live-backend`, `monitor`) rewrite tracked screenshots under `artifacts/`. Those rewrites were restored after each run and are not part of this change.

### Sixth follow-up: the release radar, the rail's highlight and the field on short screens

The field's reactor drew the eight newest releases as empty circles on a tilted ring, with names cut to eleven characters (*Q 3.8-Omni-*). Every release sat at the same depth, so the ring said nothing the rail beside it did not say better. It is now a release radar:

- One flat ring holds a dot per release, in the rail's order clockwise from the top. A dot is filled where the snapshot holds evidence cells and hollow where the release is registry only.
- Each dot names itself in full with what the snapshot holds (*DeepSeek V4.1 Flash · 36 evidence cells*). The selected release is named until another is pointed at, in the radar or the rail, which light up together, and a beam turns the short way to the release named.
- While motion is on, a sweep circles the ring every eight seconds and each dot pings as the sweep passes. The story redraws the dots on every change, so the new pings take the sweep's start time and stay in step. A new selection locks on with a ring. On arrival the rings grow, the dots rise in the sweep's order and the beam reaches out.
- Without motion the radar is still, and its core is centred. The story's reduced-motion rule had left the core 61px off centre.
- The radar is dropped on phones, where the field's copy already covered it, and it stays out of the studio as before.

Around it:

- **The rail's highlight slides.** One highlight moves to the selected release, with a little give, instead of jumping between rows. It follows row sizes as fonts load and the window changes, on the home page, in the studio and in the phone strip.
- **Short screens.** On the home page the field's note had covered the top of the figures at 1280×720, and all of them at 1024×640. From 800px tall down the note tightens; from 760px its second link (*Scroll into the evidence*) yields to the transport's next step; from 660px the provider strip yields and the figures move down. The studio's grid layout is unchanged.
- **Count-ups.** A count could show a negative first frame (*-2*) when the browser stamped the frame before the count began; it now holds at the start.
- **Writing.** The Field essay gains a paragraph on the radar. It says the sweep is a way of reading the list, not a live feed: the releases are the snapshot's, dated at the head of the rail. `DESIGN.md` now lists the few things that loop, all of which stop with reduced motion and the story's motion setting, and adds the radar and rail to its motion table.

The first Pulse run caught one regression of this change: at 768px the radar's core captions were 9px, under the story's 11px floor (`pulse-experience.spec.ts`). The core now keeps 11px captions in an 80px circle from 1,100px down. The same review found the note's fading edge dimming the radar's left dot and label at 768px; the radar now sits on the rail's layer.

Three new cases in `pulse-chapters.spec.ts` hold the radar to the rail (names, statuses, order, ring geometry, the core's count and centring, the beam and the hover link), check the sweep and ping timing across a redraw and the rail's highlight, and check the figures at three short screen sizes.

| Check | Result |
| --- | --- |
| `npm test` | 283 passed across 15 files. |
| `npm run build` (includes `tsc -b`) | Passed. Main chunk `index-Cnh2Qyh5.js`, 1,365 kB. |
| General partition (3 workers) | **248 of 248 passed in 6.5 minutes** on `index-B0lRkxsS.js`. After that build only the Field essay's wording, the radar's core size below 1,100px and its layer changed; `journal.spec.ts` was run again on the final build with the Pulse partition. |
| Pulse and homepage partition (1 worker) | **111 of 111 passed in 12.5 minutes** with `journal.spec.ts`, on the final build. The first run, before the 768px fix, passed 98 of 99. After the final run, two edits to the static layer (a comment moved; the 250px radar kept to screens taller than 800px) were rechecked with `pulse-chapters`, `pulse-experience`, `homepage` and `pulse-parity`: 40 of 40. |
| The new cases against the previous layer | All three fail as they should: no radar, no sweep, and the figures covered at 1280×720. With the ping sync removed a ping lags the sweep by 1,250ms; without the core's `translate` it sits 61px off centre. |
| Visual review | The radar at 1920, 1600, 1440, 1366×768, 1280×720, 1024, 900, 800, 768 and 761px wide, in both themes and without motion; its arrival, frame by frame; hover, selection and lock-on; the rail's highlight on the home page, in the studio and on a phone; the field at five short sizes. No width overflows the page. |

### Seventh follow-up: every chapter, read in

A second visual pass looked at all eight chapters: on the home page and in the studio, at 1440 and 390px, and in their live states (a simulation run, the spectrum and distribution views, a scenario change). It found three kinds of problem:
- **Static figures.** The lineage path and the workflow stages sat still. The workflow's only connectors were 12px arrows.
- **Motion that repeated.** The story redraws a chapter's figure on every change, and the existing arrival motion replayed each time. Every click in the matrix faded the whole table back in. Every re-sort regrew every bar. Every simulation step made all six stage cards blink.
- **A missing proportion.** The Absence chapter showed 1,664 and 358 but not what share of the 2,022 cells each is. The story says so only in reading mode.

**Design thesis.** Frontier Pulse is an evidence instrument, not a leaderboard. The release radar's sweep becomes the story's way of reading evidence:
- **Arrival.** When a chapter arrives, an amber edge passes down it once, and the chapter's figure resolves in the order that edge reaches it.
- **Selection.** A new selection locks on with the radar's contracting ring.
- **Steady redraws.** A redraw of the same evidence stays still.
- **Change.** Evidence that changes glides or rolls to its new state.
- **Values.** Counts count up, but a score's value never animates its size, only its arrival.

The direction is unchanged: graphite, cool white, one amber signal. Everything runs only while the story's motion is on.

Per chapter:
- **Origins.** The eighteen column guides rise left to right; each report card's share of cells fills in the same order; the selected card locks on.
- **Absence.** A split bar between the two counts: 82% numeric, 18% nonnumeric, of 2,022 original cells. Its two shares grow towards each other and meet at the split. The share the filter or the pointer sets aside dims.
- **Context.** The matrix is read column by column. The pointer's row and column light up together, so a cell is read against its own row. The selected cell locks on.
- **Compare.** Bars are slimmer capsules and grow in row order. A re-sort keeps the bars drawn and glides the rows to their new places. Spectrum marks travel out from the start of the scale to their values.
- **Lineage.** The trace path draws from the publication to the cell, and each of the four steps lights as the trace arrives.
- **Workflow.** A track through the stages fills to the furthest stage the simulation has reached, with a token at its head. Selecting a stage to read about it moves nothing. The stage in hand beats while the simulation runs. Otherwise only what a step brings moves: a newly simulated stage draws its check, a gate that has just failed shakes once, and a new trace line slides in.
- **Scenario.** When an assumption changes, each figure rolls from its old value to its new one, through the studio's own redraws, and the allocation diagram's paths run for three short cycles.

A new `tests/e2e/pulse-motion.spec.ts` covers all of this with the Web Animations API, so it does not depend on timing.

Found while validating, and fixed:
- **The workflow replayed its news.** A re-read of the diff found that after a failed verification, reading about any other stage shook the failed gate again and slid the last trace line in again. The story redraws every stage and the whole trace on each change. Now only what a step brings is marked fresh: a stage simulated since the last redraw (from the first stage again when a run restarts), a gate that has just failed, and a new trace line. Arriving at the chapter clears the marks, so a failed gate rises with the other stages. A seventh case covers this. It failed on the layer before the fix: the gate still shook and the line still slid in.
- **A timeline handle that moved.** The general partition failed one Model scores case: a pointer drag on the publication timeline missed its handle. It passed alone, but failed 2 of 9 repeats across three workers, so it was not a one-off. The trace showed the cause. This PR's motion layer gives a block holding a slider a fade-only reveal, but the base stylesheet's generic 14px drop for waiting blocks still applied to it. The timeline waited 14px low and snapped up as it was revealed. A test that measured it inside that window aimed about 1px below the 26px handle. A waiting block that only fades now keeps its place. The third pass above said such blocks "only fade in"; that held only once they had arrived. A new `motion.spec.ts` case checks that the waiting timeline has no offset and does not move when revealed.

| Check | Result |
| --- | --- |
| `npm test` | 283 passed across 15 files. |
| `npm run build` | Passed, including `tsc -b`. The main bundle is `index-BezEkAVN.js`, 1,365 kB. |
| General partition (3 workers) | **249 of 249 passed in 6.6 minutes** on the final build, including the new `motion.spec.ts` case. An earlier run, before the slider fix, passed 247 of 248; the one failure was the timeline drag described above. |
| Pulse and homepage partition (1 worker) | **118 of 118 passed in 13.6 minutes** on the final build, with `journal.spec.ts` and all seven `pulse-motion.spec.ts` cases. |
| The new spec against the previous layer | All seven cases fail. Six fail because the motion is missing. "Without motion the chapters arrive still" fails there only because the workflow run state it waits for is new; it also fails on its own terms when the chapter sweep loses its motion gate. |
| The timeline drag case, 3 workers | Before the fix, 2 of 9 repeats failed. After it, **18 of 18** passed. |
| Visual review | All eight chapters settled at 1440 on the home page, and Absence and Workflow in the studio. Arrival films of Context, Compare and Lineage; a re-sort; the spectrum view; a full simulation run; a scenario change. Chapter layout on phones is unchanged: the new track and split bar are desktop-only. |

## Known limitations

- Read markers and series progress live in this browser's storage only, by design.
- The Open Graph tags omit an image. `og:image` needs an absolute URL, and the repository does not record the production domain.
- The Frontier Pulse story page itself is unchanged; everything above is in its integration layer and the dashboard's frame.
- On phones the story's tool row still scrolls sideways when its tools are wider than the screen: on the home page as designed, and in the studio with *Search*, *Guide*, *Notebook* and *Frontier* first.
- The chapter guide's notes are prose about the story as it renders today. A unit test checks that every guide action, figure and essay exists, but a change to what a chapter shows needs its notes reread by hand.
- The guide is part of Pulse studio only. On the home page, the story's last chapter links to the same Journal series instead.
- The guide's open or closed state is kept in this browser only.
- The home page keeps its own layout. On phones its chapter index still sits at the left edge of the story, as before; only the studio replaced it with the stepper.
- The selected evidence cell is drawn by the story's canvas as a small reticle. In some chapters it lands on or near a headline; it belongs to the preserved renderer and was left as is.
- The main bundle still triggers Vite's size warning: 1,365 kB, up 134 kB from 1,231 kB, mostly essay text and Journal components.
- `src/components/home/BlogHome.tsx` and `home.css` were already unused before this change. They were left in place; remove them in a separate change.
- Several workspaces keep numbered uppercase section labels such as *01 / RESEARCH DIRECTORY*. They are consistent with each other but not with the sentence-case rule in the design system; this is a candidate for a separate pass.
- Five files touched by one-line renames were not Prettier-formatted before this change. They were left as they were so the diff stays minimal.


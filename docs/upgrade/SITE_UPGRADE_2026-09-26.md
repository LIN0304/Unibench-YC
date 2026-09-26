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

Some specs (`frontier`, `frontier-quality`, `live-backend`, `monitor`) rewrite tracked screenshots under `artifacts/`. Those rewrites were restored after each run and are not part of this change.

## Known limitations

- Read markers and series progress live in this browser's storage only, by design.
- The Open Graph tags omit an image. `og:image` needs an absolute URL, and the repository does not record the production domain.
- The Frontier Pulse story page itself is unchanged; everything above is in its integration layer and the dashboard's frame.
- On phones the story's tool row still scrolls sideways when its tools are wider than the screen: on the home page as designed, and in the studio with *Search*, *Notebook* and *Frontier* first.
- The home page keeps its own layout. On phones its chapter index still sits at the left edge of the story, as before; only the studio replaced it with the stepper.
- The selected evidence cell is drawn by the story's canvas as a small reticle. In some chapters it lands on or near a headline; it belongs to the preserved renderer and was left as is.
- The main bundle still triggers Vite's size warning: 1,290 kB, up 59 kB, mostly essay text and Journal components.
- `src/components/home/BlogHome.tsx` and `home.css` were already unused before this change. They were left in place; remove them in a separate change.
- Several workspaces keep numbered uppercase section labels such as *01 / RESEARCH DIRECTORY*. They are consistent with each other but not with the sentence-case rule in the design system; this is a candidate for a separate pass.
- Five files touched by one-line renames were not Prettier-formatted before this change. They were left as they were so the diff stays minimal.


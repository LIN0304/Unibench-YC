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

Some specs (`frontier`, `frontier-quality`, `live-backend`, `monitor`) rewrite tracked screenshots under `artifacts/`. Those rewrites were restored after each run and are not part of this change.

## Known limitations

- Read markers and series progress live in this browser's storage only, by design.
- The Open Graph tags omit an image. `og:image` needs an absolute URL, and the repository does not record the production domain.
- The Frontier Pulse story is unchanged apart from its hero label and the Journal card copy. On phones its tool row still scrolls sideways, as designed.
- The main bundle still triggers Vite's size warning: 1,290 kB, up 59 kB, mostly essay text and Journal components.
- `src/components/home/BlogHome.tsx` and `home.css` were already unused before this change. They were left in place; remove them in a separate change.
- Several workspaces keep numbered uppercase section labels such as *01 / RESEARCH DIRECTORY*. They are consistent with each other but not with the sentence-case rule in the design system; this is a candidate for a separate pass.
- Five files touched by one-line renames were not Prettier-formatted before this change. They were left as they were so the diff stays minimal.


# UniBench — evidence workspace for frontier AI benchmarks

An editorial blog and a local research workbench for frontier models and the benchmarks used to evaluate them. The front door at `/` says what the site does and leads into the blog’s story and the dashboard, which have their own pages. The September 12, 2026 integration contains **75 named model/configuration identities, 1,664 numeric observations, 2,022 retained score observations, 316 evaluation variants, and 18 source reports**. A separate **26-entry frontier release registry** makes current releases discoverable even when their scores have not been imported. These figures describe retained source coverage, not every model or benchmark in the world.

The September 20 upgrade adds 190 preserved research records, 15 scoped benchmark reviews and local advisory inspection. See the [current production validation](docs/upgrade/VALIDATION_2026-09-20.md) and [78-criterion implementation state](docs/upgrade/IMPLEMENTATION_STATE.md) for verified behavior and unfinished deployment/provider capabilities.

A separate **benchmark atlas** preserves the complete September 6, 2026 source catalog: **527 typed records, 288 report mentions, and 27 source hubs**. Its detailed capability ontology supports front end, back end, design, repository engineering, agentic work, science, reasoning, safety, and other domains. Catalog membership and report counts are never substituted for model performance.

## Run locally

Install Node.js 20, 22, or 24+, npm, and Python 3. The local Python service uses the standard library. From the project directory, run:

```sh
npm ci
npm run dev
```

Open the [front door](http://127.0.0.1:4317/) or go directly to the [dashboard product](http://127.0.0.1:4317/dashboard?view=dashboard). `npm run dev` starts Vite on `127.0.0.1:4317` and the Python API on `127.0.0.1:4318`; Vite proxies `/api` to that service. Both ports must be free. The servers bind to loopback, and Vite uses a strict port. No model API key or account configuration is required to browse evidence or fetch public source pages.

For the complete production application, stop the development server, then run:

```sh
npm run build
npm run serve
```

`serve` hosts both the built `dist/` directory and `/api` on [localhost:4317](http://127.0.0.1:4317). Keep that process running while using Fetch or monitoring. To run development components separately, use `npm run backend` and `npm run dev:ui` in two terminals. `npm run preview` previews static assets only; use `npm run serve` to validate the production API as well.

To have UniBench send work to models, with scores that you set, through Claude Code, Codex, an API or any command, see [Run UniBench on your own computer](docs/LOCAL.md).

## Site pages

| Page | URL | Purpose |
| --- | --- | --- |
| **Front door** | [`/`](http://127.0.0.1:4317/) | What UniBench does in one look: 254 models as columns in 3D, in their company's colour and as high as they score, on four tests that Epoch AI ran. The scroll moves the same columns to their price, their source and an empty honeycomb cell where nobody measured. With a 34-second intro film. |
| **Frontier Pulse** | [`/pulse`](http://127.0.0.1:4317/pulse) | How AI got better and how we know, in one scroll: every exam result is a cell, and the same cells turn into a wall, ten exams, charts and ribbons, then into the reports behind the numbers. Each of the eight chapters of Pulse studio opens in place; see [docs/PULSE-FILM.md](docs/PULSE-FILM.md). |
| **Benchmark intelligence** | [`/dashboard?view=reviews&review=weirdml-v3`](http://127.0.0.1:4317/dashboard?view=reviews&review=weirdml-v3) | Browse 190 preserved research records, inspect 15 dated Epoch reviews with exact applicability, and check a local advisory review plan. |
| **Pulse studio** | [`/dashboard?view=continuum`](http://127.0.0.1:4317/dashboard?view=continuum) | Eight questions about AI, each with a picture to play with: which company is overdue, how many answers were wrong, what a dollar buys, who did better. *Everything* opens the first studio, one score in eight chapters, which also stands alone at [`/pulse/studio`](http://127.0.0.1:4317/pulse/studio); places in it saved as `/#v=4&…` or `/pulse#v=4&…` still open. |
| **Dashboard product** | [`/dashboard?view=dashboard`](http://127.0.0.1:4317/dashboard?view=dashboard) | Opens the **Overview**: the newest results, every report, coverage charts, most-reported models, the Journal and a resume strip; ⌘K searches everything. |
| **Model releases** | [`/dashboard?view=launches`](http://127.0.0.1:4317/dashboard?view=launches) | The main companies' models from their first 60 days on a public API, with their prices, as a comb of cells. Older ones are yours to add. The page checks for new ones every minute; see [the live model list](supabase/README.md). |
| **Leaderboard** | [`/dashboard?view=board`](http://127.0.0.1:4317/dashboard?view=board) | Who is best, six ways of asking: the order with its margins of error, all ten exams, every model against every other, the companies quarter by quarter, score for the money, and any two models in one shape. |
| **Every release** | [`/dashboard?view=since`](http://127.0.0.1:4317/dashboard?view=since) | Every AI model since ChatGPT came out on 30 November 2022, one cell each, by company and by year, with new ones added live. |
| **Model space** | [`/dashboard?view=space`](http://127.0.0.1:4317/dashboard?view=space) | 259 models as a city of two camps, closed and open, that turns in the hand; five charts of one question each; a room whose sides you choose; and every number as a list. See [the design system](docs/DESIGN.md#the-model-space). |
| **Agent monitor** | [`/dashboard?view=monitor`](http://127.0.0.1:4317/dashboard?view=monitor) | One job done by several agents, seen three ways, first as a rehearsal. On your own computer it runs the job for real; see [docs/LOCAL.md](docs/LOCAL.md). |
| **Score router** | [`/dashboard?view=router`](http://127.0.0.1:4317/dashboard?view=router) | The back office: your scores decide which model gets which kind of work, by the best score or by the best value, and what runs it. |
| **Evidence** | [`/dashboard?view=evidence`](http://127.0.0.1:4317/dashboard?view=evidence) | How sure we are of what: every test by how it was checked, and one number followed back to its page. |
| **Journal** | [`/dashboard?view=journal`](http://127.0.0.1:4317/dashboard?view=journal) | Essays with live figures, a release roundup regenerated from the registry, methodology articles from `docs/` and a generated digest for every imported report, each with its own URL. Start with [`post=start-here`](http://127.0.0.1:4317/dashboard?view=journal&post=start-here). |
| **Fetch & pricing** | [`/dashboard?view=live`](http://127.0.0.1:4317/dashboard?view=live) | Opens the product's source monitoring and official API pricing workspace directly. |
| **Model Card** | [`/dashboard?view=model&model=gpt-5-6-sol`](http://127.0.0.1:4317/dashboard?view=model&model=gpt-5-6-sol) | One page per model identity: 81 in all, the 75 score identities and 6 registry-only releases. The name over a dateline of its reports, results by capability in their original units with every missing value in words, where the evidence comes from, family, official price and sources. Add `&mcObs=<observation id>` to open it on one result. Every surface that names a model links here as “&lt;Model&gt; model card”; an unknown id shows an alert and no other model. |

### The front door

`src/front/` is its own small page: `main.tsx` loads it alone and leaves the dashboard and the story to their own addresses (`src/front/route.ts`). Its figures come from `src/front/data.json`, which `npm run data:front` writes from the imported reports and the model space's records, and `npm run check:data` compares with them. The words and links are HTML. `blocks.ts` says where every mark stands in each of the five scenes and which shape it has there, as pure functions of the data; `stage.ts` moves them with the scroll, using the model space's painter (`src/space/gl.ts`) and honeycomb (`src/space/comb.ts`). With motion reduced the picture changes from scene to scene without moving, and without WebGL a list of the best scores takes its place.

The intro film in `public/intro/` is 34 seconds of flat colour, large type and music, without a voice. `node scripts/build-intro.mjs` makes it, tall and wide, with its words as a caption file. `scripts/intro/film.ts` draws every picture from its time alone, with names and numbers from `src/front/data.json`; `pen.ts` holds the shapes, the rising letters and the solids, and `fall.ts` the small physics that lets the names fall and pile up. Where something moves, one frame is the mean of up to twelve moments, as in a camera. It needs `ffmpeg` and a Python with `numpy` and `soundfile` (`PYTHON=` names it). The words and the cuts are in `scripts/intro/timeline.json`. The music, `music.ogg`, is written by `scripts/intro/score.py`; `sound.py` adds a sound for everything that lands, locks or is pressed, at the moment it does so in the picture. `tests/intro.test.ts` holds every claim in the film to the data: film it again when that test fails or a score or price in it changes.

The icon, the logo, their animations, the icon set and the colours are in the [company folder](company/README.md).

### Frontier Pulse

The blog runs the recovered **Frontier Pulse / 06** HTML, retaining its eight scroll chapters, semantic layers, scanner and scenarios. It is presented in the dashboard's cosmic design system: a warm black ground, ember chrome and terminal type, in one dark theme (see [COSMIC.md](docs/COSMIC.md)). Its background canvas draws with the same colour tokens.

A reader layer adds a named chapter navigator, scrubber chapter previews, reading mode, copy-link, keyboard help, chapter and dashboard jumps in search, count-up figures, staggered chapter arrivals and a branded loading intro.

You can reach the dashboard from anywhere in the story:
- **Open dashboard** in the top bar;
- **Explore the dashboard** on the first chapter;
- a pill on every chapter that opens that chapter's evidence in its workspace (Model scores, Observatory, Agent monitor or Frontier lab);
- the closing **Continue in the dashboard** cards.

Coming back, the rail's *Frontier Pulse* link and the Overview's *Continue Frontier Pulse* card return to the chapter you left, and **Back to Frontier Pulse** in the top bar returns to the story. An observation can open its exact score, official pricing and benchmark review scope. See [reference provenance and fidelity limits](docs/PULSE_REFERENCE_INTEGRATION.md): the later “The frontier. In motion.” HTML could not be recovered, so exact parity with that later video is not claimed. The product's **Frontier lab** remains available as a research workspace. Existing [`/?view=live`](http://127.0.0.1:4317/?view=live) links continue to work. Development and production serving support direct reloads at `/dashboard`; `/api` remains the independent backend route. See the [homepage integration validation](docs/HOME_NAVIGATION_VALIDATION.md).

### Write for the Journal

Essays live in `content/journal/` as Markdown with front matter (`title`, `dek`, `date`, `category`, optional `series`/`part`, `rank`, `points` and `related` links written as `view | label`, or `continuum#<chapter> | label` for a Pulse studio chapter). Cite numbers instead of typing them: `{{fig:observations}}` renders a count computed from the snapshot, `{{obs:<observation id>}}` quotes one exact reported cell, `{{fig:price.<model>.<tier>.<field>}}` quotes an official rate, and `{{fig:report.<source>.<cells|numeric|missing|models|evaluations|uncaptured>}}` counts one report's cells (`uncaptured` counts the evaluation–configuration pairs in its grid with no cell). Each renders as a chip that opens the workspace holding its records. Link to workspaces with `/dashboard?view=…` (a Pulse studio chapter is `/dashboard?view=continuum#v=4&act=<chapter>`), to other essays by file name, and to generated posts with `journal:<slug>`. `npm test` fails if a figure or link stops resolving, or if the published score documents drift from the imported data.

## Benchmark intelligence and advisory decisions

The September 19 research package is preserved as **190 research records**, not 190 fully audited benchmarks or imported scores. Its benchmark, implementation, family, index, discovery and infrastructure identities stay separate. A current primary-source overlay contains **15 Epoch reviews** and **19 retained source captures**. Reviews carry their original dates and apply only through explicit version/scope mappings. WeirdML v2's review is related context for v3, never a v3 certification. The original 527-record atlas and 2,022 observations remain intact.

The new workspace includes search, category/entity/review filters, pagination, exact-record export, source proof, family lineage and a local evidence-review planner. The planner checks declared constraints through `/api/advisory/propose`; six bounded router contracts are exposed through `/api/advisory/contracts`. `/api/advisory/review` supports deterministic document-role and exact-record claim checks. These calls do not execute tools, spend on model APIs, alter permissions or publish findings. Jev is explicitly disabled; no calibrated quality, routing savings or live Jev experiment is claimed. See [review data](data/reviews/README.md) and [advisory contracts](docs/ADVISORY_ROUTING.md).

Fetch can monitor the fixed review and research source paths, but changed source bytes are review candidates, not automatic replacement verdicts or benchmark scores. The original research package remains dated and its unresolved sources remain visible.

## Kinetic workspaces

The dashboard uses the **Midnight Pro** design system (graphite surfaces, one amber signal, Inter with tabular figures, calm motion; see [the design system](docs/DESIGN.md)). It opens on the **Overview** and contains **Frontier lab**, whose instrument design combines release discovery, an observation reactor, a protocol scanner, scenario arithmetic, and the retained report archive. The Observatory, score profiles, publication voxels, and task dependency flows remain available through the same product navigation. Data values remain stable as layouts move. Light mode, explicit pause controls and reduced-motion preferences are supported.

| Workspace                                      | Interaction and meaning                                                                                                                                                                                                                                                                                                                       |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Frontier lab** (`/dashboard?view=frontier`)            | Search current releases and inspect their fixed official source; compare exact A/B observations, pin A, switch among eight DeepSeek harness configurations, export recorded protocol fields, and explore transparent Scenario Studio assumptions. Selecting a release without imported observations clears B and blocks the workload.         |
| **Fetch & pricing** (`/dashboard?view=live`)             | Inspect 75 model pricing entries, select documented billing tiers, fetch registered sources manually or enable periodic monitoring, inspect source fingerprints and errors, and export pricing or the current source-ledger page.                                                                                                             |
| **Observatory** (`/dashboard?view=observatory`)          | Morph all 527 catalog records between Atlas, Helix, Matrix and Evidence Layers; search above the field, focus a domain, select a point and inspect its evidence. The four evidence categories preserve 375 / 80 / 6 / 66 records. They describe acquisition status, not confidence or measured capability.                                    |
| **Publication strata** (below the point field) | Each of the 2,022 retained observations has one honeycomb cell; 358 nonnumeric observations are hollow. Replay acquisition evidence in publication order, expand layers, select any of the 18 source reports and open or export all its exact cells. Stack height measures observation count.                                                          |
| **Model scores** (`/dashboard?view=models`)              | Source-specific bars, 3D score stage and a complete source matrix linked to the profile weave. Selecting any cell synchronizes model, evaluation, dossier and exact table; horizontal views follow the selected axis. Company marks, original values, conditions and missingness remain inspectable.                                          |
| **Agent monitor**, *Everything* (`/dashboard?view=monitor&depth=full`) | One job, live: a map that opens where someone works, who uses which tool, what is handed over, and when. Choose the models by *Best score* or *Best value* and see what each team costs. Open any step to read what it did and why its model has it; make it fail and see the next best model take over, or give it to another one. On your own computer the same page follows a real run. |

**The Agent monitor** opens with a rehearsal and calls it that: who gets a step follows the scores on the Score router, how much each step does is made up. Real runs are described in [docs/LOCAL.md](docs/LOCAL.md). **Scenario Studio** is a local deterministic simulation; its cost/time fields are user-entered assumptions and do not automatically consume the separate official pricing ledger. The **Fetch & pricing source monitor** is a different feature: the local backend periodically checks public pages while running. Missing prices do not imply free models. Model ranking is relative to the selected source/protocol and is not a calibrated task success probability. Inspect coverage and original conditions before using its suggestions.

All original local data remains available. The 421 additional source-native records mentioned in the referenced ChatGPT conversation were not supplied in this checkout and are not reconstructed. This redesign does not claim to have scraped every source website. See the [Taste collection study](research/TASTE_REFERENCE_STUDY_2026-09-09.md), [motion reference study](research/MOTION_REFERENCE_STUDY_2026-09-08.md) and [Graphify study](research/GRAPHIFY_DESIGN_REVIEW_2026-09-08.md) for inspected references and scope. The Taste pass reached the collection's rendered bottom, recorded 45 saved posts and played 49 primary or quoted video references, using sampled visual inspection rather than continuous viewing of every second.

The earlier `UniBench-Kinetic-Atlas-Taste.zip` is a **September 9 historical release**. It includes the source, data, tests, documentation, screenshots, and `dist/` from that pass; it does not establish that the current Frontier/API integration is packaged. To preview the current static build with client-route fallback, stop any server using port 4317, then run:

```sh
npm run build
npm run preview
```

Open [the static preview](http://127.0.0.1:4317/). Preview does not start the Python API, so Fetch & pricing uses snapshot mode when that backend is unavailable. A custom static host must rewrite client-page requests such as `/dashboard` to `index.html`; plain `python3 -m http.server` does not provide that fallback. Serve the directory over HTTP; opening `dist/index.html` directly as a file does not load its JavaScript modules correctly. Rebuild with npm after editing source files, and use `npm run serve` for the complete current application.

## Explore model scores

The model workspace uses a dark instrument theme with readable score labels, persistent desktop navigation, and a mobile navigation drawer. Exact score bars lead the page; a selected-model dossier shows the current result and provides direct access to related evaluations. The compact publication timeline sits below the comparison. Light mode preserves the same hierarchy.

| View or control             | What it does                                                                                                                                                                                                                                                                        |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Observatory**             | Choose a source report and one evaluation/protocol, then compare its exact score bars. Switch to the interactive 3D stage when useful. Select a value to inspect its original display, units, conditions and primary source. The model dossier links to other reported evaluations. |
| **Publication timeline**    | Set a date window with date inputs or two range handles, step through publication days, jump to a report, or replay the window. Dates belong to source publications; the timeline is not a training history or an inferred continuous improvement curve.                            |
| **Include undated sources** | Keep reports with unknown publication dates visible independently of the dated window. Unknown dates are labeled explicitly rather than assigned a guessed day.                                                                                                                     |
| **All models**              | Browse compact registry rows, search full model names, filter by provider, and open one exact configuration's score ledger. Named models without a published numeric result remain visible.                                                                                         |
| **Compare models**          | Select up to six model/configuration identities and compare them within the chosen source and evaluation. Missing results remain missing. Different versions, tools, time budgets or disclosed fallback configurations are retained in the evidence.                                |
| **Every score**             | Search model, evaluation or report, inspect exact score evidence, filter to numeric observations, and export the current ledger as CSV. Opening a model's ledger applies an exact model-ID filter.                                                                                  |

Scores use their original units and improvement direction. Percentages, Elo ratings, indices, Brier scores and task counts are not averaged into a universal rank. Indices containing negative values use bars extending from a visible zero baseline in both directions. Source rows may still compare different agent harnesses; inspect their conditions before drawing a conclusion.

The Three.js score stage is loaded only when the 3D view is needed. It supports pointer orbit and selection, a camera reset, and a parallel list of keyboard-accessible exact values. The value list remains available when WebGL is unavailable. Reduced-motion preferences suppress the stage's animated transitions, and the 2D bars and ledger provide additional ways to inspect the same values.

Each model also has its own **Model Card** at `/dashboard?view=model&model=<id>`: the dossier's *Open model card*, the directory and ledger card icons and the evidence dialog all open it, and the card's *Open in Model scores* returns here on the same model. See [the design system](docs/DESIGN.md#model-cards).

Publication window, selected model, source, evaluation and undated-source preference are reflected in the URL. Saved scores are retrieved source snapshots. Fetch & pricing can detect source-page changes, but it does not automatically extract benchmark scores from arbitrary changed pages or synchronize every leaderboard.

## Live model list and Telegram messages

**Model releases**, the Overview's newest models and the line above Frontier Pulse's headline read `GET /api/new-models`, a Vercel function that combines two public lists (OpenRouter and models.dev) and needs no key. `npm run dev` and `npm run preview` answer the same path with the same function; `npm run serve` does not have it, and there the page says the list cannot be reached. A Supabase function checks the same lists every minute and sends one Telegram message per new model. The same bot answers commands about models, companies, test results, charts and its sites, each with a picture from `GET /api/card` and results from `GET /api/benchmarks` (Epoch AI, CC BY 4.0); the two paths exist only on Vercel. Rules, limits, setup and how to stop it: [supabase/README.md](supabase/README.md).

## Fetch official sources and API prices

Open **Fetch & pricing**, choose a source scope, and press **Fetch now**. The service accepts fixed registry IDs or a named scope, rather than arbitrary URLs. **Source ledger** supports filtering, pagination, per-source fetching, linked identity inspection, SHA-256 fingerprints, retrieval times, and visible acquisition/parser errors. **Export this page** exports only the displayed page and its filter context.

The checked-in registry contains **529 fixed source entries across 504 distinct URLs**, including **16 official pricing sources**. `GET /api/coverage` exposes mappings for **all 527 catalog records and all 75 exact model/configuration identities**. Several records share a source, and the same URL can serve different source roles. Report-only records retain their report-evidence fallback and original uncertainty; a fixed path does not prove that the page is accessible or its benchmark result independently reproduced.

The September 12 checked-in pricing ledger contains **32 verified entries, 39 unavailable entries, and 4 entries with no published rate**. Each preserves its official source URL, billing unit, currency, input/cache/output fields, conditions, and verification evidence. Unknown rates remain null. A ChatGPT subscription is not an API token price, and Arena leaderboard values are not provider billing rates. Supported source-specific pricing parsers update verified rates after a successful fetch. Retrieval or parser failure retains prior rates with an explicit stale state and error; an unknown model or changed page layout cannot silently supply a replacement price.

To track changes, choose an interval and press **Start monitoring**. Monitoring is off when the service starts, remains active only while the local service runs, and can be stopped in the same panel. The minimum interval is **60 seconds**, or **900 seconds when watching more than 100 source entries**. The visible Live workspace reads local source state every **3 seconds**. These are polling intervals, not an instant publisher push feed; network duration and scheduling also affect detection time. The first successful acquisition creates a baseline, and subsequent hashes distinguish changed from unchanged content. Source changes do not overwrite historical benchmark observations.

Pricing refresh also verifies six fixed supporting documents for context and billing rules; their URLs, verification times and SHA-256 values appear under **Conditions & fixed source**. See [the pricing contract](data/pricing/README.md).

The operational cache is `.unibench-cache/live-sources/`, separate from checked-in evidence. For endpoint contracts, cache limits, origin/host restrictions, and network boundaries, see [the backend audit](docs/BACKEND-AUDIT.md) and [Frontier integration](docs/FRONTIER_INTEGRATION.md).

## Explore the benchmark atlas

| Workspace             | What it does                                                                                                                                                                                                       |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Benchmark catalog** | Search and combine filters across the original catalog. Explore the 3D benchmark galaxy, or switch to the 2D constellation and honeycomb map. Select a planet to inspect its original evidence.                          |
| **Ontology**          | Follow domains into detailed capabilities such as front end, back end, UI design, repository engineering, tools, planning, and computer use. Explore independent facets without collapsing them into one category. |
| **Report coverage**   | Compare up to four release/report groups in grouped bars or an exact-count matrix. Select a bar or cell to open its supporting catalog slice. These are coverage counts, not scores.                               |
| **Sources**           | Browse benchmark platforms and source collections, including their captured scope and qualifications.                                                                                                              |
| **Evidence**          | Inspect the original snapshot, evidence states, classification method, limitations, and comparison requirements.                                                                                                   |
| **Comparison lab**    | Select up to six benchmark records and compare capabilities, source evidence, versions, and appearances in frontier reports. This selection is separate from the model comparison.                                 |

The **Galaxy 3D** map gives each catalog record one planet in its primary capability system. Orbit and zoom the camera, focus a selected benchmark, or use the accessible planet and system controls. Positions stay stable when catalog filters change. Spatial distance and planet size are schematic navigation cues; they do not measure model scores or benchmark similarity. The map mode is retained in the URL as `map=galaxy`, `map=network`, or `map=treemap`. See [the galaxy design and rendering contract](docs/GALAXY.md).

Select records using table checkboxes or the inspector. Save useful records to the watchlist; watchlist, benchmark comparison selection, and theme preferences persist in this browser. Search, active catalog filters, workspace, and inspected record are reflected in the URL. Filtered JSON exports retain original fields and linked report mentions; CSV exports support spreadsheet research.

Chart drill-downs retain the exact records behind the displayed count through a removable **Scoped cohort** filter, including an empty cohort. Remove that filter to broaden the search. The inspector marks a selected record outside the current filters and offers **Show in catalog**. Closing the inspector is preserved in the URL.

Within the dashboard, press `/` or `⌘ K` / `Ctrl K` to search, `?` for the field guide, and `Escape` to dismiss a dialog. Both the home and dashboard provide light and dark themes, keyboard navigation and reduced-motion support.

## Import and validate

Reconstruct the original catalog and score artifacts from the retained local evidence:

```sh
python3 scripts/recover-catalog.py
python3 scripts/import-openai-scores.py
python3 scripts/import-openai-scores.py --check
python3 scripts/import-frontier-scores.py
python3 scripts/import-frontier-scores.py --check
python3 scripts/import-deepseek-v41-scores.py
python3 scripts/import-deepseek-v41-scores.py --check
npm run registry
```

The score importers preserve original display values and conditions, reject ambiguous numeric parsing, and validate source/model/benchmark relationships. The frontier importer also checks retained HTML and chart hashes before rebuilding. These import commands read frozen local evidence; they do not fetch current leaderboards. `npm run registry` regenerates `data/live/source-registry.json` from current local mappings without fetching public websites. Follow the source documentation when creating a new snapshot rather than overwriting evidence and reusing an old chart transcription.

Run the application checks:

```sh
npm run verify
npm run test:e2e
```

`verify` runs TypeScript tests, all Python tests, four read-only data reconstruction checks, TypeScript compilation, and the production build. It does not run browser tests. Unit/integration tests cover source parity, all original catalog IDs, ontology identities, representative classifications, composed filtering, coverage semantics, score units and directions, missing values, safe links, identity conflicts, pricing parsers, source-service boundaries, and export behavior. Playwright uses the local application at port 4317; its configuration uses installed Google Chrome on macOS when available. Otherwise install its Chromium runtime with `npx playwright install chromium`.

Before a release, run the tests of the 3D pages on the built site too. The development server starts every effect twice, which once hid a picture that never started in production. Tests that import from `/src` or open the kit pages need the development server.

```sh
npm run build
npx vite preview --port 4390 &
ATLAS_TEST_BASE_URL=http://127.0.0.1:4390 npx playwright test front story space.spec visual-recovery
```

See [the validation record](docs/VALIDATION.md) and the dated reports linked below for checks actually executed and their results. Earlier Kinetic/Taste test counts describe their respective historical builds. Current Frontier and backend checks are documented separately; no aggregate historical total implies a current full-suite pass. Data validation does not by itself establish browser behavior or visual quality.

## Data flow

```text
Preserved atlas HTML → recover-catalog.py → data/raw/atlas.json
                                               ↓
                              ontology.ts + classify.ts
                                               ↓
                                      lib/catalog.ts
                                               ↓
                                   Benchmark workspaces

Primary report snapshots + chart evidence
                   ↓
OpenAI + frontier + DeepSeek report importers
                   ↓
data/scores/*.json (including metadata-only identity additions)
                   ↓
           lib/modelScores.ts
                   ↓
Frontier scanner + scenario + observatory + exact ledger

Reviewed releases → data/frontier/registry.json → Frontier discovery

Epoch AI runs + METR task lengths + data/independent/prices.json
                   → build-independent.mjs → data/independent/models.json → Model space

Catalog/report/release/pricing source mappings → backend/sources.py
                           ↓
                 fixed registry + /api/coverage
                           ↓
     Manual Fetch / opt-in polling → bounded public-source fetcher
                           ↓
        source hashes + retained cache + supported pricing parsers
                           ↓
           /api/status + /api/sources + /api/prices
                           ↓
                     Fetch & pricing UI
```

Original catalog fields remain separate from inferred ontology assignments, newly collected score observations, release metadata, and official API pricing. The stack is React, TypeScript, Vite, SVG/D3 hierarchy, a lazy Three.js stage, a Python standard-library HTTP service, local font packages, Vitest, and Playwright.

## Evidence and design references

The 527 catalog rows include versions, tracks, implementations, suites, indices and provider-only evaluations; they are not 527 independent benchmark families. There are **66 report-only records** whose independent public benchmark reference remains unresolved. Original catalog checks are dated September 6, 2026 and are not promoted to current verification. The score layer uses separately retrieved primary reports with its own provenance. Benchmark tasks were not executed and reported scores were not independently reproduced during this build.

Ontology memberships can overlap. They are inferred navigation metadata with a rationale, while the original category remains inspectable. Score comparison additionally depends on benchmark revisions, tracks, metrics, scorers, budgets, tools, environments and evaluated configurations. Unknown conditions remain unknown. The source manifests identify incomplete extraction and missing publication dates.

The original visual direction combined the user's research-workbench brief with Dilum Sanjaya's published [3D timeline concept](https://codepen.io/dilums/full/BaoxrLJ). The Kinetic upgrade additionally inspected the supplied Graphify repository and played the five new X video references in the authorized browser. The [motion study](research/MOTION_REFERENCE_STUDY_2026-09-08.md) records that earlier pass. The subsequent [Taste collection study](research/TASTE_REFERENCE_STUDY_2026-09-09.md) documents the signed-in bookmark review, sampled playback, unavailable quoted post and resulting interaction changes.

- [Score sources, schema and OpenAI qualifications](docs/SCORE_SOURCES.md)
- [Frontier report coverage and methodology](docs/FRONTIER_SCORE_SOURCES.md)
- [Frontier / Continuum integration](docs/FRONTIER_INTEGRATION.md)
- [Backend and source-service audit](docs/BACKEND-AUDIT.md)
- [Original data contract and provenance](docs/DATA.md)
- [Ontology and comparison design](docs/ONTOLOGY.md)
- [Visual system](docs/DESIGN.md)
- [Kinetic visual artifact guide](docs/KINETIC_DESIGN.md)
- [Kinetic validation](docs/KINETIC_VALIDATION_2026-09-09.md)
- [Taste collection research](research/TASTE_REFERENCE_STUDY_2026-09-09.md)
- [Taste validation and verification limits](docs/TASTE_VALIDATION_2026-09-09.md)
- [Original source recovery](research/source-recovery.md)
- [Validation evidence](docs/VALIDATION.md)

When changing data, preserve raw evidence and its dates, add classification rules only with a stated basis, and run the checks relevant to the change. Do not fill missing scores, release dates or source references with inferred values.

Current integration evidence: [September 12 validation report](docs/VALIDATION_2026-09-12.md).

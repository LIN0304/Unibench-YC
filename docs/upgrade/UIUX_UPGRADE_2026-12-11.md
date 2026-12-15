# UI/UX upgrade — 11 December 2026

This pass audited every workspace for wayfinding, legibility, accessibility and load cost, and fixed what the audit found. It did not change benchmark data, score importers, pricing parsers or the recovered Frontier Pulse story; `public/continuum/pulse.html` is untouched, and on the Pulse side only its separately owned integration layer (`integration.js`) changed. No values are averaged, inferred or filled: missing scores and prices stay missing, and every price stays in the currency its publisher states.

## What the audit found

| Finding | Why it mattered | Resolution |
| --- | --- | --- |
| `/`, which only frames Frontier Pulse, downloaded the whole dashboard: 3,127 KiB of JavaScript and 391 KiB of CSS. | The home page paid for fifteen workspaces it never shows. | `main.tsx` loads either the dashboard or the home page bundle, chosen by the URL. At build time an inline script is added to `index.html` that preloads only the chosen bundle's files, so the split adds no round trip. If a bundle fails to load, the page reloads once (at most every 30 seconds), then says so. Each workspace inside the dashboard keeps its own error fallback. |
| Eight workspaces used a tagline as their page heading. For example, *Agent monitor* was headed *Mission control* and *Benchmark catalog* was headed *Frontier intelligence, mapped.* | The rail, breadcrumb and browser tab named one place, and the heading named another. | Every heading is the workspace's navigation label, with its description beneath. |
| In *Latest results* on the Overview, rows for one model in different configurations truncated to the same words. | Rows looked like duplicates. | When every row is one model, the configuration leads and the model sits beneath it. Otherwise the model leads and its configuration joins the provider (`resultLabels`, unit-tested). |
| Counted nouns were always plural, so a single item read *1 reports* or *1 models* in Model scores, the report feed, Frontier lab, the comparison lab and the source registry. | Small errors that undercut a product about exact counts. | Shared `plural` and `countOf` helpers. |
| Beside the record inspector, the catalog table was wider than its panel, and its right-hand columns were cut off without a cue. | The inspect action and mention counts went missing at common laptop widths. | A container query tightens the cells and drops the decorative mention bars beside the inspector. Every column, including the inspect button, now fits at 1440px. Narrower frames scroll, with an edge fade. |
| Frontier lab opened on the newest release even when it had no imported scores. | The scanner and scenario began empty. | The lab opens on the newest release that has evidence. Newer releases still awaiting evidence stay first in the list. |
| The API pricing ledger listed 75 rows in one fixed order. 43 of them have no established rate, and each of those still showed three empty values. A stale rate was marked in the error colour. | The ledger was hard to scan and impossible to rank, and *stale* looked like *broken*. | A sort control: provider and model, input price, or output price. Price sorts rank within each currency (USD first) and never compare across currencies; missing rates come last. A row with no rate collapses to one sentence. A stale rate is shown as a warning (amber) and a source needing review as an error. Statuses are written in sentence case. |
| Leftovers from the earlier instrument style: hard-coded capitals in the record inspector, monospace text and wide tracking in the galaxy's labels and overlays, capitals in the comparison lab, ontology, sources and observatory captions, and tracked lowercase in kickers and the footer. | Midnight Pro sets labels in sentence case and reserves IBM Plex Mono for code. | These labels are now sentence case in Inter, with tracking only on true overlines. |
| axe-core (WCAG 2.1 A/AA) failed 299 nodes across 34 page and theme combinations: 270 label-in-name mismatches and 29 contrast failures. | Speech-input users could not say what they saw, and some secondary text fell below 4.5:1. | Accessible names start with, or contain, the visible words, in order. Shortcut hints are announced through `aria-keyshortcuts`, and the ⌘K hint is drawn with CSS. Provider marks beside a provider's name are decorative. Four secondary-text colours now use the `--subtle` token, which passes 4.5:1 on every surface. |
| In Pulse studio, opening the chapter guide narrows the story. The integration layer then holds the reader's place for 180 ms, and restored that place even when the guide or a link had just chosen another chapter. | A chapter chosen right after opening the guide was pulled back. The guide's own browser test failed in 4 of 4 runs on the build before this pass. | A move asked for through the story's API, the guide or a link cancels the held place, as the reader's own input already did. The guide test now passes in every run. |
| `npm audit` reported four advisories in development tooling: Vite ≤6.4.3 and source-map-js 1.0.0–1.2.1 (high), and Vitest and `@vitest/mocker` ≤4.1.11 (moderate). | These tools run the development server and the test runner. | Vite 6.4.6, Vitest 4.1.12 and source-map-js 1.3.0 are within the existing ranges, so `package.json` is unchanged. npm 10.9.9 crashed while resolving the update (`Cannot read properties of null (reading 'edgesOut')`), so the lockfile was resolved with npm 11 and npm 10's `peer` flags were kept. `npm ci` with npm 10 installs it, and `npm audit` reports 0 vulnerabilities. |

## Loading

Both builds were served the same way (`vite preview`) and loaded in Chromium with a fresh, empty cache at 1440px. Sizes are decoded JavaScript and CSS. *Mounted* is the time until the app has rendered into its root, with downloads limited to 20 Mbps and 100 ms latency, as the median of five runs.

| Route | Before | After |
| --- | --- | --- |
| `/` (Frontier Pulse) | 3,127 KiB JS · 391 KiB CSS · mounted at 530 ms | 266 KiB JS · 168 KiB CSS · mounted at 278 ms |
| `/dashboard?view=dashboard` | 3,127 KiB JS · 391 KiB CSS · mounted at 719 ms | 3,132 KiB JS · 392 KiB CSS · mounted at 749 ms |

The dashboard needs one more module step than before. Its files download alongside the entry script, so the step costs about 30 ms at this speed. The preload script runs ahead of the entry's stylesheet. Placed after it, the script waited for the stylesheet and started the page's downloads 110 ms later; a waterfall check caught this before release.

## Executed checks

| Check | Result |
| --- | --- |
| Application unit tests (`npm test`) | 289 passed across 15 files |
| Python backend, import and generator tests | 137 passed |
| Catalog and score consistency checks (`npm run check:data`) | All four passed |
| TypeScript and production build (`npm run build`) | Passed. Vite still warns about the dashboard chunk; `public/continuum/pulse.html` is unchanged |
| Browser suite, general (20 files, 3 workers) | 249 passed |
| Browser suite, home page and Pulse (10 files, 1 worker) | 105 passed; 1 known failure that predates this pass (see *Remaining scope*) |
| axe-core 4.14.1, WCAG 2.1 A/AA, 17 pages × 2 themes at 1440px | 0 failing nodes on every page in both themes (was 299) |
| `npm audit` | 0 vulnerabilities |

## Test changes

Each test that changed checks the same behaviour, written against the new names or timing:

- **Accessible names.** The rail, the observatory zoom reset, provider filters, galaxy controls, review export and the monitor's steps are found by their new names, which begin with the visible words. The monitor helper matches `Step NN, status: short title, route`.
- **Headings and labels.** *Model scores* is the heading on Model scores, and *Agent monitor* replaces *Mission control* in the Overview's links. Stale pricing reads *Stale · last verified rates*, and verified rows read *Verified*.
- **Mount timing.** The dashboard now mounts after its bundle loads, which happens after the page's `load` event. Tests that press shortcuts first wait for the page heading, and the readability check waits for the ontology labels.
- **No test changed for the guide fix.** *The studio bar's Guide button opens a guide that follows the chapter being read* failed on the earlier build and now passes unchanged, in five repeated runs and in the full suite.
- **New unit tests.** `resultLabels` (one model in many configurations, mixed models) and `sortPrices` (provider order, ranking within each currency, missing rates last).

## Remaining scope

- **Dashboard bundle.** Workspaces inside the dashboard still load as one bundle (3,132 KiB of JavaScript, decoded). Lazy-loading them needs each workspace's CSS to keep its place in the cascade, so it is left for a separate change. Since done on this branch: each workspace's code loads on its own, and `dashboard.tsx` imports every stylesheet in cascade order (see `docs/DESIGN.md`).
- **Known failure.** `pulse-buttons.spec.ts` *share view and fullscreen controls…* expects the toast *Fullscreen is unavailable*, but headless Chromium grants fullscreen. It fails the same way on the build before this pass, and it belongs to the generated story page, which this pass does not change. Since fixed on this branch, in the test: it judged the outcome straight after the click, but headless Chromium enters fullscreen about 170 ms later. It now waits for either outcome; the page is unchanged.
- **Journal changelog.** *What's new in UniBench* has no entry for this pass. Adding one would make it the newest post and move it to the top of the Journal, which is an editorial decision.
- **Unused files.** Nothing imported `src/components/home/BlogHome.tsx` or its `home.css` before this pass either. They are left in place, because deleting them is a separate decision.

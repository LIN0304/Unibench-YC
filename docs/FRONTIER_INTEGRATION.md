# Frontier / Continuum integration

This integration translates the interaction concepts from the supplied “Ultra Improve UI UX Plan” conversation into the existing UniBench workspace. The conversation is a design reference, not a benchmark or pricing source. Its inaccessible generated HTML/video references are not represented as recovered or validated files.

## Current datasets

The September 12, 2026 integration keeps four evidence lifecycles separate:

| Dataset                    | Retained scope                                                                                                                                                      | Source path                                                         |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Original benchmark catalog | 527 typed records, with original September 6 verification states and report-evidence limitations                                                                    | `data/raw/atlas.json`                                               |
| Report observations        | 75 exact model/configuration identities; 18 reports; 316 evaluation variants; 2,022 retained observations, comprising 1,664 numeric and 358 nonnumeric observations | `data/scores/*.json`                                                |
| Current release discovery  | 20 reviewed frontier release entries; exact `scoreModelIds` connect releases to retained observations                                                               | `data/frontier/registry.json`, `data/frontier/freshness-audit.json` |
| Official API pricing       | 75 model/configuration entries: 32 verified, 39 unavailable, and 4 with no published rate; 16 fixed pricing sources                                                 | `data/pricing/models.json`, `data/pricing/sources.json`             |

DeepSeek V4.1 contributes 210 normalized observations from 209 original table cells: a paired HLE cell produces two observations while retaining its original display value. Counts of observations are not always counts of raw table cells.

The fixed source registry contains 509 entries across 484 distinct URL strings. A URL can appear in more than one role, and multiple benchmark records can share a source. `data/live/source-registry.json` records mappings for every catalog record and every exact model/configuration identity; it is regenerated with `npm run registry`. Registering a path does not mean a successful fetch, independent benchmark verification, or complete global coverage.

Release verification time, source publication time, score retrieval time, price verification time, and the most recent fetch time mean different things. A fresh page check does not redetermine an old score's date. A report-only benchmark retains its report-evidence fallback and unresolved independent reference. Unknown dates, acquisition failures, nonnumeric cells, and unavailable prices remain explicit.

## Design and interaction contract

The site has two separate page compositions served by one application entry point:

| Page | Canonical path | Responsibility |
| --- | --- | --- |
| **Blog home** | `/` | Standalone editorial reading and scroll experience, with links into the research product. It does not use the dashboard's workspace shell. |
| **Dashboard product** | `/dashboard?view=dashboard` | Observatory and product navigation, including Frontier lab, model scores, catalog tools, simulations, and live sources. |
| **Direct product workspace** | `/dashboard?view=live` or `/dashboard?view=frontier` | Shareable links to a specific research workspace. |

The existing `/?view=live` route remains a supported product link. Page selection must preserve that compatibility when separating the unqualified `/` blog home from `/dashboard`. Both paths use the same evidence and source APIs; the editorial page does not create another benchmark dataset or pricing backend.

**Frontier lab** (`/dashboard?view=frontier`) remains inside the dashboard product. Its visual language uses quiet reading surfaces, an amber selection signal (the Midnight Pro accent), original report values, an observation reactor, release cards, and a report archive. Native scrolling changes bounded decorative transforms and section entrances; positions do not encode an invented model quality score.

- Release discovery starts with a model and its official source. Only exact identities join it to score observations; similar names and current API aliases cannot transfer historical scores.
- Protocol Scanner selects a source, evaluation and observation B. Pinning B as A stores that original observation while B follows later selections. An unscored release clears B and blocks Scenario Studio while preserving an explicitly pinned A.
- SAME / DIFF / UNKNOWN describes recorded fields. A raw B − A difference requires two finite numeric cells from the same source report and exact evaluation identity, and retains native units. Matching fields do not prove experimental equivalence.
- DeepSeek V4.1 Flash's eight harness configurations retain their separate conditions and source values. Main instruct and base checkpoints remain distinct.
- Scenario Studio filters one report/evaluation and calculates user-supplied workload, fan-out, validation, retry, time and cost assumptions. It exposes formulas, original qualifying cells, baseline comparison, and JSON export. It does not infer success probability, execute a model, or automatically use the separate official pricing ledger.
- Chapter buttons transfer keyboard focus to their destination. Disclosures are native controls. Data-field off mode uses the full hero width. At narrow widths, observations stack and the workload diagram uses two columns so five-digit counts remain readable.
- Manual motion controls and system reduced-motion preferences are respected. The reactor stops offscreen and while its workspace is hidden. The app can keep Frontier mounted to retain pinned evidence and scenario settings across workspace navigation.

Existing model scores, observatory, benchmark catalog, ontology, report coverage, comparison, and Agent Monitor workspaces remain available. Agent Monitor is a local deterministic planner/simulation; its model execution and costs remain separate from the source-monitoring service.

## Fetch & pricing workflow

**Fetch & pricing** (`/dashboard?view=live`, with legacy `/?view=live` support) connects to the local API and starts with the checked-in pricing snapshot. It exposes input, cached-input and output rates separately, including native currency/unit and supported tier conditions such as batch, context length, or peak/off-peak schedules. Unknown rates are null; an API key or subscription is not itself a token price. The UI preserves the official pricing URL and verification evidence rather than deriving billing rates from an Arena leaderboard or benchmark score.

1. Select **All registered sources**, **API pricing**, **Score reports**, **Benchmark references**, or **Model releases**, then press **Fetch now**. A progress indicator reports completion. A single source can also be fetched from its ledger row.
2. In **Source ledger**, filter/search fixed entries, inspect linked IDs, last-check and last-success times, errors, and SHA-256 fingerprints. The first successful acquisition establishes a baseline; later acquisitions distinguish changed from unchanged bytes. Exporting this page includes only the current page and its filter context.
3. In **API pricing**, search models/providers, inspect source conditions and supported pricing tiers, and export the full loaded pricing ledger. Supported source-specific parsers can refresh exact official rates. Retrieval or parsing failure retains the prior values with an explicit stale state, check time, and error.
4. To continue checking sources, choose an interval and press **Start monitoring**. Use **Stop monitoring** to end it. The service starts with monitoring disabled and does not persist an active schedule across restarts.

The local event stream accepts `Last-Event-ID` or the `after` query parameter. A completed refresh checkpoints its final event cursor with the source states. An interrupted process can leave gaps in the numeric sequence because cursor ranges are reserved on disk before delivery. The next process continues above that range. Event bodies live in a 250-entry memory buffer. After a restart, refresh the current state through `/api/status` and resume the stream. If the cache cannot allocate a cursor, `eventStreamError` on the status response describes the storage error. Delivery resumes once the cache accepts the next reservation.

Monitoring is periodic public-page polling while the local process runs. Its interval must be at least 60 seconds and no more than 86,400 seconds; more than 100 monitored entries require at least 900 seconds. The UI offers 60, 300, 900, or 3,600 seconds and reads local API state every 3 seconds while the Live workspace is mounted and the document is visible. This is not an instant upstream push subscription; source polling, job scheduling, and network duration determine detection latency.

Changed source bytes do not automatically establish a changed benchmark result. Arbitrary HTML is retained for review instead of being converted to invented scores. Reviewed score importers operate on preserved evidence; automatic pricing updates are limited to supported parser contracts and exact identities. Source status, price freshness, and historical benchmark measurements remain separate.

## Runtime and API

The application includes a Python standard-library backend for fixed public-source acquisition, cache management, pricing adapters, and opt-in monitoring. It requires no model API key, database, or cloud account.

```sh
npm ci
npm run dev
```

Development launches Vite at `127.0.0.1:4317` and Python at `127.0.0.1:4318`; Vite proxies `/api`. Both ports must be available. To run the complete production application, stop development first:

```sh
npm run build
npm run serve
```

Production serves `dist/` and `/api` together on `127.0.0.1:4317`. Open the [blog home](http://127.0.0.1:4317/) or [dashboard product](http://127.0.0.1:4317/dashboard?view=dashboard). Direct requests and reloads at `/dashboard` receive the application entry HTML; the query selects the product workspace. Assets use absolute `/assets/` paths, and API requests stay under `/api/` regardless of the current page. API routes are handled before the page fallback.

Vite development and preview use SPA fallback as well. `npm run preview` does not start the Python backend; the UI retains snapshot browsing when the API is unavailable. A custom static host needs a rewrite from client paths such as `/dashboard` to `index.html`, while preserving real asset and `/api/` handling. Plain `python3 -m http.server` lacks that rewrite and therefore is unsuitable for testing direct product-route reloads. `npm run backend` and `npm run dev:ui` can run the two development processes separately.

| Endpoint                                            | Contract                                                                                                                                 |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/status`                                   | Job progress, source counts, monitor settings, coverage totals, and recent events.                                                       |
| `GET /api/sources?kind=benchmark&limit=20&offset=0` | Paginated fixed sources, related IDs and current state; optional `query` searches names, URLs and linked IDs.                            |
| `GET /api/coverage`                                 | All 527 benchmark mappings, all 75 model/configuration mappings, and preserved secondary references.                                     |
| `GET /api/prices`                                   | Pricing ledger with current freshness/stale metadata; unavailable amounts remain null.                                                   |
| `POST /api/refresh`                                 | JSON `{ "scope": "all" }` or `{ "sourceIds": ["registered-id"] }` starts a bounded asynchronous job. An overlapping refresh returns 409. |
| `POST /api/monitor`                                 | JSON `{ "enabled": true, "intervalSeconds": 900, "scope": "all" }` configures polling; `enabled: false` stops it.                        |
| `GET /api/events`                                   | Bounded server-sent event stream for clients; the shipped Live UI uses status polling.                                                   |

Only fixed registry IDs and supported settings are accepted; callers cannot submit arbitrary fetch URLs. The service validates public network destinations and redirects and applies request, response, concurrency, cache and origin/host limits. Its operational cache is `.unibench-cache/live-sources/`, separate from checked-in raw evidence. Only the latest successful body is kept per source, and failures preserve prior successful evidence. See [the backend audit](BACKEND-AUDIT.md) for the exact boundary implementation and tests.

## Validation evidence

Validation is split into independently inspectable layers: deterministic data reconstruction, malformed-data rejection, arithmetic/identity contracts, local HTTP and network-boundary tests, production build, browser regression tests, and Computer Use review of the running application. None independently proves that a publisher's reported benchmark score was reproduced.

The focused Frontier validation performed for this integration passed 17 pure data/calculation tests, 11 browser workflows in `tests/e2e/frontier.spec.ts`, 6 browser quality regressions in `tests/e2e/frontier-quality.spec.ts`, and TypeScript compilation. The browser checks cover 320, 375, 768, 1024, 1440 and 1920 CSS pixels, exact exports, pinned context, empty evidence, reading-mode widths, keyboard navigation, hidden/offscreen/reduced-motion behavior, and maximum workload values. `artifacts/frontier/scenario-max-320.png` was also inspected visually after the five-digit-count overflow fix.

These are focused results, not the total for every current application/backend test. Full commands are:

```sh
npm run verify
npm run test:e2e
```

`verify` includes TypeScript tests, all Python tests, four read-only data reconstruction checks, and compilation/production build; browser tests run separately. Historical [validation](VALIDATION.md), [Kinetic](KINETIC_VALIDATION_2026-09-09.md), and [Taste](TASTE_VALIDATION_2026-09-09.md) counts retain their original scope. Consult the [September 12 final validation record](VALIDATION_2026-09-12.md) for the complete source sweep, API/pricing tests and Computer Use results. Changing source counts or acquisition errors are operational state and are not presented here as permanent totals or guaranteed successful verification.

# Backend and pipeline audit — September 12, 2026

> **December 14, 2026:** the audited Python service and data scripts were ported to one Rust command, `unibench` (`crates/unibench`), with the same API contracts, boundaries and byte-identical outputs. The file references below name the Rust modules; the September 12 results describe the Python implementation that was audited.

UniBench combines a React/TypeScript application with a Rust service for public source verification and pricing refresh. `npm run dev` launches Vite on `127.0.0.1:4317` and the API on `127.0.0.1:4318`. `npm run serve` serves the production `dist/` directory and API together on `127.0.0.1:4317`. No API keys, database, cloud account, or connected model executor are required. The Agent Monitor and Scenario Studio still perform local deterministic calculations; public source fetching does not execute benchmark tasks or model API calls.

## Source service and pricing

The fixed registry contains 509 monitoring entries covering all 527 original benchmark IDs, retained score reports, frontier releases, and 16 official pricing sources across 15 providers. Multiple benchmark records can share one canonical reference. `GET /api/coverage` retains every catalog ID and its secondary paper/code/dataset/evidence references, plus all 75 exact model/configuration identities with their release, report and pricing paths. A report-only benchmark falls back to its report-evidence path and retains that limitation; assigning a fixed URL does not upgrade its original verification status.

| Endpoint | Contract |
| --- | --- |
| `GET /api/status` | Compact progress, monitor settings, counts and recent events. |
| `GET /api/sources?kind=benchmark&limit=100&offset=0` | Paginated fixed source metadata, related IDs and current state. Text filtering uses `query`. |
| `GET /api/coverage` | All 527 benchmark-to-source mappings, 75 model/configuration mappings, and preserved secondary references. |
| `GET /api/prices` | Exact verified pricing ledger plus refresh/stale status. Missing prices remain null. |
| `POST /api/refresh` | JSON `{ "scope": "all" }` or `{ "sourceIds": ["fixed-id"] }` starts one bounded asynchronous refresh job. Concurrent duplicate jobs return 409. |
| `POST /api/monitor` | JSON `{ "enabled": true, "intervalSeconds": 900, "scope": "all" }` enables polling while the service runs. `enabled: false` stops it. |
| `GET /api/events` | Bounded server-sent event stream, optionally resumed using `Last-Event-ID`. The UI can also poll status. |

Scopes support `all`, `benchmark`, `report`, `release`, and `price` (plural aliases are accepted). Monitoring is off at startup. Intervals must be at least 60 seconds, or at least 900 seconds for more than 100 sources. The service makes up to six concurrent public requests, with an 8-second network budget per hop, a default 4 MiB response limit, and at most four redirects. Only the exact reviewed Vals Legal Research and MLS-Bench URLs have an 8 MiB limit because their official pages exceed 4 MiB; other URLs cannot opt into this exception, and configured limits above 8 MiB fail. It accepts fixed registry IDs, never arbitrary request URLs.

Every network destination is validated as public, including redirects; TLS connects to the validated IP while retaining hostname verification. Redirects must stay within known registry hosts and cannot downgrade HTTPS. Requests with external Origin/Host headers are rejected; mutations require JSON and reject cross-site browser requests.

Two observed domain migrations have explicit reviewed overrides in `data/live/source-overrides.json`: [OSWorld v1 / OSWorld-Verified](https://osworld-v1.xlang.ai/) and [Normal's hardware-design research site](https://normal.ai/). Both HTTPS destinations returned complete HTTP 200 responses through the pinned-address fetcher. Historical URLs and original catalog classifications remain inspectable. OSWorld 2.0 remains its own catalog identity; these overrides do not change benchmark protocols or lift the HTTPS/public-IP safeguards.

The first successful fetch records a baseline. Later successful hashes distinguish unchanged bytes from changed bytes. A failed request records an error and check time while retaining the previous success time, digest and snapshot. Source HTML changes do not automatically rewrite benchmark measurements. Source-specific pricing adapters can update exact official prices only when supported table layouts parse successfully; failures retain prior numeric values with explicit `freshness.status: stale`, check time and error. OpenAI, Anthropic and Qwen also require freshly retrieved, fixed official billing-condition documents for breakpoints, context and regional policy. These dependencies use the same network boundaries, run outside the shared ledger lock, and retain URL, digest and verification time in `conditionsSources`. A missing or incompatible dependency makes pricing stale even when the main pricing page remains reachable.

Cache files live in ignored `.unibench-cache/live-sources/`. Only the latest successful body is kept per source or billing dependency; snapshot storage is capped at 256 MiB and in-memory history at 250 events. Low disk space and failed atomic writes retain prior evidence and report errors. Checked-in raw evidence and benchmark data remain separate from this operational cache.

The production HTTP server uses a 128-connection accept queue and a 30-second accepted-connection timeout. A reproduced browser-load failure showed the Python standard-library default queue of five, in the original implementation, resetting 43 of 48 concurrent connections during a brief accept-loop pause, which could leave CSS or JavaScript missing. The production server passes the same 48-request test with every asset complete; this is a server fix rather than a longer browser-test timeout.

## Audited boundaries

| Boundary | Files / behavior | Verification |
| --- | --- | --- |
| Original catalog recovery | `crates/unibench/src/pipeline/recover_catalog.rs` (`unibench recover-catalog`) parses the preserved HTML's JSON without running JavaScript. Original IDs, counts, crosswalk links, evidence states, and reference URLs are validated. | New `--check` mode validates all 527 records without rewriting source files or proof. |
| OpenAI report import | `crates/unibench/src/pipeline/import_openai.rs` reconstructs all 542 source cells from retained text. | Strict argument parsing; bounded reads; finite-number, publication-date, relationship and percentage checks; byte-exact read-only reconstruction. |
| Other frontier reports | `crates/unibench/src/pipeline/import_frontier.rs` reconstructs retained tables and reviewed chart transcriptions. | Source/chart hashes, identity references, explicit nulls, source dates, finite values and deterministic reconstruction. |
| DeepSeek V4.1 report | `crates/unibench/src/pipeline/import_deepseek.rs` imports an additional retained official card. | Instruct/base protocols remain separate; all eight harness configurations retain conditions; paired HLE fields remain separate. |
| Artifact replacement | `crates/unibench/src/fsio.rs` bounds source reads and writes complete artifacts to a temporary file before atomic replacement. | Simulated failed publication preserves the previous artifact; temporary files are cleaned up. |
| Score JSON ingestion | `src/lib/modelScores.ts` and `src/lib/scoreContracts.ts` load each bundle and validate its contract. | Malformed bundles, unsafe URLs, invalid calendar dates, nonfinite values, unresolved IDs, duplicate cells, and conflicting model/protocol identities fail clearly. |
| Release metadata | Optional `releaseSourceUrl` and `verifiedAt` augment exact model identities. | Metadata-only bundles are valid and create no benchmark observations; release URLs and verification dates are checked. |
| Catalog / ontology | `src/lib/catalog.ts`, `src/data/ontology.ts`, `src/data/classify.ts` preserve original records and derive navigation metadata. | Catalog parity, ID resolution, multilabel membership, composed filtering and coverage tests. |
| Analysis / simulation | `src/lib/taskPlan.ts`, `src/lib/frontierLab.ts` operate on in-memory source-specific evidence. | Missing scores remain null; native units and source identities are retained; rates and durations remain explicit assumptions. |
| Exports / persistence | CSV and JSON downloads are generated locally. Theme, watchlist and comparison IDs use browser local storage. | Formula-like CSV text is neutralized, real negative numeric scores remain numeric, malformed saved data has a safe fallback, and storage failure does not require a backend. |
| API / static serving | `crates/unibench/src/backend/server.rs`, `service.rs`, `sources.rs`, `fetcher.rs`, `scripts/dev.mjs`, Vite proxy and package scripts. | Loopback HTTP integration tests, origin/host checks, fixed source IDs, traversal protection, bounded reads, public-address validation, cache retention and monitor intervals. |
| Historical packaging | `crates/unibench/src/pipeline/package_taste.rs` requires the September 9 source/build hash manifest before creating its historical archive. | Current edits intentionally cause it to fail closed; it cannot silently label the current source as the old verified build. |

## Changes made during this audit

- Added a runtime score contract instead of silently omitting malformed score bundles. Model ID collisions cannot relabel providers or model names; benchmark ID collisions cannot change routing domains. Referenced model/source/benchmark identities must resolve after merging.
- Added strict calendar validation, explicit finite/null score checks, publication-date consistency, percentage-scale validation and safe HTTP(S) provenance references. Additional original provenance fields are preserved.
- Added read-only catalog validation, exact-byte OpenAI reconstruction checks and atomic generated-artifact replacement. The OpenAI importer rejects ambiguous CLI abbreviations and invalid output before touching an existing artifact.
- Upgraded Vitest from 3.2.7 to 4.1.11 to resolve the two moderate development dependency findings from `GHSA-82fw-gwwq-j7x9`. A subsequent live `npm audit --json` returned zero findings.
- Independently reviewed the new protocol/scenario logic. Fixed issues were handed to the UI owner: choosing a report with no score cells must clear the scenario's previous evidence context, and a raw numeric difference must remain finite even when both inputs individually are finite.

## Reproduce the checks

Node.js 20, 22, or 24+ and a stable Rust toolchain (1.88 or later) are required. The importers and the local API are one Rust command, `unibench`.

```bash
npm ci
npm run verify
npm audit
npm run registry
npm run serve
```

`verify` runs the TypeScript tests, all Rust tests, all five read-only data reconstruction checks (the catalog, the three score importers and the Pulse page), and the TypeScript/production build. It does not run browser tests. Run `npm run test:e2e` separately for browser workflows, and use Computer Use for observed visual and interaction review.

The final backend `npm run registry` and `npm run verify` completed successfully at 18:20 Taipei time on September 12: **221 TypeScript tests, 81 Python tests, all four deterministic data reconstruction checks, TypeScript compilation and the production build passed**. The Python total includes 28 source-service tests and 24 pricing-parser tests. Coverage includes concurrent static asset delivery, pricing cache freshness, old-adapter condition revalidation, empty-cache recovery, changed-source identity rejection, live supplemental billing conditions, complete model coverage, reviewed domain migrations, exact response-size exceptions and malformed cache recovery. The full dependency audit returned zero findings. Browser results and final live source sweep outcomes are recorded separately by the integration owner.

## Remaining scope limits

These checks prove deterministic local reconstruction and application contracts, not independent reproduction of publisher scores or complete global model coverage. Evidence fetch/verification dates are separate from model release dates and report publication dates. Historical benchmark snapshots and the original catalog retain their original dates; a new release registry entry does not make an old score newly measured.

The September 9 Taste archive is historical. `cargo run --release -p unibench -- package-taste --dry-run` currently reports a changed source/build snapshot and produces no archive. A new distributable archive would require a new final build manifest and explicit new release identity after integration verification.

No production deployment, remote database, network model execution, sustained capacity test, or external submission was performed as part of this backend audit. The local static-asset burst regression exercises the observed connection-reset failure only.

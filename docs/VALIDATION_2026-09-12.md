# UniBench integration validation — September 12, 2026

The integrated project runs locally as a production React application with a Python source/pricing service at **http://127.0.0.1:4317/**. No model API key, database or cloud account is required. Monitoring is off at handoff; the user can enable it in **Fetch & pricing**.

## Retained evidence and current sources

| Scope                      | Verified result                                                                                                                                                            |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Original benchmark catalog | All 527 IDs and their source mappings retained. Report-only records keep their original uncertainty.                                                                       |
| Model evidence             | 75 exact model/configuration identities, 18 reports, 316 evaluation variants.                                                                                              |
| Score observations         | 2,022 total: 1,664 numeric and 358 nonnumeric. Original 1,812 observations preserved.                                                                                      |
| DeepSeek V4.1 addition     | 210 observations from 209 source cells; instruct, base and all eight harnesses remain separate.                                                                            |
| Current discovery          | 20 reviewed release entries across the 15 represented providers, checked September 12.                                                                                     |
| Fixed source registry      | 509 source entries / 484 distinct registered URLs, plus six fixed billing-condition documents.                                                                             |
| Official prices            | 75 identity records: 32 verified rates, 39 unavailable/unreconciled, four without a published rate in the reviewed source. The 32 priced identities have 88 billing tiers. |
| Live pricing               | 14 source-specific adapters; all 32 priced identities successfully refreshed with `freshness.status = fresh`.                                                              |

Official release metadata, benchmark observations, pricing and operational fetch state remain separate. In particular, a renamed API alias does not rename a historical benchmark checkpoint, and a source hash change does not by itself establish a new score.

## Executed checks

- `npm run verify`: **221 TypeScript tests, 81 Python tests**, four deterministic data reconstruction checks, TypeScript compilation and production build passed. Python includes 28 real HTTP/service tests and 24 pricing-parser tests.
- `npm audit`: **zero reported vulnerabilities** at the time of the check.
- `ATLAS_EXPECT_PRODUCTION=1 npm run test:e2e`: **161 passed in 1.7 minutes**, with retries disabled, against the built application and actual local backend. This final run includes the keyboard skip-link paint regression.
- The three unchanged publication-scroll regressions also passed separately after the chart-width fix.
- `npm run dev` was actually started: UI on 4317, API on 4318, proxied `/api/status` and direct `/api/coverage` returned HTTP 200. Sending SIGTERM to the launcher exited successfully and released both ports.
- `npm run serve` was started after the final build and remains the handoff server on 4317.

Browser tests cover catalog filtering, complete model directories and matrices, evidence dialogs, exports, A/B persistence, eight harnesses, empty evidence, scenario arithmetic, theme changes, keyboard focus, WebGL picking/camera/fallback/lifecycle, reduced motion, publication scrolling and responsive widths from 320 through 1920 CSS pixels. The ten deterministic live-source UI tests use intercepted fixtures to exercise changed prices and failures. The three `live-backend.spec.ts` checks use the real local service without interception or public-source mutations.

## Computer Use and live acquisition

Computer Use interacted with the actual application to:

- Trigger the complete fixed-source Fetch, inspect progress, search official API prices, switch GPT-6 short/long-context tiers and open conditions/source details.
- Start a 60-second monitor for 16 pricing sources, observe automatic refresh jobs, then stop it. One observed job ran from 10:00:19 to 10:00:40 UTC; a later stop was recorded at 10:01:40 UTC.
- Search Arena sources, inspect Arena Text's B0097 mapping and SHA-256, and open the same benchmark through the interactive galaxy and evidence inspector.
- Switch DeepSeek's eight harnesses, pin A/B, and check the 84.1-to-88.0 raw difference under one source/evaluation. Scenario Studio was tested with 10,000 work items.
- Check light/dark presentation, keyboard theme switching, and a 375 CSS-pixel layout. Real mobile screenshots were also captured and visually inspected from the production browser tests; no physical phone was tested.
- Stop the backend and verify **SNAPSHOT MODE**, disabled Fetch/monitor controls and retained local prices; the service was then restored.

The first full acquisition checked 508 entries in the then-current registry and encountered 11 failures. The registry was finalized to 509 entries. Explicit reviewed URL migrations fixed OSWorld v1 and Normal; transient failures were retried. Two complete official pages were larger than 4 MiB, so only those exact URLs received reviewed 8 MiB response budgets. All other sources retain the default limit.

A later pricing refresh encountered a transient primary-network failure interval. Previous values remained stale. Independent pinned-fetcher probes then succeeded without changing timeouts; the subsequent 17-source retry completed from **10:36:15 to 10:36:25 UTC**. Final recorded state: **509 checked, zero acquisition errors, all 32 priced models fresh**. Availability-only Meta/NVIDIA rows remain without assigned rates; five such rows require manual review because their source bytes changed. This is distinct from an HTTP acquisition error.

The operational evidence is retained under [`artifacts/validation/`](../artifacts/validation/): final source ledger/status, complete benchmark/model coverage, runtime pricing with source hashes and timestamps, monitor evidence, and a manifest of the final runtime inputs/build. Source status is a dated observation, not a promise of future upstream availability.

## Defects found and fixed

1. **Production blank pages under simultaneous asset requests.** The default HTTP accept queue held only five connections. A bounded reproduction failed 43 of 48 requests; the corrected server handled 48 of 48. The new queue remains bounded and uses connection timeouts. Fourteen first-pass browser failures traced to these resets; final tests pass without weakening assertions.
2. **The eighteenth publication could not scroll fully into view.** A fixed 1150px SVG assumed 17 columns. Its viewBox, minimum width and axis extent now follow the report count; 18 reports use 1214px.
3. **Reading-mode blank column and mobile scenario overflow.** Hiding the data field now expands the hero, chapter navigation transfers focus, and maximum-count packet layouts fit narrow screens.
4. **Old or partial price caches hid identities or overstated freshness.** The ledger merges every exact identity, rejects identity/source drift, retains values after failures, and requires current billing-condition evidence before promoting an older adapter result to fresh.
5. **Price conditions could outlive their source rules.** Supplemental official documents now validate context thresholds, cache writes and batch exclusions, including changed exceptions and conflicting model-page/table rates.
6. **An offscreen skip link appeared in full-page captures.** It now paints only when keyboard-focused, with a regression confirming that keyboard access remains intact.

## Limits and reproduction

Fetch can refresh source bodies, detect byte changes and update supported official pricing. It does **not** automatically interpret arbitrary changed leaderboard pages as validated new benchmark measurements. Existing importers reconstruct reviewed source snapshots. Provider-reported measurements have not been independently rerun.

Monitoring is polling while the local service runs: minimum 60 seconds for focused scopes and 900 seconds for more than 100 sources. The visible UI polls local state every three seconds; this is not an instantaneous publisher push feed. Scenario and Agent Monitor costs remain explicitly entered assumptions, separate from token-price records.

The release registry is the reviewed selection relevant to this project, not a worldwide inventory. No model weights were downloaded. Historical ZIPs retain their original identity and were not republished. No cloud deployment or external submission was performed.

```bash
npm ci
npm run verify
npm audit
npm run serve
# In a separate terminal, with the production server running:
ATLAS_EXPECT_PRODUCTION=1 npm run test:e2e
```

See [README](../README.md), [backend audit](BACKEND-AUDIT.md), [pricing contract](../data/pricing/README.md), and [Frontier integration](FRONTIER_INTEGRATION.md).

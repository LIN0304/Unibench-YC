# Blog home and dashboard integration — September 12, 2026

The ChatGPT-derived Continuum story is the website's editorial home at `/`. The dashboard product is entered through `/dashboard?view=dashboard`. The homepage has its own site navigation, article, large opening title, four interactive chapters, and footer. It does not render the research workspace sidebar or dashboard toolbar.

## Navigation and retained evidence

- **Open dashboard** enters the Observatory. **Back to home** and the product brand return to the editorial home through native links, supporting browser Back/Forward and direct reloads.
- `/dashboard` defaults to the Observatory. Existing `/?view=live`, `/?view=models`, `/?view=frontier` and other recognized workspace links remain supported.
- Homepage model links select that exact identity and one of its retained numeric observations. Report links select a model and evaluation from that exact report, clearing unrelated previous selections and date limits.
- A release with no imported observations opens its own filtered empty ledger with an explicit missing-evidence message. That identity and ledger view survive a reload.
- The same release registry, score observations, pricing service, and shared theme preference serve the home and product. No benchmark data or backend fetch rules were changed in this follow-up.

## Validation performed

- TypeScript compilation and production build passed.
- All 221 application unit tests passed.
- The final complete production browser suite passed **181/181 tests in 5.0 minutes**, with two workers and retries disabled. It covers the new home alongside the existing catalog, dashboard, model, source/pricing, simulation, publication and rendering-lifecycle checks.
- Thirteen focused production browser tests passed, covering the prior scenario-export timeout, keyboard/history navigation at 375px and 1440px, exact model/report links, unscored-model reloads, and responsive checks at 320, 375, 768, 1024, 1440, and 1920px.
- Primary homepage links have at least 14px text and 44px height. Responsive checks found no document overflow or hero title/copy overlap.
- Computer Use opened the standalone home, entered the dashboard, returned home, navigated the evidence chapter, opened GPT-6 Astra's exact evidence, and verified the Qwen3.8-Max-0902 empty ledger. No warning/error logs were recorded during this review.
- Visually inspected actual desktop homepage/dashboard/scanner captures and the generated 320px homepage screenshot. No physical phone was tested.
- The production server returned HTTP 200 for `/`, `/dashboard`, explicit product queries, legacy query routes, and `/api/status`. Direct product paths use the existing SPA fallback; no server changes were required.
- The runtime manifest verifies 356 files against the final build. All 209 backend/data files shared with the previous integration manifest have identical hashes.

The initial 35-case focused run had two overall 30-second timeouts during concurrent work. Trace inspection found completed operations without an assertion mismatch or failed network request. The existing scenario case passed unchanged on rerun. The new six-document browser-history test has a scoped 60-second budget; its assertions were retained. The final focused run used two workers and passed all 13 selected cases in 24.3 seconds.

Screenshots and the current runtime/build hash manifest are under [`artifacts/home/`](../artifacts/home/). The earlier source-fetch, pricing, and backend audit remains separately documented in [the full integration validation](VALIDATION_2026-09-12.md).

```bash
npm run build
npm run serve
# In a separate terminal:
ATLAS_EXPECT_PRODUCTION=1 npm run test:e2e -- --workers=2
```

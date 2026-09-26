# September 20 production validation

The local production application is running at `http://127.0.0.1:4317/` with its Python API on the same origin. The blog remains the homepage. Benchmark intelligence lives at `/dashboard?view=reviews`; the original homepage session can continue at `/dashboard?view=continuum`.

## Executed checks

| Check | Result |
| --- | --- |
| Application unit tests | 234 passed across 12 files |
| Python backend, import and generator tests | 137 passed |
| Original catalog/score consistency checks | All four passed |
| TypeScript and production build | Passed; Vite still reports a large main chunk warning |
| Production browser coverage | 244 distinct cases passed across the full runs and affected-suite reruns |
| Fixed-source acquisition | 529 entries checked, 504 distinct URLs, zero final acquisition errors |

Browser coverage was split into 188 general cases and 56 homepage/Pulse/review cases. The general run initially passed 182 and failed six. Five failures concerned outdated test setup or selectors: a newly discovered unscored release correctly has no pinnable observation, a provider mark adds its own text, the missing-score explanation became more specific, and the review filter has a different accessible label. One failure identified a source link below the required hit-target height; its minimum height is now 32px. All 44 cases in the five affected files passed afterward.

The 56-case run passed, but screenshot review then revealed compressed directory rows and insufficient primary-button hover contrast. The corrected review suite passed all 18 cases with additional child-text containment checks for all 190 research controls and initial controls at 320, 375, 768, 1024, 1440 and 1920px. Hover contrast is checked against 4.5:1. Final 1440px and 320px images were visually inspected. The unaffected 38 homepage/Pulse cases retain their passing receipt. This is a complete set of passing cases across those runs, not a claim of one pristine 244-case run or testing every possible combination of state.

The [machine-readable receipt](../../artifacts/pulse/validation-2026-09-20.json) lists every case, final result, source report and relevant file hashes. [Button audit](../BUTTON_AUDIT.md) distinguishes screenshots, pre-action hit/text checks, mocked requests and actual service calls. Build and unit logs are retained under `artifacts/pulse/`.

## Computer Use verification

The production site was also operated through the in-app browser:

- Opened WeirdML v3's local plan and inspected the button before clicking. Version `3` returned agreement; changing it to `2` returned a difference.
- Followed **Review source checks**, confirmed the exact 15 review sources, inspected a source button, then fetched the Epoch review catalog. The row moved from fetching to unchanged and its successful check time updated to **2026-09-20 07:57:37 GMT+8**. This was a real public-source request.
- Returned to the homepage with the saved Context/scanner session intact. Opened its original BankerToolBench cell and followed **Benchmark review & scope**. The product retained `B0419` and explicitly showed that it has no exact research mapping, instead of assigning an unrelated review.
- Inspected the review legend, scoped findings, input/result layout and narrow-screen behavior. Precise six-width coverage comes from the automated production suite; the in-app browser's viewport override was reset afterward.

The Fetch receipt wording now records that a request was made; it does not remain labelled “Fetching” after the progress and source row have completed. This wording and the source-link fix were included in the final production build and the affected browser rerun.

## Evidence and remaining scope

The site preserves 527 catalog records and 2,022 score observations. The newly recovered package contributes 190 research records; its research-depth statuses remain visible. Fifteen attributed Epoch findings and 19 retained primary-source captures support the new identity/review layer. Successful source acquisition does not validate every benchmark claim or automatically import arbitrary leaderboard scores. Published pricing is separate from hypothetical scenario cost; missing prices are not zero.

The six advisory routers and two structured review pilots operate locally with zero provider calls. Jev is explicitly disabled. Provider calibration, benchmark execution, paid experiments, multi-tenant authorization, production promotion and rollback are not completed by this local integration. The [78-criterion implementation matrix](IMPLEMENTATION_STATE.md) records their actual state.

Visual fidelity is verified against the recovered **Frontier Pulse / 06** HTML and its video. The later **The frontier. In motion.** HTML/video attachment remains unavailable through the reference conversation's preview/download UI, so exact parity with that later deliverable cannot be claimed. See [reference integration notes](../PULSE_REFERENCE_INTEGRATION.md).

Monitoring is opt-in polling while the local service runs, with a minimum one-minute interval for focused sources and fifteen minutes for large selections. It detects source changes and updates supported pricing; it is not an instantaneous publisher push service. Monitoring remains off after validation.

## Final review screenshots

![Benchmark intelligence at 1440px](../../artifacts/pulse/reviews-final-1440.png)

[Mobile review screenshot, 320px](../../artifacts/pulse/reviews-final-320.png)

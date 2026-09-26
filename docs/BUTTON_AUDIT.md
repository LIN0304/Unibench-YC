# Pulse interaction and before-action audit

The homepage is the recovered **Frontier Pulse / 06** HTML, embedded at `/` and in `/dashboard?view=continuum`. The reference is `research/reference/UniBench-Frontier-Pulse.html` and its accompanying actual browser video. The older React Frontier product remains at `/dashboard?view=frontier` and retains `tests/e2e/button-contracts.spec.ts`; those tests do not establish coverage for Pulse.

The testing-strategy skill was read before implementing this audit. Functional tests inspect source evidence independently using `tests/score-fixture.ts` and the current registry JSON. A record instance means one particular source, release, provider, or configuration. A control contract means a distinct action and its result.

## Before an action

The Pulse suite uses normal scrolling, not forced clicks or application-state mutations. Before every action through its helper it verifies visibility, enabled/disabled state, nonzero bounds and opacity, viewport containment, a center-point hit test, and Playwright's stable/receives-events trial click. Each surface produces a JSON attachment containing the text, element, coordinates, size, font size, opacity and overflow measurement. Native selectors, ranges, number fields, textareas and checkbox labels are inspected before input.

Original Pulse intentionally uses small metadata. This suite records typography rather than imposing the previous React homepage's 12px minimum on the recovered reference. Geometry and hit tests do not prove visual fidelity, animation quality, color contrast or every line of text. Reference parity tests and actual Computer Use review provide separate evidence.

## Implemented interaction coverage

| Surface | Tested contracts and instance coverage |
| --- | --- |
| Homepage/product navigation | Original H1, local assets, no product shell on home; keyboard entry and return, j/k/b/i/search shortcuts, every static scene modal launcher; browser history; legacy product links; unknown query parameters; embedded studio. Responsive entry checks at 320, 375, 768, 1024, 1440 and 1920px. |
| Chapters and transport | Every one of eight chapter controls, previous/next including disabled boundaries, story scrub endpoints, tour start/stop and reduced-motion refusal. |
| Field and absence | Orbit/Sphere/Helix; every recorded provider; all/numeric/nonnumeric filters and both large count controls. |
| Report selection | Every source card, report guide and report selector option; columns/landscape view switch; one landscape point; every source-list entry. |
| Context | Both matrix pagination directions, every rendered cell in the initial tested report page, exact inspector identity, save control and complete original-ledger export. |
| Comparison | Every bar in the tested original cohort; sort/reset; spectrum and one exact point; all five distribution bins, their exports and clear; complete cohort export. |
| Provenance | All four nodes, original inspector from each, and follow-source. |
| Workflow | All six nodes; single steps; forced gate failure; disabled blocked actions; retry; completion; replay; pause; reset. Records that no non-GET/model API requests occur. |
| Search | Exact cell/report/chapter outcomes; arrow focus; Escape/focus return; inside-dialog and backdrop behavior. |
| Notebook | Empty disabled states; save/duplicate; note edit/length bound; exact original JSON and note separation; save/remove toggle; two-observation comparison; each saved-record removal. |
| Source/provider map | Captured and uncaptured groups; exact exports, including empty groups; return to map. |
| Scanner | Inline A/B identities, replay, save both, all 11 recorded fields in export, both exact inspectors and return to matrix. |
| Paired evaluation | X/Y selectors, all eight DeepSeek harness points, both original inspector actions and saving both cells. |
| Scenario | All three presets, all five ranges, illustrative time/cost inputs, conditions checkbox, independently checked workload formulas, baseline and delta, export, adjust control, candidate inspector, source dialog. |
| Frontier registry | Every current release-track control and every release-card focus control; all available captured-evidence entries; all registry-only disabled states; official source hrefs; A/B release selectors; complete export. Counts follow the current fixture rather than a frozen 20-entry assertion. |
| Background layers | All 12 independent toggles, global visibility and contrast; original evidence selection is unchanged. |
| Motion and accessibility | Motion toggle under system reduced motion, ASCII, kinetic typography, isolation, intensity, static reading and return, coverage-map entry, clipboard share and fullscreen outcome. |
| Dashboard integration | Selected evidence, scanner A/B, scenario assumptions, baseline and saved evidence survive the homepage→studio transition; exact observation and pricing links navigate to product destinations. |
| Narrow layouts | Every chapter, report selector, inline scanner replay/export, scenario preset/range/baseline/export at 375, 705 and 768px, with an 818px viewport height. |

The reference contains internal `scenario` and `scanner` dialog renderers without user-facing entry controls. Tests cover the reachable inline versions; they do not invoke private APIs to claim those unused dialog variants were exercised.

## Deliberate coverage limits

- Every original observation remains data-validated, but this suite does not click all 2,022 observations in every repeated rendering. It iterates bounded record families and exact identity contracts as listed above.
- Every landscape point, every spectrum point, every source/provider cross-product cell, all search results, and all repeated semantic-entry buttons are not individually enumerated by this suite. An equivalent action elsewhere is not represented as individual click coverage.
- External official links are checked for their registered URL and safe link attributes. The audit does not claim every remote page loaded successfully.
- Registry pricing links expose the official-pricing destination; separate destination tests verify filtering. Individual pricing tiers and backend refresh behavior are covered by their dedicated suites.
- Browser fullscreen and clipboard are permission/platform-sensitive. The tested outcome must be recorded; a visible unavailable message is different from successful fullscreen.
- This document does not claim every style equals the reference or every possible button/state combination has passed.

## Issues found by actual before-action checks

During the September 20 development pass, real trial clicks exposed the expanded release rail covering Sphere/Helix; the semantic legend covering Context's save button; same-date release timeline nodes covering one another; and the mobile header hiding the dashboard entry. The production pass verifies the integration fixes for these issues. It also verifies separated Origins source guides, restored Scenario search, and the exclusion of Scenario form labels from the background canvas picker.

## Execution status

Preparation: 22 Pulse interaction tests and 16 homepage tests are implemented; current source enumeration is checked with `playwright test --list`. Initial development runs passed source/card/list loops, provenance, workflow, notebook, provider-map examples, all paired harness points, layers and motion. They also found the issues above. A focused regression additionally proved that clicking the Scenario conditions label was interpreted by the background canvas picker as selecting an unrelated observation. The resulting source change was a real data-context bug, not a test timing failure. Development rebuilds can reset a live iframe, so final evidence must use a stable production build.

Production functional run on September 20: **56/56 passed** in 102.5 seconds (16 homepage, 22 Pulse, 18 evidence-review cases; no retries, skips or uncaught application errors). The JSON report records 693 individual Pulse before-action surfaces, 340 review before-action surfaces, and 74 screenshots. These are action checks, not a count of unique buttons or proof of every style.

Reviewing the passing screenshots then exposed compressed research-directory rows and low contrast on the primary action's hover state. Both were corrected, and the review suite gained direct child-text containment and hover-contrast assertions. Final review-only production rerun after that CSS correction: **18/18 passed** in 50.4 seconds, with 436 before-action surfaces and 24 screenshots. The rerun checks all 190 record buttons for contained text and all 16 initially rendered records at each of six widths. Primary-action hover text meets the tested 4.5:1 contrast threshold. The final 1440px and 320px viewport screenshots were also visually inspected; the directory no longer compresses text and the primary action remains legible. The original 38 homepage/Pulse cases are unchanged by these review-scoped styles.

```bash
ATLAS_EXPECT_PRODUCTION=1 npx playwright test tests/e2e/homepage.spec.ts tests/e2e/pulse-buttons.spec.ts tests/e2e/reviews.spec.ts --workers=2
```

The audit's screenshots, trace files and before-action JSON attachments belong to the exact Playwright run, not to earlier screenshots or a later changed build. The full project suite remains necessary for regression coverage.

## Evidence review workspace

`tests/e2e/reviews.spec.ts` separately covers the new `/dashboard?view=reviews` product surface. Its inventory comes from the original 190-record research seed and the fresh attributed review dataset. This does not count those research records as activated benchmark adapters or imported scores.

The suite clicks every research-directory record with a visible/enabled/trial-click/viewport/hit-test check first, then checks the exact inspected identity and number of applicable reviews against the independent data fixture. It also exercises every category, entity-kind and review-state filter option; pagination boundaries; empty/reset/search states; native history and URL restoration; keyboard tab navigation; selected-record and decision exports; the WeirdML v2/v3 applicability boundary; CUA-Bench's explicit review gap; all three retained primary captures and their registered monitor links; invalid/unmapped catalog contexts; eligible and abstaining local review plans; and six viewport widths from 320 to 1920px.

The local structured-check pilot compares an exact stored version/scope field or reads a recorded document role. Its tests distinguish field agreement, field disagreement and insufficient metadata. These results do not certify a benchmark, understand source prose, create a review verdict, grant authority, execute external tools or call a model provider. Jev remains disabled.

The initial review-workspace pass found that a sticky directory taller than the viewport clipped lower record controls. The directory now reserves viewport space and scrolls its record list. Unmapped catalog links also received an explicit identity-context view instead of selecting the first unrelated research record. The 56-case production run verifies identity-context handling and the revised directory viewport containment. Subsequent screenshot review found compressed internal row tracks despite clickable controls; the final 18-case production rerun and visual inspection verify the max-content row correction and its new direct text-containment assertions. Development results belong to their named run artifacts.

The review suite additionally checks that editing a pending exact-record inspection aborts the old request, and that announcement/discovery links retain a role-qualified research-reference label. Unmapped identity pages have no visually or accessibility-selected fallback record. Native source links are checked against their registered addresses; no claim is made that every external page was opened in the browser.

Final report locations for this session: `/tmp/unibench-pulse-reviews-final.json` (56-case functional pass) and `/tmp/unibench-reviews-final.json` (18-case final review CSS verification). The viewport images extracted from the final report are `/tmp/unibench-reviews-final-1440.png` and `/tmp/unibench-reviews-final-320.png`. These local report files are session artifacts, not a claim that every future build has the same result.

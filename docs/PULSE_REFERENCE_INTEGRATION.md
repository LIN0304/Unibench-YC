# Pulse reference integration

This integration uses the recovered **Frontier Pulse / 06** HTML as the homepage's actual presentation implementation. It preserves the original “Not a score. A system.” typography, eight chapters, native-scroll director, renderer, semantic background layers and tools. A same-origin iframe isolates those styles from the React dashboard. The product retains a Continuum workspace so the same journal session can continue inside the dashboard.

## Reference identity and remaining version boundary

The inspected files are recorded in `research/reference/source-manifest.json`:

| File | SHA-256 | Identity |
| --- | --- | --- |
| `UniBench-Frontier-Pulse.html` | `0a3b292a4a0e71f414fd00184b3523a7fed3be0430686433262b7e8215ae4a4d` | Frontier Pulse / 06; “Not a score. A system.” |
| `UniBench-Frontier-Pulse-Demo.mp4` | `e6cd1d1f2033c0d71d1f7bd1cfc16ac02921d33743c6dbba719a91575ffe1578` | 1920 × 1080, 25 fps, 29.56 seconds, no audio |
| `UniBench-Signal-Edition.html` | `274fb636592b18b99e2f93a9a6f2a1326a3c0444603d002665e2e098df8157e4` | Earlier Signal Edition |

The referenced ChatGPT conversation is `6aa127c5-bf40-83e8-91c2-0619efd6e27e`, titled **Ultra Improve UI UX Plan**. A fresh thread read exposes a later response titled **“Built: UniBench Frontier — The frontier. In motion.”** That response describes a different 141-second video, an Archive lens, folding release cards and additional tools. Its file and video references remain opaque `chatgpt-content-reference` markers: the thread tool returns `attachments: []`, no downloadable URLs, and no older-page cursor. Available tool metadata does not expose a ChatGPT attachment-download endpoint.

A bounded filename search under Downloads and Documents/ChatGPT found no later Frontier HTML or video. The September 16 download `Unibench-Alive.html` has the title **“UniBench — Intelligence, in perspective.”** and different hero text; it was not substituted. Existing project ZIPs are earlier project exports, not the later conversation deliverable.

Consequently, fidelity can be assessed against the recovered **Pulse / 06** HTML and 29.56-second video. Exact parity with the later **“The frontier. In motion.”** deliverable is **not established**. The later HTML/ZIP/video or accessible attachment URL is still required to establish that version's complete visual and behavioral contract.

On September 20, the authenticated ChatGPT browser UI was also checked. Both the inline website link and the final response's expanded `UniBench-Frontier.html` attachment opened a panel reading **“Preview unavailable.”** Its visible Download action did not produce a retrievable local artifact. By contrast, the separate benchmark research conversation's JSON and documents were successfully recovered from their visible previews. The latest Frontier file has therefore not been silently substituted or described as recovered.

## Files and generation

```text
research/reference/
  UniBench-Frontier-Pulse.html       Immutable recovered source
  UniBench-Frontier-Pulse-Demo.mp4   Recovered reference recording
  source-manifest.json              Reference provenance
scripts/
  build-pulse-reference.py          Deterministic data adaptation and generation
  pulse-session-hooks.py            Checked integration seams in the original script
public/continuum/
  reference.html                   Byte-identical baseline; never hand edit
  pulse.html                       Generated integrated journal; never hand edit
  integration.js                   Dashboard links and session continuity
  integration.css                  Scoped host/responsive corrections
src/components/home/
  ContinuumFrame.tsx                Same-origin homepage/workspace wrapper
  PulseGuide.tsx                    Pulse studio's chapter guide, beside the story
src/lib/
  pulseGuide.ts                     The guide's notes, figures, actions, reading and workspaces
tests/
  test_pulse_reference.py           Preservation and generation contracts
```

Regenerate with:

```sh
python3 scripts/build-pulse-reference.py
python3 scripts/build-pulse-reference.py --check
python3 -m unittest discover -s tests -p 'test_pulse_reference.py' -v
```

`--check` is read-only and compares exact expected bytes. It fails on missing or changed artifacts without creating or rewriting them. The generator verifies the recovered HTML's SHA-256 before processing. It imports `scripts/pulse-session-hooks.py` when present and calls its `transform(html)` function; integration anchors fail closed when the original code changes. External integration files are never overwritten by generation. NPM's Pulse generation hooks keep regular development and production builds in sync.

## Intentional differences from the recovered baseline

1. **Evidence data and truthful counts.** The original 1,812 observation objects are retained exactly and in their original order. Current project evidence adds 210 observations. The integrated dataset has 18 reports, 75 model/configuration identities, 316 evaluation identities and 2,022 observations: 1,664 numeric and 358 explicitly nonnumeric. Source URLs, original raw capture paths, hashes, conditions, labels and missing values are retained. Source-guide columns, hero counts, print counts, report text and the reactor total derive from the effective data.
2. **Release metadata.** The embedded registry contains all reviewed release entries in `data/frontier/registry.json`. Connections to evidence use only explicit `scoreModelIds`; name similarity and older API aliases cannot attach scores. Newly discovered releases with no imported scores have an empty mapping and remain registry-only. DeepSeek's nine instruct/harness identities remain distinct, and its base checkpoint is excluded from that release card's mapping.
3. **Metadata missingness.** Unconfirmed release dates remain empty in the legacy renderer's string-compatible field and retain their original nullable `releasedAt`. The UI labels them unconfirmed. Context-window and output-limit values from the old HTML are not promoted into the current reviewed ledger: they remain unknown/“Not recorded.” This is not a claim that providers have not published those specifications.
4. **Pricing.** Embedded summary USD values come only from an exact model identity whose reviewed price record is verified, denominated in USD per million tokens, and not marked stale. The complete record—including native currency, tiers, conditions, source URL and verification date—is retained at `frontier-data.models[].pricing`. CNY is not converted or relabeled as USD. Model pricing links open the dashboard's exact official-price record. A read-only three-second poll of the local `/api/prices` endpoint updates the journal's runtime registry and exports when the backend price ledger changes; it does not trigger external fetching itself. Dated last-known records remain labeled when refresh is needed. Static hosting retains the embedded dated snapshot. Fetch/monitor operates in the live dashboard and does not silently rewrite historical benchmark cells.
5. **Navigation and session continuity.** Links that previously targeted absent companion pages now enter the current dashboard with the selected evidence or the continuing journal session. Inspector and registry links lead to exact evidence and official pricing. The original notebook behavior remains intact.
6. **Bounded release previews.** The full registry exposes every reviewed release. The cinematic orbit and rail use a bounded eight-entry preview, retaining the focused release, so the denser registry does not force all labels into the original eight-node composition. The reactor total describes the full registry, not the preview count.
7. **Documented host/layout corrections.** The external integration stylesheet and checked hooks contain deliberate responsive and interaction corrections. These are separate from the preserved original stylesheet. An integrated screen with additional evidence or corrected controls should not be described as pixel-identical to the frozen baseline.

8. **Reader-experience layer (September 25).** `integration.css` and `integration.js` add a reader layer without touching the reference renderer or its hooks. It drives the journal only through its public `window.__CONTINUUM__` API.
   - *Readable type.* Every reference text rule below 11px (about 145 selectors, as small as 5px) is lifted to 11px, or 12px for body copy, using the reference's own selectors so specificity matches. (Until September 26 the hero title, masthead, note, viewport frame and transport kept the reference's fonts and colours; item 10 replaced that contract.)
   - *Contrast and targets.* Interactive outlines move from a 1.56:1 hairline to ≥3:1. Dimmed small text is no longer faded. Chapter-scene controls get 40px hit areas.
   - *Chapter navigator.* The index shows chapter names on hover and focus, highlights the current chapter and fills a progress line. The scrubber gains chapter ticks, a hover preview and an `aria-valuetext` such as "Chapter 4 of 8: Context". A polite live region announces chapter changes, and headings and figures enter in sequence when a chapter becomes current.
   - *Transport tools.* *Read as article* switches the journal's own static reading mode. *Copy link* copies the exact hash state. **?** lists keyboard shortcuts and glows once on a first visit instead of covering the story with an overlay. On phones the transport keeps one row: previous, scrubber, next, layers and inspect. Reading mode stays in the motion menu (≋).
   - *Search jumps.* The evidence search dialog adds chapter chips and links to the Overview, Model scores, Frontier lab, Observatory and Journal.
   - *Dashboard hand-off.* *Open dashboard* opens the dashboard's Overview. The journal session still continues in Pulse studio, and the Overview offers *Continue Frontier Pulse* at the saved chapter. Moving between `/` and `/dashboard` uses a cross-document view transition. The home frame shows a branded intro until the journal posts `unibench:pulse-ready`, and never blocks input.
   - *Price polling back-off.* The three-second `/api/prices` poll backs off to one retry per minute after a failed or non-OK response, so static hosting does not repeat failing requests.

   **WebGL finding.** The reference's inline three.js bundle exports its classes only under minified keys, so `new T.WebGLRenderer` always throws and the renderer silently falls back to its Canvas 2D projection ("Continuum: using Canvas projection"). A checked hook that maps the exports (including the unexported `OrthographicCamera` and `PlaneGeometry`) was prototyped and does enable the Three.js backend. Side-by-side renders were visually equivalent to the Canvas projection, so the hook was **not** adopted: it would add GPU cost and risk without a visible improvement. The fallback remains the production path.

9. **Instrument journal layout (September 25).** The reference places every chapter block at a percentage of the viewport (`top: 43%`, `bottom: 125px`), so headings, lenses and tables collided at common window sizes, and the Context table lost its last row. The last section of `integration.css` changes this without touching the reference:
   - *Data chapters in document flow.* Context, Compare and Workflow become a column: folio, headline beside its standfirst, lenses, a stage that takes the remaining height (and scrolls if it must), then the caption. Nothing can overlap at any size. Compare and Workflow also flow on phones. Field, Origins, Absence and Lineage keep the reference geometry, because their DOM labels align with the world canvas.
   - *Evidence table.* Tabular figures, a quiet within-row tint and a value bar along each cell's foot, derived from the reference's own `--cell-fill`. A sticky header, and a crosshair that lights the selected (or hovered) cell's row and column. The caption gains a ramp swatch as its legend.
   - *Chrome.* The masthead uses one 36px control height and one border. Search reads as a field, the counts share one badge, and *Open dashboard* is the single primary at the right. The transport groups position, evidence tools and reader tools. The decorative vertical captions, which collided with the chapter index, are removed.
   - *Field and stages.* The world dims behind data chapters so canvas labels never read through tables. Workflow stages, lineage nodes and report cards stay opaque and aligned; the chapter entrance carries their motion. The release orbit names only the selected release; the others name themselves on hover or focus.
   - *Overflow cues.* Scrolling stages (the table, charts, the scenario studio, the report deck) fade at the edge that has more to show. `integration.js` sets `data-pj-more`.
   - *Behaviour.* A window resize keeps the reader in the same chapter and place, because the journal re-measures chapter offsets but leaves the scroll position. Headline sizes apply before the journal measures its kinetic letters. The reading-mode table no longer drifts 6vw off the page.

10. **One design system with the dashboard (September 26).** Pulse now wears Midnight Pro. It no longer keeps the dark-green and lime reference identity, and `pulse-parity.spec.ts` now checks that it matches the dashboard's tokens in both themes.
   - *Tokens and type.* The last section of `integration.css` remaps the reference's own variables (`--bg`, `--fg`, `--accent`, `--line`, `--surface`, `--sans`, `--mono`, …) to the dashboard's dark, light and paper-chapter values. Inter (OFL) is served from `public/continuum/fonts/` so the page makes no remote requests. Labels are set in sentence case: static labels once, and re-rendered regions again on change. Status tags that the journal and its tests read back (`#run-status`, scan states) keep their text and are styled as tags. Dialog headers are named for their place and tool instead (item 11).
   - *Canvas ink (owned hooks).* Three checked replacements in `scripts/pulse-session-hooks.py` let the world and semantic canvases read their colours and label face from `globalThis.__PULSE_INK__` (provided by `integration.js`). The reference palette remains the fallback. A fourth hook sets the site theme from `unibench-theme-v2` before first paint.
   - *Theme.* The journal follows the dashboard's stored light/dark choice. It follows a change live when embedded (storage events) and offers the same switch in its own top bar on the home page, with a cross-fade where view transitions are supported.
   - *Chrome.* The masthead is the dashboard's top bar: bar-glyph brand with a *Frontier Pulse* crumb, theme switch, **Search everything**, the journal's tools and an amber **Open dashboard**. The transport is a floating player bar with the chapter's name, an amber scrubber and grouped tools. In Pulse studio the bar becomes the studio bar described in item 11.
   - *Deep links.* Every chapter's folio carries a pill that opens its evidence in the matching workspace, with the current report, metric and cell (for example `/dashboard?view=models&observation=<cell>`). The field adds **Explore the dashboard**, and the scenario studio ends with six **Continue in the dashboard** cards. The dashboard's rail link returns to the saved chapter.
   - *Charts and motion.* Compare bars use the dashboard's provider colours over a quiet quarter grid, and grow when a metric changes. The selected evaluation is ringed in amber. Matrix headers carry provider dots, matrix rows cascade in, and histogram rods rise. Counts run up and card groups settle in sequence when a chapter arrives. Closing cards reveal as they scroll into view. All of it is off under reduced motion, in reading mode, or when the journal's own motion switch is off.

11. **Pulse studio (September 26, second pass).** Inside the dashboard (`?mode=workspace`) the story had become a second site under the dashboard: two stacked bars with two ⌘K searches, a numbered index squeezed beside the dashboard's rail, dialogs labelled *CONTINUUM / SEARCH* that dimmed only the pane, a field that collided at 1024px, and chapter content under the transport. Everything below lives in the last sections of `integration.css` and `integration.js`, plus `ContinuumFrame.tsx`; the reference is untouched.
   - *Studio bar.* One 52px bar under the dashboard's top bar. The chapter index becomes a stepper on its left: every chapter has a short track that fills as it is read, the current chapter shows its name, and the others name themselves on hover or focus. The story's tools sit on the right. *Scenario* is dropped (it is chapter 07), *Model scores* is a quiet tool rather than a second primary, and the masthead progress line is gone because the stepper carries progress. The stepper precedes the tools in tab order, and the tool row is labelled *Story tools*.
   - *One search.* The story's search reads *Find evidence* with `/` as its key. ⌘K anywhere in the studio, even with focus inside the story, opens the dashboard's **Search everything**. A chapter chosen there opens in place instead of leaving for the home page.
   - *Dialogs.* `#dialog-kind` reads *Pulse studio · Evidence ledger* (*Frontier Pulse · …* on the home page); the tool's key stays on `data-kind`, which the tests read. While a dialog is open, the dashboard veils its rail and top bar with the story's own backdrop, and a click there closes the dialog instead of navigating.
   - *Safe areas.* Chapters start below the bar and end above the transport, which is compact and centred. The field is one grid inside the pane: headline and promise beside the release rail, figures and lenses above the providers. The reactor ring and outline numeral are dropped there; the *Frontier* tool and the rail carry the registry. The Origins view switch follows its paragraph rather than a fixed height. On phones the bar is one row of tools and the transport carries the chapters.
   - *Shared polish, home and studio.* Segmented controls (lenses, chart style, evidence kind, report view) share one track with a thumb that slides to the pressed choice. Disabled primary actions read as unavailable instead of as a dimmed accent. Release names in the registry timeline stop short of their dates. The tour button shows a play glyph instead of a link arrow.
   - *Motion.* On arrival the tools and steps settle in sequence and the transport rises, while the host's intro completes its scan and lifts away. On a chapter change the current step's name slides in and the tracks ease to their new fill. Dialogs rise over a fading backdrop, the toast slides up, and segmented thumbs spring between choices. All of it runs only while `data-pj-motion` is `on`, which already honours reduced motion, the motion menu and reading mode. `tests/e2e/pulse-studio.spec.ts` checks both states and every item above.

12. **Chapter guide and Journal series (September 26, third pass).** Pulse studio gains a guide to the chapter being read, and the story leads on into the Journal's new four-part series about it. The reference is untouched.
   - *Chapter guide.* `ContinuumFrame.tsx` renders `PulseGuide` beside the story. For each chapter it gives a summary, three notes on how to read it, live figures from the snapshot (never numbers typed into the guide), things to try in the story, Journal essays and the chapter's workspace, carrying the story's report or cell as the chapter heading's own link does. It reads the chapter, report and cell from the `unibench:pulse-state` hash the parent already receives. It docks beside the story wherever the story keeps at least 761px (a container query on the host), covers the story below that, and is a sheet on phones. It opens by default from 1,600px, and the reader's choice is kept in local storage (`unibench.pulse.guide.v1`).
   - *Guide switch.* When the story is hosted, `integration.js` adds a *Guide* button (`#pj-guide`) to the studio bar. It posts `unibench:guide-toggle`; the parent answers with `unibench:guide-state` (`open`, plus `focus` when focus should return to the button after the guide closes).
   - *Actions.* The guide posts `unibench:pulse-do` with either a `press` or a `tool` name. The journal maps each press name to one fixed control in one fixed chapter (for example `compare-spectrum` presses the Spectrum choice in Compare), and opens only seven of its own tools; anything else is ignored. It closes an open dialog, moves to the control's chapter, waits two frames for that chapter to become interactive, then presses the control. Workflow presses reset the run first; *Break the verifier* ticks the failure gate before playing. `tests/pulse.test.ts` reads the whitelist from `integration.js` and checks every guide action against it.
   - *Studio bar.* A docked guide narrows the story, so the bar compacts with it. Up to 1,100px the guide and search keep only their icons; up to 940px the tour keeps its glyph; and up to 860px *Model scores* goes, since every chapter heading and the guide carry it. On phones the *Guide* button sits beside search, so it never hides at the end of the scrolling tool row.
   - *Journal series.* The scenario chapter now ends with **Inside Frontier Pulse**: one card for each part of the Journal's guide to the story (six, in the story's order), each with a meter showing its place in the series, on the home page and in the studio. The card count and the "six-part" wording come from the list itself. They reveal with the dashboard cards and follow the same motion switches. `tests/e2e/pulse-guide.spec.ts` checks the guide docked at 1440px, as a drawer at 1024px and as a sheet at 390px, every kind of action, the reading and workspace links, and the series.

`snapshot-data.manifest.originalSnapshot` preserves the complete original manifest. The active manifest retains the original archive hash and original capture-integrity record, adds current numeric/missing counts, and records score, release, pricing and fixed-source input hashes under `manifest.integration`. `data-snapshot-hash` identifies the effective serialized evidence snapshot. An original archive hash is not a hash of the new integrated artifact.

Release and price verification timestamps remain their individual recorded dates. The retained September 12 entries are not automatically reverified when additional releases are checked later. Running the generator on a later date does **not** establish that providers were checked on that later date. Fresh source checks and reviewed ingestion are separate operations.

## State and destination contract

| State or destination | Contract |
| --- | --- |
| Public journal URL | Version-4 hash carries chapter, exact report/cell IDs, lens, material and sanitized scenario inputs. Invalid IDs fall back through the original decoder. |
| Workspace continuity | Session storage key `unibench.pulse.workspace.v1`, schema `1`, retains the URL hash, display choices and Lab state. A conflicting explicit URL takes precedence. |
| Scanner | A/B observation IDs are validated against the effective snapshot; derived recorded-field comparisons are recomputed. Missing or nonnumeric values remain distinct from zero. |
| Scenario | Inputs are clamped by the original policy sanitizer. A saved baseline retains report/evaluation identity and assumptions; totals are recomputed from current evidence rather than trusting stored derived values. |
| Notebook | Original local-storage notebook validates pinned IDs and bounds note text. Notes are not placed in shared URLs. |
| Parent/iframe bridge | Only same-origin messages from the actual journal iframe update the parent's journal hash. The bridge preserves query parameters and checks the hash format/length. In Pulse studio the journal also reports `unibench:pulse-dialog` (open or closed), `unibench:open-palette` (⌘K) and `unibench:guide-toggle` (the *Guide* button). The parent sends `unibench:pulse-close`, `unibench:pulse-go` with a chapter index the journal validates, `unibench:guide-state`, and `unibench:pulse-do`, whose press and tool names the journal checks against fixed tables. |
| Continue in dashboard | `/dashboard?view=continuum` plus the original version-4 hash. |
| Exact observation | `/dashboard?view=models&observation=<original-observation-id>`. The observation identifies the report, model/configuration and evaluation, including nonnumeric rows. |
| Official model pricing | `/dashboard?view=live&priceModel=<exact-model-id>`. Exact identity filtering retains official source and tier conditions. |
| Unpriced release update source | `/dashboard?view=live&liveSource=<fixed-source-id>`. `liveSourceId` comes from an exact URL match of a release-kind source in `data/live/source-registry.json`, including shared source pages; it is not generated from arbitrary input. |

The journal's scenario is a local hypothetical calculation. It does not execute model APIs or imply actual cost, latency, probability of success, token usage or live request traffic. Its threshold is a percentage across the selected cohort's observed value range, following the recovered implementation; it is not a universal score threshold. Benchmark ingestion and release discovery remain separate from pricing/source refresh.

## Executed generator verification

The 18 Python tests pass for the generated data adapter and pure integration contracts. They cover byte-identical reference output; all 1,812 original observations; complete current identity coverage; source provenance, manifest and provider marks; rejection of modified/missing original cells and unresolved new references; reviewed metadata missingness; exact pricing currency/conditions/date; retained verification dates; original CSS and renderer-code preservation before separately owned hooks; script-safe embedded JSON; fixed release-source routing and its input hash; and read-only drift detection. Three checks execute the integrated pure JavaScript to verify actual-source-count geometry, fractional price precision and explicit-ID-only evidence reconciliation.

These tests do not certify browser layout, every button, WebGL/Canvas rendering parity, physical-device behavior, the later unavailable deliverable, or provider freshness after the recorded verification dates. Runtime and visual evidence belongs in the corresponding browser validation report.

The seven development-server workflows in `tests/e2e/pulse-session.spec.ts` also passed after the 26-release generation. They verify scanner, scenario baseline and notebook continuity across home/dashboard/home; in-place shared hashes; conflicting explicit URLs on a new document; native Back/Forward; keyboard-opened inspector destinations; fractional USD and native CNY labels; and a controlled `/api/prices` change whose next poll updates rates, conditions, tiers and exported registry while leaving the complete embedded score evidence unchanged. This targeted run is separate from the wider production browser suite.
An eighth focused lifecycle regression passed after the price-polling fix. It dispatches persisted `pagehide`/`pageshow` events in the rendered iframe, verifies polling stops while hidden, and verifies repeated resume events create only one polling timer. This checks the BFCache event-handler contract; it does not claim that a particular browser actually admitted the page into its back/forward cache.

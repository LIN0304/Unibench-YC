# Cosmic: UniBench's instrument design rules

One idea holds the whole site together: **light in the dark**. The ground is nearly black. Data is the only thing that gives light, and it gives it in one colour, the company's ember. Everything else, the words, the buttons and the panels, is one typeface, Inter, on quiet plates cut like the cells of a honeycomb. Data is drawn in the same warm family. This file holds the rules every view follows. It is not a Journal post. After Frontier Pulse is restyled (unit U18), U19 merges these rules into `docs/DESIGN.md`.

The full build spec is `.cache/redesign/SPEC.md`. This file states what lands in the code and which tests enforce it.

## Where the code lives

| Layer | File | What it holds |
|---|---|---|
| Tokens | `src/cosmic/tokens.css` | Colour, type, space, line and motion tokens; the legacy aliases; the metric-matched fallback face for code |
| Base | `src/cosmic/base.css` | The ground (one flat colour), selection, scrollbars (standard `scrollbar-color` only: `::-webkit-scrollbar` styling multiplied style-recalc time about fifteenfold on large views), display ink (`.cs-display`), prose (`.cs-prose`) |
| Primitives | `src/cosmic/primitives.css` | Panel skins, meters, numerals, the `cs-` control, table, tooltip, panel and empty-state skins, round corners, and the plain-case regions (last rule) |
| Motion | `src/cosmic/motion.css` | Keyframes (a block's arrival, lock flash, power-on, loading cell) and the reduced-motion net |
| Marks and bars | `src/cosmic/comb.css`, `src/cosmic/stencils.ts` | Every bar, meter and legend mark. `stencils.ts` works out the stencils; the sheets carry them as data URIs (`--ticks`, `--ticks-up`, `--ticks-line`, `--dot`, `--ring`, `--ring-dash`), and `tests/stencils.test.ts` holds the two together, in Frontier Pulse too |
| Light | `src/space/lens.ts` | The one lens every picture is seen through: it prints light as film does, black staying black and orange orange. Nothing spreads: light ends where a face ends. The home page, the Model space and the film (`src/space/gl.ts`) end in it |
| Control kit | `src/cosmic/kit.css`, `public/continuum/pulse/99-kit.css` | The one capsule every control is, its states, the corners (`--panel-radius`, `--control-radius`, `--round`) and what is set in the serif. It loads after every other sheet |
| Numbers | `src/cosmic/pixelAlloy.ts`, `PixelNumber.tsx` | Digits laid from plates of metal, for a number that stands alone |
| Pages | `src/cosmic/pages/*.css` | One file per page unit. They load last, after `motion.css` |
| Canvas inks | `src/lib/inks.ts` | `GROUND`, `PLATE`, `LOCK`, `CHOSEN`, `LINE_MARK`, `MISSING`, `EMBER_RAMP`, `BACKDROP_GLYPH` |
| Pure helpers | `src/cosmic/{pixelGrammar,hash01}.ts` | Ported from ray-blog `app/cosmic-scale` at `42a3fb2` (same owner); each file says what it came from |

Import order in `src/main.tsx`:

`…midnight.css → cosmic/tokens → cosmic/base → cosmic/primitives → cosmic/motion → motion.css → cosmic/pages/*`

**Shared names stay where they are.** `src/polish.css` §1 is mirrored into Pulse and pinned byte for byte. This means two things:
- `tokens.css` never re-declares `--motion-*`, `--ease-*`, `--ev-*`, `--z-*`, `--hang-lane` or `--focus-ring`.
- New motion tokens use the `--cs-` prefix.

`tests/cosmic-tokens.test.ts` checks both rules, and also checks the §1 bytes against `71f1918`.

## Dark only

There is no light theme. `<html data-theme="dark">` is static, and the theme switch is gone.

Nothing reads or writes the stored `unibench-theme-v2` key any more. Frontier Pulse sets `data-theme="dark"` at boot (a hook in `scripts/pulse-session-hooks.py`), whatever an earlier version left in storage; its light blocks and its theme switch went in the same change (U18).

Light rules left in component sheets are dead code. Their page units delete them.

## Colour

### Ground and surfaces (opaque)

| Token | Hex | Role |
|---|---|---|
| `--bg` | `#050403` | Page ground, `theme-color`, canvas clear |
| `--surface` | `#0d0b0a` | Panels and cards |
| `--surface-raised` | `#151210` | Inspector, dialogs, hover row, tooltip body |
| `--surface-sunken` | `#030202` | Rail, input wells, table head band |
| `--plate` | `#1a1613` | Label plates on charts and canvases |

### Text (every tier ≥ 4.5:1 on all five surfaces)

| Token | Hex | Lowest contrast |
|---|---|---|
| `--text-strong` | `#faf7f4` | 16.8 |
| `--text` | `#e6e0da` | 13.7 |
| `--muted` | `#a8a09a` | 7.0 |
| `--subtle` | `#968e87` | 5.6 |
| `--missing` | `#8f867f` | 5.0 |
| `--ember-text` | `#ff8f3a` | 7.9 |

`--missing` is used for missing values, "—", "Undated", "Not surveyed" and the dashed under-rule of an unavailable row.

`--ember-text` is chrome type only: kickers, frame-line labels and group heads.

### Chrome and the cursor

| Token | Hex | ΔE to LOCK | Role |
|---|---|---|---|
| `--ember` | `#ff7a1a` | 24.5 | Data, strokes, rules (as alpha), and the fill of the one primary button |
| `--flare` | `#ff8a22` | 21.7 | Hot strokes, scrollbar, count-ups while running |
| `--gold` | `#ffb057` | 14.0 | **Restricted.** Only a stop in `background-clip:text` ink and in backdrop canvas glyphs |
| `--hot` | `#fff6e8` | (grey) | Lock-flash peak, `--positive` |
| `--lock` | `#ffe0c4` | 0 | **The cursor (LOCK)** |

**The LOCK rule.** Cream (`--lock`) together with a shape marks the cursor, and nothing else:
- the current place;
- the current selection;
- focus;
- the hover reticle (`[data-cursor]`).

The shape can be any of these:
- a ring or an edge of 2 px;
- a 2 px left edge (rows);
- a solid 2 px underline (tabs, rail);
- a solid cream fill with dark ink (pressed segment, checked box);
- a 2 px focus ring;
- the reticle.

**The primary action is ember.** One button in a view may be filled, and it is filled with the company's own colour, dark ink on it (`--accent-button`, `--on-accent`). Every other button is a dark plate with a bevelled copper edge.

**On a painted map** (the observatory, the galaxy, the score stage) many marks are pale, so the ring round the chosen one is `CHOSEN`, the same `#ff8f3a` as `--ember-text`, 2 px wide. It never fills a mark.

**Aliases.** `--accent` and `--accent-dark` resolve to `--lock`. So every existing `var(--accent)` cursor use, and polish's `--focus-ring` (`0 0 0 2px var(--bg), 0 0 0 4px var(--accent)`), become LOCK with no edit.

**Ember, flare and hot may decorate:**
- informative rules and links;
- kickers and display ink;
- the scrollbar, the fuse and chrome meters;
- the backdrop;
- single-series count meters (`[data-single-series]`).

**Ember never paints:**
- a categorical series;
- "top" or "best";
- a warning, stale, deprecated or unavailable.

States are words plus glyphs: ● ok, ▲ caution, ⊘ failed or retired, ◌ unlisted, ◐ deprecated, ? not checked. `--warning` and `--negative` resolve to `--text-strong`, and `--positive` resolves to `--hot`.

**How the rule is enforced.** Separation is by colour, not by a weaker scan. The cursor scan keeps its old window: ΔE ≤ 12 (OKLab × 100), hue < 30°, chroma ≥ .05. The palette keeps everything but LOCK outside that window:
- kicker ink is `#ff8f3a`, ΔE 20 from the cursor;
- gold never paints a box.

**One measure, one ink.** Bars and cells that show one count or one test are ember (`data-single-series`), however many rows there are: the row's name says which is which. Only a chart that sets several reports side by side, and a category's own legend or scatter, uses other inks.

### Lines

| Token | Value | Use |
|---|---|---|
| `--rule-hi` | `rgba(255,246,238,.17)` | Stronger rules (decorative) |
| `--rule-lo` | `rgba(255,246,238,.085)` | Panel edges and row separators (decorative) |
| `--bracket-hot` | `rgba(255,246,238,.36)` | A panel's edge on hover (decorative) |
| `--field-line` | `#6f6862` | The edge of a field, an empty check box or a disc to press (≥ 3:1) |
| `--line-mark` | `#a35a22` | **Informative**: axes, ticks, graph edges, version links, baselines (≥ 3.4:1 on every surface) |

`--line` maps to `--rule-lo` and `--line-strong` maps to `--rule-hi`. Anything a reader must see to read data uses `--line-mark` or a data ink.

### Data palettes

These rules are enforced by `tests/domain-colours.test.ts`:

1. Against each of `--ember`, `--flare`, `--gold`, `--ember-text` and `--lock`, every ink is ΔE > 12 away (the cursor scan's own window), **or** ≥ 30° of hue away, **or** has chroma < .05.
2. Every ink is ≥ 4.5:1 on all five surfaces.
3. Mistral, Xiaomi and Tencent are ΔE ≥ 4.5 from their nearest provider neighbour.
4. Every ink is warm: hue 20–95°, or nearly grey.
5. Every component that colours by provider also prints the provider's name or `CompanyMark`.

Rule 5 carries the weight. Fourteen domains and fifteen companies in one warm family cannot all be far apart, so colour groups marks and the printed name tells them apart. Rules 1 and 3 were 15 and 5 when the inks ran through every hue.

| Ink | Providers | Domains |
|---|---|---|
| `#f8f0ed` | OpenAI | Coding |
| `#efdac2` | SpaceXSI | Reasoning |
| `#d5cdca` | Mistral AI | |
| `#ddc7ab` | | Language |
| `#dbb8ab` | Moonshot AI | Creative |
| `#c4ad93` | DeepSeek | Knowledge |
| `#aca4a2` | Meta | Retrieval |
| `#98918d` | Tencent | |
| `#a58a66` | | Efficiency |
| `#b49873` | Xiaomi | |
| `#b5853f` | Google | Science |
| `#bd6c01` | Alibaba | Agents |
| `#b47a53` | Z.ai | Mathematics |
| `#bb8271` | MiniMax | Multimodal |
| `#bb6a51` | Anthropic | Safety |
| `#a27c71` | NVIDIA | Robotics |
| `#9d7b4d` | | Professional |
| `#847f7a` | Thinking Machines Lab | Unresolved |

Frontier Pulse and the Telegram bot's pictures (`api/_lib/draw.js`) keep copies of the provider map with the same inks; `tests/bot-screens.test.ts` holds the bot to it.

### Frontier Pulse

The story wears the same system in two sheets, loaded after the older ones. `public/continuum/pulse/95-cosmic.css` sets the ground, inks, type, corners and controls. `public/continuum/pulse/96-compose.css` places and paces them: margins, the Scenario card, and the marks that light. The sheets before them keep each chapter's own layout, `97-scenes.css` belongs to the scroll scenes, and `98-chapters.css`, the last, draws the tools with the same unit squares (`docs/DESIGN.md`).

- Its colours equal `src/cosmic/tokens.css` (`tests/pulse-upgrade.test.ts` lists them), except `--missing`, which is one step lighter because the field draws it as a 1px outline, and `tests/e2e/pulse-parity.spec.ts` holds the drawn page to the dashboard's own computed values.
- `--accent` is the LOCK: cream marks the reader's place, choice and focus; the primary action is an ember pill. The canvas draws neutral marks in ember through `__PULSE_INK__`.
- A chapter opens with its number and name and a title in two inks, strong and quiet. All of it ends inside the chapter's 800 ms. No brackets, dashes or capitals.
- **One margin on a phone.** 20 px on both sides in every chapter (16 px up to 340 px wide), for the frame line, the headline, the lead and the panels. A headline's second line starts where its first does. The chapter strip names every chapter and scrolls, with the current one in the middle; the tools stand on the screen's foot from edge to edge; and the first chapter prints no name on its canvas, where the arcs would strike it through.
- **Whole ink.** No headline, figure or bar is cut by lines. A share is a row of ticks, a count a field of cells.
- **One statement per fact.** Scenario states its cutoff once, over the scale it is drawn on. Its labels are everyday words (score cutoff, models per item, checks per item, retries per item), and the arithmetic is written out under the plan. On a phone the results that pass and the most calls and cost a plan can take stay in view, in a strip under the bars, while the sheet is used. No number is ever cut short: `tests/e2e/pulse-compose.spec.ts` holds the largest amounts to their places at 320, 360 and 393 px.
- **The company mark** (`docs/brand/README.md`) is ember with one white-hot tile (`--hot`), never cream: cream in the chrome is the reader's place.
- A result that starts to pass the cutoff lights once in cream and settles to its own ink. A primary button is an ember pill, and it gives a little when pressed.
- Marks sink under words: `integration.js` measures the text of the chapter and takes any dot that would run beneath it out of sight.

## Type

Newsreader sets what is large: titles, chart names and numbers that stand alone, in its one weight, 400. Inter sets sentences, labels, tables and controls, quiet and regular. A title may be said in two inks, the point in `--text-strong` and the rest in `--subtle`.

- **`--font-display`:** Newsreader at its display cut (OFL, `public/fonts/`), 20 px and up. Never in a table, a control or a sentence.
- **`--font-prose`:** Inter Variable, also `--sans`, bundled with the site.
- **`--font-mono`:** `"IBM Plex Mono", "IBM Plex Mono fallback", ui-monospace, …`, for text that is code and for the old field's glyphs, never for a title, a figure or a button. Weights 400 and 700 only, which `weightAudit` enforces. The fallback face is a local monospace scaled to Plex Mono's metrics, so a cold load keeps every line height.
- **Figures** in a column use Inter's tabular numerals.
- **Sentence case.** No label, button or tab is set in capitals, in the source or by CSS.
- **Floors:** 12 px for any visible text (`--type-label`), 14 px for controls and data cells, 15 px for body text. The only exception is 8 px glyph art, which must be `[data-glyph-art][aria-hidden="true"]` and contain ramp characters only (no letters or digits). `textFloor` exempts exactly that case.

| Token | Value | Use |
|---|---|---|
| `--type-display-xl` | `clamp(56px, 10vw, 152px)`; phones `clamp(44px, 15vw, 80px)` | Story heroes |
| `--type-display-lg` | `clamp(34px, 5vw, 72px)` | `h1.page-title` |
| `--type-display-md` | `clamp(24px, 3.2vw, 44px)` | Section h2 |
| `--type-sub` | `clamp(18px, 2.1vw, 28px)` | Thesis lines |
| `--type-deck` | `clamp(15px, 1.5vw, 19px)` | Page description |
| `--type-value` | `clamp(22px, 2.8vw, 36px)` | KPI values |
| `--type-body` | 15 px | Data-tier body |
| `--type-prose` | 17 px, Inter, 68ch | `.cs-prose` |
| `--type-data` | 14 px | Table cells, inspector values, legends |
| `--type-control` | 14 px | Buttons, tabs, inputs |
| `--type-label` | 12 px | Kickers, heads, chips, axis labels |

### Plain-case regions

The specs below read these regions with `innerText`, which applies `text-transform`. The last rule in `primitives.css` therefore sets `text-transform: none` on each region and on everything inside it:

| Region | Read by |
|---|---|
| `aside.inspector` | inspector-upgrade.spec.ts:790, :808, :920 |
| `[data-testid^="frontier-observation"]` | button-contracts:321, frontier-quality:142, frontier:111, :170 |
| `[data-testid="frontier-release-dossier"] h4` | frontier-upgrade.spec.ts:155 |
| `.fl-harness-value` | frontier-upgrade.spec.ts:1132 |
| `[data-price-model]` | live-upgrade.spec.ts:185, :203, :231 |
| `.live-metric-figure` | live-upgrade.spec.ts:456 |
| `.score-bar-axis` | model-motion.spec.ts:243 |
| `.stage-key` (score-stage names) | score-stage-lifecycle.spec.ts:45 |
| `.galaxy-field-tag`, `.galaxy-camera-place`, `.galaxy-hint`, `.galaxy-hover`, `.galaxy-selected-echo` | galaxy-upgrade.spec.ts:322 |
| `.timeline-v2-month-label` | timeline-upgrade.spec.ts:745 |

## Shape

- **Round, one scale.** A control is a capsule (`--round`, 99 px), flat, with one hairline drawn as an inset shadow, so its focus ring and its hit area stay whole. A panel, a card and a field have round corners (`--panel-radius`, `--control-radius`), continuous ones where the browser knows `corner-shape: squircle`; circles and capsules say `corner-shape: round`, so they stay circles and capsules. `CompanyMark` keeps its own shape.
- **The honeycomb** is a chart's cells, all of one glass (`src/lib/crystal.ts`), and the lattice they stand on. No control, card or tag is a hexagon.
- **Panels** are a surface one step above the ground with a thin light edge (`--line`), and space. A bar that floats over the page is solid (`--glass`), with no blur behind it. A title rests clear of its line and is never crossed by it.
- **Meters** (`<LcdStrip>`, a row of ticks) show only a real ratio of two counts, lit to its exact share. They are always followed by visible words such as "36 of 81 dated". An unknown ratio draws nothing.

### Alloy

One metal, in two places, and nowhere else:

- **Numbers that stand alone** (`src/cosmic/pixelAlloy.ts`). Every digit is laid from square plates, twelve rows high, all cut from one bar: the light falls from above, turns dark at the middle and comes back below. Each plate has a lit edge and a shaded one. Orange means a number to look at, so a view has one, or one a side in a comparison. In a table, a sentence or a list a number stays type.
- **The cells of the capability map and of the evidence strata** (`src/components/AlloyPaint.tsx`: `#alloy-glass`, `#alloy-rim`): amber glass, part clear and part dense, in a thin frame.

One light passes over it, once, when it arrives or is pointed at. Nothing blurs or glows outside a plate or a cell. Under reduced motion it stands finished.

## Motion

Scroll is the clock for story surfaces and section headings. The engine is `src/cosmic/motion/scrollEngine.ts`, a U0 stub that U1 implements. New durations use the `--cs-` prefix: a block's arrival 620 ms, lock flash 420 ms, power-on 200 ms.

Everything the reader touches answers in under 300 ms with one curve, `--out` (`cubic-bezier(.23,1,.32,1)`): quick to start, slow to settle. A thing that arrives comes up a few pixels, sharp all the way; it never grows from nothing.

Every button and link gives way under the finger (`src/cosmic/press.ts`): it shrinks a little by `scale`, a flat light opens from the point that was touched, as a capsule that grows into the control's own shape (round on a row that has no corners), and fades, and it springs back once when it is let go. One listener on the document does it for all of them; a page adds nothing. Its scale is only how it is drawn: code that lays out by a control's size reads the layout (`offsetWidth`, the computed height), never `getBoundingClientRect` alone (`tests/e2e/press.spec.ts`). With reduced motion there is none of it.

**Laws:**
- Counts and numerals change in whole numbers; everything else eases.
- Flashing stays under 3 per second.
- Values never overshoot.

**The arrival.** A block opts in with `.cs-dither` (its old name). `CHOREOGRAPHY` in `src/lib/motion.ts` then gives it `data-reveal="dither"`, and it comes up 18 px into its place, once. Only where it comes from is written, so without the animation it is simply there (`tests/stencils.test.ts`).

### The ambient whitelist (no infinite animation in chrome)

Finite effects are marked `[data-ambient]`. Story backdrops settle to a still frame 8 s after the last input.

**The only infinite loops** are:
- the Observatory rotation;
- the Pulse radar;
- progress during a real load, fetch or replay (one breathing cell, for example);
- on the Agent monitor, the dots beside who is at it and the light on the newest line, while the job plays. Stopped, they stand still.

The Overview's simple page opens on its own number, written with every result in view (`numeral` in `src/story/numerals.ts`): one cell per result, in the order of their reports, and one real result named beside it. The simple pages (`src/pulse/player.ts`) draw nothing while they rest: only a picture that turns by itself goes on, and a band of light passes over the board now and then. A scene plays once, when its picture has arrived. No square grid stands behind a chart anywhere: where a picture needs depth or a sense of place, it is a honeycomb.

At rest (14 s with no input) every page is still. `sampleFrames` hides a `[data-ambient]` element only while it has a running, finite animation that started less than 14 s ago. An endless loop, an effect still playing after the window, or a script that moves the element frame by frame is never hidden, so a stillness check sees it. Under reduced motion nothing is masked at all: `reducedMotionPass` compares its screenshots unmasked, because ambient decoration must be still there too. A block parked at dither level 0 (`[data-px="0"]`) is drawn at full opacity under both reduced-motion triggers.

### Reduced motion

The net in `src/cosmic/motion.css` is declared twice:
- under `@media (prefers-reduced-motion: reduce)`;
- under `:root.motion-reduced`, the dashboard switch.

Nothing keys on `[data-motion]`, and nothing matches class substrings such as `[class*="cs-"]`, which would re-match on every class change. `readability.css` already stops every animation and transition on every element under both triggers. The cosmic net names the cosmic layers and also drops their dither masks. The defaults are the settled frame, so stopping motion hides nothing. Script motion checks `reducedMotionQuery()` from `src/lib/motion.ts`.

## Truth rules for cosmic readouts (T-1..T-7)

- **T-1.** Every trace, tape and telemetry line is built from real data, or it is glyph-only and `aria-hidden`. `SCENE_01`, `AGENT_STATE` and `T+00-07s` are forbidden.
- **T-2.** No `LIVE`. The lamp is static and the word is `SNAPSHOT`.
- **T-3.** Meters and bars show only counts or ratios of counts, always with words.
- **T-4.** Count-ups apply only to counts and start from 10. Measured values never count or roll.
- **T-5.** Words are readable from the first frame. No title, label or value ever passes through random letters.
- **T-6.** The computed `content` of `.cs-trace, .cs-tape` never matches `/LIVE|AGENT_STATE|SCENE_\d|T\+\d|LOREM|XXX/`.
- **T-7.** Every date drawn solid is confirmed. Every hollow date has the word "Unverified" in its accessible name.

## The audits (`tests/e2e/helpers/audit.ts`)

| Check | What it proves |
|---|---|
| `amberScan` (the cursor scan) | No cursor colour outside a state. Display ink clipped to text is skipped. `[data-cursor]` counts as a state |
| `chromeOnDataScan` | No ember family on `[data-series]`, `[data-ink]`, `.ev-mark`, `[data-state]` or availability words. Only `[data-single-series]` count meters are exempt, and states never are. A colour nearer to `--lock` than to every chrome stop is left to the cursor scan: LOCK may mark a selected series or a ring, and gold on data still fails |
| `cursorShape` | Every visible state carries a shape as well as a colour. A box shadow counts only when it is hard (no blur) and 2px or more: a soft drop shadow or a glow is depth, not a shape |
| `weightAudit` | Plex Mono appears only at 400 and 700 |
| `textFloor` | ≥ 12 px text; aria-hidden glyph art is exempt |

`tests/e2e/audit-helpers.spec.ts` plants a regression for each of these checks.

## Budgets

`npm run check:budgets` (`scripts/check-budgets.mjs`) reads the Vite manifest of `npm run build` and checks the following against the baseline measured at `71f1918`:
- the entry chunk and the initial JS;
- the lazy view chunks and the data files;
- the emitted CSS and the `src/cosmic` line count;
- the Plex Mono faces;
- that no `Math.random` appears under `src/cosmic`.

## Forge

The Overview hero ships the three.js ASCII forge only if it meets the U2 budgets:
- a chunk of ≤ 120 kB gz beyond `three`;
- no long task over 50 ms;
- a verified settle.

Otherwise the hero ships the 2D field.

**Outcome (U2, 22 Oct 2026; re-measured after review): the forge ships, with the 2D field as its runtime stand-in.** It meets the size and settle budgets outright. For long tasks it meets the budget on its own account: none of the forge's GL work runs on the main thread any more. The one caveat is a shared machine at two to six times its cores, where any animated canvas crosses 50 ms now and then (see *Known limit*). Measured in this repo's container (4 CPUs, Chromium with software WebGL, SwiftShader), on a clean copy:

| Budget | Measured |
|---|---|
| `cosmic-forge` gz beyond `three` | 6.1 kB: the main-thread chunk `cosmic-forge` is 3.1 kB and the worker's own code is 3.0 kB (budget 120). `three` reaches the forge only inside its worker, whose emitted file (`assets/worker-*.js`, with its own tree-shaken `three`) is 130.5 kB gz; the page's main thread never loads `three` for the forge. `cosmic-field` is 10.9 kB (budget 14). `scripts/check-budgets.mjs` measures the chunks in the manifest, so the worker file is measured by hand (U19: add it). |
| Long tasks after the backdrop is asked for (5 s) | The forge's GL work runs in a dedicated worker (`forge/worker.ts`) on an `OffscreenCanvas`: the context, `three`'s renderer, the shader compile and link, and every render and readback. That work once made 52–206 ms main-thread tasks. On the main thread the build runs as separate tasks (chunk, atlas, tables, sizing, first frame). The glyph pass is cut into slices of ≤ 2 ms a frame. Idle frames come at 15 fps (30 with a live trail, 60 while scrolling): fewer tasks for a busy machine to stretch. The field's canvas is `desynchronized`, so it does not ride the page's compositor commit: that cut the main thread's commit time from 400–600 ms to 25–33 ms per 5 s. Results are below the table. |
| Frame cost | The world renders 12 times per second of flow (3 a second at rest), in the worker. Its ~3,500 glyphs repaint into a cache in ≤ 2 ms slices, and a still world costs one `drawImage` a frame. The 2D field draws about 950 `fillRect`s, 116 alpha changes and 60 line segments a frame, and no `drawImage` outside the forge and the nebula: the low ramp glyphs and `*` `#` are rect shapes, and the horizon and the constellation group their glyphs by colour and alpha (`createGlyphBatch`). Alone, at 1440×900 under a 4× CPU throttle over 8 s: median 1.9–2.1 ms, p90 3.1–3.9 ms at machine load 8–10, and p90 3.7–4.6 ms at load 14–15 (unthrottled: median 0.4 ms, p90 0.6–0.7 ms). A fixed control frame of the same primitives, interleaved with the field at the same throttle and load, has a p90 of 2.0–3.5 ms over a median of 0.3–0.9 ms: the spread above the median is the shared machine, not the field's work. The forge's 2D stand-in: median 1.9–3.0 ms, p90 3.6–6.8 ms, the higher figures at the higher loads. The forge itself: median 3.1–3.4 ms, p90 5–7 ms. |
| Settle | Still 8 s after the last scroll or pointer input: two frames 1 s apart are byte-identical, and no frame or world render is scheduled (spec §4). |

Long-task results, all on the clean copy:
- **Dev server, two Playwright workers:** `tests/e2e/cosmic-backdrop.spec.ts`, all 17 tests, passed in every full run at machine load up to about 10 (four runs, both trees). With §7 repeated three times, 9/9 passed at loads 5–12. At loads 14–21, 2–5 of the §7 cases failed per run. A descheduled task does not repeat while a real long task in the backdrop fails every attempt, so the §7 cases (only those) retry twice; at load 20 and over they can still fail all three attempts.
- **`vite preview` build, two browsers in parallel, load about 4:** forge (8 cores) 10/10, stand-in 10/10, field 10/10. The control (a bare canvas redrawn at 15 fps) was 10/10. An earlier run at load 2–5 with the controls also clean: 12/12, 12/12, 11/12.
- **Machine load 17–25 (other runs sharing the 4 CPUs):** a bare canvas redrawn at 15 fps (the control) also shows 50–90 ms tasks in half its runs.

How it works. The main thread asks the worker for a world at each flow step. The worker renders one texel per 8×14 px character cell (about 3,500 texels for a 690×600 slot) and reads them back. It posts them over as a transferable buffer, and the main thread hands the buffer back for reuse. The main thread then draws the glyphs on the band's one visible canvas:
- brightness picks the glyph off the ramp;
- the cell's own hue picks the ink;
- ink strength follows brightness (gold never paints a box);
- a hot cell below full strength cools to gold, since part-strength white reads grey;
- the matter fades toward every edge of its slot and round the atom.

The reference composited a full-screen ASCII post shader instead. Here the post pass is CPU glyph blits from a cell-sized readback, because copying a full-size GL frame to the page cost about 200 ms a frame under SwiftShader. On phones the atom moves into the open strip under the copy (a camera view offset), and its nebula is dimmed and finer, so the atom reads first.

How the forge yields to the 2D field at run time (`CosmicBackdrop.tsx`, `forgeVeto`):
- `navigator.connection.saveData`, or `hardwareConcurrency` ≤ 4: the forge is never loaded;
- no worker, no `OffscreenCanvas` or no WebGL 2 there, or no world within 12 s: the field takes over (`data-forge-veto="webgl"`);
- the budget fails (`"budget"`), in either of two ways:
  - the median main-thread cost of the first 12 frames that showed the forge is over 16 ms;
  - the median length of its first 3 glyph passes is over 30 frames. Slicing caps each frame's cost by design, so a slow machine shows as a world that lags.

The stand-in is the same atom drawn in 2D (`field/nebula.ts`): one orbit per score dataset file and one electron per source report. Both halves read the counts from `field/atom.ts`, with the same matter rect and the same glyph ramp. The atom draws at most 24 rings and 256 electrons. `drawnAtom()` says when a count was capped, and the page must then say so in its words. The stand-in also fills the slot while the forge's worker builds, until the first glyph pass is whole.

Known limit: on a machine running far over its core count, the operating system deschedules the page's main thread mid-frame, so even short frames, and the bare-canvas control, are sometimes stretched past 50 ms. Hardware GL was not measured here. Machines with 4 cores or fewer never start the worker.

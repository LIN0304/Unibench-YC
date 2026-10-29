# Style map: the committed cosmic design language and kit (HEAD e26b58f)

Read-only discovery. Every path is relative to `/home/user/Unibench-YC` unless it says otherwise. Line numbers are at e26b58f. Counts were measured from the files today.

## 0. What I read, and the reference page

- I read all 303 lines of `docs/COSMIC.md`, every file under `src/cosmic/` (58 files, 7,739 lines), the cosmic parts of `src/midnight.css`, `src/polish.css` §1, `src/motion.css`, `src/readability.css`, `src/styles.css`, `src/design-v2.css`, `src/lib/motion.ts`, `src/lib/inks.ts` and `src/lib/flip.ts`, and the three exemplar pages (`src/components/overview/*`, `src/components/journal/*`, `src/components/monitor/*`).
- **The reference page could not be fetched.** WebFetch of https://ray-blog-theta.vercel.app/cosmic-scale failed with `getaddrinfo ENOTFOUND`, because the host is outside this session's allowed network domains. To fetch the live page, the owner has to allow `ray-blog-theta.vercel.app` in the session's network settings.
- **I read the page's source instead.** It is `LIN0304/ray-blog`, `app/cosmic-scale/`, at commit `42a3fb2`. That is the same commit every ported file in `src/cosmic` cites. I made a sparse clone into the scratchpad (outside the repo), read it as data, and ran nothing from it. Section 15 summarises it.
- `docs/COSMIC.md` and the code comments cite a judged SPEC (§2.x, §8, B1, B16, C2, C4, D-3, D-4, D-10, D-24, D-25, D-26, D-30, T-1..T-7, N4, N9). That SPEC was lost with the container. These IDs survive only as comments in the code, so a rebuilt spec should keep its numbering or map the old IDs to new ones. The IDs cited most often are: SPEC §8 (25 times), §2.5 (12), D-30 (11), D-3 (10), D-4 (8), T-3 (7), T-1 (6) and D-10 (4).

## 1. Where the layers live, and in what order they load

| Layer | File (lines) | Holds |
|---|---|---|
| Tokens | `src/cosmic/tokens.css` (206) | Colour, type, space, line and motion tokens; the legacy aliases; the metric-matched "IBM Plex Mono fallback" face (lines 24-43) |
| Base | `src/cosmic/base.css` (119) | Ground tiles on `.app-shell` (26-56), selection (60-65), `.cs-display` (76-91), forced colours (92-101), `.cs-prose` (105-112), print (114-119) |
| Primitives | `src/cosmic/primitives.css` (575) | Square corners (14-18), brackets, `cs-` type roles, frame, trace, meter, LCD, numeral, glyph art, `cs-sr`, controls, table, tip, panel, empty state, dither levels, plain-case regions (539-575, kept last) |
| Cosmic motion | `src/cosmic/motion.css` (285) | Keyframes, plus the reduced-motion net (211-285) |
| Page sheets | `src/cosmic/pages/*.css` (17 files) | `shell.css` (339) holds the kit's own CSS; `overview.css` 69, `journal.css` 25 and `monitor.css` 18 are real; the other 13 are 6-line stubs |
| Canvas inks | `src/lib/inks.ts` | `GROUND #0e0804`, `PLATE #21130a`, `LOCK #ffd08a`, `LINE_MARK #a35a22`, `MISSING #928474`, `EMBER_RAMP` [hot, flare, ember], `BACKDROP_GLYPH` [hot, gold, flare, ember], `inkRgb01()` |

**Import order** (`src/main.tsx`): `App` (line 8, which pulls in every eager component's own sheet) → `styles.css` → `charts.css` → `readability.css` → `design-v2.css` → `polish.css` → `midnight.css` → `cosmic/tokens` → `cosmic/base` → `cosmic/primitives` → `cosmic/motion` → `motion.css` → `cosmic/pages/shell, palette, overview, models, modelcard, frontier, observatory, catalog, compare, reviews, reference, report-coverage, live, monitor, journal, lineage, launches` (lines 9-50).

**Gotcha: component sheets lose ties.** A component sheet such as `overview.css`, `journal.css` or `monitor.css` is imported by an eagerly imported component. It therefore loads **before** `styles.css` and every cosmic layer, and loses to them at equal specificity. The exemplars handle this in one of three ways:
- They raise specificity. Examples: `.ov-kpi .ov-kpi-meter` at `overview.css:264-277`, with the comment "the kit's meter sheet loads after this one", and `.mission-dag .dag-node.cs-bracketed` at `monitor.css:~660`, which restates the transition that `.cs-bracketed` would otherwise replace.
- They set only `background-color` on a bracketed panel, so the bracket layers in `background-image` survive (`monitor.css:107-118`).
- They put shell-level overrides in `src/cosmic/pages/<page>.css`, which loads last.

A lazy view's own CSS (lineage, launches) arrives when the view mounts, after everything else.

**Conventions in every page sheet header:**
- A page sheet loads after every global layer.
- No `!important`. The only exceptions are the reduced-motion net and the plain-case rule, and those live in `cosmic/motion.css` and `primitives.css`.
- Each page unit owns exactly one sheet. The owners named in the stubs are: catalog U10, compare U12, frontier U8, launches U17, lineage U16, live U13, modelcard U7, models U6, observatory U9, palette U1, reference U12, report-coverage U12, reviews U11.

## 2. Tokens

### 2.1 Colour (`tokens.css:45-200`; the doc's table is at `COSMIC.md:37-122`)

| Role | Tokens |
|---|---|
| Ground and surfaces (opaque) | `--bg #0e0804`, `--surface #140b06`, `--surface-raised #1c1008`, `--surface-sunken #0a0502`, `--plate #21130a`, `--glass rgba(13,7,3,.9)`, `--scrim rgba(10,5,2,.72)` |
| Text tiers (each ≥ 4.5:1 on all five surfaces) | `--text-strong #fbf5ee` (16.7), `--text #f3e9dc` (15.1), `--muted #b8a690` (7.7), `--subtle #a08f7b` (5.8), `--missing #928474` (5.0), `--ember-text #ff8f3a` (7.95; chrome type only) |
| Chrome | `--ember #ff7a1a`, `--flare #ff8a22`, `--gold #ffb057` (**restricted** to `background-clip:text` ink and backdrop canvas glyphs), `--hot #fff6e8` |
| Cursor (LOCK) | `--lock #ffd08a`, `--lock-ink #140b06`, `--lock-soft rgba(255,208,138,.14)`, `--lock-glow` |
| Gradients | `--ink-display: linear-gradient(168deg, #fffdf9 30%, #ffdca6 62%, #ff9a45 98%)`, `--raster-glyph`, `--lcd` (3px cell, 1px gutter), `--lcd-ramp` (hot 0-4px, flare 4-16px, ember after), `--bar-fill`, `--underline-progress` |
| Lines | `--rule-hi rgba(255,122,26,.5)`, `--rule-lo rgba(255,138,34,.3)`, `--bracket` .46, `--bracket-hot` .78; `--line-mark #a35a22` is the only **informative** line ink (≥ 3.48:1) |
| Legacy aliases (112-139) | `--surface-strong/-muted/-hover`, `--line → --rule-lo`, `--line-strong → --rule-hi`, `--accent`, `--accent-dark` and `--accent-button` all → `--lock`, `--on-accent → --lock-ink`, `--accent-soft → --lock-soft`, `--positive → --hot`, `--warning` and `--negative → --text-strong`, `--map-label-bg → --plate`, `--panel-radius` and `--control-radius: 0px` |

Notes on the lower layers:
- **`styles.css:1-73`** still declares the old light `:root` tokens and a green `[data-theme="dark"]` block. The cosmic tokens win because they load later. The domain inks `--code`, `--reasoning`, `--agent`, `--knowledge`, `--vision` and `--safety` are declared only there.
- **`design-v2.css:4-17`** holds layout tokens only: `--font-body 15px`, `--font-control 14px`, `--font-metadata 12px`, `--rail-width 64px` (204px and 210px at breakpoints), `--sidebar-width 228px` and `--inspector-width 316px`.
- **`polish.css` §1 (lines 11-72) is pinned byte for byte** against 71f1918 (`tests/cosmic-tokens.test.ts:191`), because Pulse mirrors it. It holds:
  - motion durations: `--motion-ack 110ms`, `--motion-disclose 200ms`, `--motion-continuity 340ms`, `--motion-settle 560ms`, `--dur-fast 140`, `--dur-base 240`, `--dur-slow 560`;
  - eases: `--ease-out`, `--ease-spring` (overshoots, so only for marks that carry no value), `--ease-standard`, `--ease-enter`, `--ease-exit`;
  - the evidence tokens `--ev-ghost`, `--ev-spine`, `--ev-spine-strong`, `--ev-splice-gap` and `--ev-zero`;
  - the planes `--z-ground 0`, `--z-evidence 1`, `--z-claim 2`, `--z-rail 3`, `--z-sheet 40`;
  - `--focus-ring: 0 0 0 2px var(--bg), 0 0 0 4px var(--accent)`, which becomes LOCK through the alias;
  - `--page-gutter`, `--hang-lane`, `--cross*`, `--type-poster/kicker/figure/section` and `--topbar-h 62px`.

  Polish also declares `--line-mark #6a7180`; `tokens.css` overrides it to `#a35a22`.
- **`tokens.css` must never re-declare** `--motion-*`, `--ease-*`, `--ev-*`, `--z-*`, `--hang-lane` or `--focus-ring` (`tests/cosmic-tokens.test.ts:154`). New motion tokens take the `--cs-` prefix.

### 2.2 Data palettes (they keep their categorical hues)

- **14 domain inks**: the `color:` fields in `src/data/ontology.ts`, for example `#8fa3ff`, `#c69bff`, `#83b6ff`, `#62c5df`, `#75d8b0`, `#53bd7a`, `#a7cd80`, `#e88795`, …
- **Provider inks**: `providerColor()` at `src/lib/modelScores.ts:157-180` has 19 keys and 15 distinct inks. Mistral is `#f5a3c7`, Xiaomi `#6fd4d4` and Tencent `#6aa5e0`. A name with no key falls back to one of 4 hash inks.
- **6 Journal category inks**: `categoryColors` at `src/lib/journal.ts:57-64`.
- **The rules** (`tests/domain-colours.test.ts`):
  1. Every ink is ΔE ≥ 15 from ember, flare, gold, ember-text and lock, **or** ≥ 30° of hue away from each, **or** has chroma < .05.
  2. Every ink is ≥ 4.5:1 on all five surfaces.
  3. A new or retuned provider ink is ΔE ≥ 5 from its nearest provider neighbour.
  4. Anything coloured by provider also prints the provider's name or `CompanyMark`.
- **Pulse keeps its own copy** of the provider map in `public/continuum/integration.js`. Only U18 may touch it.

### 2.3 Type (`tokens.css:141-170`)

- `--font-mono` is `"IBM Plex Mono", "IBM Plex Mono fallback", ui-monospace, …`. It carries **weights 400 and 700 only**: `weightAudit` enforces this, and `main.tsx:6-7` imports only those two faces. 700 also warms up at idle in `App.tsx`.
- `--font-prose` (Inter Variable) is used only inside `.cs-prose`.
- **The scale:**

  | Token | Value |
  |---|---|
  | `--type-display-xl` | `clamp(56px,10vw,152px)`; ≤ 700px: `clamp(44px,15vw,80px)` |
  | `--type-display-lg` | `clamp(34px,5vw,72px)` |
  | `--type-display-md` | `clamp(24px,3.2vw,44px)` |
  | `--type-sub` | `clamp(18px,2.1vw,28px)` |
  | `--type-deck` | `clamp(15px,1.5vw,19px)` |
  | `--type-value` | `clamp(22px,2.8vw,36px)` |
  | `--type-body` | 15px |
  | `--type-prose` | 17px |
  | `--type-data` | 14px |
  | `--type-control` | 14px |
  | `--type-label` | 12px |
  | `--type-glyph-art` | 8px (aria-hidden ramp glyphs only) |

- **Leading:** `--lh-display .88`, `--lh-display-2 .94`, `--lh-sub 1.14`, `--lh-deck 1.32`, `--lh-body 1.6`, `--lh-prose 1.7`, `--lh-data 1.45`.
- **Tracking:** `--track-display -.02em`, `--track-data .04em`, `--track-label .06em`, `--track-caps .08em`, `--track-group .18em`.
- **Staging (D-3).** The legacy `--sans`, `--mono` and `--code-font` are still Inter at `:root` (`midnight.css:20-30`). Each restyled page points them at mono on its own root, in its page sheet:

  ```css
  .design-v2 .main-content[data-workspace="<view>"] { --sans: var(--font-mono); --mono: var(--font-mono); --code-font: var(--font-mono); font-family: var(--font-mono); }
  ```

  This is done today for `dashboard` (`pages/overview.css:11-15`), `journal` (`pages/journal.css:82-87`) and `monitor` (`pages/monitor.css:106-112`, plus `font-synthesis:none`). The `data-workspace` values are the 17 view ids in `App.tsx:172-189`: dashboard, continuum, reviews, frontier, launches, live, observatory, models, monitor, explore, lineage, ontology, releases, sources, evidence, compare and journal. The Model Card is `view === "model"`.
- **Uppercase** comes from CSS `text-transform` only. Source text and accessible names stay in sentence case.
- **Floors:** 12px for visible text, 14px for controls and data cells, 15px for body.
- **Plain-case regions.** Specs read these with `innerText`, so the last rule in `primitives.css` sets `text-transform: none !important` on each region and everything inside it (`primitives.css:517-575`). The regions are `aside.inspector`, `.comparison-view`, `[data-testid^="frontier-observation"]`, the frontier dossier `h4`, `.fl-harness-value`, `[data-price-model]`, `.live-metric-figure`, `.score-bar-axis`, `.stage-key`, five `.galaxy-*` labels and `.timeline-v2-month-label`. Any new region that a spec reads with `innerText` must be added there.

### 2.4 Space, shape and motion tokens

- **Space:** `--px 4px`; `--s-1..--s-9` = 4, 8, 12, 16, 24, 32, 48, 64, 96; `--gutter clamp(16px,4vw,56px)`; `--measure 66ch`; `--measure-prose 68ch`; `--panel-max 760px`; `--nav-height 62px`.
- **Radius is 0 everywhere** (`primitives.css:14-18`, which reaches `.design-v2 .panel/.button/.icon-button/.command-button/.status-pill/dialog`, inputs and `.cs-*`). The exceptions are true circles in charts, the 7px rail end cap and `CompanyMark`.
- **Motion:** `--cs-dither 480ms`, `--cs-decode 640ms`, `--cs-scramble 360ms`, `--cs-type-on 600ms`, `--cs-lock-flash 420ms`, `--cs-power 200ms`, `--cs-ease-cp cubic-bezier(.16,.84,.3,1)`.

## 3. The colour laws a restyle must keep

- **The LOCK rule** (`COSMIC.md:74-89`). Cream (`--lock`) **plus a shape** marks the cursor and nothing else: the current place, the current selection, the one primary action per view, focus, and the hover reticle `[data-cursor]`.
  - The allowed shapes are: `.cs-lock` bracket arms (2 × 10px), a 2px left edge (rows), a dashed 2px underline (tabs, rail; `repeating-linear-gradient(90deg, var(--lock) 0 5px, transparent 5px 11px)`), a solid cream fill with dark ink (primary, pressed, checked), a 2px focus ring, or the reticle.
  - `cursorShape` fails a state shown by colour alone. A box shadow counts as a shape only when it is hard (no blur) and at least 2px.
- **Ember, flare and hot decorate only.** They may paint rules, brackets, frame lines, kickers, display ink, the grille and raster, glows up to .28 alpha, the scrollbar, the fuse, chrome meters, the backdrop, and single-series **count** meters inside `[data-single-series]`.
  - Ember never paints a categorical series, "top" or "best", or a warning, stale, deprecated or unavailable state (`chromeOnDataScan`).
- **States are words plus a glyph:** ● ok/available, ▲ caution/overlay, ⊘ failed/retired, ◌ unlisted, ◐ deprecated, ? not checked, – not applicable. The map is `GLYPHS` at `src/lib/availability.ts:225-239`.
  - `AvailabilityTag` and `AvailabilityPill` (`src/components/availability/*`, `.cs-availability*` classes, `availability.css` 227 lines) exist, but **no page renders them yet**. That is U13's work.
- **Missing is never drawn as zero.** Missing uses the `--missing` ink, the "—" glyph, "Undated" or "Not surveyed", and a dashed under-rule. A printed 0 is a tick on the zero line (`overview.css:753` and `LatestResults.tsx:~341`).

## 4. Primitive classes (`src/cosmic/primitives.css`, plus the kit CSS in `pages/shell.css`)

| Class or attribute | Where | What it does |
|---|---|---|
| `.cs-bracketed` (+ `data-run="chip"/"inspector"/"article"/"empty"` for 12, 16, 20 and 22px arms) | primitives:30-75 | Eight 1px bracket strips, plus an optional cursor-follow spot (`--spot-x/-y/-a`), plus `--panel-skin`. All of it is in `background-image`, so a page sets only `background-color`. The registered `@property --bracket-c` glides to `--bracket-hot` on hover in 150ms |
| `.cs-lock` | primitives:78-99 | The cursor's own arms: 2px thick on a 10px run, in `--lock`. Add it only under a STATE selector |
| `.cs-label`, `.cs-kicker` | primitives:103-114 | 12px mono, uppercase, .06em. The kicker is in `--ember-text` |
| `.cs-group-head` | primitives:115-124 | Group heads: .18em tracking, ember text, a pseudo `":: "` prefix |
| `.cs-mono`, `.cs-num`, `.cs-model-name` | primitives:125-134 | The mono family; tabular numerals; slashed zero (`"zero"`) |
| `.cs-frame[data-frame]` | primitives:141-177; reworked at shell.css:134-155 | The ASCII frame line `+--[ LABEL ]---…+`, drawn as pseudo-content with empty alt text. It never wraps; a long label clips, and the closing `+` stays pinned. In shell.css it is a flex row, so the dashes run only between the label and the `+`. `--bg-under` is used only by the pre-shell variant |
| `.cs-trace[data-trace]` | primitives:179-190; shell.css:158 (`white-space:pre`) | A trace row, `VIEW[09]::CATALOG  SOURCE::…`, in subtle ink |
| `.cs-meter[data-meter]` | primitives:194-203 | An ASCII meter `[#####---]` as pseudo-content. It is always followed by visible words |
| `.cs-prompt` | primitives:205-208 | A `"> "` prefix in flare |
| `.cs-lcd` (+ `[data-zero]`) | primitives:213-228 | An LCD count bar, 12px tall, with `--fill` snapped to 4px cells, `--lcd` over `--lcd-ramp`. A zero draws a 3px tick |
| `.cs-pixel-numeral` (+ `i[data-off/ghost/scan]`) | primitives:232-254; shell.css:179-200 | An HD44780 5×7 digit grid. Lit cells are ember .78 with a hot bevel; the scan row is hot; padded zeros are ghosted; each cell arrives in Bayer order (`cs-cell-in`, 60ms steps, `--d` delay) |
| `[data-glyph-art][aria-hidden="true"]` | primitives:258-263 | 8px ramp-glyph art. It is exempt from `textFloor` **only** when aria-hidden and only when it holds no letters or digits |
| `.cs-sr` | primitives:266-276 | Visually hidden text (clip-path). `.sr-only` (`styles.css:157`) is the legacy twin |
| `.cs-button` (+ `.primary`, `:disabled` dashed) | primitives:279-312 | 40px tall (44px on coarse pointers), ember hairline on a dark well, 14px caps. The primary is a cream fill with ink in 700 |
| `.cs-tab` | primitives:313-340 | The selected tab is strong text over a dashed 2px cream underline. "Selected" means `aria-selected`, `aria-current` or `aria-pressed` |
| `.cs-input` | primitives:341-361 | A sunken well with a `--rule-hi` border and a cream caret. Focus shows `--focus-ring` plus `--lock-glow`. The font is 16px on phones |
| `.cs-table` | primitives:365-405 | A sunken head band in ember label type; rows on `--rule-lo`; `td[data-num]` right-aligned in tabular figures; hover shows raised; a selected row is `--lock-soft` with a 2px inset cream edge; `tr.cs-unavailable` is muted with a dashed `--missing` under-rule (never hidden) |
| `.cs-missing` | primitives:403 | The missing ink |
| `.cs-tip` | primitives:408-414 | A tooltip plate with a 1px ember .6 border |
| `.cs-panel`, `.cs-ops` | primitives:417-429 | A surface with rule-hi on top and rule-lo below and no sides. The ops skin is a punch-card stripe, used on KPI and shortcut modules only |
| `.cs-empty` | primitives:433-452 | A bracketed empty plate: a single grid column, `--s-6` padding, body mono |
| `[data-px="0..15"]` | primitives:458-515 | Ordered-dither mask levels. They are generated by `levelMask()` and checked byte for byte. Level 0 is opacity 0 but stays focusable; `:focus-within` drops the mask |
| `.cs-display` (+ `.cs-h2`) | base.css:76-91 | Molten display ink: mono 700, `--ink-display` clipped to the glyphs, a raster over 32px (none on `.cs-h2`), a 30px ember glow, `text-wrap: balance`. Forced colours fall back to CanvasText |
| `.cs-prose` | base.css:105-112 | Inter at 17/1.7 on a 68ch measure, no transform |
| `.cs-strain[data-cs-speed]` | shell.css:18-31 | A CRT strain band, fixed at z -1. Its opacity is `--speed`; it moves by `--vel` |
| `[data-scramble-frame]` | shell.css:36-50 | The overlay for scramble frames: the real glyphs go transparent and `::after` shows the frame |
| `.cs-ticker`, `.cs-ticker-sheen` | shell.css:53-125 | The mission ticker pill. Section 5 has the behaviour |
| `.cs-lcd-meter`, `.cs-lcd-words` | shell.css:163-178 | The meter row. `--lcd-w` defaults to 160px, rounded down to 4px. A meter without `[data-single-series]` draws in muted ink |
| `.cs-target-lock` | shell.css:201-226 | The reticle: four cream arm pairs; geometry glides 140ms on `--cs-ease-cp` |
| `.cs-section-rail` | shell.css:227-278 | Fuel cells: 20 × 5px in a row, or 7 × 34px fixed in the right gutter from 1,240px with a pseudo index number. The current cell has a 2px cream ring |
| `.cs-coverage`, `-head`, `-meta` | shell.css:279-291 | The coverage strip |
| `.cs-loading` | shell.css:292 | Muted mono |
| `.cs-dither-arrive` | shell.css:296-302 | The class `useDitherArrive` adds. It plays `cs-dither-in` |
| `.cs-display.cs-h2[data-cs-heading]::after` | shell.css:305-317 | A 4px progress underline, `width: calc(6% + var(--p,1) * 94%)` |
| `[data-count="counting"]` | shell.css:319 | A running count-up prints in flare |
| `.design-v2 .ev-axis-line`, `.ev-tick line` | shell.css:326-329 | The evidence kit's axes take `--line-mark` (`evidence.css` is mirrored into Pulse and frozen until U18) |

## 5. Kit components (`src/cosmic/index.ts` exports these)

| Export | File | Props | Renders | Used by pages today |
|---|---|---|---|---|
| `FrameLine` | FrameLine.tsx:30 | `label`, `className?`, `typeOn?` (types on once in whole glyphs; `--glyphs` = length + 8), `style?` | `span.cs-frame[data-frame][aria-hidden]`. `frameDate()` zero-pads "6 Sep 2026" to "06 Sep 2026" | Overview (11), Journal (6 in Journal.tsx, 1 in Markdown.tsx), shell header, footer, modal, toast, palette; 26 `<FrameLine` in total |
| `TraceRow` | FrameLine.tsx:60 | `parts: [key, value][]`, `className?` | `span.cs-trace[data-trace]` (parts joined `KEY::VALUE` with two spaces) | Shell header only (`App.tsx:1608`) |
| `frameDate` | FrameLine.tsx:9 | string | Zero-pads the day | Ticker, FrameLine |
| `LcdMeter` | LcdMeter.tsx:114 | `value: number\|null`, `max: number\|null`, `words: string` (required, printed), `single?` (default true, which sets `data-single-series`), `className?` | `span.cs-lcd-meter[data-count]`, containing `span.cs-lcd[aria-hidden]` (only when `lcdFill` ≠ null) and `span.cs-lcd-words` | Overview KPIs, Journal series path, Monitor footer (2) |
| `lcdFill`, `lcdCells` | LcdMeter.tsx:85, 97 | Pure helpers | null for a non-count or for value > max; whole 4px cells | Tests |
| `PixelNumeral` | PixelNumeral.tsx:18 | `value`, `minDigits=2`, `className?` | `span.cs-pixel-numeral-wrap`, containing the aria-hidden grid and a `.cs-sr` twin. More than 5 digits prints as text (`.cs-pixel-numeral-text`) | Overview KPIs only |
| `SectionRail` | SectionRail.tsx:92 | `sections: {id,label}[]`, `label="Sections"`, `className?` | `nav.cs-section-rail > ol > li > a[data-section][data-index][aria-current=location]` with a `.cs-sr` name. A click focuses the section's h1/h2/h3 (`tabindex=-1`, `preventScroll`) and scrolls it to 76px below the top | Overview (6 sections), Journal articles (2 places) |
| `TargetLock` | TargetLock.tsx:187 | `box: {x,y,width,height}\|null`, `pad=4`, `className?` | `span.cs-target-lock[data-cursor][aria-hidden]` | **Kit fixture only** |
| `TitleCursor` | TitleCursor.tsx:10 | none | `span.cs-title-cursor[data-ambient][aria-hidden]`: 3 blinks, then lit. Remount it with a key to replay | Shell h1 (`App.tsx:1605`), Journal titles |
| `Ticker` | Ticker.tsx:251 | `status`, `place`, `hidden?` | `div.cs-ticker[aria-hidden][data-status][data-place][data-p]`: `■ STATUS · [⌘K] search · PLACE · P 042%`. It is up for 4.6s after arrival and 1.6s after a scroll; it is hidden under 1,100px, while a dialog or toast is open, and while the tray holds items | Shell (`App.tsx:2462`) |
| `CoverageStrip` | CoverageStrip.tsx:161 | `label`, `count`, `total`, `words`, `window?`, `notSurveyed?: string[]`, `unverified?: number`, `className?` | `div.cs-coverage[data-count][data-single-series]`: a kicker, a meter and "36 of 81 …", then an optional meta line | **Kit fixture only** |
| `EmptyPanel` | EmptyPanel.tsx:226 | `frame`, `reason: ReactNode`, `action?: {label,onClick}`, `children?`, `role?: "status"\|"alert"`, `className?` | `div.cs-empty.cs-bracketed[data-run=empty]` containing a FrameLine, `p.cs-prompt` and an optional `.cs-button` | **Kit fixture only** |
| `LoadingPanel` | EmptyPanel.tsx:264 | `words` | The same plate with a `LOADING` frame, `.cs-spinner` and the words, `role=status` | Kit fixture only. App's Suspense fallback uses a hand-written `p.cs-loading` instead (`App.tsx:2414-2420`) |
| `useDecode(ref, title, key, {once})` | useDecode.ts:57 | `once: "session"` (data views) or `"always"` (story heroes) | Sets `data-decode-frame` for 640ms at a 48ms tick, and waits for the view transition to end first. The text node never changes. Off under reduced motion; frames are deterministic | Shell title (`App.tsx:927`), Journal titles |
| `useScramble(rootRef)` | useDecode.ts:121 | – | On hover or focus of `[data-scramble]` labels: 360ms at 36ms, via `data-scramble-frame` | Rail group heads (`App.tsx:570`), palette groups |
| `useLongWordGuard(ref, text)` | useLongWordGuard.ts:179 | – | Sets `--title-glyphs`. The heading CSS uses `font-size: min(var(--title-size), 100cqi / (var(--title-glyphs) * 0.62))` inside a size container | Shell title, Journal titles |
| `useDitherArrive(ref, key)` | useDitherArrive.ts:200 | – | Adds `.cs-dither-arrive` once, at 12% visibility. For blocks that CHOREOGRAPHY does not reveal; keep it to about a dozen per viewport | **No consumer yet** |
| `useScrollEngine`, `subscribeScroll`, `kickScroll`, `readScroll`, `ScrollSample` | motion/scrollEngine.ts | Section 11 | | Shell mounts the engine (`App.tsx:547`); `kickScroll` runs on each `placeKey` (`App.tsx:922`) |
| `useMotionFrame(cb, active)` | motion/useMotionFrame.ts | – | A per-frame callback on the engine's single requestAnimationFrame loop | CosmicBackdrop |
| `asciiMeter(count,total,slots=18)`, `meterWords`, `METER_SLOTS` | asciiMeter.ts | – | `[####----]` or null. A count above 0 always lights at least one slot; a count short of its total never lights them all | CommandPalette (10 slots), CoverageStrip |

**Not exported from `index.ts`; import these directly:**
- `CosmicBackdrop` (`src/cosmic/CosmicBackdrop.tsx`): it keeps the lazy field and forge chunks out of the entry.
- `hash01`, `hashIndex01` and `hashString01` (`hash01.ts`): these are the only noise sources allowed. `Math.random` is banned under `src/cosmic/**` and in `src/lib/lineageLayout.ts` (checked by `check-budgets` and `tests/cosmic-primitives.test.ts:209`).
- `pixelGrammar.ts`: `PX=4`, `BAYER4`, `bayerAt`, `snap`, `PIXEL_RGB`, `PIXEL_COOLING`, `pxWalk`, `numeralCells`, `DIGIT_FONT`.
- `pixelDither.ts`: `levelMask`, `revealLevel`, `revealTravel`, `SCENE_REVEAL`/`MODULE_REVEAL`/`FINALE_REVEAL`/`EXIT_REVEAL`, `TRAVEL_STEPS=128`, `wipeStripMask`, `bootCellMask`.
- `scramble.ts`: `decodeFrame`, `scrambleFrame`, `glyphFrame`, `readoutToken`, `SCRAMBLE_GLYPHS`, `DECODE_GLYPHS`.
- `pixelTrail.ts`: the pointer comet and click shards for the hero.

## 6. CosmicBackdrop (story bands only; at most one per page)

- **Props** (`CosmicBackdrop.tsx:89-111`):
  - `variant: "forge" | "field"`;
  - `layers?: ("stars"|"nebula"|"horizon"|"constellation"|"rain"|"trail")[]`;
  - `beacons?: {id}[]` (at most 12 drawn);
  - `rainTokens?: string[]` (real words);
  - `atom?: {rings, electrons}` (real counts; rings max 24, electrons max 256; `drawnAtom()` reports when a count was capped, and the page must then say so in words);
  - `height?`, `onSettle?`, `release?` (frees the canvas 600ms after it leaves view), `className?`.
- **Default layers** (`defaultLayers`, line 121):

  | Case | Layers |
  |---|---|
  | forge, live | stars, trail |
  | forge, stand-in | stars, nebula, constellation, trail |
  | field with rain | stars, rain |
  | field otherwise | stars, horizon, constellation |

- **Rules:**
  - It settles to a still frame 8s after the last input.
  - It runs at 15fps at rest, 30fps while the pointer trail is live, and 60fps while scrolling.
  - DPR is capped at 1.5.
  - It draws one still frame under reduced motion.
  - Every `[data-fx-exclude]` element in the band is a copy rect, and matter under it is capped at .12 alpha.
  - The forge is vetoed on Save-Data, on ≤ 4 cores, without WebGL2, worker or OffscreenCanvas, or when it is over budget. The veto shows in `data-forge-veto`.
- **Output:** `div.cs-backdrop[aria-hidden][data-ambient][data-cs-backdrop][data-settled]` wrapping a canvas. In dev it exposes the probe `window.__cosmicBackdrop`.
- **Consumers:**
  - the Overview hero: `variant="forge"`, `atom={rings: scoreDatasetFiles, electrons: scoreSources.length}` (`Hero.tsx:98`);
  - the Journal masthead: `variant="field"`, `rainTokens={journalRainTokens}`, `release` (`Journal.tsx:364`).
  - The comment names the Model releases intro as the third intended band, with field and beacons (one per confirmed release of the last 30 days).
- **Chunk budgets:** `cosmic-field` ≤ 14 kB gz and `cosmic-forge` ≤ 120 kB gz.

## 7. Shell chrome already in place (U1)

**Page header** (`App.tsx:1585-1620`, CSS at `midnight.css:897-1008`):
- `FrameLine.page-kicker` with `--kicker-chars`;
- `h1.page-title.cs-display[tabIndex=-1][aria-label=title]`, with `useDecode` and `useLongWordGuard` and a `TitleCursor` keyed by place;
- `p.page-description`;
- `TraceRow.page-trace` (`VIEW[nn]::<view>  SOURCE::<path>`).

The title is `clamp(34px,3.9vw,56px)` on data views and 30px on phones. Story pages raise it: the Overview sets `--title-size: var(--type-display-xl)` plus the 2px chromatic text-shadow pair and two glitch bursts (`pages/overview.css:21-69`, motion only).

**Rail** (`midnight.css:635-786`):
- mono throughout;
- group labels prefixed `:: `;
- the current item has cream arms and a dashed cream underline;
- the sliding fuel cell is ember LCD, 7 × 34px;
- badges in `[`/`]` glyphs.

**Top bar:** glass, a `--rule-hi` bottom rule, and a `.cs-nav-scan` sheen (2 passes). Its pieces are:
- the status pill: a square hot lamp that never blinks and never says LIVE;
- the command button `[ ⌘K ] SEARCH EVERYTHING`;
- the Motion switch: pressed is a cream fill.

**Buttons** (`midnight.css:262-332`):
- `.design-v2 .button` is an ember hairline with 12px brackets; hover plays a one-pass `cs-link-sweep` (740ms, steps(8)).
- `.primary` is a cream fill with arms 4px outside the box and `cs-lock-flash` on `:active`.

**Fuse:** `.scroll-progress[data-cs-fuse]` (`motion.css` §3) is a 4px LCD fuse under the top bar, clipped in whole 4px cells. It follows the scroll under reduced motion, because it is a readout.

**Other frames:**
- the footer frame line: `UniBench :: <n> records :: ontology <v> :: snapshot <date>` (`App.tsx:2442`);
- the modal frame line (`App.tsx:2504`);
- the toast frame `Notice` (`App.tsx:2624`).

**Dev kit fixture:** `?view=dashboard&csKit=1` (`App.tsx:2640-2745`) mounts every kit piece for `cosmic-kit.spec.ts`. U19 removes it.

**Lazy views:** the stubs `src/components/lineage/BenchmarkGraphView.tsx` (52 lines) and `src/components/launches/ModelReleasesView.tsx` (51) are `React.lazy` (`App.tsx:145-150`). Their Suspense fallback is `p.cs-loading[role=status]` with `.cs-spinner` and "Loading <label>". The stub empty state is a hand-written recipe: `section.panel.cs-empty.cs-bracketed[data-run=empty]`, then `span.cs-frame`, `h2.cs-prompt`, `p`, and one `.cs-button`.

## 8. The three exemplar pages: what they do, as recipes to copy

Overview is U5 (`5dbcd59`). Journal is U15 (`0968d0a`). Agent monitor is U14 (`e26b58f`).

| Recipe | Overview (`src/components/overview/*`, `overview.css` 2,085 lines) | Journal (`src/components/journal/*`, `journal.css` 3,392) | Agent monitor (`src/components/monitor/*`, `monitor.css` 2,615) |
|---|---|---|---|
| View root | `.ov { container: overview / inline-size; display:grid; gap:24px }` (css:6-15) | `.jr { container: journal / inline-size; max-width:1240px }` (css:5-14) | `.agent-monitor { container-type:inline-size; gap:12px; font-size:14px }`; local inks `--mn-edge: var(--line-mark)` and `--mn-hair: rgba(243,233,220,.16)` (css:17-38) |
| Panel or card | `.ov-card`: `--surface`, rule-hi on top, rule-lo below, no sides, radius 0, padding 22px 24px; in markup `cs-bracketed cs-dither` (css:24-38) | `.jr-card cs-bracketed`; sections are `jr-essays/jr-desk/jr-path … cs-dither` with a top margin of 56px | `.mission-command` and `.mission-flight` with `cs-bracketed`, setting only `background-color` (css:107-118); nodes are `.dag-node.cs-bracketed` on `--plate` |
| Frame line | A numbered, counted label in every card head: `04 :: CAPABILITY COVERAGE :: ${n} GROUPS`, `02 :: COLLECTION TOTALS :: ${records} RECORDS :: ${sources} REPORTS`, `EOF :: SNAPSHOT <day> :: <n> RECORDS`, `END OF OVERVIEW :: 6 SECTIONS`. Class `.ov-card-frame` (`--bg-under: var(--surface)`); `.ov-section-head .cs-frame` takes `--bg-under: var(--bg)` | `.jr-section-frame` (`02 :: ESSAYS AND FIELD NOTES`, `04 :: REPORT DESK`, `${chapter} :: ${series.title}`); masthead `UNIBENCH JOURNAL :: ${n} POSTS` with `typeOn` | **No FrameLine.** Headings carry their own frame: `h2.monitor-heading` and `.monitor-kicker.mn-frame` add pseudo `"+--[ "` and `" ]"` around the real heading text in ember (css:71-99), e.g. `+--[ DEPENDENCY MAP ]` |
| Headings | `h2.cs-display.cs-h2[data-cs-heading]` at `clamp(24px,2.3vw,32px)`, leading `--lh-display-2`; a prose deck `p` at 13px muted under it | `h2.cs-display.cs-h2[data-cs-heading]` at `--type-display-md`; deck at 15px muted, 62ch. Titles go through `JournalTitle` (Journal.tsx:83-112): the h1 holds a `span.jr-title-ink.cs-display` that decodes and is guarded; a story is `--type-display-xl` with the chromatic pair | 12px uppercase frame heads in `--ember-text`; no display ink inside the instrument |
| Kicker | `.ov-kpi-label` (12px caps, ember) | `.jr-kicker`: ember caps after a flare `"> "` (css:63-77) | `.mission-source-label` (muted caps; ember never paints inside data) |
| Numerals | `PixelNumeral` in KPI modules (6px blocks on an 8px pitch, flare bevel instead of hot, css:242-262); `.ov-head-figure` 22px/700 tabular with a 12px caps caption ("records · a count, not a ranking"); values 14px/700 tabular | `.jr-issue` `dl` counts; tabular figures opt back in on an otherwise proportional editorial page | `.flight-footer strong` 700 tabular; dollar costs are always words, never meters |
| Count meters | `LcdMeter` across each KPI module (`--lcd-w:100%`, words under it); `.ov-feed-meter[data-count][data-single-series]` per report | `LcdMeter` "n of m read" or "Series complete" in `aria-live=polite` | Two footer `LcdMeter`s: "3 of 8 complete" and "8 of 8 steps priced" (AgentMonitor.tsx:669-688; css:2065-2100, track 96px) |
| Categorical charts | `.ov-hbar` and `.ov-depth-item`: label, track, value grid; a track 12px on sunken with a 1px rule-lo inset; the bar `background-color: var(--bar)` (domain or provider ink) plus `background-image: var(--lcd)`, width `round(down, var(--share)*100%, 4px)`, opacity .92; `data-series` on the mark; a name or `CompanyMark` beside every bar (css:1160-1246) | Report covers with one mark per cell in provider ink; the release dateline's bars on a `--line-mark` zero line with `--ev-spine` gridlines (css:2542-2766) | DAG edges 1.5px `--line-mark` with 8px open arrowheads; node states neutral (queued faint, running strong, done hot, failed negative and hatched, blocked dashed) |
| Single-series count charts | "Evidence over time" columns: ember LCD cells; the newest gets a 3px hot head; the missing part is a 1px dashed `--missing` outline; a dashed `--line-mark` probe line (`steps(4)`); a readout line in words; a baseline in `--line-mark`; "Undated" columns after a dashed divider; a note "Spacing is ordinal, not to scale" (Charts.tsx:110-239; css:1298-1440) | – | Run ledger: lanes as table rows, a 1px cream cursor broken around marks, an axis as a dimension line (css:1736-1990) |
| Tooltips | `[data-tip]` pseudo bubble: plate, ember .6 border, 12px mono, `pre-line`, `ov-tip-in` 120ms `steps(3)`; `data-tip-align=start/end` (css:1248-1296). It exists only while hovered or focused | Live figure chips (`FigureChip.tsx`) | Inspector dock / sheet |
| Tables | – | The report desk as a table: a sunken head band, ember caps on an ember rule (css:1205, 1825) | `.run-ledger-log thead th`: sunken, ember caps, rule-hi (css:2024-2040) |
| Empty or unknown states | `ReportFeed`: "Retrieved · no score table" and `.ov-feed-empty-mark`; the Hero ledger line has loading and failed variants in muted ink | `.jr-empty`: `h2` with a flare `"> "` pseudo prompt, "No posts match "…"", plus one `.button` "Show all posts" (Journal.tsx:483-494; css:683-697) | `.step-route-empty` and `.routing-empty` words ("NO COMPARATIVE EVIDENCE"); a missing workload reads "Enter tokens", never 0 |
| Primary action and selection | The Overview finale's buttons are plain `.button`s; segmented controls are a LOCK fill with a sliding indicator (css:413-445) | The pressed category chip is strong text over a dashed cream underline (css:191-243) | `.mission-primary` is the cream fill (the only action to take now; Retry while a failure stands); the selected node has a 2px cream border and arms outside; the current tick is cream |
| Motion | `.cs-dither` on 6 cards and the KPI modules; rows `ov-fade-up` 420ms with `--lag = min(i,8)*30ms`; bars `ov-grow-x` (`--motion-settle`) after `--reveal-delay + 200ms + lag`; columns `ov-sweep-y` `steps(12)` within a 320ms total spread; hero banner flickers (`ov-banner-on`, steps 6); terminal lines type on (`ov-type-on`, `steps(var(--glyphs))`, 360ms apart); prompt cursor blinks 3×; title glitch 2 bursts; shortcut tilt ≤ 7° and magnet ≤ 6px on a fine pointer only (Overview.tsx:308-340); all of it gated `@media (prefers-reduced-motion: no-preference)` plus `:root:not(.motion-reduced)` | `.cs-dither` on 3 sections; grid cards `jr-enter` (opacity only); dateline bars `mo-grow-y` keyed on `.reveal-in:not([data-grown])`; FLIP on filters (`useFlip`); masthead rain settles 8s after input; title decodes `always` on the front and once per session on an article | Arrival once per plan (`.mission-dag[data-arrival]` turns "done" on a timer); lamp steps `mn-lamp-step` 420ms in 4 steps per simulated tick only; dialogs `mn-sheet-in/out`; no infinite loop; widths measured before the first paint; the README says what holds still |
| Section rail | `SectionRail` with 6 sections; `.ov` reserves 40px of end padding from 1,240px | Articles: 2 rails (beside the contents and the gutter) | – |
| Story band | `.ov-hero`: `CosmicBackdrop` forge; copy `[data-fx-exclude]`; 61-glyph FIGLET in `pre[data-glyph-art][aria-hidden]` (ramp glyphs only); the terminal's lines are real counts read from files (Hero.tsx:79-88) | `.jr-masthead[data-cs-scene]` with field rain from category names | – |

**Truth habits the exemplars follow.** Every count comes from data. Every meter carries its words. A caption says "not a ranking". The units in words match what is counted: "Benchmark records", "Model configurations", "Numeric results" and "Source reports" (Overview.tsx:132-175).

## 9. Motion primitives

**`src/lib/motion.ts`**

| Export | Line | Notes |
|---|---|---|
| `prefersReducedMotion()` | 75 | True when the system asks for less motion OR when `<html data-motion="reduced">` is set |
| `systemReducesMotion`, `readMotionSetting`, `setMotionSetting(setting)` | 40, 43, 65 | The switch is stored as `unibench-motion`. It mirrors `<html class="motion-reduced">`, and `index.html:28` sets the attribute before first paint |
| `reducedMotionQuery()` | 105 | A matchMedia-like object that follows both sources |
| `useReducedMotion()`, `useMotionSetting()` | 123, 132 | `useSyncExternalStore` |
| `motionToken(name, fallback)`, `motionMs(token, fallback)` | 151, 164 | `motionMs` returns 0 under reduced motion, for exit timers |
| `REPLAY_STEP_MS = 700` | 170 | |
| `withViewTransition(update, direction, {shared})` | 196 | Sets `<html data-vt>` for the length of the transition; a shared element takes the `page-title` name |
| `useCountUp(value, duration=900, from=0)` and `CountValue` | 249; `src/components/CountValue.tsx` | AT reads the exact value. `data-count="counting"` prints in flare. T-4: counts only, and a display numeral starts at 10 |
| `Reveal` type and `CHOREOGRAPHY` | 327, 346-381 | First match wins: `dither` (`.cs-dither`, 1 selector) > `lift` (11) > `wipe` (14) > `left` (6) > `right` (5) > `zoom` (4) > `fade` (6) > `cascade` (14) > `rise` (29). A page opts in by class name; the restyle units add their own selectors here |
| `useScrollReveal(root, key)` | 432 | Called once by the shell (`App.tsx:916`) on `<main>` with `placeKey`. Details below |
| `useScrollProgress`, `useScrollEdgeFades`, `useSlidingIndicator` | 700, 750, 817 | Progress line and receding header; horizontal scroller fades (`.strata-scroll, .provider-filter-rail, .view-tabs, .table-scroll, .edge-fade-x`); the one indicator per selection group (`.has-sliding-indicator`, `data-indicator-style="pill"/"underline"`) |

How `useScrollReveal` behaves:
- It reads every box before it writes any class.
- Blocks above the fold play at once, with a delay of `90 + min(n,10)*55` ms.
- Blocks below the fold get `.reveal-pending` and play on IntersectionObserver with `min(batch,8)*70` ms.
- A block that has played gets `data-grown` 1,200ms later.
- Focus inside a pending block shows it at once.
- Views that stay mounted while hidden return at rest.
- It skips `.frontier-lab` and `.continuum-host`.
- **It sees only what is in the DOM when the place commits.** Blocks that mount later (a lazy view after Suspense, async data) are never choreographed. That is the PIN-LAZY gap the brief names.

**Reveal timings** (`src/motion.css` §1, lines 24-135):

| Reveal | Duration | Offset |
|---|---|---|
| rise | 640ms | 18px |
| cascade | 560ms | 18px |
| lift | 720ms on `--ease-standard` (no overshoot) | 10px and .95 scale |
| left / right | 760ms | ±32px |
| zoom | 1000ms | 1.04 scale |
| wipe | 760ms | 14px plus a clip from the baseline |
| fade | 520ms | none |
| dither | 480ms in `steps(1)` through 15 masks, ending unmasked (`cosmic/motion.css:17-73`) | – |

Grow rules key on `.reveal-in:not([data-grown])`, for example `mo-grow-x` on `.mini-bar-track > span` (`motion.css:236`).

**Cosmic keyframes** (`src/cosmic/motion.css`):
- `cs-type-on`: a clip in `steps(var(--glyphs,24))`, used by `.cs-type-on`;
- `cs-lock-flash`: hot, then lock, then nothing, in 4 steps;
- `cs-power-on`: CRT scaleY, 200ms, used by the palette and dialogs (`midnight.css:533`, `:1209`);
- `cs-flicker-on`: 120ms in 3 steps;
- `cs-blink`: the title cursor, 3 blinks;
- `cs-nav-scan`: 6.5s, 2 passes;
- `cs-spinner`: `| / - \` at 480ms, **infinite** (allowed only while a real load runs).

`shell.css` adds `cs-cell-in` (numeral cells) and `cs-ticker-sheen` (4.2s, 1 pass). `midnight.css` adds `cs-link-sweep`.

**The scroll engine** (`src/cosmic/motion/scrollEngine.ts`, 311 lines). One requestAnimationFrame loop writes custom properties, and only when a quantised value changes:

| Target | Writes |
|---|---|
| `[data-cs-scene]`, `[data-cs-heading]` | `--enter` 0..1, `--p` 0..1 (the read; drives the h2 underline), `--exit` 0..1, `--vel` -1..1, `--speed` 0..1 |
| `[data-scroll-reveal]` | `--travel` in 1/128 steps |
| `[data-cs-fuse]` | `--scroll` (page progress) |
| `[data-cs-speed]` | `--vel`, `--speed` |

- `--speed` is written only on the elements that read it, never on `:root`.
- Off-screen targets (outside -0.25..1.25 viewports) get `data-idle` and are skipped.
- The loop stops 200ms after the last scroll.
- Under reduced motion every motion value is pinned to its settled frame, but the fuse and progress still follow the scroll.
- Frame subscribers (`useMotionFrame`) share the same tick.

**The ambient whitelist** (`COSMIC.md:205-221`):
- Finite chrome effects carry `[data-ambient]`: the nav scan (2 passes), the title cursor (3 blinks), the ticker sheen (1 pass), the hero glitch (2 bursts), the terminal lines and the prompt cursor.
- The only infinite loops allowed are the Observatory rotation, the Pulse radar, progress during a real load, fetch or replay, and the Agent monitor lamp while a reader-started simulation plays.
- Every page is still after 14s at rest.
- The steps law: instrument state changes move in `steps()`, flashing stays under 3 per second, and values never overshoot.

**Reduced motion has four layers:**
1. `readability.css:2206-2226`: `animation:none !important; transition:none !important` on `*`, `::before` and `::after`, under both `@media (prefers-reduced-motion: reduce)` and `:root.motion-reduced`.
2. `cosmic/motion.css:211-285`: the cosmic layers by name (`[data-ambient]`, `[data-reveal]`, `[data-px]`, `[data-cs-scene] *`, `.cs-dither`, `.cs-type-on`, `.cs-lock-flash`, `.cs-power-on`, `.cs-flicker-on`, `.cs-title-cursor`, `.cs-nav-scan`, `.cs-spinner`, `.cs-bracketed` and their pseudos) get no animation, no transition and **no mask**, and `[data-px="0"]` gets opacity 1.
3. Page CSS gates its arrivals with `@media (prefers-reduced-motion: no-preference) { :root:not(.motion-reduced) … }`. Overview does this for the glitch, banner, type-on and cursor.
4. Script checks `prefersReducedMotion()` or `reducedMotionQuery()`. `useDecode`, `useScramble`, `useDitherArrive`, `useCountUp`, `useFlip`, SectionRail scrolling, tilt, CosmicBackdrop and the scroll engine all do.

**Forbidden in motion CSS:**
- Never key on `[data-motion]` or on class substrings like `[class*="cs-"]`; style invalidation then restyles whole subtrees. Use the root class `motion-reduced`.
- Use `clip-path` and the individual transform properties, never width or height, for arrivals.

**`src/lib/flip.ts`:** `useFlip`, `planFlip`, `glideKeyframes`, `SETTLING_ROWS`, `DIRECTORY_ROWS`. This is keyed FLIP for lists that filter, sort or re-measure. Reduced motion and a first placement apply at once.

## 10. Accessibility helpers and patterns

- **Hidden twins.** Use `.cs-sr` or `.sr-only` for glyph readouts. `PixelNumeral` ships an exact twin. `CountValue` exposes the exact value. SectionRail cell names are `.cs-sr`.
- **Decoration speaks nothing.** Frames, traces, meters, the ticker, the strain band and backdrops are pseudo-content with empty alt text (`content: "…" / ""`) or `aria-hidden`, so the label must also exist as real text nearby. The Hero FIGLET is `[data-glyph-art][aria-hidden]`, and its words are in the rail brand and title.
- **Focus.** `--focus-ring` resolves to cream, a 2px ring offset by 2px. `readability.css:37-43` gives focus-visible outlines 3px at a 4px offset. The page title has `tabIndex=-1` and a 2px lock outline (`midnight.css:978`). The monitor uses `scroll-margin-top: calc(var(--topbar-h) + 8px)` so focus is never under the sticky bar.
- **Focus beats motion.** `[data-px]:focus-within` and `.cs-dither-arrive:focus-within` drop the mask. `useScrollReveal` releases pending blocks and ends fading entrances on focusin.
- **Keyboard paths.** SectionRail moves focus to the section heading. The skip link is `.skip-link`. `useScramble` triggers on focusin as well as hover.
- **Sizes.** Text is at least 12px (`textFloor`). Targets are at least 24 × 24 (`targets`). `.cs-button` is 40px tall, 44px on coarse pointers. `.cs-input` is 16px on phones.
- **Forced colours.** `base.css:92-101` makes display ink CanvasText and drops the ground; `shell.css:331-339` hides the ticker and strain and gives the rail's current place a Highlight outline.
- **Live regions.** `LoadingPanel` and the Suspense fallback use `role=status`. `EmptyPanel` takes `role`. The Journal series progress is `aria-live=polite`. The stub export notice uses `role=status`.
- **Every graph needs a list or table equivalent** (brief). The monitor has "Plan as a list" and "Attempt log". The Overview columns are `role=list` buttons with full aria-labels.

## 11. Tests that pin the style

Unit tests (vitest):

| File | Cases | Pins |
|---|---|---|
| `tests/cosmic-tokens.test.ts` | 9+ | 4.5:1 tiers; `--line-mark` ≥ 3:1; the cursor sits outside the chrome family; gold paints no box (scans **all CSS** in `src/cosmic` and `src/components`); no Pulse-shared names; the accent alias; inks.ts equals the tokens; polish §1 bytes |
| `tests/domain-colours.test.ts` | | Data ink rules 1-3 over the domains, providers and Journal categories |
| `tests/pixel-dither.test.ts` | | Level math; `[data-px]` masks byte for byte; dither keyframes 1-15 in order; masks dropped under both reduced-motion triggers |
| `tests/cosmic-primitives.test.ts` | | asciiMeter; the numeral glyph table; Bayer; hashes; no `Math.random` |
| `tests/lcd-meter.test.ts` | | lcdFill, lcdCells, longestWord |
| `tests/scramble.test.ts` | | Frame contracts |
| `tests/cosmic-field.test.ts` | | Rest rule, forge veto, atom, reading contract, determinism, trail |

E2E (Playwright):

| File | Covers |
|---|---|
| `tests/e2e/cosmic-kit.spec.ts` | 7 tests on `?csKit=1`: frame at 320px, LCD, numeral, target lock, empty state, section rail, h2 underline |
| `tests/e2e/cosmic-foundation.spec.ts` | No light theme; ground, square corners and fonts per view; the new views registered; reduced motion; focus ring |
| `tests/e2e/cosmic-shell.spec.ts` | 524 lines: decode once, ambient ends, title cursor, ticker, rail cream, header frame truth, 320px, strain and fuse under reduced motion |
| `tests/e2e/cosmic-backdrop.spec.ts` | 17 tests |
| `tests/e2e/audit-helpers.spec.ts` | Plants a regression for each audit, including cosmic 1-8 |

The audit helpers live in `tests/e2e/helpers/audit.ts`, which **must never be weakened**:
- `amberScan`: the cursor scan, ΔE ≤ 12, hue < 30°, chroma ≥ .05; display ink clipped to text is skipped; `[data-cursor]` counts as a state;
- `chromeOnDataScan`: `[data-series]`, `[data-ink]`, `.ev-mark`, `[data-state]`, `.cs-availability` and `.cs-unavailable`;
- `cursorShape`, `weightAudit` and `textFloor`;
- `contrastOf`, `overlaps`, `targets`, `focusAudit`, `reducedMotionPass` (runs under both paths) and `sampleFrames` (hides `[data-ambient]` only while a finite animation under 14s old plays).

Calls to these audits in the exemplar specs:

| Spec | Top-level `test(` calls | Audit calls |
|---|---|---|
| `overview.spec.ts` | 17 | amberScan 2, chromeOnDataScan, cursorShape, weightAudit, textFloor, contrastOf |
| `journal-upgrade.spec.ts` | 15 | amberScan 4, textFloor, reducedMotionPass 2, sampleFrames, contrastOf 3, overlaps, targets |
| `monitor-upgrade.spec.ts` | 14 | amberScan 4, chromeOnDataScan 3, cursorShape 3, weightAudit 3, textFloor 2, reducedMotionPass, sampleFrames 3, contrastOf 7, overlaps 3, focusAudit, targets |

The smoke set is `shell-navigation`, `page-header`, `readability` and `audit-helpers`.

## 12. Budgets that bind a restyle

From `scripts/check-budgets.mjs`:
- **`src/cosmic/**` CSS lines ≤ 2400.** It is measured as the sum of `split("\n").length`, and today that is **1,735**, leaving about 665 lines of headroom shared by every page unit. This is why the exemplars keep their skins in `src/components/<page>/<page>.css` and put only the mono alias in `pages/<page>.css`.
- **Every-page CSS ≤ 745.7 kB raw.** It is **745.2 kB at e26b58f** (brief), so any eager restyle has to delete about as much legacy CSS as it adds, or wait for PIN-LAZY.
- Lazy CSS: lineage ≤ 20 kB and launches ≤ 20 kB.
- Chunks: lineage ≤ 70 kB gz, launches ≤ 60 kB gz, `cosmic-field` ≤ 14 kB and `cosmic-forge` ≤ 120 kB.

## 13. Truth rules that bind the chrome (`COSMIC.md:231-239`)

- **T-1.** Every frame, trace, ticker, tape or telemetry line is built from real data, or it is glyph-only and aria-hidden.
- **T-2.** No `LIVE`: the lamp is static and the word is `SNAPSHOT`.
- **T-3.** Meters show counts and count ratios only, with words.
- **T-4.** Count-ups apply to counts only and start from 10. Measured values never count, roll or decode.
- **T-5.** Decode and scramble never change DOM text, and never run on values or on data names.
- **T-6.** Computed `content` never matches `/LIVE|AGENT_STATE|SCENE_\d|T\+\d|LOREM|XXX/`.
- **T-7.** A solid date is confirmed. A hollow date has "Unverified" in its accessible name.

## 14. Gaps and watch items for the restyle units

- **No page uses `EmptyPanel`, `CoverageStrip`, `TargetLock`, `useDitherArrive` or the `AvailabilityTag`/`AvailabilityPill` pair yet.** They are tested only on the kit fixture. They are the intended recipes for:
  - empty and unknown states (`EmptyPanel`);
  - partial coverage, as in "36 of 81 dated" (`CoverageStrip`);
  - chart and graph hover/focus (`TargetLock`);
  - late-mounted blocks (`useDitherArrive`);
  - availability states (U13).
- **There are two frame-head recipes.** One is the full-width `FrameLine`, which has a decorative label and needs a real heading beside it. The other is the monitor's inline `.monitor-heading::before/::after`, where the heading text itself is real and only the brackets are pseudo. A spec should say which to use where.
- **Possible perf hazard.** `SectionRail.tsx:38-56` reads `getBoundingClientRect()` and writes `style.setProperty("--fill")` in the same loop for each section on every engine frame. That is the read-then-write interleaving the brief's lesson flags (U8). It is cheap with 6 sections, but a page with many sections should batch the reads before the writes.
- **The light-theme rules left in component sheets are dead code.** Each page unit deletes its own. `styles.css:1-73` still holds the old light and green token blocks, which the cosmic tokens override.
- **Mono is still a per-view alias (D-3).** Until U19 moves it to `:root`, every restyled view must set it in its own `pages/<page>.css`.
- **Display headings need a size container** (`container-type: inline-size` on the title's column) for `useLongWordGuard`'s `100cqi` formula to work.

## 15. The reference: `cosmic-scale` (source read from `LIN0304/ray-blog@42a3fb2`, `app/cosmic-scale/`; the live URL was unreachable)

**Structure.** It is a single-page "profile instrument". Its parts are:
- a navigation bar;
- a fixed chapter rail on the left that doubles as a scrubber;
- an altimeter;
- a bottom mission ticker;
- an operator console with the frames `+--[ RAY_OS :: OPERATOR_TERMINAL v2.7 ]` and `ALL CHANNELS NOMINAL :: UPLINK STABLE`;
- six pinned chapters (Boot, Moon, Sol, Bodies, Void, Map), each a sticky one-viewport frame;
- a token-usage dashboard;
- a finale;
- a command palette;
- a keyboard layer and a guided tour.

**Palette** (`cosmic-scale.module.css:1-70`):
- `--ember #ff7a1a`, `--flare #ff8a22`, `--gold #ffb057`, `--cream #ffd08a`, `--ember-text #ffa14f`;
- text tiers are translucent warm whites (`rgba(255,250,243,.98)`, `.88`, `.76`);
- `--panel-line rgba(255,122,26,.5)`;
- the ground is `#0e0804` with radial glows at 84% 12% (.38) and 12% 82% (.28), plus a 135° cream wash.

What UniBench kept or changed:
- It kept `#0e0804`, ember, flare and gold.
- It kept cream `#ffd08a` but **restricted it to the cursor (LOCK)**.
- It moved kicker ink from `#ffa14f` to `#ff8f3a`, because the reference value is ΔE 11.0 from the cursor and inside the scan window.
- It made text tiers opaque.
- It cut the glows to 60%.
- It took cream and gold **out of the LCD ramp**: the reference's ramp is white-hot → cream → gold → ember, and UniBench's is hot → flare → ember.

**Type.**
- The reference speaks one voice, the system `ui-monospace` stack, at every tier. UniBench uses self-hosted IBM Plex Mono 400/700, with Inter only inside `.cs-prose`.
- The reference scale is larger: display-xl `clamp(58px,12vw,168px)`, lg `clamp(42px,7.5vw,96px)` and md `clamp(30px,4.5vw,56px)`, with mono labels down to 10px. UniBench raised its floor to 12px.
- The leading tiers are the same: .88, .94, 1.14, 1.32. So are the four tracking intents: -.02, .04, .06 and .08em.
- Display ink is the same recipe: `linear-gradient(168deg, #fffdf9 30%, #ffdca6 62%, #ff9a45 98%)` under a 2/3px raster, clipped to the text.

**Frame and ASCII devices.**
- `asciiFrameLine(label, width)` builds `+--[ LABEL ]---…+` as text.
- `asciiMeter(ratio, 18)` builds `[####----]`.
- `asciiStream()` builds traces like `prefix::WORDS::0101`.
- Corner brackets come from 8 gradient strips (`--bracket .46`, `--bracket-run 14px`), and the reference recipe has the same cursor-follow spot.
- There is a phosphor raster, a grille and a CRT scanline.
- Pixel numerals are HD44780 digits.
- Glyph art (8px) includes an ASCII atom with telemetry.

UniBench uses the same devices, but builds them as pseudo-content with empty alt text so they never speak. Its meters take real counts rather than ratios.

**Motion in the reference** (39 distinct keyframe names across its sheets):
- a scroll engine with **pinned chapters** (`--enter/--p/--exit/--vel/--speed/--pan`, teleprompter pan, chapter hand-off);
- dither reveals and exit "compile-out";
- the decode and scramble glyph effects;
- a type-on reveal, `bannerFlicker`, `navScan`, `tickerScan`, `linkSweep`, `creamFlash` and CRT `cpPowerOn`;
- `glitchSlice` (7.2s, infinite) and a blinking `liveBlink`;
- the pixel trail and shards, the target-lock reticle (`lockWalk`), and the three.js forge (atom, comets, helix, tunnel, pixel storm) through an ASCII post shader.

What UniBench dropped or capped (31 lines with `infinite` across the reference's sheets):
- the pinned chapters: data views scroll normally;
- the `LIVE` lamp and the `SCENE_01 :: … :: T+…` telemetry (T-1, T-2, T-6);
- infinite chrome loops: the glitch is 2 bursts, the nav scan 2 passes, the ticker sheen 1 pass;
- the forge moved into a worker, with CPU glyph blits instead of the full-screen post shader.

The reference's LCD grammar (3px cells, 1px gutters, a 4px grid, whole-cell `round(down, …, 4px)` lengths, hard offset shadows and never a blur) is carried over intact.

**Files ported from it, each citing `@42a3fb2`:**
- `src/cosmic/pixelGrammar.ts`, `pixelDither.ts`, `scramble.ts`, `hash01.ts`, `asciiMeter.ts`, `pixelTrail.ts`, `TargetLock.tsx`, `motion/scrollEngine.ts` and `motion/useMotionFrame.ts`;
- the flow clock in `CosmicBackdrop.tsx` (adapted from `fx/gear.ts`).

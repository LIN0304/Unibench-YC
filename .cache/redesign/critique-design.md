# Critique of SPEC.md: design and motion

Judge: design and motion lens only (is the Benchmark graph a real node graph with family links and a
timeline; are the charts the right forms; is the motion purposeful and consistent with the kit; are the
pages distinctive; can the units build in parallel). Read-only discovery at HEAD e26b58f on 28 Oct 2026.
SPEC line numbers are those of `.cache/redesign/SPEC.md` as written at 03:30 UTC. Measurements were made
by bundling the committed `src/lib/benchmarkGraph.ts` and `src/lib/lineageLayout.ts` with esbuild into the
scratchpad (`design/l0.ts`, `design/l0b.ts`) and by reading the committed JSON with Python
(`design/dated.py`). Truth findings already in `critique-truth.md` are not repeated.

What checked out (no finding): the radial "Universe" is a distinctive, on-language hero (sectors in the 14
ontology inks, warm ground, square chrome); every chapter opens with a counted `FrameLine` and a real
display h2, as in the Overview and Journal; the steps law, the one-story-band rule, `TargetLock`, `.cs-tip`,
`CoverageStrip` (U17), `LcdMeter`, both reduced-motion triggers and the 14 s stillness rule are prescribed;
filters dim and never move marks (`universeVisibility`, `lineageLayout.ts:327`); every graph and timeline
has a table or list equivalent; the FrontierMath limit is shown as words, not as invented nodes; the
owner-file lists in §5.1 do not share a single file between units.

---

## Major

### 1. Major — §3.2 chapter 01 (SPEC 541-543), A-U16-3. At the Universe level the version links cannot be seen

**Problem.** The owner's first request is "versions of one family are linked". The Universe is the page's
hero, but its 23 beads sit on an 11-unit tangent step centred on the family's own disc, so the 14 links are
short segments mostly hidden under the family point. A reader sees eight dots, not eight chains.

**Evidence.** `lineageLayout.ts:33` `BEAD_STEP = 11`; `:197-200` places beads at
`(i - (n-1)/2) * 11` along the tangent, centred on the family. Measured on the committed graph: 13 of the
23 beads lie inside their own family's disc (Terminal-Bench r = 9.6 units, beads at ±5.5 and ±16.5; τ-bench,
OSWorld and Public Benefits Bench have both beads inside). Whole chains span 11-33 units: 8-23 px at the
700 px minimum, 9-28 px at an 840 px graph. Bead targets are 11 units apart while `HIT` is 35
(`lineageLayout.ts:31`), so beads cannot be keyboard targets at L0 either. The test that pins this is
`tests/lineage-layout.test.ts:79-87` ("11 units apart"), which U16 owns.

**Change.** Add to §3.2 chapter 01: "Each multi-version family draws its chain inward, along the radius
toward the empty centre (the layout leaves radius < 170 empty, `R_MIN`), starting just outside the family
disc, one bead every `HIT` units (35; 24 px at 700 px). Beads have r = 5 units, filled/hollow per C-7;
each precedes link is a 2-unit stroke in the domain ink with an 8-unit open arrowhead. The 3 related links
are drawn as chords between family points." Measured: all 8 multi-version families sit at radius 202-251,
and inward chains at 35-unit spacing end at radius 84-203 without crossing any other family point (0
collisions for all 8). Replace the test pin with "beads `HIT` units apart, none inside a family disc, each
link ≥ 24 px long at the drawn size", and add both clauses to A-U16-3.

### 2. Major — §3.2 chapters 02 and 03 (SPEC 551-580). No view puts the linked versions on a time axis

**Problem.** The owner asked for linked versions *with a timeline*. The spec splits them: chapter 02 links
versions in number order with "each date as a mark under the rule" (geometry unstated; the lost round drew
leader lines that knotted at 320 px and dropped Terminal-Bench 4.0's label, recovered-units §2.5), and
chapter 03's timeline draws 268 dated entries with no links at all. Nowhere does a chain run along time.

**Evidence.** In every dated chain the curated number order equals date order (Terminal-Bench 2.0 Nov 2025
→ 2.1 May 2026 → 3.0 Jul 2026 → 4.0 Aug 2026; ARC-AGI 2019 → 2025 → 2026; OSWorld, τ-bench, AA Intelligence
Index and CyberSecEval 2 → 3 → 4 likewise), so beads placed at their dates and linked in number order never
cross. CyberSecEval 1 (7 Dec 2023, outside the order) lands before 2 (Apr 2024), unlinked, which shows
"Order not established for: 1" at a glance. On a linear Nov 2019 - Sep 2026 axis at 900 px the tightest
consecutive versions are 10.5 px (AA-II v4.1 → v4.1.1) and 11.2 px (Terminal-Bench 3.0 → 4.0) apart; with
a scale break after ARC-AGI 1 (2019 stub, then Oct 2023 - Sep 2026) they are 24.4 px and 26.1 px. At 600 px
with the break: 16.3 and 17.4 px.

**Change.** Rewrite chapter 02 as "Version families on the release timeline": one lane per family on a
shared date axis (a 2019 stub, a marked scale break, then Oct 2023 - Sep 2026, ticks per quarter); each
version is a bead *at its date* (month precision as a band per C-7, hollow when unverified), linked to the
next in curated number order by a `--line-mark` arc with an arrowhead; versions without a date (5 in
these families: AIME's 3 and Public Benefits Bench's 2) sit in an "Undated" gutter after the axis end, still linked in order. The
FrontierMath card follows the Terminal-Bench lane (the owner's two named examples side by side). When two
consecutive beads would be closer than 24 px at the drawn width, the lane falls back to the ladder list
(words from `versionWords()`). Delete the "under the rule, each date as a mark" and leader-line language.
Add to A-U16-4: "beads sit at their dates; links never cross; no undated version is on the axis".

### 3. Major — §3.2 chapter 01 labels, A-U16-10 `overlaps` (SPEC 673-675). The Universe's labels collide by design

**Problem.** The layout marks 145 families as labelled (every multi-version family plus the 12 largest per
sector) with no placement rule, and A-U16-10 requires no label over a label or a mark at 1440. At a 12 px
rendered floor that cannot pass; the spec leaves the builder to discover it at the checker.

**Evidence.** `lineageLayout.ts:166, :183` (`labelled`, `.slice(0, 12)`). With each label set beside its
point on the outward side at 12 px rendered: 81 label/label overlaps (103 labels involved) and 174 label/mark
overlaps on a 1,000 px graph; 118 and 217 at 840 px; 173 and 277 at 700 px (font 12, 14.3 and 17.1 units).

**Change.** Add to §3.2: "L0 labels are placed greedily at the drawn size in priority order (the 8
version families, then by records), trying outward, then the two tangent sides; a label that would touch
another label or a mark is not drawn. Every family keeps its name in its tip and accessible name. The
`labelled` flag in `lineageLayout.ts` becomes this placement, computed per width bucket in the layout's
idle slices." Add a unit test: placed labels never intersect at 700, 840 and 1,000 px.

### 4. Major — §3.2 Levels and Motion (SPEC 547-548, 590-598, 631-633, 639-645). The level changes cannot be built as written, and invite the lost keyboard race again

**Problem.** (a) "L0 → L1 the chosen sector's group scales to the board" maps an 8-80° wedge of a square
onto a rectangular board up to 4,504 units tall; no transform does that. (b) "L1 → L2 the family row FLIPs
into the dossier chain" crosses components and coordinate systems (see finding 5). (c) The graph box
"reserves its final size", but L1 boards range from 192 to 4,504 units tall and L2 from 600 to 3,090 units
wide, so the page jumps on every level change. (d) "Focus moves with the level" does not say whether focus
moves at commit or after the animation; the lost U16 failed 3/3 on exactly this path (recovered-units §2.4).

**Evidence.** `layoutDomainBoard` (`lineageLayout.ts:369`), measured: safety 91 rows → 4,504 units tall,
coding 2,464, agents 2,200. `layoutFamily` (`:459`) puts unversioned ports at `L2.left + k * 150 * 0.6`
(`:476`), so DesignArena's 31 records make an L2 3,090 units wide and LMArena 1,020.

**Change.** Replace the level-change paragraph with: "L1 is an HTML list (`ol`), one row per family, each
row holding its label, a small inline SVG chain and its counts; it renders in chunks under
`startTransition`. L1 and L2 render inside the chapter-01 frame, which keeps the Universe's size; a level
taller than the frame scrolls inside it (a focusable region), so nothing below moves. Transition: the
Universe zooms toward the chosen sector's centroid (scale 1 → 1.6, opacity 1 → 0, 200 ms,
`--ease-standard`) while the first 8 rows arrive by `min(i,8)*30ms` (total ≤ 340 ms); L1 → L2 the same with
the row's bounding box; back reverses in 200 ms. Focus moves in the same commit as the level change; key
handlers act on the new level at once and never wait for an animation. L2 ports wrap into rows of at most 6
per row." Add to A-U16-8: "a key pressed during a level transition acts on the new level".

### 5. Major — §2.4 C-11, §3.2 Motion (SPEC 632), §3.3 Motion (SPEC 840-842). `useFlip` is prescribed for SVG marks it cannot move correctly

**Problem.** The spec uses `useFlip` for the L1 → L2 row-to-chain move, for the release timeline when a
toggle changes, and implicitly for the chapter-03 "rows by kind / by domain" regroup. `useFlip` is a keyed
FLIP for HTML lists; it measures `offsetLeft/offsetTop` and writes pixel transforms. SVG elements have no
offsets, and a pixel transform on an SVG element inside a scaled `viewBox` moves it in user units, so every
glide starts from the wrong place by the view's scale factor.

**Evidence.** `src/lib/flip.ts:42` (`el: HTMLElement`), `:262-263` (`x: el.offsetLeft, y: el.offsetTop` in
the default "offset" mode). All nine consumers are HTML lists or tables (`LatestResults.tsx:143`,
`ComparisonView.tsx:441-443`, `CapabilityMap.tsx:1945`, `Journal.tsx:325`, `ReviewWorkspace.tsx:1436`,
`ProtocolWorkbench.tsx:527`, `ModelWorkspace.tsx:554`, `LiveSources.tsx:915`).

**Change.** In C-11 replace "FLIP (`useFlip`) for lists that filter or sort" with "FLIP (`useFlip`) for
HTML lists and tables that filter or sort. SVG marks move in data space: the old and new layouts are pure
(`layoutUniverse`, the timeline's own layout), so a mark that changes place tweens its `transform` in
user units from the layout delta (no DOM reads), in `steps(6)` over ≤ 340 ms; added marks fade in
`steps(3)`, removed marks fade out. A regroup that moves more than 100 marks swaps at once." Put the tween
helper in each unit's own folder.

### 6. Major — §3.2 Motion (SPEC 626-636), C-11 (SPEC 254-260). The Benchmark graph's arrivals overlap, have no schedule, and can play off screen

**Problem.** (a) Chapter 01 is a `.cs-dither` section, so its dither plays on the "Preparing the graph"
placeholder; when the SVG commits later, the Universe sweep plays a second arrival in the same place.
(b) The Universe arrival lists durations that do not fit its own 900 ms cap and gives no schedule.
(c) "Bayer batches ordered by `hashString01(id)`" is a hash order, not the kit's ordered dither. (d)
Chapters 02-04 "derive when within 1.5 viewports or at idle", but their lanes and marks sweep "on the
chapter's arrival": if content mounts after the chapter has revealed (a fast scroll, a `?family=` deep
link, a SectionRail jump) it either sweeps late or not at all, depending on timing. (e) At 1440 × 1000 the
square graph is 1,190 px tall (finding 14), so most of the sweep plays below the fold.

**Evidence.** Sector stagger 15 × 30 ms = 420 ms before the last sector starts; "precedes links draw in
chain order (`steps(6)`, 90 ms each)" is 1,260 ms for 14 links drawn one after another, 270 ms per chain if
chains run together; labels add 120 ms; the point batches have no duration. `useScrollReveal` sets
`data-grown` 1,200 ms after a block plays (`motion.ts`, shell-app §2 step 6), so a sweep keyed on
`.reveal-in:not([data-grown])` simply never runs for content that mounts later than that.

**Change.** In §3.2 Motion: "Chapter 01 is not `.cs-dither`; its frame head and deck use the normal
choreography and the graph owns its arrival. The arrival plays once, when the SVG has committed and at
least half of the graph box is in view; otherwise the graph rests. Schedule: sectors 0-360 ms (16 ms
stagger, each `steps(8)` 120 ms); family points 240-600 ms in 4 batches by the kit's `bayerAt()` of each
point's 4 px cell (`steps(1)`); links 600-780 ms, all chains together, 60 ms per link in chain order;
labels 780-900 ms (`steps(3)`)." And for chapters 02-04: "content mounts before the chapter can reveal
(derive when within 1.5 viewports; a deep link or rail jump derives first, then scrolls); content that
mounts after its chapter revealed appears at rest, never with a second arrival."

### 7. Major — §3.2 chapter 03 per-year chart (SPEC 576-579). The chart's unit answers no question, and its colours are unstated

**Problem.** "Dated entries per year" sums family, version, track and port dates, so one benchmark can count
two or three times in a year and the columns do not answer "how many benchmarks appeared each year". The
columns are stacked by three statuses, but C-15 allows ember only for single-series counts and no ink is
given for a three-series stack, so a builder will either break `chromeOnDataScan` or invent colours.

**Evidence.** Measured from `families.json`: 2024 has 62 dated entries from 56 families (6 families counted
more than once), 2025 74 from 65 (7), 2026 95 from 80 (9). Families by their first dated appearance (any
kind, before the disputed-year rule): 2018 3, 2019 5, 2020 3, 2021 4, 2022 4, 2023 17, 2024 51, 2025 59,
2026 68 (= 214).

**Change.** Replace the chart with "Benchmark families by first dated appearance, per year": one count per
family (its earliest dated family, version, track or port date), a single series in ember LCD inside
`[data-single-series]` (the Overview "Evidence over time" recipe), confirmed as filled cells, unverified
as a hollow dashed cap above, disputed first dates in the "years disagree" tally, 2026 dashed and labelled
"to the 21 Oct import", the 149 undated families as a column after a dashed divider. A unit toggle
("Families" / "Versions" / "Tracks" / "Ports") switches what is counted; kinds are never summed. Words:
"<n> families first dated in <year>".

### 8. Major — §3.3 chapter 02 timeline, A-U17-12 `targets` (SPEC 768-776, 847-849, 876-878). Marks collide and the focused mark cannot be 24 px

**Problem.** The spec handles only same-day ties. Near-day neighbours overlap far more often, and the
roving-focus mark (tabindex 0) is measured by `targets` at ≥ 24 × 24 px, which an 8 px mark is not.

**Evidence.** Default view, 308 confirmed placements over 1,330 days (1 Mar 2023 - 21 Oct 2026): on a 940 px
axis (0.71 px/day) 123 of the 276 consecutive same-lane pairs are closer than 8 px, with runs of up to 8
overlapping marks (Mistral AI), 7 (OpenAI) and 6 (Alibaba); on 640 px, 150 of 276. `targets` counts
`[tabindex]:not([tabindex='-1'])` by bounding box (`tests/e2e/helpers/audit.ts:1060-1102`).

**Change.** Add to §3.3 item 3: "Within a lane, marks closer than one mark width stack upward in up to 4
tiers; a fifth stacks as a '+n' plate (count in words in its tip). Lane height follows its deepest stack.
Each focusable mark or plate has an invisible ≥ 24 × 24 px hit rect; arrows move between hit rects, Enter on
a plate lists its models in the tip and moves focus to the first of them in the table." Add to A-U17-12:
"`targets` passes on the focused timeline mark".

### 9. Major — §3.3 chapter 03 chart (b) (SPEC 793-794). Paired bars cannot tell the two periods apart

**Problem.** "Two short bars (period, comparison period) in the provider ink" gives the two bars the same
ink and no other difference; the only other mark treatment available, hollow, already means "unverified"
(C-7, T-7). This is the chart for the owner's "same-period release-count comparison".

**Evidence.** Measured Q3 2025 vs Q3 2026 per provider (confirmed models): Alibaba 0/11, Anthropic 2/5,
DeepSeek 2/2, Google 6/9, Meta 0/7, Mistral AI 10/3, OpenAI 8/12, SpaceXAI 2/6 (max 12 per quarter).

**Change.** Replace (b) with a dumbbell per compared provider: one count axis; a small filled square for the
comparison period and a filled circle for the current period, both in the provider ink, joined by a
`--line-mark` rule; the column heads name the periods ("■ Q3 2025 · ● Q3 2026"); the signed difference in
words at the row end ("+3 vs Q3 2025"); rows sorted by the signed difference; left-out providers as rows
with a dashed `--missing` band and their words ("Not surveyed in Q3 2025"). The whole row is the button
(finding 21).

### 10. Major — §3.3 chapter 03 chart (c) "Running total" (SPEC 794-796). Fifteen step lines tangle at the bottom and hide the survey gaps

**Problem.** Fifteen running totals on one axis put most providers in a knot near zero with colliding end
labels, and the lines cannot show each provider's not-surveyed stretches without more overlap. It also
answers "who released most since 2023", which nobody asked; the owner asked for same-period comparisons.

**Evidence.** Measured end values: OpenAI 69, Mistral AI 61, Google 56, Anthropic 30, SpaceXAI 25, Meta 17,
Alibaba 13, DeepSeek 12, then Moonshot AI 7, MiniMax 6, Z.ai 5, NVIDIA 4, Tencent 2, Thinking Machines
Lab 1, Xiaomi 0: seven end labels within 7 counts of each other on a 0-69 scale.

**Change.** Replace (c) with "Releases per provider and quarter": a grid of 15 provider rows × 16 quarter
columns; each cell prints its count over an ember LCD fill scaled to the grid's maximum (one series, inside
`[data-single-series]`); not-surveyed cells hatched in `--missing` with "—", partly surveyed cells with a
dashed under-rule, Q4 2026 outlined dashed "through 21 Oct". The two periods being compared carry the LOCK
dashed underline on their column heads (the current selection). The same grid is its own table
equivalent (`table` with row and column headers). Drop `cumulative()` from the page.

### 11. Major — §3.4 item 4 Retirement axis (SPEC 973-984), A-U13-5. One mark per entry stacks up to 19 deep on one day

**Problem.** The axis draws one mark per entry, but providers retire and deprecate in batches, so many marks
share one day in one row; the reader cannot count them and the arrow keys walk through coincident targets.

**Evidence.** Exact retirement dates shared in one row: Thinking Machines Lab (Tinker) 19 on 12 Jun 2026,
SpaceXAI 8 on 15 May 2026, Anthropic 7 on 6 Nov 2024, Google 5 on 24 Sep 2025, OpenAI 5 on 23 Jul 2026.
Deprecation dates: OpenAI 14 entries on 22 Apr 2026, Anthropic 7 on 4 Sep 2024.

**Change.** Add to item 4: "Marks of one kind on one day in one row draw as one plate with the count
inside (12 px numeral, glyph ⊘ or ◐ beside it); its tip lists every model; Enter scrolls to and focuses the
first matching row of the 'Retirement dates' table, filtered to that day, with the filter stated in words."
Add to A-U13-5: "no two marks of one row share an x position".

### 12. Major — §2.2 C-7 and §2.5 (SPEC 223-227, 294-305). Four time axes are built in parallel with no shared geometry

**Problem.** U16 (chapters 02 and 03), U17 (the release timeline) and U13 (the retirement axis) each build
a date axis with filled, hollow, banded and disputed marks, in parallel and in separate folders. C-7 names
the encodings but gives no sizes, strokes, band style or axis style, so three builders will draw three
dialects of the same language. "A month band" also does not say solid or translucent; a translucent band in
a domain ink fails `contrastOf` 3:1 (the .35 dim of `#8fa3ff` composites to about 1.9:1 on `#0e0804`).

**Evidence.** SPEC 223-227 (C-7) and 294-305 (C-15) define bars and colours only; §3.2, §3.3 and §3.4 each
describe their own marks in prose. No shared chart module exists in `src/cosmic/index.ts`, and the kit is
read-only for core units (R-22).

**Change.** Add C-17 "Date marks and axes (all units, at rendered size)": confirmed day = filled circle
r 4 px; unverified day = hollow circle r 4 px, 1.5 px stroke, `--bg` fill; confirmed month = solid bar
spanning the month, 6 px tall, full ink; unverified month = the same bar outlined 1.5 px; disputed = one
10 px tick per candidate, 1.5 px, joined by a dashed 1 px `--line-mark` bracket; sourced-only existence =
dashed 1.5 px outline (2/2); not surveyed = `--missing` hatch at 4 px pitch with words; partly surveyed =
dashed `--missing` under-rule; axis = 1 px `--line-mark` baseline, 4 px ticks, 12 px `--muted` labels,
`--ev-spine` gridlines; build/import rule = 1 px dashed `--line-mark` with a 12 px label; hit rect ≥ 24 px;
`TargetLock` pad 4. Every mark carries `data-mark="<status>-<precision>"`. Add one e2e check (owned by
U19, run on each unit's commit) that the same `data-mark` value has the same computed radius, stroke width
and dash on `.lineage`, `.launches` and `.live-workspace`.

### 13. Major — §5.2 Order (SPEC 1203-1207), R-20, C-11, C-12. The three view units cannot build or test "on a clean copy of HEAD"

**Problem.** U16, U17 and U13 are told to build in parallel on HEAD, but their code and specs depend on
interfaces only PIN-LAZY creates: `revealLate`/`useRevealLate` (C-11, U17's arrival plan), the
`main[data-view-ready]` wait that R-20 makes mandatory for every spec, the `readyView` export enabling
(A-U16-11, A-U17-13), and lazy CSS caps keyed by `src/components/lineage/BenchmarkGraphView.tsx` and
`.../launches/ModelReleasesView.tsx`. On HEAD these do not exist, so the units' code does not compile and
their specs wait forever.

**Evidence.** `src/lib/motion.ts` at HEAD exports no `revealLate`; nothing at HEAD sets
`data-view-ready`; `scripts/check-budgets.mjs` keys `lazyCss` by chunk name (shell-app §5).

**Change.** In §5.2: "PIN-LAZY lands first as an interface: `motion.ts` (`revealLate`, `useRevealLate`),
`LazyView.tsx`, App's `data-view-ready` effect and `readyView`, frozen with the signatures in §3.1.6. U16,
U17 and U13 build on a clean copy of HEAD plus PIN-LAZY's verified files from their first hour, not only
for final verification." If PIN-LAZY cannot be verified first, give the three units a fixed copy of the
draft `motion.ts`/`LazyView.tsx` to build against and re-verify on the real commit.

---

## Minor

### 14. Minor — §3.2 chapter 01 graph size (SPEC 541). The square Universe is taller than the screen, and its labels sit outside the view box

At 1440 × 1000 the main column is 1,190 px wide (1440 − 202 px rail − 2 × 24 px padding,
`design-v2.css:982-987`), so a square graph is 1,190 px tall and starts about 450 px down: the reader never
sees the whole Universe at once. The sector label plates sit at x −26 to 1,030 and y −30 to 1,026 units
(`sectorsOf`, `ARC_R + 26`, `lineageLayout.ts:23, :120-121`), outside the 1,000-unit box. Change: "The graph
is square with side `min(100cqi, 100svh − var(--topbar-h) − 96px)`, never below 700 px; the view box is
−120 … 1,120 so label plates fit. At ≥ 1,200 px the chapter's deck and controls sit beside the graph." The
empty centre (radius < 84 units once chains point inward, finding 1) may hold a `PixelNumeral` readout of
the focused domain's families with its `.cs-sr` twin, as the reference's console does.

### 15. Minor — §3.2 Key and L2 (SPEC 599-601). The legend promises line types the layout never draws

The Key lists 8 line types (precedes, track of, variant of, subset of, implements, related, formerly,
member record), but `layoutFamily` draws variant-of tracks with the track-of stroke
(`lineageLayout.ts:480`), and `RELATION_STROKE` has no stroke for member records (6 strokes in all,
`:431-438`). Six dash patterns at 1.5 px are also hard to tell apart. Change: "At L2 every edge carries a
12 px word label ('track of', 'variant of', 'port', 'formerly'); the dash pattern is secondary. The Key
lists only the strokes the current level draws." Give variant-of its own stroke or the word only.

### 16. Minor — §3.2 chapters 03-04 (SPEC 569-585). Partial periods and coverage use neither kit recipe

Chapter 04's months run Jun-Sep 2026, but imported reports stop on 10 Sep, so September is a partial
period; C-15 requires a dashed outline and "through 10 Sep", which the chapter does not ask for. Chapter 03
states coverage only in a sentence while the kit's `CoverageStrip` is the partial-coverage recipe (as U17
uses it). Change: chapter 04's Sep column dashed, "through 10 Sep"; chapter 03 opens with
`CoverageStrip` "214 of 363 families have a release date" (61 with a confirmed date in the meta line).

### 17. Minor — §3.2, §3.3 (SPEC 532-602, 753-822). The two long pages have no chapter rail, and the domain chips are not a chart

The Overview (6 sections) and the Journal articles use `SectionRail`; the Benchmark graph (5 chapters) and
Model releases (5 chapters plus 03b) do not, so the redesigned pages navigate differently from the
exemplars. The owner's "categories, then benchmarks" also has no compare chart: sector angles are the only
encoding of domain size. Change: add `SectionRail` to both views (5-6 cells; reads batched before writes,
style.md §14); render the domain chips as legend bars: domain ink square, name, an 8 px LCD bar of its
family count (`.ov-hbar` recipe, `--share` = families over 91), and "45 families · 69 records", so the chips
are the filter, the legend and the compare chart at once.

### 18. Minor — §3.4 Restyle tabs (SPEC 932-933, 1029-1030). The selected tab would carry two cream underlines

`.cs-tab` draws a dashed 2 px cream underline on the selected tab (`primitives.css:327-339`), and the spec
keeps the sliding indicator, which draws a solid 2 px `--accent` (cream) bar with a 2 px radius under the
same tab (`src/motion.css:329-337`; `LiveSources.tsx:913, :1308-1309`). Two cursors, one of them the wrong
shape. Change: follow the Journal precedent (`journal.css:217-229`): once `[data-indicator=placed|ready]`,
the tabs' own `::after` is removed and the travelling indicator draws the dashed underline
(`repeating-linear-gradient(90deg, var(--lock) 0 5px, transparent 5px 11px)`, radius 0).

### 19. Minor — §3.4 item 3 Status per entry (SPEC 965-972). Provider tiles are the generic dashboard form

Tiles of five counts per provider do not show composition and look like any dashboard. A glyph row per
provider row (17 rows) with one state glyph per entry (● ◐ ⊘ ◌ ? –) in the neutral text tier, grouped by
state, followed by the counts in words, is a true unit chart of entries (each glyph = one entry), uses the
cosmic ASCII voice, and fits: the longest row is OpenAI's 67 entries (about 560 px at 14 px mono; wraps at
320). Change item 3 to that form, `aria-hidden` on the glyph run, words carrying the counts.

### 20. Minor — §3.3 item 3 (SPEC 768-773). Axis start, lane order and tallies are unstated or noisy

The axis starts at Mar 2023 (the first placement), hiding Jan-Feb 2023, which were surveyed and had no
confirmed release: a true zero the reader should see. Lane order is not given. "Per-lane tallies" as three
phrases on each of 15 lanes repeat the words 45 times, many as 0. On phones the timeline becomes a sideways
scroller showing about three months. Change: axis domain = the survey window (1 Jan 2023 - 21 Oct 2026)
with the "data ends 21 Oct" rule; lanes ordered by first confirmed placement; tallies as a 3-column numeric
block after the axis with one header row ("Sources disagree · No release date · No date"); below 600 px the
timeline sits behind a disclosure ("Show the timeline (scrolls sideways)") and the per-quarter chart and
table lead.

### 21. Minor — §3.3 Keyboard path (SPEC 849), C-15. "Bars are buttons" must say what the button is

C-15 bars have a 12 px track; a bar alone as a button fails `targets` (24 px). Columns as buttons are too
narrow at small widths: 16 quarters at 320 px are about 17 px wide, 44 months at 768 px about 16 px.
Change: "A bar's button is its whole row (label, track and value, ≥ 24 px tall), as in Overview
`Charts.tsx:71, :277`; columns are at least 24 px wide, and a chart that would go narrower scrolls inside a
focusable `.table-scroll` frame."

### 22. Minor — §3.1 P-LAZY-1, §5.3 (SPEC 409-417, 514, 735-736, 922-923). Two pairs of pins edit the same lines

P-LAZY-1 writes `firstHeading` as one line holding both views, and P-U16-3 and P-U17-4 each change one value
on that line; P-U17-4 (launches export download) and P-U13-1 (launches destination `liveTab`) both edit the
third split test, today `cosmic-foundation.spec.ts:185-206`. Units build in parallel, so the later pin's
"before" text is stale. Change P-LAZY-1: write the map one entry per line, and split the launches test into
"the Model releases export action" and "the Model releases destination action", so each later pin touches
its own lines.

### 23. Minor — §3.2 Universe below 700 px and C-12.5 (SPEC 549-550, 647, 281-282). The outline list's place in the DOM is ambiguous

"Universe → `#lg-every` + `OutlineList`" reads as both being equivalents at every width, while C-12.5
forbids duplicate desktop and phone trees. Change: "`OutlineList` renders only while the chapter's
container is below 700 px (a container-size state, switched in a transition); at ≥ 700 px `#lg-every` is the
equivalent and no outline list is in the DOM."

---

## Count by severity

- Blocker: 0
- Major: 13
- Minor: 10

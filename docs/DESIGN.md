# Midnight Pro: the UniBench design system

UniBench is an evidence workspace for exploring benchmark capabilities and comparing reported model results. **Midnight Pro** is its visual system: graphite surfaces, cool-white type, one warm amber signal, rounded panels, confident numbers and calm, purposeful motion. It replaces the earlier lime-on-black instrument style, which relied on dense monospace labels and uppercase chrome.

## Design direction

The interface should feel like a premium analytical product: clear navigation, a shared comparison scale, readable evidence and direct drilldown. Every page answers one question first and keeps the exact records one click away.

Amber identifies the current place, the current selection and the primary action. It never marks the top of a ranking or fills bulk bars. Provider colours identify model organizations. Capability colours identify ontology domains. Every view draws a domain in its one colour from the ontology, through the same light-theme mix as provider ink. No domain ink sits in amber's hue family: multimodal is green and creation is orchid. Informative hairlines use `--line-mark`; `--line-strong` is decoration. Cautions, stale and unreachable states are words (with a warning glyph where a state is stale), never amber-like ink. None of these colours implies independent validation or model quality.

The benchmark catalog and the model score collection keep separate meanings. A report mentioning a benchmark is coverage evidence; a numeric result is a score observation with its own model identity, protocol, unit, conditions and source.

## Names

One product, four surfaces, and one name for each:

| Name | What it is | Where |
| --- | --- | --- |
| **UniBench** | The product and brand, marked by three amber bars (also the favicon). | Everywhere |
| **Frontier Pulse** | The interactive story in eight chapters; the public home page. | `/` |
| **Pulse studio** | The same story inside the dashboard, continuing the reader's session. | `/dashboard?view=continuum` |
| **Dashboard** | The workspaces, opening on the Overview. | `/dashboard` |
| **Journal** | Essays, the release roundup and a digest for every imported report. | `/dashboard?view=journal` |
| **Model Card** | One identity's reported results, with every source, unit and missing value kept. | `/dashboard?view=model&model=<id>` |

Browser tabs name the page first: *Overview — UniBench*, *Journal — UniBench*, a post's title followed by *UniBench Journal*, or a model's name followed by *Model card — UniBench*.

## The signature motif: evidence cells

The recurring shape is the **evidence cell** — a small rounded square that stands for one real record. Filled cells are numeric results; hollow cells are values a report explicitly leaves missing. Report-only catalog records are hatched, never hollow; a report with no crosswalk rows is written in words from its own record ('No benchmark table on the retrieved page'), never drawn. Article covers are typographic: only real records are drawn as cells. The motif appears wherever it can stay truthful:

- The Overview's numeric-results card shows the numeric share of all score cells.
- Every report digest cover is its report: one square per score cell, rows for models, columns for evaluations, coloured by provider, drawn whole and never cropped, each cell by what the report printed; the digest itself opens on a labelled report matrix with every cell as a table.
- **Report matrix.** Every column is numbered over its cells (12px mono, staggered rows with ghost-ink extension lines when two numbers would touch), and a key under the grid names each number verbatim by capability; a pair with no cell reads "No cell" in the table. A scrolling table with a sticky column brings a focused cell wholly clear of that column and its header row.
- **Release dateline.** On phones, and wherever one ruler label gathers more than a fortnight of releases (a laptop-width lead), the dateline gains a month row, each name centred on the tick of its month's first day. A release that groups configurations lists each configuration's own count in its roundup entry.
- The release roundup's cover is its release dateline: one slot per tracked release in date order, a count bar of its imported numeric results on a count head that says "a count, not a ranking", a hollow mark for a release with nothing imported yet, the kind's own mark for a release whose imported cells hold no number, and undated releases in their own bin.
- Article covers are typographic: the category is set as a figure-size word with its 2px category rule running through it, on a tint of 9% or less, with a line saying what the post is. A cover prints a word whole or leaves it out, never clipped, and draws no cells.
- **Live figures** carry the motif into prose. A number in a Journal essay is written as a reference, not typed: `{{fig:observations}}` for a count computed from the snapshot, `{{obs:<id>}}` for one exact reported cell, `{{fig:price.<model>.<tier>.<field>}}` for an official rate. Each renders as a small chip with a cell glyph — four squares for a count, one square in the provider's colour for an observation, hollow when the report gives no number. Hovering or focusing it shows what it counts and where it comes from; selecting it opens the workspace that holds its records. An essay therefore cannot drift from the dashboard, and a unit test fails if a reference stops resolving.

## Information hierarchy

The **Overview** is the home page. It reads top to bottom:

0. **Resume strip** (only when there is something to resume): *Continue Frontier Pulse* at the chapter you left, the reports, models and posts you opened recently, and a *New since your last visit* chip when a newer report has arrived.
1. **Collection totals.** Benchmark records, model configurations, numeric results and source reports, each with a small visual and a link to its workspace.
2. **Latest results and the report feed.** The newest dated report opens on its best-covered evaluation. Chips and a full evaluation list switch the comparison; rows glide to their new rank. The feed lists every imported report, newest first, with their numeric coverage.
3. **Capability coverage and evidence over time.** Catalog records by primary capability, and score cells per report in publication order.
4. **Most-reported models and the Journal.** Reporting depth per model — explicitly not a ranking — beside the Journal's *Start here* guide, the release roundup, the newest report digest and the latest essays.
5. **Shortcuts** into the Observatory, the catalog and the agent monitor, followed by the data provenance note.

The **Observatory** holds the animated point field of all 527 catalog records and the publication strata of every acquired score cell. **Pulse studio**, **Frontier lab**, **Model scores**, **Benchmark intelligence**, **Fetch & pricing**, **Agent monitor** and the catalog views keep their own task-specific layouts inside the shared shell.

**Frontier Pulse**, the interactive story on the public home page at `/`, is Midnight Pro too: Inter, graphite surfaces, the amber accent, rounded controls and cards, sentence-case labels, and the same light/dark theme as the dashboard. The page's colour tokens even drive its background canvas (see [the Pulse integration](PULSE_REFERENCE_INTEGRATION.md)). You can open the dashboard from anywhere in the story:
- the top bar's **Open dashboard**;
- **Explore the dashboard** on the first chapter;
- a pill on every chapter that opens that chapter's evidence in the matching workspace (for example, *Open this cell in Model scores*);
- a closing **Continue in the dashboard** section.

Going the other way, the rail's *Frontier Pulse* link and the Overview's *Continue Frontier Pulse* card return to the chapter you left. Inside the dashboard, **Pulse studio** shows the same story under the dashboard's own top bar, with no second logo. Its studio bar holds a chapter stepper and the story's tools. ⌘K there is still **Search everything**, `/` finds evidence in the story, and a story dialog veils the dashboard's rail and top bar as well as the story.

Beside the story, the **chapter guide** follows the chapter being read: what it shows, how to read it, the live figures behind it, things to try in the story, the Journal essays that explain it and where it continues in the dashboard. Its *Try it in the story* actions press one of a fixed set of story controls, or open one of the story's tools, in their own chapter. The guide docks beside the story wherever the story keeps at least 761px, covers it below that, and rises as a sheet on phones. It opens by default from 1,600px and remembers the reader's choice; the studio bar's *Guide* button shows whether it is open.

## The Journal

The Journal reads like a publication, not a file listing. Its front page shows every post exactly once:

1. **The lead story** — the release roundup, regenerated from the release registry — beside two briefs: the newest report digest and the changelog.
2. **Start here**, a four-part series with a progress meter. Parts a reader has finished are ticked; the next unread part is highlighted.
3. **Essays and field notes**: essays written for the Journal and the repository's methodology documents.
4. **Inside Frontier Pulse**, a nine-part series in the story's own order: a guided tour, then one part for each of the eight chapters, from the Field to Scenario. The story's last chapter ends with the same nine parts.
5. **The report desk**: one compact row per remaining report digest, each with its cell cover.

A category filter or a search replaces the front page with a single grid of matching posts. An article opens with its key points, cites live figures in its text, and ends with its series, the workspaces it points to and three related posts. *Copy link* and *Cite* sit in the byline; print hides the reading chrome. Reading progress marks a post as read in this browser only.

## Model Cards

Every identity has its own page, the **Model Card**, at `/dashboard?view=model&model=<id>` (for example `/dashboard?view=model&model=gpt-5-6-sol`). There are 81: the 75 score identities and the 6 releases the registry lists without imported results. Adding `&mcObs=<observation id>` opens the card on one result. An unknown id shows an alert — "No model with the id … is in this snapshot. No other model was substituted." — and nothing else. The card is not a rail destination; the rail keeps *Model scores* marked while a card is open, and the top bar reads *Discover / Model scores / <name>*.

Every surface that names a model links to its card the same way: a real link, named "<Model> model card", that opens the card in place. The links are on the Overview's latest results, reporting depth and resume strip; in Model scores' dossier, evidence dialog, directory and Every score ledger; on the Frontier lab's **Model card** button; on Journal digest chips, best results and the release roundup; on Fetch & pricing rows; and in ⌘K, where a model opens its card. A modified click opens a new tab.

**The motif: a poster name over a dateline.** The model's name is set as a poster across the cover plate and crosses its bottom seam. From 10 numeric results, the count of them shares the name's baseline, at no more than 0.72 times the name's size. Below 10, and at zero, the same facts are written in words; a lone "0" is never drawn. One rule runs under both to the page edge. It becomes the model's **dateline**: one slot per report in publication order, each a stack of cells (filled for a number, hollow for not reported, dashed for plotted without a number, slashed for not applicable), with undated reports in their own bin. Dates closer than 56px share one label, such as *2–3 Sep 2026*, so labels never overprint. The merge follows the dateline's width: on GPT-5.6 Sol's card, 10 Sep has its own label only where the dateline is about 776px wide or more; below that the three dates read *2–10 Sep 2026*. A dateline narrower than 520px names its ticks by report number, such as *[3–6]*, and lists the dates beneath. The same slots return under **Sources** as a staircase of report ticks.

The card reads top to bottom:

1. **Cover.** Provider plate, role, release date as verified, recorded or not established, the name, the count, the dateline, a one-paragraph deck, *Open in Model scores*, *Download CSV*, the names reports used for this model, and the configurations released together (each with its own count).
2. **At a glance.** Up to five equal figures, chosen by comparison size: in each capability, the result its report compares with the most other models. Not the best five.
3. **Results by capability.** One band per capability in ontology order, rows grouped by report, never ordered by value. Eight rows show per band; *Show all* expands in place. A *Chart | Table* switch gives the same rows as a table.
4. **Where the evidence comes from.** A real table of reports by capability. A report row filters the chapters to that report.
5. **Family.** Recorded relations only (base checkpoint, snapshot, preview, harness configuration, pricing reference, lifecycle alias), under the caption "Scores never transfer along these lines." From 1,180px of card width the right-hand column of nodes stands in the rail lane, and its edges cross the diagram's right frame rule to reach them. Narrower, the diagram stays in the flow column, and where its columns cannot fit it becomes a list. Each node is a link to that identity's own card, with its own count.
6. **Price.** Official rates as published, in their own currency. A harness configuration says "Not a separate API SKU" and links to its reference identity without borrowing a single digit of its rate.
7. **Scope notes**, when a benchmark review applies, then the caveat, the numbered sources and a pager: *Previous* and *Next in* the same provider.

A card's density follows its numeric results: *instrument* (13 or more), *compact* (4–12), *specimen* (1–3, every result shown as its cohort chart), *plotted* (cells but no numbers), *registered* (priced, but in no report) and *registry only*. Sections a density has nothing for are left out, never shown empty.

Selecting a row or figure grows it in place into its cohort chart on the same scale and opens the **inspector**: the value as reported, the evaluation, the report and the conditions, set as four offset planes, then the whole cohort with competition ranks. It sits in a sticky rail when the card is at least 1,180px wide, in a side sheet below that and in a bottom sheet on phones. Escape closes it and returns focus to the row.

## Navigation and composition

The labelled rail groups destinations into Discover, Research, Operations and Learn, and links back to Frontier Pulse. Below 1,100px it becomes a focus-trapped drawer. Only the benchmark catalog adds its ontology sidebar. The top bar shows where you are (for example *Discover / Overview*), the snapshot status, the theme switch and **Search everything** (⌘K): one command palette over workspaces, Pulse chapters, reports, models, journal posts and all 527 benchmarks, with recents. `/` still jumps straight to the catalog search; inside Pulse studio it finds evidence in the story.

Each workspace change and each journal post is a browser history entry, so Back returns to where the reader came from. Views cross-fade with the View Transitions API where supported, and the page returns to the top.

The Overview lays out with container queries, so its bento responds to its own width whatever state the rail is in.

## Scores and comparison semantics

A performance chart compares observations from one source report and one evaluation protocol. It never combines different units or manufactures an overall model index. Rows follow the evaluation's declared higher-is-better or lower-is-better direction, and the chart says which.

Percentage charts use a 0–100 scale, expanding only if an imported value exceeds it. Other units keep their reported scale from zero. Signed values use a visible zero baseline. The number beside each bar is the reported display value; missing cells are listed as *Not reported* and never drawn as zero.

Most-reported models counts published numeric results per model. It measures reporting depth, not performance, and says so in its subtitle.

Ranks are competition ranks inside one report and one evaluation: one plus the number of models strictly better, so a tie shares its place and is marked "=" (*=1 of 9*). Ranks are never combined across reports, and there are no win counts or average percentiles.

Missing values keep their kind in words and glyph: *Not reported*, *Plotted without a number* and *Not applicable*. A fourth kind, *Absent from its recorded table*, is counted only where the report's table grid was recorded; elsewhere absences are not inferred.

## Breaking the frame

Benchmark displays may break their frame, but only in two ways, plus one continuous structure. Nothing else crosses a frame. The rules draw on the Taste motion playbook; the choices are this product's own.

**A. Claim hang (typography).** Words that name a claim hang outside its frame: the card's poster name crosses the cover seam, chapter kickers cross their band's top seam, unit and direction glyphs ("% ↑", "USD ↓") and currency codes hang in a lane left of the row, report numbers `[n]` outdent, the next-identity link runs into the page gutter, and evaluation kickers overhang the Compare and Latest results panels. Guardrails: values, bars, data ticks and controls never hang. The block below reserves the space a hanging line needs, so the name is never clipped. A hung glyph is real text of 12px or more, is part of its row's accessible name and also says its direction in words.

**B. Measurement joints (scales).** A scale is printed outside its frame as a dimension line, with ticks and "unit · higher is better", and its extension lines pierce the frame to become the spine the rows hang from. Plot frames are open on the right, so the value sits on the open edge. A source stub (a hairline to `[n] date`) pierces into the note lane for the focused or selected row only. A selected row grows into its cohort chart on the same scale. Directory evidence strips ride the tile's bottom border. In the Frontier lab, one axis crosses the seam between A and B only when a delta is computed; otherwise it breaks with "≈" and "Not comparable". Family edges cross into the rail lane to sibling nodes. Guardrails: nice ticks only; one stub at a time; a promotion never changes the scale; and no line may imply a comparison the data does not support.

**C. One continuous structure.** The cover's rule becomes the model's dateline and bleeds to the page edge; the same slots return at Sources.

The dashboard's other workspaces use the same families and nothing new: count numerals that pierce a figure's top rule (the catalog map, the evidence status field, the coverage scope); plate names over a table rule (compared records, the review dossier, the Frontier dateline, the Journal lead, short mission goals); the map's selection plate over the frame's bottom seam; label lanes outside the Observatory field; count heads that say "a count, not a ranking" and always contain their data; the map's selection edges to a record's other capabilities; the release datelines of the Journal and of Report coverage; the timeline's replay dateline; the monitor's run ledger; and the strata's single Undated label. Crossings are `--cross`, `--cross-figure` and `--cross-label`; display sizes are the four `--type-*` tokens.

Every break obeys three laws:

1. **Crop only what carries no information.** Only band tints may be cut by the clip edge.
2. **Overlap only ground** — fills, rules and padding — never a mark, value, label or control.
3. **One comparison per mark,** against an exact cohort: the same report and the same evaluation.

The browser tests hold the card to the second law directly: every visible text on the card is hit-tested at its centre, at phone and desktop widths, and must not be covered.

### The joint grammar

Consecutive rows join by their **scale key** (the scale's kind and domain, the unit and the direction) and their report:

- **Continuous:** same scale and same report. The spine runs straight through.
- **Splice:** same scale, different report. The spine stops for a 6px gap marked with the next report's number, because two reports' numbers are not directly comparable.
- **Break:** a different scale, a row with no scale, or the first row. The spine ends, and a compact scale head is printed above the row.

A chapter's first row joins the previous chapter's last row by the same rule, so a spine can run truthfully through a band seam. Joints are computed in `src/lib/cohort.ts` and unit-tested.

## Colour

| Token                | Dark      | Light     | Purpose                              |
| -------------------- | --------- | --------- | ------------------------------------ |
| `--bg`               | `#0b0d12` | `#f4f5f8` | Application canvas                   |
| `--surface`          | `#12151c` | `#ffffff` | Cards and panels                     |
| `--surface-muted`    | `#0e1016` | `#eef0f4` | Rail, sunken areas, fields           |
| `--text`             | `#e6e8ee` | `#1c2029` | Primary text                         |
| `--muted`            | `#a0a6b3` | `#555c6b` | Supporting text                      |
| `--subtle`           | `#858c9a` | `#646b7a` | Metadata                             |
| `--line`             | `#222632` | `#e1e4ea` | Borders and rules                    |
| `--accent`           | `#ffa24c` | `#ad5000` | Current place, current selection, primary action, focus |
| `--accent-dark`      | `#ffb46b` | `#9a4800` | Accent text                          |
| `--positive`         | `#5fd4a0` | `#16794a` | Live and healthy states              |

Every text token meets WCAG AA (4.5:1) on every surface it is used on, and the light-theme accent keeps at least 3:1 for thin graphics such as matrix outlines. Selection is always carried by text, borders or position as well as colour. The observatory point field, the 3D galaxy and journal covers keep a dark field in both themes because their data colours need it.

## Typography

Inter Variable sets everything from headings to labels, with tabular figures so numbers align in tables and charts, and the `cv05` and `cv08` alternates so *l* and *I* stay distinct in model names. IBM Plex Mono is reserved for code, file paths and commands. Both fonts are bundled locally.

The scale uses 15px body text, a 14px floor for controls and a 12px floor for any visible text. Page titles run from 38px to 46px with tight tracking; Overview numbers from 30px to 42px; journal prose is 17px at a 1.75 line height with a measure of about 76 characters.

## Shape and depth

Cards and panels use a 16px radius, controls 10px and chips a full pill. Surfaces separate by one-pixel borders and a soft shadow rather than heavy fills. Hover strengthens a card's hairline border. Cards in the catalog views, the Journal, the Frontier lab, Benchmark intelligence and Fetch & pricing do not lift; neither does the Model Card. The Model Card is flatter still: hairline frames, square band edges, no drop shadows and no hover lifts. Its inspector's planes separate by a 12px offset, not by shadow.

## Motion

Motion explains a change. Only one thing in the workspaces turns by itself: the Observatory's atlas, until the reader points at it, focuses it or pauses it. Progress indicators run only while a fetch is running. The status dot in the top bar is still. Frontier Pulse keeps its own few loops (its opening field's slow glow, the scroll cue's nudge, the release radar's sweep and, while a simulation runs, the workflow's stage in hand); they stop with reduced motion and with the story's own motion setting.

| Moment                      | Treatment                                                               |
| --------------------------- | ----------------------------------------------------------------------- |
| Changing workspace          | The page travels the way the rail runs: moving further down lifts the old page away and raises the new one 16px from below, returning reverses it, and the page title wipes in. One amber indicator glides down the rail to the new workspace. The view transition is the page's only arrival; nothing blurs or re-spaces its letters |
| Scrolling to a section      | Each kind of block arrives once, in its own way: metric cards lift, section headings wipe up, paired columns slide in from their own side, charts and figures fade in, card grids cascade and panels rise. Charts start drawing only when revealed |
| Scrolling a page            | A 2px line under the top bar tracks the page, and the page header recedes as the page moves on |
| Headline numbers            | Count up once when first visible                                        |
| Switching an evaluation     | Bars resize in place and rows glide to their new rank (FLIP)            |
| Bars, columns and meters    | Grow together from their baseline, once, when their block arrives; a bar whose value changes glides on the standard ease |
| Diagrams                    | Diagrams arrive whole, in one fade. A connector draws only to show a relationship the reader selected: a record's other capabilities on the map, or a mission step's lineage. The agent plan draws once per plan and never redraws when a step changes state |
| Replaying reports           | Strata and the timeline step one report at a time, every 700ms (a busy page slows the timeline's replay rather than skipping a report date); the timeline's flag names the newest report date in the window; with a model in Compare's tray, a replay lends the newest report in the window whose drawn benchmark gives that model a number; for a reader who is at the timeline (from a press, a key, a click or a touch in it until they scroll or act anywhere else; a finger dragging one of its handles stays at it, and the handle takes focus as a mouse press gives it), a replay step, a handle (by key, pointer or finger) or a stepper leaves the timeline where it is, within a pixel: the browser's scroll anchoring holds it (the timeline takes back the browser's whole-pixel rounding once it adds up to a pixel, also across Play and Pause), or, at the very top of a page or in a browser without scroll anchoring, the timeline scrolls the page by exactly what the change moved it, before the frame is painted; while a replay plays for that reader, Compare's block keeps the tallest height it has had since Play, or since the reader came back to the timeline, so a shorter report leaves ground under it; that ground is the replay's alone: all of it goes in the commit in which the replay stops (Pause, its end, any other stop), the timeline held as above, and in the first commit after the reader leaves (a pick in Compare's select, its metric or mode, the replay's next step) or at a press in Compare's block, with nothing held; no page scrolls above its top, so near the top of a page a change that makes Compare shorter by more than the page has scrolled (a handle or a stepper, or a stop that brings back a Compare shorter than it was at Play, or when the reader came back) moves the timeline up by the rest; it never undoes a scroll the reader makes, whatever makes it (wheel, keys, touch, the scrollbar, find in page, an assistive technology or a script), and lets the reader go at it; the one exception no page can see: a smooth scroll a script started a frame or two before a change that moves the timeline has not moved the page yet, so the browser's anchoring carries it on by that change, or, where the timeline scrolls the page itself, that scroll stops it; merged report-date labels join separate dates with a dot (12–13·20–21) and keep the dash for runs of consecutive dates; with Reduce motion only the steppers remain |
| A record on a phone or tablet | A selection made by tapping opens the record as a side sheet on tablets and a bottom sheet on phones; closing it keeps the selection |
| Reading an article          | A progress bar tracks the article; the contents highlight the section |
| Hovering a live figure      | Its evidence card rises 4px into place; touch devices open the target directly |
| Pulse studio's chapter guide | Notes arrive from the side the reader is moving towards; figures count up over drawn meters; an action confirms with a check |
| Frontier Pulse's release radar | A sweep circles the newest releases every eight seconds and each one pings as it passes; the beam turns the short way to the release named, and a new selection locks on with a ring |
| Frontier Pulse's release rail | One highlight slides to the selected release instead of jumping between rows |
| Frontier Pulse's chapters | An amber edge reads each chapter in once when it arrives, and its figure resolves in that order; a new selection locks on with a ring; a redraw of the same evidence stays still; re-sorted rows glide; scenario figures roll to new values |
| Opening a Model Card        | A clicked model name flies into the card's title; one card to the next is a sideways step in which the configuration switcher stays put and the rest crossfades |
| Arriving on a Model Card    | The name wipes in, the count of numeric results counts up once from 10, chapter kickers wipe, and each chapter's bars grow together from their baseline as the chapter arrives |
| Selecting a result on a card | The previous promotion retires, the row grows into its cohort chart, then the peer labels fade in; the source stub draws; the rail crossfades or the sheet slides in |
| Dialogs, drawer and toasts  | Short opacity and translation entrances                                 |
| Exits                       | Everything that leaves finishes on a timer, so with Reduce motion it is simply gone |

Timing follows what a motion means, using the Taste motion playbook's layers (the values are this product's choices, not measurements of any reference): `--motion-ack` 110ms acknowledges an input, `--motion-disclose` 200ms reveals something local, `--motion-continuity` 340ms keeps a larger change trackable, and `--motion-settle` 560ms settles decoration. `--ease-standard` never overshoots and is used for anything that moves a value or a selection; the overshooting `--ease-spring` is kept for marks that carry no value, since a bar or meter that overshoots shows a value that never existed. Other durations sit between 140ms and 1,000ms on a shared `cubic-bezier(0.22, 1, 0.36, 1)` ease. Arrival motion uses clip paths and the individual `translate` and `scale` properties, never width or height, so layout sizes stay true while it plays. Blocks holding a slider only fade in and wait in place, so a handle never moves under the pointer. `prefers-reduced-motion` removes transitions, animations, view transitions and count-ups; nothing is marked to wait, and content is never hidden waiting for an animation that will not run. The top bar's **Reduce motion** switch does exactly the same for this browser: it is stored locally, applies before the first frame (`<html data-motion="reduced">`), releases anything still waiting when switched mid-page, and stops script-driven motion (canvases, 3D stages, replays) through the same `reducedMotionQuery()` the components use instead of reading the media query directly. It can only reduce motion: when the system already asks for less, the switch shows as pressed and cannot be turned off.

Count-ups are decoration: the moving figure is hidden from assistive technology, which reads the exact value, and a figure that changes later travels from the number on screen instead of restarting at zero. Measured values — scores, prices, percentages — never count, roll or overshoot.

## Responsive behaviour

The design is checked from 320px to 1,920px without page-level horizontal scrolling.

- **Wide (≥1,000px Overview width):** results sit beside the report feed, which scrolls within the results card's height; charts and reading rows share their rows.
- **Medium:** rows stack; the report feed shows six reports with a *Show all* control instead of a nested scroll area.
- **Model Cards:** the inspector rail appears from 1,180px of card width, a side sheet takes its place to 700px, and a bottom sheet below that. On phones, bands after the first start as disclosures, and on any dateline narrower than 520px the labels become report numbers with the dates listed below.
- **Phones (320–700px):** KPI cards stay two across, result rows put the bar beneath the model name, journal teasers become compact rows, and the top bar shortens to the current page name, then to the brand alone on the narrowest screens. Tables scroll inside their own frames.

## Accessibility

Controls have meaningful names and a visible amber focus ring. Charts are built from buttons with complete accessible names, so every bar can be reached and read by keyboard and screen reader; tooltips only repeat what the name already says and exist only while hovered or focused. Journal articles use real headings, a labelled table of contents and focus management when jumping to a section or opening a post.

On a Model Card, rows and figures are buttons whose names carry the value, unit, direction, rank and report; Enter or Space selects one and Escape returns to it. There are no single-key shortcuts. Every diagram has a table or list equivalent, and a missing value is always written in words.

Accessibility, overflow, keyboard behaviour and rendering are verified in the browser test suite against the running application. A CSS rule existing is not proof that the behaviour passed.

## Implementation map

```text
src/
  App.tsx                         Pulse/product routing, grouped rail, history, palette, views
  design-v2.css                   Midnight Pro tokens (dark and light) and the shell layout
  polish.css                      Motion tokens, interaction states and view transitions
  midnight.css                    Type, rail, top bar, controls and panels
  motion.css                      Scroll choreography, chart and diagram motion, scroll-linked motion (loaded last)
  components/
    CommandPalette.tsx            ⌘K search over workspaces, chapters, reports, models, posts, benchmarks
    overview/                     Overview: resume strip, KPIs, latest results, feed, charts, journal
    journal/                      Journal front page, reader, live figure chips, roundup, digests, covers
    observatory/                  Point field, publication strata and their styles
    home/                         Frontier Pulse host frame, branded intro and Pulse studio's chapter guide
    modelcard/                    Model Card: cover, headline figures, results by capability, inspector, dateline, coverage map, family, rate card, scope notes, endmatter; ModelCardLink
    evidence/                     Shared evidence primitives: scale heads, scale tracks, cohort charts, evidence marks, unit glyphs, rank marks
    frontier/ live/ reviews/      Frontier lab, Fetch & pricing, Benchmark intelligence
    models/ monitor/ galaxy/      Task-specific workspaces
  lib/
    cohort.ts                     Cell states, competition ranks, scales, nice ticks and the joint grammar
    modelCard.ts / modelCardData.ts  Card routes and the card model built from the snapshot; names and counts for links
    modelCardLayout.ts            Dateline and family layouts
    identityName.ts               Splits a model name into its base and configuration, losslessly
    overview.ts                   Report summaries, rankings, coverage and model depth
    journal.ts                    Journal posts: essays, repository documents, the release roundup and digests
    journalFigures.ts             Live figures and official rates computed from the snapshot
    frontMatter.ts                Strict front matter for essays
    markdown.ts                   Dependency-free Markdown reader (no HTML)
    motion.ts                     Motion preference (system + Reduce motion switch), directional view transitions, count-up, scroll choreography and progress, FLIP, sliding indicators, edge fades
    pulse.ts / resume.ts          Pulse chapters and the reader's saved place; local resume memory
    pulseGuide.ts                 The chapter guide's notes, figures, actions, reading and workspaces
public/continuum/
  integration.css / .js           Pulse in Midnight Pro (tokens, fonts, chrome, deep links, motion)
  fonts/                          Inter (OFL), served locally for Frontier Pulse
content/journal/                  Journal essays: Markdown with front matter and live figures
```

## References and evidence boundaries

Bloomberg Terminal and Palantir references informed the functional organization: persistent navigation, visible source context, exact values and deliberate drilldown. The interface does not claim to reproduce either product. Design references supply no numeric evidence; score evidence comes from the imported primary reports documented in [Where the scores come from](SCORE_SOURCES.md) and [the frontier score ledger](FRONTIER_SCORE_SOURCES.md).

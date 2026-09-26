# Midnight Pro: the UniBench design system

UniBench is an evidence workspace for exploring benchmark capabilities and comparing reported model results. **Midnight Pro** is its visual system: graphite surfaces, cool-white type, one warm amber signal, rounded panels, confident numbers and calm, purposeful motion. It replaces the earlier lime-on-black instrument style, which relied on dense monospace labels and uppercase chrome.

## Design direction

The interface should feel like a premium analytical product: clear navigation, a shared comparison scale, readable evidence and direct drilldown. Every page answers one question first and keeps the exact records one click away.

Amber identifies the current place, the primary action and the top of a ranking. Provider colours identify model organizations. Capability colours identify ontology domains. None of these colours implies independent validation or model quality.

The benchmark catalog and the model score collection keep separate meanings. A report mentioning a benchmark is coverage evidence; a numeric result is a score observation with its own model identity, protocol, unit, conditions and source.

## The signature motif: evidence cells

The recurring shape is the **evidence cell** — a small rounded square that stands for one real record. Filled cells are numeric results; hollow cells are values a report explicitly leaves missing. The motif appears wherever it can stay truthful:

- The Overview's numeric-results card shows the numeric share of all score cells.
- Every report digest cover is its report: one square per score cell, rows for models, columns for evaluations, coloured by provider.
- Article covers use a seeded field of cells in their category colour. They are decorative and hidden from assistive technology.

## Information hierarchy

The **Overview** is the home page. It reads top to bottom:

0. **Resume strip** (only when there is something to resume): *Continue Frontier Pulse* at the chapter you left, the reports, models and posts you opened recently, and a *New since your last visit* chip when a newer report has arrived.
1. **Collection totals.** Benchmark records, model configurations, numeric results and source reports, each with a small visual and a link to its workspace.
2. **Latest results and the report feed.** The newest dated report opens on its best-covered evaluation. Chips and a full evaluation list switch the comparison; rows glide to their new rank. The feed lists every imported report, newest first, with their numeric coverage.
3. **Capability coverage and evidence over time.** Catalog records by primary capability, and score cells per report in publication order.
4. **Most-reported models and the Journal.** Reporting depth per model — explicitly not a ranking — and the latest methodology notes and digests.
5. **Shortcuts** into the Observatory, the catalog and the agent monitor, followed by the data provenance note.

The **Observatory** holds the animated point field of all 527 catalog records and the publication strata of every acquired score cell. **Continuum studio**, **Frontier lab**, **Model scores**, **Benchmark intelligence**, **Fetch & pricing**, **Agent monitor** and the catalog views keep their own task-specific layouts inside the shared shell.

**Frontier Pulse**, the public home page at `/` and the site's journal, is Midnight Pro too: Inter, graphite surfaces, the amber accent, rounded controls and cards, sentence-case labels, and the same light/dark theme as the dashboard. The page's colour tokens even drive its background canvas (see [the Pulse integration](PULSE_REFERENCE_INTEGRATION.md)). You can open the dashboard from anywhere in the story:
- the top bar's **Open dashboard**;
- **Explore the dashboard** on the first chapter;
- a pill on every chapter that opens that chapter's evidence in the matching workspace (for example, *Open this cell in Model scores*);
- a closing **Continue in the dashboard** section.

Going the other way, the rail's *Frontier Pulse* link and the Overview's *Continue Frontier Pulse* card return to the chapter you left. Inside the dashboard, **Continuum studio** shows the same journal under the dashboard's own top bar, with no second logo.

## Navigation and composition

The labelled rail groups destinations into Discover, Research, Operations and Learn, and links back to Frontier Pulse. Below 1,100px it becomes a focus-trapped drawer. Only the benchmark catalog adds its ontology sidebar. The top bar shows where you are (for example *Discover / Overview*), the snapshot status, the theme switch and **Search everything** (⌘K): one command palette over workspaces, Pulse chapters, reports, models, journal posts and all 527 benchmarks, with recents. `/` still jumps straight to the catalog search.

Each workspace change and each journal post is a browser history entry, so Back returns to where the reader came from. Views cross-fade with the View Transitions API where supported, and the page returns to the top.

The Overview lays out with container queries, so its bento responds to its own width whatever state the rail is in.

## Scores and comparison semantics

A performance chart compares observations from one source report and one evaluation protocol. It never combines different units or manufactures an overall model index. Rows follow the evaluation's declared higher-is-better or lower-is-better direction, and the chart says which.

Percentage charts use a 0–100 scale, expanding only if an imported value exceeds it. Other units keep their reported scale from zero. Signed values use a visible zero baseline. The number beside each bar is the reported display value; missing cells are listed as *Not reported* and never drawn as zero.

Most-reported models counts published numeric results per model. It measures reporting depth, not performance, and says so in its subtitle.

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
| `--accent`           | `#ffa24c` | `#ad5000` | Current place, primary action, focus |
| `--accent-dark`      | `#ffb46b` | `#9a4800` | Accent text                          |
| `--positive`         | `#5fd4a0` | `#16794a` | Live and healthy states              |

Every text token meets WCAG AA (4.5:1) on every surface it is used on, and the light-theme accent keeps at least 3:1 for thin graphics such as matrix outlines. Selection is always carried by text, borders or position as well as colour. The observatory point field, the 3D galaxy and journal covers keep a dark field in both themes because their data colours need it.

## Typography

Inter Variable sets everything from headings to labels, with tabular figures so numbers align in tables and charts, and the `cv05` and `cv08` alternates so *l* and *I* stay distinct in model names. IBM Plex Mono is reserved for code, file paths and commands. Both fonts are bundled locally.

The scale uses 15px body text, a 14px floor for controls and a 12px floor for any visible text. Page titles run from 38px to 46px with tight tracking; Overview numbers from 30px to 42px; journal prose is 17px at a 1.75 line height with a measure of about 76 characters.

## Shape and depth

Cards and panels use a 16px radius, controls 10px and chips a full pill. Surfaces separate by one-pixel borders and a soft shadow rather than heavy fills. Hover lifts cards by two or three pixels and warms their border towards amber.

## Motion

Motion explains a change; nothing loops for decoration apart from the small status pulse.

| Moment                      | Treatment                                                               |
| --------------------------- | ----------------------------------------------------------------------- |
| Changing workspace          | Cross-fade view transition; header and sections cascade in              |
| Scrolling to a section      | Sections fade up once; their charts start drawing only when revealed    |
| Headline numbers            | Count up once when first visible                                        |
| Switching an evaluation     | Bars resize in place and rows glide to their new rank (FLIP)            |
| Bars, columns and meters    | Grow from their baseline with a short stagger                           |
| Reading an article          | A progress bar tracks the article; the contents highlight the section   |
| Dialogs, drawer and toasts  | Short opacity and translation entrances                                 |

Durations sit between 140ms and 900ms on a shared `cubic-bezier(0.22, 1, 0.36, 1)` ease. `prefers-reduced-motion` removes transitions, animations, view transitions and count-ups; content is never hidden waiting for an animation that will not run.

## Responsive behaviour

The design is checked from 320px to 1,920px without page-level horizontal scrolling.

- **Wide (≥1,000px Overview width):** results sit beside the report feed, which scrolls within the results card's height; charts and reading rows share their rows.
- **Medium:** rows stack; the report feed shows six reports with a *Show all* control instead of a nested scroll area.
- **Phones (320–700px):** KPI cards stay two across, result rows put the bar beneath the model name, journal teasers become compact rows, and the top bar shortens to the current page name, then to the brand alone on the narrowest screens. Tables scroll inside their own frames.

## Accessibility

Controls have meaningful names and a visible amber focus ring. Charts are built from buttons with complete accessible names, so every bar can be reached and read by keyboard and screen reader; tooltips only repeat what the name already says and exist only while hovered or focused. Journal articles use real headings, a labelled table of contents and focus management when jumping to a section or opening a post.

Accessibility, overflow, keyboard behaviour and rendering are verified in the browser test suite against the running application. A CSS rule existing is not proof that the behaviour passed.

## Implementation map

```text
src/
  App.tsx                         Pulse/product routing, grouped rail, history, palette, views
  design-v2.css                   Midnight Pro tokens (dark and light) and the shell layout
  polish.css                      Motion tokens, interaction states, reveal and view transitions
  midnight.css                    Type, rail, top bar, controls and panels (loaded last)
  components/
    CommandPalette.tsx            ⌘K search over workspaces, chapters, reports, models, posts, benchmarks
    overview/                     Overview: resume strip, KPIs, latest results, feed, charts, journal
    journal/                      Journal index, article reader, report digests, covers, Markdown
    observatory/                  Point field, publication strata and their styles
    home/                         Frontier Pulse host frame and branded intro
    frontier/ live/ reviews/      Frontier lab, Fetch & pricing, Benchmark intelligence
    models/ monitor/ galaxy/      Task-specific workspaces
  lib/
    overview.ts                   Report summaries, rankings, coverage and model depth
    journal.ts                    Journal posts from repository documents and report digests
    markdown.ts                   Dependency-free Markdown reader (no HTML)
    motion.ts                     View transitions, count-up, scroll reveal, FLIP, edge fades
    pulse.ts / resume.ts          Pulse chapters and the reader's saved place; local resume memory
public/continuum/
  integration.css / .js           Pulse in Midnight Pro (tokens, fonts, chrome, deep links, motion)
  fonts/                          Inter (OFL), served locally for the journal page
```

## References and evidence boundaries

Bloomberg Terminal and Palantir references informed the functional organization: persistent navigation, visible source context, exact values and deliberate drilldown. The interface does not claim to reproduce either product. Design references supply no numeric evidence; score evidence comes from the imported primary reports documented in [Where the scores come from](SCORE_SOURCES.md) and [the frontier score ledger](FRONTIER_SCORE_SOURCES.md).

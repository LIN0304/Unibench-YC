# Midnight Pro: the UniBench design system

UniBench is an evidence workspace for exploring benchmark capabilities and comparing reported model results. **Midnight Pro** is its visual system: graphite surfaces, cool-white type, one warm amber signal, rounded panels, confident numbers and calm, purposeful motion. It replaces the earlier lime-on-black instrument style, which relied on dense monospace labels and uppercase chrome.

## Design direction

The interface should feel like a premium analytical product: clear navigation, a shared comparison scale, readable evidence and direct drilldown. Every page answers one question first and keeps the exact records one click away.

Amber identifies the current place, the primary action and the top of a ranking. Provider colours identify model organizations. Capability colours identify ontology domains. None of these colours implies independent validation or model quality.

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

Browser tabs name the page first: *Overview — UniBench*, *Journal — UniBench*, or a post's title followed by *UniBench Journal*.

## The signature motif: evidence cells

The recurring shape is the **evidence cell** — a small rounded square that stands for one real record. Filled cells are numeric results; hollow cells are values a report explicitly leaves missing. The motif appears wherever it can stay truthful:

- The Overview's numeric-results card shows the numeric share of all score cells.
- Every report digest cover is its report: one square per score cell, rows for models, columns for evaluations, coloured by provider.
- The release roundup's cover is the release registry: one column per tracked release, growing with its imported numeric results; a hollow square marks a release with none yet.
- Article covers use a seeded field of cells in their category colour. They are decorative and hidden from assistive technology.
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

## Navigation and composition

The labelled rail groups destinations into Discover, Research, Operations and Learn, and links back to Frontier Pulse. Below 1,100px it becomes a focus-trapped drawer. Only the benchmark catalog adds its ontology sidebar. The top bar shows where you are (for example *Discover / Overview*), the snapshot status, the theme switch and **Search everything** (⌘K): one command palette over workspaces, Pulse chapters, reports, models, journal posts and all 527 benchmarks, with recents. `/` still jumps straight to the catalog search; inside Pulse studio it finds evidence in the story.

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

Motion explains a change. Few things loop: the small status pulse and, on Frontier Pulse's opening field, a slow glow, the scroll cue's nudge and the release radar's sweep; the workflow's stage in hand also beats while a simulation runs. All of them stop with reduced motion and with the story's own motion setting.

| Moment                      | Treatment                                                               |
| --------------------------- | ----------------------------------------------------------------------- |
| Changing workspace          | Cross-fade view transition; header and sections cascade in              |
| Scrolling to a section      | Each kind of block arrives once, in its own way: metric cards lift, section headings wipe up, paired columns slide in from their own side, charts and figures come into focus, card grids cascade and panels rise. Charts start drawing only when revealed |
| Scrolling a page            | A 2px line under the top bar tracks the page, and the page header recedes as the page moves on |
| Headline numbers            | Count up once when first visible                                        |
| Switching an evaluation     | Bars resize in place and rows glide to their new rank (FLIP)            |
| Bars, columns and meters    | Grow from their baseline with a short stagger; bars glide when their values change |
| Diagrams                    | Protocol and ontology steps arrive in sequence with their connectors; agent-plan edges draw and queued nodes pop in |
| Reading an article          | A progress bar tracks the article; the contents highlight the section; list items step in |
| Hovering a live figure      | Its evidence card rises 4px into place; touch devices open the target directly |
| Pulse studio's chapter guide | Notes arrive from the side the reader is moving towards; figures count up over drawn meters; an action confirms with a check |
| Frontier Pulse's release radar | A sweep circles the newest releases every eight seconds and each one pings as it passes; the beam turns the short way to the release named, and a new selection locks on with a ring |
| Frontier Pulse's release rail | One highlight slides to the selected release instead of jumping between rows |
| Frontier Pulse's chapters | An amber edge reads each chapter in once when it arrives, and its figure resolves in that order; a new selection locks on with a ring; a redraw of the same evidence stays still; re-sorted rows glide; scenario figures roll to new values |
| Dialogs, drawer and toasts  | Short opacity and translation entrances                                 |

Durations sit between 140ms and 1,000ms on a shared `cubic-bezier(0.22, 1, 0.36, 1)` ease. Arrival motion uses clip paths and the individual `translate` and `scale` properties, never width or height, so layout sizes stay true while it plays. Blocks holding a slider only fade in and wait in place, so a handle never moves under the pointer. `prefers-reduced-motion` removes transitions, animations, view transitions and count-ups; nothing is marked to wait, and content is never hidden waiting for an animation that will not run.

## Responsive behaviour

The design is checked from 320px to 1,920px without page-level horizontal scrolling.

- **Wide (≥1,000px Overview width):** results sit beside the report feed, which scrolls within the results card's height; charts and reading rows share their rows.
- **Medium:** rows stack; the report feed shows six reports with a *Show all* control instead of a nested scroll area.
- **Phones (320–700px):** KPI cards stay two across, result rows put the bar beneath the model name, journal teasers become compact rows, and the top bar shortens to the current page name, then to the brand alone on the narrowest screens. Tables scroll inside their own frames.

## Accessibility

Controls have meaningful names and a visible amber focus ring. A control's name starts with, or contains, the words it shows, so a speech-input user can say what they see; extra context follows those words, and a key hint such as *⌘ K* is announced with `aria-keyshortcuts` rather than read as part of the name. Charts are built from buttons with complete accessible names, so every bar can be reached and read by keyboard and screen reader; tooltips only repeat what the name already says and exist only while hovered or focused. Journal articles use real headings, a labelled table of contents and focus management when jumping to a section or opening a post.

Accessibility, overflow, keyboard behaviour and rendering are verified in the browser test suite against the running application. A CSS rule existing is not proof that the behaviour passed.

## Implementation map

The home page and the dashboard are separate bundles. `main.tsx` mounts one page: `/` loads Frontier Pulse and React only, while `/dashboard` and any `?view=` workspace load the dashboard. Each workspace's own code is a bundle too (`lib/workspaces.ts`): the dashboard renders once the first view's code is here, and the rest loads while the browser is idle after the page has loaded, unless the reader asked to save data. A view switches only once its code is here, so it still renders whole; if the code cannot load, a notice says so and the current view stays. Every dashboard stylesheet still loads up front from `dashboard.tsx`, in cascade order, and the build stops if any other module imports one. A small script that the build writes into `index.html` starts the chosen page's downloads, with the first view's code, while the HTML is parsed, so neither page waits a round trip for `main.tsx` to decide. A deploy that replaces the bundles makes an open page reload once to pick up the new page bundle; the 3D stages inside views keep their own fallbacks when their bundle fails to load.

```text
src/
  main.tsx                        Entry: fonts, then mounts the home page or the dashboard
  site-home.tsx / site-home.css   Frontier Pulse at `/`: the host frame and the document base it needs
  dashboard.tsx                   The dashboard: App, the first view's code and every style layer, in cascade order
  App.tsx                         Grouped rail, history, palette and every workspace view
  tokens.css                      Midnight Pro colour, type and motion tokens (dark and light), shared by both pages
  brand-glyph.css                 The three-bar UniBench mark and its rise on load
  page-transition.css             Cross-document view transitions between the home page and the dashboard
  design-v2.css                   Shell layout on top of the tokens
  polish.css                      Interaction states, scrollbars and in-page view transitions
  midnight.css                    Type, rail, top bar, controls, panels and the catalog table
  motion.css                      Scroll choreography, chart and diagram motion, scroll-linked motion (loaded last)
  components/
    CommandPalette.tsx            ⌘K search over workspaces, chapters, reports, models, posts, benchmarks
    overview/                     Overview: resume strip, KPIs, latest results, feed, charts, journal
    journal/                      Journal front page, reader, live figure chips, roundup, digests, covers
    observatory/                  Point field, publication strata and their styles
    home/                         Frontier Pulse host frame, branded intro and Pulse studio's chapter guide
    frontier/ live/ reviews/      Frontier lab, Fetch & pricing, Benchmark intelligence
    models/ monitor/ galaxy/      Task-specific workspaces
  lib/
    routes.ts                     Workspace names (`?view=`), each one's own code, and which URLs open the dashboard
    workspaces.ts                 Loads a workspace's code before its view opens; the rest while the browser is idle
    theme.ts                      The shared light/dark preference
    plural.ts                     Counted nouns: "1 report", "1,664 reports"
    overview.ts                   Report summaries, rankings, coverage and model depth
    journal.ts                    Journal posts: essays, repository documents, the release roundup and digests
    journalFigures.ts             Live figures and official rates computed from the snapshot
    frontMatter.ts                Strict front matter for essays
    markdown.ts                   Dependency-free Markdown reader (no HTML)
    motion.ts                     View transitions, count-up, scroll choreography and progress, FLIP, edge fades
    pulse.ts / resume.ts          Pulse chapters and the reader's saved place; local resume memory
    pulseGuide.ts                 The chapter guide's notes, figures, actions, reading and workspaces
public/continuum/
  integration.css / .js           Pulse in Midnight Pro (tokens, fonts, chrome, deep links, motion)
  fonts/                          Inter (OFL), served locally for Frontier Pulse
content/journal/                  Journal essays: Markdown with front matter and live figures
```

## References and evidence boundaries

Bloomberg Terminal and Palantir references informed the functional organization: persistent navigation, visible source context, exact values and deliberate drilldown. The interface does not claim to reproduce either product. Design references supply no numeric evidence; score evidence comes from the imported primary reports documented in [Where the scores come from](SCORE_SOURCES.md) and [the frontier score ledger](FRONTIER_SCORE_SOURCES.md).

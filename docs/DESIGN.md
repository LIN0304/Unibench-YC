# Midnight Pro: the UniBench design system

UniBench is an evidence workspace for exploring benchmark capabilities and comparing reported model results. **Midnight Pro** is its visual system: light in the dark. A nearly black ground, data as ember light, a serif for what is said large and a sans for the rest, round quiet controls, and motion that never breaks. The dashboard is quiet on purpose: a page is a title, a sentence and its evidence, with nothing drawn that carries no information.

## Design direction

The interface should feel like a premium analytical product: clear navigation, a shared comparison scale, readable evidence and direct drilldown. Every page answers one question first and keeps the exact records one click away.

Cream (`--lock`) identifies the current place and the current selection. Ember draws data and links, and fills the one primary button of a view. Provider colours identify model organizations and capability colours identify ontology domains; all of them belong to the company's own family of cream, sand, copper and clay, so close pairs exist, and every chart prints the name beside its mark. Every view draws a domain in its one colour from the ontology. Informative hairlines use `--line-mark`, the edges of fields use `--field-line`; `--line-strong` is decoration. Cautions, stale and unreachable states are words (with a warning glyph where a state is stale), never a colour alone. None of these colours implies independent validation or model quality.

The benchmark catalog and the model score collection keep separate meanings. A report mentioning a benchmark is coverage evidence; a numeric result is a score observation with its own model identity, protocol, unit, conditions and source.

## Names

One product, five surfaces, and one name for each:

| Name | What it is | Where |
| --- | --- | --- |
| **UniBench** | The product and brand, marked by seven tiles in a U, the top right one lit (also the favicon; see the [company folder](../company/README.md)). | Everywhere |
| **Front door** | What the site does in one look, then the same 254 models from score to price to source. | `/` |
| **Frontier Pulse** | How AI got better and how we know, in one scroll. | `/pulse` |
| **Pulse studio** | Eight questions about AI, each with a picture to play with. Its first form, one score followed through eight chapters, stands under *Everything*. | `/dashboard?view=continuum` |
| **Dashboard** | The workspaces, opening on the Overview. | `/dashboard` |
| **Journal** | Essays, the release roundup and a digest for every imported report. | `/dashboard?view=journal` |
| **Model Card** | One identity's reported results, with every source, unit and missing value kept. | `/dashboard?view=model&model=<id>` |

Browser tabs name the page first: *Overview — UniBench*, *Journal — UniBench*, a post's title followed by *UniBench Journal*, or a model's name followed by *Model card — UniBench*.

## Lights, cells and tiles

Three shapes, and each says one thing, on every page and in the film:

- **A light is a value.** The top of a column or the middle of a point is the number: a score, a price, a day. A bar ends in its brightest part, so the eye goes to the value and not to an area.
- **A honeycomb cell is a place.** One result in a table, one record in a count, one model in a crowd. Lit holds a number; hollow means nobody published one.
- **A square tile is the company.** Seven of them, and only in the icon, in its own two flat colours.

Everything is painted as light and seen through one lens (`src/space/lens.ts`): nothing glows and nothing is out of focus. **Every hexagon is the same**: amber glass in an alloy edge, one lamp up and to the left, one reflection cut hard, no halo. Its look is set once, in `src/lib/crystal.ts` and `crystalGlsl.ts`, for flat charts and 3D alike. A mark that is not chosen is an ember. Light and depth never carry a number; place does.

A picture keeps up with the reader first and stays sharp second (`src/space/pace.ts`): while frames take longer than 24 ms it is drawn with fewer pixels, if that helps.

A mark changes shape when its job changes, and it never cuts: a column sinks into a point, the point flies and stands up as a cell, the points close up into the icon. **The honeycomb stands in charts and grounds, and nowhere else**: no button, tab, card or tag is a hexagon. In the benchmark map each capability owns exactly as many cells as it has records, in one piece (`src/lib/honeycombMap.ts`). The geometry is one file, `src/space/comb.ts`; in CSS a mark is a dot and a bar a row of ticks (`src/cosmic/stencils.ts`); Frontier Pulse draws its own in `public/continuum/pulse/scenes.js`.

## The signature motif: evidence cells

The recurring shape is the **evidence cell** — a small honeycomb cell that stands for one real record. Filled cells are numeric results; hollow cells are values a report explicitly leaves missing. Report-only catalog records are hatched, never hollow; a report with no crosswalk rows is written in words from its own record ('No benchmark table on the retrieved page'), never drawn. The motif appears wherever it can stay truthful:

- The Overview's numeric-results card shows the numeric share of all score cells.
- Every report digest cover is its report: one honeycomb cell per score, rows for models, columns for evaluations, coloured by provider, drawn whole and never cropped, each cell by what the report printed; the digest itself opens on a labelled report matrix with every cell as a table.
- **Report matrix.** Every column is numbered over its cells (12px mono, staggered rows with ghost-ink extension lines when two numbers would touch), and a key under the grid names each number verbatim by capability; a pair with no cell reads "No cell" in the table. A scrolling table with a sticky column brings a focused cell wholly clear of that column and its header row.
- **Release dateline.** On phones, and wherever one ruler label gathers more than a fortnight of releases, the dateline gains a month row. A release that groups configurations lists each configuration's own count in its roundup entry.
- The release roundup's cover is its release dateline: one slot per tracked release in date order, a count bar of its imported numeric results on a count head that says "a count, not a ranking", a hollow mark for a release with nothing imported yet, the kind's own mark for a release whose imported cells hold no number, and undated releases in their own bin.
- Article covers are typographic: the category as a figure-size word, printed whole or left out, and no cells.
- **Live figures** carry the motif into prose. A number in a Journal essay is written as a reference, not typed: `{{fig:observations}}` for a count computed from the snapshot, `{{obs:<id>}}` for one exact reported cell, `{{fig:price.<model>.<tier>.<field>}}` for an official rate. Each renders as a small chip with a cell glyph — four marks for a count, one in the provider's colour for an observation, hollow when the report gives no number. Hovering or focusing it shows what it counts and where it comes from; selecting it opens the workspace that holds its records. A unit test fails if a reference stops resolving.

## Simple first, everything one press away

Every dashboard page has two depths. **Simple** comes first: up to five steps, each one headline, one line and one picture. **Everything** is the whole workspace described below, with nothing removed. The top bar's *Simple / Everything* switch changes between them.

- **One mark is one real record.** Scrolling flies the same solid cells from chart to chart, on the stage of the Pulse film. Filled is a number, hollow is a gap. A cell has its company's colour (`src/lib/makers.ts`) and a name has its company's mark.
- **A mark answers.** Point at it to read it, press it to open its source. Names are real buttons, in reading order.
- **The number is made of its marks.** The Overview writes *1,664* with 1,664 results, Model releases writes the number of its models: count the cells and you get the figure (`src/story/numerals.ts`).
- **One look, one answer.** Prices are towers with one cell for each dollar. Two tests are two scales with a line for each model that took both in one report, so a crossing is a disagreement (`towers` and `slopes` in `src/story/scenes.ts`).
- **A list that cannot load says so.** Until the live list of new models answers, Model releases shows the stored one, with the day it was read.
- **The words stay few.** A headline has at most seven words, and the line under it says what the marks are or do not prove.

`?depth=simple` and `?depth=full` choose the depth of a link. Without them, a link to one exact thing opens Everything and any other link opens the depth this browser last chose. With reduced motion the picture steps instead of travelling.

## Information hierarchy

This is each page at **Everything**. The **Overview** is the home page. It reads top to bottom:

0. **Resume strip** (only when there is something to resume): *Continue Frontier Pulse* at the chapter you left, the reports, models and posts you opened recently, and a *New since your last visit* chip when a newer report has arrived.
1. **Collection totals.** Benchmark records, model configurations, numeric results and source reports, each with a small visual and a link to its workspace.
2. **Latest results and the report feed.** The newest dated report opens on its best-covered evaluation. Chips and a full evaluation list switch the comparison; rows glide to their new rank. The feed lists every imported report, newest first, with their numeric coverage.
3. **Capability coverage and evidence over time.** Catalog records by primary capability, and score cells per report in publication order.
4. **Most-reported models and the Journal.** Reporting depth per model — explicitly not a ranking — beside the Journal's *Start here* guide, the release roundup, the newest report digest and the latest essays.
5. **Shortcuts** into the Observatory, the catalog and the agent monitor, followed by the data provenance note.

The **Observatory** holds the animated point field of all 527 catalog records and the publication strata of every acquired score cell. **Pulse studio**, **Frontier lab**, **Model scores**, **Benchmark intelligence**, **Fetch & pricing**, **Agent monitor** and the catalog views keep their own task-specific layouts inside the shared shell.

The **front door** at `/` answers "what is this?" before anything moves: *AI model scores you can check*, one real chart with its source, and one primary action. One mark is one model, 254 of them, and it stays that model all the way down the page. The scroll walks through five scenes, each with one idea: who scores best (columns as tall as their score in their company's colour, the last 60 days stout and lit, four tests to choose from), what it costs (the same columns along a line of prices, and two with one score at four times the price), where a number comes from (one column comes close, with its number, its tester and its link), what is missing (a honeycomb of columns, an empty cell where nobody measured), and where to go next (every model becomes one small metal plate of the company mark). The words of one scene give way to the next in the same place, so no part of the scroll is empty. Each scene has one axis per scale and never averages tests. The words are part of `index.html`, so they show before any script; with motion reduced the picture cuts from scene to scene, and without WebGL a plain list takes its place. A 34-second film, tall or wide as the screen is, loads only on a tap. It has music and no voice: one short line of large type at a time carries it, on whole grounds of orange, black and cream. The names of the newest models fall and pile up; every model becomes one block, as tall as its score, and the winner changes with the test; one score is priced in honeycomb cells, four against one; and score cards say who tested them.

**Pulse studio**, the story at `/pulse/studio`, follows the dashboard's cosmic system (see [COSMIC.md](COSMIC.md)): a nearly black ground, ember light, the dashboard's type and controls, and one dark theme. The page's colour tokens even drive its background canvas (see [the Pulse integration](PULSE_REFERENCE_INTEGRATION.md)). You can open the dashboard from anywhere in the story:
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

**The motif: a poster name over a dateline.** The model's name is set as a poster across the cover plate and crosses its bottom seam. From 10 numeric results, the count of them shares the name's baseline, at no more than 0.72 times the name's size. Below 10, and at zero, the same facts are written in words; a lone "0" is never drawn. One rule runs under both to the page edge. It becomes the model's **dateline**: one slot per report in publication order, each a stack of cells (filled for a number, hollow for not reported, dashed for plotted without a number, slashed for not applicable), with undated reports in their own bin. Dates closer than 56px share one label, such as *2–3 Sep 2026*, so labels never overprint. A dateline narrower than 520px names its ticks by report number, such as *[3–6]*, and lists the dates beneath. The same slots return under **Sources** as a staircase of report ticks.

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

## Frontier Pulse

Frontier Pulse is the dashboard's design language told as a story. It uses the same tokens, the same motion grammar, the same evidence primitives (`.ev-*`, copied byte for byte) and the same cohort code (`src/lib/cohort.ts`, bundled for the story). It breaks the frame in the dashboard's two ways, plus one structure of its own, the **evidence horizon**. How the files fit together is in [the Pulse integration](PULSE_REFERENCE_INTEGRATION.md). `tests/e2e/pulse-upgrade.spec.ts` (blocks T0–T21) tests these rules in the browser: readiness, the landing, arrivals and passing through, stillness, the field's verb, overlays, reduced motion, amber, the horizon, the masthead, Story tools and the phone strip, the truth of Compare's scales, precision, missing kinds, identities and dates, and the story labels the Journal quotes, which stay on screen exactly as written. The frame rules and the share bar's ink are held only by the layout audits: nothing overflows, overlaps, is cropped or falls below the text and target floors.

### One horizon, eight scales

The evidence horizon is one hairline from page edge to page edge. In each chapter it becomes that chapter's real line:
- 00: it sits under the poster claim, and the descender of "system" crosses it;
- 01: the Origins columns stand on it;
- 02: it is the Absence split's dimension line;
- 03 and 04: it is the top rule of the Context and Compare frames;
- 05: it is the Lineage thread, through the middle of the three cells and into the number's plate;
- 06: it is the Workflow track;
- 07: it is the scale of the Scenario gate, while that scale is in view.

It is ground. It lies under the field, so marks and text always paint over it. It carries no value, so gliding it between chapters is truthful. Where a chapter has no scale it is a plain rule with no ticks. It glides to each new anchor in 340ms. It is hidden on phones, in reading mode and while the landing holds the story. Each chapter registers its own anchor, as a y or as `{ y, end }` where the rule must stop short (on 00 it ends 12px before the release rail).

### The page appears once, complete

- **The readiness gate.** The story, the field and the chrome are not painted until the enhanced layout, `integration.js` and every module have run. All of these happen in one task at the load event: `data-pj-modules="ready"`, the studio's `.pulse-in-workspace`, the gate lifted, `data-ready="true"`, and `unibench:pulse-ready` sent to the host. No frame and no test ever sees half a page.
- **If something fails.**
  - If `integration.js` fails or throws, the gate lifts one task after load.
  - If load never comes, the gate lifts after 4s. While modules are still loading it waits for them instead, so the reader never sees the reference's own page and then a relayout. It gives up 12s after navigation, or 8s after the early script ran if that is later: a document that itself arrives late keeps its whole wait.
  - Once every module has run, it waits at most one more second for load.
- **The landing.** With motion allowed, the story and the field stay held (`pj-boot`) for the landing, but the chrome shows at once. Every landing motion ends by +1,100ms after the lift; only the sweep goes on:
  - the galaxy opens out of its own heart by +950ms, on every width: the light in the middle comes up, then the arms unwind, the cells nearest the heart first. Its clock starts on the first frame drawn, so that frame is always the heart alone;
  - the poster lines wipe up;
  - the horizon draws from the left;
  - "18" and "75" count up from 10 over 800ms, while "2,022" stays exact, because the first screen has already said it. From 761px the radar's core, the count of verified releases ("26"), runs the same count, but inside the radar as it fades in from +340ms, so it is read near its end;
  - the rail, the legend and the radar's rings appear, then the radar's nodes rise in sweep order;
  - the beam reaches the selected release;
  - the sweep fades in from +800ms.
- **When the lift happens.**
  - Standalone, the page lifts at load.
  - On `/` and in the studio it lifts when the host says `unibench:intro-lift`, never before the page is complete. If the host says nothing, it lifts on its own 500ms after that. Both that wait and `integration.js`'s own 1.5s lift fail-safe count from the end of the load task, the moment the host can first see `data-pj-modules="ready"`, so a load task made long by a busy device never uses up the host's time.
  - It lifts at once, with no landing, when motion is off or when the reader acts first: a chapter change (from any source, however early) or any input. A chapter changed to before the lift arrives at the lift, once and at full pace; an input that leaves the chapter as it was shows it at once, settled.

### Motion, chapter by chapter

- **Arrivals.**
  - Every chapter arrives within 800ms, its counts included: the horizon glide and the kicker wipe at 0, the scale head or frame chip at +120, the marks together at +160, and the deck and captions at +300.
  - Context ends at 760ms. Its cells wipe column by column, 40ms apart, from 0 to 560ms, and the lock ring runs from 200 to 760ms. Compare ends at 500ms. Lineage's steps arrive in chain order, 60ms apart, and the thread draws between them. Nothing is paced by frames: every read-in ends at its designed time.
  - Once the designed end has passed, a chapter lets go of its arrival classes and finished animations. Hover and selection transitions then run normally. The chapter the reader has just left lets go of its finished animations and transitions too, once its last motion has ended, unless the reader is back on it.
  - **Waking a chapter.** A chapter nobody can see skips its rendering, so it keeps the style it last had. Whatever changed meanwhile (a theme switched while the reader was elsewhere, a module's class set at load) is taken up at once when it is shown again, never transitioned in front of the reader. First in each sync, `integration.js` (`wakePanels`) styles a panel being shown once as it now is, with its descendants' transitions held, and then marks it `data-pj-awake`. `90-motion.css` holds those transitions under `.pulse-enhanced:not(.read-mode) .panel:not([data-pj-awake])` and its `::before` and `::after`. The panel's own motions (its arrival, a hover, a selection) run from then on, and a panel that goes back to skipping its rendering goes back to sleep.
- **Passing through.**
  - A chapter changed into less than 700ms after the previous change settles as one piece in 200ms, with no counts.
  - The exceptions are 00 and 07, the two ends of the story: a reader who stops there always sees a full arrival.
  - A count runs once from 10, the first time its chapter is reached by a jump. Reached by scrolling, a figure was already on screen during the crossfade, so it stays exact.
  - A count's first painted frame shows 10, however late that frame comes. It lands on the last frame before its 800ms end: the next frame is expected no sooner than the last one came, and at least 50ms on, so on a busy device the exact figure is on screen by the end.
  - The scenario's slot and item counts roll in 340ms: the first value is written at once, and the last lands on the frame nearest +340ms. The eligible count ("n / m") changes exactly. Values never count.
- **Scroll scenes.** Between two chapters the page pins one picture and the scroll plays it (`pulse/scenes.js`, `97-scenes.css`). There are seven: a flight through every cell until they fall into their reports; the wall read line by line until the cells without a number drop out; one cell taken apart; the same test side by side; one number traced back to its page; a job through six steps, sent back once; a cutoff moved across real results. The first names the three largest reports, not all of them: a name needs time to be read.
  - **One idea, one picture, a few words.** The words arrive with the part of the picture they explain, and every figure is counted from the snapshot when the page loads. The tools' own controls step aside; the masthead, a *Skip to …* button and, from 1100px, the chapter rail stay, and so does the scrubber while a hand or the keyboard is on it. The picture takes the room the words and the button leave, so nothing runs into anything at any size (`stack()` measures it). Where words stand on a full wall, the cells behind them go out (`veil` in the middle, `lid` at the top), so no cell runs through a sentence. They are taken out of the picture, not painted over, because a painted patch would still feed the glow.
  - **True at every point.** A value is the printed one from the moment it shows; only its bar grows. Bars stand on the page's own scale (`scaleFor` in `cohort.js`): percent from 0 to 100, others from zero, and Elo as marks on a named range, "not from zero". A cell without a number is told as one, and never swapped for another. When results are left out, the caption says so and a gap shows where. The cutoff decides by the one decimal it displays.
  - **Scroll is the clock.** A scene is a function of the scroll position alone, so it plays backwards, and it rests when the reader rests. Nothing loops. The picture follows the scroll with about 70ms of weight. A frame asks once where the reader is and how large the window is (`placed`, `view` in `scenes.js`), and everything drawn in it reads that answer: asking the browser again in the middle of a frame makes it lay the page out again. The galaxy is worked out only while it can be seen.
  - **Chapters keep their place.** A chapter holds its tool for .95 of a screen, fades it in .3, and its scene, which starts inside that fade, holds the chapter at a point where neither panel shows; the next chapter comes in over .4 while the scene's last marks lie on its own. No moment is empty. A chapter fades but keeps its size, because its modules measure the page as it arrives. `__PULSE_PLACE__` and `__PULSE_SPOT__` turn scroll into chapter and back without loss, so links, keys, the scrubber, a resize and a restored session land as before. *Skip* moves the focus to the next headline. *Play tour* takes five seconds a screen, so the longer page is not a faster one.
  - **The same marks carry every seam.** One honeycomb cell is one recorded result, from the first chapter to the last; on a scale it is a dot whose middle is the value. A scene starts from the marks and boxes the chapter left on the page and ends on the ones the next chapter shows: the field's marks fly off and stand up as the report columns; a cell opens into the place in the table it came from; a row of cells becomes four bars, which land on Compare's bars; the best bar folds into the cell that walks the thread, which gives out Lineage's three cells and the number's plate; those cells become the first steps of the job, and the steps the workflow's own cells; the cutoff line lies down as Scenario's own. The boxes are measured (`boxOf`, `HANDS` in `scenes.js`), so this holds at every size, and a place the reader cannot see takes no mark. The field shows one chapter's arrangement at a time (hook H24): the marks, never a half-made chart, cross between two.
  - **Off means gone.** With motion off, in the article, in print and in a window under 480px tall (a phone held sideways), the scenes have no height and the page is as long as it was. `tests/e2e/pulse-scenes.spec.ts` holds all of this.
- **Lineage is one thread.** The report, the model and the test are three lit cells, each with the number of recorded results behind it (in that report, of that model, in that test); the thread runs through them into one plate with the number as large as it fits. On a phone it runs downwards, and the whole path reads on one screen. The walk back lights each cell as it passes.
- **The first screen is one message and one picture.** The promise, two buttons (*Start the story*, *Explore the dashboard*) and every recorded result as a galaxy (`pulse/galaxy.js`). One cell is one result and one arm is one report. A cell is lit by where its value stands within its own test, best brightest, and is hollow without a number; the caption under the picture says so. The scroll turns the galaxy and brings it closer, then the figures, the companies, the newest releases and the radar come up under it. At rest nothing is redrawn.
- **Chapters play their own data.** While a chapter holds its tool, the scroll reads that tool through (`pulse/chapters.js`, `98-chapters.css`, on the scenes' canvas and clock): the field turns and comes closer; Origins lights its reports one after the other and counts the cells read; Absence lights the numbers, then each kind of empty cell with its own words; Context runs every value along its row; Compare opens each gap to the best result, in the printed unit and precision; Lineage walks the links back from the number to the report; Workflow carries the work from step to step and shows what each is for; Scenario runs the planned calls one after another with the reader's own time and price.
  - **Marks move, words stand.** Nothing here moves or hides a word of the tool. At the start of a chapter's hold it is the tool alone, and going back undoes everything.
  - **It never chooses for the reader.** No link, filter, cell or policy changes. Workflow's step follows the scroll only while no run is in hand and until the reader picks one.
  - **One mark, one thing.** The bars, runs and plans of the tools are the scenes' own dots and cells in the same ember ink; the selected one is light, and cream once the reader has chosen it. In Scenario one cell is one call. Marks stay inside the frame of their own tool. `tests/e2e/pulse-scroll-story.spec.ts` holds this.
- **One scroll.** No region keeps the vertical scroll to itself: a chapter, and anything that scrolls inside it, hands the wheel on to the page at its end (`overscroll-behavior: auto`; only sideways lists contain their own axis). With touch (`pointer: coarse`, while the scenes play) there is no second scroll at all. A chapter that would scroll inside itself gets `data-one-scroll`, stops catching the thumb, and the page's own scroll brings up what it keeps under the fold (`ride()` in `scenes.js`); the last chapter's act is as long as its content. A jump inside a chapter and a focused control move the page to the same place (`pageFor()`). A module that asks whether a region scrolls asks `kit.scrolls(el)`, never its computed overflow.
- **Stillness.** Inside a chapter, nothing a reader reads moves with scroll. Headline letters stand still and deck words are lit at rest. Folio rules, the radar and the rail rows rest in place. Scroll drives place (the progress line, the rail and stepper fill, the scrubber, the 16px panel handoff) and the chapter's own marks, as above.
- **The field's verb.** A lens change and the Origins view switch are one morph of 600ms. A scroll during a morph keeps the morph's start and its clock, and moves only its live target. Each frame reads that clock once, when its draw begins (`drawAt`, hook H13), so a busy frame never takes a bigger step than its own share of the time. The title backdrop, the radar and the rail recede while it runs. The 18 report numbers travel with their dots.
- **Overlays.** Dialogs and the toast enter in 200ms and leave in 200ms. A closing dialog is never hit-tested, and one reopened during its exit ends open, with focus inside it.
- **Reduced motion is the same picture.** Motion is off when any of four sources asks: the system setting, the dashboard's Reduce motion switch, the story's motion menu or reading mode. Each resolves to `body[data-pj-motion="off"]`, and each change is announced once. Every element, pseudo-elements included, then rests in its final place: no animation, no transition, no count and no loop. On `/`, the branded intro that covers the story while it loads follows the dashboard's switch through the root's class: `src/components/home/continuum.css` keys its catch-all rule on `:root.motion-reduced`, never on `[data-motion]`, because a catch-all rule keyed on an attribute makes the browser restyle the whole subtree of any element whose attribute changes.

### Cream after a choice

The accent is the dashboard's LOCK (`docs/COSMIC.md`): cream, always with a shape. It is the cursor only: the current place and the reader's current selection.
- **Place** is cream from the start: the pressed tab of a chapter that has tabs, the current chapter, the scrub and the progress line, and the closing series part for the chapter just read.
- **Each chapter's one primary action** is an ember pill: *Explore the dashboard* in the field (the masthead's *Open dashboard* is quiet), *Follow the evidence* in Lineage, *Run* in Workflow.
- **The story's defaults are neutral.** At load the story has a current cell, report and release; these are drawn with neutral `--text-strong` outlines. A kind turns cream only once the reader chooses it (`body[data-pj-chosen~="cell|report|release|bin"]`): by pressing one of its controls, by an input that changes it, or by arriving on a link that names a cell other than its report's first.
- **The field's crosshair** follows the same rule: it turns cream only after a cell is chosen.
- **Hover** only warms a border toward `--accent-hairline`.
- **Budgets per chapter,** on top of the primary action and the pressed tab. Field 3 (rail outline, lock ring, pressed provider chip). Origins 2. Absence 0. Context 2. Compare 3. Lineage 2. Workflow 2 (the ring shows only while a run is in hand). Scenario 2 (only while a slider is held). The close 1. The chrome 4.

### Truth on Pulse

- **Kind none.** A cohort with fewer than two numbers (14 cohorts with one, 3 with none, of 329) has no scale. Nothing is drawn on a scale for it: no bar, track, dot, scale head, ticks or rank. Its value is printed verbatim with "Only result in this report" or "No number to place on a scale".
- **Units and direction in words.** Every chart prints its unit and direction in words, such as "score · higher is better". A glyph such as "score ↑" is extra.
- **Precision.** Ticks, axis ends and bin edges use the cohort's reported precision, so the Brier score cohort reads 0.1155–0.1276, never "0.1 … 0.1".
- **Missing kinds keep their own words and glyphs.** Not reported (296), Plotted without a number (60) and Not applicable (2) are counted with `cellState`. A combination the report never captured is a fourth thing: "—", with "Not captured in this report" beside it.
- **Identities stay apart.** DeepSeek V4.1 Flash's 36 cells read "· 9 configurations".
- **Dates** read "1 Jun 2026"; six reports are "Undated", and five registry releases are counted as undated in words.
- **Counts are coverage, not scores.** The Origins index's share bar is drawn in `--text` at 55%, which reaches 5.30:1. `--ev-spine-strong` measured 2.3:1, below the 3:1 floor for marks.

### The frame and its chrome

- **Deck.** Every chapter's lead is one deck size per viewport, in the story and in the article: `--pj-type-deck`, except on tablets (761–1100px wide) and at heights up to 740px, where it is the token's floor (1.0625rem). Context's lead is a deck like the others.
- **Space under the folio rule.** `--pj-chrome-under` is 14px by default. It is 10px at heights up to 800px or on tablets, and 4px at heights up to 740px or on tablets up to 800px tall.
- **Kicker.** It rises toward the frame line by `--pj-chrome-pull` and stays under it. Its type is set on `body.cinematic .panel:not(.hero) :is(.section-heading, .compact-heading, .lab-title) > h2` (and the Absence and Lineage titles), so its letters are measured at their final size. The frame line names the chapter (`+--[ 04 / THE COMPARISON ]`), its dashes fill what the label and the link leave, and nothing is painted over them. On phones held sideways at 340px tall or less (568×320) every chapter's title takes one step down the type scale, to the figure size (`--pj-type-figure`, 32px), and Absence's starts 12px under the rule; Context, Compare, Lineage and Workflow set their two title parts on one line where both fit (a pair too wide still wraps), and from 540px wide Scenario's label chip moves into the folio row's empty left side. There the chapters that scroll at full height (Lineage, Workflow, Scenario) fade into the transport's top over 12px, and a control Tab reaches in Scenario scrolls clear of the transport, so no chapter's second line rests under it.
- **Unit glyphs.** A unit glyph hangs in the lane only where the lane starts at least 48px clear of the chapter rail. Closer, it would read as one of the rail's labels. On the home story below about 2,200px wide, each unit leads its line inside the frame. The studio, reading mode and very wide screens keep the hang.
- **Compare's frame floor.** It shows the selected cell's conditions only where they clear every mark with nothing scrolled; otherwise they are hidden whole, never cut. The selected cell must also be drawn in the current view.
- **Frame kicker and chip.** The kicker takes the width the chip leaves, never less than nine of its letters a line. A separator is held to the word before it by a no-break space, so no line starts with '·'. Compare's chip sheds the report's name (the caption carries it) wherever keeping it would leave the kicker less than its whole line, or half of a long one. A chip that still does not fit steps under the kicker.
- **Small distributions.** A distribution of fewer than 12 cells names each bin's cells under its edges, wherever every list matches its rod's count. A value's spread sets under its number in a narrow bin. The current cell is marked by the strong ink and a 1.5px underline in that ink, never a heavier weight. A few-cell plot takes 56 to 120px a count (8vh) and shrinks to 150px at least, so its lists keep their room.
- **Context rows.** Row height is decided once per page and screen, never per selection, with room reserved for the page's longest conditions. A selection never moves a row. A row gains at most 20px; on a screen taller than 900px, at most 2.2% of its height, up to 32px. Where the rows at their tallest still leave a band, the key follows the plane rather than standing at the chapter's foot. A short band shows the plane brief: the cell's line alone, across the width beside its link. A row's gain is shared above and below its values, so each value and its line sit at the row's middle.
- **Context columns.** A column is never narrower than the page's widest number, a missing cell's words, or its head's longest run. A head breaks only at its spaces: its logo with its first word, and a hyphenated word ('GPT-5.6'), are each one run. Words after a number ('Elo', 'Index score', '± 0.54') are set in the 13px muted qualifier type: beside the number, or under every number of the page where a column cannot hold the widest on one line. Where the table fits, its columns share the room, and only a column whose head would take more than three lines keeps its own width. Before the table scrolls, the evaluation column gives back up to a fifth of its width (never below 150px). Where it still does not fit (tablets, seven configurations), the table scrolls sideways under a sticky evaluation column with a hairline edge and a 40px fade at the far edge (24px at 360px and narrower); each head takes two lines at most, and units lead their names' second line. Scrolled to its end, the table rests on a column's edge, with a little ground after the last column. A cell reached by the keyboard is brought clear of the sticky column, the sticky heads and both fades. Both fades are read again whenever the table is laid out afresh. On a phone the table runs through the frame's padding to its border, and the evaluation column takes that padding back as its left inset. From 761 to 900px the views, the dialogs and the pager share the caption row's lines. 'null · Not reported' keeps one line wherever its column holds it.
- **Compare rows.** On a tall story screen a short cohort's rows share the height above the frame's floor, each up to 9% of the screen's height (112px at most), with room kept for the cohort's longest conditions. The height is decided once per cohort and screen; a selection or a new order never moves a row. Where the rows already fill the frame, or the chart scrolls, nothing changes. Where the rows at their tallest still leave a band of more than 48px, the frame ends under its rows, with the plane a short rest below the last one. A height set after the rows were drawn is followed by `kit.remeasure('#comparison-chart')`, which reads their places again, so the next new order glides from where the rows now stand.
- **Compare on tablets.** From 761 to 1023px the plot lane takes the note lane's width, and the source stub steps aside, as on a phone.
- **Tall screens.** From 1,134px high the figures' words grow with the height: values from 17 to 22px (1.5vh), row names from 13.5 to 15.5px, and Context's column heads and both conditions planes from 13 to 15px. Metadata keeps 12px.
- **Origins on phones.** Below 760px the report columns keep their baseline at 70.2% of the height and scale together, so the tallest stays below the heading part actually shown: the deck; the title, where the deck gives way on a phone held sideways; or the folio row, where the title gives way too (568×320). On taller sideways phones (640–760 × 360–414) the title's two parts share one line where both fit, which gives the columns the room the second line took.
- **The rail's lane.** From 761px, Origins' columns and Absence's fields are laid out right of the chapter rail.
- **Short and sideways screens.** Where the story's own places would set a chart across the chapter's words, the chart is fitted to the room there is, by one linear map, so every mark keeps its proportion and Absence's two fields keep one cell size, their areas their counts. Taller screens keep the story's own places.
  - *Origins at a desktop width, short (844×340, 812×330, 844×390, 926×428).* The baseline rises until the horizon stands 48px above the transport, room for one whole 40px index row and its focus ring, and every column scales alike so the tallest stays 4px under the title. Where even that leaves no room (a story under about 300px tall) the index's region scrolls and the columns stand 8px tall under the title. Exactly 760px wide the columns fit under the last heading part shown, as on phones.
  - *Absence at a desktop width, up to about 500px tall.* The fields start 8px under the kinds line and end 8px above the transport. Where there is room (900×500) they end higher, leaving the claim its place under the shorter field, as on taller screens; where that would leave them under 40px tall they take the whole room and the claim waits in Absence's scrolling region. While that region is scrolled over the fields, they and their frame fade out (at once with motion off) and come back when it is at its top again, and any part of it that would rest on the marks (the claim, the filter or its note) starts whole below the transport instead. In a story about 295px tall or less the fields give way while the chapter is current, and the text gives the counts.
  - *Absence on phones held sideways (568–760 × 320–430).* The fields stand beside the title as the chapter's figure, from 24px right of its longest line to the text edge and from 12px under the folio rule to its last line, or under the title where that room is narrower than 160px or shorter than 36px, never past the transport.
  - Absence's two groups are honeycombs of one cell size, so their areas are their counts. They have no frame and no share line of their own: the split, or the two counts, carries the shares in words.
  - *Origins on phones held upright (under 760px).* Each report's column is packed again as a tight honeycomb, four to eight cells across, whichever gives the largest cell. One cell is still one result, the foot and the middle of each column stay where they were, and the tallest column is as tall as before.
  - The charts are measured again after a resize, once the story has sized its letters for the new size, whenever a letter of Origins' or Absence's title changes width and on leaving reading mode.

**The chrome's surface** (owned by the chrome module; other modules read it, never restyle it):

| Kind | Hooks |
| --- | --- |
| Body states | `body[data-pj-chrome]` (`home` or `studio`); `body[data-pj-tour="on"]` while a tour plays (it shows the bar's stop control below 1101px) |
| Tokens | `--pj-frame-pad(-end)`, `--pj-chrome-pull`, `--pj-chrome-under`, `--pj-chrome-ctl` and `--pj-chrome-bar`; `--pj-ind-step` (the indicator's placement without travel, and the studio pill's arrival delay) |
| Elements | `.pj-crumb`; `.pj-kicker` and `.pj-kicker-first`; `span.pj-step-n[data-pj-meta]` (each rail and stepper number); `.pj-horizon`; `.pj-story-tools` and `.pj-quiet-switch`; the hover card's `.pj-hc-meta` and `.pj-hc-state`; the inspector's `.pj-state`; search results' `.pj-result-meta`; the dialog's `.pj-reopen` |
| Element states | `.side-index.pj-ind-jump` |
| Controls and storage | `#motion-toggle` is drawn as a switch. The Quiet labels choice is kept in `localStorage` as `unibench.pulse.quiet-labels`. `#active-label` uses the page's `.sr-only`; `.pulse-sr` is kept for the live announcement |
| Scenario | The `.lab-title` heading is laid out as a grid. The gate's lane takes one of two forms, chosen once per cohort and width and never by where the gate is: `.pj-sc-head[data-pj-form="packed"]` sets each name beside its dot, on its dot's side of the rule at every one of the slider's positions, changing the lane's height by one row at most, and glides it to its new layout in 340ms when the gate is let go; `[data-pj-form="list"]` is a ranked dot plot with the names in a column of their own, and never moves with the gate. The outputs' header is two rows where `.scenario-output` (container `pj-sc-out`) is 460px or wider |

## Navigation and composition

The labelled rail groups destinations into Discover, Research, Operations and Learn, and links back to Frontier Pulse. Each group is a folder: it opens when it is pressed and stays open until it is pressed again, on every page and after a reload; opening one never closes another. Below 1,100px it becomes a focus-trapped drawer. Only the benchmark catalog adds its ontology sidebar. The top bar shows where you are (for example *Discover / Overview*), the snapshot status, the theme switch and **Search everything** (⌘K): one command palette over workspaces, Pulse chapters, reports, models, journal posts and all 527 benchmarks, with recents. `/` still jumps straight to the catalog search; inside Pulse studio it finds evidence in the story.

Each workspace change and each journal post is a browser history entry, so Back returns to where the reader came from. Views cross-fade with the View Transitions API where supported, and the page returns to the top.

The Overview lays out with container queries, so its bento responds to its own width whatever state the rail is in.

## Scores and comparison semantics

A performance chart compares observations from one source report and one evaluation protocol. It never combines different units or manufactures an overall model index. Rows follow the evaluation's declared higher-is-better or lower-is-better direction, and the chart says which.

Percentage charts use a 0–100 scale, expanding only if an imported value exceeds it. Other units keep their reported scale from zero. Signed values use a visible zero baseline. The number beside each bar is the reported display value; missing cells are listed as *Not reported* and never drawn as zero.

Most-reported models counts published numeric results per model. It measures reporting depth, not performance, and says so in its subtitle.

Ranks are competition ranks inside one report and one evaluation: one plus the number of models strictly better, so a tie shares its place and is marked "=" (*=1 of 9*). Ranks are never combined across reports, and there are no win counts or average percentiles.

Missing values keep their kind in words and glyph: *Not reported*, *Plotted without a number* and *Not applicable*. A fourth kind, *Absent from its recorded table*, is counted only where the report's table grid was recorded; elsewhere absences are not inferred.

## Breaking the frame

No title, name or figure is crossed by a line. Unit glyphs may hang beside a frame and scales may be printed outside one; nothing else leaves its frame.

**A. Claims rest, units hang (typography).** A name or a figure rests clear of its line: the Model Card's name stands above the cover's rule, and a capability's name stands under its band's hairline. Unit and direction glyphs ("% ↑", "USD ↓") and currency codes hang in a lane left of the row, and report numbers `[n]` outdent. Guardrails: values, bars, data ticks and controls never hang. A hung glyph is real text of 12px or more, is part of its row's accessible name and also says its direction in words.

**B. Measurement joints (scales).** A scale is printed outside its frame as a dimension line, with ticks and "unit · higher is better", and its extension lines pierce the frame to become the spine the rows hang from. Plot frames are open on the right, so the value sits on the open edge. A source stub (a hairline to `[n] date`) pierces into the note lane for the focused or selected row only. A selected row grows into its cohort chart on the same scale. Directory evidence strips ride the tile's bottom border. In the Frontier lab, one axis crosses the seam between A and B only when a delta is computed; otherwise it breaks with "≈" and "Not comparable". Family edges cross into the rail lane to sibling nodes. Guardrails: nice ticks only; one stub at a time; a promotion never changes the scale; and no line may imply a comparison the data does not support.

**C. One continuous structure.** The cover's rule becomes the model's dateline and bleeds to the page edge; the same slots return at Sources. Frontier Pulse has its own: the evidence horizon, one ground line that becomes each chapter's baseline or scale (see [Frontier Pulse](#frontier-pulse)).

The dashboard's other workspaces use the same families and nothing new: the map's selection plate over the frame's bottom seam; label lanes outside the Observatory field; count heads that say "a count, not a ranking" and always contain their data; the map's selection edges to a record's other capabilities; the release datelines of the Journal and of Report coverage; the timeline's replay dateline; the monitor's run ledger; and the strata's single Undated label. How far a title rests above its line is `--cross` and `--cross-figure`, both negative; `--cross-label` is for legend chips and short labels. Display sizes are the `--type-*` tokens.

Every break obeys three laws:

1. **Crop only what carries no information.** Only grounds may be cut by the clip edge.
2. **Overlap only ground** — fills, rules and padding — never a mark, value, label or control.
3. **One comparison per mark,** against an exact cohort: the same report and the same evaluation.

The browser tests hold the card to the second law directly: every visible text on the card is hit-tested at its centre, at phone and desktop widths, and must not be covered.

### The Comparison Lab

`/dashboard?view=compare` sets up to six tests side by side in one table (`src/components/ComparisonView.tsx`, `src/lib/compareLab.ts`).

- **Real scores first.** Each column shows one report's results for its test, best first, with the report named, dated and linked. The columns open on one shared report when there is one, and arrows step to the others.
- **Nothing is combined.** Each test keeps its own scale, and the page says so. A missing score is written in words and gets no bar.
- **Follow a model** lights one model in every column and joins its places with a line.
- **Then what differs.** Skills, reports, and the facts of each record: rows where the tests differ, then one last row for everything they share.
- **Recent models lead.** A column opens on up to five recent models in the report's own order. An older one stays only while it holds the best score; the rest are counted and wait under *Show all*.
- **It fits the room it has.** Columns stand beside their labels, then under them, then one test under another on a phone. The page never scrolls sideways.

### What new models can do

Model scores opens on one question: what can the models of a given time do? (`src/components/models/ModelRange.tsx`, `src/lib/modelRange.ts`, `src/lib/capability.ts`.)

- **Recent by default.** Old models cost more for less, so the page opens on the last 60 days, counted from the newest model in the copied reports. The rule is `src/lib/releasePace.ts` over `src/lib/sixtyDays.ts`; `npm run data:dates` applies it to the release ledger (`data/releases/model-dates.json`).
- **Pick a time by hand.** Every month is a small hive, one cell for each confirmed release, filled when it has scores here. Press a month to see it alone, press a second one for everything between them, or choose 60 days, 6 months or All. Nothing is dragged. The address keeps any choice but the default (`&released=2026-03-05..2026-09-10`, or `all`).
- **One test, one report.** Each skill opens on the test that covers most models of the range within a single report. The chart sets release date against score; its line is the best so far *in that report*. Nothing is averaged across tests or reports.
- **Follow a model** lights it in every skill.
- **Dates are never guessed.** A model without a confirmed release date is named under the chart, and is never called old. The bars further down leave out models known to be outside the range, say how many, and show them on request. Search and the *All models* tab always cover every model.
- **Report dates are another question.** When a *report* came out, and its replay, sit in *Replay by report date* below, folded until asked for (`&replay=1` opens it).

### Which models a reader sees

- **Sixty days.** Lists of models show the main companies' models from the day each one reached the public to its sixtieth, that first day counted as day 1 (`src/lib/sixtyDays.ts`, `src/lib/publicModels.ts`). "Today" is the reader's own date. Smaller companies are one press away.
- **Older ones are the reader's to add** from one list of every model, newest first.
- **Announced is not released.** A model nobody outside can use (`data/availability/held.json`) is named in one strip, *announced, not open to the public yet*, and is in no list, ranking, search or picture. Its numbers stay in the evidence record.

### Model releases and Every release

**Model releases** (`?view=launches`) is one picture and one ranking (`src/components/deck/ModelBoard.tsx`): every model a cell over the axis of the chosen measure, stacked where numbers are close, and under it the same models line by line, ties sharing a place. Up to three can stand side by side. **Every release** (`?view=since`, `src/since/`) counts every model since ChatGPT on 30 November 2022, one cell each, growing outwards, by company and by year; behind it lies its own lattice, never a pattern of another size. Under it a skyline has a tower for each month and a block for each model, and says how many days pass from one to the next. What counts as one is said on the page; `npm run data:since` writes `data/releases/since-chatgpt.json`, and the live list adds what came out after it.

### The Leaderboard

Six pictures made of the same cells (`?view=board`, `src/board/`), on the stage of the Pulse film. `facts.ts` counts, `pictures.ts` says where each cell stands, `src/pulse/player.ts` flies them from one picture into the next.

| Picture | What it answers |
| --- | --- |
| Ranking | Who is first in an exam, and which places the margin of error leaves open. |
| All exams | How every model did in all ten, each exam on its own scale. |
| Battles | Model against model: the share of the exams both sat that the row wins. |
| Race | Which company led, quarter by quarter, with its best model so far. |
| Price | The best score for the money, and what beats a model that costs more. |
| Duel | Two models in one shape; colour shows who is ahead. |

- **The sentence comes first**, and it is counted from the numbers under it: `finding()` writes it, `tableOf()` gives the same numbers as a table.
- **An order is not certain.** The Ranking draws every place a margin of error leaves open, and says who else could be first.
- **Only like with like.** Two models meet in exams both of them sat; no exam is averaged with another, and nothing missing is filled in.
- **Lines pass under the cells**: each cell is cut out of the ink. Left alone the board lies flat, so a chart is exact; it tips a little with the scroll and the pointer.

Nothing in the product is dragged sideways to be read: a choice moves the picture, never a scrollbar.

### The model space

Two rooms and five charts (`src/space/`, `?view=space`). A model is one cell in all of them.

- **A city to turn in the hand.** Every model stands in its maker's street, stacked by date, closed models on one side and open ones on the other. It turns all the way round and stays where it is left; the walls that stand are always the two behind the models (`world.ts`).
- **Five charts, one question each**, on the pinned stage below: the best score so far in each camp, how far the open camp is behind, what a score costs, who knows and who only guesses, who wins each test. Two colours, orange for closed and blue for open, few names, large numbers (`charts.ts`).
- **A room of the reader's own**, with any three facts as its sides (`layout.ts`), and under it the same numbers as a list, best first (`ModelBoard`).
- **The words come from the data.** Headlines are counted when the page loads (`acts.ts`), and `tests/space.test.ts` counts them again another way.
- **A missing number has a place, never a value.** Without a price a cell waits on a shelf marked *No price*.
- **The same dates everywhere.** The page opens on the last 60 days by the rule above. Where our lists have hardly a model that new, it shows the newest 60 days they have, and says so.
- **It rests.** The rooms draw only while something moves. Without WebGL the page keeps its charts' words and its list.

The numbers are not the site's own ledger. `data/independent/models.json` joins Epoch AI's own test runs, METR's task lengths (both CC BY 4.0, credited on the page) and prices typed in from the makers' pages (`prices.json`). `scripts/build-independent.mjs` rebuilds it. Vals AI and ARC Prize do not allow that, so the page only links to them.

### One stage for a tale

Model space, Pulse studio, the Agent monitor and Evidence tell what they have to tell on one pinned stage (`src/pulse/TaleStage.tsx`): a headline, a line, one picture, and a fuse of segments that fills with the scroll and is pressed to jump. The cells of a picture fly into the next (`src/pulse/player.ts`).

- **The title is the finding**, counted from the numbers under it. One line says what a cell is.
- **Another question needs another picture.** No two pictures of a page share a form or their facts; what a second picture would only repeat is left out.
- **What can be chosen is chosen right there**, in capsules or a list under the words. A scroll never changes a choice.
- **It fits.** Each picture is laid out for the room it gets, from a phone of 320 px and a phone on its side to a wide screen: no name on another, no name cut (`tests/written.ts` reads what each picture writes, at seven sizes).

### Pulse studio

Eight questions (`src/studio/`), each with facts of its own (`facts.ts`) and a form of its own (`pictures.ts`):

| Question | Picture |
| --- | --- |
| Which company is overdue? | A pulse line for each, a spike for each launch |
| On which day does AI come out? | A rose of weekdays, one cell for each launch |
| What do the small words in a name mean? | A tally of the words |
| How many answers were wrong? | One sheet of 1,443 questions; the wrong ones fall out |
| Is first place skill or luck? | Two piles of 120 more tries |
| How much text does a dollar buy? | A wall of pages, with a step where each model stops |
| How long does a model live? | A line from its first day to its last |
| Who did better? | Two hives, turned over after the reader's guess |

- **A simulation says so.** The 120 tries are drawn from the margin of error printed with each score, and the picture says *Simulated*. Which exact questions a model got wrong is not published; the cells that fall are as many, not the same ones.
- **Days without a launch** are counted to the reader's own day while the live list answers, and otherwise to the day our own list was read.
- `data/history/lives.json` (from `scripts/build-lives.py`) holds the models with a confirmed last day, each with its source.

### The Agent monitor and the Score router

`?view=monitor` (`src/agents/`) shows one job done by several agents, three ways: as lines with a stop for each step, as cells by what was done, and side by side against one alone. A company's mark rides the line of the agent that uses its model. The first thing shown is a **rehearsal** and is called that: who gets a step follows the real scores, how much each step does is made up. A real run, on the owner's own computer, draws the same pictures from what really happened.

- **It waits for the reader.** One station is theirs; nothing passes it without *Approve*. In a real run too.
- **A failure stays in the picture**, as a red cell with a cross.
- `?view=router` is the back office: the owner's scores decide who gets which kind of work, by the best score or by the best value ([the rule](LOCAL.md#two-ways-to-choose)), and the streams at the top move as they are set. How it runs is in [Run UniBench on your own computer](LOCAL.md).

Under *Everything* (`src/components/monitor/`) the same job is one page, live. One line says what goes on now, and every part tells of the same moment:

- **The map opens where someone works.** What is done folds up to one line with its result; the company's mark rides the lines. It is there once: a stop gives way to the agent that stands on it, and the mark lies white on a deep field of the agent's colour, clear of the facet the lamp lights.
- **What the team costs, both ways.** Two columns, one by the best score and one by the best value, each as high as its cost and cut by agent. The room above the lower one is what it saves; a press on a column takes that team. Where a price is not known, no saving is named.
- **Who uses what.** Each thing done leaves its agent as a cell and lands on Search, Read, Run or Write, and the count goes up.
- **What they hand over**, as words in a room, with *Approve* inside it.
- **When each was at work**, in lanes. A try that failed keeps its place in front of the model that took over.
- **One step, opened**: everything it did, why this model has it, and in a rehearsal *Give this step to…* and *Make it fail*. Neither changes the owner's scores.

Nothing on the page moves another part about while the job runs: each part has its height from the start.

### Evidence

Four pictures (`src/evidence/`): how each test was checked, one number followed back to its page, which tests have a score at all, and what to keep in mind. The whole method, word for word, stands folded under them.

### The joint grammar

Consecutive rows join by their **scale key** (the scale's kind and domain, the unit and the direction) and their report:

- **Continuous:** same scale and same report. The spine runs straight through.
- **Splice:** same scale, different report. The spine stops for a 6px gap marked with the next report's number, because two reports' numbers are not directly comparable.
- **Break:** a different scale, a row with no scale, or the first row. The spine ends, and a compact scale head is printed above the row.

A chapter's first row joins the previous chapter's last row by the same rule, so a spine can run truthfully from one band into the next. Joints are computed in `src/lib/cohort.ts` and unit-tested.

## Colour

One theme, dark. The values live in `src/cosmic/tokens.css`; [COSMIC.md](COSMIC.md) holds the full rules.

| Token | Value | Purpose |
| --- | --- | --- |
| `--bg` | `#050403` | Page ground |
| `--surface` | `#0d0b0a` | Panels |
| `--surface-sunken` | `#030202` | Rail, sunken areas |
| `--fill` | warm white at 7% | Quiet buttons and fields |
| `--text-strong` | `#faf7f4` | Titles and figures |
| `--text` | `#e6e0da` | Primary text |
| `--muted` | `#a8a09a` | Supporting text |
| `--subtle` | `#968e87` | Metadata |
| `--line` | warm white at 8.5% | Borders and rules |
| `--ember` | `#ff7a1a` | Data, links, the primary button |
| `--lock` | `#ffe0c4` | Current place, current selection, focus |

**The subject of a chart is orange, what stands beside it grey** (`--rival`, `REST`): a ranking lights its leader or the reader's choice, a scroll chart what the sentence is about. Cream stays the reader's place and choice.

**The parts of a whole have a colour each.** Where the question is which part is which (the bar of sources, companies side by side, reports in one matrix), the first eight take `PARTS` in `src/lib/inks.ts`, in that order, and keep it; the rest is grey, and a key names them all. The simple pages' marks take one of five shades of ember (`GLOW`), with the name beside them; a shade alone never says which.

Every text token meets WCAG AA (4.5:1) on every surface it is used on. Selection is always carried by text, borders or position as well as colour.

**A number that stands alone is pixel alloy**: small square plates cut from one bar of metal, and no plate shines past its edge. One per view, never in a sentence or a table. See [Alloy](COSMIC.md#alloy).

## Typography

Two voices. **Newsreader**, a serif cut for display (`--font-display`, SIL Open Font License), says what is large: titles, chart names and numbers. **Inter Variable** says the rest, with the `cv05` and `cv08` alternates so *l* and *I* stay distinct in model names. A title may be said in two inks: the point in full, the rest quiet. IBM Plex Mono is kept for code. Words are in sentence case; nothing is set in capitals. All three are bundled locally.

The scale uses 15px body text, a 14px floor for controls and a 12px floor for any visible text. Page titles run from 38px to 46px with tight tracking; Overview numbers from 30px to 42px; journal prose is 17px at a 1.75 line height with a measure of about 76 characters.

## Shape and depth

A control is a flat capsule with one hairline (`src/cosmic/kit.css`): chosen, it is raised; the one thing to do on a view is orange. Panels, cards and fields have continuous corners where the browser can draw them (`corner-shape: squircle`). A chart stands on the page itself; a table is hairlines and numbers, with no boxes. Surfaces separate by one step of light, a thin edge and space rather than heavy fills. Hover strengthens a card's hairline border; no card lifts. The Model Card is flatter still: hairlines, no bands of colour, no drop shadows and no hover lifts. Its inspector's planes separate by a 12px offset, not by shadow.

## Motion

Motion explains a change. Only one thing in the workspaces turns by itself: the Observatory's atlas, until the reader points at it, focuses it or pauses it. Progress indicators run only while a fetch is running. The status dot in the top bar is still.

Frontier Pulse follows the same grammar, with one loop of its own: the release radar's sweep on the first chapter, which pauses while the field morphs and whenever another chapter is on screen. Everything else there holds still at rest. The opening field's glow is still, the scroll cue nudges three times and then rests, the help button glows once on a first visit, and the workflow's stage in hand beats only while a simulation runs. Pulse also follows these rules:
- **It appears once, complete.** Nothing is painted until the enhanced layout and every module are in place. Then the page shows in one frame. With motion, that frame starts the landing; without it, that frame is the final picture.
- **Amber marks a selection only after the reader makes it.** The story's default cell, report and release are drawn in neutral ink. A selection animates into amber only once the reader has chosen it.
- **A cohort with fewer than two numbers has no scale.** Nothing grows, glides or ranks there. The value is printed as reported, beside the words "Only result in this report" or "No number to place on a scale".

The [Frontier Pulse](#frontier-pulse) section gives the timings.

| Moment                      | Treatment                                                               |
| --------------------------- | ----------------------------------------------------------------------- |
| Pressing a button or a link | It gives way under the finger, a flat light opens from the point it was touched, and it springs back when it is let go (`src/cosmic/press.ts`). It moves `scale` alone and nothing with reduced motion |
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
| Opening Frontier Pulse | The page appears once, complete. With motion, the galaxy's heart lights and its arms unwind out of it, the poster lines wipe up, the evidence horizon draws from the left and two figures count up from 10 (from 761px the radar's count of releases counts with them as the radar fades in), all within 1.1s. The 2,022 numeral never counts |
| Frontier Pulse's release radar | The story's only loop: a sweep circles the newest releases every eight seconds and each one pings as it passes; it fades in once the radar stands and pauses during a morph. The beam turns the short way to the release named, and a new selection locks on with a ring |
| Frontier Pulse's release rail | One highlight slides to the selected release instead of jumping between rows. A row the rail cannot show whole waits, counted right under the last row that reads, and its highlight waits with it; the reader's scroll comes to rest on whole rows, and a nudge smaller than a row still moves one. On phones the head reads over a sideways strip that always rests on a release's start: a release passing its start edge waits, and one peeking in at its end is brought in whole by a tap |
| Frontier Pulse's chapters | Each chapter arrives within 800ms: the horizon glides to its new line, the kicker wipes up, the scale head prints and the marks grow from their baseline together. A chapter passed through in under 700ms settles as one piece, except the two ends of the story. A redraw of the same evidence stays still; re-sorted rows glide in 340ms; the scenario's counts roll |
| Frontier Pulse's field | One verb for "the same cells, a new arrangement": a lens change or the Origins view switch morphs in 600ms, and scrolling during it moves only where the marks are going |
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
  main.tsx                        The front door at once, or the product on its own addresses
  product.tsx                     The product: App with its stylesheets in cascade order
  front/                          The front door: its page, where its marks stand, what moves them, its data and routing rule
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
  story/                          The simple pages and essays: one pinned picture (Picture.tsx, flown by pulse/player.ts), its figures, and a hook per page
  space/                          The model space: data, its five charts, the rooms and the WebGL2 painter
  studio/                         Pulse studio: eight questions, their facts and pictures
  agents/                         Agent monitor and Score router: the rule, a job as a play, its pictures, the panel that runs it
  evidence/                       Evidence: its counts and four pictures
  lib/
    depth.ts                      Simple or Everything: the address, then the reader's last choice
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
  pulse.html                      Frontier Pulse, generated from the recovered reference and checked hooks
  integration.css                 The story's stylesheet manifest: @imports in cascade order, nothing else
  integration.js                  Theme and motion mirrors, the module kit, the site layer and the module loader
  pulse/                          Frozen partials 00-08, shared tokens (10), the readiness gate (11),
                                  evidence.css and cohort.js copies, and one CSS + JS module per area
  fonts/                          Inter (OFL) and IBM Plex Mono (for code), served locally for Frontier Pulse
content/journal/                  Journal essays: Markdown with front matter and live figures
```

## References and evidence boundaries

Bloomberg Terminal and Palantir references informed the functional organization: persistent navigation, visible source context, exact values and deliberate drilldown. The interface does not claim to reproduce either product. Design references supply no numeric evidence; score evidence comes from the imported primary reports documented in [Where the scores come from](SCORE_SOURCES.md) and [the frontier score ledger](FRONTIER_SCORE_SOURCES.md).

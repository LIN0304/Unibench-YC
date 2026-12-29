---
title: What’s new in UniBench
dek: A dated log of what shipped, from the first catalog snapshot to the cosmic redesign. Counts in past entries are as of that date.
date: 2026-09-26
updated: 2026-12-26
category: news
rank: 7
related:
  - dashboard | Open the dashboard
  - frontier | See the latest releases
---

## December 26, 2026 — Light in the dark

- **A new look.** The site is now nearly black, and the data is the light in it. On the home page every model is a column of light on a dark mirror of honeycomb, as tall as its score. Scroll, and the same lights move to their price, step forward to show who tested them, leave an empty cell where nobody measured, and close up into our icon.
- **One typeface, rounder and quieter.** Titles, figures, buttons and sentences are all set in Inter. Buttons and panels have round corners, and one orange button in each view says what to do next.
- **Smoother.** Pages, menus and pictures share one way of moving: quick to answer, slow to settle. In every picture the marks fly as points of light and stand up again in their new place; nothing cuts.
- **The film again.** *Watch intro* now happens in the same room as the home page, with the same lights.
- **The same everywhere.** *Everything*, Frontier Pulse, the essays, the pictures our links show when you share them and the company folder all wear the new look. No score, price or date changed.

## December 25, 2026 — A front door and a quieter dashboard

- **One look says what this is.** The home page now opens on 255 AI models as dots in 3D, each as high as it scores, with the last three months lit. Choose maths, coding, science or facts. Scroll, and the same dots move to their price, show where a number comes from, leave an empty honeycomb cell where nobody measured, and close up into our icon. Epoch AI ran the tests.
- **A short film.** *Watch intro* on the home page explains UniBench in 34 seconds, with music and no voice: every model as one block, a new winner on a new test, and one score at 30 times the price. Every score and price in the film is a published one.
- **Frontier Pulse has its own address.** The story moves to its own page, `/pulse`. Links to a place in it, saved at the old address, still open there.
- **A clearer Overview.** The simple page opens on every result at once, on one disc with none hidden behind another, and names a few of them: tap one to see its source.
- **A new Comparison lab.** Choose up to six tests and see their published scores side by side, each column from one named and dated report. Follow one model through every test, turn to an older report, and read what each test checks. Every test keeps its own scale, and a missing score is a word, never a zero.
- **What new models can do.** [Model scores](/dashboard?view=models) now opens on the models of the last three months, because older ones cost more for less. Drag the timeline to pick any other time and see what its models scored, skill by skill, each on one test in one report. The default gets shorter by itself as models come out faster. The Comparison lab opens on recent models too; older ones are one tap away.
- **Every number in one room.** The new [Model space](/dashboard?view=space) shows 255 models in 3D, each as one mark. Scroll, and the same marks turn from a honeycomb of release dates into a score chart, a price chart and a thread through ten tests. Pick a model to follow it, choose any dates, or turn the room yourself. Epoch AI ran the tests; prices come from the makers’ own pages.
- **Dots and honeycombs.** Nothing on the site is made of squares any more, except our icon. A dot is one score: a flat disc, and its middle is the value. A honeycomb cell is one place in a table: filled when it holds a number, hollow when nobody published one. Bars, meters, legends and the benchmark map are honeycomb too, in the simple pages, in *Everything* and in Frontier Pulse. The square grids behind the charts are gone.
- **Essays that move.** Nine essays now open with a picture that changes step by step as you scroll, drawn from the published results. Their key sentences light up word by word as you read. Both stand still when you ask for less motion.
- **Quieter pages.** Every dashboard page drops its decoration: no ticker, frame lines, capitals or glow, and no line runs through a title. Sentences are set in Inter, and titles and figures in IBM Plex Mono. Data now shares the company’s warm colours, so read the name beside a mark rather than its colour alone.
- **Frontier Pulse on phones.** The chapter tabs have names, the three figures stand together on the first screen, the tools line up, and nothing in the picture runs through the words.

## October 22, 2026 — One instrument, two new views and API availability

- **A new look, everywhere.** Every view now reads as one instrument: a warm black ground, ember rules and frame lines, IBM Plex Mono for labels, controls and headings, and Inter kept for running prose like this. Data keeps its own colours — providers, capability domains and Journal categories — so the chrome never paints a result. The current place, selection and primary action are cream and always carry a shape as well: brackets, an underline or a ring. The light theme is retired.
- **Motion that comes to rest.** Headings resolve as you arrive, count meters fill once, and story backdrops settle to a still frame a few seconds after you stop scrolling. The dashboard’s *Reduce motion* switch and your system setting both stop all of it.
- **Benchmark graph.** A new [view](/dashboard?view=lineage) groups every catalog record by capability and family and links each family’s versions in order, with a version timeline, count charts and a table of every family.
- **Model releases.** A new [view](/dashboard?view=launches) places every sourced release on a true-date ruler by provider. Confirmed dates are solid; unverified ones are hollow and left out of counts unless you include them.
- **API availability.** A new tab in [Fetch & pricing](/dashboard?view=live&liveTab=availability) records whether each model’s maker still serves it. {{fig:availability-unavailable}} entries are marked Unavailable, with their retirement date where the provider published one, and none is deleted. [When a model leaves the API](when-a-model-leaves-the-api.md) explains the states and the two-check rule.
- **One word, one meaning.** In the pricing ledger, an entry with no public rate that can be matched is now called *No listed rate*. *Unavailable* is kept for models their maker no longer serves.

## September 26, 2026 — The Journal and Pulse studio, rebuilt

- **A front page for the Journal.** The release roundup leads, followed by the four-part *Start here* series, the essays, the *Inside Frontier Pulse* series and a compact report desk with a digest for every imported report.
- **New writing.** [Start here](start-here.md), [How to read a benchmark score](how-to-read-a-benchmark-score.md), [Why we never average across benchmarks](never-average-across-benchmarks.md), [Missing is a value](missing-is-a-value.md), [What an API price tells you](what-an-api-price-tells-you.md) and [A review has a version](a-review-has-a-version.md), plus a [release roundup](journal:frontier-release-roundup) regenerated from the release registry.
- **Live figures.** Every number in the new essays is computed from the snapshot when the page loads, and opens the workspace where its records live. Today the snapshot holds {{fig:observations}} score observations.
- **One set of names.** *Frontier Pulse* is the interactive story on the home page, *Pulse studio* is the same story inside the dashboard, and the *Journal* holds articles.
- **Pulse studio.** The story inside the dashboard gets one studio bar with a chapter stepper and a single search for everything (⌘K). A **chapter guide** beside the story explains how to read each chapter, cites the figures behind it, presses the story's own controls for you, and leads on to the Journal and the matching workspace.
- **Inside Frontier Pulse.** A nine-part series about the story: a [guided tour](a-guided-tour-of-frontier-pulse.md), then one part for each chapter, from [the Field](the-field-chapter.md) to [the Scenario](what-a-scenario-can-tell-you.md). The story's last chapter ends with the same nine parts.
- **Motion with a purpose.** Across the dashboard and the Journal, blocks arrive as you reach them, bars grow from their baselines and diagrams draw their connections. Nothing moves under reduced motion.
- **The release rail says what it holds.** On the story's first chapter, each of the newest releases now shows its evidence cells in the snapshot, or *registry only*.
- **Corrections.** [Where the scores come from](journal:where-the-scores-come-from) and [A guide to every visual](journal:a-guide-to-every-visual) still carried collection counts from before the September 12 integration. Both now match the snapshot, and a unit test keeps them that way.

## September 25 — Midnight Pro

The dashboard and Frontier Pulse move to one design system: graphite surfaces, a single amber signal, Inter with tabular figures and calm, explanatory motion. It replaces the earlier lime-on-black instrument style. Read [Midnight Pro: the UniBench design system](DESIGN.md).

## September 20–21 — Benchmark intelligence

- A new **Benchmark intelligence** workspace preserves 190 research records and 15 dated Epoch AI reviews, each scoped to the exact benchmark version it examined.
- A local advisory review planner checks declared constraints without calling any model API or running any tool.
- Six releases join the registry, which now tracks 26.
- The fixed source registry reaches 529 entries across 504 distinct URLs.
- The dashboard’s navigation is regrouped, with labels on desktop and a complete menu on smaller screens.

## September 12 — The frontier integration

- The score layer grows to 2,022 observations from 18 reports, covering 75 model/configuration identities. DeepSeek V4.1 Flash’s model card adds 210 observations, keeping its instruct, base and eight harness configurations separate.
- A reviewed release registry (20 releases at the time) and an official API pricing ledger with 32 verified rates, 39 unavailable and 4 not published.
- **Fetch & pricing** fetches registered official sources on demand or on a schedule, with content fingerprints and visible errors.
- The editorial story becomes the home page, and the product moves to `/dashboard`.

## September 9 — The Kinetic Atlas

- The **Observatory** puts every catalog record in one point field that morphs between Atlas, Helix, Matrix and Evidence Layers, above publication strata with one voxel per score cell.
- Capability profiles, a publication timeline and the **Agent monitor**’s mission dependency map — a local simulation with no connected executor.

## September 7 — The score layer

- The first score collections: 1,812 publisher-reported observations from 17 reports, in native units and with their conditions attached.
- Methodology documents on the ontology, the data contract, score sources and the 3D benchmark galaxy, later published in this Journal.

## September 6 — The benchmark atlas

- The catalog snapshot: 527 typed benchmark records, 288 report mentions and 27 source hubs, classified into a capability ontology with overlapping memberships.

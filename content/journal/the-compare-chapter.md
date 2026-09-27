---
title: One evaluation, three views: the Compare chapter
dek: Chapter 04 draws one evaluation's original values as bars, a spectrum or a distribution, and can pair two evaluations. The facts stay fixed; here is what each view is good for, and what it hides.
date: 2026-09-26
category: methodology
series: inside-pulse
part: 6
rank: 13
points:
  - The chart shows one report's cells for one evaluation, in that evaluation's own unit and direction. Nothing is normalised or averaged.
  - Bars start from zero, the spectrum spreads values between the lowest and highest, and the distribution counts them in five equal-width bins.
  - Pairing two evaluations plots only the configurations with a number on both. Missing pairs are left out, not set to zero.
related:
  - continuum#compare | Open the Compare chapter
  - models | Compare in Model scores
---

[Compare](/dashboard?view=continuum#v=4&act=compare) is the closest Frontier Pulse comes to a leaderboard, and it is built not to become one. Its standfirst: “Change the view, not the facts. Select a mark to inspect the conditions.”

## One cohort at a time

The chart always shows a cohort: the cells one report published for one evaluation. The evaluation menu lists only the evaluations in the story's current report, and the caption under the chart names what you are looking at — for the story's opening cohort, “MiniMax M3 · score · higher is better · source-reported, not independently reproduced.”

That cohort is BankerToolBench in the MiniMax M3 report: Claude Opus 4.7 at {{obs:minimax-m3-bankertoolbench-minimax-m3-claude-opus-4-7}}, MiniMax M3 at {{obs:minimax-m3-bankertoolbench-minimax-m3-minimax-m3}}, GPT-5.5 at {{obs:minimax-m3-bankertoolbench-minimax-m3-gpt-5-5}} and Gemini 3.1 Pro at {{obs:minimax-m3-bankertoolbench-minimax-m3-gemini-3-1-pro}}.

Direction and unit come from the evaluation, never from the chart. In {{fig:lower-better}} of the snapshot's evaluations lower is better, and the reports use {{fig:units}} distinct units, kept as they were printed.

## Bars

Every bar starts from zero, so lengths compare honestly within the evaluation, and a negative value extends to the left of zero. Bars stay in the report's own order until you choose *Sort by value*, which sorts in the evaluation's direction and keeps cells without a number at the end; *Original order* puts them back. A cell without a number keeps its row: no bar is drawn, and the report's own label stands in the value column.

## Spectrum

The spectrum places each numeric value on one line, from the cohort's lowest to its highest — here from {{obs:minimax-m3-bankertoolbench-minimax-m3-gemini-3-1-pro}} to {{obs:minimax-m3-bankertoolbench-minimax-m3-claude-opus-4-7}}. Its axis explains the one liberty it takes — “Original value · vertical offset = label separation” — so marks step up and down only to keep their labels apart.

Because the line spans only the cohort's own range, the spectrum makes small gaps look large. It is the view for seeing which values cluster, not how big the differences are; the bars answer that.

## Distribution

The distribution divides the same range into five equal-width bins and counts the numeric cells in each. Its caption is careful: a “count of numeric cells, not scores”, with the number of nonnumeric cells it left out. Select a bin to read the cells inside it; *Clear bin filter* returns to the whole cohort.

With four values, the opening cohort's five bins hold one, one, none, one and one cell. A distribution of four numbers says little, and the chart does not pretend otherwise. It earns its place in larger cohorts, where it shows at a glance whether results bunch together or spread out.

## Pair two evaluations

*Pair two evaluations* plots two evaluations from the same report against each other: one point per configuration that has a number on both. The panel sets its own terms: “Original values on independent axes. Missing pairs are excluded, not set to zero. This is not a composite intelligence score.”

Each axis keeps its evaluation's unit and direction, and the panel counts how many configurations matched. Selecting a point opens both original cells.

## What it can't tell you

- **Anything across evaluations.** Each chart holds one evaluation at a time; [why we never average across benchmarks](journal:never-average-across-benchmarks) explains why no view combines them.
- **Anything beyond the report.** A cohort is one publisher's comparison, run under its conditions. The same test in another report is another cohort.
- **Whether a difference is real.** The chart draws each value as printed, without error bars. A small gap may be within noise the report did not publish.

## Where it continues

The chapter heading's *Compare in Model scores* opens the same report and evaluation in Model scores, beside every other cell from that report. [Trace a number to its source](journal:trace-a-number-to-its-source) follows one of these values back through its publication, configuration and evaluation.

> [!NOTE]
> Values are publisher-reported and have not been independently reproduced. Select any mark in the chapter to read the cell's conditions before comparing it with another.

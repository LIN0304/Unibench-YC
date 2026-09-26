---
title: Same cell, different perspective: the Context chapter
dek: Chapter 03 lays out one report's original matrix and can set two cells side by side, field by field. How to read the tint, what the protocol scanner checks, and why a match proves less than it seems.
date: 2026-09-26
category: methodology
series: inside-pulse
part: 5
rank: 12
points:
  - The matrix is one report's table as published, with a row per evaluation, a column per configuration, and a dash where the report has no cell.
  - Tint compares a cell only with its own row, by value. The highest number carries the strongest tint, whatever the evaluation's direction.
  - The protocol scanner checks eleven recorded fields for two cells. “Same” means the records match, not that the experiments did.
related:
  - continuum#context | Open the Context chapter
  - models | Open Model scores
---

[Context](/dashboard?view=continuum#v=4&act=context) is where the story shows a report as it was published. Its standfirst: “Every cell keeps its source, configuration, and conditions.” Its label says what changes and what doesn't: *same cell, different perspective*.

## The original matrix

The matrix is one source report's table: a row for each evaluation, a column for each model configuration, and in each cell the value or label the report printed. A dash marks a pair the report has no cell for; hover it and it says “No captured combination”. A cell without a number keeps the report's own label, hatched in the colour the story uses for missing values.

Choose the report under *Source report*. The story opens on MiniMax M3, which holds {{fig:report.minimax-m3.cells}} cells: {{fig:report.minimax-m3.evaluations}} evaluations across {{fig:report.minimax-m3.models}} configurations. The matrix shows up to six evaluations and seven configurations at a time, five and four on a narrow screen, and its caption counts what is in view. The arrows page through the evaluations, and the columns follow the selected cell, so its configuration stays in view.

Select any cell and it becomes the story's selected cell, with its inspector open: the configuration, the evaluation with its unit and direction, the original conditions, the source report and the recorded capture. *Save selected evidence* pins it to the notebook, and *Exact ledger* lists every cell in the report.

## Reading the tint

The line under the matrix names the rule: *cell tint = within-row value*. A cell's tint, and the thin bar along its foot, place it between the lowest and the highest number in its own row: the same report, the same evaluation. Tint never compares across rows. In the opening report, Claude Opus 4.7's BankerToolBench cell, {{obs:minimax-m3-bankertoolbench-minimax-m3-claude-opus-4-7}}, carries the strongest tint in its row. One row down, its BrowseComp cell, {{obs:minimax-m3-browsecomp-minimax-m3-claude-opus-4-7}}, carries the faintest.

Tint follows the value, not the direction. In the {{fig:lower-better}} evaluations where lower is better, the strongest tint marks the highest number, which is the weakest result. Read the direction before the tint; the inspector states it for every cell.

## The protocol scanner

*Protocol scanner* swaps the matrix for a comparison of two cells, A and B, field by field. A starts as the selected cell. B starts as the first other cell in your notebook or, with nothing saved, another cell of the same evaluation in the same report. Either menu can hold any of the snapshot's {{fig:observations}} cells, from any report.

It checks eleven recorded fields: the source report, the evaluation's identity and its recorded protocol label, the metric's unit and direction, the original conditions, the model configuration, the recorded result date, and then harness version, dataset or split, and tool policy. Each field reads *same*, *different* or *unknown*. A field is unknown when either cell lacks it. The last three are not recorded as structured fields in this snapshot, so they always read unknown: the scanner shows the gap instead of leaving the row out.

Open it on the story's opening cell and it compares Claude Opus 4.7 with Gemini 3.1 Pro on BankerToolBench, both from the MiniMax M3 report: six fields the same, two different, three not established. One difference is the configuration, as expected. The other is the original conditions, which differ only in their first phrase, the chart column each value was read from: “Source column: Opus 4.7.” against “Source column: Gemini 3.1 Pro.” The scanner compares recorded text exactly, so a one-phrase difference counts. A difference is a prompt to read both records, not a verdict.

The scanner's own note sets its limits: “Identical recorded labels do not establish a common rerun, hidden harness settings, or statistical significance. ‘Unknown’ means not established here, not that the source has no such information.” *Save A + B* pins both cells to the notebook, and *Export recorded-field diff* downloads the comparison as JSON. With two or more cells saved, the notebook's *Compare recorded fields* sets their recorded fields side by side in the same way.

## What it can't tell you

- **Whether two results are comparable.** A field that differs can show that two results are not like for like; fields that match cannot show that they are. The scanner's header says as much: *not a certification*.
- **Which result is better.** Tint ranks a row by value, not by direction, and nothing in the chapter ranks across rows.
- **What a dash hides.** A dash is a pair with no captured cell. The report may never have run it, or published it somewhere the snapshot did not capture.

## Where it continues

The chapter heading's *Open this cell in Model scores* opens the selected cell in the dashboard, beside every other cell from its report. *Paired evaluations* plots two of the report's evaluations against each other, as [Part 6](journal:the-compare-chapter) describes, and [Trace a number to its source](journal:trace-a-number-to-its-source) follows the selected cell back to its publication.

> [!NOTE]
> The matrix shows publisher-reported values as captured, with nothing imputed and nothing reproduced. Recorded fields are what the snapshot holds, not everything the source report says.

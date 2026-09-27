---
title: Everything starts somewhere: the Origins chapter
dek: Chapter 01 gives every source report a column of its original cells. What a column's height means, what the coverage landscape shows, and why a report with nothing to show still counts.
date: 2026-09-26
category: methodology
series: inside-pulse
part: 3
rank: 10
points:
  - Every value starts in a publication. Each of the {{fig:reports}} source reports gets a column, and each tile in it is one original cell.
  - A column's height is how many cells were captured from its report — not the report's quality, and not how well its models did.
  - The coverage landscape places each report by how many configurations and evaluations it covers. A report with no recovered cells still counts as a source.
related:
  - continuum#origins | Open the Origins chapter
  - models | Open Model scores
---

Before a number can mean anything, it has to come from somewhere. The [Origins chapter](/dashboard?view=continuum#v=4&act=origins) opens Frontier Pulse's evidence at its source: {{fig:reports}} reports, each with its own context. Its standfirst puts the instruction plainly: “A different context behind every column. Choose a source. Follow the original cells.”

## One column per report

Each report is a column, and each tile in a column is one original cell: the value a report printed for one model configuration on one evaluation, or the label it printed instead of a number. The caption under the columns says what a tile is — *one tile = one original cell* — and the columns are numbered in report order, not placed on a timeline.

Columns differ a lot in height. Inkling-Small's report holds {{fig:report.inkling-small.cells}} cells; MiniMax M3's holds {{fig:report.minimax-m3.cells}}. Height measures how much a report published in a form that could be captured, nothing more. The chapter's list of reports says so in as many words: “Counts describe captured observations, not report quality, coverage of the entire field, or model performance.”

Not every cell in a column is a number. The Gemini 3.8 Flash / Flash Cyber report has {{fig:report.gemini-3-8-flash-flash-cyber.cells}} cells, and {{fig:report.gemini-3-8-flash-flash-cyber.missing}} of them carry a label instead of a value. The next chapter, Absence, is about exactly those cells; [Missing is a value](journal:missing-is-a-value) explains why they stay.

## Choose a source

Select a report — its card, the count at the foot of its column, or its point in the landscape — and it becomes the story's report. The Context chapter then shows its matrix, Compare charts its evaluations, and the selected cell moves to that report's first cell. Each card shows the report's number, its cell count and a bar scaled to the largest report.

The chapter's *Explore all* link opens the full list of reports, with each one's numeric and nonnumeric counts. Choosing a report there opens its matrix in Context directly. The same list offers a source × provider map, which counts each report's cells by provider, with its own warning: “An empty group is not zero performance.”

## The coverage landscape

Switch the view to *Coverage landscape* and each report becomes one point: across, how many model configurations it covers; up, how many evaluations. The OpenAI GPT-5.6 launch comparison covers {{fig:report.openai-gpt-5-6-2026-07-09.models}} configurations on {{fig:report.openai-gpt-5-6-2026-07-09.evaluations}} evaluations; the Mistral Medium 3.5 + GLM-5.2 search toolkit report covers {{fig:report.mistral-medium-3-5-glm-5-2-search-toolkit-report.models}} on {{fig:report.mistral-medium-3-5-glm-5-2-search-toolkit-report.evaluations}}.

A point far up and to the right is a broad comparison; one near the lower-left corner is a narrow one. Breadth is not quality either. A narrow report can be the only source for a result, and a broad one can still leave most of its grid empty.

## A report with nothing to show

One report, the official product page for Qwen3.8-Max-0902, has {{fig:report.qwen3-8-max-0902.cells}} cells. The page was retrieved, but it publishes no benchmark comparison table, and the source record says what was done about that: “No performance scores invented.” The report keeps its place in the list and its empty column.

Leaving it out would make the snapshot look more complete than it is. It also keeps an identity boundary visible: the record notes that Qwen3.8-Max columns in other reports are not equated to this dated snapshot.

## Where it continues

The chapter heading's *Open reports in Model scores* opens the selected report's ledger, with every cell, its conditions and its capture. [Where the scores come from](journal:where-the-scores-come-from) describes where each report came from and how it was imported, and [Trace a number to its source](journal:trace-a-number-to-its-source) follows a single cell from its report to its value.

> [!NOTE]
> Every value in these columns is publisher-reported. A report's inclusion means it was retrieved and read, not that its results were reproduced.

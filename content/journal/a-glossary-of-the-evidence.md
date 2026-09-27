---
title: A glossary of the evidence
dek: The words Frontier Pulse and the dashboard use, each defined once, with the figure behind it and where to see it.
date: 2026-09-26
category: guide
rank: 17
points:
  - A cell is one value or label that one report printed for one configuration on one evaluation. Everything else is built from cells.
  - Missing and uncaptured are different things. A missing cell has a label; an uncaptured pair has no cell at all.
  - Nothing in the story ranks models overall. Tints, lenses and positions describe the evidence, not a model's standing.
related:
  - continuum | Open Pulse studio
  - models | Open Model scores
---

The story and the dashboard use a small, exact vocabulary. Each term below is defined once, cites the live figure behind it where there is one, and points to the place that shows it. The [guided tour](journal:a-guided-tour-of-frontier-pulse) walks through the same ground chapter by chapter.

## The evidence

- **Cell.** One value a source report printed for one model configuration on one evaluation, or the label it printed instead of a number. Also called an *original cell* or a *score observation*. The snapshot holds {{fig:observations}}, and every mark in the story's field is one of them.
- **Source report.** A publication whose score tables were imported: a launch post, a model card, a technical report or a product page. There are {{fig:reports}}, including one that publishes no scores and keeps its place with no cells. [Everything starts somewhere](journal:the-origins-chapter) reads them column by column.
- **Configuration.** An exact model setup as a report names it. A base model, a model run in a particular harness and a variant with fewer safeguards are each their own configuration, and none is a model family. The snapshot has {{fig:models}}.
- **Evaluation.** One benchmark in one version and protocol, as a report ran it. The same benchmark name in two reports can be two evaluations. The snapshot holds {{fig:evaluations}} evaluation variants.
- **Cohort.** The cells one report published for one evaluation. The Compare chapter charts one cohort at a time, and the Scenario's gate works inside one.
- **Unit and direction.** What a value measures, exactly as the report states it, and whether higher or lower is better. The reports use {{fig:units}} distinct units, and in {{fig:lower-better}} evaluations lower is better.
- **Conditions.** The settings and notes recorded with a cell: which chart column it came from, the harness, the effort, how results were averaged. *Inspect* shows them in full.
- **Publisher-reported.** As the report's publisher printed it. No value in the snapshot has been reproduced by UniBench.

## What is not there

- **Nonnumeric cell.** A cell whose report printed a label in place of a number: most often a dash, sometimes words such as “Not numerically labeled”. {{fig:missing}} cells are nonnumeric, and none is a zero. [Missing is a value](journal:missing-is-a-value) explains why they stay.
- **Uncaptured combination.** An evaluation and a configuration from the same report with no cell in the snapshot. A report whose tables set different models against different evaluations leaves many: {{fig:uncaptured}} such pairs exist in all. The story never draws them; in Context's matrix they show as dashes. [Absence is information](journal:the-absence-chapter) separates the two kinds.
- **Registry only.** A tracked release with no imported cells yet. Of {{fig:releases}} releases in the registry, {{fig:releases-unscored}} are registry only. It is not a score of zero.

## Reading the story

- **Lens.** One of three arrangements of the field's marks: Orbit, Sphere or Helix. A mark's position comes from its report and its order there, never from its value. [One mark, one original cell](journal:the-field-chapter) shows how each lens places them.
- **Tint.** In Context's matrix, a cell's shading between the lowest and highest number in its own row. It follows the value, not the direction, and never compares across rows. [Same cell, different perspective](journal:the-context-chapter) has a worked example.
- **Protocol scanner.** Context's comparison of two cells, field by field: *same*, *different* or *unknown*. Matching fields do not certify matching experiments.
- **Selected cell.** The one cell the story follows through every chapter. *Inspect* in the transport opens it with its source.
- **Notebook.** Up to twelve cells you pin, each with a note that stays separate from the evidence and is saved in this browser only.
- **Gate.** The Scenario's cut-off within one cohort's own range. It selects recorded cells; it is not a success probability. [What a scenario can — and can’t — tell you](journal:what-a-scenario-can-tell-you) works through its arithmetic.

## The record behind it

- **Snapshot.** The checked-in set of reports, cells, releases and prices the pages are built on. Checking a source again does not change it; new evidence enters only through a reviewed import.
- **Recorded capture.** The fingerprint, a SHA-256 hash, of a source as it was captured. It identifies what was read. It does not verify the result.
- **Frontier registry.** The reviewed list of {{fig:releases}} model releases, each from its official page. {{fig:releases-scored}} have imported score cells.

> [!NOTE]
> Every count on this page is computed from the snapshot when the page loads. Select one to open the workspace where its records live.

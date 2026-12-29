---
title: Absence is information: the Absence chapter
dek: Chapter 02 splits the snapshot into cells with a number and cells without one, and keeps a third kind of nothing apart. What each kind means, what the dashes say, and why none of them is a zero.
date: 2026-09-26
category: methodology
series: inside-pulse
part: 4
rank: 11
points:
  - The chapter sorts every original cell into two fields, {{fig:numeric}} with a number and {{fig:missing}} without one. Both are evidence.
  - A cell without a number keeps its report's own label: most often a dash, sometimes words such as “Not numerically labeled”.
  - A pair a report has no cell for is a third kind of absence. The story keeps it apart and never draws it as a mark.
related:
  - continuum#absence | Open the Absence chapter
  - observatory | Open the Observatory
---

The [Absence chapter](/dashboard?view=continuum#v=4&act=absence) is where the story turns to what is not there. Its label puts the idea in three words, *absence is information*, and its standfirst in two lines: “Unknown is not zero. Not recorded is not a failure.”

## Two fields

The chapter sorts every original cell into two fields. Cells that carry a number, {{fig:numeric}} of them, fill the field on the left. Cells a report printed without a number, {{fig:missing}} of them, fill the field on the right. Every mark is still one cell from one report, and nothing moves between the fields.

The filter under the standfirst highlights one kind and dims the other: *All evidence*, *Numeric* or *Nonnumeric*. The two large counts do the same when selected.

## What a cell without a number says

A nonnumeric cell keeps the label its report printed in place of a value. Most are dashes, and the snapshot keeps each one as printed: hyphens, en dashes and em dashes are not merged into one symbol. Others carry words. “Not numerically labeled” marks a value a report charted without printing its number. The snapshot does not measure the chart to recover it, and every such cell's conditions say so, in one of three phrasings: “not visually estimated”, “not digitized” or “no pixel-derived values”. A few labels carry a qualifier, such as a dash marked *no tools* or *partial*.

A label is not an error to clean up. It records what the report said about that pair, and [Missing is a value](journal:missing-is-a-value) explains why UniBench keeps it: a dash can mean a model was not run, a result was not reported, or a chart gave no number. The label cannot always tell those apart, so the story does not guess.

## The third kind of nothing

The chapter's last line draws a boundary: “Uncaptured combinations are separate and not fabricated.” An uncaptured combination is an evaluation and a configuration from the same report with no cell at all. Across the snapshot's reports, {{fig:uncaptured}} such pairs have no cell. The DeepSeek V4.1 Flash report alone has {{fig:report.deepseek-v4-1-flash-2026-09-10.uncaptured}}, because its tables set different groups of models against different evaluations.

These pairs are not missing values. Nothing was printed for them, so there is nothing to keep, and the story draws no mark for them. In the story they show as dashes in the Context chapter's matrix, where hovering one says “No captured combination”.

## What it can't tell you

- **Why a cell has no number.** A dash records that a report printed no value, not the reason. When the publisher gave one, the cell keeps it in its conditions; *Inspect* shows them.
- **How a model would have scored.** Neither a nonnumeric cell nor an uncaptured pair is a zero, and neither says anything about performance.
- **Whether a report is complete.** A report with many dashes may simply be honest about what it did not run. The Origins chapter counts each report's cells without judging them.

## Where it continues

The chapter heading's *Open coverage in the Observatory* opens the Observatory, where every score cell is one honeycomb cell in publication order, hollow when it has no number. [Part 5](journal:the-context-chapter) reads the matrix where uncaptured pairs show as dashes.

> [!NOTE]
> Labels are kept as each report printed them. The snapshot adds no reason a publisher did not give, and fills in no value.

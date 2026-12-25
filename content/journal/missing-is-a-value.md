---
title: Missing is a value
dek: {{fig:missing}} of the snapshot’s {{fig:observations}} score cells have no number. Why UniBench keeps every one of them, and draws each by what its report printed instead of as a zero.
date: 2026-09-26
category: data
series: start-here
part: 4
rank: 4
points:
  - A missing cell records what a report did not say. It is not a score of zero.
  - Real zeros stay numeric — GPT-6 Astra’s {{obs:openai-gpt-6-astra-2026-09-03--internal-circumvention-benchmark-lower-is-better--gpt-6-astra}} on an internal circumvention benchmark is a genuine result.
  - Prices follow the same rule — {{fig:prices-unavailable}} ledger entries have no verifiable public rate, and none of them is treated as free.
related:
  - observatory | See every cell in publication order
  - live | Check pricing availability
---

Open almost any benchmark table in a launch post and you will find dashes: a competitor that wasn’t run, a setting that wasn’t reported, a chart without labels. When those tables become data, the dashes are the first thing to disappear — dropped as noise or, worse, filled in as zeros.

UniBench keeps them. Of the {{fig:observations}} score observations in the snapshot, {{fig:missing}} are explicitly missing. Each keeps its model, evaluation and report, and the reason whenever the publisher gave one.

## Why a gap is information

A missing cell answers a different question from a score: it tells you what the report did not publish, or could not. Three cases from the snapshot:

- **Not run or not reported.** OpenAI’s GPT-6 Astra release comparison prints a dash where Claude Fable 5.1’s Agents’ Last Exam result would be. UniBench stores that cell as {{obs:openai-gpt-6-astra-2026-09-03--agents-last-exam--claude-fable-5-1}}: a statement about the table, not about the model.
- **Charted, not labelled.** Google’s Gemini 3.8 Flash report plots CWE-Bench cost per rollout in a scatter chart without numeric labels. Those points are stored as not numerically labelled — {{obs:gemini-3-8-flash-flash-cyber-cwe-bench-average-cost-per-rollout-gemini-3-8-flash-flash-cyber-gemini-3-8-flash-cyber}} — rather than estimated from pixel positions.
- **Retrieved, but empty.** The Qwen3.8-Max-0902 product page was retrieved, but it contains no score table. Its [report digest](journal:digest-qwen3-8-max-0902) stays in the Journal with no invented values.

## Zero is a number

The opposite mistake matters as much. When a report prints a real zero, it stays a number. GPT-6 Astra’s result on OpenAI’s internal circumvention benchmark is {{obs:openai-gpt-6-astra-2026-09-03--internal-circumvention-benchmark-lower-is-better--gpt-6-astra}}. Lower is better there, so that zero is the best possible outcome, not an absence.

## How missing values look

- **In charts**, a missing cell is listed as *Not reported* and is never drawn as a zero-length bar.
- **In covers, matrices and strata**, every cell is a small hexagon drawn by what its report printed: filled for a number, hollow when not reported, dashed for a point plotted without a number, slashed when not applicable. The Observatory’s publication strata give each of the {{fig:observations}} observations one honeycomb cell, drawn the same way.
- **In exports**, a missing value leaves its value column empty, with the report’s original display kept beside it.

## The same rule for prices

The pricing ledger applies the same discipline. Of its {{fig:prices}} entries, {{fig:prices-verified}} have a verified official rate, {{fig:prices-unavailable}} have no verifiable public API rate for that exact identity, and {{fig:prices-unpublished}} belong to models whose provider publishes no per-token rate. None of these gaps means free. [What an API price tells you](what-an-api-price-tells-you.md) explains the difference.

That is the end of *Start here*. The [Journal](journal:) has more essays, the release roundup and a digest for every imported report.

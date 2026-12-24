---
title: How to read a benchmark score in five questions
dek: A number on a leaderboard is the end of a long chain of choices. Five questions recover the ones that change what it means.
date: 2026-09-26
category: guide
series: start-here
part: 2
rank: 2
points:
  - In one report, the same model on the same benchmark scored between {{obs:deepseek-v4-1-flash-2026-09-10-deepswe-v1-1-resolved-scaffolds-deepseek-v4-1-flash-2026-09-10-deepseek-v4-1-flash-harness-opencode}} and {{obs:deepseek-v4-1-flash-2026-09-10-deepswe-v1-1-resolved-scaffolds-deepseek-v4-1-flash-2026-09-10-deepseek-v4-1-flash-harness-mini-swe}}, depending on the agent harness.
  - Terminal-Bench 2.1 and 4.0 are different tests, and one model card reports both.
  - Check the unit and the direction before comparing — {{fig:lower-better}} evaluations in the snapshot reward a lower number.
related:
  - models | Compare model scores
  - frontier | Open the protocol scanner
---

A benchmark score looks self-explanatory: a model, a number, sometimes a rank. But between a benchmark’s authors and the number on your screen sit many decisions — the version of the test, the configuration of the model, the harness it ran in, the budget it was given and the organization that chose to publish the result. Change any of them and the number changes too.

These are the five questions UniBench asks of every value it keeps. You can ask them of any score you read.

## 1. Who reported it, and when?

Every value in UniBench comes from a specific publication: a model card, a launch post, a technical report. Of the {{fig:reports}} source reports in the snapshot, {{fig:dated-reports}} state a publication date; the rest are labelled undated rather than given a guessed day.

A publication date records when a result was published, not when the evaluation ran. And a publisher-reported value is evidence that the publisher reported it — nothing more. UniBench did not rerun these benchmarks. Keep the source attached and you always know whose claim you are reading.

## 2. Which benchmark, exactly?

Names drift across versions, and versions are different tests. DeepSeek’s model card for DeepSeek V4.1 Flash reports {{obs:deepseek-v4-1-flash-2026-09-10-terminal-bench-2-1-pass-1-instruct-deepseek-v4-1-flash-2026-09-10-deepseek-v4-1-flash}} on Terminal-Bench 2.1 and {{obs:deepseek-v4-1-flash-2026-09-10-terminal-bench-4-0-pass-1-instruct-deepseek-v4-1-flash-2026-09-10-deepseek-v4-1-flash}} on Terminal-Bench 4.0, both Pass@1. Same model, same publisher, same family name — and a gap of almost sixty points.

So UniBench treats each version and protocol as its own identity; the snapshot holds {{fig:evaluations}} of them. Two scores are directly comparable only when they share one.

## 3. Which configuration?

“Model X scored Y” hides the configuration: reasoning effort, tools, time budget and, for agentic work, the harness that drives the model. The same model card reports DeepSeek V4.1 Flash on DeepSWE v1.1 inside eight different agent harnesses. The results run from {{obs:deepseek-v4-1-flash-2026-09-10-deepswe-v1-1-resolved-scaffolds-deepseek-v4-1-flash-2026-09-10-deepseek-v4-1-flash-harness-opencode}} in OpenCode to {{obs:deepseek-v4-1-flash-2026-09-10-deepswe-v1-1-resolved-scaffolds-deepseek-v4-1-flash-2026-09-10-deepseek-v4-1-flash-harness-mini-swe}} in mini-SWE: same model, same benchmark, same report.

That is why UniBench counts {{fig:models}} model/configuration identities rather than a shorter list of model names. The harness is part of what was measured.

## 4. What unit, and which direction?

Scores arrive as percentages, Elo ratings, indices, Brier scores, task counts and ratings — {{fig:units}} distinct units in this snapshot. Direction varies too: {{fig:lower-better}} evaluations reward a lower number, from attack success rates to a Brier score. Read the unit before you read the gap. [Why we never average across benchmarks](never-average-across-benchmarks.md) goes further.

## 5. What is missing?

Reports leave cells empty: a competitor that wasn’t run, a setting that wasn’t reported, a chart without labels. UniBench keeps {{fig:missing}} such cells, each drawn by what the report printed (hollow when not reported, dashed when plotted without a number, slashed when not applicable), never as zeros. An empty cell tells you something about the report; it tells you nothing about the model. [Missing is a value](missing-is-a-value.md) looks at the cases.

> A number without its report, version, configuration, unit and gaps is not yet a finding. It is a claim waiting for its context.

## One more check: the benchmark itself

Benchmarks can be flawed too. Epoch AI’s review of DeepSWE v1.1 confirmed enough false negatives to call that version flawed, and its review of Terminal-Bench 4.0.0 found scoring defects in close to half of the reviewed tasks. A verdict applies to one benchmark version and says nothing about any model’s ability — [A review has a version](a-review-has-a-version.md) explains how to use one.

## Try it

Open [Model scores](/dashboard?view=models), pick a report and an evaluation, and select any bar: the inspector shows the original display value, its unit, conditions and source. The protocol scanner in [Frontier lab](/dashboard?view=frontier) lines up two observations field by field and marks each field as the same, different or unknown.

Next in this series: [Why we never average across benchmarks](never-average-across-benchmarks.md).

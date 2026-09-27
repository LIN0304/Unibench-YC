---
title: Why we never average across benchmarks
dek: Percentages, Elo ratings and Brier scores don’t share a scale — or even a direction. Why UniBench has no overall rank, and what it shows instead.
date: 2026-09-26
category: methodology
series: start-here
part: 3
rank: 3
points:
  - The snapshot’s evaluations use {{fig:units}} different units, and {{fig:lower-better}} of them reward a lower number.
  - One report gives Inkling-Small a Brier score of {{obs:inkling-small-prophet-arena-brier-score-inkling-small-inkling-small}} (lower is better) and a Brier index of {{obs:inkling-small-forecastbench-no-search-brier-index-inkling-small-inkling-small}} (higher is better).
  - Charts compare within one report and one evaluation, where unit, direction and conditions match.
related:
  - models | Compare within one evaluation
  - evidence | Read the comparison rules
---

Every leaderboard eventually faces the same temptation: fold many results into one number and sort. It makes a tidy table. It also quietly assumes that the underlying scores share a scale, a direction and a comparable set of tasks. Across the benchmarks UniBench tracks, they don’t.

## Units are not interchangeable

The {{fig:evaluations}} evaluation variants in the snapshot report results in {{fig:units}} different units. Three examples, straight from the reports:

- GPT-5.6 Sol at {{obs:openai-gpt-5-6-2026-07-09--gdpval-aa-v2--gpt-5-6-sol}} on GDPval-AA v2 — an **Elo rating**, meaningful only relative to the other entrants it was matched against.
- DeepSeek V4.1 Flash at {{obs:deepseek-v4-1-flash-2026-09-10-codeforces-rating-instruct-deepseek-v4-1-flash-2026-09-10-deepseek-v4-1-flash}} on Codeforces — a competitive-programming **rating**.
- GPT-6 Astra at {{obs:openai-gpt-6-astra-2026-09-03--terminal-bench-4-0--gpt-6-astra}} on Terminal-Bench 4.0 — a **percentage** of tasks.

No arithmetic turns an Elo rating and a task success rate into one comparable quantity. Rescaling each to 0–100 first doesn’t fix that; it hides the choice of scale inside a formula.

## Direction flips, even under the same name

Direction matters as much as units. {{fig:lower-better}} evaluations in the snapshot reward a lower number: attack success rates, hallucination rates, a cost per rollout, a Brier score.

The Inkling-Small report shows how easily this trips a reader. It lists a Prophet Arena **Brier score** of {{obs:inkling-small-prophet-arena-brier-score-inkling-small-inkling-small}}, where lower is better, and a ForecastBench **Brier index** of {{obs:inkling-small-forecastbench-no-search-brier-index-inkling-small-inkling-small}}, where higher is better. Both measure forecasting, both say “Brier”, and they point in opposite directions on different scales.

## What UniBench shows instead

- **One report, one evaluation.** A chart compares observations that share a source and an exact evaluation identity, so the unit, direction and conditions match. The chart states which direction is better.
- **Native scales.** Percentage charts run from 0 to 100. Other units keep their reported scale from zero, and signed indices get a visible zero baseline.
- **No invented index.** When a publisher releases its own aggregate, such as an Artificial Analysis index, UniBench keeps it as that publisher’s evaluation, with its version. It does not recompute or extend it.

> [!NOTE] The Overview’s *Most-reported models* chart counts how many numeric results each model has. It measures reporting depth, not performance, and its subtitle says so.

## When you do need one number

Real decisions sometimes need a single answer. The honest route is to name the objective, choose the evaluations that measure it, and keep every weight visible. Frontier lab’s Scenario Studio works this way for workload arithmetic: every assumption is an input you set, and every formula is inspectable. Open it in [Frontier lab](/dashboard?view=frontier).

Next in this series: [Missing is a value](missing-is-a-value.md).

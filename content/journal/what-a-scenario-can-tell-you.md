---
title: What a scenario can — and can’t — tell you
dek: The Scenario chapter turns recorded scores into a hypothetical workload. Its arithmetic is short and fully visible; the conclusions it supports are narrow.
date: 2026-09-26
category: methodology
series: inside-pulse
part: 8
rank: 15
points:
  - The evidence gate is a position within one report’s recorded range for one evaluation — not a quality bar and not a success probability.
  - Calls, seconds and dollars are your own assumptions multiplied out. They are illustrations, not measurements or prices.
  - Nothing runs. The studio issues no model calls and infers no reliability.
related:
  - continuum#horizon | Open the Scenario chapter
  - frontier | Open Frontier lab
---

The last chapter of Frontier Pulse, [Scenario](/dashboard?view=continuum#v=4&act=horizon), asks a practical question: if I routed work using this evidence, what would the workload look like? Its own first line sets the terms: “Evidence gates select recorded observations. Your inputs determine a hypothetical workload—not a prediction of real model performance.” Here is everything it does, one step at a time.

## Start from one cohort

A scenario works on one report and one evaluation at a time — the cohort of cells that report published for that test. The studio opens on BankerToolBench in the MiniMax M3 report, which has four numeric cells: Claude Opus 4.7 at {{obs:minimax-m3-bankertoolbench-minimax-m3-claude-opus-4-7}}, MiniMax M3 at {{obs:minimax-m3-bankertoolbench-minimax-m3-minimax-m3}}, GPT-5.5 at {{obs:minimax-m3-bankertoolbench-minimax-m3-gpt-5-5}} and Gemini 3.1 Pro at {{obs:minimax-m3-bankertoolbench-minimax-m3-gemini-3-1-pro}}. Cells without a number never enter the arithmetic.

## The evidence gate

The gate is a percentage of the way through the cohort’s own range. When higher is better, the cutoff is the lowest value plus that share of the distance to the highest; when lower is better, it runs the other way. At the default of 35%, this cohort’s cutoff lands at about 72.0, so two cells pass: Claude Opus 4.7 and MiniMax M3.

Because the gate is relative, the same 35% means a different score in every cohort. It says where a cell sits among the models one report compared, nothing more. Tick *Require recorded conditions* and cells that carry no condition text drop out as well.

## From cells to call slots

Every work item gets a number of candidate calls and verification calls:

- **Candidates** are the fan-out, capped by how many cells passed the gate. If none pass, the scenario is blocked rather than guessing.
- **Base call slots** = work items × (candidates + verification calls).
- **Maximum with retries** = base call slots × (retry allowance + 1). Each retry repeats the entire work item.

The defaults are 12 work items, a fan-out of 2, one verification call and one retry: 12 × (2 + 1) gives 36 base call slots, and 72 with the retry. Three presets move these together:

| Preset | Fan-out | Verification calls | Retries |
| --- | --- | --- | --- |
| Lean | 1 | 0 | 0 |
| Verified (the defaults) | 2 | 1 | 1 |
| Redundant | 3 | 2 | 2 |

## Time and cost envelopes

Seconds and dollars come last and are the simplest part: the call slots multiplied by your *seconds per call* and *USD per call*, 8 seconds and $0.02 by default. That gives a serial-time envelope of 288–576 seconds and a cost envelope of $0.72–$1.44 for the example above.

> The studio’s own caption is exact: “Unit times and costs are editable illustrations—not measured latency or provider prices.”

For real rates, with their tiers and conditions, use [Fetch & pricing](/dashboard?view=live) and read [what an API price tells you](journal:what-an-api-price-tells-you).

## What it can’t tell you

- **Whether a model will succeed.** The gate line reads “score gate only; not a success probability.”
- **How reliable anything is.** “Hypothetical slots, not executed requests. No measured reliability is inferred.”
- **What running it would cost.** Unless you enter real unit rates, the envelope is illustrative, and even then it assumes every call costs the same.
- **Anything beyond this cohort.** Values are publisher-reported and not independently reproduced; a different report or evaluation is a different scenario.

What it does well is make assumptions explicit. Choose *Pin baseline A*, change one input, and the studio shows how the base call slots and the cost envelope moved. *Export policy + evidence* saves the assumptions, the eligible cells, the formula and these limits in one file.

> [!NOTE]
> Frontier lab has its own Scenario Studio beside the release registry and protocol workbench, for the same kind of what-if inside the dashboard.

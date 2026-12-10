---
title: Start here: UniBench in five minutes
dek: What UniBench is, how its three surfaces fit together, and the three house rules that keep every number attached to its evidence.
date: 2026-09-26
category: guide
series: start-here
part: 1
rank: 1
points:
  - UniBench keeps {{fig:observations}} publisher-reported score observations from {{fig:reports}} reports, each tied to its source, unit and conditions.
  - Frontier Pulse tells the story, the dashboard holds the workspaces, and the Journal explains the method.
  - Nothing is averaged across benchmarks, and a missing value is never drawn as a zero.
related:
  - dashboard | Open the Overview
  - frontier | Explore recent releases
---

Benchmarks are how the field argues about progress. But a single number travels badly: it leaves behind the version of the benchmark, the configuration of the model, the harness it ran in and the organization that chose to publish it. UniBench exists to keep that context attached.

## Three surfaces, one snapshot

**Frontier Pulse** is the home page: an interactive story in eight chapters that moves from the release registry down to individual score cells. **The dashboard** is where the work happens, with a workspace for each job, from comparing models to checking an official API price. **The Journal** — where you are now — holds essays like this one, a roundup of tracked releases and a generated digest for every imported report.

All three read the same local snapshot. The numbers in this article are not typed in by hand: each is computed from that snapshot when the page loads, and each links to the workspace where you can inspect the records behind it. Try one — {{fig:records}} is the size of the benchmark catalog.

## What is inside

- {{fig:records}} benchmark catalog records, classified into {{fig:domains}} capability domains and {{fig:capabilities}} detailed capabilities.
- {{fig:observations}} score observations from {{fig:reports}} source reports. {{fig:numeric}} carry a published number; {{fig:missing}} are cells a report leaves explicitly empty.
- {{fig:models}} exact model/configuration identities from {{fig:providers}} providers.
- {{fig:releases}} tracked frontier releases, {{fig:releases-scored}} of them with imported score observations.
- {{fig:prices}} entries in the official API pricing ledger and {{fig:reviews}} dated, version-scoped benchmark reviews.

These counts describe what has been collected, not the whole field. A benchmark or model that is missing from UniBench has simply not been imported.

## Three house rules

1. **A score belongs to its report.** Every value is publisher-reported and keeps its source, publication date and conditions. UniBench did not rerun the benchmarks, and it says so wherever a score appears.
2. **Units stay native.** Percentages, Elo ratings, Brier scores and indices are never blended into one rank. [Why we never average across benchmarks](never-average-across-benchmarks.md) explains the reasoning.
3. **Missing stays missing.** A cell without a number is drawn by what its report printed (hollow when not reported, dashed when plotted without a number, slashed when not applicable), never as a zero-length bar. [Missing is a value](missing-is-a-value.md) shows why that matters.

## Where to go

| If you want to… | Open |
| --- | --- |
| See what was released recently | [Frontier lab](/dashboard?view=frontier) or the [release roundup](journal:frontier-release-roundup) |
| Compare models on one evaluation | [Model scores](/dashboard?view=models) |
| Learn what a benchmark measures, and whether it has been reviewed | [Benchmark catalog](/dashboard?view=explore) and [Benchmark intelligence](/dashboard?view=reviews) |
| Find an official API price and its conditions | [Fetch & pricing](/dashboard?view=live) |
| Rehearse a multi-step evaluation plan | [Agent monitor](/dashboard?view=monitor) |

Anywhere in the dashboard, press **⌘K** (Ctrl K on Windows and Linux) to search workspaces, reports, models, Journal posts and every catalog record.

## What UniBench is not

It is not a live leaderboard, and it does not run models. Scores come from retrieved primary publications. Source monitoring can tell you that a page has changed, but it does not turn a changed page into new scores. The pricing ledger is a separate record of official rates, each with its own verification date.

Next in this series: [How to read a benchmark score in five questions](how-to-read-a-benchmark-score.md).

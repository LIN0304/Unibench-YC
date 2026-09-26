---
title: Trace a number to its source
dek: The Lineage chapter follows one cell back through four stages — publication, configuration, evaluation, original value. What each stage records, and what the trail does not prove.
date: 2026-09-26
category: methodology
series: inside-pulse
part: 4
rank: 11
points:
  - Four identities travel with every cell — the source report, the model configuration, the evaluation and the original value with its conditions.
  - An evaluation takes its identity from the report that published it — {{fig:evaluations}} evaluation variants across {{fig:reports}} reports, never merged by name alone.
  - A capture hash proves which page was read. It does not mean anyone reproduced the result.
related:
  - continuum#lineage | Open the Lineage chapter
  - models | Open the evidence ledger
---

Take one cell from the snapshot. In the MiniMax M3 report, Claude Opus 4.7 on BankerToolBench reads {{obs:minimax-m3-bankertoolbench-minimax-m3-claude-opus-4-7}}. On a leaderboard that number would stand alone. In Frontier Pulse’s [Lineage chapter](/dashboard?view=continuum#v=4&act=lineage) it sits at the end of a trail with four stops, and each stop is a record you can open.

> A number is not enough. Representation can change. Identity must not.

## 01 · Source: the publication

The trail starts with the report, not the model. Each of the {{fig:reports}} source reports is stored with its address, its publication date, the moment it was retrieved, the kind of document it is, a copy of the retrieved page kept in the repository, and that copy’s SHA-256 hash.

For this cell the source is MiniMax’s official model report, published on 1 June 2026 and retrieved on 7 September 2026. The record also carries a note that matters for anyone dating the result: the chart asset was revised on 19 June, later than the report’s displayed date. The date UniBench shows is therefore the publication date, not the date of any measurement.

## 02 · Configuration: the model

Next comes what was actually run. The snapshot holds {{fig:models}} model/configuration identities from {{fig:providers}} providers. A configuration is not just a model name: when a report runs the same model under different harnesses or settings, each one is its own identity, and its scores are never pooled. [How to read a benchmark score](journal:how-to-read-a-benchmark-score) shows how far apart two harnesses of one model can land.

## 03 · Evaluation: the protocol

Then the test. An evaluation takes its identity from the report that published it: BankerToolBench as MiniMax reported it is one evaluation, and a test with the same name in another publisher’s report is another. A shared name never merges them; the only identities shared between reports are evaluations that one publisher, OpenAI, reports in two of its own comparisons. That is why the snapshot counts {{fig:evaluations}} evaluation variants rather than a short list of benchmark names. Each one records whether higher or lower is better, and its unit. Here it is a score, and higher is better.

## 04 · Original cell: the value and its conditions

Last, the value itself, stored as the report printed it, with the conditions attached to it. For this cell the conditions are specific. The value was transcribed from the report’s own chart, the report defines task-specific harnesses in its footnotes, and the record warns against reading every 0–100 value on that chart as an accuracy percentage. The number is exact; what it measures is only as clear as the conditions allow.

## What the trail proves — and what it doesn’t

The four stops establish identity: which document, which configuration, which evaluation, which printed value. They let two people point at exactly the same cell, and let the dashboard open it again tomorrow.

They do not establish that the result is correct. As the chapter itself says, “recorded capture hashes identify artifacts, not independently reproduced evaluations.” Every value in the snapshot is publisher-reported, and UniBench labels it that way.

> [!NOTE]
> Open this cell in [Model scores](/dashboard?view=models&observation=minimax-m3-bankertoolbench-minimax-m3-claude-opus-4-7) to see the full record — source link, retrieval time, capture path and conditions — beside every other cell from the same report.

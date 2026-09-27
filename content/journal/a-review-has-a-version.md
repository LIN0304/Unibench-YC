---
title: A review has a version
dek: UniBench tracks {{fig:reviews}} dated Epoch AI benchmark reviews. Why each verdict applies to one version only — and why a benchmark called “Verified” hasn’t necessarily been verified.
date: 2026-09-26
category: methodology
rank: 6
points:
  - Of {{fig:reviews}} scoped reviews, {{fig:reviews-flawed}} found flaws, {{fig:reviews-verified}} verified the reviewed benchmark and {{fig:reviews-insufficient}} lacked the information for a verdict.
  - A verdict on WeirdML v2 says nothing about WeirdML v3.
  - A review judges a benchmark, not the models scored on it.
related:
  - reviews | Open Benchmark intelligence
  - explore | Browse the catalog
---

Scores tell you how models did on a benchmark. They don’t tell you whether the benchmark was any good. For that, UniBench keeps {{fig:reviews}} dated reviews by Epoch AI, each attached to the exact benchmark version it examined.

Of those reviews, {{fig:reviews-flawed}} reached a *Flawed* verdict, {{fig:reviews-verified}} reached *Verified* and {{fig:reviews-insufficient}} said there was *Not enough information* to decide. Here is how to read them.

## What a verdict means

Epoch’s rubric examines a sample of tasks — all of them for small benchmarks, otherwise 50 drawn at random, expanding to 100 when the error rate is borderline — and looks for defects that change scores. Its default threshold for *Flawed* is 20% of inspected tasks, or a grading problem at scale.

The verdicts are specific:

- **Verified** — the reviewed scope passes the threshold. Its limitations still apply.
- **Flawed** — Epoch found substantive issues that affect how results should be interpreted.
- **Not enough information** — Epoch explicitly reports too little evidence for either verdict. That is different from a benchmark that simply hasn’t been reviewed.

## A verdict belongs to one version

Epoch reviewed WeirdML v2 and accepted it as useful evidence of ML implementation under its fixed compute and feedback setup. WeirdML v3 has no review in the captured set, and it is a different test: its headline number is an effective trajectory score rather than raw accuracy. So in UniBench the v2 verdict appears beside v3 only as *related context* — never as a certification.

The same rule separates Terminal-Bench releases. Epoch’s *Flawed* verdict on Terminal-Bench 4.0.0 found publicly documented scoring defects in 30 of 66 tasks. Versions 2.0, 2.1, 3.0 and the Science track are separate scopes, and the 4.0.0 verdict does not transfer to them.

## “Verified” is sometimes just a name

Two benchmarks in the review set carry *Verified* in their names, and they received opposite verdicts. SWE-bench Verified — the name of its 500-task subset — was reviewed as **Flawed**, on the strength of published scoring audits and evidence of reward hacking. SimpleQA Verified was reviewed as **Verified**. The word in a benchmark’s name is a label chosen by its authors; the verdict is an independent reviewer’s conclusion.

## What a review is not

- **Not a model score.** A *Flawed* verdict on DeepSWE v1.1 doesn’t lower any model’s DeepSWE result. It tells you how much weight that version can bear.
- **Not a reliability weight.** UniBench keeps raw scores exactly as reported and never multiplies them by a review-based discount.
- **Not complete.** Epoch doesn’t review its own benchmarks, because of the conflict of interest. Most catalog records have no review in the captured set.

## Where to look

[Benchmark intelligence](/dashboard?view=reviews) lists the {{fig:research-records}} preserved research records and shows each review’s date, verdict, exact scope and captured source. Select a record to see whether a review applies to it exactly, belongs to a different version, or only concerns its benchmark family.

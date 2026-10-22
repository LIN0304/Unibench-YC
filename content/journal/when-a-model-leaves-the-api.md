---
title: When a model leaves the API
dek: Providers retire API models on their own schedules. How UniBench marks a model Unavailable without deleting it, why every change needs two checks, and why a date that has not been checked is never drawn as fact.
date: 2026-10-22
category: data
rank: 1
points:
  - Of {{fig:availability-models}} entries tracked on their makers’ own APIs (API model ids and the score configurations listed with them), {{fig:availability-unavailable}} are marked Unavailable. None of them is deleted.
  - “Unavailable” means retired or no longer listed, and nothing else. A price that cannot be matched says No listed rate.
  - A last-supported date is printed only when a provider prints one. Today that is {{fig:availability-last-supported}} entries.
related:
  - launches | Open Model releases
  - live | Open Fetch & pricing
---

A model card can outlive the model. The scores in a report stay true after the provider retires the API that produced them, but a reader who wants to run the model today needs to know it is gone. UniBench keeps both facts. The evidence stays where it was, and the model gains a status that says, in words, whether its maker’s API still serves it.

The status lives in the API availability record, in [Fetch & pricing](/dashboard?view=live&liveTab=availability). It tracks {{fig:availability-models}} entries on their makers’ own APIs: API model ids, and the score configurations listed with them. Each status comes from the providers’ own documentation (model lists, deprecation pages and changelogs) or, until the scheduled job has run, from sourced release history.

## Five states, in words

Every entry has exactly one state, and each state has its own words and glyphs, so none of them depends on a colour. Unavailable has two glyphs: one for retired, one for no longer listed.

- **Available** — {{fig:availability-available}} entries. The provider lists it and has announced no retirement.
- **Deprecated** — {{fig:availability-deprecated}} entries. The provider has said it will go. The words name the retirement date when one is published, “retirement not before” a date when that is all the provider commits to, or “retirement date not announced”.
- **Unavailable** — {{fig:availability-unavailable}} entries. Retired, or no longer listed. This is the only state the word Unavailable is used for.
- **Not checked** — {{fig:availability-not-checked}} entries. No documentation page has been read for it yet. Nothing is assumed in either direction.
- **Not an API model** — {{fig:availability-not-applicable}} score configurations: harnesses, base checkpoints and internal evaluation set-ups that were never sold as an API.

Unavailable is always qualified. It reads *Unavailable · retired 20 Apr 2026* when the provider printed the date, *Unavailable · no longer listed since* the first day the model was missing, or *Unavailable · retirement date not published*. Of the {{fig:availability-unavailable}} Unavailable entries, {{fig:availability-retired-dated}} have a published retirement date and {{fig:availability-retired-undated}} do not.

## Unavailable is not a price

The pricing ledger has its own word for an entry it cannot match to a public rate: **No listed rate**, as [What an API price tells you](what-an-api-price-tells-you.md) explains. A benchmark configuration can have no listed rate and never have been an API at all. Keeping the two words apart means one word has one meaning on every page.

## Two checks before anything changes

Once it is installed, a scheduled job reads the providers’ documentation every six hours. One reading never changes a status. A model moves into or out of Deprecated or Unavailable only when two consecutive successful readings of the same page, at least five hours apart, say the same thing. A page that fails to load, or whose layout no longer matches what the job expects, counts as a failure, not as a missing model.

The first reading of a change is held back until the second confirms it. A provider’s redesigned docs page cannot quietly retire a hundred models overnight, and every change that is recorded carries the snippet of the page that caused it.

Until the scheduled job’s first run, the record is seeded from sourced release history, and the API availability tab says so. Rows on partner platforms — {{fig:availability-platform}} of them, on Tinker and Vertex AI — are kept apart: a model leaving a partner’s platform says nothing about its maker’s own API.

## Unavailable, never deleted

A retired model keeps its card, its scores and its place in every chart. The status is added beside it; nothing is removed. The record also keeps models UniBench never scored: {{fig:availability-ledger-only}} Unavailable entries come from sourced release history alone. They appear on [Model releases](/dashboard?view=launches) and in the API availability tab with the retirement wording their provider published (an exact date, or a date the shutdown comes no earlier than), and they never get a Model Card, because there is no evidence to put on one.

A last-supported date is a different claim from a retirement date, and it is never inferred from one. UniBench prints it only when the provider’s own page prints it, which today is the case for {{fig:availability-last-supported}} entries.

## Dates are confirmed, unverified or absent

The same discipline applies to every date in the release history and in the benchmark version history. Each date comes from a source with a link, and a second, independent check decides how it is drawn.

- **Confirmed.** The second check agreed. The date is drawn solid and counted.
- **Unverified.** No second check has agreed yet. The date is drawn hollow, labelled “Unverified”, and left out of every count unless you turn on *Include unverified*, which then prints both numbers.
- **Rejected.** The sources disagree, or the check found the date unsupported. It is never drawn, only listed under “Sources disagree” or “Date not supported by its sources”.
- **Undated.** No date was found. The item sits after the dated ones, marked “No date found”.

The lifecycle record follows the same rule: {{fig:availability-unverified}} entries whose only lifecycle record is unverified history read *Not checked*, and the unverified date appears only inside their disclosure, prefixed “Unverified”.

## Where the survey stops

Release history was gathered provider by provider, each over a stated window. Outside a provider’s window, or for a provider with no survey at all, the [Model releases](/dashboard?view=launches) charts say *Not surveyed*. They never draw a zero there, because a zero would claim that nothing was released when nobody looked. Same-period comparisons are counts, compared as counts: “+2 releases” is a statement about what was found, not a share of a market. The [Benchmark graph](/dashboard?view=lineage) reads benchmark versions the same way: a confirmed version date is drawn solid on its timeline, an unverified one hollow, and an undated version follows the dated ones.

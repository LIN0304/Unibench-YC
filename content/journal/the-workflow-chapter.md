---
title: Keep authority separate: the Workflow chapter
dek: Chapter 06 plays a six-step task, from intent to commit, as a local simulation. Its point is structural — an independent check stands between doing the work and releasing it.
date: 2026-09-26
category: methodology
series: inside-pulse
part: 5
rank: 12
points:
  - Six steps — Intent, Plan, Route, Execute, Verify, Commit. Only Verify is independent, and a failed gate blocks the commit.
  - Nothing runs. Execute issues no API calls, and Commit only records a local transition.
  - Routing attaches evidence to a model choice; where suitability is unknown, it stays unknown.
related:
  - continuum#workflow | Open the Workflow chapter
  - monitor | Plan a task in Agent monitor
---

Most of Frontier Pulse is about reading evidence. The [Workflow chapter](/dashboard?view=continuum#v=4&act=workflow) asks what happens next, when a person or an agent acts on it. Its badge says what it is — *local simulation · no model calls* — and its standfirst says what to do with it: “Play the process. Break the verifier. Inspect the retry. Keep authority separate.”

## Six steps, one independent check

The chapter lays out six stages. Five are labelled *Contract*; one, Verify, is labelled *Independent*. Select any stage to read its responsibility. These are the chapter’s own descriptions:

1. **Intent** — “Define the outcome, constraints, and authority boundary before choosing a model.”
2. **Plan** — “Decompose the task into dependencies, typed inputs and outputs, and independent acceptance criteria.”
3. **Route** — “Attach task-relevant evidence to a proposed model choice. Unknown suitability remains unknown.”
4. **Execute** — “Demonstration only: this state issues no API calls and performs no external actions.”
5. **Verify** — “Check the artifact against an independent frozen contract. A failed gate blocks commit.”
6. **Commit** — “In production this would require release authority. Here it only records a local simulated transition.”

The order matters. The acceptance criteria are written in Plan, before anything runs, and Verify checks against that frozen contract rather than against whatever Execute produced. The step that does the work never grades it, and the step that releases it needs its own authority.

## Break the verifier

*Play simulation* walks the six steps; *Single step* advances one at a time. Tick **Fail the verification gate** and play again: the run reaches Verify, the stage turns to *Gate failed*, the run status becomes *Blocked*, and Commit never happens.

*Retry verification* then sends the run back to Verify as attempt two, and the trace records the request. Every transition appears in the local event trace in one format — sequence, step, status, attempt — so a blocked run and its retry read as a plain record, not a story told afterwards.

## Evidence at the routing step

Route is where the rest of Frontier Pulse feeds in. It attaches recorded evidence to a proposed model choice, and it keeps gaps visible: if the snapshot has no cell for a model on the kind of task at hand, suitability is unknown, not assumed. [Missing is a value](journal:missing-is-a-value) makes the same argument for scores, and [what a scenario can tell you](journal:what-a-scenario-can-tell-you) shows how far recorded scores can, and can’t, carry a routing decision.

> [!NOTE]
> The [Agent monitor](/dashboard?view=monitor) turns the same structure into a planning workspace — dependencies, routes and rehearsals for a multi-step task. It is also a local, deterministic simulation, with no connected model executor.

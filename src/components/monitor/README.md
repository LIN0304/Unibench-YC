# Agent Monitor

`AgentMonitor` is a self-contained mission planner and local dependency simulation. It does not call a model provider, execute generated tasks, or schedule background jobs.

The `atlas-skills/1.0` planner has three deterministic templates: evidence research, full-stack delivery, and interactive visualization. Each produces eight steps with a concrete output, acceptance criterion, capability domains, and acyclic dependencies. The entered goal is attached to the first step's scope contract. Generation is template expansion, not semantic decomposition by an external agent.

## Routing methodology

All comparisons are scoped to the selected source report. The planner selects evaluation variants in the step's capability domains. Each variant is ranked separately in its native direction. It never averages percentages, Elo, durations, or raw scores across protocols.

A variant needs at least two distinct models with one finite numeric observation each. Ambiguous duplicate model cells and singleton comparisons are excluded. Ties receive their average ordinal rank. The rank index ranges from 0 to 100.

- **Rank index:** mean of the candidate's observed within-variant rank indices.
- **Coverage:** ranked variants observed for the candidate / comparative variants available for the step.
- **Routing index:** rank index multiplied by coverage. This gives missing evidence no credit without replacing the missing source score with zero.
- **Capability mode:** descending routing index, then coverage and stable model name.
- **Value mode:** descending routing index / scenario USD cost. Missing, negative, non-finite, and zero total costs are ineligible; unpriced candidates remain visible.

Cross-model configuration differences may still limit comparability within a report. The exact source conditions and native values remain inspectable in the Evidence tab. Selecting a candidate opens its original observations, including non-numeric publisher labels. These indices are routing heuristics, not measured task success or calibrated probabilities.

## Scenario costs

Input and output rates are user-entered USD per million tokens, with no fetched or invented provider pricing. Every step uses the entered input/output token workload. The base plan cost sums one assigned-model cost per step. Simulated-attempt cost includes every started attempt, including retries. Unpriced future steps do not erase a known attempted cost; any attempted step with unknown cost keeps the attempted total unpriced. A fresh simulation has zero attempted cost. Neither total is a provider charge.

## Simulation state

A step starts only after all dependencies succeed and completes after three 900ms simulation ticks. Independent branches may run together. Injecting failure marks one running step failed, blocks its descendants and pauses advancement. Retry requeues that step and blocked descendants; previously successful steps stay complete. Reset clears simulation state and unlocks routing inputs.

Simulation timers, diagram packets, running-edge dashes and the running-step glow pause while the simulation is paused, failed, offscreen or in a hidden tab. Selecting a step highlights its declared dependencies and dependents (drawn along each edge's direction, the rest dimmed); the inspector states the same lineage as Depends on and Unblocks. Reduced motion — the system preference or the dashboard's Motion switch — removes packet flow, edge drawing and transitions; readable step states and the static highlight remain. The dependency graph offers button-based selection. Desktop uses a folded four-column layout with all eight steps visible beside a persistent inspector. Narrow screens use a vertical fork-and-join layout with the same dependency edges; selecting a node opens a native detail sheet. Step, Routing, and Evidence tabs support arrow-key navigation, and closing a sheet restores focus to its trigger.

Follow execution is an explicit toggle. It tracks the failed or active step, then the last completed step. Manual node or candidate selection disables following so execution cannot replace an inspection in progress.

Edit mission opens the goal, versioned skill template, and source-report controls in a native dialog. Scenario rates opens workload and model-rate inputs separately. Generate plan applies the goal and skill draft and resets simulation; source and routing-mode changes apply immediately before any attempt. After attempts begin, routing and rate inputs stay locked until Reset. Dialogs support Escape and native focus containment.

## Validation

`npx vitest run tests/task-plan.test.ts tests/mission-layout.test.ts` covers protocol direction, tied ranks, missing observations, source/domain isolation, ambiguous duplicate cells, singleton exclusions, scenario costs, branching dependencies, injected failures, retries state immutability, complete graph topology, responsive node bounds, and collision-free layouts. `npm run typecheck` checks component integration. `npx playwright test tests/e2e/monitor.spec.ts` verifies route selection, scenario editing and export, failure/retry, explicit following, hidden/offscreen suspension, full graph bounds at 320/375/1440px, readable typography, dialog focus restoration, and light/reduced-motion themes. `npx playwright test tests/e2e/ops-motion.spec.ts` checks the selection lineage and that running motion stops when the simulation pauses or fails, with motion on and under both reduced-motion sources.

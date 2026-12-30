# Agent monitor, _Everything_

One job done by several agents, live (`/dashboard?view=monitor&depth=full`). The _Simple_ page is `src/agents/AgentsPage.tsx`; both read the same job, the same clock and the same scores.

## Where it comes from

| What                                                                      | Where                                       |
| ------------------------------------------------------------------------- | ------------------------------------------- |
| The jobs: steps, who does them, what a rehearsal does and says            | `data/router/start.json`                    |
| Who gets a step, by score or by value, and why                            | `src/agents/routing.ts` (`teamOf`)          |
| The reason in a sentence; what both ways cost                             | `src/agents/why.ts`, `src/agents/cost.ts`   |
| A job as a play: when each step starts and ends, its tries, its models    | `src/agents/play.ts` (`rehearse`, `playOf`) |
| The clock, kept in a ref: pictures read it for every frame                | `src/agents/clock.ts`                       |
| What is so at one moment: every step's state, the headline, what was said | `src/lib/taskPlan.ts`                       |
| Where things stand in the pictures                                        | `missionLayout.ts`                          |
| The pictures themselves, on the picture engine of `src/pulse/player.ts`   | `missionPictures.ts`                        |

**A rehearsal is called a rehearsal.** Who gets a step follows the real scores; how much each step does, and its lines, are made up. No model is called. With the [local server](../../../docs/LOCAL.md) the same page follows a real run, drawn from what really happened.

## The page

- **The headline** says what goes on now, on one line of one height.
- **Best score or best value**: how the models are chosen, and whose they are. It is the owner's one rule, kept where the scores are ([the rule](../../../docs/LOCAL.md#two-ways-to-choose)).
- **What it costs** (`MissionCost.tsx`): the same job with both teams, each column as high as its cost. A press takes that way; how far below the best is still good enough can be changed.
- **The map** (`MissionGraph.tsx`): a lane for each agent. The row where someone works is open and shows each thing done as a cell; a finished row folds to one line with its result.
- **Who uses what**: each thing done flies from its agent to Search, Read, Run or Write. One agent can be followed alone.
- **The room** (`MissionRoom.tsx`): the last things handed over, who is at it, and _Approve_.
- **The lanes** (`RunLedger.tsx`): when each agent was at work. A failed try keeps its place in front of the one that took over.
- **A step, opened** (`MissionInspector.tsx`): beside the map from 940 px on, a sheet below that. What it did, why this model, and the way to the scores.

In a rehearsal a step can be given to another model or made to fail. A failed step goes to the next best model by itself. Both hold for this page only: the owner's scores stay as they are. A step that is done already is seen again from its beginning when it is made to fail. A real run cannot be steered, only approved and stopped, and has neither the switch nor the cost picture: its team was chosen when it began.

## Rules

- **Every part tells of the same moment.** React hears of the clock only when `momentOf` changes; a moment is kept with the play it belongs to, so words never mix two plans.
- **Nothing pushes anything about.** Each part has its height from the start, whatever is said in it.
- **It waits.** Nothing passes the reader's own step without their yes.
- **Stopped is still.** What beats is paused with the clock and out of view. Without motion the job stands done, and every moment can be read with the slider.
- The names of the reader's scores and models are the Score router's; nothing here keeps its own list.

_Export plan_ writes `unibench-plan.json` (`unibench-plan/2`), which says whether it is a rehearsal or a real run.

## Checks

```sh
npx vitest run tests/task-plan.test.ts tests/mission-layout.test.ts tests/router.test.ts tests/router-cost.test.ts
npx playwright test tests/e2e/monitor.spec.ts tests/e2e/monitor-upgrade.spec.ts tests/e2e/agents.spec.ts
```

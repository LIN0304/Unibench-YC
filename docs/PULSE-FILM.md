# Frontier Pulse: the film

`/pulse` tells how AI got better in one scroll. One picture is pinned over the whole window, small cards of words pass over it, and the scroll is the clock. The eight chapters that stood here before are Pulse studio, at `/pulse/studio` and in the dashboard; every link saved into them still opens them.

## One set of marks

The picture has at most 1,400 marks, and they are the same ones from the first screen to the last. Each exam result is one mark. When the scene changes, the marks keep their identity and take another job:

| Scene               | A cell is             | What it shows                                                   |
| ------------------- | --------------------- | --------------------------------------------------------------- |
| Landscape           | one exam result       | its height is its score                                         |
| Wall                | one exam result       | the colour turns to the company that made the model             |
| One model           | one exam              | the newest model that sat all ten; each cell fills to its score |
| Ten blocks          | one point             | the best score so far, month by month since ChatGPT             |
| Who got there first | one point             | the same points, sorted by the company that reached them first  |
| Every model         | one model             | release day against score, with the best so far as a stair      |
| Open and closed     | one model             | how many months the best model you can download is behind       |
| Ten charts          | one model             | the same climb in every exam                                    |
| Ribbons             | one ribbon is an exam | who holds each record at the end of a year                      |
| Full marks          | one point             | the exams that have a perfect score                             |
| Time                | one model             | METR: how long a job a model can finish, with its range         |
| Since ChatGPT       | one release           | every model, month by month, live                               |

## How it is built

| File                               | What it does                                                                                                                                        |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/pulse/source.ts`, `data.json` | The figures, copied from the model space's own file by `node scripts/build-front.mjs`. `npm run check:data` fails when they differ.                 |
| `src/pulse/film.ts`                | Facts worked out of them: who took each point first, who held a record on a day, how far open models are behind. Nothing is averaged or estimated.  |
| `src/pulse/beats.ts`               | The words, in order, and which part of its scene's clock runs while each is read. Every number in them is computed.                                 |
| `src/pulse/scenes.ts`              | For each scene: where every mark stands (a `Sheet`), the lines and labels around them, and what a mark says when it is touched.                     |
| `src/pulse/sheet.ts`               | The sheet itself and the sum that moves a mark from one to the next. The shader and the pointer use the same one.                                   |
| `src/pulse/marks.ts`               | The painter: one instanced WebGL 2 draw of the site's hexagon (`src/lib/crystalGlsl.ts`). Without WebGL the same marks are drawn on a plain canvas. |
| `src/pulse/stage.ts`               | The engine: scroll in, picture out.                                                                                                                 |
| `src/pulse/Film.tsx`, `film.css`   | The page: cards, title, key, exam switch, menu, the plate of a touched cell, the end.                                                               |

The sidebar is `src/components/SiteNav.tsx`: the dashboard's folders as plain links, a rail from 1,101 px and a drawer below that. Both menus read one list, `src/lib/pages.ts`, and share the folders' own sheet, `src/cosmic/topics.css`, so a page added there appears in both.

## Rules

- **The scroll is the only clock.** Scrolling back plays the film backwards, and the same place always shows the same picture. Two scenes also move on their own, the landscape and the ribbons, and they rest after 30 seconds without a touch. A picture that does not change draws nothing.
- **A beat** is a card and its time: the card comes in, the marks move over during the first half screen, then the scene's clock runs until the next card. `momentAt` is that whole rule.
- **Motion reduced**, by the system or by the switch in the bar: each scene stands finished as soon as its card arrives.
- **Colours** belong to companies and never change: Anthropic, OpenAI and Google, who took nearly every point, and one grey for everyone else. Open and closed models have two colours of their own.
- **Nothing is dragged.** Another exam is chosen with two buttons or a list; a cell is touched for its name.
- **The page reads without the picture.** Every claim is in a card, and the ten exams with their best scores are in a table at the end.
- Models nobody outside can use are left out, as everywhere on the site.

Sources: Epoch AI (CC BY 4.0) for the exams, METR (CC BY 4.0) for the length of jobs, and the site's own list of releases.

Tests: `tests/pulse-film.test.ts` (facts, words, clock, places of the marks at three sizes) and `tests/e2e/pulse-film.spec.ts` (fit at four widths, scroll, menu, exam switch, touch, reduced motion, rest, no WebGL, links).

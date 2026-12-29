/*
 * What the Frontier Pulse film draws, from the same file as the model space.
 * scripts/build-front.mjs writes data.json with it when the data changes; the
 * page loads those few kilobytes. tests/pulse-film.test.ts fails when
 * data.json no longer says what this file says.
 */
import { models, readAt, tests } from "../space/data";

const run = models.filter(({ scores }) => Object.keys(scores).length > 0);

export const pulseData = {
  readAt,
  exams: tests.map(({ id, label, name, what, url }) => ({
    ...{ id, label, name, what, url },
  })),
  /**
   * One line for each model, oldest first: name, maker, release day, "open"
   * when anyone can download it, METR's minutes with their range, then its
   * percent on each exam. An empty place is a number nobody published.
   */
  models: run.map((m) =>
    [
      m.name,
      m.maker,
      m.date,
      m.open ? "open" : "",
      m.minutes?.join("~") ?? "",
      ...tests.map(({ id }) => m.scores[id]?.[0] ?? ""),
    ].join("|"),
  ),
};

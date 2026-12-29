/*
 * What the Leaderboard says, worked out from the model space's own file:
 * Epoch AI's scores with their standard errors, and the makers' prices.
 * Nothing is averaged across exams and nothing missing is filled in: a model
 * is only ever set against others in an exam both of them sat.
 */
import {
  LAST,
  dateOf,
  dayOf,
  models as every,
  shortName,
  tests,
} from "../space/data";
import type { SpaceModel, TestId } from "../space/data";

export type { SpaceModel, TestId };
export { tests };

/** 95 in 100 times the true score lies this many standard errors around. */
const SURE = 1.96;
export const tested = (model: SpaceModel) =>
  Object.keys(model.scores).length > 0;

/* ---- Places in one exam ------------------------------------------------- */
export interface Standing {
  model: SpaceModel;
  score: number;
  /** Half the width of its 95% interval; null where none is published. */
  give: number | null;
  /** By the score alone; equal scores share a place. */
  place: number;
  /** The best and the worst place its interval leaves open. */
  best: number;
  worst: number;
}
/** The models of a field that sat an exam, best first. */
export function standings(test: TestId, field: readonly SpaceModel[]) {
  const sat = field
    .filter((model) => model.scores[test])
    .map((model) => {
      const [score, error] = model.scores[test]!;
      const give = error === null ? null : error * SURE;
      return {
        model,
        score,
        give,
        low: score - (give ?? 0),
        high: score + (give ?? 0),
      };
    })
    .sort((a, b) => b.score - a.score || b.model.day - a.model.day);
  return sat.map(({ model, score, give, low, high }): Standing => {
    const place = 1 + sat.filter((other) => other.score > score).length;
    return {
      ...{ model, score, give, place },
      best: 1 + sat.filter((other) => other.low > high).length,
      worst: Math.max(place, sat.filter((other) => other.high >= low).length),
    };
  });
}

/* ---- Battles ------------------------------------------------------------ */
export interface Battle {
  won: number;
  lost: number;
  tied: number;
}
/** Two models meet in every exam both sat; the higher score wins. */
export function battle(a: SpaceModel, b: SpaceModel): Battle {
  const met = { won: 0, lost: 0, tied: 0 };
  for (const { id } of tests) {
    const [ours, theirs] = [a.scores[id], b.scores[id]];
    if (!ours || !theirs) continue;
    if (ours[0] > theirs[0]) met.won += 1;
    else if (ours[0] < theirs[0]) met.lost += 1;
    else met.tied += 1;
  }
  return met;
}
export const fought = ({ won, lost, tied }: Battle) => won + lost + tied;
/** A tie is half a win for both. */
export const shareOf = (met: Battle) =>
  fought(met) ? (met.won + met.tied / 2) / fought(met) : null;

export interface Fighter {
  model: SpaceModel;
  share: number;
  battles: number;
}
/** Everyone against everyone, by the share of battles won. */
export const fighters = (field: readonly SpaceModel[]): Fighter[] =>
  field
    .filter(tested)
    .map((model) => {
      const all = { won: 0, lost: 0, tied: 0 };
      for (const other of field)
        if (other !== model) {
          const met = battle(model, other);
          all.won += met.won;
          all.lost += met.lost;
          all.tied += met.tied;
        }
      return { model, share: shareOf(all) ?? 0, battles: fought(all) };
    })
    .sort((a, b) => b.share - a.share || b.model.day - a.model.day);

/* ---- The race of the companies ------------------------------------------ */
export interface Leg {
  /** The last day it counts. */
  day: number;
  label: string;
  /** Companies by their best score so far, best first. */
  order: { maker: string; score: number; model: SpaceModel }[];
}
/** One leg for each quarter since an exam has its first result. */
export function race(test: TestId): Leg[] {
  const runs = every.filter((model) => model.scores[test]);
  if (!runs.length) return [];
  const best = new Map<string, { score: number; model: SpaceModel }>();
  const legs: Leg[] = [];
  const first = dateOf(runs[0].day);
  let [year, quarter] = [
    Number(first.slice(0, 4)),
    Math.floor((Number(first.slice(5, 7)) - 1) / 3),
  ];
  let next = 0;
  for (;;) {
    const ends = dayOf(
      quarter === 3
        ? `${year + 1}-01-01`
        : `${year}-${String(quarter * 3 + 4).padStart(2, "0")}-01`,
    );
    while (next < runs.length && runs[next].day < ends) {
      const model = runs[next];
      const score = model.scores[test]![0];
      // Who came first keeps the place when another only draws level.
      if (score > (best.get(model.maker)?.score ?? -1))
        best.set(model.maker, { score, model });
      next += 1;
    }
    legs.push({
      day: Math.min(ends - 1, LAST),
      label: `Q${quarter + 1} ${year}`,
      order: [...best]
        .map(([maker, run]) => ({ maker, ...run }))
        .sort((a, b) => b.score - a.score || a.model.day - b.model.day),
    });
    if (ends > LAST) return legs;
    [year, quarter] = quarter === 3 ? [year + 1, 0] : [year, quarter + 1];
  }
}

/* ---- Score for the money ------------------------------------------------ */
export interface Deal {
  model: SpaceModel;
  score: number;
  /** Dollars for a million tokens written. */
  price: number;
  /** One that costs no more and scores no less, the best of them. */
  beatenBy: SpaceModel | null;
}
export function deals(test: TestId, field: readonly SpaceModel[]): Deal[] {
  const sold = field
    .filter((model) => model.scores[test] && model.price)
    .map((model) => ({
      model,
      score: model.scores[test]![0],
      price: model.price![0],
    }))
    .sort((a, b) => a.price - b.price || b.score - a.score);
  return sold.map((deal) => ({
    ...deal,
    beatenBy:
      sold
        .filter(
          ({ price, score }) =>
            price <= deal.price &&
            score >= deal.score &&
            (price < deal.price || score > deal.score),
        )
        .sort((a, b) => b.score - a.score || a.price - b.price)[0]?.model ??
      null,
  }));
}

/* ---- Words -------------------------------------------------------------- */
export const nameOf = (model: SpaceModel) => shortName(model.name);
export const percent = (score: number) =>
  `${score >= 99.95 || Number.isInteger(score) ? Math.round(score) : score.toFixed(1)}%`;
export const dollars = (price: number) =>
  `$${price < 10 && !Number.isInteger(price) ? price.toFixed(2) : price}`;
const NUMBERS = "no one two three four five six seven eight nine ten".split(
  " ",
);
export const count = (n: number) => NUMBERS[n] ?? String(n);
const num = (n: number) => n.toLocaleString("en-US");
const plural = (n: number, one: string, many = `${one}s`) =>
  `${count(n)} ${n === 1 ? one : many}`;
const upper = (text: string) => text[0].toUpperCase() + text.slice(1);
/** "A", "A and B", "A, B and 3 more". */
const listed = (names: string[]) =>
  names.length < 3
    ? names.join(" and ")
    : `${names[0]}, ${names[1]} and ${count(names.length - 2)} more`;

const partOf = (times: number) => {
  const n = Math.round(times);
  if (n < 2) return "less money";
  const parts = ["half", "a third of", "a quarter of", "a fifth of"];
  return `${parts[n - 2] ?? `1/${n} of`} the price`;
};

export interface Finding {
  /** The one number of the picture, large, and what it counts. */
  figure: string;
  unit: string;
  head: string;
  body: string;
}
const NOTHING = { figure: "", unit: "", body: "" };
/** An exam in the middle of a sentence. */
export const examWords = (test: TestId) =>
  test === "game"
    ? "the unknown game"
    : tests.find((one) => one.id === test)!.label.toLowerCase();
export type PictureId =
  | "rank"
  | "exams"
  | "battles"
  | "race"
  | "value"
  | "duel";
export interface Asked {
  field: readonly SpaceModel[];
  test: TestId;
  pair: readonly [SpaceModel, SpaceModel];
}

/** What a picture shows, said first. Every number is counted here. */
export function finding(id: PictureId, { field, test, pair }: Asked): Finding {
  const exam = examWords(test);
  if (id === "rank") {
    const table = standings(test, field);
    if (!table.length)
      return { ...NOTHING, head: `Nobody new has sat ${exam} yet.` };
    const ahead = table.filter(({ place }) => place === 1);
    const others = table.filter(({ place, best }) => place > 1 && best === 1);
    return {
      figure: percent(ahead[0].score),
      unit: "the best score",
      head:
        ahead.length === 1
          ? `${nameOf(ahead[0].model)} is first in ${exam}.`
          : `${upper(plural(ahead.length, "model"))} share first place in ${exam}.`,
      body: others.length
        ? `It is not certain. ${listed(others.map(({ model }) => nameOf(model)))} could be first too, within the margin of error.`
        : "No other model comes that far, even within its margin of error.",
    };
  }
  if (id === "exams") {
    const leads = new Map<SpaceModel, number>();
    for (const one of tests)
      for (const { model, place } of standings(one.id, field))
        if (place === 1) leads.set(model, (leads.get(model) ?? 0) + 1);
    const [[top, n] = [null, 0]] = [...leads].sort((a, b) => b[1] - a[1]);
    const sat = field.reduce(
      (sum, model) => sum + Object.keys(model.scores).length,
      0,
    );
    return {
      figure: String(sat),
      unit: "results",
      head: top
        ? `${nameOf(top)} is first in ${count(n)} of ${count(tests.length)} exams.`
        : "No results yet.",
      body: "A brighter cell is a higher score in that exam. An empty cell means nobody has tested it.",
    };
  }
  if (id === "battles") {
    const all = fighters(field);
    const [top] = all;
    return {
      figure: num(all.reduce((sum, { battles }) => sum + battles, 0) / 2),
      unit: "battles",
      head: top
        ? `${nameOf(top.model)} wins ${Math.round(top.share * 100)}% of its battles.`
        : "No battles yet.",
      body: `${top && Object.keys(top.model.scores).length < tests.length ? `It has sat ${count(Object.keys(top.model.scores).length)} of the ${count(tests.length)} so far. ` : ""}Two models meet in every exam both sat, and the higher score wins. A bright cell means the model on the left wins.`,
    };
  }
  if (id === "race") {
    const legs = race(test);
    const now = legs.at(-1)?.order[0];
    if (!now) return { ...NOTHING, head: "No results yet." };
    const led = new Map<string, number>();
    for (const { order } of legs)
      led.set(order[0].maker, (led.get(order[0].maker) ?? 0) + 1);
    const [most, n] = [...led].sort((a, b) => b[1] - a[1])[0];
    return {
      figure: percent(now.score),
      unit: "the lead now",
      head: `${now.maker} leads ${exam} now.`,
      body:
        n === legs.length
          ? `It has led in every quarter since ${legs[0].label}.`
          : `${most} led at the end of ${count(n)} of ${count(legs.length)} quarters. A company's best model so far counts.`,
    };
  }
  if (id === "value") {
    const all = deals(test, field);
    if (!all.length) return { ...NOTHING, head: "No prices yet." };
    const top = [...all].sort(
      (a, b) => b.score - a.score || a.price - b.price,
    )[0];
    const near = all.find(({ score }) => score >= top.score - 5)!;
    const beaten = all.filter(({ beatenBy }) => beatenBy).length;
    const times = top.price / near.price;
    const gap = Math.ceil((top.score - near.score) * 10) / 10;
    return {
      figure: dollars(near.price),
      unit: "a million tokens",
      head:
        near === top || times < 1.2
          ? `${nameOf(top.model)} is the best, at ${dollars(top.price)}.`
          : gap <= 0
            ? `${nameOf(near.model)} is as good as the best for ${partOf(times)}.`
            : `${nameOf(near.model)} comes within ${gap} points of the best for ${partOf(times)}.`,
      body: `The steps are the best score you can get for the money. ${upper(count(beaten))} of ${count(all.length)} models ${beaten === 1 ? "is" : "are"} beaten by one that costs no more. Press a cell to see which.`,
    };
  }
  const [a, b] = pair;
  const { won, lost, tied } = battle(a, b);
  const all = won + lost + tied;
  const [winner, loser] = won >= lost ? [a, b] : [b, a];
  return {
    figure: all ? `${won}-${lost}` : "",
    unit: "exams won",
    head: !all
      ? `${nameOf(a)} and ${nameOf(b)} never sat the same exam.`
      : won === lost
        ? `${nameOf(a)} and ${nameOf(b)} are level.`
        : `${nameOf(winner)} beats ${nameOf(loser)}, ${Math.max(won, lost)} to ${Math.min(won, lost)}.`,
    body: `They both sat ${plural(all, "exam")}${tied ? `, and ${count(tied)} ${tied === 1 ? "was a tie" : "were ties"}` : ""}. A corner is an exam, from 0% in the middle to 100% at the edge. Colour shows who is ahead there.`,
  };
}

/* ---- The same picture as a table ---------------------------------------- */
export interface Table {
  heads: string[];
  rows: { key: string; cells: string[] }[];
}
const placeWords = ({ place, best, worst }: Standing) =>
  best === worst ? `${place}` : `${place} (${best} to ${worst})`;
export function tableOf(id: PictureId, { field, test, pair }: Asked): Table {
  if (id === "rank")
    return {
      heads: ["Place", "Model", "Score"],
      rows: standings(test, field).map((one) => ({
        key: one.model.name,
        cells: [
          placeWords(one),
          nameOf(one.model),
          `${percent(one.score)}${one.give === null ? "" : ` ± ${one.give.toFixed(1)}`}`,
        ],
      })),
    };
  if (id === "exams")
    return {
      heads: ["Exam", "First", "Score"],
      rows: tests.map((one) => {
        const first = standings(one.id, field).filter(
          ({ place }) => place === 1,
        );
        return {
          key: one.id,
          cells: [
            one.label,
            first.length ? listed(first.map(({ model }) => nameOf(model))) : "",
            first.length ? percent(first[0].score) : "Not tested",
          ],
        };
      }),
    };
  if (id === "battles")
    return {
      heads: ["Model", "Wins", "Battles"],
      rows: fighters(field).map(({ model, share, battles }) => ({
        key: model.name,
        cells: [nameOf(model), `${Math.round(share * 100)}%`, num(battles)],
      })),
    };
  if (id === "race")
    return {
      heads: ["Quarter", "First", "Score"],
      rows: race(test)
        .map(({ label, order: [first] }) => ({
          key: label,
          cells: [
            label,
            `${first.maker}, ${nameOf(first.model)}`,
            percent(first.score),
          ],
        }))
        .reverse(),
    };
  if (id === "value")
    return {
      heads: ["Model", "Price", "Score"],
      rows: deals(test, field).map(({ model, price, score }) => ({
        key: model.name,
        cells: [nameOf(model), dollars(price), percent(score)],
      })),
    };
  return {
    heads: ["Exam", ...pair.map(nameOf)],
    rows: tests.map((one) => ({
      key: one.id,
      cells: [
        one.label,
        ...pair.map(({ scores }) =>
          scores[one.id] ? percent(scores[one.id]![0]) : "Not tested",
        ),
      ],
    })),
  };
}

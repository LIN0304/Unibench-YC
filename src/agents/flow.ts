/*
 * Who gets what, as streams of cells: each kind of work runs to the model
 * that has the best score for it now. A model keeps its colour.
 */
import { PARTS } from "../lib/inks";
import { MUTED, RULE, STRONG } from "../pulse/pen";
import { STRIDE, Sheet, clamp, rgbOf } from "../pulse/sheet";
import { PAD } from "../pulse/CellStage";
import type { Label, Picture, Told } from "../pulse/CellStage";
import type { Room } from "./pictures";
import { kinds, teamOf } from "./routing";
import type { Settings, Source } from "./routing";

const STREAM = 11;
export const modelInk = (settings: Settings, id: string) =>
  PARTS[
    Math.max(
      0,
      settings.models.findIndex((model) => model.id === id),
    ) % PARTS.length
  ];
export const sourceWords: Record<Source, string> = {
  yours: "your score",
  public: "public test",
  lead: "no score yet",
};

export function flowOf(settings: Settings, { w, h, wide }: Room): Picture {
  const sheet = new Sheet();
  const said = new Map<number, Told>();
  const labels: Label[] = [];
  const team = teamOf(settings);
  const jobs = kinds.map((kind) => {
    const ranked = team[kind.id];
    return { kind, ...ranked, first: ranked.models[0] };
  });
  const winners = settings.models.filter((model) =>
    jobs.some(({ first }) => first?.id === model.id),
  );
  const [x0, x1] = [wide ? 176 : 96, w - (wide ? 236 : 146)];
  const down = (i: number, n: number, gap: number) =>
    h / 2 + (i - (n - 1) / 2) * gap;
  const near = Math.min(wide ? 74 : 62, h / kinds.length);
  const far = Math.min(wide ? 150 : 104, h / Math.max(1, winners.length));
  const big = Math.min(wide ? 30 : 24, far * 0.42);
  const streams = jobs.flatMap((job, i) => {
    const place = winners.findIndex(({ id }) => id === job.first?.id);
    if (place < 0) return [];
    const mine = jobs.filter(({ first }) => first?.id === job.first!.id);
    // They come in side by side, not all in one point.
    const spread = (mine.indexOf(job) - (mine.length - 1) / 2) * big * 0.5;
    return [
      {
        ink: modelInk(settings, job.first!.id),
        from: [x0, down(i, kinds.length, near)] as const,
        to: [
          x1 - big * 0.7,
          down(place, winners.length, far) + spread,
        ] as const,
      },
    ];
  });
  const spot = ({ from, to }: (typeof streams)[number], t: number) => {
    const s = t * t * (3 - 2 * t);
    return [
      from[0] + (to[0] - from[0]) * t,
      from[1] + (to[1] - from[1]) * s,
    ] as const;
  };

  for (const [i, model] of winners.entries()) {
    const y = down(i, winners.length, far);
    const got = jobs.filter(({ first }) => first?.id === model.id);
    sheet.put(i, {
      ...{ x: x1, y, r: big, lag: 0.2 },
      on: rgbOf(modelInk(settings, model.id)),
    });
    said.set(i, {
      ...{ title: model.name, maker: model.maker },
      lines: got.map(({ kind }) => `${kind.name}: ${kind.what}`),
    });
    labels.push(
      {
        ...{ id: `icon-${model.id}`, x: x1, y, text: "", maker: model.maker },
        ...{ align: "center", look: "icon" },
      },
      {
        ...{ id: `name-${model.id}`, x: x1 + big + 10, y, text: model.name },
        ...{ look: "corner", size: wide ? 17 : 14.5, wide: w - x1 - big - 10 },
        sub: `${got.length} of ${kinds.length}`,
      },
    );
  }
  const first = 20;
  for (const [i, { ink }] of streams.entries())
    for (let k = 0; k < STREAM; k += 1)
      sheet.put(first + i * STREAM + k, {
        ...{ x: x0, y: h / 2, r: 0.01, on: rgbOf(ink), lag: k / STREAM },
      });
  for (const [i, { kind, source, first: best }] of jobs.entries())
    labels.push({
      ...{ id: `kind-${kind.id}`, x: 0, y: down(i, kinds.length, near) },
      ...{ text: kind.name, look: "corner", size: wide ? 18 : 16 },
      sub:
        best?.score === null || !best
          ? sourceWords[source]
          : `${best.score}, ${wide ? sourceWords[source] : source === "yours" ? "yours" : "test"}`,
    });
  const r = wide ? 6.5 : 5.2;
  return {
    ...{ h, sheet, labels, tell: (m) => said.get(m) ?? null },
    under(pen, v) {
      for (const stream of streams)
        pen.line(
          Array.from({ length: 25 }, (_, k) => spot(stream, k / 24)),
          RULE,
          { width: 1.5, share: v },
        );
    },
    over(pen, v) {
      for (const [i] of jobs.entries())
        pen.cell(
          x0 - 1,
          down(i, kinds.length, near),
          3.4,
          i < 0 ? MUTED : STRONG,
          v,
        );
    },
    live(seconds, data) {
      for (const [i, stream] of streams.entries())
        for (let k = 0; k < STREAM; k += 1) {
          const t = (k / STREAM + seconds * 0.11 + i * 0.013) % 1;
          const [x, y] = spot(stream, t);
          // Small at both ends: it leaves a kind and goes into a model.
          const size = r * clamp(t * 9) * clamp((1 - t) * 9);
          data.set(
            [x + PAD.x, y + PAD.y, size],
            (first + i * STREAM + k) * STRIDE,
          );
        }
    },
  };
}

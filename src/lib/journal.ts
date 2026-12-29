import ontologyDoc from "../../docs/ONTOLOGY.md?raw";
import scoreSourcesDoc from "../../docs/SCORE_SOURCES.md?raw";
import frontierSourcesDoc from "../../docs/FRONTIER_SCORE_SOURCES.md?raw";
import dataDoc from "../../docs/DATA.md?raw";
import galaxyDoc from "../../docs/GALAXY.md?raw";
import designDoc from "../../docs/DESIGN.md?raw";
import visualsDoc from "../../docs/KINETIC_DESIGN.md?raw";
import releaseRegistry from "./releaseRegistry";
import { domains } from "../data/ontology";
import { cellState, countScale } from "./cohort";
import { splitFrontMatter } from "./frontMatter";
import { evidenceDay, figureText, withFigures } from "./journalFigures";
import type { FigureDestination, FigureView } from "./journalFigures";
import { inlineText, parseInline, parseMarkdown, slugify } from "./markdown";
import type { Inline, MarkdownDocument } from "./markdown";
import type { CellState, ScaleSpec } from "./modelCard.types";
import {
  DATELINE,
  datelineSlotScale,
  dayOf,
  dayRangeLabel,
  labelWidth,
} from "./modelCardLayout";
import {
  isHeldModel,
  frontierModelById,
  scoreObservations,
} from "./modelScores";
import type {
  FrontierModel,
  ScoreBenchmark,
  ScoreObservation,
} from "./modelScores";
import { evaluationsForSource, shortDate, sourceSummaries } from "./overview";
import type { SourceSummary } from "./overview";
import { chapterForHref } from "./pulse";

export type JournalCategory =
  | "guide"
  | "methodology"
  | "data"
  | "design"
  | "news"
  | "digest";

export const categoryLabels: Record<JournalCategory, string> = {
  guide: "Guide",
  methodology: "Methodology",
  data: "Data",
  design: "Design",
  news: "News",
  digest: "Report digest",
};

/*
 * Category inks identify a post's kind, never a state, so none may sit in
 * amber's family (docs/DESIGN.md): news moved from coral (ΔE 7.7 and 28°
 * from the dark accent) to rose, and report digests from the accent itself
 * to a steel grey, the colour of a record.
 */
export const categoryColors: Record<JournalCategory, string> = {
  guide: "#f8f0ed",
  methodology: "#c4ad93",
  data: "#b5853f",
  design: "#dbb8ab",
  news: "#bb6a51",
  digest: "#aca4a2",
};

/** Which workspace a post points readers to next. */
export interface JournalLink {
  label: string;
  view: FigureView;
  /** A Pulse studio chapter (`#v=4&act=<chapter>`), written `continuum#<chapter>`. */
  hash?: string;
}

interface BasePost {
  slug: string;
  category: JournalCategory;
  title: string;
  dek: string;
  /** ISO date; null for undated report digests. */
  date: string | null;
  /** ISO date of the latest substantive revision, when there was one. */
  updated: string | null;
  minutes: number;
  related: JournalLink[];
}

export interface ArticlePost extends BasePost {
  kind: "article";
  /** Essays are written for the Journal; docs are the repository's own documents. */
  origin: "essay" | "docs";
  file: string;
  document: MarkdownDocument;
  /** Key points, parsed so they can cite live figures. */
  points: Inline[][];
  series: { id: SeriesId; part: number } | null;
  /** Orders essays published on the same day; lower comes first. */
  rank: number;
}

export interface DigestPost extends BasePost {
  kind: "digest";
  summary: SourceSummary;
}

export interface RoundupRelease {
  id: string;
  name: string;
  provider: string;
  releasedAt: string | null;
  sourceUrl: string;
  sourceTitle: string;
  verifiedAt: string;
  notes: string;
  observations: number;
  numeric: number;
  /**
   * Each configuration the release groups that has imported cells, with its
   * own counts, the release's own identity first. A release total sums
   * cells across them (a count, never a value), so wherever it is printed
   * the identity it opens is printed beside it: identities never inherit.
   */
  configurations: {
    modelId: string;
    numeric: number;
    cells: number;
    /** This configuration's own cells by what the report printed. */
    kinds: Record<CellState, number>;
  }[];
  /** The release's cells by what the report printed (cellState). */
  kinds: Record<CellState, number>;
  /** A model ID with at least one observation, for opening the ledger. */
  scoredModelId: string | null;
  /**
   * The identity whose Model Card this release opens: its own score
   * identity, or, for a release with none, its registry-only card.
   */
  cardModelId: string;
}

export interface RoundupPost extends BasePost {
  kind: "roundup";
  releases: RoundupRelease[];
}

export type JournalPost = ArticlePost | DigestPost | RoundupPost;

export const journalSeries = {
  "start-here": {
    title: "Start here",
    dek: "Four short reads on what UniBench is and how to read the evidence it keeps.",
  },
  "inside-pulse": {
    title: "Inside Frontier Pulse",
    dek: "What each chapter of the story shows, how its tools work, and what they can and cannot tell you.",
  },
} as const;
export type SeriesId = keyof typeof journalSeries;

const minutesFor = (words: number) => Math.max(1, Math.round(words / 220));

/* Repository documents published as articles. Dates are each document's own
   authored/retrieval date where it states one, otherwise the date it was
   written in this repository; `updated` marks a later factual revision. */
const docs: {
  slug: string;
  file: string;
  source: string;
  category: JournalCategory;
  title: string;
  dek: string;
  date: string;
  updated?: string;
  related: JournalLink[];
}[] = [
  {
    slug: "a-language-for-every-capability",
    file: "docs/ONTOLOGY.md",
    source: ontologyDoc,
    category: "methodology",
    title: "A language for every capability",
    dek: "How UniBench classifies {{fig:records}} catalog records by what a task assesses, under which conditions, and with what evidence — with overlapping memberships instead of one folder tree.",
    date: "2026-09-07",
    related: [
      { label: "Explore the ontology", view: "ontology" },
      { label: "Browse the catalog", view: "explore" },
    ],
  },
  {
    slug: "where-the-scores-come-from",
    file: "docs/SCORE_SOURCES.md",
    source: scoreSourcesDoc,
    category: "data",
    title: "Where the scores come from",
    dek: "{{fig:observations}} observations from {{fig:reports}} source reports: what a published value does and does not prove, and the rules that keep every comparison honest.",
    date: "2026-09-07",
    updated: "2026-09-26",
    related: [{ label: "Compare model scores", view: "models" }],
  },
  {
    slug: "inside-the-frontier-score-ledger",
    file: "docs/FRONTIER_SCORE_SOURCES.md",
    source: frontierSourcesDoc,
    category: "data",
    title: "Inside the frontier score ledger",
    dek: "Retrieval status, publication dates, qualifications and extraction gaps for the non-OpenAI reports and one supplemental model card.",
    date: "2026-09-07",
    related: [{ label: "Open Model scores", view: "models" }],
  },
  {
    slug: "the-data-contract",
    file: "docs/DATA.md",
    source: dataDoc,
    category: "methodology",
    title: "The data contract",
    dek: "What the {{fig:records}}-record atlas preserves, why a mention is not a report, and why empty fields stay empty.",
    date: "2026-09-07",
    related: [
      { label: "Inspect evidence", view: "evidence" },
      { label: "Browse sources", view: "sources" },
    ],
  },
  {
    slug: "reading-the-benchmark-galaxy",
    file: "docs/GALAXY.md",
    source: galaxyDoc,
    category: "design",
    title: "Reading the benchmark galaxy",
    dek: "What planets, systems and orbits encode in the 3D catalog map — and what spatial distance deliberately does not mean.",
    date: "2026-09-07",
    related: [{ label: "Open the galaxy", view: "explore" }],
  },
  {
    slug: "a-guide-to-every-visual",
    file: "docs/KINETIC_DESIGN.md",
    source: visualsDoc,
    category: "design",
    title: "A guide to every visual",
    dek: "The question each chart answers, how to interact with it, and how to read its encoding without over-reading it.",
    date: "2026-09-09",
    updated: "2026-09-26",
    related: [{ label: "Open the Observatory", view: "observatory" }],
  },
  {
    slug: "midnight-pro-design-system",
    file: "docs/DESIGN.md",
    source: designDoc,
    category: "design",
    title: "Midnight Pro: the UniBench design system",
    dek: "Graphite surfaces, one amber signal, evidence cells and calm motion — the tokens and rules behind every screen.",
    date: "2026-09-25",
    updated: "2026-09-26",
    related: [{ label: "Back to the overview", view: "dashboard" }],
  },
];

/** Essays written for the Journal, with front matter (see content/journal). */
const essaySources = import.meta.glob("../../content/journal/*.md", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

const views: FigureView[] = [
  "dashboard",
  "observatory",
  "space",
  "models",
  // A Model Card: `/dashboard?view=model&model=<id>`.
  "model",
  "explore",
  "ontology",
  "evidence",
  "sources",
  "frontier",
  "live",
  "reviews",
  "monitor",
  "continuum",
  "launches",
  "lineage",
];
const categories = Object.keys(categoryLabels) as JournalCategory[];

const field = (data: Record<string, string | string[]>, key: string) => {
  const value = data[key];
  return typeof value === "string" ? value : "";
};
const list = (data: Record<string, string | string[]>, key: string) => {
  const value = data[key];
  return Array.isArray(value) ? value : [];
};

function essay(path: string, raw: string): ArticlePost {
  const file = path.replace(/^(\.\.\/)+/, "");
  const { data, body } = splitFrontMatter(raw);
  const slug = file.split("/").pop()!.replace(/\.md$/, "");
  const category = field(data, "category") as JournalCategory;
  if (!categories.includes(category) || category === "digest")
    throw new Error(`${file}: unknown category "${category}"`);
  const date = field(data, "date");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date))
    throw new Error(`${file}: date must be YYYY-MM-DD`);
  const seriesId = field(data, "series") as SeriesId | "";
  if (seriesId && !(seriesId in journalSeries))
    throw new Error(`${file}: unknown series "${seriesId}"`);
  const related = list(data, "related").map((entry): JournalLink => {
    const [target, label] = entry.split("|").map((part) => part.trim());
    const [view, act] = target.split("#");
    if (!views.includes(view as FigureView) || !label)
      throw new Error(`${file}: related link "${entry}" is not "view | label"`);
    if (act === undefined) return { view: view as FigureView, label };
    // Only Pulse studio links may name a place, and only a real chapter.
    const chapter =
      view === "continuum" ? chapterForHref(`/pulse#v=4&act=${act}`) : null;
    if (!chapter)
      throw new Error(`${file}: related link "${entry}" names no chapter`);
    return { view: "continuum", label, hash: `#v=4&act=${chapter.id}` };
  });
  const document = parseMarkdown(body);
  return {
    kind: "article",
    origin: "essay",
    slug,
    file,
    category,
    title: withFigures(field(data, "title")),
    dek: withFigures(field(data, "dek")),
    date,
    updated: field(data, "updated") || null,
    minutes: minutesFor(document.words),
    related,
    document,
    points: list(data, "points").map(parseInline),
    series: seriesId
      ? { id: seriesId, part: Number(field(data, "part")) || 1 }
      : null,
    rank: Number(field(data, "rank")) || 50,
  };
}

const essayPosts: ArticlePost[] = Object.entries(essaySources).map(
  ([path, raw]) => essay(path, raw),
);

const docPosts: ArticlePost[] = docs.map(({ source, ...doc }) => {
  const document = parseMarkdown(source);
  return {
    ...doc,
    kind: "article",
    origin: "docs",
    dek: withFigures(doc.dek),
    updated: doc.updated || null,
    document,
    minutes: minutesFor(document.words),
    points: [],
    series: null,
    rank: 60,
  };
});

/** The essays that open with a picture of their own (src/story/essays.ts). */
export const essaysWithPicture: ReadonlySet<string> = new Set([
  "start-here",
  "how-to-read-a-benchmark-score",
  "never-average-across-benchmarks",
  "missing-is-a-value",
  "what-an-api-price-tells-you",
  "a-review-has-a-version",
  "trace-a-number-to-its-source",
  "when-a-model-leaves-the-api",
  "what-a-scenario-can-tell-you",
]);

export const articlePosts = [...essayPosts, ...docPosts];

export const digestSlug = (sourceId: string) => `digest-${sourceId}`;

/** "1 evaluation", "40 evaluations": counts in words with their own plural. */
export const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString("en")} ${n === 1 ? one : many}`;

/** The three kinds a report can leave without a number, in reading order. */
export const MISSING_KINDS = [
  "not-reported",
  "unlabeled-chart-point",
  "not-applicable",
] as const satisfies readonly CellState[];

/** A kind as it is counted in prose: "91 not reported". */
export const kindWords: Record<(typeof MISSING_KINDS)[number], string> = {
  "not-reported": "not reported",
  "unlabeled-chart-point": "plotted without a number",
  "not-applicable": "not applicable",
};

/**
 * "149 numeric · 91 not reported": the numeric count, then each kind of
 * cell without a number that is present, each by its own name. A plotted
 * point or an N/A is not a value the report left out, so no kind is ever
 * called "missing".
 */
export function kindsLine(kinds: Record<CellState, number>) {
  return [
    `${kinds.numeric.toLocaleString("en")} numeric`,
    ...MISSING_KINDS.filter((k) => kinds[k] > 0).map(
      (k) => `${kinds[k].toLocaleString("en")} ${kindWords[k]}`,
    ),
  ].join(" · ");
}

const digestDek = (s: SourceSummary) =>
  s.cells
    ? `${kindsLine(s.kinds)}, across ${plural(s.evaluations, "evaluation")} and ${plural(s.modelIds.length, "model configuration")}.`
    : "The page was retrieved but contains no score table, so the report stays visible without invented values.";

const digestPosts: DigestPost[] = sourceSummaries.map((summary) => ({
  kind: "digest",
  slug: digestSlug(summary.source.id),
  category: "digest",
  title: summary.source.name,
  dek: digestDek(summary),
  date: summary.source.publishedAt,
  updated: null,
  minutes: minutesFor(80 + summary.evaluations * 14),
  summary,
  related: [{ label: "Open in Model scores", view: "models" }],
}));

export type ReleaseState = "numeric" | "cells-only" | "none";

/** What a release has imported: numeric results, only cells without a number, or nothing yet. */
export const releaseState = (r: RoundupRelease): ReleaseState =>
  r.numeric > 0 ? "numeric" : r.observations > 0 ? "cells-only" : "none";

export function releaseStateCounts(releases: readonly RoundupRelease[]) {
  const counts: Record<ReleaseState, number> = {
    numeric: 0,
    "cells-only": 0,
    none: 0,
  };
  for (const r of releases) counts[releaseState(r)] += 1;
  return counts;
}

/**
 * The cell kinds a release without a numeric result keeps on the baseline,
 * one mark per kind of cell it did import (HY4 Preview's two cells are
 * points the Gemini report plotted without a number, so a dashed mark).
 * A release with nothing imported has no cell of any kind, so none: the
 * dateline draws it a "none yet" outline of its own (ReleaseDateline).
 */
export function releaseMarks(r: RoundupRelease): CellState[] {
  if (r.numeric > 0) return [];
  return MISSING_KINDS.filter((k) => r.kinds[k] > 0);
}

/**
 * A release's (or one configuration's) cells without a number, one phrase
 * per kind: "2 plotted without a number".
 */
export const releaseKindsParts = (r: { kinds: Record<CellState, number> }) =>
  MISSING_KINDS.filter((k) => r.kinds[k] > 0).map(
    (k) => `${r.kinds[k].toLocaleString("en")} ${kindWords[k]}`,
  );

/** The same phrases in one line of words. */
export const releaseKindsWords = (r: { kinds: Record<CellState, number> }) =>
  releaseKindsParts(r).join(" · ");

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const monthOf = (date: string) => MONTHS[Number(date.slice(5, 7)) - 1];

/** The release registry as an editorial roundup, regenerated with it. */
const roundupPost: RoundupPost = (() => {
  const releases: RoundupRelease[] = releaseRegistry.models
    .map((r) => {
      const rows = scoreObservations.filter((o) =>
        r.scoreModelIds.includes(o.modelId),
      );
      const kinds: Record<CellState, number> = {
        numeric: 0,
        "not-reported": 0,
        "unlabeled-chart-point": 0,
        "not-applicable": 0,
      };
      for (const o of rows) kinds[cellState(o)] += 1;
      return {
        id: r.id,
        name: r.name,
        provider: r.provider,
        releasedAt: r.releasedAt,
        sourceUrl: r.sourceUrl,
        sourceTitle: r.sourceTitle,
        verifiedAt: r.verifiedAt,
        notes: r.notes,
        observations: rows.length,
        numeric: rows.filter((o) => o.value !== null).length,
        configurations: r.scoreModelIds.flatMap((modelId) => {
          const own = rows.filter((o) => o.modelId === modelId);
          const ownKinds: Record<CellState, number> = {
            numeric: 0,
            "not-reported": 0,
            "unlabeled-chart-point": 0,
            "not-applicable": 0,
          };
          for (const o of own) ownKinds[cellState(o)] += 1;
          return own.length
            ? [
                {
                  modelId,
                  numeric: own.filter((o) => o.value !== null).length,
                  cells: own.length,
                  kinds: ownKinds,
                },
              ]
            : [];
        }),
        kinds,
        // The release's own identity comes first in its registry entry.
        scoredModelId:
          r.scoreModelIds.find((id) => rows.some((o) => o.modelId === id)) ||
          null,
        cardModelId: r.scoreModelIds[0] || r.id,
      };
    })
    .sort((a, b) =>
      a.releasedAt && b.releasedAt
        ? b.releasedAt.localeCompare(a.releasedAt) ||
          a.name.localeCompare(b.name)
        : a.releasedAt
          ? -1
          : b.releasedAt
            ? 1
            : a.name.localeCompare(b.name),
    );
  const dates = releases.flatMap((r) => (r.releasedAt ? [r.releasedAt] : []));
  const first = dates.at(-1)!;
  const last = dates[0];
  const span =
    first.slice(0, 4) === last.slice(0, 4)
      ? `${monthOf(first)}–${monthOf(last)} ${last.slice(0, 4)}`
      : `${monthOf(first)} ${first.slice(0, 4)}–${monthOf(last)} ${last.slice(0, 4)}`;
  const providers = new Set(releases.map((r) => r.provider)).size;
  const counts = releaseStateCounts(releases);
  const cellsOnly = releases.filter((r) => releaseState(r) === "cells-only");
  return {
    kind: "roundup",
    slug: "frontier-release-roundup",
    category: "news",
    title: `Frontier releases, ${span}`,
    // Three states, as the dateline draws them: numeric results imported,
    // cells imported but none of them a number (HY4 Preview), nothing yet.
    dek: `${releases.length} releases from ${providers} providers, from ${evidenceDay(first)} to ${evidenceDay(last)}. ${counts.numeric} arrive with imported numeric results${
      counts["cells-only"]
        ? `, ${cellsOnly.length === 1 ? cellsOnly[0].name : plural(counts["cells-only"], "release")} with imported score cells but no numeric results`
        : ""
    }; ${counts.none} have none yet, and nothing is filled in for them.`,
    date: releaseRegistry.verifiedAt.slice(0, 10),
    updated: null,
    minutes: minutesFor(160 + releases.length * 18),
    releases,
    related: [
      { label: "Explore releases in Frontier lab", view: "frontier" },
      { label: "Check official pricing", view: "live" },
    ],
  };
})();

/** Releases grouped by month of release, undated releases last. */
export function roundupSections(post: RoundupPost) {
  const sections: { id: string; title: string; releases: RoundupRelease[] }[] =
    [];
  for (const release of post.releases) {
    const title = release.releasedAt
      ? `${monthOf(release.releasedAt)} ${release.releasedAt.slice(0, 4)}`
      : "Release date not confirmed";
    const id = slugify(title);
    let section = sections.find((s) => s.id === id);
    if (!section) sections.push((section = { id, title, releases: [] }));
    section.releases.push(release);
  }
  return sections;
}

/* ------------------------------ dateline -------------------------------- */

/**
 * Geometry of the release dateline (ReleaseDateline.tsx, the Journal's C2):
 * the lead story's cover and the roundup's banner. Labels are 12px IBM Plex
 * Mono, whose every glyph advances 0.6em, so a label's width is known from
 * its length (labelWidth, shared with the Model Card's dateline).
 */
export const RELEASE_DATELINE = {
  /** The count head's tick labels, left of the plot. */
  lane: 30,
  /** One line of head words. */
  wordsLine: 16,
  /** Clear space between the words and the top tick's label. */
  wordsGap: 12,
  /** Neighbouring bars never sit closer than this. */
  barGap: 6,
  /** A count bar is never wider than this, however wide its slot. */
  barMax: 16,
  /** Leaders drop straight from the baseline before leaning to their date. */
  leaderTop: 4,
  leaderDrop: 6,
  leaderHeight: 22,
  tickLength: 5,
  labelTop: 9,
  labelHeight: 16,
  labelGap: 8,
  /** Ticks closer than this share one label ("15–18 Sep"). */
  mergeDistance: DATELINE.mergeDistance,
  /** Below this width ruler labels become release numbers. */
  compactBelow: DATELINE.compactBelow,
  /** The "≈" break before the Undated bin; narrower on phones. */
  breakCompact: 16,
  /** Phones: the month row sits this far under the ruler's labels. */
  monthGap: 8,
  charWidth: DATELINE.charWidth,
} as const;

/**
 * A ruler label that gathers releases over more than this many days no
 * longer places them in time on its own: the figure then gains a month row.
 */
const MONTH_ROW_SPAN = 14;

/** The head's words: what a bar counts, and that it is not a ranking. */
export const RELEASE_DATELINE_WORDS =
  "numeric results · a count, not a ranking";

export interface ReleaseSlot {
  /** 1…n in dateline order: dated oldest first, then the undated bin. */
  number: number;
  release: RoundupRelease;
  state: ReleaseState;
  /** Slot centre, px from the figure's left edge. */
  x: number;
  /** UTC day of release, or null in the Undated bin. */
  day: number | null;
  /** Where its leader meets the ruler (dated slots only). */
  rulerX: number | null;
  /** Bar height in px (0 when the release has no numeric result). */
  height: number;
}

export interface ReleaseLabel {
  text: string;
  numbers: number[];
  left: number;
  width: number;
  anchor: number;
  tickLeft: number;
  tickRight: number;
  firstDay: number;
  lastDay: number;
}

export interface ReleaseDatelineLayout {
  width: number;
  compact: boolean;
  lane: number;
  scale: ScaleSpec;
  /** The head's words, on one or two lines. */
  words: string[];
  bandTop: number;
  band: number;
  baseline: number;
  /** Gridlines of the count head: value and y. */
  ticks: { value: number; y: number }[];
  slots: ReleaseSlot[];
  pitch: number;
  barWidth: number;
  markSize: 8 | 12;
  ruler: {
    left: number;
    right: number;
    ticks: { x: number; day: number; numbers: number[] }[];
  } | null;
  labels: ReleaseLabel[];
  breakX: number | null;
  bin: {
    left: number;
    width: number;
    label: string;
    labelLeft: number;
    labelWidth: number;
  } | null;
  rulerY: number;
  labelY: number;
  /**
   * The ruler's months, each at the true position of its first day (a tick
   * and its short name on a row of their own), so the ruler still reads as
   * time where its labels are numbers (phones) or gather more than a
   * fortnight of releases under one label. Empty otherwise.
   */
  months: ReleaseMonth[];
  monthY: number;
  height: number;
  /** Compact only: the dates each numbered label stands for. */
  dateList: { numbers: number[]; text: string }[];
}

export interface ReleaseMonth {
  text: string;
  /** The month's first day on the ruler, or null when the ruler starts and ends inside one month. */
  x: number | null;
  left: number;
  width: number;
}

const SHORT_MONTHS = MONTHS.map((month) => month.slice(0, 3));
const DAY = 86_400_000;
const dayParts = (day: number) => {
  const d = new Date(day * DAY);
  return {
    d: d.getUTCDate(),
    m: SHORT_MONTHS[d.getUTCMonth()],
    y: d.getUTCFullYear(),
  };
};

/**
 * One ruler label for a run of release days, without the year when the
 * whole ruler sits in one year (the caption states it): "1 Jun", "15–18 Sep",
 * "28 Aug – 3 Sep". Only the shared parts are elided, so a label never
 * claims a day it does not cover.
 */
export function releaseDayLabel(
  first: number,
  last: number,
  withYear: boolean,
) {
  if (withYear) return dayRangeLabel(first, last);
  const a = dayParts(Math.min(first, last));
  const b = dayParts(Math.max(first, last));
  if (first === last) return `${a.d} ${a.m}`;
  if (a.m !== b.m) return `${a.d} ${a.m} – ${b.d} ${b.m}`;
  return `${a.d}–${b.d} ${a.m}`;
}

const numbersLabel = (numbers: number[]) =>
  numbers.length === 1
    ? `[${numbers[0]}]`
    : `[${numbers[0]}–${numbers[numbers.length - 1]}]`;

/** Releases in dateline order: dated oldest first (same day by name), then undated by name. */
export function datelineOrder(releases: readonly RoundupRelease[]) {
  const dated = releases
    .filter((r) => dayOf(r.releasedAt) != null)
    .sort(
      (a, b) =>
        dayOf(a.releasedAt)! - dayOf(b.releasedAt)! ||
        a.name.localeCompare(b.name),
    );
  const undated = releases
    .filter((r) => dayOf(r.releasedAt) == null)
    .sort((a, b) => a.name.localeCompare(b.name));
  return { dated, undated };
}

/**
 * Lay out the release dateline at one real width. Every release takes an
 * ordinal slot in date order (the Model Card's dateline grammar, through
 * datelineSlotScale), so releases on the same or neighbouring days sit side
 * by side instead of on top of each other; each slot's leader leans to its
 * true date on the ruler below. Undated releases sit in their own bin after
 * a "≈" break and never touch the ruler. Each slot stands a count bar of its
 * numeric results on one count head (countScale, so the tallest bar ends at
 * or below the last tick); a release without one keeps a mark on the
 * baseline instead (a "none yet" outline, or its cells' own kind).
 * Ruler labels closer than 56px merge; below 520px they become release
 * numbers and the dates are listed under the figure. A month row joins the
 * ruler on phones and wherever one label gathers over a fortnight.
 */
export function releaseDatelineLayout(
  releases: readonly RoundupRelease[],
  { width, band }: { width: number; band: number },
): ReleaseDatelineLayout {
  const G = RELEASE_DATELINE;
  const W = Math.max(0, width);
  const compact = W < G.compactBelow;
  const lane = G.lane;
  const plot = Math.max(0, W - lane);
  const { dated, undated } = datelineOrder(releases);
  const n = dated.length + undated.length;
  const scale = countScale(Math.max(0, ...releases.map((r) => r.numeric)));

  // The head's words wrap at the "·" when the figure is narrower than them.
  const whole = labelWidth(RELEASE_DATELINE_WORDS);
  const words =
    whole <= W
      ? [RELEASE_DATELINE_WORDS]
      : RELEASE_DATELINE_WORDS.split(/(?<=·) /);
  const bandTop = words.length * G.wordsLine + G.wordsGap;
  const baseline = bandTop + band;

  // Slots. Above 520px the Model Card's slot scale; below it every slot,
  // dated or not, shares one pitch, since the card's 28px minimum for
  // undated slots would leave the dated ones a few pixels each on a phone.
  let pitch: number;
  let datedX: (i: number) => number;
  let undatedX: (i: number) => number;
  let binLeft = 0;
  let binWidth = 0;
  let breakX: number | null = null;
  let undatedPitch = 0;
  if (!compact) {
    const s = datelineSlotScale(dated.length, undated.length, plot);
    pitch = s.pitch || s.undatedPitch;
    undatedPitch = s.undatedPitch;
    datedX = (i) => lane + s.datedX(i);
    undatedX = (i) => lane + s.undatedX(i);
    binLeft = lane + s.binLeft;
    binWidth = s.binWidth;
    if (dated.length && undated.length)
      breakX = lane + s.datedWidth + s.breakWidth / 2;
  } else {
    const gap = dated.length && undated.length ? G.breakCompact : 0;
    pitch = n ? (plot - gap) / n : plot;
    undatedPitch = pitch;
    datedX = (i) => lane + (i + 0.5) * pitch;
    binLeft = lane + dated.length * pitch + gap;
    binWidth = undated.length * pitch;
    undatedX = (i) => binLeft + (i + 0.5) * pitch;
    if (gap) breakX = lane + dated.length * pitch + gap / 2;
  }
  const narrowest = Math.min(
    dated.length ? pitch : Infinity,
    undated.length ? undatedPitch : Infinity,
  );
  const barWidth = Math.max(2, Math.min(G.barMax, narrowest - G.barGap));
  const markSize: 8 | 12 = narrowest >= 18 ? 12 : 8;
  const heightOf = (r: RoundupRelease) =>
    r.numeric > 0 ? Math.max(1, (r.numeric / scale.max) * band) : 0;

  const slots: ReleaseSlot[] = [
    ...dated.map((release, i) => ({
      number: i + 1,
      release,
      state: releaseState(release),
      x: datedX(i),
      day: dayOf(release.releasedAt),
      rulerX: null as number | null,
      height: heightOf(release),
    })),
    ...undated.map((release, i) => ({
      number: dated.length + i + 1,
      release,
      state: releaseState(release),
      x: undatedX(i),
      day: null,
      rulerX: null,
      height: heightOf(release),
    })),
  ];

  const rulerY = baseline + G.leaderTop + G.leaderDrop + G.leaderHeight;
  const labelY = rulerY + G.labelTop;

  const binLabel = `Undated · ${undated.length}`;
  const binLabelWidth = labelWidth(binLabel);
  const bin = undated.length
    ? {
        left: binLeft,
        width: binWidth,
        label: binLabel,
        labelWidth: binLabelWidth,
        // Centred under its bin, but never past the figure's right edge:
        // on a phone the label is wider than the bin and reaches left.
        labelLeft: Math.max(
          dated.length ? lane : 0,
          Math.min(
            binLeft + binWidth / 2 - binLabelWidth / 2,
            W - binLabelWidth,
          ),
        ),
      }
    : null;

  // ---- The ruler: true dates across the dated slots' span. ----
  let ruler: ReleaseDatelineLayout["ruler"] = null;
  let labels: ReleaseLabel[] = [];
  let months: ReleaseMonth[] = [];
  if (dated.length) {
    const datedSlots = slots.slice(0, dated.length);
    const first = datedSlots[0].day!;
    const last = datedSlots[datedSlots.length - 1].day!;
    const left = datedSlots[0].x;
    const right = datedSlots[datedSlots.length - 1].x;
    const at = (day: number) =>
      last === first
        ? (left + right) / 2
        : left + ((day - first) / (last - first)) * (right - left);
    const ticks: { x: number; day: number; numbers: number[] }[] = [];
    for (const slot of datedSlots) {
      slot.rulerX = at(slot.day!);
      const tick = ticks.find((t) => t.day === slot.day);
      if (tick) tick.numbers.push(slot.number);
      else
        ticks.push({ x: slot.rulerX, day: slot.day!, numbers: [slot.number] });
    }
    ruler = { left, right, ticks };
    const withYear = dayParts(first).y !== dayParts(last).y;
    const limit = bin ? bin.labelLeft - G.labelGap : W;
    labels = placeReleaseLabels(ticks, compact, withYear, lane, limit);
    // The month row: on phones, where the labels are numbers, and wherever
    // one label has had to gather more than a fortnight of releases (a
    // desktop lead's "28 Aug – 18 Sep"), so the ruler still places every
    // slot in its month. Its names may reach into the head's lane, which
    // is empty that far below the bars.
    if (
      compact ||
      labels.some((label) => label.lastDay - label.firstDay > MONTH_ROW_SPAN)
    )
      months = rulerMonths(first, last, at, withYear, 0, W);
  }
  const monthY = labelY + G.labelHeight + G.monthGap;

  return {
    width: W,
    compact,
    lane,
    scale,
    words,
    bandTop,
    band,
    baseline,
    ticks: scale.ticks.map((value) => ({
      value,
      y: baseline - (value / scale.max) * band,
    })),
    slots,
    pitch,
    barWidth,
    markSize,
    ruler,
    labels,
    breakX,
    bin,
    rulerY,
    labelY,
    months,
    monthY,
    height: (months.length ? monthY : labelY) + G.labelHeight + 2,
    dateList: compact
      ? labels.map((label) => ({
          numbers: label.numbers,
          text: dayRangeLabel(label.firstDay, label.lastDay),
        }))
      : [],
  };
}

/**
 * The months the ruler spans, each named at the true position of its
 * first day, centred on its tick: "Jul", "Aug", "Sep" ("Jan 2027" when the ruler crosses a
 * year). A name that would touch the one before it is left out, its tick
 * kept. A ruler that starts and ends inside one month names that month
 * once, under its middle, with no tick, since no month begins on it.
 */
function rulerMonths(
  first: number,
  last: number,
  at: (day: number) => number,
  withYear: boolean,
  min: number,
  max: number,
): ReleaseMonth[] {
  const G = RELEASE_DATELINE;
  const place = (text: string, x: number, anchor: number | null) => {
    const width = labelWidth(text);
    return {
      text,
      x: anchor,
      width,
      left: Math.min(Math.max(x - width / 2, min), Math.max(min, max - width)),
    };
  };
  const nameOf = (date: Date) =>
    `${SHORT_MONTHS[date.getUTCMonth()]}${withYear && date.getUTCMonth() === 0 ? ` ${date.getUTCFullYear()}` : ""}`;
  const start = new Date(first * DAY);
  const months: ReleaseMonth[] = [];
  let named: ReleaseMonth | null = null;
  for (
    let date = new Date(
      Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1),
    );
    date.getTime() / DAY <= last;
    date = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1))
  ) {
    const day = date.getTime() / DAY;
    if (day < first) continue;
    const month = place(nameOf(date), at(day), at(day));
    if (named && month.left < named.left + named.width + G.labelGap)
      months.push({ ...month, text: "", width: 0 });
    else months.push((named = month));
  }
  if (!months.length)
    return [place(nameOf(start), (at(first) + at(last)) / 2, null)];
  return months;
}

/**
 * Name the ruler's ticks on one row without overprinting: ticks whose label
 * would centre closer than 56px to the label on their left join it, and a
 * label that would still touch its neighbour merges into it too. Every
 * label stays inside [min, max].
 */
function placeReleaseLabels(
  ticks: { x: number; day: number; numbers: number[] }[],
  compact: boolean,
  withYear: boolean,
  min: number,
  max: number,
): ReleaseLabel[] {
  const G = RELEASE_DATELINE;
  type Tick = (typeof ticks)[number];
  let clusters: Tick[][] = ticks.map((tick) => [tick]);
  const centre = (c: Tick[]) => (c[0].x + c[c.length - 1].x) / 2;
  for (let i = 0; i < clusters.length - 1; ) {
    if (clusters[i + 1][0].x - centre(clusters[i]) < G.mergeDistance) {
      clusters.splice(i, 2, [...clusters[i], ...clusters[i + 1]]);
      i = Math.max(0, i - 1);
    } else i++;
  }
  const box = (c: Tick[]): ReleaseLabel => {
    const numbers = c.flatMap((t) => t.numbers);
    const firstDay = c[0].day;
    const lastDay = c[c.length - 1].day;
    const text = compact
      ? numbersLabel(numbers)
      : releaseDayLabel(firstDay, lastDay, withYear);
    const width = labelWidth(text);
    const anchor = centre(c);
    const left = Math.min(
      Math.max(anchor - width / 2, min),
      Math.max(min, max - width),
    );
    return {
      text,
      numbers,
      left,
      width,
      anchor,
      tickLeft: c[0].x,
      tickRight: c[c.length - 1].x,
      firstDay,
      lastDay,
    };
  };
  for (;;) {
    const labels = clusters.map(box);
    const clash = labels.findIndex(
      (label, i) =>
        i > 0 &&
        label.left < labels[i - 1].left + labels[i - 1].width + G.labelGap,
    );
    if (clash < 0) return labels;
    clusters = [
      ...clusters.slice(0, clash - 1),
      [...clusters[clash - 1], ...clusters[clash]],
      ...clusters.slice(clash + 1),
    ];
  }
}

/* ---------------------------- report matrix ----------------------------- */

export interface ReportModel {
  id: string;
  model: FrontierModel | undefined;
  numeric: number;
}

/**
 * A report's models in the digest's one order, used by its chips, its
 * matrix rows and its table: most numeric results first, then by name.
 * The order says how much a report printed for each model, not how good
 * the model is.
 */
export function reportModels(summary: SourceSummary): ReportModel[] {
  const rows = scoreObservations.filter(
    (o) => o.sourceId === summary.source.id,
  );
  return summary.modelIds
    .filter((id) => !isHeldModel(id))
    .map((id) => ({
      id,
      model: frontierModelById.get(id),
      numeric: rows.filter((o) => o.modelId === id && o.value !== null).length,
    }))
    .sort(
      (a, b) =>
        b.numeric - a.numeric ||
        (a.model?.name || "").localeCompare(b.model?.name || ""),
    );
}

export interface MatrixGroup {
  /** Capability domain id ("unresolved" when the ontology has none). */
  domain: string;
  label: string;
  evaluations: ScoreBenchmark[];
}

/**
 * The report matrix's columns: the report's evaluations in the digest's
 * order (evaluationsForSource), gathered under their capability domain in
 * the order each domain first appears.
 */
export function reportMatrixGroups(sourceId: string): MatrixGroup[] {
  const groups: MatrixGroup[] = [];
  for (const { benchmark } of evaluationsForSource(sourceId)) {
    const domain = domains.find((d) => d.id === benchmark.domain);
    const id = domain ? domain.id : "unresolved";
    let group = groups.find((g) => g.domain === id);
    if (!group)
      groups.push(
        (group = {
          domain: id,
          label: domain?.shortLabel ?? "Unresolved",
          evaluations: [],
        }),
      );
    group.evaluations.push(benchmark);
  }
  return groups;
}

/**
 * The proportions a report's cover is drawn at, as columns per row
 * (evaluations / models), held between `min` and `max`. A brief's frame
 * takes the report's own shape within that band, so a tall report is not
 * shrunk into a strip of mostly empty ground.
 */
export function reportAspect(sourceId: string, min: number, max: number) {
  const models = new Set<string>();
  const evaluations = new Set<string>();
  for (const o of scoreObservations) {
    if (o.sourceId !== sourceId) continue;
    models.add(o.modelId);
    evaluations.add(o.benchmarkId);
  }
  if (!models.size) return max;
  return Math.min(max, Math.max(min, evaluations.size / models.size));
}

/**
 * How many staggered rows a report matrix's column numbers need so that
 * no number touches its neighbour on the same row (12px mono digits, 5px
 * apart): one when they fit side by side, two (alternate columns) for
 * two-digit numbers, more only for very large reports on phones.
 */
export function reportNumberTiers(columns: number, pitch: number) {
  const width = String(Math.max(1, columns)).length * 7.2 + 5;
  return Math.max(1, Math.ceil(width / pitch));
}

/** Every cell of one report, keyed "modelId|benchmarkId" (a pair may hold more than one). */
export function reportCellIndex(sourceId: string) {
  const index = new Map<string, ScoreObservation[]>();
  for (const o of scoreObservations) {
    if (o.sourceId !== sourceId) continue;
    const key = `${o.modelId}|${o.benchmarkId}`;
    index.set(key, [...(index.get(key) ?? []), o]);
  }
  return index;
}

const kindOrder = { article: 0, roundup: 1, digest: 2 };

/** Newest first; undated digests follow dated posts. */
export const journalPosts: JournalPost[] = [
  ...articlePosts,
  roundupPost,
  ...digestPosts,
].sort((a, b) => {
  if (a.date && b.date)
    return (
      b.date.localeCompare(a.date) ||
      kindOrder[a.kind] - kindOrder[b.kind] ||
      (a.kind === "article" && b.kind === "article" ? a.rank - b.rank : 0) ||
      a.title.localeCompare(b.title)
    );
  if (a.date) return -1;
  if (b.date) return 1;
  return a.title.localeCompare(b.title);
});

export const postBySlug = new Map(journalPosts.map((p) => [p.slug, p]));

/** Maps a repository document or essay path to its journal post. */
export const postForFile = (href: string) => {
  const file = href.split("#")[0].split("/").pop();
  return articlePosts.find((p) => p.file.endsWith(`/${file}`));
};

/** A dashboard route written as a Markdown link, e.g. `/dashboard?view=models`. */
export function destinationForHref(href: string): FigureDestination | null {
  if (!href.startsWith("/dashboard?")) return null;
  const [query, fragment = ""] = href.slice("/dashboard?".length).split("#");
  const params = new URLSearchParams(query);
  const view = params.get("view") as FigureView | null;
  if (!view || !views.includes(view)) return null;
  params.delete("view");
  // Pulse studio links may name a chapter; anything else in the hash is dropped.
  const chapter =
    view === "continuum" ? chapterForHref(`/pulse#${fragment}`) : null;
  return {
    view,
    label: view,
    params: Object.fromEntries(params),
    ...(chapter ? { hash: `#v=4&act=${chapter.id}` } : {}),
  };
}

/**
 * A post's own publishing date as the Journal prints it (bylines, list
 * rows, the masthead's latest post): "26 Sep 2026", the house's one date
 * format, like every date that traces evidence (evidenceDay).
 */
export const postDay = (date: string) => evidenceDay(date);

/** A post's date in its byline, or that it has none. */
export const journalDate = (post: JournalPost) =>
  post.date ? postDay(post.date) : "Undated report";

/**
 * The Overview's Journal card date, in the Overview's own "Sep 26, 2026"
 * form, which its neighbouring cards share until the Overview moves to the
 * house format.
 */
export const postDate = (post: JournalPost) =>
  post.date ? shortDate(post.date, true) : "Undated report";

export const categoryCounts = categories.map((category) => ({
  category,
  count: journalPosts.filter((p) => p.category === category).length,
}));

export const seriesParts = (id: SeriesId) =>
  articlePosts
    .filter((p) => p.series?.id === id)
    .sort((a, b) => a.series!.part - b.series!.part);

/** Everything a reader might search for in a post, figures resolved. */
export const postSearchText = (post: JournalPost) =>
  [
    post.title,
    post.dek,
    categoryLabels[post.category],
    ...(post.kind === "article"
      ? post.points.map((p) => inlineText(p, figureText))
      : []),
  ]
    .join(" ")
    .toLowerCase();

/**
 * The Journal's front page. Every post appears exactly once: the lead story,
 * two timely briefs, the Start here path, the essays and the report desk.
 */
export function journalFront() {
  const lead = roundupPost;
  const latestReport = digestPosts.find((p) => p.summary.cells > 0 && p.date)!;
  const changelog = articlePosts.find((p) => p.slug === "whats-new")!;
  const briefs: JournalPost[] = [latestReport, changelog];
  const path = seriesParts("start-here");
  const pulse = seriesParts("inside-pulse");
  const placed = new Set<JournalPost>([lead, ...briefs, ...path, ...pulse]);
  return {
    lead,
    briefs,
    path,
    pulse,
    essays: journalPosts.filter(
      (p) => p.kind === "article" && !placed.has(p),
    ) as ArticlePost[],
    desk: journalPosts.filter(
      (p) => p.kind === "digest" && !placed.has(p),
    ) as DigestPost[],
  };
}

/** Same series first, then the same category, then the newest essays. */
export function relatedPosts(post: JournalPost, limit = 3) {
  const others = journalPosts.filter(
    (p) => p !== post && (post.kind === "digest" || p.kind !== "digest"),
  );
  const score = (p: JournalPost) =>
    (post.kind === "article" &&
    p.kind === "article" &&
    post.series &&
    p.series?.id === post.series.id
      ? 4
      : 0) +
    (p.category === post.category ? 2 : 0) +
    (p.kind === "article" && p.origin === "essay" ? 1 : 0);
  return others
    .map((p, order) => ({ p, order, score: score(p) }))
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, limit)
    .map(({ p }) => p);
}

/** A plain citation a researcher can paste into notes or a paper. */
export function citation(post: JournalPost, url: string) {
  const when = post.date ? postDay(post.date) : "undated";
  const kind =
    post.kind === "digest"
      ? "Report digest generated from the acquired snapshot"
      : post.kind === "roundup"
        ? "Release roundup generated from the release registry"
        : categoryLabels[post.category];
  return `UniBench Journal. “${post.title}.” ${kind}, ${when}. ${url}`;
}

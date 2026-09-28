import ontologyDoc from "../../docs/ONTOLOGY.md?raw";
import scoreSourcesDoc from "../../docs/SCORE_SOURCES.md?raw";
import frontierSourcesDoc from "../../docs/FRONTIER_SCORE_SOURCES.md?raw";
import dataDoc from "../../docs/DATA.md?raw";
import galaxyDoc from "../../docs/GALAXY.md?raw";
import designDoc from "../../docs/DESIGN.md?raw";
import visualsDoc from "../../docs/KINETIC_DESIGN.md?raw";
import releaseRegistry from "../../data/frontier/registry.json";
import { splitFrontMatter } from "./frontMatter";
import { figureText, withFigures } from "./journalFigures";
import type { FigureDestination, FigureView } from "./journalFigures";
import { inlineText, parseInline, parseMarkdown, slugify } from "./markdown";
import type { Inline, MarkdownDocument } from "./markdown";
import { scoreObservations } from "./modelScores";
import { shortDate, sourceSummaries } from "./overview";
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

export const categoryColors: Record<JournalCategory, string> = {
  guide: "#5ec8dc",
  methodology: "#8fa3ff",
  data: "#5fd4a0",
  design: "#e88fb4",
  news: "#ff8b73",
  digest: "#ffa24c",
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
      view === "continuum" ? chapterForHref(`/#v=4&act=${act}`) : null;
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

export const articlePosts = [...essayPosts, ...docPosts];

export const digestSlug = (sourceId: string) => `digest-${sourceId}`;

const digestDek = (s: SourceSummary) =>
  s.cells
    ? `${s.numeric.toLocaleString("en")} numeric results across ${s.evaluations} evaluations and ${s.modelIds.length} model configurations${s.missing ? `; ${s.missing} cells are explicitly missing` : ""}.`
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
  const scored = releases.filter((r) => r.observations > 0).length;
  const providers = new Set(releases.map((r) => r.provider)).size;
  return {
    kind: "roundup",
    slug: "frontier-release-roundup",
    category: "news",
    title: `Frontier releases, ${span}`,
    dek: `${releases.length} releases from ${providers} providers, from ${shortDate(first, true)} to ${shortDate(last, true)}. ${scored} arrive with imported score observations; ${releases.length - scored} do not yet, and nothing is filled in for them.`,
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
  const chapter = view === "continuum" ? chapterForHref(`/#${fragment}`) : null;
  return {
    view,
    label: view,
    params: Object.fromEntries(params),
    ...(chapter ? { hash: `#v=4&act=${chapter.id}` } : {}),
  };
}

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
  const when = post.date ? shortDate(post.date, true) : "undated";
  const kind =
    post.kind === "digest"
      ? "Report digest generated from the acquired snapshot"
      : post.kind === "roundup"
        ? "Release roundup generated from the release registry"
        : categoryLabels[post.category];
  return `UniBench Journal. “${post.title}.” ${kind}, ${when}. ${url}`;
}

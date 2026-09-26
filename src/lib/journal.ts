import ontologyDoc from "../../docs/ONTOLOGY.md?raw";
import scoreSourcesDoc from "../../docs/SCORE_SOURCES.md?raw";
import frontierSourcesDoc from "../../docs/FRONTIER_SCORE_SOURCES.md?raw";
import dataDoc from "../../docs/DATA.md?raw";
import galaxyDoc from "../../docs/GALAXY.md?raw";
import designDoc from "../../docs/DESIGN.md?raw";
import visualsDoc from "../../docs/KINETIC_DESIGN.md?raw";
import { parseMarkdown } from "./markdown";
import type { MarkdownDocument } from "./markdown";
import { shortDate, sourceSummaries } from "./overview";
import type { SourceSummary } from "./overview";

export type JournalCategory = "digest" | "methodology" | "data" | "design";

export const categoryLabels: Record<JournalCategory, string> = {
  digest: "Report digest",
  methodology: "Methodology",
  data: "Data",
  design: "Design",
};

export const categoryColors: Record<JournalCategory, string> = {
  digest: "#ffa24c",
  methodology: "#8fa3ff",
  data: "#5fd4a0",
  design: "#e88fb4",
};

/** Which workspace a post points readers to next. */
export interface JournalLink {
  label: string;
  view:
    | "dashboard"
    | "observatory"
    | "models"
    | "explore"
    | "ontology"
    | "sources"
    | "evidence";
}

interface BasePost {
  slug: string;
  category: JournalCategory;
  title: string;
  dek: string;
  /** ISO date; null for undated report digests. */
  date: string | null;
  minutes: number;
  related: JournalLink[];
}

export interface ArticlePost extends BasePost {
  kind: "article";
  file: string;
  document: MarkdownDocument;
}

export interface DigestPost extends BasePost {
  kind: "digest";
  summary: SourceSummary;
}

export type JournalPost = ArticlePost | DigestPost;

const minutesFor = (words: number) => Math.max(1, Math.round(words / 220));

/* Dates are each document's own authored/retrieval date where it states one,
   otherwise the date the document was last revised in this repository. */
const articles: Omit<ArticlePost, "kind" | "document" | "minutes">[] = [
  {
    slug: "a-language-for-every-capability",
    file: "docs/ONTOLOGY.md",
    category: "methodology",
    title: "A language for every capability",
    dek: "How UniBench classifies 527 catalog records by what a task assesses, under which conditions, and with what evidence — with overlapping memberships instead of one folder tree.",
    date: "2026-09-07",
    related: [
      { label: "Explore the ontology", view: "ontology" },
      { label: "Browse the catalog", view: "explore" },
    ],
  },
  {
    slug: "where-the-scores-come-from",
    file: "docs/SCORE_SOURCES.md",
    category: "data",
    title: "Where the scores come from",
    dek: "1,812 observations from 17 source reports: what a published value does and does not prove, and the rules that keep every comparison honest.",
    date: "2026-09-07",
    related: [{ label: "Compare model scores", view: "models" }],
  },
  {
    slug: "inside-the-frontier-score-ledger",
    file: "docs/FRONTIER_SCORE_SOURCES.md",
    category: "data",
    title: "Inside the frontier score ledger",
    dek: "Retrieval status, publication dates, qualifications and extraction gaps for the non-OpenAI reports and one supplemental model card.",
    date: "2026-09-07",
    related: [{ label: "Open Model scores", view: "models" }],
  },
  {
    slug: "the-data-contract",
    file: "docs/DATA.md",
    category: "methodology",
    title: "The data contract",
    dek: "What the 527-record atlas preserves, why a mention is not a report, and why empty fields stay empty.",
    date: "2026-09-07",
    related: [
      { label: "Inspect evidence", view: "evidence" },
      { label: "Browse sources", view: "sources" },
    ],
  },
  {
    slug: "reading-the-benchmark-galaxy",
    file: "docs/GALAXY.md",
    category: "design",
    title: "Reading the benchmark galaxy",
    dek: "What planets, systems and orbits encode in the 3D catalog map — and what spatial distance deliberately does not mean.",
    date: "2026-09-07",
    related: [{ label: "Open the galaxy", view: "explore" }],
  },
  {
    slug: "a-guide-to-every-visual",
    file: "docs/KINETIC_DESIGN.md",
    category: "design",
    title: "A guide to every visual",
    dek: "The question each chart answers, how to interact with it, and how to read its encoding without over-reading it.",
    date: "2026-09-09",
    related: [{ label: "Open the Observatory", view: "observatory" }],
  },
  {
    slug: "midnight-pro-design-system",
    file: "docs/DESIGN.md",
    category: "design",
    title: "Midnight Pro: the UniBench design system",
    dek: "Graphite surfaces, one amber signal, evidence cells and calm motion — the tokens and rules behind every screen.",
    date: "2026-09-25",
    related: [{ label: "Back to the overview", view: "dashboard" }],
  },
];

const documents: Record<string, string> = {
  "docs/ONTOLOGY.md": ontologyDoc,
  "docs/SCORE_SOURCES.md": scoreSourcesDoc,
  "docs/FRONTIER_SCORE_SOURCES.md": frontierSourcesDoc,
  "docs/DATA.md": dataDoc,
  "docs/GALAXY.md": galaxyDoc,
  "docs/KINETIC_DESIGN.md": visualsDoc,
  "docs/DESIGN.md": designDoc,
};

export const digestSlug = (sourceId: string) => `digest-${sourceId}`;

const digestDek = (s: SourceSummary) =>
  s.cells
    ? `${s.numeric.toLocaleString("en")} numeric results across ${s.evaluations} evaluations and ${s.modelIds.length} model configurations${s.missing ? `; ${s.missing} cells are explicitly missing` : ""}.`
    : "The page was retrieved but contains no score table, so the report stays visible without invented values.";

const articlePosts: ArticlePost[] = articles.map((a) => {
  const document = parseMarkdown(documents[a.file]);
  return {
    ...a,
    kind: "article",
    document,
    minutes: minutesFor(document.words),
  };
});

const digestPosts: DigestPost[] = sourceSummaries.map((summary) => ({
  kind: "digest",
  slug: digestSlug(summary.source.id),
  category: "digest",
  title: summary.source.name,
  dek: digestDek(summary),
  date: summary.source.publishedAt,
  minutes: minutesFor(80 + summary.evaluations * 14),
  summary,
  related: [{ label: "Open in Model scores", view: "models" }],
}));

/** Newest first; undated digests follow dated posts. */
export const journalPosts: JournalPost[] = [
  ...articlePosts,
  ...digestPosts,
].sort((a, b) => {
  if (a.date && b.date)
    return (
      b.date.localeCompare(a.date) ||
      Number(b.kind === "article") - Number(a.kind === "article") ||
      a.title.localeCompare(b.title)
    );
  if (a.date) return -1;
  if (b.date) return 1;
  return a.title.localeCompare(b.title);
});

export const postBySlug = new Map(journalPosts.map((p) => [p.slug, p]));

/** Maps a repository document path to its journal post, when there is one. */
export const postForFile = (href: string) => {
  const file = href.split("#")[0].split("/").pop();
  return articlePosts.find((p) => p.file.endsWith(`/${file}`));
};

export const postDate = (post: JournalPost) =>
  post.date ? shortDate(post.date, true) : "Undated report";

export const categoryCounts = (
  Object.keys(categoryLabels) as JournalCategory[]
).map((category) => ({
  category,
  count: journalPosts.filter((p) => p.category === category).length,
}));

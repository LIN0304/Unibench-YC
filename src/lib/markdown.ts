/**
 * A small Markdown reader for the repository's own documents: headings,
 * paragraphs, lists, tables, quotes, fenced code and inline
 * code/bold/italic/links. It never interprets HTML, so documents render as
 * text-only React nodes.
 *
 * Journal essays may also cite live evidence: `{{fig:key}}` names a figure
 * computed from the snapshot and `{{obs:id}}` one exact score observation.
 * The reader only records the reference; the journal resolves it.
 */

export type FigureKind = "fig" | "obs";

export type Inline =
  | { type: "text"; text: string }
  | { type: "code"; text: string }
  | { type: "strong"; children: Inline[] }
  | { type: "em"; children: Inline[] }
  | { type: "link"; href: string; children: Inline[] }
  | { type: "figure"; kind: FigureKind; key: string };

export type Align = "left" | "center" | "right" | null;

export type Block =
  | {
      type: "heading";
      level: 2 | 3 | 4;
      id: string;
      text: string;
      children: Inline[];
    }
  | { type: "paragraph"; children: Inline[] }
  | { type: "list"; ordered: boolean; items: Inline[][] }
  | { type: "code"; lang: string; text: string }
  | { type: "table"; align: Align[]; head: Inline[][]; rows: Inline[][][] }
  | { type: "quote"; tone: "quote" | "note"; children: Inline[] }
  | { type: "rule" };

export interface MarkdownDocument {
  title: string;
  blocks: Block[];
  words: number;
}

export const slugify = (text: string) =>
  text
    .toLowerCase()
    .replace(/[`*_[\]()]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

const INLINE =
  /(`[^`]+`)|(\*\*[^*]+?\*\*)|(\[[^\]]+\]\([^)\s]+\))|(\*[^*\s][^*]*?\*)|\{\{(fig|obs):([A-Za-z0-9._:-]+)\}\}/g;

export function parseInline(source: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const match of source.matchAll(INLINE)) {
    const index = match.index ?? 0;
    if (index > last)
      out.push({ type: "text", text: source.slice(last, index) });
    const [token] = match;
    if (match[5])
      out.push({
        type: "figure",
        kind: match[5] as FigureKind,
        key: match[6],
      });
    else if (match[1]) out.push({ type: "code", text: token.slice(1, -1) });
    else if (match[2])
      out.push({ type: "strong", children: parseInline(token.slice(2, -2)) });
    else if (match[3]) {
      const split = token.lastIndexOf("](");
      out.push({
        type: "link",
        href: token.slice(split + 2, -1),
        children: parseInline(token.slice(1, split)),
      });
    } else out.push({ type: "em", children: parseInline(token.slice(1, -1)) });
    last = index + token.length;
  }
  if (last < source.length)
    out.push({ type: "text", text: source.slice(last) });
  return out;
}

/** Resolves a live reference to plain text; unresolved ones keep their token. */
export type FigureText = (kind: FigureKind, key: string) => string | undefined;

export const inlineText = (nodes: Inline[], figure?: FigureText): string =>
  nodes
    .map((n) =>
      n.type === "text" || n.type === "code"
        ? n.text
        : n.type === "figure"
          ? (figure?.(n.kind, n.key) ?? `{{${n.kind}:${n.key}}}`)
          : inlineText(n.children, figure),
    )
    .join("");

/** Every live reference in a document, in reading order. */
export function figureReferences(blocks: Block[]) {
  const found: { kind: FigureKind; key: string }[] = [];
  const walk = (nodes: Inline[]) => {
    for (const n of nodes)
      if (n.type === "figure") found.push({ kind: n.kind, key: n.key });
      else if (n.type !== "text" && n.type !== "code") walk(n.children);
  };
  for (const b of blocks)
    if (b.type === "heading" || b.type === "paragraph" || b.type === "quote")
      walk(b.children);
    else if (b.type === "list") b.items.forEach(walk);
    else if (b.type === "table") [b.head, ...b.rows].flat().forEach(walk);
  return found;
}

const splitRow = (line: string) =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replace(/\\\|/g, "|"));

const alignment = (cell: string): Align => {
  const left = cell.startsWith(":");
  const right = cell.endsWith(":");
  return left && right ? "center" : right ? "right" : left ? "left" : null;
};

const isTableDivider = (line: string | undefined) =>
  Boolean(
    line && /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(line),
  );

export function parseMarkdown(source: string): MarkdownDocument {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  const usedIds = new Map<string, number>();
  let title = "";
  let words = 0;
  let i = 0;

  const uniqueId = (text: string) => {
    const base = slugify(text) || "section";
    const seen = usedIds.get(base) || 0;
    usedIds.set(base, seen + 1);
    return seen ? `${base}-${seen + 1}` : base;
  };
  const count = (text: string) => {
    words += text.split(/\s+/).filter(Boolean).length;
  };

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const fence = line.match(/^```\s*([\w-]*)\s*$/);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i]))
        body.push(lines[i++]);
      i++;
      blocks.push({ type: "code", lang: fence[1], text: body.join("\n") });
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      const text = heading[2].trim();
      count(text);
      if (heading[1].length === 1 && !title) title = text;
      else {
        const level = Math.min(4, Math.max(2, heading[1].length)) as 2 | 3 | 4;
        const children = parseInline(text);
        const plain = inlineText(children);
        blocks.push({
          type: "heading",
          level,
          id: uniqueId(plain),
          text: plain,
          children,
        });
      }
      i++;
      continue;
    }
    if (/^(-{3,}|\*{3,})\s*$/.test(line)) {
      blocks.push({ type: "rule" });
      i++;
      continue;
    }
    if (line.trim().startsWith("|") && isTableDivider(lines[i + 1])) {
      const head = splitRow(line);
      const align = splitRow(lines[i + 1]).map(alignment);
      i += 2;
      const rows: Inline[][][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        const cells = splitRow(lines[i]);
        cells.forEach(count);
        rows.push(head.map((_, c) => parseInline(cells[c] ?? "")));
        i++;
      }
      head.forEach(count);
      blocks.push({ type: "table", align, head: head.map(parseInline), rows });
      continue;
    }
    if (/^\s*>/.test(line)) {
      const quoted: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i]))
        quoted.push(lines[i++].replace(/^\s*>\s?/, "").trim());
      // `> [!NOTE]` marks an editorial aside rather than a pull quote.
      const note = /^\[!NOTE\]\s*/i.test(quoted[0] || "");
      const text = quoted
        .join(" ")
        .replace(/^\[!NOTE\]\s*/i, "")
        .trim();
      count(text);
      blocks.push({
        type: "quote",
        tone: note ? "note" : "quote",
        children: parseInline(text),
      });
      continue;
    }
    const bullet = /^\s*[-*]\s+/;
    const numbered = /^\s*\d+\.\s+/;
    if (bullet.test(line) || numbered.test(line)) {
      const ordered = numbered.test(line);
      const marker = ordered ? numbered : bullet;
      const items: string[] = [];
      while (i < lines.length && lines[i].trim()) {
        if (marker.test(lines[i])) items.push(lines[i].replace(marker, ""));
        else if (/^\s+\S/.test(lines[i]) && items.length)
          items[items.length - 1] += ` ${lines[i].trim()}`;
        else break;
        i++;
      }
      items.forEach(count);
      blocks.push({ type: "list", ordered, items: items.map(parseInline) });
      continue;
    }
    const paragraph: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,6}\s|```|\s*[-*]\s+|\s*\d+\.\s+|\s*>)/.test(lines[i]) &&
      !(lines[i].trim().startsWith("|") && isTableDivider(lines[i + 1]))
    )
      paragraph.push(lines[i++].trim());
    // A line no rule accepts (e.g. an unsupported fence) still makes progress.
    if (!paragraph.length) paragraph.push(lines[i++].trim());
    const text = paragraph.join(" ");
    count(text);
    blocks.push({ type: "paragraph", children: parseInline(text) });
  }
  return { title, blocks, words };
}

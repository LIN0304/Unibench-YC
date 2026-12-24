/*
 * A bot screen as a picture, in the site's own style (docs/COSMIC.md): warm
 * black, ember chrome, Plex Mono titles, one quiet line, and squares in their
 * company's colour. Telegram shows it about a third of this size on a phone,
 * so nothing here is set smaller than 28px.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";

export const WIDE = 1080;
export const HIGH = 1200;
const EDGE = 60;
const ROOM = WIDE - 2 * EDGE;
const FOOT = 1112;

const INK = {
  ground: "#0e0804",
  plate: "#21130a",
  line: "#3a2413",
  strong: "#fbf5ee",
  text: "#f3e9dc",
  muted: "#b8a690",
  subtle: "#a08f7b",
  ember: "#ff7a1a",
  emberText: "#ff8f3a",
  lock: "#ffd08a",
};

/** The site's company inks (src/lib/modelScores.ts); a test keeps them equal. */
const COMPANY_INK = {
  OpenAI: "#99eab5",
  Anthropic: "#fec7ba",
  Google: "#8ebaf3",
  DeepSeek: "#9aa8f5",
  "Moonshot AI": "#c2b0f2",
  Meta: "#80bcd3",
  Alibaba: "#d5abd8",
  "Z.ai": "#c1d394",
  NVIDIA: "#b1d788",
  "Mistral AI": "#f5a3c7",
  xAI: "#b4c0cd",
  MiniMax: "#dfaaaa",
  "Thinking Machines Lab": "#abcfdb",
  Xiaomi: "#6fd4d4",
  Tencent: "#6aa5e0",
};
const OTHER_INK = ["#a3b5d9", "#c3afd7", "#bdd09d", "#d5b7a0"];
export const companyInk = (company) =>
  COMPANY_INK[company] ??
  OTHER_INK[[...company].reduce((sum, c) => sum + c.charCodeAt(0), 0) % 4];

const MARKS = {
  OpenAI: "openai",
  Anthropic: "anthropic",
  Google: "google",
  DeepSeek: "deepseek",
  Meta: "meta",
  Alibaba: "alibaba",
  NVIDIA: "nvidia",
  "Mistral AI": "mistral",
  xAI: "xai",
  Xiaomi: "xiaomi",
  MiniMax: "minimax",
  "Moonshot AI": "moonshot",
  "Z.ai": "zai",
};
const file = (path) => new URL(path, import.meta.url);
const FONTS = ["plex-mono-500", "plex-mono-700", "inter"].map((name) =>
  fileURLToPath(file(`./fonts/${name}.ttf`)),
);
const art = new Map();
function mark(company) {
  const name = MARKS[company];
  if (name && !art.has(name)) {
    const svg = readFileSync(
      file(`../../public/company-marks/${name}.svg`),
      "utf8",
    );
    art.set(name, {
      box: /viewBox="([^"]+)"/.exec(svg)[1],
      body: svg
        .replace(/^[\s\S]*?<svg[^>]*>/, "")
        .replace(/<\/svg>\s*$/, "")
        .replace(/<title>[^<]*<\/title>/, ""),
    });
  }
  return art.get(name);
}

/* ----------------------------------------------------------------- pieces */

const escape = (text) =>
  String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const cut = (text, most) =>
  text.length > most
    ? `${text.slice(0, Math.max(1, most - 1)).trimEnd()}…`
    : text;
const at = (value) => Number(value.toFixed(1));

/** Plex Mono: every letter is 0.6em wide, which makes it easy to fit. */
const mono = (
  x,
  y,
  size,
  text,
  { ink = INK.text, bold, end, middle, tight = 0, clear } = {},
) =>
  `<text x="${at(x)}" y="${at(y)}"${clear ? ` stroke="${INK.ground}" stroke-width="10" paint-order="stroke"` : ""} font-family="${bold ? "IBM Plex Mono" : "IBM Plex Mono Medium"}" font-weight="${bold ? 700 : 500}" font-size="${size}" fill="${ink}"${tight ? ` letter-spacing="${tight}"` : ""}${end ? ' text-anchor="end"' : middle ? ' text-anchor="middle"' : ""}>${escape(text)}</text>`;
const prose = (x, y, size, text, ink = INK.muted) =>
  `<text x="${at(x)}" y="${at(y)}" font-family="Inter" font-size="${size}" fill="${ink}">${escape(text)}</text>`;
const box = (x, y, side, ink, more = "") =>
  `<rect x="${at(x)}" y="${at(y)}" width="${at(side)}" height="${at(side)}" fill="${ink}"${more}/>`;
const line = (x1, y1, x2, y2, ink = INK.line, wide = 2) =>
  `<path d="M${at(x1)} ${at(y1)}L${at(x2)} ${at(y2)}" stroke="${ink}" stroke-width="${wide}"/>`;
/** The site's corner brackets: this one, here. */
function brackets(x, y, w, h, arm = 14) {
  const corner = (cx, cy, dx, dy) =>
    `M${at(cx + dx * arm)} ${at(cy)}H${at(cx)}V${at(cy + dy * arm)}`;
  return `<path d="${corner(x, y, 1, 1)}${corner(x + w, y, -1, 1)}${corner(x, y + h, 1, -1)}${corner(x + w, y + h, -1, -1)}" fill="none" stroke="${INK.lock}" stroke-width="3"/>`;
}
/** A company's square, with its mark or its first two letters. */
function plate(x, y, side, company) {
  const found = mark(company);
  const pad = side * 0.2;
  return (
    box(x, y, side, companyInk(company)) +
    (found
      ? `<svg x="${at(x + pad)}" y="${at(y + pad)}" width="${at(side - 2 * pad)}" height="${at(side - 2 * pad)}" viewBox="${found.box}" fill="${INK.ground}" fill-rule="evenodd">${found.body}</svg>`
      : mono(
          x + side / 2,
          y + side * 0.65,
          side * 0.42,
          company.slice(0, 2).toUpperCase(),
          {
            ink: INK.ground,
            bold: true,
            middle: true,
          },
        ))
  );
}
/** UniBench's own mark: seven tiles in a U. */
const logo = (x, y, tile) =>
  [
    [0, 0],
    [0, 1],
    [0, 2],
    [1, 2],
    [2, 2],
    [2, 1],
  ]
    .map(([c, r]) =>
      box(x + c * tile * 1.25, y + r * tile * 1.25, tile, INK.ember),
    )
    .join("") + box(x + 2.5 * tile, y, tile, "#fff6e8");

/** Words broken into lines of at most `most` letters. */
function wrap(text, most, lines) {
  const out = [""];
  for (const word of text.split(" ")) {
    const last = out.at(-1);
    if (!last) out[out.length - 1] = word;
    else if (last.length + 1 + word.length <= most)
      out[out.length - 1] += ` ${word}`;
    else out.push(word);
  }
  return out.length > lines
    ? [...out.slice(0, lines - 1), cut(out.slice(lines - 1).join(" "), most)]
    : out.map((l) => cut(l, most));
}

/* ------------------------------------------------------------------- arts */

const GOLDEN = Math.PI * (3 - Math.sqrt(5));
/** A power of ten in dollars, such as $0.01 or $1,000. */
const dollars = (step) =>
  "$" + step.toLocaleString("en-US", { maximumFractionDigits: 6 });

const arts = {
  /**
   * Every model as one square, in a sunflower disc. With a mark, that one
   * stands in the middle, its company's others around it, the rest unlit.
   */
  disc({ squares, mark: marked = -1 }, y, high) {
    const lit = squares[marked];
    const rest = squares.filter((_, i) => i !== marked);
    const order = lit
      ? [...rest.filter((c) => c === lit), ...rest.filter((c) => c !== lit)]
      : squares;
    // The one in the middle takes the room of nine.
    const hole = lit ? 9 : 0;
    const step = Math.min(high, ROOM) / 2 / Math.sqrt(order.length + hole);
    const side = step * 1.42;
    const [cx, cy] = [WIDE / 2, y + high / 2];
    const all = order.map((company, i) => {
      const r = step * Math.sqrt(i + hole + 0.5) * 0.98;
      return box(
        cx + r * Math.cos(i * GOLDEN) - side / 2,
        cy + r * Math.sin(i * GOLDEN) - side / 2,
        side,
        lit && company !== lit ? INK.line : companyInk(company),
      );
    });
    if (!lit) return all.join("");
    const half = side * 1.15;
    return (
      all.join("") +
      box(cx - half, cy - half, 2 * half, companyInk(lit)) +
      brackets(cx - half - 7, cy - half - 7, 2 * half + 14, 2 * half + 14, 10)
    );
  },

  rows({ rows }, y, high) {
    const tall = Math.min(128, high / rows.length);
    const side = Math.min(76, tall - 26);
    return rows
      .map((row, i) => {
        const top = y + i * tall;
        // The two lines of words sit a little higher where rows are low.
        const mid = top + tall / 2 - (tall < 110 ? 5 : 0);
        const x = EDGE + side + 26;
        const value = cut(row.value, 17);
        const names = Math.floor(
          (ROOM - side - 26 - value.length * 21.6 - 24) / 22.8,
        );
        const notes = Math.floor((ROOM - side - 26) / 16);
        return [
          i ? line(EDGE, top, WIDE - EDGE, top) : "",
          plate(EDGE, top + (tall - side) / 2, side, row.company),
          mono(x, mid - 5, 38, cut(row.name, names), {
            ink: INK.strong,
            bold: true,
          }),
          prose(x, mid + 36, 30, cut(row.note, notes)),
          mono(WIDE - EDGE, mid - 5, 36, value, {
            ink: row.quiet ? INK.subtle : INK.lock,
            end: true,
          }),
        ].join("");
      })
      .join("");
  },

  /**
   * A name, its squares, its count. Every row is as many squares deep as the
   * others, so a row twice as long is twice as many.
   */
  tiles({ rows, most }, y, high) {
    const tall = Math.min(104, high / rows.length);
    const x = EDGE + 330;
    const room = WIDE - EDGE - x - 90;
    // The largest squares with which the longest row fits.
    let deep = 1;
    const pitchOf = (lines) => room / Math.ceil(most / lines);
    while (pitchOf(deep + 1) * (deep + 1) <= tall * 0.76) deep += 1;
    const pitch = Math.min(pitchOf(deep), 30);
    return rows
      .map(({ name, members }, i) => {
        const mid = y + i * tall + tall / 2;
        const top = mid - (deep * pitch) / 2;
        const end = x + Math.ceil(members.length / deep) * pitch;
        return [
          mono(EDGE, mid + 11, 31, cut(name, 17), { ink: INK.text }),
          ...members.map((company, k) =>
            box(
              x + Math.floor(k / deep) * pitch,
              top + (k % deep) * pitch,
              pitch * 0.8,
              companyInk(company),
            ),
          ),
          mono(end + 14, mid + 12, 34, String(members.length), {
            ink: INK.strong,
            bold: true,
          }),
        ].join("");
      })
      .join("");
  },

  towers({ towers }, y, high) {
    const wide = ROOM / towers.length;
    const most = Math.max(1, ...towers.map((t) => t.members.length));
    const floor = y + high - 56;
    const room = high - 56 - 48;
    // As many squares side by side as let the tallest tower fit.
    let across = 1;
    const pitchOf = (k) => (wide * 0.82) / k;
    while (Math.ceil(most / across) * pitchOf(across) > room) across += 1;
    const pitch = Math.min(pitchOf(across), 46);
    // Labels that would touch are left out, always keeping the last.
    const every = Math.ceil(
      (Math.max(...towers.map((t) => t.label.length)) * 16.8 + 14) / wide,
    );
    return (
      towers
        .map(({ label, members }, i) => {
          const left = EDGE + i * wide + (wide - across * pitch) / 2;
          const rows = Math.ceil(members.length / across);
          return [
            ...members.map((company, k) =>
              box(
                left + (k % across) * pitch,
                floor - (Math.floor(k / across) + 1) * pitch,
                pitch * 0.82,
                companyInk(company),
              ),
            ),
            mono(
              EDGE + (i + 0.5) * wide,
              floor - rows * pitch - 14,
              30,
              String(members.length),
              {
                ink: INK.strong,
                bold: true,
                middle: true,
              },
            ),
            (towers.length - 1 - i) % every
              ? ""
              : mono(
                  Math.min(
                    EDGE + (i + 0.5) * wide,
                    WIDE - EDGE - label.length * 8.4,
                  ),
                  floor + 44,
                  28,
                  label,
                  { ink: INK.muted, middle: true },
                ),
          ].join("");
        })
        .join("") + line(EDGE, floor + 2, WIDE - EDGE, floor + 2)
    );
  },

  /** A score per row, on 0 to 100. */
  stems({ rows }, y, high) {
    const tall = Math.min(96, (high - 44) / rows.length);
    const x = EDGE;
    const room = ROOM - 150;
    const foot = y + tall * rows.length;
    const grid = [0, 25, 50, 75, 100].map(
      (score) =>
        line(x + (score / 100) * room, y, x + (score / 100) * room, foot) +
        mono(x + (score / 100) * room, foot + 36, 28, String(score), {
          ink: INK.subtle,
          middle: score > 0,
        }),
    );
    return (
      grid.join("") +
      rows
        .map((row, i) => {
          const top = y + i * tall;
          const mid = top + tall * 0.7;
          const side = Math.min(30, tall * 0.34);
          const end = x + (row.at / 100) * room;
          const ink = companyInk(row.company);
          const ticks = [];
          for (let t = x; t < end - side / 2 - 4; t += 9)
            ticks.push(`M${at(t)} ${at(mid - 7)}v14`);
          return [
            mono(
              x,
              top + tall * 0.36,
              29,
              `${row.place}. ${cut(row.name, 36)}`,
              {
                ink: row.mark ? INK.lock : INK.text,
                bold: row.mark,
                clear: true,
              },
            ),
            `<path d="${ticks.join("")}" stroke="${ink}" stroke-width="4" opacity="0.62"/>`,
            box(end - side / 2, mid - side / 2, side, ink),
            row.mark
              ? brackets(
                  end - side / 2 - 8,
                  mid - side / 2 - 8,
                  side + 16,
                  side + 16,
                  9,
                )
              : "",
            mono(end + side / 2 + 18, mid + 11, 32, `${row.at}%`, {
              ink: INK.strong,
              bold: true,
            }),
          ].join("");
        })
        .join("")
    );
  },

  /** Input to output on a scale where each step is ten times the last. */
  spans({ rows }, y, high) {
    const tall = Math.min(88, (high - 44) / rows.length);
    const values = rows.flatMap((row) => [row.from, row.to]);
    const low = Math.floor(Math.log10(Math.min(...values)));
    const top = Math.max(low + 1, Math.ceil(Math.log10(Math.max(...values))));
    const place = (v) =>
      EDGE + 20 + ((Math.log10(v) - low) / (top - low)) * (ROOM - 40);
    const foot = y + tall * rows.length;
    const steps = Array.from(
      { length: top - low + 1 },
      (_, i) => 10 ** (low + i),
    );
    return (
      steps
        .map(
          (step, i) =>
            line(place(step), y, place(step), foot) +
            mono(place(step), foot + 36, 28, dollars(step), {
              ink: INK.subtle,
              middle: true,
            }),
        )
        .join("") +
      rows
        .map((row, i) => {
          const mid = y + i * tall + tall * 0.72;
          const side = 26;
          const ink = companyInk(row.company);
          return [
            mono(EDGE, y + i * tall + tall * 0.38, 29, cut(row.name, 50), {
              ink: INK.text,
              clear: true,
            }),
            line(place(row.from), mid, place(row.to), mid, ink, 4),
            `<rect x="${at(place(row.from) - side / 2 + 2)}" y="${at(mid - side / 2 + 2)}" width="${side - 4}" height="${side - 4}" fill="${INK.ground}" stroke="${ink}" stroke-width="4"/>`,
            box(place(row.to) - side / 2, mid - side / 2, side, ink),
          ].join("");
        })
        .join("")
    );
  },

  /** A score by release date, and the line of the best so far. */
  scatter({ points }, y, high) {
    const sorted = [...points].sort(
      (a, b) => a.out.localeCompare(b.out) || a.score - b.score,
    );
    const years = Date.parse(sorted.at(-1).out) - 3.25 * 365 * 86400000;
    const shown = sorted.filter((p) => Date.parse(p.out) >= years);
    const [from, to] = [Date.parse(shown[0].out), Date.parse(shown.at(-1).out)];
    const scores = shown.map((p) => p.score);
    const low = Math.floor(Math.min(...scores) / 20) * 20;
    const top = Math.ceil(Math.max(...scores) / 20) * 20;
    const foot = y + high - 50;
    const px = (p) =>
      EDGE + 74 + ((Date.parse(p.out) - from) / (to - from)) * (ROOM - 74 - 24);
    const py = (score) =>
      foot - ((score - low) / (top - low)) * (foot - y - 60);
    const grid = [];
    for (let s = low; s <= top; s += 20)
      grid.push(
        line(EDGE + 74, py(s), WIDE - EDGE, py(s)) +
          mono(EDGE + 54, py(s) + 10, 28, String(s), {
            ink: INK.subtle,
            end: true,
          }),
      );
    for (let year = new Date(from).getUTCFullYear() + 1; ; year += 1) {
      const start = `${year}-01-01`;
      if (Date.parse(start) > to) break;
      grid.push(
        line(px({ out: start }), y + 40, px({ out: start }), foot) +
          mono(px({ out: start }) + 10, foot + 40, 28, String(year), {
            ink: INK.muted,
          }),
      );
    }
    let best = -Infinity;
    const steps = [];
    for (const p of shown)
      if (p.score > best) {
        steps.push(
          `${steps.length ? `H${at(px(p))}V` : `M${at(px(p))} `}${at(py(p.score))}`,
        );
        best = p.score;
      }
    const last = shown.findLast((p) => p.score === best);
    return (
      grid.join("") +
      shown
        .map((p) =>
          box(
            px(p) - 9,
            py(p.score) - 9,
            18,
            companyInk(p.company),
            ` stroke="${INK.ground}" stroke-width="2"`,
          ),
        )
        .join("") +
      `<path d="${steps.join("")}H${WIDE - EDGE}" fill="none" stroke="${INK.ember}" stroke-width="4"/>` +
      brackets(px(last) - 18, py(last.score) - 18, 36, 36, 10) +
      mono(
        px(last) - 34,
        py(last.score) - 22,
        32,
        `${cut(last.model, 28)} ${last.score}`,
        {
          ink: INK.lock,
          bold: true,
          end: true,
        },
      )
    );
  },

  /** Every priced model on one price axis, and where this one stands. */
  prices({ all, at: price, company }, y, high) {
    const [low, top] = [-2, 3];
    const bins = 30;
    const wide = ROOM / bins;
    const bin = (v) =>
      Math.min(
        bins - 1,
        Math.max(0, Math.floor(((Math.log10(v) - low) / (top - low)) * bins)),
      );
    const counts = Array(bins).fill(0);
    for (const v of all) counts[bin(v)] += 1;
    const mine = bin(price);
    const floor = y + high - 52;
    const most = Math.max(...counts);
    let across = 1;
    while (Math.ceil(most / across) * (wide / across) > high - 52 - 90)
      across += 1;
    const pitch = wide / across;
    const squares = counts.flatMap((many, b) =>
      Array.from({ length: many }, (_, k) =>
        box(
          EDGE + b * wide + (k % across) * pitch,
          floor - (Math.floor(k / across) + 1) * pitch,
          pitch * 0.8,
          b === mine && k === many - 1 ? companyInk(company) : "#6b4a2e",
        ),
      ),
    );
    const x = EDGE + (mine + 0.5) * wide;
    const rise = floor - Math.ceil(counts[mine] / across) * pitch - 14;
    const flag = 40;
    return (
      squares.join("") +
      line(EDGE, floor + 2, WIDE - EDGE, floor + 2) +
      line(x, rise - 6, x, rise - 30, INK.lock, 3) +
      box(x - flag / 2, rise - 32 - flag, flag, companyInk(company)) +
      brackets(x - flag / 2 - 9, rise - 41 - flag, flag + 18, flag + 18, 11) +
      Array.from({ length: top - low + 1 }, (_, i) => {
        const step = 10 ** (low + i);
        const sx = EDGE + (i / (top - low)) * ROOM;
        return mono(sx, floor + 42, 28, dollars(step), {
          ink: INK.muted,
          end: i === top - low,
          middle: i > 0 && i < top - low,
        });
      }).join("")
    );
  },

  /** A site, what it gives, and one square for each thing read there. */
  sources({ rows }, y, high) {
    const words = 108;
    const gap = 34;
    // The largest squares with which every one of them fits.
    let pitch = 30;
    const lines = (row) =>
      Math.ceil(row.squares.length / Math.floor(ROOM / pitch));
    const tall = () =>
      rows.reduce((sum, row) => sum + words + lines(row) * pitch + gap, -gap);
    while (tall() > high) pitch -= 0.5;
    const across = Math.floor(ROOM / pitch);
    let top = y;
    return rows
      .map((row, i) => {
        const at_ = top;
        top += words + lines(row) * pitch + gap;
        return [
          i
            ? line(EDGE, at_ - gap / 2 - 2, WIDE - EDGE, at_ - gap / 2 - 2)
            : "",
          mono(EDGE, at_ + 40, 40, row.name, { ink: INK.strong, bold: true }),
          mono(WIDE - EDGE, at_ + 40, 34, `${row.squares.length} ${row.unit}`, {
            ink: INK.lock,
            end: true,
          }),
          prose(EDGE, at_ + 82, 30, `${row.gives}, ${row.state}`),
          ...row.squares.map((company, k) =>
            box(
              EDGE + (k % across) * pitch,
              at_ + words + Math.floor(k / across) * pitch,
              pitch * 0.8,
              companyInk(company),
            ),
          ),
        ].join("");
      })
      .join("");
  },
};

/* ---------------------------------------------------------------- picture */

/** A screen as SVG. */
export function drawing(
  { place, title, line: under, company, figures, art: shape, part = 1, foot },
  at_,
) {
  const parts = [
    `<rect width="${WIDE}" height="${HIGH}" fill="${INK.ground}"/>`,
    logo(EDGE, 34, 13),
    mono(EDGE + 62, 67, 32, "UniBench", { ink: INK.strong, bold: true }),
    mono(WIDE - EDGE, 66, 28, place.toUpperCase(), {
      ink: INK.emberText,
      end: true,
      tight: 2,
    }),
    line(0, 104, WIDE, 104),
    line(0, 104, WIDE * part, 104, INK.ember, 5),
  ];
  // The title: as large as two lines allow, beside the company's square. A
  // very long name takes three small ones.
  const beside = company ? 132 : 0;
  const room = ROOM - beside;
  const size =
    [78, 68, 58, 50].find(
      (s) => wrap(title, Math.floor(room / (s * 0.555)), 9).length <= 2,
    ) ?? 50;
  const lines = wrap(title, Math.floor(room / (size * 0.555)), 3);
  let y = 150;
  if (company) parts.push(plate(EDGE, y + 6, 104, company));
  if (company && lines.length === 1) y += 58 - size * 0.53;
  for (const words of lines) {
    y += size * 1.08;
    parts.push(
      mono(EDGE + beside, y - size * 0.2, size, words, {
        ink: INK.strong,
        bold: true,
        tight: at(-size * 0.045),
      }),
    );
  }
  y = Math.max(y, company ? 268 : 0) + 8;
  for (const words of wrap(under, 58, 2)) {
    y += 44;
    parts.push(prose(EDGE, y, 34, words));
  }
  if (figures) {
    y += 118;
    const wide = ROOM / figures.length;
    const big = Math.min(
      92,
      ...figures.map(([value]) => (wide - 44) / (value.length * 0.565)),
    );
    figures.forEach(([value, label], i) =>
      parts.push(
        mono(EDGE + i * wide, y, at(big), value, {
          ink: INK.lock,
          bold: true,
          tight: at(-big * 0.045),
        }),
        prose(EDGE + i * wide, y + 46, 32, label),
      ),
    );
    y += 52;
  }
  y += 44;
  parts.push(
    arts[shape.type](shape, y, FOOT - y),
    mono(EDGE, HIGH - 32, 28, foot, { ink: INK.subtle }),
    mono(WIDE - EDGE, HIGH - 32, 28, at_, { ink: INK.subtle, end: true }),
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDE}" height="${HIGH}" viewBox="0 0 ${WIDE} ${HIGH}">${parts.join("")}</svg>`;
}

/** A screen as a PNG. */
export const picture = (made, stamp) =>
  new Resvg(drawing(made, stamp), {
    font: {
      loadSystemFonts: false,
      fontFiles: FONTS,
      defaultFontFamily: "Inter",
    },
  })
    .render()
    .asPng();

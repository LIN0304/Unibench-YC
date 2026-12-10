import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { Columns3, Download, Info, PanelRightOpen, X } from "lucide-react";
import type { Benchmark } from "../lib/catalog";
import { atlas, downloadFile, evidenceLabels, leafLabel } from "../lib/catalog";
import {
  catalogMappingCoverage,
  catalogScoreCohortCount,
} from "../lib/catalogScores";
import { countScale } from "../lib/cohort";
import { formatDay } from "../lib/modelCardLayout";
import { motionMs } from "../lib/motion";
import { domains } from "../data/ontology";
import { domainColor } from "./CapabilityMap";
import { DimensionHead } from "./evidence/DimensionHead";
import { SETTLING_ROWS, keyedChildren, useFlip } from "../lib/flip";
import type { FlipItem, FlipOptions } from "../lib/flip";
import "./comparison.css";

/**
 * Compared records are the table's columns. When one is added or removed,
 * every cell of each remaining column moves together to the column's new
 * place, matched by record id (`data-column`), so a column never seems to
 * turn into another record; new columns fade in. An interrupted move
 * retargets from where the column is drawn. Columns have fractional widths,
 * so their headers are measured to the sub-pixel ("rect"). At most six
 * columns move, so the work stays small.
 */
const tableColumns = (table: HTMLElement): FlipItem[] =>
  [...table.querySelectorAll<HTMLElement>("thead th[data-column]")].map(
    (th) => {
      const id = th.dataset.column!;
      return {
        id,
        el: th,
        moving: () =>
          table.querySelectorAll<HTMLElement>(
            `[data-column="${CSS.escape(id)}"]`,
          ),
      };
    },
  );
const COLUMNS: FlipOptions = {
  items: tableColumns,
  measure: "rect",
  axis: "x",
  holdChange: true,
};
/** How many columns a list of plates is set in (1 when it is not a grid). */
const gridColumns = (list: HTMLElement) => {
  const tracks = getComputedStyle(list).gridTemplateColumns;
  return tracks === "none" ? 1 : tracks.split(" ").filter(Boolean).length;
};
const plateItems = keyedChildren("data-flip");
/**
 * The keyed plates are a list in the same order as the columns. On a phone
 * it is one column, and a plate that stays glides up into the place the
 * removed one left, all of them together. On a wide crowded lab it is a
 * grid of two or three, where a plate that changes row would have to cross
 * the plates beside it on its way, covering their names and buttons: there
 * each slot that now holds another record crossfades in place instead (the
 * swap verb, set by the removal effect below), so the grid takes part in
 * no glide. While the list is not drawn (a wide lab shows the column
 * plates instead) it stays still.
 */
const PLATES: FlipOptions = {
  items: (list) => (gridColumns(list) > 1 ? [] : plateItems(list)),
  onlyWhenShown: true,
};

/**
 * A removed column leaves at once for assistive technology and for layout:
 * only its footprint, an unlabelled, aria-hidden neutral tint, marks where
 * it stood while its neighbours close the gap. It fades over the ack beat
 * and is removed on a timer of the same length, never on an animation event
 * (which never fires when motion is reduced); with reduced motion there is
 * no footprint at all.
 */
function leaveFootprint(layer: HTMLElement | null, column: string) {
  const duration = motionMs("--motion-ack", 110);
  const table = layer?.parentElement?.querySelector("table");
  if (!layer || !table || !duration) return;
  const cells = [
    ...table.querySelectorAll<HTMLElement>(
      `[data-column="${CSS.escape(column)}"]`,
    ),
  ].filter((cell) => cell.getClientRects().length > 0);
  if (!cells.length) return;
  const frame = layer.getBoundingClientRect();
  const first = cells[0].getBoundingClientRect();
  const last = cells[cells.length - 1].getBoundingClientRect();
  const footprint = document.createElement("div");
  footprint.className = "comparison-column-exit";
  footprint.style.left = `${first.left - frame.left}px`;
  footprint.style.top = `${first.top - frame.top}px`;
  footprint.style.width = `${first.width}px`;
  footprint.style.height = `${last.bottom - first.top}px`;
  layer.append(footprint);
  window.setTimeout(() => footprint.remove(), duration);
}

/*
 * Plates or keys. A wide lab names each record on a plate at the head of
 * its column: a 15px/560 name in at most two lines, never cut, over at
 * least 140px, with room for its reported-results button on one line.
 * When the lab cannot give every record that, or is under 700px wide, the
 * records are named on numbered plates above the table and its columns
 * carry the number ("keyed"), so the table never scrolls sideways. The
 * words are measured on a canvas in the plate's own font; a name breaks
 * only at its spaces, so the browser, which may also break after a hyphen,
 * never needs more lines than planned.
 */
const PLATE_FLOOR = 140;
/**
 * A plate's padding (0 14px 0 16px) and a cell's (16px each side), each
 * plus the column rule. Cells are border-box, so a column's CSS width is
 * its whole width.
 */
const PLATE_PAD = 31;
const CELL_PAD = 33;
/** The inspector glyph held to a name's last word: 6px gap and 14px. */
const NAME_GLYPH = 20;
/** Room for rounding between canvas text and laid-out text. */
const FIT_SLACK = 4;

let measureCanvas: CanvasRenderingContext2D | null | undefined;
function textWidth(text: string, font: string, spacing: number) {
  measureCanvas ??= document.createElement("canvas").getContext("2d");
  const ctx = measureCanvas;
  if (!ctx) return text.length * 8;
  ctx.font = font;
  const canSpace = "letterSpacing" in ctx;
  if (canSpace) ctx.letterSpacing = `${spacing}px`;
  const width = ctx.measureText(text).width;
  return canSpace ? width : width + spacing * text.length;
}

/**
 * The narrowest line that sets `words` in at most two lines without cutting
 * a word: one line, or the best split into two.
 */
function twoLineWidth(words: number[], space: number) {
  if (!words.length) return 0;
  let best =
    words.reduce((sum, word) => sum + word, 0) + space * (words.length - 1);
  let head = 0;
  for (let cut = 1; cut < words.length; cut += 1) {
    head += words[cut - 1] + (cut > 1 ? space : 0);
    const tail =
      words.slice(cut).reduce((sum, word) => sum + word, 0) +
      space * (words.length - cut - 1);
    best = Math.min(best, Math.max(head, tail));
  }
  return best;
}

/**
 * Column widths for plates, or null when they do not fit: a record needing
 * more than an equal share keeps its need, and the others share what is
 * left equally (drawn as auto columns, so a resize never overflows).
 */
function plateColumns(room: number, needs: number[]) {
  if (!needs.length) return [];
  if (needs.reduce((sum, need) => sum + need, 0) > room) return null;
  const fixed = new Set<number>();
  let share = room / needs.length;
  for (;;) {
    const over = needs.findIndex((need, i) => !fixed.has(i) && need > share);
    if (over < 0) break;
    fixed.add(over);
    const left = needs.length - fixed.size;
    const used = [...fixed].reduce((sum, i) => sum + needs[i], 0);
    share = left ? (room - used) / left : 0;
  }
  return needs.map((need, i) => (fixed.has(i) ? need : null));
}

const csvCell = (value: unknown) =>
  `"${String(value ?? "")
    .replace(/^\s*[=+@-]/, "'$&")
    .replace(/"/g, '""')}"`;
const chartCsv = (rows: unknown[][]) =>
  rows.map((row) => row.map(csvCell).join(",")).join("\r\n");

/** "1 shared domain", "3 shared domains". */
const plural = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;

/**
 * Parts of a line joined by " · ", with a no-break space before each dot,
 * so a wrapped line ends on its dot and never starts with one.
 */
const dotted = (...parts: string[]) => parts.join(" · ");
const meta = (b: Benchmark) => dotted(b.kind, b.source);

/**
 * Report cohorts are counted, never their observations: a cohort is one
 * report's comparison on one evaluation, and adding observations across
 * cohorts would pool different reports and scales. A record no score
 * evaluation maps to says so; it is not a record without results.
 */
const cohortWords = (count: number) =>
  count === 0
    ? "None mapped"
    : plural(count, "report cohort", "report cohorts");

/** Domain ink, drawn through `.ev-ink` so the light theme darkens it. */
const ink = (domain: string) =>
  ({ "--ev-ink": domainColor(domain) }) as CSSProperties;

/**
 * A record's name with the inspector glyph held to its last word, so the
 * glyph never wraps onto a line of its own.
 */
function PlateName({ name }: { name: string }) {
  const cut = name.lastIndexOf(" ");
  return (
    <>
      {cut > 0 && name.slice(0, cut + 1)}
      <span className="cl-nowrap">
        {name.slice(cut + 1)}
        <PanelRightOpen size={14} aria-hidden="true" />
      </span>
    </>
  );
}

type ComparisonProps = {
  items: Benchmark[];
  onRemove: (id: string) => void;
  onInspect: (id: string) => void;
};

export function ComparisonView({
  items,
  onRemove,
  onInspect,
}: ComparisonProps) {
  const [showAll, setShowAll] = useState(false);
  const selected = items.slice(0, 6);
  const columnKey = selected.map((b) => b.id).join(" ");
  const view = useRef<HTMLElement>(null);
  const table = useRef<HTMLTableElement>(null);
  const plates = useRef<HTMLOListElement>(null);
  const exitLayer = useRef<HTMLDivElement>(null);
  const mentionChart = useRef<HTMLDivElement>(null);
  const emptyHeading = useRef<HTMLHeadingElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  // The table's frame is a tab stop only while it has something to scroll
  // to; otherwise it would be a stop that does nothing.
  const [scrolls, setScrolls] = useState(false);
  const scrollsNow = useRef(scrolls);
  scrollsNow.current = scrolls;
  // It scrolls when the table is laid out wider than the frame. The table's
  // own width is read, not the frame's scroll width, which also counts a
  // column still gliding into place past the table's end.
  useLayoutEffect(() => {
    const el = scroller.current;
    const grid = table.current;
    if (!el || !grid) return;
    const measure = () => setScrolls(grid.offsetWidth > el.clientWidth + 1);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    observer.observe(grid);
    return () => observer.disconnect();
  }, [columnKey]);
  // The section's kicker is never larger than the page's one display title,
  // whose size the global sheets set per width and per workspace: the lab
  // reads the title's size, before the first frame and whenever the title
  // changes size, and hands it to its CSS (--cl-title-size).
  const hasRecords = selected.length > 0;
  useLayoutEffect(() => {
    const section = view.current;
    const title =
      section
        ?.closest(".main-content")
        ?.querySelector<HTMLElement>(".page-title") ??
      document.querySelector<HTMLElement>(".page-title");
    if (!section || !title) return;
    const publish = () =>
      section.style.setProperty(
        "--cl-title-size",
        getComputedStyle(title).fontSize,
      );
    publish();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(publish);
    observer.observe(title);
    return () => observer.disconnect();
  }, [hasRecords]);
  // Plates or keys (plateColumns): decided before the frame is drawn and
  // before the columns' glide measures them. A resize decides again on the
  // next frame, and so does the plate font arriving.
  useLayoutEffect(() => {
    const section = view.current;
    const frame = scroller.current;
    const grid = table.current;
    if (!section || !frame || !grid) return;
    const names = new Map(selected.map((b) => [b.id, b.name]));
    const fit = () => {
      const heads = [
        ...grid.querySelectorAll<HTMLElement>("thead th[data-column]"),
      ];
      const plan = section.clientWidth >= 700 ? platePlan(heads) : null;
      section.dataset.layout = plan ? "plates" : "keyed";
      heads.forEach((th, i) => {
        const width = plan?.[i];
        if (width) th.style.setProperty("--cl-w", `${width}px`);
        else th.style.removeProperty("--cl-w");
      });
      if (plan) alignPlates();
    };
    // Each record's need: its name in two lines, its reported-results
    // button on one, and never under 140px.
    const platePlan = (heads: HTMLElement[]) => {
      const sample = grid.querySelector<HTMLElement>(
        ".cl-plate > .cl-plate-name",
      );
      const button = grid.querySelector<HTMLElement>(".cl-cohort");
      if (!sample || !button) return null;
      const nameStyle = getComputedStyle(sample);
      const nameFont = `${nameStyle.fontWeight} ${nameStyle.fontSize} ${nameStyle.fontFamily}`;
      const spacing = Number.parseFloat(nameStyle.letterSpacing) || 0;
      const space = textWidth(" ", nameFont, spacing);
      const cohortStyle = getComputedStyle(button);
      const cohortFont = `${cohortStyle.fontWeight} ${cohortStyle.fontSize} ${cohortStyle.fontFamily}`;
      const chrome =
        Number.parseFloat(cohortStyle.paddingLeft) +
        Number.parseFloat(cohortStyle.paddingRight) +
        Number.parseFloat(cohortStyle.borderLeftWidth) +
        Number.parseFloat(cohortStyle.borderRightWidth);
      const needs = heads.map((th) => {
        const id = th.dataset.column!;
        const words = (names.get(id) ?? "").split(/\s+/).filter(Boolean);
        const widths = words.map(
          (word, i) =>
            textWidth(word, nameFont, spacing) +
            (i === words.length - 1 ? NAME_GLYPH : 0),
        );
        const cohort = textWidth(
          cohortWords(catalogScoreCohortCount(id)),
          cohortFont,
          0,
        );
        return Math.ceil(
          Math.max(
            PLATE_FLOOR,
            twoLineWidth(widths, space) + PLATE_PAD + FIT_SLACK,
            cohort + chrome + CELL_PAD + FIT_SLACK,
          ),
        );
      });
      const first =
        Number.parseFloat(
          getComputedStyle(grid).getPropertyValue("--cl-first"),
        ) || 210;
      return plateColumns(Math.floor(frame.clientWidth - first), needs);
    };
    // The plates' kind, source and remove buttons share one line: every
    // name's grid row keeps the tallest name's height (the name itself
    // stays at the row's top, crossing the rule). A name drawn in more than
    // two lines (text laid out wider than measured) sends the lab to keys.
    const alignPlates = () => {
      const plateNames = [
        ...grid.querySelectorAll<HTMLElement>(".cl-plate > .cl-plate-name"),
      ];
      const style = plateNames[0] && getComputedStyle(plateNames[0]);
      const line = style ? Number.parseFloat(style.lineHeight) : 0;
      const pad = style ? Number.parseFloat(style.paddingBottom) : 0;
      const lift = style ? Number.parseFloat(style.marginTop) : 0;
      const tallest = Math.max(0, ...plateNames.map((el) => el.offsetHeight));
      if (line && tallest > 2 * line + pad + 1) {
        section.dataset.layout = "keyed";
        grid
          .querySelectorAll<HTMLElement>("thead th[data-column]")
          .forEach((th) => th.style.removeProperty("--cl-w"));
        return;
      }
      grid.style.setProperty("--cl-name-row", `${tallest + lift}px`);
    };
    fit();
    let frameId = 0;
    let width = section.clientWidth;
    const refit = () => {
      window.cancelAnimationFrame(frameId);
      frameId = window.requestAnimationFrame(() => {
        fit();
        rememberColumns();
      });
    };
    // Re-deciding changes the lab's height, so it waits for the next frame
    // rather than resizing what the observer watches inside its callback.
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => {
            if (section.clientWidth === width) return;
            width = section.clientWidth;
            refit();
          });
    observer?.observe(section);
    let live = true;
    document.fonts?.ready.then(() => {
      if (live) refit();
    });
    return () => {
      live = false;
      observer?.disconnect();
      window.cancelAnimationFrame(frameId);
    };
  }, [columnKey]);
  // Which layout the lab drew and where each column's head was laid out
  // (layout places, which a glide never changes), for telling on the next
  // change which columns moved, which keys were renumbered and whether the
  // lab changed layout.
  const placed = useRef<{
    layout?: string;
    columns: Map<string, { left: number; index: number }>;
  }>({ columns: new Map() });
  const rememberColumns = () => {
    const grid = table.current;
    placed.current = {
      layout: view.current?.dataset.layout,
      columns: new Map(
        grid
          ? [
              ...grid.querySelectorAll<HTMLElement>("thead th[data-column]"),
            ].map((th, index) => [
              th.dataset.column!,
              { left: th.offsetLeft, index },
            ])
          : [],
      ),
    };
  };
  // The record whose remove button takes focus after a removal: the next
  // column, else the previous one; "" when the lab is now empty.
  const focusAfterRemoval = useRef<string | null>(null);
  useFlip(table, columnKey, COLUMNS);
  useFlip(mentionChart, columnKey, SETTLING_ROWS);
  useFlip(plates, columnKey, PLATES);
  // Removing a column removes the focused button with it; keyboard users
  // land on the neighbour that took its place instead of the page body, or
  // on the empty lab's heading once nothing is left. A narrow lab draws the
  // remove buttons on its plates and a wide one in its column heads, so the
  // one that is drawn takes focus.
  useLayoutEffect(() => {
    const next = focusAfterRemoval.current;
    focusAfterRemoval.current = null;
    if (next === null) return;
    if (!next) {
      emptyHeading.current?.focus();
      return;
    }
    const buttons = [
      ...document.querySelectorAll<HTMLElement>(
        `.comparison-view [data-remove="${CSS.escape(next)}"]`,
      ),
    ];
    (
      buttons.find((button) => button.getClientRects().length > 0) ?? buttons[0]
    )?.focus({ preventScroll: true });
  }, [columnKey]);
  // What a removal does to the records that stay, set after focus moves so
  // the focus release (which ends fading entrances around the ring) does
  // not cut these short:
  // - Only the columns whose place changed crossfade their text (.4 → 1)
  //   while they glide, so a column that stays where it was stays still
  //   and a moved column's text, rewrapped at its new width, settles
  //   instead of snapping. A column moves when its head's laid-out left
  //   edge does by more than a few pixels: on a wide lab the columns after
  //   a removed one, on a keyed lab the columns before it (the domain
  //   column takes the freed width).
  // - A column is laid out at its new width from the first frame while its
  //   glide carries it from where it was drawn, so a column that became
  //   wider would reach over the one drawn beside it: the columns after it
  //   are still drawn at their old places (the first column, which never
  //   moves, when the last record goes), or the table ends there. Each
  //   such column is drawn inside a box that ends where its neighbour is
  //   drawn and opens with the glide, on its timing (data-grow, by
  //   --cl-grew), and its content is laid out in that box: it keeps
  //   --cl-grew of room at its end, closing on the same timing. Side by
  //   side the columns meet edge to edge at every moment, no name or value
  //   is cut, and the remove button rides its column's edge.
  // - A record whose number changed (keyed plates, keyed columns, chart
  //   rows) crossfades its key, so the renumbering settles with the glide.
  //   In a grid of keyed plates the slot itself now holds another record,
  //   so the whole plate crossfades in place (data-swap).
  // - A removal that changes the lab's layout (keys to plates, or back)
  //   leaves no column or plate in a place it had: nothing glides, the
  //   footprint has no place to mark, and the new arrangement fades in.
  useLayoutEffect(() => {
    const before = placed.current;
    rememberColumns();
    const after = placed.current;
    const root = table.current;
    const section = view.current;
    const duration = motionMs("--motion-disclose", 200);
    if (!root || !section || !duration || !before.columns.size) return;
    const marked: [Element, string][] = [];
    const mark = (elements: Element[], attribute: string) => {
      // Restart one still running from a removal a moment ago.
      for (const el of elements) el.removeAttribute(attribute);
      if (elements.length) void root.offsetWidth;
      for (const el of elements) {
        el.setAttribute(attribute, "");
        marked.push([el, attribute]);
      }
    };
    const cellsOf = (id: string) => [
      ...root.querySelectorAll<HTMLElement>(
        `:is(th, td)[data-column="${CSS.escape(id)}"]`,
      ),
    ];
    const renumbered = [...after.columns].flatMap(([id, column]) => {
      const was = before.columns.get(id);
      return was && was.index !== column.index ? [id] : [];
    });
    mark(
      renumbered.flatMap((id) => [
        ...section.querySelectorAll(
          `.cl-key[data-key-for="${CSS.escape(id)}"]`,
        ),
      ]),
      "data-rekey",
    );
    let last = duration;
    if (before.layout && before.layout !== after.layout) {
      const glides = (el: Element) =>
        el.getAnimations().forEach((animation) => {
          if (
            !(animation instanceof CSSAnimation) &&
            !(animation instanceof CSSTransition)
          )
            animation.cancel();
        });
      root.querySelectorAll("[data-column]").forEach(glides);
      plates.current?.querySelectorAll(".cl-phone-plate").forEach(glides);
      exitLayer.current?.replaceChildren();
      const panel = section.querySelector(".comparison-membership");
      if (panel) mark([panel], "data-relayout");
    } else {
      const list = plates.current;
      if (list?.getClientRects().length && gridColumns(list) > 1)
        mark(
          renumbered.flatMap((id) => [
            ...list.querySelectorAll(
              `:scope > [data-flip="${CSS.escape(id)}"]`,
            ),
          ]),
          "data-swap",
        );
      // A list that lost a row is final at once, so what lies under it (the
      // table under the phone plates, the panel's foot under the chart)
      // rises at once, while the rows after the removed one glide up from
      // their old places. Each list is drawn inside its own box meanwhile
      // (data-rising), so its last row rises out of the list's bottom seam
      // instead of covering the table's head or the foot's words.
      const candidates: (HTMLElement | null)[] = [
        list && gridColumns(list) === 1 ? list : null,
        mentionChart.current,
      ];
      const lists = candidates.filter(
        (el): el is HTMLElement =>
          !!el &&
          el.getClientRects().length > 0 &&
          [...el.children].some((row) =>
            row.getAnimations().some((a) => !(a instanceof CSSAnimation)),
          ),
      );
      if (lists.length) {
        mark(lists, "data-rising");
        // The chart's rows settle more slowly than the plates glide.
        last = Math.max(
          last,
          motionMs("--motion-continuity", 340),
          Number(SETTLING_ROWS.glide?.duration) || 0,
        );
      }
      const moved = [...after.columns].flatMap(([id, column]) => {
        const was = before.columns.get(id);
        return was && Math.abs(was.left - column.left) > 4 ? [id] : [];
      });
      mark(moved.flatMap(cellsOf), "data-reflow");
      // Where each column is drawn as its glide starts (useFlip started it
      // above, so a head's box includes the glide's first offset), and how
      // far each reaches past the next column's drawn left edge, or past
      // the table's end.
      const heads = [
        ...root.querySelectorAll<HTMLElement>("thead th[data-column]"),
      ].filter((th) => th.getClientRects().length > 0);
      const drawn = heads.map((th) => th.getBoundingClientRect());
      const end = root.getBoundingClientRect().right;
      const reaching = heads.flatMap((th, i) => {
        const over = drawn[i].right - (drawn[i + 1]?.left ?? end);
        return over > 1 ? [{ id: th.dataset.column!, over }] : [];
      });
      for (const { id, over } of reaching)
        for (const cell of cellsOf(id))
          cell.style.setProperty("--cl-grew", `${over}px`);
      mark(
        reaching.flatMap(({ id }) => cellsOf(id)),
        "data-grow",
      );
      if (reaching.length) last = motionMs("--motion-continuity", 340);
      // The last column, drawn at its old place but already at its new
      // width, reaches past the table's end until it lands. A frame that
      // has nothing to scroll at rest shows no scrollbar for it meanwhile
      // (data-gliding: overflow hidden, still a scroll container, so
      // nothing under it moves).
      const frame = scroller.current;
      if (
        frame &&
        !scrollsNow.current &&
        reaching.some(
          ({ id }) => id === heads[heads.length - 1]?.dataset.column,
        )
      )
        mark([frame], "data-gliding");
    }
    if (!marked.length) return;
    const clear = () => {
      for (const [el, attribute] of marked) {
        el.removeAttribute(attribute);
        if (attribute === "data-grow")
          (el as HTMLElement).style.removeProperty("--cl-grew");
      }
      // The frame's edge fades were last measured with a column still
      // reaching past the table's end: measure them again at rest.
      scroller.current?.dispatchEvent(new Event("scroll"));
    };
    // Two frames past the longest, so a late first frame never cuts it.
    const timer = window.setTimeout(clear, Math.max(duration, last) + 34);
    return () => {
      window.clearTimeout(timer);
      clear();
    };
  }, [columnKey]);
  const remove = (id: string) => {
    const index = selected.findIndex((b) => b.id === id);
    focusAfterRemoval.current =
      selected[index + 1]?.id || selected[index - 1]?.id || "";
    leaveFootprint(exitLayer.current, id);
    onRemove(id);
  };
  const rows = useMemo(
    () =>
      selected.map((b) => {
        const appearances = atlas.crosswalk.filter(
          (row) => row.catalog_id === b.id,
        );
        return {
          benchmark: b,
          mentions: appearances.length,
          reports: new Set(appearances.map((row) => row.release)).size,
          cohorts: catalogScoreCohortCount(b.id),
        };
      }),
    [items],
  );
  const activeDomains = domains.filter(
    (domain) =>
      showAll ||
      selected.some((b) => b.classification.domains.includes(domain.id)),
  );
  // One count head for the chart, on a scale that always contains its
  // largest count (a mention count is never below its distinct reports).
  const scale = countScale(
    Math.max(0, ...rows.flatMap((row) => [row.mentions, row.reports])),
  );
  // When the head's scale changes (the record holding the largest count
  // left), its labels crossfade and every bar re-grows once from zero on
  // the new scale, instead of gliding from a length on the old one.
  const firstScale = useRef(scale.key);
  useLayoutEffect(() => {
    const chart = mentionChart.current;
    const duration = motionMs("--motion-continuity", 340);
    if (!chart || scale.key === firstScale.current || !duration) return;
    firstScale.current = scale.key;
    chart.dataset.restaged = "";
    const timer = window.setTimeout(() => {
      delete chart.dataset.restaged;
    }, 600);
    return () => window.clearTimeout(timer);
  }, [scale.key]);
  const shared = domains.filter(
    (domain) =>
      selected.length > 1 &&
      selected.every((b) => b.classification.domains.includes(domain.id)),
  );
  const sharedIds = new Set(shared.map((domain) => domain.id));
  const represented = new Set(selected.flatMap((b) => b.classification.domains))
    .size;
  const snapshotDate = String(atlas.stats.snapshot_date);
  const snapshot = `Source catalog · ${formatDay(snapshotDate)}`;
  const mapping = catalogMappingCoverage();

  if (!selected.length)
    return (
      <section
        className="panel comparison-empty"
        aria-label="Benchmark comparison"
      >
        <div className="empty-state">
          <div className="comparison-empty-mark" aria-hidden="true">
            <Columns3 size={31} strokeWidth={1.1} />
          </div>
          <h2 ref={emptyHeading} tabIndex={-1}>
            See how the evaluations differ.
          </h2>
          <p>
            Add up to six records from the catalog to set their capability
            membership, their presence in frontier reports and their reported
            results side by side.
          </p>
          <span className="comparison-empty-footnote">
            Membership is an inferred classification · counts, not rankings
          </span>
        </div>
      </section>
    );

  const exportComparison = () =>
    downloadFile(
      "unibench-benchmark-comparison.csv",
      chartCsv([
        [
          "benchmark_id",
          "benchmark_name",
          "domain",
          "inferred_membership",
          "report_mentions",
          "distinct_reports",
          "score_cohorts",
          "snapshot",
        ],
        ...rows.flatMap((row) =>
          domains.map((domain) => [
            row.benchmark.id,
            row.benchmark.name,
            domain.label,
            row.benchmark.classification.domains.includes(domain.id),
            row.mentions,
            row.reports,
            row.cohorts || "none_mapped",
            snapshotDate,
          ]),
        ),
      ]),
      "text/csv;charset=utf-8",
    );

  const cohortButton = (row: (typeof rows)[number]) => (
    <button
      type="button"
      className="cl-cohort"
      data-cohorts={row.cohorts}
      onClick={() => onInspect(row.benchmark.id)}
      aria-label={`${cohortWords(row.cohorts)} for ${row.benchmark.name}: inspect in the catalog`}
    >
      {cohortWords(row.cohorts)}
    </button>
  );

  // Metadata rows: in the table on a wide lab, in each plate's "Record
  // details" on a narrow one.
  const metadata: [label: string, value: (b: Benchmark) => ReactNode][] = [
    ["Classification status", (b) => b.classification.confidence],
    [
      "Evidence state",
      (b) => evidenceLabels[b.verification_status] || b.verification_status,
    ],
    ["Benchmark family", (b) => b.family || "Not specified"],
    ["Version / track", (b) => b.version_or_track || "Not specified"],
    ["Source collection", (b) => b.source],
    [
      "Specific capabilities",
      (b) => (
        <div className="comparison-leaves">
          {b.classification.leaves.length
            ? b.classification.leaves.map((id) => (
                <span key={id}>{leafLabel(id)}</span>
              ))
            : "Unresolved"}
        </div>
      ),
    ],
  ];

  return (
    <section
      className="comparison-view"
      aria-label="Benchmark comparison"
      ref={view}
    >
      {/* A3: the section kicker crosses the lab's top rule. The page header
          above leaves more than the crossing plus 8px of empty ground. */}
      <div className="comparison-heading">
        <h2 className="cl-kicker">Membership and report presence</h2>
        <div className="cl-lead">
          <div
            className="comparison-summary"
            role="group"
            aria-label="Comparison summary"
          >
            <span>
              <strong>{selected.length}</strong>{" "}
              {selected.length === 1 ? "selected record" : "selected records"}
            </span>
            <span>
              <strong>{represented}</strong>{" "}
              {represented === 1 ? "represented domain" : "represented domains"}
            </span>
            <span>
              <strong>{shared.length}</strong>{" "}
              {shared.length === 1 ? "shared domain" : "shared domains"}
              {selected.length === 1 && <small> (select another record)</small>}
            </span>
          </div>
          <button className="button small" onClick={exportComparison}>
            <Download size={14} /> Export comparison
          </button>
        </div>
      </div>
      <div className="data-notice">
        <Info size={13} />
        <p>
          <strong>These are benchmark characteristics.</strong> Ontology
          membership is inferred navigation metadata. Numeric model scores were
          not included in the source catalog, so this view does not rank model
          performance. Some records have reported results in the Model scores
          snapshot through the catalog mapping; see each record's inspector.
        </p>
      </div>
      <div className="panel comparison-membership">
        <div className="panel-header">
          <div>
            <h3 className="panel-title">Capability membership</h3>
            <div
              className="cl-legend"
              role="group"
              aria-label="Membership legend"
            >
              <span>
                <i
                  className="membership-mark cl-legend-assigned"
                  aria-hidden="true"
                />
                Assigned, drawn in its domain's colour
              </span>
              <span>
                <i className="membership-dash" aria-hidden="true" />
                Not assigned
              </span>
              <span className="cl-legend-note">
                Inferred classification, not a capability score
              </span>
            </div>
          </div>
          <label className="comparison-toggle">
            <input
              type="checkbox"
              checked={showAll}
              onChange={(event) => setShowAll(event.target.checked)}
            />{" "}
            All domains
          </label>
        </div>
        {/* A narrow lab names each record on a numbered plate; the table's
            columns then carry only the number. */}
        {/* A plate reads as it is drawn: its name and, beside it at the
            top right, its remove button, then kind and source, reported
            results and the record's details. */}
        <ol
          className="comparison-plates"
          aria-label="Compared records"
          ref={plates}
        >
          {rows.map((row, index) => {
            const b = row.benchmark;
            return (
              <li key={b.id} data-flip={b.id} className="cl-phone-plate">
                <span className="cl-key" data-key-for={b.id} aria-hidden="true">
                  {index + 1}
                </span>
                <button
                  type="button"
                  className="cl-plate-name"
                  onClick={() => onInspect(b.id)}
                  aria-label={`Inspect ${b.name} in the catalog`}
                >
                  <PlateName name={b.name} />
                </button>
                <button
                  type="button"
                  className="icon-button cl-remove"
                  data-remove={b.id}
                  onClick={() => remove(b.id)}
                  aria-label={`Remove ${b.name} from comparison`}
                >
                  <X size={14} />
                </button>
                <span className="cl-plate-meta">{meta(b)}</span>
                <span className="cl-plate-cohorts">
                  <span className="cl-plate-cohorts-label">
                    Reported results
                  </span>
                  {cohortButton(row)}
                </span>
                <details className="cl-record-details">
                  <summary>Record details</summary>
                  <dl>
                    {metadata.map(([label, value]) => (
                      <div key={label}>
                        <dt>{label}</dt>
                        <dd>{value(b)}</dd>
                      </div>
                    ))}
                  </dl>
                </details>
              </li>
            );
          })}
        </ol>
        {/* The columns are planned to fit, so the frame does not scroll;
            should zoomed text still overflow it, it becomes a tab stop
            that says so. */}
        <div
          className="comparison-matrix-scroll edge-fade-x"
          ref={scroller}
          role="group"
          data-scrolls={scrolls ? "" : undefined}
          tabIndex={scrolls ? 0 : undefined}
          aria-label={
            scrolls
              ? "Capability membership table, scrolls sideways"
              : "Capability membership table"
          }
        >
          <div
            className="comparison-exit-layer"
            ref={exitLayer}
            aria-hidden="true"
          />
          <table
            className="comparison-membership-table"
            ref={table}
            style={{ "--cl-cols": selected.length } as CSSProperties}
          >
            <caption className="sr-only">
              Inferred domain membership for the selected benchmarks. A dash
              means not assigned in this catalog classification, not an absence
              of capability.
            </caption>
            <thead>
              <tr>
                <th scope="col" className="cl-head">
                  <span className="sr-only">Evaluation domain: </span>
                  <span className="cl-head-words">
                    {dotted(
                      "assigned",
                      "inferred classification",
                      "not a capability score",
                    )}
                  </span>
                </th>
                {selected.map((b, index) => (
                  <th
                    key={b.id}
                    scope="col"
                    data-column={b.id}
                    aria-label={b.name}
                  >
                    {/* A9: the record's name crosses the table's top rule. */}
                    <div className="cl-plate">
                      <button
                        type="button"
                        className="cl-plate-name"
                        onClick={() => onInspect(b.id)}
                        aria-label={`Inspect ${b.name} in the catalog`}
                      >
                        <PlateName name={b.name} />
                      </button>
                      <button
                        type="button"
                        className="icon-button cl-remove"
                        data-remove={b.id}
                        onClick={() => remove(b.id)}
                        aria-label={`Remove ${b.name} from comparison`}
                      >
                        <X size={14} />
                      </button>
                      <span className="cl-plate-meta">{meta(b)}</span>
                    </div>
                    <span
                      className="cl-key"
                      data-key-for={b.id}
                      aria-hidden="true"
                    >
                      {index + 1}
                    </span>
                    <span className="sr-only cl-key-name">{b.name}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {activeDomains.map((domain, row) => {
                const isShared = sharedIds.has(domain.id);
                return (
                  <tr
                    key={domain.id}
                    className={isShared ? "is-shared" : undefined}
                    style={{ "--row": Math.min(row, 8) } as CSSProperties}
                  >
                    <th
                      scope="row"
                      className={isShared ? "ev-ink" : undefined}
                      style={isShared ? ink(domain.id) : undefined}
                    >
                      <span className="cl-domain">
                        <i
                          className="comparison-domain-marker ev-ink"
                          style={ink(domain.id)}
                          aria-hidden="true"
                        />
                        {domain.label}
                      </span>
                      {isShared && (
                        <span className="cl-shared">
                          shared by all {selected.length}
                        </span>
                      )}
                    </th>
                    {selected.map((b) => {
                      const present = b.classification.domains.includes(
                        domain.id,
                      );
                      return (
                        <td
                          key={b.id}
                          data-column={b.id}
                          className={present ? "is-assigned ev-ink" : undefined}
                          style={present ? ink(domain.id) : undefined}
                        >
                          <span
                            role="img"
                            className={
                              present
                                ? "membership-indicator present"
                                : "membership-indicator"
                            }
                            aria-label={
                              present
                                ? "Assigned, inferred classification"
                                : "Not assigned"
                            }
                          >
                            <i
                              className={
                                present ? "membership-mark" : "membership-dash"
                              }
                            />
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
              <tr className="comparison-metadata-row comparison-cohort-row">
                <th scope="row">
                  <span>Reported results in this snapshot</span>
                  <span className="cl-row-note">
                    One cohort is one report on one evaluation; the catalog
                    mapping links {mapping.linked} of {mapping.total}{" "}
                    evaluations
                  </span>
                </th>
                {rows.map((row) => (
                  <td key={row.benchmark.id} data-column={row.benchmark.id}>
                    {cohortButton(row)}
                  </td>
                ))}
              </tr>
              {metadata.map(([label, value]) => (
                <tr className="comparison-metadata-row" key={label}>
                  <th scope="row">{label}</th>
                  {selected.map((b) => (
                    <td key={b.id} data-column={b.id}>
                      <span className="cl-cell">{value(b)}</span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="map-footer">
          <span>{snapshot}</span>
          <span>Not assigned is not a capability score.</span>
        </div>
      </div>
      <div className="panel comparison-mentions">
        <div className="panel-header">
          <div>
            <h3 className="panel-title">Presence in frontier reports</h3>
            <div
              className="mention-legend"
              role="group"
              aria-label="Presence legend"
            >
              <span>
                <i className="mention-swatch" aria-hidden="true" /> Report
                mentions
              </span>
              <span>
                <i className="report-swatch" aria-hidden="true" /> Distinct
                reports
              </span>
              <span>
                <i className="zero-swatch" aria-hidden="true" /> 0: no captured
                mention
              </span>
            </div>
          </div>
        </div>
        <div
          className="mention-chart"
          ref={mentionChart}
          role="img"
          aria-label={`Report presence, a count, not a ranking. ${rows
            .map(
              (row) =>
                `${row.benchmark.name}: ${plural(row.mentions, "mention", "mentions")} in ${plural(row.reports, "distinct report", "distinct reports")}`,
            )
            .join("; ")}.`}
        >
          {/* B8: one count head over the plot lane, on a scale whose last
              tick contains the largest count. When the scale changes the
              head is redrawn and every bar re-grows from zero on it. */}
          <div className="mention-head-row">
            <DimensionHead
              key={scale.key}
              scale={scale}
              words="count · not a ranking"
            />
          </div>
          {rows.map((row, index) => (
            <div
              className="mention-chart-row"
              key={row.benchmark.id}
              data-flip={row.benchmark.id}
            >
              <span className="mention-row-name">
                <span
                  className="cl-key"
                  data-key-for={row.benchmark.id}
                  aria-hidden="true"
                >
                  {index + 1}
                </span>
                {row.benchmark.name}
              </span>
              <div className="mention-pair">
                {(
                  [
                    ["mentions", row.mentions, "mention-bar"],
                    ["reports", row.reports, "mention-rule"],
                  ] as const
                ).map(([kind, count, mark]) => {
                  const at = `${(count / scale.max) * 100}%`;
                  return (
                    <div
                      className="mention-track"
                      data-kind={kind}
                      data-count={count}
                      key={kind}
                      style={{ "--at": at } as CSSProperties}
                    >
                      {count > 0 ? (
                        <span
                          key={`${mark}-${scale.key}`}
                          className={mark}
                          style={{ width: at }}
                        />
                      ) : (
                        <span className="mention-zero" />
                      )}
                      <b>{count}</b>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
        <div className="map-footer">
          <span>{snapshot} · release-to-benchmark crosswalk</span>
          <span>0 means no captured mention.</span>
        </div>
      </div>
    </section>
  );
}

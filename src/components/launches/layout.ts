/*
 * The release timeline's layout: a pure function of the marks, the lanes,
 * the survey gaps, the date window and the plot width (SPEC §3.3, C-17,
 * C-18). The view never reads the DOM to place a mark, so a mark that
 * changes place between two layouts tweens from the layout delta alone
 * (tween.ts), and the focus target and the reticle come from the same
 * numbers the marks are drawn at.
 *
 * Geometry (rendered px; the SVG is drawn at 1 user unit per px):
 *  - a day is a circle r 4; a month-only date a 6px bar across its month;
 *  - an unverified date is hollow (1.5 stroke); a confirmed date that rests
 *    only on secondary pages gains a 1.5px halo ring 2px out;
 *  - within a lane, marks closer than a mark's width stack upward in up to
 *    four tiers; the fifth and later become one "+n" plate per cluster, in a
 *    plate row above the tiers, so no two drawn marks of a lane overlap;
 *  - each mark and plate has a hit shape of at least 24 x 24 px (C-18).
 */

import {
  dayNumber,
  type Mark,
  type SurveyGaps,
  type SurveyKind,
} from "./ledgerModel";

export const R = 4;
export const STROKE = 1.5;
export const HALO_OFFSET = 2;
export const BAR_H = 6;
export const TIER = 18;
export const MAX_TIERS = 4;
export const HIT = 24;
export const AXIS_H = 44;
/** Air between two marks of one tier. */
const GAP = 2;
/** Marks at the window's edges stay whole. */
const PAD_X = 14;
/** Air above a lane's highest row. */
const LANE_TOP = 6;
/** The row under the marks that holds the survey words. */
const LANE_TEXT = 18;
/** The advance of one 12px IBM Plex Mono glyph. */
export const CHAR_W = 7.2;
const PLATE_H = 16;

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
export type MarkShape =
  | "confirmed-day"
  | "hollow-day"
  | "confirmed-month"
  | "hollow-month"
  | "confirmed-secondary-day"
  | "confirmed-secondary-month";
export interface LaidMark extends Mark {
  /** Anchor: the dot's centre, or a bar's left end, at its tier's centre line. */
  x: number;
  cy: number;
  /** A month bar's drawn width (0 for a dot). */
  barWidth: number;
  tier: number;
  dataMark: MarkShape;
  /** The drawn extent, halo and stroke included. */
  box: Box;
  /** The pointer and focus target, at least 24 x 24. */
  hit: Box;
}
export interface Plate {
  key: string;
  provider: string;
  x: number;
  cy: number;
  width: number;
  /** The marks it stands for, in date order. */
  members: Mark[];
  dataMark: "plate";
  box: Box;
  hit: Box;
}
export type Item = LaidMark | Plate;
export const isPlate = (item: Item): item is Plate => item.dataMark === "plate";

export interface SpanDraw {
  kind: SurveyKind;
  from: string;
  through: string;
  x0: number;
  x1: number;
  /** The words drawn on the lane, or null when the span is too narrow for them. */
  words: string | null;
  quote: string;
}
export interface Lane {
  provider: string;
  top: number;
  height: number;
  /** The centre line of tier 0. */
  base: number;
  marks: LaidMark[];
  plates: Plate[];
  /** Marks and plates in reading order: left to right, lower tier first. */
  order: Item[];
  spans: SpanDraw[];
}
export interface Tick {
  x: number;
  label: string | null;
  major: boolean;
}
export interface TimelineLayout {
  width: number;
  height: number;
  /** Where the axis baseline is drawn. */
  axisY: number;
  lanes: Lane[];
  ticks: Tick[];
  /** The data-end rule and its words, when the window reaches the data end. */
  end: { x: number; label: string } | null;
  /** Placed items drawn: marks plus every plate member. */
  count: number;
  /** Each mark and plate's anchor, for the tween between two layouts. */
  positions: Map<string, { x: number; y: number }>;
}

export interface LayoutOptions {
  /** First and last day of the window drawn (inclusive). */
  start: string;
  end: string;
  /** Where the data ends (drawn as a dashed rule with its words). */
  dataEnd: string;
  /** "data ends 21 Oct 2026 (import date)": what the data-end date is. */
  endLabel?: string;
  width: number;
}

const QUARTER_LABEL = ["", "Q2", "Q3", "Q4"];

/** The months [first, last] of a "YYYY-MM" mark, as day numbers (last exclusive). */
function monthDays(month: string) {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  return {
    from: Math.round(Date.UTC(y, m - 1, 1) / 86_400_000),
    to: Math.round(Date.UTC(y, m, 1) / 86_400_000),
  };
}

/** Whether a mark lies inside [start, end]: a day inside it, or a whole month. */
export function inWindow(
  mark: Pick<Mark, "date" | "precision">,
  start: string,
  end: string,
): boolean {
  const d0 = dayNumber(start);
  const d1 = dayNumber(end) + 1;
  if (mark.precision === "month") {
    const { from, to } = monthDays(mark.date);
    return from >= d0 && to <= d1;
  }
  const day = dayNumber(mark.date);
  return day >= d0 && day < d1;
}

export function layoutTimeline(
  marks: readonly Mark[],
  lanes: readonly string[],
  gaps: SurveyGaps,
  options: LayoutOptions,
): TimelineLayout {
  const d0 = dayNumber(options.start);
  const d1 = dayNumber(options.end) + 1;
  const width = Math.max(240, Math.round(options.width));
  const span = Math.max(1, d1 - d0);
  const xOf = (day: number) =>
    PAD_X + ((day - d0) / span) * (width - 2 * PAD_X);

  const positions = new Map<string, { x: number; y: number }>();
  const laid: Lane[] = [];
  let top = 0;
  let count = 0;
  for (const provider of lanes) {
    // Each mark's horizontal extent first; tiers and the lane's height follow.
    const own = marks
      .filter(
        (mark) =>
          mark.provider === provider &&
          inWindow(mark, options.start, options.end),
      )
      .map((mark) => {
        const hollow = mark.check === "unverified";
        const halo = mark.secondaryOnly;
        if (mark.precision === "month") {
          const { from, to } = monthDays(mark.date);
          const x0 = xOf(from);
          const barWidth = Math.max(3, xOf(to) - x0);
          const pad = halo ? HALO_OFFSET + STROKE : hollow ? STROKE / 2 : 0;
          return {
            mark,
            x: x0,
            barWidth,
            left: x0 - pad,
            right: x0 + barWidth + pad,
            half: BAR_H / 2 + pad,
          };
        }
        const x = xOf(dayNumber(mark.date) + 0.5);
        const half = halo
          ? R + HALO_OFFSET + STROKE
          : hollow
            ? R + STROKE / 2
            : R;
        return { mark, x, barWidth: 0, left: x - half, right: x + half, half };
      })
      .sort(
        (a, b) =>
          a.left - b.left ||
          a.mark.date.localeCompare(b.mark.date) ||
          a.mark.key.localeCompare(b.mark.key),
      );
    const tierRight = Array.from({ length: MAX_TIERS }, () => -Infinity);
    const placed: { item: (typeof own)[number]; tier: number }[] = [];
    const overflow: { left: number; members: Mark[] }[] = [];
    for (const item of own) {
      const tier = tierRight.findIndex((right) => item.left >= right + GAP);
      if (tier >= 0) {
        tierRight[tier] = item.right;
        placed.push({ item, tier });
        continue;
      }
      const last = overflow.at(-1);
      if (
        last &&
        item.left <= last.left + plateWidth(last.members.length) + GAP
      )
        last.members.push(item.mark);
      else overflow.push({ left: item.left, members: [item.mark] });
    }
    // Plates grow with their count; one that would touch the next merges with it.
    const plates: { left: number; members: Mark[] }[] = [];
    for (const group of overflow) {
      const last = plates.at(-1);
      if (
        last &&
        group.left <= last.left + plateWidth(last.members.length) + GAP
      )
        last.members.push(...group.members);
      else plates.push({ left: group.left, members: [...group.members] });
    }
    const rows = plates.length
      ? MAX_TIERS + 1
      : Math.max(1, ...placed.map((p) => p.tier + 1));
    const height = LANE_TOP + rows * TIER + LANE_TEXT;
    const base = top + LANE_TOP + (rows - 1) * TIER + TIER / 2;

    const laneMarks: LaidMark[] = placed.map(({ item, tier }) => {
      const { mark } = item;
      const cy = base - tier * TIER;
      const shape = (
        mark.check === "unverified"
          ? `hollow-${mark.precision}`
          : mark.secondaryOnly
            ? `confirmed-secondary-${mark.precision}`
            : `confirmed-${mark.precision}`
      ) as MarkShape;
      const box = {
        x: item.left,
        y: cy - item.half,
        width: item.right - item.left,
        height: 2 * item.half,
      };
      const hitWidth = Math.max(HIT, box.width);
      const centre = box.x + box.width / 2;
      positions.set(mark.key, { x: item.x, y: cy });
      return {
        ...mark,
        x: item.x,
        cy,
        barWidth: item.barWidth,
        tier,
        dataMark: shape,
        box,
        hit: {
          x: centre - hitWidth / 2,
          y: cy - HIT / 2,
          width: hitWidth,
          height: HIT,
        },
      };
    });
    const plateCy = base - MAX_TIERS * TIER;
    const lanePlates: Plate[] = plates.map((group) => {
      const plateW = plateWidth(group.members.length);
      const members = [...group.members].sort(
        (a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key),
      );
      const key = `plate:${provider}:${members[0].key}`;
      const hitWidth = Math.max(HIT, plateW);
      positions.set(key, { x: group.left, y: plateCy });
      return {
        key,
        provider,
        x: group.left,
        cy: plateCy,
        width: plateW,
        members,
        dataMark: "plate",
        box: {
          x: group.left,
          y: plateCy - PLATE_H / 2,
          width: plateW,
          height: PLATE_H,
        },
        hit: {
          x: group.left + plateW / 2 - hitWidth / 2,
          y: plateCy - HIT / 2,
          width: hitWidth,
          height: HIT,
        },
      };
    });
    count +=
      laneMarks.length +
      lanePlates.reduce((n, plate) => n + plate.members.length, 0);

    const spans: SpanDraw[] = [];
    for (const gap of gaps.providers[provider]?.gaps ?? []) {
      const from = Math.max(dayNumber(gap.from), d0);
      const to = Math.min(dayNumber(gap.through) + 1, d1);
      if (to <= from) continue;
      const x0 = xOf(from);
      const x1 = xOf(to);
      const words =
        gap.kind === "not-surveyed" ? "Not surveyed" : "Partly surveyed";
      spans.push({
        kind: gap.kind,
        from: gap.from,
        through: gap.through,
        x0,
        x1,
        words: x1 - x0 >= words.length * CHAR_W + 8 ? words : null,
        quote: gap.quote,
      });
    }
    spans.sort((a, b) => a.x0 - b.x0);

    const order: Item[] = [...laneMarks, ...lanePlates].sort(
      (a, b) => a.box.x - b.box.x || b.cy - a.cy,
    );
    laid.push({
      provider,
      top,
      height,
      base,
      marks: laneMarks,
      plates: lanePlates,
      order,
      spans,
    });
    top += height;
  }

  const ticks: Tick[] = [];
  const firstYear = Number(options.start.slice(0, 4));
  const lastYear = Number(options.end.slice(0, 4));
  const quarterLabels = lastYear - firstYear < 2;
  for (let year = firstYear; year <= lastYear; year += 1)
    for (let q = 0; q < 4; q += 1) {
      const day = Math.round(Date.UTC(year, q * 3, 1) / 86_400_000);
      if (day < d0 || day >= d1) continue;
      ticks.push({
        x: xOf(day),
        label: q === 0 ? String(year) : quarterLabels ? QUARTER_LABEL[q] : null,
        major: q === 0,
      });
    }
  const endDay = dayNumber(options.dataEnd) + 1;
  const end =
    endDay > d0 && endDay <= d1
      ? {
          x: xOf(endDay),
          label: options.endLabel ?? `data ends ${options.dataEnd}`,
        }
      : null;

  return {
    width,
    height: top + AXIS_H,
    axisY: top,
    lanes: laid,
    ticks,
    end,
    count,
    positions,
  };
}

/** A "+n" plate's width: its glyphs plus 3px of air each side, never under 18px. */
export function plateWidth(members: number): number {
  return Math.max(18, Math.ceil((String(members).length + 1) * CHAR_W + 6));
}

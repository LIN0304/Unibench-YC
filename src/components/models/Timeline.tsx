import {
  Component,
  Fragment,
  startTransition,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { CSSProperties } from "react";
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
} from "lucide-react";
import { cellState, countScale } from "../../lib/cohort";
import { dayOf, formatDay } from "../../lib/modelCardLayout";
import {
  dateNumber,
  dateString,
  scoreBenchmarkById,
  openObservations as scoreObservations,
  scoreSources,
  timelineMax,
  timelineMin,
} from "../../lib/modelScores";
import type { ScoreSource } from "../../lib/modelScores";
import { REPLAY_STEP_MS, useReducedMotion } from "../../lib/motion";
import { EvidenceMark } from "../evidence/EvidenceMark";
import "./timeline.css";

/* ---- What the timeline measures ---------------------------------------- */
/* Every figure here is a count of cells, per report. Cells without a number
   keep their kind (not reported, plotted without a number, not applicable),
   so the caps above the stems and the list below never merge them. */

interface ReportCount {
  source: ScoreSource;
  numeric: number;
  notReported: number;
  unlabeled: number;
  notApplicable: number;
  cells: number;
}

interface CountTotals {
  numeric: number;
  notReported: number;
  unlabeled: number;
  notApplicable: number;
  cells: number;
}

interface ReportDay extends CountTotals {
  day: number;
  reports: ReportCount[];
}

const sum = (reports: ReportCount[]): CountTotals => ({
  numeric: reports.reduce((n, r) => n + r.numeric, 0),
  notReported: reports.reduce((n, r) => n + r.notReported, 0),
  unlabeled: reports.reduce((n, r) => n + r.unlabeled, 0),
  notApplicable: reports.reduce((n, r) => n + r.notApplicable, 0),
  cells: reports.reduce((n, r) => n + r.cells, 0),
});

const REPORTS: ReportCount[] = (() => {
  const counts = new Map(
    scoreSources.map((source) => [
      source.id,
      {
        source,
        numeric: 0,
        notReported: 0,
        unlabeled: 0,
        notApplicable: 0,
        cells: 0,
      },
    ]),
  );
  for (const o of scoreObservations) {
    const report = counts.get(o.sourceId);
    if (!report) continue;
    const state = cellState(o);
    report.cells++;
    if (state === "numeric") report.numeric++;
    else if (state === "unlabeled-chart-point") report.unlabeled++;
    else if (state === "not-applicable") report.notApplicable++;
    else report.notReported++;
  }
  return [...counts.values()];
})();

/** One entry per distinct report date, oldest first; same-day reports stack. */
const REPORT_DAYS: ReportDay[] = (() => {
  const byDay = new Map<number, ReportCount[]>();
  for (const report of REPORTS) {
    const day = dayOf(report.source.publishedAt);
    if (day == null) continue;
    byDay.set(day, [...(byDay.get(day) ?? []), report]);
  }
  return [...byDay]
    .sort(([a], [b]) => a - b)
    .map(([day, reports]) => ({ day, reports, ...sum(reports) }));
})();
const DAYS = REPORT_DAYS.map((d) => d.day);

/** Reports without a date: never placed on the ruler, kept in their own bin. */
const UNDATED = REPORTS.filter((r) => dayOf(r.source.publishedAt) == null);
const UNDATED_TOTALS = sum(UNDATED);

/* One count head for every mark in the figure, the Undated bin included, so
   its last tick contains the tallest stack (numeric stem plus its cap). */
const SCALE = countScale(
  Math.max(0, UNDATED_TOTALS.cells, ...REPORT_DAYS.map((d) => d.cells)),
);
const SPAN_DAYS = timelineMax - timelineMin + 1;

/** First-of-month ticks the true-date ruler prints ("Jun 2026", "Jul", …). */
const MONTHS = (() => {
  const out: { day: number; label: string; year: number | null }[] = [];
  const first = new Date(timelineMin * 86_400_000);
  for (
    let m = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), 1));
    Math.round(m.getTime() / 86_400_000) <= timelineMax;
    m = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 1))
  ) {
    const day = Math.round(m.getTime() / 86_400_000);
    if (day < timelineMin) continue;
    out.push({
      day,
      label: formatDay(dateString(day)).split(" ")[1],
      // The first tick carries the year, unless the ruler is too short for it.
      year: out.length ? null : m.getUTCFullYear(),
    });
  }
  return out;
})();

/** "9 Jul": a chip's and a range's visible date; the name carries the year. */
const dayMonth = (day: number) =>
  formatDay(dateString(day)).split(" ").slice(0, 2).join(" ");

/** The report dates by month, for the chip row ("Jul": 9, 30). */
const CHIP_MONTHS = (() => {
  const out: { label: string; days: ReportDay[] }[] = [];
  for (const d of REPORT_DAYS) {
    const label = dayMonth(d.day).split(" ")[1];
    if (out.at(-1)?.label === label) out.at(-1)!.days.push(d);
    else out.push({ label, days: [d] });
  }
  return out;
})();

const reportsIn = (start: number, end: number) =>
  REPORT_DAYS.filter((d) => d.day >= start && d.day <= end);

/** For each report, the models it gives a number for: on any benchmark, and
    benchmark by benchmark. */
const NUMBERED = (() => {
  const out = new Map<
    string,
    { any: Set<string>; on: Map<string, Set<string>> }
  >();
  for (const o of scoreObservations) {
    if (cellState(o) !== "numeric") continue;
    let report = out.get(o.sourceId);
    if (!report)
      out.set(o.sourceId, (report = { any: new Set(), on: new Map() }));
    report.any.add(o.modelId);
    const models = report.on.get(o.benchmarkId) ?? new Set<string>();
    models.add(o.modelId);
    report.on.set(o.benchmarkId, models);
  }
  return out;
})();

/** Each report's benchmarks as Compare's metric menu lists them: by name. */
const METRIC_MENU = (() => {
  const out = new Map<string, string[]>();
  for (const o of scoreObservations) {
    const ids = out.get(o.sourceId) ?? [];
    if (!ids.includes(o.benchmarkId) && scoreBenchmarkById.has(o.benchmarkId))
      ids.push(o.benchmarkId);
    out.set(o.sourceId, ids);
  }
  for (const ids of out.values())
    ids.sort((a, b) =>
      scoreBenchmarkById
        .get(a)!
        .name.localeCompare(scoreBenchmarkById.get(b)!.name),
    );
  return out;
})();

/** Of reports on one date, the one with the most numeric cells. */
const fullest = (reports: ReportCount[]) =>
  [...reports].sort((a, b) => b.numeric - a.numeric)[0]?.source ?? null;

/**
 * The report a replay lends Compare: the newest one dated inside the window
 * that Compare can draw. Compare draws one benchmark of a report (the
 * reader's, when the report has it, else the first in the report's menu)
 * and, with models in its tray, only those models. So the newest report
 * whose drawn benchmark gives a model on show a number comes first; without
 * the reader's benchmark, a number on any benchmark (what Profiles draws);
 * then simply the newest report. Two reports on one date: the one with more
 * numeric cells.
 */
function replayReport(
  start: number,
  end: number,
  comparing: readonly string[] = [],
  metricId?: string,
): ScoreSource | null {
  const days = reportsIn(start, end);
  const draws = (report: ReportCount, onMetric: boolean) => {
    const numbered = NUMBERED.get(report.source.id);
    if (!numbered) return false;
    let models = numbered.any;
    if (onMetric) {
      const menu = METRIC_MENU.get(report.source.id) ?? [];
      const metric = menu.includes(metricId!) ? metricId! : menu[0];
      models = numbered.on.get(metric) ?? new Set();
    }
    return comparing.length
      ? comparing.some((id) => models.has(id))
      : models.size > 0;
  };
  for (const onMetric of metricId ? [true, false] : [false])
    for (let i = days.length - 1; i >= 0; i--) {
      const drawn = days[i].reports.filter((r) => draws(r, onMetric));
      if (drawn.length) return fullest(drawn);
    }
  const newest = days.at(-1);
  return newest ? fullest(newest.reports) : null;
}

const count = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

/** "Through 9 Jul 2026 · 3 reports": the replay's readout, always derived. */
const throughWords = (start: number, end: number) =>
  `Through ${formatDay(dateString(end))} · ${count(
    reportsIn(start, end).reduce((n, d) => n + d.reports.length, 0),
    "report",
    "reports",
  )}`;

/** A cap's kinds, bottom to top, in the evidence marks' own order. */
const KINDS = [
  ["notReported", "not-reported", "not reported"],
  ["unlabeled", "unlabeled-chart-point", "plotted without a number"],
  ["notApplicable", "not-applicable", "not applicable"],
] as const;

function kindWords(t: CountTotals) {
  return [
    `${t.numeric} numeric`,
    ...KINDS.filter(([key]) => t[key] > 0).map(
      ([key, , words]) => `${t[key]} ${words}`,
    ),
  ].join(", ");
}

const pct = (n: number) => `${n * 100}%`;
const x = (day: number) => pct((day - timelineMin + 0.5) / SPAN_DAYS);

const dayOfMonth = (day: number) => new Date(day * 86_400_000).getUTCDate();
const monthOf = (day: number) => new Date(day * 86_400_000).getUTCMonth();

/** Clear space kept between two report-date labels on the ruler. */
const LABEL_GAP = 6;

/** The ruler's width and its label face's advances, measured. */
interface RulerFace {
  width: number;
  digit: number;
  dash: number;
  dot: number;
}

interface DayLabel {
  days: number[];
  text: string;
  left: number;
  width: number;
}

/**
 * A label's dates as days of the month: a run of consecutive report dates
 * as a range ("12–13"), dates apart joined by a dot ("12–13·20–21"), so a
 * label never reads as a span through days without a report.
 */
function labelText(days: number[]) {
  const runs: number[][] = [];
  for (const day of days) {
    const run = runs.at(-1);
    if (run && day === run.at(-1)! + 1) run.push(day);
    else runs.push([day]);
  }
  return runs
    .map((run) =>
      run.length > 1
        ? `${dayOfMonth(run[0])}–${dayOfMonth(run.at(-1)!)}`
        : `${dayOfMonth(run[0])}`,
    )
    .join("·");
}

/**
 * The ruler's report-date labels: each report date's day of the month under
 * its stem, and where two would touch, one label for both, as the Model
 * Card's dateline merges its labels, centred under the ticks of the dates it
 * names. Merges stay inside a month, since the month row beneath names it.
 * When labels of two months would still touch, the ruler is too short to
 * name each date: there are no labels (null), and the report-date chips,
 * grouped by month there, name every date instead.
 */
function dayLabels(face: RulerFace): DayLabel[] | null {
  const { width } = face;
  if (!width) return null;
  const at = (day: number) => ((day - timelineMin + 0.5) / SPAN_DAYS) * width;
  const place = (days: number[]): DayLabel => {
    const text = labelText(days);
    const count = (glyph: RegExp) => text.match(glyph)?.length ?? 0;
    const w =
      count(/\d/g) * face.digit +
      count(/–/g) * face.dash +
      count(/·/g) * face.dot;
    const anchor = (at(days[0]) + at(days.at(-1)!)) / 2;
    return {
      days,
      text,
      width: w,
      left: Math.max(0, Math.min(anchor - w / 2, width - w)),
    };
  };
  const labels = DAYS.map((day) => place([day]));
  for (;;) {
    // Merge the closest pair of touching labels inside one month, one pair
    // at a time, until none touch.
    let merge = -1;
    let closest = Infinity;
    let acrossMonths = false;
    for (let i = 1; i < labels.length; i++) {
      const a = labels[i - 1];
      const b = labels[i];
      if (b.left >= a.left + a.width + LABEL_GAP) continue;
      if (monthOf(a.days.at(-1)!) !== monthOf(b.days[0])) {
        acrossMonths = true;
        continue;
      }
      const apart = at(b.days[0]) - at(a.days.at(-1)!);
      if (apart < closest) {
        closest = apart;
        merge = i;
      }
    }
    if (merge < 0) return acrossMonths ? null : labels;
    labels.splice(
      merge - 1,
      2,
      place([...labels[merge - 1].days, ...labels[merge].days]),
    );
  }
}

/**
 * Calls `before` as a commit begins, before React changes anything on the
 * page for it: the one moment the page's scroll shows whatever happened
 * since the last commit (a scroll the browser has not reported yet) and
 * nothing of this commit's own change. It re-renders with its parent, so
 * it runs on every commit of the timeline.
 */
class BeforeCommit extends Component<{ before: () => void }> {
  getSnapshotBeforeUpdate() {
    this.props.before();
    return null;
  }
  // React pairs a snapshot with an update callback; there is nothing to do.
  componentDidUpdate() {}
  render() {
    return null;
  }
}

/** Keys that scroll the page unless the control in focus takes them. */
const SCROLL_KEYS = new Set([
  "PageUp",
  "PageDown",
  "Home",
  "End",
  "ArrowUp",
  "ArrowDown",
  " ",
]);

/** Whether a key press scrolls the page: a field, a select or a range takes
    its own keys, and Space presses a button or a summary. */
function scrollsPage(e: KeyboardEvent) {
  if (!SCROLL_KEYS.has(e.key) || !(e.target instanceof Element)) return false;
  if (e.target.closest("input, select, textarea, [contenteditable]"))
    return false;
  return !(e.key === " " && e.target.closest("button, summary"));
}

interface Props {
  start: number;
  end: number;
  onChange: (start: number, end: number) => void;
  /** Mirrors Model scores' "Include undated sources": the bin is excluded without it. */
  includeUndated?: boolean;
  /** The report Compare shows now (the "Score source report" select's value). */
  sourceId?: string;
  /** Lets a replay borrow Compare's report, and gives the reader's back. */
  onReplayReport?: (sourceId: string) => void;
  /** Models in Compare's tray: a replay lends a report that has one of them. */
  comparing?: readonly string[];
  /** The benchmark the reader picked for Compare: a replay lends a report
      whose drawn benchmark has a number for a model on show. */
  metricId?: string;
}

export function Timeline({
  start,
  end,
  onChange,
  includeUndated = true,
  sourceId,
  onReplayReport,
  comparing,
  metricId,
}: Props) {
  const titleId = useId();
  const hintId = useId();
  const noteId = useId();
  const rangeId = useId();
  const reduced = useReducedMotion();
  const [playing, setPlaying] = useState(false);
  // The reader's report as a stopped replay gave it back, and the window it
  // left, so the timeline can say why Compare is empty when that report
  // lies outside that window. Any later change of either retires the note.
  const [returned, setReturned] = useState<{
    id: string;
    start: number;
    end: number;
  } | null>(null);
  // What the reader sees: the props of the last commit, never of a render
  // still in progress. Pause holds this window, and a replay step counts as
  // shown only once it is in here.
  const live = useRef({
    start,
    end,
    sourceId,
    comparing,
    metricId,
    onChange,
    onReplayReport,
  });
  useLayoutEffect(() => {
    live.current = {
      start,
      end,
      sourceId,
      comparing,
      metricId,
      onChange,
      onReplayReport,
    };
  });

  // Every change the timeline makes itself (a replay step, the report a
  // replay gives back, a handle, a date, a chip) also redraws Compare above
  // it, whose height follows its report: the timeline, and the control under
  // the reader's pointer or finger (Pause, a handle), would move by Compare's
  // change in height. While the reader is at the timeline it holds still:
  // - Everything above the timeline leaves the browser's choice of anchor
  //   (overflow-anchor: none, and timeline.css takes out the boxes a window
  //   change restyles, which the browser would not anchor across), so the
  //   browser's own scroll anchoring keeps the timeline still.
  // - Where the browser does not (at the very top of a page, or a browser
  //   without scroll anchoring), the timeline measures its top as a change
  //   begins and once it has landed, and scrolls the page by exactly the
  //   difference, once, before the frame is painted.
  // - While a replay plays, Compare's block (the workspace marks it
  //   data-timeline-reserve) keeps the tallest height it has had since the
  //   replay began (or since the reader came back to the timeline, if they left
  //   it mid-replay), so a shorter report leaves ground under it: a replay step
  //   never pulls the timeline up, and at the top of a page, where no scroll
  //   can take a shrink back, nothing has to. That ground is the replay's
  //   alone. All of it goes in the commit in which the replay stops (Pause, its
  //   end, any other stop), the timeline held as above; and in the first commit
  //   after the reader has left the timeline (a pick in Compare's select, its
  //   metric or mode, the replay's next step) or at a press in Compare's block,
  //   with nothing held: the page then changes as it would with no hold.
  // A scroll the reader makes is never undone: the reader is at the
  // timeline from a press, a key or a click in it until they scroll or press
  // or type anywhere else; only their next act in the timeline brings the
  // hold back. Wheel and scroll keys let go as they arrive, and so does a
  // finger moving anywhere but on a handle (a finger dragging a handle moves
  // the window, not the page). Any other scroll the timeline did not make
  // (the scrollbar, a finger's pan, find in page, an assistive technology's
  // scroll into view, a script) lets go when it is seen: at the scroll
  // event, or as the next change begins to land, since a scroll made on the
  // page's own thread is reported only a frame later. The browser then
  // anchors that change where the reader went, as with no hold, so a reader
  // who scrolls up to read Compare keeps Compare still. (A smooth scroll a
  // script started a frame or two before a change lands has not moved the
  // page yet and cannot be seen: the browser carries it on by that change,
  // as it carries a running scroll with what it anchors, and where the
  // timeline scrolls the page itself, that scroll stops it.)
  const sectionRef = useRef<HTMLElement>(null);
  const hold = useRef({
    at: false,
    // The page's scroll, and the timeline's offset in the page and its
    // place in the viewport, when last checked.
    scrollY: 0,
    offset: 0,
    noted: 0,
    // Where the timeline was in the viewport when the reader came to it.
    top: 0,
    // What the hold has taken out of the browser's choice of anchor.
    above: [] as HTMLElement[],
    // The block kept from shrinking during a replay, and the height it keeps.
    kept: null as HTMLElement | null,
    height: 0,
  });
  /**
   * Takes everything before the timeline in the page's main content (its
   * earlier siblings, and those of each element it sits in, up to <main>)
   * out of the browser's choice of anchor (`on`), or gives it back. On while
   * the reader is at the timeline, so the browser anchors the page in it.
   * The page's chrome is sticky or fixed, and never an anchor. Set on the
   * elements themselves, so no style rule has to watch the page for it (a
   * :has() rule slowed every replay step); re-run after every commit, for an
   * element React has just made anew.
   */
  const mark = (on = hold.current.at) => {
    const h = hold.current;
    const section = on ? sectionRef.current : null;
    const main = section?.closest("main") ?? document.body;
    const above: HTMLElement[] = [];
    for (
      let el: Element | null = section;
      el && el !== main;
      el = el.parentElement
    )
      for (let s = el.previousElementSibling; s; s = s.previousElementSibling)
        if (s instanceof HTMLElement) above.push(s);
    for (const el of h.above)
      if (!above.includes(el)) el.style.removeProperty("overflow-anchor");
    for (const el of above)
      if (el.style.overflowAnchor !== "none")
        el.style.setProperty("overflow-anchor", "none");
    h.above = above;
  };
  /** Gives the block above the timeline its own height back: all the
      kept ground goes at once. */
  const free = () => {
    const h = hold.current;
    h.kept?.style.removeProperty("min-height");
    h.kept?.style.removeProperty("align-content");
    h.kept = null;
    h.height = 0;
  };
  /**
   * While a replay plays for a reader at the timeline, the block right above it
   * that the workspace marks data-timeline-reserve (on Compare's tab, Compare
   * and the dossier) keeps the tallest height it has had since the replay
   * began, or since the reader came back to the timeline (leaving gave all of
   * it back): a min-height of exactly its height, which changes nothing until a
   * shorter report would pull the timeline up. Its rows stay at its top, so the
   * kept height is ground under them. Written on the element itself, in the
   * frame a change lands, so it costs no render of the workspace. Play calls it
   * before its first step lands.
   */
  const keep = () => {
    const h = hold.current;
    // Folded away in a <details>, it is the fold that stands under the block.
    const own = sectionRef.current?.closest("details") ?? sectionRef.current;
    const block = own?.previousElementSibling;
    if (
      !h.at ||
      !replay.current.active ||
      !(block instanceof HTMLElement) ||
      !block.hasAttribute("data-timeline-reserve")
    )
      return;
    if (block !== h.kept) {
      free();
      h.kept = block;
      block.style.setProperty("align-content", "start");
    }
    const height = block.getBoundingClientRect().height;
    if (height > h.height + 0.25) {
      h.height = height;
      block.style.setProperty("min-height", `${height}px`);
    }
  };
  // The reader has left: nothing is held from here, and the kept ground
  // goes with the next commit (whatever makes it), so it never outlasts the
  // change it was kept for.
  const leave = () => {
    if (!hold.current.at) return;
    hold.current.at = false;
    mark();
  };
  /**
   * Notes the page's scroll and the timeline's offset in it, and says
   * whether the reader scrolled since the last note: the page scrolled by
   * more or less than the timeline moved in it (equal moves are the
   * browser, or the hold, keeping the timeline in place).
   */
  const notePage = () => {
    const section = sectionRef.current;
    if (!section) return false;
    const h = hold.current;
    // Layout first: reading it applies any anchoring still pending, so the
    // scroll read next is the one the offset was measured under.
    const top = section.getBoundingClientRect().top;
    const y = window.scrollY;
    const offset = top + y;
    const scrolled = y - h.scrollY;
    const shifted = offset - h.offset;
    h.scrollY = y;
    h.offset = offset;
    h.noted = top;
    return Math.abs(scrolled) >= 1 && Math.abs(scrolled - shifted) >= 1;
  };
  // As a commit begins: a scroll since the last note was not the browser's
  // anchoring for this commit (nothing has changed yet), so a scroll the
  // timeline cannot explain is the reader's, and the hold lets go before
  // the change lands, for the browser to anchor it where the reader went.
  // The top noted here is the timeline's before this commit.
  const beforeCommit = () => {
    if (hold.current.at && notePage()) leave();
  };
  // The props of the last commit: Compare's metric, its tray and its undated
  // sources change only at the reader's hand, never the timeline's.
  const seen = useRef({ metricId, comparing, includeUndated });
  useLayoutEffect(() => {
    const h = hold.current;
    const r = replay.current;
    const section = sectionRef.current;
    const was = seen.current;
    seen.current = { metricId, comparing, includeUndated };
    // A commit a playing replay did not make (a pick in Compare's own select,
    // its metric, its tray, a window the replay never asked for) is the
    // reader at Compare, however it came (a press, a key, an assistive
    // technology setting a value): they have left the timeline.
    if (
      r.active &&
      (start !== r.start ||
        !r.lent.has(end) ||
        (onReplayReport != null && sourceId !== r.lent.get(end)) ||
        metricId !== was.metricId ||
        comparing !== was.comparing ||
        includeUndated !== was.includeUndated)
    )
      leave();
    // The kept ground is a playing replay's, for a reader at the timeline:
    // it goes in the commit in which the replay stops, or the first one
    // after the reader left.
    if (h.kept && !(h.at && r.active)) free();
    if (!h.at || !section) return;
    // An element React has just made anew joins the hold.
    mark();
    // Reading layout applies the browser's anchoring for this commit and for
    // any ground that just went. Where it did not anchor, the commit moved
    // the timeline: the page follows it back to where the reader has it,
    // before the frame is painted. Anchoring keeps it within half a pixel
    // per change (the page scrolls by whole pixels, Compare's heights are
    // not whole), so that scrolls only once those halves add up to a pixel.
    const top = section.getBoundingClientRect().top;
    const drift = top - h.top;
    if (
      Math.abs(top - h.noted) >= 1 ||
      (Math.abs(drift) >= 1 && Math.abs(h.noted - h.top) < 1)
    )
      window.scrollBy(0, drift);
    // Whatever this commit did to the page's scroll was not the reader's.
    notePage();
    keep();
  });
  useEffect(() => {
    const h = hold.current;
    const inside = (e: Event) =>
      e.target instanceof Node &&
      (sectionRef.current?.contains(e.target) ?? false);
    /** A press or a finger on one of the timeline's own handles. */
    const onHandle = (e: Event) =>
      e.target instanceof HTMLInputElement &&
      e.target.type === "range" &&
      inside(e);
    const arrive = () => {
      // Scrolls made before this act stand: the hold measures from here. A
      // reader still at the timeline whom nothing has moved by a pixel since
      // their last act (Play, then Pause) keeps that place, so the browser's
      // sub-pixel rounding of one act never adds to the next one's.
      const scrolled = notePage();
      if (!h.at || scrolled || Math.abs(h.noted - h.top) >= 1) h.top = h.noted;
      h.at = true;
      mark();
      keep();
    };
    const onPress = (e: Event) => (inside(e) ? arrive() : leave());
    const onDown = (e: PointerEvent) => {
      onPress(e);
      // A press in Compare's block is the reader at Compare: its kept
      // ground goes at once, under the reader's pointer, not a step later.
      if (e.target instanceof Node && h.kept?.contains(e.target)) free();
      // A mouse press focuses the handle it takes; a finger or a pen does
      // not until it lifts, so a field the reader typed in would keep focus
      // through the drag, and the browser scrolls a focused date field into
      // view each time the drag changes its date. The handle takes focus as
      // it is touched, as under a mouse.
      if (
        e.pointerType !== "mouse" &&
        onHandle(e) &&
        document.activeElement !== e.target
      )
        (e.target as HTMLInputElement).focus({ preventScroll: true });
    };
    const onTouchMove = (e: TouchEvent) => {
      if (!onHandle(e)) leave();
    };
    const onKey = (e: KeyboardEvent) =>
      inside(e) && !scrollsPage(e) ? arrive() : leave();
    const onScroll = () => {
      if (h.at && notePage()) leave();
    };
    // A new width lays the page out anew, and the kept height with it; a
    // phone's toolbar showing or hiding changes only the height.
    let width = window.innerWidth;
    const onResize = () => {
      if (window.innerWidth === width) return;
      width = window.innerWidth;
      leave();
      free();
    };
    const options = { capture: true, passive: true };
    window.addEventListener("pointerdown", onDown, options);
    window.addEventListener("click", onPress, options);
    window.addEventListener("keydown", onKey, options);
    window.addEventListener("wheel", leave, options);
    window.addEventListener("touchmove", onTouchMove, options);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize);
    return () => {
      leave();
      free();
      window.removeEventListener("pointerdown", onDown, options);
      window.removeEventListener("click", onPress, options);
      window.removeEventListener("keydown", onKey, options);
      window.removeEventListener("wheel", leave, options);
      window.removeEventListener("touchmove", onTouchMove, options);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
    };
  }, []);
  // The replay's own state. `stored` is the reader's report, given back
  // when the replay stops. `lent` maps every end the replay has asked for
  // to the report it lent Compare with that end. A step's end and report
  // land in one commit, so a committed pair that matches none of them was
  // made by someone else (the reader, or another control), however late or
  // out of order the replay's own steps commit. `at` is the end last asked
  // for; the next step waits until it is on screen.
  const replay = useRef({
    active: false,
    stored: null as string | null,
    start,
    at: end,
    lent: new Map<number, string | undefined>(),
    due: false,
    timer: 0,
    shownAt: 0,
  });

  /**
   * Ends a replay. `restore` gives Compare the reader's report back, tied
   * to the window the reader is left with: the one on screen, or the one
   * the control that stopped the replay is moving to.
   */
  const stop = (
    restore: boolean,
    after = { start: live.current.start, end: live.current.end },
  ) => {
    const r = replay.current;
    if (!r.active) return;
    r.active = false;
    r.due = false;
    window.clearTimeout(r.timer);
    r.lent.clear();
    setPlaying(false);
    if (restore && r.stored != null) {
      live.current.onReplayReport?.(r.stored);
      setReturned({ id: r.stored, ...after });
    }
    r.stored = null;
  };
  /**
   * Pause (and Reduce motion turning on): the window stays exactly where the
   * reader sees it. These urgent updates queue after any step still
   * rendering in a transition, so that step lands under them and never
   * moves the end or the report on.
   */
  const pause = () => {
    if (!replay.current.active) return;
    stop(true);
    live.current.onChange(live.current.start, live.current.end);
  };
  const stopAndChange = (a: number, b: number) => {
    stop(true, { start: a, end: b });
    onChange(a, b);
  };

  const play = () => {
    if (reduced || replay.current.active) return;
    const { start, end, sourceId, comparing, metricId } = live.current;
    const first = DAYS.find((d) => d >= start);
    if (first === undefined) return;
    const r = replay.current;
    // From an empty window, or from the last report date, the replay starts
    // on the first report date the window's start allows; otherwise it goes
    // on from the window as it is.
    const at =
      !reportsIn(start, end).length || !DAYS.some((d) => d > end) ? first : end;
    const report = replayReport(start, at, comparing, metricId);
    r.active = true;
    r.stored = sourceId || null;
    r.start = start;
    r.at = at;
    r.lent = new Map([[at, report?.id ?? sourceId]]);
    r.due = false;
    r.shownAt = performance.now();
    setReturned(null);
    // Compare's block keeps the height it has now before the first step
    // lands, so that step cannot pull the timeline up either.
    keep();
    // The first step is urgent: Compare shows a report inside the window on
    // the very next frame.
    if (at !== end) onChange(start, at);
    if (report && onReplayReport) onReplayReport(report.id);
    setPlaying(true);
  };

  /**
   * The replay's next step, once its tick is due. One step is on screen at
   * a time: when the last one has not landed yet, the step waits for it
   * (the commit check below calls back), so a busy page slows the replay
   * to its own pace instead of queueing steps or skipping report dates.
   * A step that landed late still stays on screen for half a tick.
   */
  const advance = () => {
    const r = replay.current;
    if (!r.active || !r.due) return;
    const shown = live.current;
    if (shown.end !== r.at) return;
    const wait = document.hidden
      ? REPLAY_STEP_MS
      : r.shownAt + REPLAY_STEP_MS / 2 - performance.now();
    if (wait > 0) {
      r.due = false;
      r.timer = window.setTimeout(tick, wait);
      return;
    }
    r.due = false;
    const next = DAYS.find((d) => d > r.at);
    if (next === undefined) {
      // The last report date has had its tick: the reader's report returns.
      stop(true);
      return;
    }
    const report = replayReport(r.start, next, shown.comparing, shown.metricId);
    r.lent.set(next, report?.id ?? r.lent.get(r.at));
    r.at = next;
    const { onChange, onReplayReport } = shown;
    // The workspace re-renders in a transition, so the page stays
    // responsive and Pause always lands between steps.
    startTransition(() => {
      onChange(r.start, next);
      if (report) onReplayReport?.(report.id);
    });
    r.timer = window.setTimeout(tick, REPLAY_STEP_MS);
  };
  const tick = () => {
    replay.current.due = true;
    advance();
  };

  useEffect(() => {
    if (!playing) return;
    const r = replay.current;
    r.timer = window.setTimeout(tick, REPLAY_STEP_MS);
    return () => window.clearTimeout(r.timer);
  }, [playing]);

  // Every commit during a replay is checked against what the replay asked
  // for. A window it never asked for was moved by another control
  // (Compare's "Show all available dates"): the replay stops and gives the
  // reader's report back. A report it did not lend with this end is the
  // reader's own choice: theirs wins, the replay stops without taking it
  // back, and the window holds where the reader made it (as on Pause, a
  // step still rendering lands under that).
  useEffect(() => {
    const r = replay.current;
    if (!r.active) {
      if (
        returned &&
        (sourceId !== returned.id ||
          start !== returned.start ||
          end !== returned.end)
      )
        setReturned(null);
      return;
    }
    if (start !== r.start || !r.lent.has(end)) stop(true);
    else if (onReplayReport && sourceId !== r.lent.get(end)) {
      stop(false);
      onChange(start, end);
    } else {
      r.shownAt = performance.now();
      // A tick that fell due while this step was still rendering.
      advance();
    }
  }, [start, end, sourceId]);
  // Reduce motion turning on stops a replay where it stands.
  useEffect(() => {
    if (reduced) pause();
  }, [reduced]);
  // Leaving the page mid-replay still gives the reader's report back.
  useEffect(
    () => () => {
      const r = replay.current;
      if (r.active && r.stored != null) live.current.onReplayReport?.(r.stored);
      r.active = false;
    },
    [],
  );

  const previousDay = DAYS.filter((d) => d >= start && d < end).at(-1);
  const nextDay = DAYS.find((d) => d > end);
  const canPlay = !reduced && DAYS.some((d) => d >= start);
  const last30 = Math.max(timelineMin, timelineMax - 29);
  const newest = DAYS.at(-1);
  const inWindow = (day: number) => day >= start && day <= end;
  // The window's newest report date: the flag on its stem names it.
  const front = reportsIn(start, end).at(-1);
  // When Compare's report lies outside the window (a stopped replay gave
  // it back, or the reader stepped or dragged the window away from it),
  // Compare has nothing to draw. The timeline says why and offers both ways
  // back: extend the window to the report, or show the window's own newest
  // report, which is what a replay would have lent at this step.
  const shown = onReplayReport
    ? REPORTS.find((r) => r.source.id === sourceId)?.source
    : undefined;
  const shownDay = shown ? dayOf(shown.publishedAt) : null;
  const outside =
    !playing &&
    shown != null &&
    (shownDay == null ? !includeUndated : !inWindow(shownDay));
  const isBack =
    outside &&
    returned != null &&
    returned.id === sourceId &&
    returned.start === start &&
    returned.end === end;
  const inside = outside ? replayReport(start, end, comparing, metricId) : null;
  const insideDay = inside ? dayOf(inside.publishedAt) : null;

  // Month labels anchor inward at the ruler's ends and thin out when they
  // would collide, like the dimension heads elsewhere. The report-date
  // labels are laid out from the ruler's width and their face's advances
  // (tabular digits, so every digit advances alike), measured here.
  const axisRef = useRef<HTMLDivElement>(null);
  const [face, setFace] = useState<RulerFace>({
    width: 0,
    digit: 0,
    dash: 0,
    dot: 0,
  });
  const labels = useMemo(() => dayLabels(face), [face]);
  useLayoutEffect(() => {
    const axis = axisRef.current;
    if (!axis) return;
    const probe = axis.querySelector<HTMLElement>(".timeline-v2-day-probe");
    const measure = () => {
      const advance = (glyph: string) => {
        if (!probe) return 0;
        probe.textContent = glyph.repeat(10);
        const width = probe.getBoundingClientRect().width / 10;
        probe.textContent = "";
        return width;
      };
      // Whole pixels for the width (offsetWidth): an arriving block may be
      // scaled, and a transform never reports again when it ends.
      const next = {
        width: axis.offsetWidth,
        digit: advance("0"),
        dash: advance("–"),
        dot: advance("·"),
      };
      setFace((face) =>
        face.width === next.width &&
        Math.abs(face.digit - next.digit) < 0.01 &&
        Math.abs(face.dash - next.dash) < 0.01 &&
        Math.abs(face.dot - next.dot) < 0.01
          ? face
          : next,
      );
    };
    const labels = [
      ...axis.querySelectorAll<HTMLElement>(".timeline-v2-month-label"),
    ];
    const place = () => {
      for (const label of labels) {
        label.removeAttribute("data-clamp");
        label.removeAttribute("data-thin");
      }
      const frame = axis.getBoundingClientRect();
      if (!frame.width) return 0;
      for (const label of labels) {
        const box = label.getBoundingClientRect();
        if (box.left < frame.left - 0.5) label.dataset.clamp = "start";
        else if (box.right > frame.right + 0.5) label.dataset.clamp = "end";
      }
      let right = -Infinity;
      let thinned = 0;
      for (const label of labels) {
        const box = label.getBoundingClientRect();
        if (box.left < right + 8) {
          label.setAttribute("data-thin", "");
          thinned++;
        } else right = box.right;
      }
      return thinned;
    };
    // A month's name outranks the year: drop the year before any month.
    const fit = () => {
      measure();
      axis.removeAttribute("data-short");
      if (place() > 0) {
        axis.setAttribute("data-short", "");
        place();
      }
    };
    fit();
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(fit);
    observer?.observe(axis);
    document.fonts?.ready.then(fit).catch(() => undefined);
    return () => observer?.disconnect();
  }, []);

  // The report dates print whole ("9 Jul") while they fit on one line; when
  // they would wrap, each month is printed once and its dates as days.
  const eventsRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const row = eventsRef.current;
    if (!row) return;
    const fit = () => {
      row.removeAttribute("data-compact");
      const chips = row.querySelectorAll("button");
      const first = chips[0]?.getBoundingClientRect();
      const last = chips[chips.length - 1]?.getBoundingClientRect();
      if (first && last && last.top > first.top + 1)
        row.setAttribute("data-compact", "");
    };
    fit();
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(fit);
    observer?.observe(row.parentElement ?? row);
    document.fonts?.ready.then(fit).catch(() => undefined);
    return () => observer?.disconnect();
  }, []);

  const binWords = `Undated · ${count(UNDATED.length, "report", "reports")} · ${UNDATED_TOTALS.numeric} numeric`;

  return (
    <section
      ref={sectionRef}
      className={`timeline-v2${playing ? " is-playing" : ""}`}
      aria-label="Score publication timeline"
      data-replay={reduced ? "off" : playing ? "playing" : "paused"}
    >
      <BeforeCommit before={beforeCommit} />
      <div className="timeline-v2-header">
        <div className="timeline-v2-heading">
          <Activity size={17} aria-hidden="true" />
          <h2 id={titleId}>Publication timeline</h2>
          <span className="timeline-v2-day-count">{end - start + 1} days</span>
        </div>
        <div className="timeline-v2-dates">
          <label>
            <span>From</span>
            <input
              type="date"
              aria-label="Publication window start date"
              min={dateString(timelineMin)}
              max={dateString(end)}
              value={dateString(start)}
              onChange={(e) => {
                const n = dateNumber(e.target.value);
                if (Number.isFinite(n))
                  stopAndChange(Math.max(timelineMin, Math.min(n, end)), end);
              }}
            />
          </label>
          <span className="timeline-v2-date-arrow" aria-hidden="true">
            →
          </span>
          <label>
            <span>Through</span>
            <input
              type="date"
              aria-label="Publication window end date"
              min={dateString(start)}
              max={dateString(timelineMax)}
              value={dateString(end)}
              onChange={(e) => {
                const n = dateNumber(e.target.value);
                if (Number.isFinite(n))
                  stopAndChange(
                    start,
                    Math.min(timelineMax, Math.max(n, start)),
                  );
              }}
            />
          </label>
        </div>
        <div className="timeline-v2-preset-block">
          <div className="timeline-v2-presets">
            <button
              aria-pressed={start === timelineMin && end === timelineMax}
              onClick={() => stopAndChange(timelineMin, timelineMax)}
            >
              All history
            </button>
            <button
              aria-pressed={start === last30 && end === timelineMax}
              aria-describedby={rangeId}
              onClick={() => stopAndChange(last30, timelineMax)}
            >
              Last 30 days
            </button>
            <button
              className="timeline-v2-reset"
              aria-label="Reset publication timeline"
              onClick={() => stopAndChange(timelineMin, timelineMax)}
            >
              <RotateCcw size={16} aria-hidden="true" />
            </button>
          </div>
          {/* The preset's name says 30 days; which 30 is stated, not implied. */}
          <p className="timeline-v2-range-words" id={rangeId}>
            {dayMonth(last30)} – {dayMonth(timelineMax)} ·{" "}
            {timelineMax === newest
              ? "to the newest report"
              : `to ${formatDay(dateString(timelineMax))}`}
          </p>
        </div>
      </div>

      {/* The replay dateline: one stem per report date on a true-date ruler,
          a count head that contains the tallest stack, the Undated bin after
          a "≈" break, and the handles in a lane of their own under the
          baseline, so a handle never covers a stem. */}
      <div
        className="timeline-v2-chart"
        style={{ "--days": SPAN_DAYS } as CSSProperties}
      >
        <div className="timeline-v2-words" aria-hidden="true">
          <span>numeric cells · a count</span>
          <span
            className="timeline-v2-bin-label"
            data-included={includeUndated || undefined}
          >
            {binWords}
            {includeUndated ? "" : " · excluded"}
          </span>
        </div>
        {/* The window's front: a flag naming the newest report date in the
            window and its count, on a pole down to that date's stem. The
            flag slides along its pole as the pole moves along the track
            (anchored at the same fraction), so it never leaves the track. */}
        <div className="timeline-v2-flag-lane" aria-hidden="true">
          {front && (
            <span
              className="timeline-v2-flag"
              data-date={dateString(front.day)}
              style={
                {
                  "--at": (front.day - timelineMin + 0.5) / SPAN_DAYS,
                } as CSSProperties
              }
            >
              {dayMonth(front.day)} · {front.numeric} numeric
            </span>
          )}
        </div>
        <div
          className="timeline-v2-head"
          data-direction="count"
          data-scale-max={SCALE.max}
          aria-hidden="true"
        >
          {SCALE.ticks.map((tick) => (
            <span
              key={tick}
              className="timeline-v2-head-label"
              style={{ bottom: pct(tick / SCALE.max) }}
            >
              {tick}
            </span>
          ))}
        </div>
        <div className="timeline-v2-stems" aria-hidden="true">
          <span
            className="timeline-v2-window"
            style={{
              left: pct((start - timelineMin) / SPAN_DAYS),
              width: pct((end - start + 1) / SPAN_DAYS),
            }}
          />
          {SCALE.ticks.slice(1).map((tick) => (
            <span
              key={tick}
              className="timeline-v2-grid"
              style={{ bottom: pct(tick / SCALE.max) }}
            />
          ))}
          {front && (
            <span
              className="timeline-v2-pole"
              style={
                {
                  left: x(front.day),
                  "--n": front.cells,
                  "--max": SCALE.max,
                } as CSSProperties
              }
            />
          )}
          {REPORT_DAYS.map((d) => (
            <Stem
              key={d.day}
              className="timeline-v2-stem"
              totals={d}
              reports={d.reports}
              inWindow={inWindow(d.day)}
              style={{ left: x(d.day) }}
              data={{
                "data-date": dateString(d.day),
                "data-count": d.numeric,
              }}
            />
          ))}
        </div>
        <span className="timeline-v2-break" aria-hidden="true">
          ≈
        </span>
        <div
          className="timeline-v2-bin"
          data-numeric={UNDATED_TOTALS.numeric}
          data-reports={UNDATED.length}
          data-included={includeUndated || undefined}
          aria-hidden="true"
        >
          {SCALE.ticks.slice(1).map((tick) => (
            <span
              key={tick}
              className="timeline-v2-grid"
              style={{ bottom: pct(tick / SCALE.max) }}
            />
          ))}
          <Stem
            className="timeline-v2-bin-stem"
            totals={UNDATED_TOTALS}
            reports={UNDATED}
            inWindow={includeUndated}
            data={{ "data-count": UNDATED_TOTALS.numeric }}
          />
        </div>

        <div
          className="timeline-v2-rail"
          role="group"
          aria-labelledby={titleId}
        >
          <span
            className="timeline-v2-selection"
            aria-hidden="true"
            // Each 2px edge is centred on its day boundary, where its handle is.
            style={{
              left: `calc(${pct((start - timelineMin) / SPAN_DAYS)} - 1px)`,
              width: `calc(${pct((end - start + 1) / SPAN_DAYS)} + 2px)`,
            }}
          />
          {/* Each handle sits on the outer edge of its day, so the window
              brackets whole days: the start's left edge, the end's right. */}
          <input
            className="timeline-v2-slider start"
            type="range"
            min={timelineMin}
            max={timelineMax}
            step={1}
            value={start}
            aria-label="Timeline start"
            aria-describedby={hintId}
            aria-valuetext={formatDay(dateString(start))}
            onChange={(e) =>
              stopAndChange(Math.min(Number(e.target.value), end), end)
            }
          />
          <input
            className="timeline-v2-slider end"
            style={{ zIndex: start === end && end < timelineMax ? 5 : 3 }}
            type="range"
            min={timelineMin}
            max={timelineMax}
            step={1}
            value={end}
            aria-label="Timeline end"
            aria-describedby={hintId}
            aria-valuetext={formatDay(dateString(end))}
            onChange={(e) =>
              stopAndChange(start, Math.max(Number(e.target.value), start))
            }
          />
        </div>

        <div
          className="timeline-v2-axis"
          ref={axisRef}
          data-days={labels ? "" : undefined}
          aria-hidden="true"
        >
          {/* Report dates on the ruler: a tick under each stem and the day
              of the month, centred under the ticks it names. */}
          {labels?.map((label) => (
            <Fragment key={label.days[0]}>
              {label.days.map((day) => (
                <span
                  key={day}
                  className="timeline-v2-day-tick"
                  style={{ left: x(day) }}
                />
              ))}
              <span
                className="timeline-v2-day-label"
                data-dates={label.days.map(dateString).join(" ")}
                data-in-window={label.days.some(inWindow) || undefined}
                style={{ left: label.left }}
              >
                {label.text}
              </span>
            </Fragment>
          ))}
          <span className="timeline-v2-day-probe" />
          {MONTHS.map((m) => (
            <span
              key={m.day}
              className="timeline-v2-month"
              data-date={dateString(m.day)}
              style={{ left: x(m.day) }}
            >
              <span className="timeline-v2-month-tick" />
              <span className="timeline-v2-month-label">
                {m.label}
                {m.year != null && (
                  <span className="timeline-v2-month-year"> {m.year}</span>
                )}
              </span>
            </span>
          ))}
        </div>
      </div>

      <p className="timeline-v2-legend">
        <span>
          <i className="timeline-v2-key" aria-hidden="true" /> numeric cells
        </span>
        <span>
          <EvidenceMark state="not-reported" size={8} /> not reported
        </span>
        <span>
          <EvidenceMark state="unlabeled-chart-point" size={8} /> plotted
          without a number
        </span>
        <span>
          <EvidenceMark state="not-applicable" size={8} /> not applicable
        </span>
        <span className="timeline-v2-legend-note">
          One stem per report date, not model release date; reports on one date
          stack.
        </span>
        <span className="timeline-v2-legend-note" id={hintId}>
          Drag either handle · the window includes both dates
        </span>
      </p>

      <div className="timeline-v2-footer">
        <div className="timeline-v2-transport">
          <button
            className="timeline-v2-play"
            aria-label={playing ? "Pause timeline playback" : "Play timeline"}
            aria-describedby={reduced ? noteId : undefined}
            disabled={!playing && !canPlay}
            onClick={() => (playing ? pause() : play())}
          >
            {playing ? (
              <Pause size={15} aria-hidden="true" />
            ) : (
              <Play size={15} aria-hidden="true" />
            )}
            {/* The visible word is the start of the name (label in name). */}
            <span>{playing ? "Pause" : "Play"}</span>
          </button>
          <button
            className="timeline-v2-step"
            aria-label="Previous report date"
            disabled={previousDay === undefined}
            onClick={() =>
              previousDay !== undefined && stopAndChange(start, previousDay)
            }
          >
            <ChevronLeft size={18} aria-hidden="true" />
          </button>
          <button
            className="timeline-v2-step"
            aria-label="Next report date"
            disabled={nextDay === undefined}
            onClick={() =>
              nextDay !== undefined && stopAndChange(start, nextDay)
            }
          >
            <ChevronRight size={18} aria-hidden="true" />
          </button>
          <p className="timeline-v2-readout" role="status">
            {throughWords(start, end)}
          </p>
        </div>
        {/* Always in the tree, so a screen reader hears it when it fills. */}
        <p className="timeline-v2-back" aria-live="polite">
          {outside && shown && (
            <>
              <span>
                {isBack
                  ? `Compare is back on your report, ${shown.name}, `
                  : `Compare's report, ${shown.name}, `}
                {shownDay == null
                  ? isBack
                    ? "which is undated, and undated sources are excluded."
                    : "is undated, and undated sources are excluded."
                  : `${isBack ? "" : "is "}dated ${formatDay(dateString(shownDay))}, outside this window.`}
              </span>
              {shownDay != null && (
                <button
                  className="timeline-v2-back-action"
                  onClick={() =>
                    stopAndChange(
                      Math.min(start, shownDay),
                      Math.max(end, shownDay),
                    )
                  }
                >
                  Extend the window to {dayMonth(shownDay)}
                </button>
              )}
              {inside && insideDay != null && (
                <button
                  className="timeline-v2-back-action"
                  aria-label={`Show the ${dayMonth(insideDay)} report, ${inside.name}`}
                  onClick={() => onReplayReport?.(inside.id)}
                >
                  Show the {dayMonth(insideDay)} report
                </button>
              )}
            </>
          )}
        </p>
        {reduced && (
          <p className="timeline-v2-note" id={noteId}>
            Replay is off while Reduce motion is on; step through report dates
            instead.
          </p>
        )}
        <div className="timeline-v2-events-row">
          <span className="timeline-v2-event-label">Report dates</span>
          <div
            ref={eventsRef}
            className="timeline-v2-events edge-fade-x"
            role="group"
            aria-label="Jump to a source publication"
          >
            {/* Grouped by month: where the whole dates would wrap, the
                month is printed once and each date as its day, and a month
                never splits across lines (two short lines on a 390px
                phone, three at 320px). */}
            {CHIP_MONTHS.map((m) => (
              <span key={m.days[0].day} className="timeline-v2-chip-month">
                <span
                  className="timeline-v2-chip-month-label"
                  aria-hidden="true"
                >
                  {m.label}
                </span>
                {m.days.map((d) => (
                  <button
                    key={d.day}
                    aria-pressed={d.day === end}
                    aria-label={`${formatDay(dateString(d.day))} · ${d.reports
                      .map((r) => r.source.name)
                      .join(" · ")}`}
                    onClick={() => stopAndChange(Math.min(start, d.day), d.day)}
                  >
                    {dayMonth(d.day).split(" ")[0]}
                    <span className="timeline-v2-chip-mon"> {m.label}</span>
                  </button>
                ))}
              </span>
            ))}
          </div>
        </div>
      </div>

      <details className="timeline-v2-list">
        <summary>
          <ChevronRight size={15} aria-hidden="true" />
          Show report dates as a list
        </summary>
        <ul>
          {REPORT_DAYS.flatMap((d) =>
            d.reports.map((r) => (
              <li
                key={r.source.id}
                data-in-window={inWindow(d.day) || undefined}
              >
                <span className="timeline-v2-list-date">
                  {formatDay(dateString(d.day))}
                </span>
                {r.source.name}: <ReportWords report={r} />
              </li>
            )),
          )}
          {UNDATED.map((r) => (
            <li key={r.source.id} data-in-window={includeUndated || undefined}>
              <span className="timeline-v2-list-date">Undated</span>
              {r.source.name}: <ReportWords report={r} />
              {includeUndated ? "" : " (excluded)"}
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}

/** A report's cells in words; a page with no table says so, never "0". */
function ReportWords({ report }: { report: ReportCount }) {
  if (!report.cells)
    return (
      <>
        {report.source.status === "retrieved-no-scores"
          ? "no benchmark table on the retrieved page"
          : "no cells imported"}
      </>
    );
  return <>{kindWords(report)}</>;
}

/**
 * One stem: its reports' numeric cells stacked bottom-up with a 1px split,
 * and a cap above it for the cells without a number, each kind drawn as its
 * evidence mark draws it. Heights are count ÷ the head's max of the lane.
 * The cap rides inside the stem box (above it), so a stem that grows from
 * its baseline carries its cap with it.
 */
function Stem({
  className,
  totals,
  reports,
  inWindow,
  style,
  data,
}: {
  className: string;
  totals: CountTotals;
  reports: ReportCount[];
  inWindow: boolean;
  style?: CSSProperties;
  data: Record<string, string | number>;
}) {
  const withCells = reports.filter((r) => r.numeric > 0);
  return (
    <span
      className={className}
      data-in-window={inWindow || undefined}
      {...data}
      style={
        {
          ...style,
          "--n": totals.numeric,
          "--max": SCALE.max,
        } as CSSProperties
      }
    >
      {withCells.map((r) => (
        <span
          key={r.source.id}
          className="timeline-v2-seg"
          style={{ flexGrow: r.numeric }}
        />
      ))}
      {totals.cells > totals.numeric && (
        <span className="timeline-v2-caps">
          {KINDS.filter(([key]) => totals[key] > 0).map(([key, state]) => (
            <span
              key={state}
              className="timeline-v2-cap"
              data-state={state}
              style={{ "--n": totals[key] } as CSSProperties}
            />
          ))}
        </span>
      )}
    </span>
  );
}

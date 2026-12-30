import { useId, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { ArrowRight, ChevronUp, GitCompareArrows, X } from "lucide-react";
import { byId } from "../lib/catalog";
import { motionMs } from "../lib/motion";
import { domainColor } from "./CapabilityMap";
import "./compare-tray.css";

/**
 * Workspaces that never show the tray: the Comparison lab itself, and the
 * instrument views, which have no catalog records to collect.
 */
const hiddenOn = [
  "compare",
  "continuum",
  "live",
  "frontier",
  "dashboard",
  "space",
  "since",
  "board",
  "models",
  "monitor",
  "model",
];

/**
 * How a wide tray sets its records. Beside the label in the tray's middle
 * column (the grid's second track, the same width whatever the form) while
 * they fit in two lines there ("row"); on a line of their own above the
 * row while one full-width line holds them, so the names stay in sight
 * ("stack"); otherwise folded to one row that discloses them on request,
 * as on a phone ("fold"). A record wider than the room it would have
 * counts as not fitting. The records keep their one-line widths in every
 * form (a folded tray keeps them laid out on a hidden line), so this reads
 * the same whatever the tray shows and never flips back and forth. Phones
 * always fold (compare-tray.css).
 */
type TrayForm = "row" | "stack" | "fold";
function formOf(el: HTMLElement): TrayForm {
  const style = getComputedStyle(el);
  const tracks = style.gridTemplateColumns.split(" ").map(parseFloat);
  const room = tracks.length === 4 ? tracks[1] + 0.5 : NaN;
  if (!Number.isFinite(room)) return "row";
  const full =
    el.clientWidth -
    parseFloat(style.paddingLeft) -
    parseFloat(style.paddingRight) +
    0.5;
  const chips = el.querySelector<HTMLElement>(".compare-tray-chips");
  const gap = chips ? parseFloat(getComputedStyle(chips).columnGap) || 0 : 0;
  const widths = [...el.querySelectorAll<HTMLElement>(".compare-item")].map(
    (item) => item.getBoundingClientRect().width,
  );
  const lines = (space: number) => {
    let count = 1;
    let line = 0;
    for (const width of widths) {
      if (width > space) return Infinity;
      const next = line ? line + gap + width : width;
      if (next > space) {
        count += 1;
        line = width;
      } else line = next;
    }
    return count;
  };
  if (lines(room) <= 2) return "row";
  return lines(full) <= 1 ? "stack" : "fold";
}
const formNow = (el: HTMLElement): TrayForm =>
  el.dataset.fold === "" ? "fold" : el.dataset.stack === "" ? "stack" : "row";
const refold = (el: HTMLElement) => {
  const form = formOf(el);
  if (form === "fold") el.dataset.fold = "";
  else delete el.dataset.fold;
  if (form === "stack") el.dataset.stack = "";
  else delete el.dataset.stack;
};

/**
 * The records collected for the Comparison lab, docked at the foot of the
 * catalog workspaces. `view` is App's View union, which is a set of strings.
 *
 * The tray reserves its own height: a ResizeObserver writes it to
 * `--tray-h` on <html> (0px without a tray), and the page's bottom padding
 * and the inspector's height leave that much room, so the end of a page is
 * never under it. It rises in when the first record is collected and sinks
 * away when the last one is removed, unmounting on a timer (at once with
 * reduced motion). On a phone it is one row, with the collected records
 * disclosed above it on request. Its "Compare selected" is the catalog
 * views' one amber primary action.
 */
export function CompareTray(p: {
  compared: string[];
  view: string;
  onRemove: (id: string) => void;
  onClear: () => void;
  onOpen: () => void;
}) {
  const visible = p.compared.length > 0 && !hiddenOn.includes(p.view);
  const tray = useRef<HTMLDivElement>(null);
  const chipsId = useId();
  const last = useRef({ visible, view: p.view, list: p.compared });
  const [leavingList, setLeavingList] = useState<string[] | null>(null);
  const [entering, setEntering] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [chipsLeaving, setChipsLeaving] = useState(false);
  const timers = useRef({ leave: 0, enter: 0, chips: 0 });
  // How much of the tray's running slide (ct-enter or ct-leave) is still to
  // play, in ms: 0 once it ended or when it never ran.
  const slideLeft = (name: string, duration: number) => {
    const slide = tray.current
      ?.getAnimations()
      .find(
        (a) =>
          (a as CSSAnimation).animationName === name &&
          a.playState === "running",
      );
    return slide ? duration - (Number(slide.currentTime) || 0) : 0;
  };
  // A removed chip takes its focused button with it: focus moves to the
  // next chip's remove button (else the previous one), and when the tray
  // itself goes, to the page's title, never to the page body.
  const refocus = useRef<string | null>(null);
  const leaveFocus = () => {
    if (tray.current?.contains(document.activeElement))
      document
        .querySelector<HTMLElement>(".page-title")
        ?.focus({ preventScroll: true });
  };
  const removeChip = (id: string) => {
    const index = p.compared.indexOf(id);
    const next = p.compared[index + 1] ?? p.compared[index - 1];
    if (next) refocus.current = next;
    else leaveFocus();
    p.onRemove(id);
  };
  useLayoutEffect(() => {
    const id = refocus.current;
    refocus.current = null;
    if (!id) return;
    tray.current
      ?.querySelector<HTMLElement>(`[data-chip-remove="${CSS.escape(id)}"]`)
      ?.focus({ preventScroll: true });
  }, [p.compared]);

  // The last record left on this same view: keep drawing the tray as it
  // was while it sinks away. A move to a view without a tray (Compare
  // selected) is carried by the page's own transition, so the tray simply
  // goes with the old page.
  const startsLeaving =
    last.current.visible &&
    !visible &&
    last.current.view === p.view &&
    !hiddenOn.includes(p.view) &&
    motionMs("--motion-disclose", 200) > 0;
  const list = visible
    ? p.compared
    : (leavingList ?? (startsLeaving ? last.current.list : null));

  useLayoutEffect(() => {
    const before = last.current;
    last.current = {
      visible,
      view: p.view,
      list: visible ? p.compared : before.list,
    };
    const t = timers.current;
    if (visible) {
      window.clearTimeout(t.leave);
      setLeavingList(null);
      // The first record collected on this view: the tray rises in. Its
      // rest comes on a timer, never on an animation event. Collecting a
      // record re-renders the whole page, and a long task can hold the
      // slide's first frame back past that timer; then the timer waits once
      // more for what is left of the slide (never longer than the slide
      // itself), so the tray is seen rising rather than popping in place.
      if (!before.visible && before.view === p.view && !leavingList) {
        const duration = motionMs("--motion-continuity", 340);
        if (duration) {
          setEntering(true);
          window.clearTimeout(t.enter);
          const rest = (spare: number) => {
            const left = slideLeft("ct-enter", duration);
            if (left > 8 && spare > 0) {
              t.enter = window.setTimeout(() => rest(spare - left), left + 16);
              return;
            }
            setEntering(false);
          };
          t.enter = window.setTimeout(() => rest(duration), duration + 16);
        }
      }
      return;
    }
    setExpanded(false);
    setChipsLeaving(false);
    if (startsLeaving) {
      setLeavingList(before.list);
      window.clearTimeout(t.leave);
      // The tray unmounts on a timer, never on an animation event. A busy
      // frame can start the slide late; then the timer waits once more for
      // what is left of it (never longer than the slide itself), so the
      // tray is below the edge when it goes rather than cut off mid-way.
      const duration = motionMs("--motion-disclose", 200);
      const finish = (spare: number) => {
        const left = slideLeft("ct-leave", duration);
        if (left > 8 && spare > 0) {
          t.leave = window.setTimeout(() => finish(spare - left), left + 16);
          return;
        }
        setLeavingList(null);
      };
      t.leave = window.setTimeout(() => finish(duration), duration + 16);
    } else if (hiddenOn.includes(p.view)) {
      window.clearTimeout(t.leave);
      setLeavingList(null);
    }
  }, [visible, p.view, p.compared]);

  useLayoutEffect(() => {
    const t = timers.current;
    return () => {
      window.clearTimeout(t.leave);
      window.clearTimeout(t.enter);
      window.clearTimeout(t.chips);
    };
  }, []);

  // The tray's height, reserved by the page (compare-tray.css) and the
  // inspector. Whole pixels, so the reservation is exactly the tray. While
  // a tray is drawn <html> also carries data-compare-tray: the page's
  // reservation keys on it, so a view without a tray keeps its own foot.
  const mounted = Boolean(list);
  useLayoutEffect(() => {
    const root = document.documentElement;
    const el = tray.current;
    if (!mounted || !el) {
      root.style.setProperty("--tray-h", "0px");
      delete root.dataset.compareTray;
      return;
    }
    let frame = 0;
    const write = () => {
      root.style.setProperty(
        "--tray-h",
        `${Math.ceil(el.getBoundingClientRect().height)}px`,
      );
      // A resize can change how the records fit. A new form changes the
      // tray's height, so it waits for the next frame rather than resizing
      // the tray inside its own observer.
      if (formOf(el) !== formNow(el)) {
        window.cancelAnimationFrame(frame);
        frame = window.requestAnimationFrame(() => refold(el));
      }
    };
    refold(el);
    write();
    root.dataset.compareTray = "";
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(write);
    observer?.observe(el);
    return () => {
      observer?.disconnect();
      window.cancelAnimationFrame(frame);
      root.style.setProperty("--tray-h", "0px");
      delete root.dataset.compareTray;
    };
  }, [mounted]);
  // A record added or removed can change how the records fit; decided
  // before the frame is drawn.
  const listKey = list?.join(" ") ?? "";
  useLayoutEffect(() => {
    if (tray.current) refold(tray.current);
  }, [listKey]);

  // Phones: the collected records open above the row from its seam and
  // close back into it; open → close → open ends open.
  const toggle = () => {
    const t = timers.current;
    window.clearTimeout(t.chips);
    if (!expanded) {
      setChipsLeaving(false);
      setExpanded(true);
      return;
    }
    setExpanded(false);
    const duration = motionMs("--motion-ack", 110);
    if (!duration) return;
    setChipsLeaving(true);
    t.chips = window.setTimeout(() => setChipsLeaving(false), duration);
  };

  if (!list) return null;
  const leaving = !visible;
  const records = list.flatMap((id) => {
    const record = byId.get(id);
    return record ? [record] : [];
  });
  return (
    <div
      className="compare-tray"
      ref={tray}
      data-state={leaving ? "leaving" : entering ? "enter" : "rest"}
      data-chips={expanded ? "open" : chipsLeaving ? "leaving" : "closed"}
      inert={leaving || undefined}
    >
      <div
        className="compare-tray-chips"
        id={chipsId}
        role="group"
        aria-label="Records selected for comparison"
      >
        {records.map((record) => (
          <div className="compare-item" key={record.id}>
            <span
              className="legend-dot ev-ink"
              aria-hidden="true"
              style={
                {
                  "--ev-ink": domainColor(record.classification.primaryDomain),
                } as CSSProperties
              }
            />
            <span className="compare-item-name">{record.name}</span>
            <button
              type="button"
              data-chip-remove={record.id}
              aria-label={`Remove ${record.name} from comparison`}
              onClick={() => removeChip(record.id)}
            >
              <X size={14} />
            </button>
          </div>
        ))}
      </div>
      <div className="compare-tray-row">
        <div className="compare-tray-label">
          <GitCompareArrows size={17} aria-hidden="true" />
          <strong>
            {records.length}
            <span className="compare-tray-word"> selected</span>
          </strong>
          <span> / 6</span>
        </div>
        <button
          type="button"
          className="compare-tray-toggle"
          aria-label="Show selected records"
          aria-expanded={expanded}
          aria-controls={chipsId}
          onClick={toggle}
        >
          <ChevronUp size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="text-button"
          onClick={() => {
            leaveFocus();
            p.onClear();
          }}
        >
          Clear
        </button>
        <button
          type="button"
          className="button primary small"
          onClick={p.onOpen}
        >
          Compare selected <ArrowRight size={14} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

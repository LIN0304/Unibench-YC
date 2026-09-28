import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { LucideIcon } from "lucide-react";
import {
  BookOpenText,
  CornerDownLeft,
  FileText,
  History,
  LayoutDashboard,
  Newspaper,
  Orbit,
  Search,
  Target,
} from "lucide-react";
import releaseRegistry from "../../data/frontier/registry.json";
import { benchmarks } from "../lib/catalog";
import { identitySummaries } from "../lib/modelCardData";
import { frontierModels, scoreObservations } from "../lib/modelScores";
import { shortDate, sourceSummaries } from "../lib/overview";
import { categoryLabels, journalPosts } from "../lib/journal";
import { pulseChapters } from "../lib/pulse";
import { useReducedMotion, useSlidingIndicator } from "../lib/motion";
import "./command-palette.css";

export type PaletteAction =
  | { kind: "view"; view: string }
  | { kind: "report"; sourceId: string }
  | { kind: "model"; modelId: string }
  | { kind: "benchmark"; id: string }
  | { kind: "post"; slug: string }
  | { kind: "href"; href: string };

interface Item {
  id: string;
  group: string;
  icon: LucideIcon;
  label: string;
  detail: string;
  /** The detail is data (a model's provider and counts, or that it has no
      imported results): shown whole, and kept on phones. */
  wholeDetail?: boolean;
  haystack: string;
  action: PaletteAction;
}

interface Props {
  open: boolean;
  views: { id: string; label: string; icon: LucideIcon }[];
  onClose: () => void;
  onAction: (action: PaletteAction) => void;
}

const RECENTS_KEY = "unibench-palette-recents";
const GROUP_LIMIT = 6;
/* Result motion for a new query (Taste motion playbook §5–6). Rows that
   stay in the results glide to their new place; rows that arrive fade up,
   the first few a moment apart, so the eye reads the new list top-down. The
   stagger is capped: every visible row after the first ENTER_CAP joins the
   last step (min(i, ENTER_CAP − 1) × ENTER_STEP), so the list is whole
   within ~330ms and no lower row shows before an upper one. Rows below the
   fold simply appear. Values are this product's choices, not measurements;
   durations and curves match --motion-disclose, --ease-standard and
   --ease-enter in polish.css. */
const ENTER_CAP = 8;
const ENTER_STEP = 18;
const ROW_MOVE_MS = 200;
const ROW_ENTER_MS = 200;
const EASE_STANDARD = "cubic-bezier(0.2, 0, 0, 1)";
const EASE_ENTER = "cubic-bezier(0.05, 0.7, 0.1, 1)";

/* Where a row's option sits in the list. Measured on the option, not the
   row, so a row that gains or loses its group heading still glides from
   where its label was. */
const optionTop = (row: HTMLElement) =>
  row.querySelector<HTMLElement>(".palette-item")?.offsetTop ?? row.offsetTop;

const readRecents = (): string[] => {
  try {
    const value = JSON.parse(localStorage.getItem(RECENTS_KEY) || "[]");
    return Array.isArray(value)
      ? value.filter((v) => typeof v === "string")
      : [];
  } catch {
    return [];
  }
};

/* command-palette.css drops the detail column at phone width, where it
   would crush the label. A model's detail is data, though: without it a
   registry-only release reads like a scored model. On phones those rows
   move the detail under the label instead, at the stylesheet's breakpoint. */
const PHONE_QUERY = "(max-width: 560px)";
const phoneQuery = () =>
  typeof window === "undefined"
    ? null
    : (window.matchMedia?.(PHONE_QUERY) ?? null);
const isPhoneWidth = () => Boolean(phoneQuery()?.matches);
function subscribePhoneWidth(listener: () => void) {
  const query = phoneQuery();
  query?.addEventListener("change", listener);
  return () => query?.removeEventListener("change", listener);
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/**
 * Other names a model is found by: its id, the labels reports printed for it
 * ("DS-V4.1-Flash", "Source column: Codex."), and the release it belongs to.
 * Search text only; the option always shows the identity's own name.
 */
function modelAliases() {
  const aliases = new Map<string, Set<string>>();
  const add = (id: string, label: string | undefined) => {
    const clean = label?.replace(/\s+/g, " ").trim();
    if (!clean) return;
    const set = aliases.get(id) ?? new Set<string>();
    set.add(clean);
    aliases.set(id, set);
  };
  for (const o of scoreObservations)
    add(
      o.modelId,
      o.reportedModelLabel ||
        /^Source column: ([\s\S]*?)\.(?:\s|$)/.exec(o.conditions)?.[1],
    );
  for (const release of releaseRegistry.models)
    for (const id of release.scoreModelIds) add(id, release.name);
  return aliases;
}

function buildItems(views: Props["views"]): Item[] {
  const item = (
    id: string,
    group: string,
    icon: LucideIcon,
    label: string,
    detail: string,
    action: PaletteAction,
    extra = "",
  ): Item => ({
    id,
    group,
    icon,
    label,
    detail,
    action,
    haystack: `${label} ${detail} ${extra}`.toLowerCase(),
  });
  const aliases = modelAliases();
  return [
    ...views.map((v) =>
      item(`view:${v.id}`, "Workspaces", v.icon, v.label, "Workspace", {
        kind: "view",
        view: v.id,
      }),
    ),
    ...pulseChapters.map((c) =>
      item(
        `pulse:${c.act}`,
        "Frontier Pulse",
        Newspaper,
        c.title,
        `Chapter ${String(c.act).padStart(2, "0")} · ${c.name}`,
        {
          kind: "href",
          href: `/#v=4&act=${c.id}`,
        },
      ),
    ),
    ...sourceSummaries.map((s) =>
      item(
        `report:${s.source.id}`,
        "Reports",
        FileText,
        s.source.name,
        `${shortDate(s.source.publishedAt, true)} · ${s.numeric} numeric of ${s.cells}`,
        { kind: "report", sourceId: s.source.id },
      ),
    ),
    // Models open their Model Card. The detail counts this identity's own
    // cells, never a family's or a release's.
    ...frontierModels.map((m) => {
      const summary = identitySummaries.get(m.id);
      return {
        ...item(
          `model:${m.id}`,
          "Models",
          Orbit,
          m.name,
          `${m.provider} · ${summary?.numeric ?? 0} numeric · ${plural(summary?.reports ?? 0, "report")}`,
          { kind: "model", modelId: m.id },
          `${m.id} ${[...(aliases.get(m.id) ?? [])].join(" ")}`,
        ),
        wholeDetail: true,
      };
    }),
    // Releases with no imported score identity still have a card.
    ...releaseRegistry.models
      .filter((release) => !release.scoreModelIds.length)
      .map((release) => ({
        ...item(
          `model:${release.id}`,
          "Models",
          Orbit,
          release.name,
          "Registry only · no imported results",
          { kind: "model", modelId: release.id },
          `${release.id} ${release.provider}`,
        ),
        wholeDetail: true,
      })),
    ...journalPosts.map((p) =>
      item(
        `post:${p.slug}`,
        "Journal",
        BookOpenText,
        p.title,
        categoryLabels[p.category],
        {
          kind: "post",
          slug: p.slug,
        },
      ),
    ),
    ...benchmarks.map((b) =>
      item(
        `benchmark:${b.id}`,
        "Benchmarks",
        Target,
        b.name,
        `${b.id} · ${b.source}`,
        { kind: "benchmark", id: b.id },
        b.family,
      ),
    ),
  ];
}

export function CommandPalette({ open, views, onClose, onAction }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [recents, setRecents] = useState(readRecents);
  const reduced = useReducedMotion();
  const phone = useSyncExternalStore(
    subscribePhoneWidth,
    isPhoneWidth,
    () => false,
  );
  // Row geometry after the last layout, by stable row key, and whether the
  // next results come from the reader typing (the only change that moves rows).
  const rowTops = useRef(new Map<string, number>());
  // How far each row still was from its resting place, and how far the list
  // was scrolled, when the next keystroke arrived.
  const rowDrift = useRef(new Map<string, number>());
  const listScroll = useRef(0);
  const typed = useRef(false);
  const items = useMemo(() => buildItems(views), [views]);
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  const results = useMemo(() => {
    const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!tokens.length) {
      const recent = recents.flatMap((id) => {
        const hit = byId.get(id);
        return hit ? [{ ...hit, group: "Recent" }] : [];
      });
      return [
        ...recent.slice(0, 5),
        ...items.filter(
          (i) => i.group === "Workspaces" || i.group === "Frontier Pulse",
        ),
      ];
    }
    const counts = new Map<string, number>();
    return items
      .filter((i) => tokens.every((t) => i.haystack.includes(t)))
      .sort(
        (a, b) =>
          Number(b.label.toLowerCase().startsWith(tokens[0])) -
          Number(a.label.toLowerCase().startsWith(tokens[0])),
      )
      .filter((i) => {
        const n = counts.get(i.group) || 0;
        counts.set(i.group, n + 1);
        return n < GROUP_LIMIT;
      });
  }, [query, items, byId, recents]);

  // Opening happens before paint, so the first frame already shows a fresh
  // query and the dialog laid out for the selection indicator to measure.
  useLayoutEffect(() => {
    const node = dialog.current;
    if (!node) return;
    let frame = 0;
    if (open && !node.open) {
      returnFocus.current = document.activeElement as HTMLElement;
      // A previous choice closed without an exit; this opening is normal.
      delete node.dataset.exit;
      typed.current = false;
      setQuery("");
      setActive(0);
      setRecents(readRecents());
      node.showModal();
      frame = requestAnimationFrame(() => input.current?.focus());
    } else if (!open && node.open) {
      // The exit (command-palette.css) is presentation only: the dialog is
      // closed and focus is back on the trigger in this same task.
      node.close();
      returnFocus.current?.focus?.({ preventScroll: true });
    }
    return () => cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    list.current
      ?.querySelector<HTMLElement>(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [active]);

  // Before the indicator measures: stop row glides still running from the
  // previous keystroke, remembering how far each row was from its old place,
  // so the next glide starts where the row is on screen (latest target wins).
  useLayoutEffect(() => {
    const root = list.current;
    rowDrift.current.clear();
    listScroll.current = 0;
    if (!root || !typed.current) return;
    // A new query starts at its first result, so the list returns to its top.
    listScroll.current = root.scrollTop;
    root.scrollTop = 0;
    for (const row of root.querySelectorAll<HTMLElement>(":scope > [data-row]")) {
      const moving = row
        .getAnimations({ subtree: true })
        .filter((animation) => animation.id === "palette-move");
      const body = row.querySelector<HTMLElement>(".palette-item-body");
      if (!moving.length || !body) continue;
      const drift = new DOMMatrixReadOnly(getComputedStyle(body).transform).m42;
      rowDrift.current.set(row.dataset.row!, drift);
      moving.forEach((animation) => animation.cancel());
    }
    const wasGliding = root.dataset.indicator === "ready";
    // The highlight belongs to its row. If the new first result was already
    // listed, the highlight starts where that row is on screen and glides
    // with it (same duration and curve as the row below); otherwise it lands
    // on the new row directly instead of travelling from a row that is gone.
    if (wasGliding) root.dataset.indicator = "placed";
    const option = root.querySelector<HTMLElement>(
      '.palette-item[aria-selected="true"]',
    );
    const row = option?.closest<HTMLElement>("[data-row]");
    const before = row ? rowTops.current.get(row.dataset.row!) : undefined;
    if (!wasGliding || reduced || !option || !row || before === undefined)
      return;
    // Where that row was on screen, in the list's (now unscrolled) frame.
    const y =
      before - listScroll.current + (rowDrift.current.get(row.dataset.row!) ?? 0);
    if (Math.abs(y - option.offsetTop) < 0.5) return;
    root.style.setProperty("--indicator-y", `${y.toFixed(1)}px`);
    // Commit that start point before gliding from it.
    void getComputedStyle(root, "::after").transform;
    root.dataset.indicator = "ready";
  }, [results, reduced]);

  // One highlight glides between results as the arrow keys or pointer move
  // it (Taste grammar "select — move one indicator"). The option itself
  // changes colour at once; the glide only shows where the choice went.
  useSlidingIndicator(
    list,
    '.palette-item[aria-selected="true"]',
    `${open}:${query}:${active}:${results.length}`,
  );

  // After it measures: play the new list. Nothing moves on opening (the
  // dialog itself arrives), under reduced motion, or without the API.
  useLayoutEffect(() => {
    const root = list.current;
    if (!root) return;
    const rows = [...root.querySelectorAll<HTMLElement>(":scope > [data-row]")];
    const previous = rowTops.current;
    rowTops.current = new Map(rows.map((row) => [row.dataset.row!, optionTop(row)]));
    const play = typed.current && !reduced && typeof root.animate === "function";
    typed.current = false;
    if (!play) return;
    // The list was just scrolled to its top; rows past this line are unseen.
    const fold = root.clientHeight;
    let entering = 0;
    for (const row of rows) {
      const key = row.dataset.row!;
      const before = previous.get(key);
      const after = rowTops.current.get(key)!;
      const movers = row.querySelectorAll<HTMLElement>(
        ":scope > .palette-group, .palette-item-body",
      );
      if (before === undefined) {
        if (row.offsetTop >= fold) continue;
        const delay = Math.min(entering++, ENTER_CAP - 1) * ENTER_STEP;
        row.animate([{ opacity: 0 }, { opacity: 1 }], {
          id: "palette-enter",
          duration: ROW_ENTER_MS,
          delay,
          easing: "linear",
          fill: "backwards",
        });
        for (const mover of movers)
          mover.animate(
            [{ transform: "translateY(4px)" }, { transform: "none" }],
            {
              id: "palette-move",
              duration: ROW_ENTER_MS,
              delay,
              easing: EASE_ENTER,
              fill: "backwards",
            },
          );
        continue;
      }
      const offset =
        before - listScroll.current + (rowDrift.current.get(key) ?? 0) - after;
      if (Math.abs(offset) < 0.5) continue;
      // Travel that starts and ends out of sight would only cost work.
      if (Math.min(after, after + offset) >= fold) continue;
      for (const mover of movers)
        mover.animate(
          [{ transform: `translateY(${offset}px)` }, { transform: "none" }],
          { id: "palette-move", duration: ROW_MOVE_MS, easing: EASE_STANDARD },
        );
    }
  }, [results, reduced]);

  // Nothing keeps running after the palette goes away.
  useEffect(() => {
    const root = list.current;
    return () =>
      root?.getAnimations({ subtree: true }).forEach((animation) => {
        if (animation.id.startsWith("palette-")) animation.cancel();
      });
  }, []);

  const choose = (item: Item) => {
    const next = [item.id, ...recents.filter((id) => id !== item.id)].slice(
      0,
      8,
    );
    try {
      localStorage.setItem(RECENTS_KEY, JSON.stringify(next));
    } catch {
      /* Recents are a convenience only. */
    }
    // The destination's page transition is the motion that matters now, so
    // the palette leaves at once instead of fading over it.
    if (dialog.current) dialog.current.dataset.exit = "instant";
    onClose();
    onAction(item.action);
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((a) => Math.min(results.length - 1, a + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (event.key === "Enter" && results[active]) {
      event.preventDefault();
      choose(results[active]);
    }
  };

  let lastGroup = "";
  return (
    <dialog
      ref={dialog}
      className="palette"
      aria-label="Command palette"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="palette-box" onKeyDown={onKeyDown}>
        <label className="palette-search">
          <Search size={18} aria-hidden="true" />
          <input
            ref={input}
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-results"
            aria-activedescendant={
              results[active] ? `palette-${active}` : undefined
            }
            aria-label="Search workspaces, reports, models, benchmarks and posts"
            placeholder="Search workspaces, reports, models, benchmarks, posts…"
            value={query}
            onChange={(e) => {
              typed.current = true;
              setQuery(e.target.value);
              // A new query starts at its first result, in the same render.
              setActive(0);
            }}
          />
          <kbd>Esc</kbd>
        </label>
        <ul
          id="palette-results"
          role="listbox"
          ref={list}
          className="palette-results has-sliding-indicator"
        >
          {results.map((item, index) => {
            const heading = item.group !== lastGroup ? item.group : "";
            lastGroup = item.group;
            const Icon = item.group === "Recent" ? History : item.icon;
            // A model's detail stays on phones, on a second line under the
            // label (see PHONE_QUERY); the icons centre across both lines,
            // and the name wraps rather than losing its tail ("· Codex").
            const stacked = Boolean(item.wholeDetail && phone);
            return (
              <li
                key={`${item.group}:${item.id}`}
                role="presentation"
                data-row={`${item.group}:${item.id}`}
              >
                {heading && <span className="palette-group">{heading}</span>}
                {/* The option box stays at its layout position; only its body
                    (and the group heading) glide, so the highlight and
                    scrolling always measure where the row will rest. */}
                <div
                  id={`palette-${index}`}
                  role="option"
                  data-index={index}
                  aria-selected={index === active}
                  className="palette-item"
                  onMouseMove={() => setActive(index)}
                  onClick={() => choose(item)}
                >
                  <span
                    className="palette-item-body"
                    style={stacked ? { rowGap: "2px" } : undefined}
                  >
                    <Icon
                      size={16}
                      aria-hidden="true"
                      style={
                        stacked
                          ? { gridColumn: "1", gridRow: "1 / span 2" }
                          : undefined
                      }
                    />
                    <span
                      className="palette-label"
                      style={
                        stacked
                          ? {
                              gridColumn: "2 / 4",
                              gridRow: "1",
                              whiteSpace: "normal",
                            }
                          : undefined
                      }
                    >
                      {item.label}
                    </span>
                    {/* Details are capped with an ellipsis, but a model's
                        counts are data: the reports count is what tells
                        Inkling from Inkling-Small, and "Registry only" is
                        what tells a release with no results from a scored
                        model. Those show whole (the label column gives way
                        instead) and, on phones, wrap under the label rather
                        than disappear with the other details. */}
                    <span
                      className="palette-detail"
                      style={
                        stacked
                          ? {
                              display: "block",
                              gridColumn: "2 / 4",
                              gridRow: "2",
                              maxWidth: "none",
                              whiteSpace: "normal",
                            }
                          : item.wholeDetail
                            ? { maxWidth: "none" }
                            : undefined
                      }
                    >
                      {stacked
                        ? // A wrap falls between the parts, never inside
                          // one ("2 reports" stays together).
                          item.detail.split(" · ").map((part, i) => (
                            <Fragment key={i}>
                              {i ? " · " : ""}
                              <span style={{ whiteSpace: "nowrap" }}>
                                {part}
                              </span>
                            </Fragment>
                          ))
                        : item.detail}
                    </span>
                    {index === active && (
                      <CornerDownLeft
                        size={14}
                        aria-hidden="true"
                        style={
                          stacked
                            ? { gridColumn: "4", gridRow: "1 / span 2" }
                            : undefined
                        }
                      />
                    )}
                  </span>
                </div>
              </li>
            );
          })}
          {!results.length && (
            <li className="palette-empty">No matches for “{query}”.</li>
          )}
        </ul>
        <footer className="palette-foot">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> move
          </span>
          <span>
            <kbd>↵</kbd> open
          </span>
          <span>
            <LayoutDashboard size={13} aria-hidden="true" /> UniBench
          </span>
        </footer>
      </div>
    </dialog>
  );
}

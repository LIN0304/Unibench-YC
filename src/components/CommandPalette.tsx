import { useEffect, useMemo, useRef, useState } from "react";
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
import { benchmarks } from "../lib/catalog";
import { frontierModels } from "../lib/modelScores";
import { shortDate, sourceSummaries } from "../lib/overview";
import { categoryLabels, journalPosts } from "../lib/journal";
import { pulseChapters } from "../lib/pulse";
// Styles: command-palette.css, which dashboard.tsx loads in cascade order.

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
    ...frontierModels.map((m) =>
      item(`model:${m.id}`, "Models", Orbit, m.name, m.provider, {
        kind: "model",
        modelId: m.id,
      }),
    ),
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

  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (open && !node.open) {
      returnFocus.current = document.activeElement as HTMLElement;
      setQuery("");
      setActive(0);
      setRecents(readRecents());
      node.showModal();
      requestAnimationFrame(() => input.current?.focus());
    } else if (!open && node.open) {
      node.close();
      returnFocus.current?.focus?.({ preventScroll: true });
    }
  }, [open]);

  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    list.current
      ?.querySelector<HTMLElement>(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [active]);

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
            onChange={(e) => setQuery(e.target.value)}
          />
          <kbd>Esc</kbd>
        </label>
        <ul
          id="palette-results"
          role="listbox"
          ref={list}
          className="palette-results"
        >
          {results.map((item, index) => {
            const heading = item.group !== lastGroup ? item.group : "";
            lastGroup = item.group;
            const Icon = item.group === "Recent" ? History : item.icon;
            return (
              <li key={`${item.group}:${item.id}`} role="presentation">
                {heading && <span className="palette-group">{heading}</span>}
                <div
                  id={`palette-${index}`}
                  role="option"
                  data-index={index}
                  aria-selected={index === active}
                  className="palette-item"
                  onMouseMove={() => setActive(index)}
                  onClick={() => choose(item)}
                >
                  <Icon size={16} aria-hidden="true" />
                  <span className="palette-label">{item.label}</span>
                  <span className="palette-detail">{item.detail}</span>
                  {index === active && (
                    <CornerDownLeft size={14} aria-hidden="true" />
                  )}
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

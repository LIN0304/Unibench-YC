import {
  useEffect,
  useId,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { prefersReducedMotion } from "../lib/motion";

export interface Topic {
  label: string;
  items: ReactNode[];
}

/** A disc with a plus in it; open, it is lit and the plus is a minus. */
const TopicCell = () => (
  <svg className="topic-cell" viewBox="0 0 22 20" aria-hidden="true">
    <circle cx="11" cy="10" r="9.2" />
    <path className="topic-sign" d="M7 10h8" />
    <path className="topic-sign topic-up" d="M11 6v8" />
  </svg>
);

/** One folder on its own, which keeps its own state. */
export function Folder({
  label,
  startsOpen,
  children,
}: {
  label: string;
  startsOpen: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(startsOpen);
  return (
    <div className="topic" data-open={open || undefined}>
      <button
        className="sidebar-title topic-head"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <TopicCell />
        {label}
      </button>
      {open && children}
    </div>
  );
}

/** For this visit: the topics the reader opened, on every page of the site. */
const KEY = "unibench-topics";
const kept = (): string[] => {
  try {
    const labels: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? "[]");
    return Array.isArray(labels)
      ? labels.filter((label): label is string => typeof label === "string")
      : [];
  } catch {
    return [];
  }
};

/**
 * Which topics are open. Each opens and closes on its own: going to a page
 * opens the topic it is in, and only pressing a topic closes it.
 */
export function useTopics(current: string) {
  const [open, setOpen] = useState<ReadonlySet<string>>(
    () => new Set([current, ...kept()]),
  );
  const [was, setWas] = useState(current);
  if (was !== current) {
    setWas(current);
    setOpen(new Set([...open, current]));
  }
  useEffect(() => {
    try {
      sessionStorage.setItem(KEY, JSON.stringify([...open]));
    } catch {
      // Private browsing: the folders are remembered on this page only.
    }
  }, [open]);
  const toggle = (label: string) => {
    const next = new Set(open);
    if (!next.delete(label)) next.add(label);
    setOpen(next);
  };
  return { open, toggle };
}

/** A folder's pages. Closing, they leave once the folder has shut. */
function Pages({
  id,
  open,
  items,
}: { id: string; open: boolean } & Pick<Topic, "items">) {
  const [there, setThere] = useState(open);
  if (open && !there) setThere(true);
  useEffect(() => {
    if (open || !there) return;
    const gone = setTimeout(
      () => setThere(false),
      prefersReducedMotion() ? 0 : 240,
    );
    return () => clearTimeout(gone);
  }, [open, there]);
  if (!open && !there) return null;
  return (
    <div className="topic-fold" data-shut={!open || undefined} inert={!open}>
      <div className="topic-items" id={id}>
        {items.map((item, n) => (
          <div
            className="topic-item"
            key={n}
            style={{ "--n": n } as CSSProperties}
          >
            {item}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * The site's topics as folders, so a menu is a few words long until a topic
 * is chosen. Pressing a topic pops its pages out one after another; they stay
 * until it is pressed again, whatever else is opened.
 */
export function TopicFolders({
  topics,
  open,
  toggle,
  current,
}: {
  topics: Topic[];
  /** The labels of the open topics. */
  open: ReadonlySet<string>;
  toggle: (label: string) => void;
  /** The topic the reader is in: its cell stays lit while it is closed. */
  current: string;
}) {
  const id = useId();
  return (
    <>
      {topics.map(({ label, items }) => {
        const shown = open.has(label);
        return (
          <div
            className="rail-group topic"
            key={label}
            data-open={shown || undefined}
            data-here={current === label || undefined}
          >
            <button
              className="rail-section-label topic-head"
              aria-expanded={shown}
              aria-controls={shown ? `${id}${label}` : undefined}
              onClick={() => toggle(label)}
            >
              <TopicCell />
              {label}
              <span className="topic-count" aria-hidden="true">
                {items.length}
              </span>
            </button>
            <Pages id={`${id}${label}`} open={shown} items={items} />
          </div>
        );
      })}
    </>
  );
}

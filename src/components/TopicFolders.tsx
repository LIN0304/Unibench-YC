import { useId, useState, type CSSProperties, type ReactNode } from "react";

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

/**
 * The site's topics as folders: one open at a time, so a menu is five words
 * long until a topic is chosen. Pressing a topic pops its pages out one after
 * another; pressing it again puts them back.
 */
export function TopicFolders({
  topics,
  open,
  onOpen,
  current,
}: {
  topics: Topic[];
  /** The open topic's label; "" when every topic is closed. */
  open: string;
  onOpen: (label: string) => void;
  /** The topic the reader is in: its cell stays lit while it is closed. */
  current: string;
}) {
  const id = useId();
  return (
    <>
      {topics.map(({ label, items }) => {
        const shown = open === label;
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
              onClick={() => onOpen(shown ? "" : label)}
            >
              <TopicCell />
              {label}
              <span className="topic-count" aria-hidden="true">
                {items.length}
              </span>
            </button>
            {shown && (
              <div className="topic-items" id={`${id}${label}`}>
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
            )}
          </div>
        );
      })}
    </>
  );
}

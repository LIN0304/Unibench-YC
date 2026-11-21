import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { subscribeScroll } from "../../cosmic/motion/scrollEngine";
import { prefersReducedMotion } from "../../lib/motion";

/** The fixed top bar's height plus air: where a chapter heading lands (the kit's value). */
const LANDING = 76;

/**
 * The chapter rail: the kit's SectionRail markup and classes
 * (.cs-section-rail, docs/COSMIC.md §2.6.17), fuel cells filled with each
 * chapter's real read progress, with the one change SPEC §3.3 asks of this
 * page: on each scroll frame every chapter's rect is read first and every
 * cell written after, so a frame never forces a second layout (the kit's
 * rail reads and writes in one loop). A cell moves focus to its chapter's
 * heading (tabindex -1, preventScroll) and then scrolls it below the top
 * bar, so keyboard and screen-reader users land where sighted users look.
 */
export function Rail({
  sections,
  label,
  className = "",
}: {
  sections: readonly { id: string; label: string }[];
  label: string;
  className?: string;
}) {
  const list = useRef<HTMLOListElement>(null);
  const [current, setCurrent] = useState(sections[0]?.id ?? "");
  useEffect(() => {
    const root = list.current;
    if (!root) return;
    const cells = sections.map((section) =>
      root.querySelector<HTMLElement>(
        `[data-section="${CSS.escape(section.id)}"]`,
      ),
    );
    const written = new Map<string, string>();
    let shown = "";
    // Every chapter's rect is read first, then every cell written.
    const update = () => {
      const mid = window.innerHeight / 2;
      const boxes = sections.map(
        (section) =>
          document.getElementById(section.id)?.getBoundingClientRect() ?? null,
      );
      let here = "";
      sections.forEach((section, i) => {
        const box = boxes[i];
        const cell = cells[i];
        if (!box || !cell) return;
        if (box.top <= mid) here = section.id;
        const fill = Math.min(
          1,
          Math.max(0, (mid - box.top) / Math.max(1, box.height)),
        ).toFixed(2);
        if (written.get(section.id) === fill) return;
        written.set(section.id, fill);
        cell.style.setProperty("--fill", fill);
      });
      here ||= sections[0]?.id ?? "";
      if (here !== shown) {
        shown = here;
        setCurrent(here);
      }
    };
    // The engine calls a subscriber at once; subscribe on the next frame,
    // so that first read never forces a layout of the page the view is
    // still mounting (every cell starts empty, on the first chapter).
    let unsubscribe: (() => void) | null = null;
    const first = requestAnimationFrame(() => {
      unsubscribe = subscribeScroll(update);
    });
    return () => {
      cancelAnimationFrame(first);
      unsubscribe?.();
    };
  }, [sections]);

  const go = (id: string) => {
    const section = document.getElementById(id);
    if (!section) return;
    const heading = section.querySelector<HTMLElement>("h1, h2, h3") ?? section;
    if (!heading.hasAttribute("tabindex"))
      heading.setAttribute("tabindex", "-1");
    heading.focus({ preventScroll: true });
    window.scrollTo({
      top: section.getBoundingClientRect().top + window.scrollY - LANDING,
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  };

  return (
    <nav className={`cs-section-rail ${className}`.trim()} aria-label={label}>
      <ol ref={list}>
        {sections.map((section, index) => (
          <li key={section.id}>
            <a
              href={`#${section.id}`}
              data-section={section.id}
              data-index={String(index + 1).padStart(2, "0")}
              aria-current={current === section.id ? "location" : undefined}
              style={{ "--fill": 0 } as CSSProperties}
              onClick={(event) => {
                event.preventDefault();
                go(section.id);
              }}
            >
              <span className="cs-sr">{section.label}</span>
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

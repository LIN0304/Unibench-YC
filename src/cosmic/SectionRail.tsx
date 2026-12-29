import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { prefersReducedMotion } from "../lib/motion";
import { subscribeScroll } from "./motion/scrollEngine";

/** The fixed top bar's height plus air: where a section heading lands. */
const LANDING = 76;

/**
 * <SectionRail> (docs/COSMIC.md §2.6.17): a nav of numbered honeycomb
 * cells, one per section, each filled from below with that section's real scroll progress (its
 * top at mid-viewport is empty, its bottom there is full). At 1,240px and
 * wider it stands in the right gutter; narrower, it is a row of
 * cells under the header. A cell moves focus to its section's heading
 * (tabindex -1, preventScroll) and then scrolls it below the top bar, so
 * keyboard and screen-reader users land where sighted users look.
 *
 * The section the reader is in is aria-current="location" and wears the
 * cursor's ring; the fills are ember (a single-series count of read
 * progress), and the cell's name is the section's own heading text.
 */
export function SectionRail({
  sections,
  label = "Sections",
  className = "",
}: {
  sections: { id: string; label: string }[];
  label?: string;
  className?: string;
}) {
  const list = useRef<HTMLOListElement>(null);
  const [current, setCurrent] = useState(sections[0]?.id ?? "");
  useEffect(() => {
    const root = list.current;
    if (!root) return;
    const written = new Map<string, string>();
    let shown = "";
    return subscribeScroll(() => {
      const mid = window.innerHeight / 2;
      let here = "";
      for (const section of sections) {
        const el = document.getElementById(section.id);
        const cell = root.querySelector<HTMLElement>(
          `[data-section="${CSS.escape(section.id)}"]`,
        );
        if (!el || !cell) continue;
        const box = el.getBoundingClientRect();
        const fill = Math.min(
          1,
          Math.max(0, (mid - box.top) / Math.max(1, box.height)),
        );
        if (box.top <= mid) here = section.id;
        const value = fill.toFixed(2);
        if (written.get(section.id) !== value) {
          written.set(section.id, value);
          cell.style.setProperty("--fill", value);
        }
      }
      here ||= sections[0]?.id ?? "";
      if (here !== shown) {
        shown = here;
        setCurrent(here);
      }
    });
  }, [sections]);

  const go = (id: string) => {
    const section = document.getElementById(id);
    if (!section) return;
    const heading =
      section.querySelector<HTMLElement>("h1, h2, h3") ?? section;
    if (!heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1");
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

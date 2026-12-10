import { memo, useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { subscribeScroll } from "../../cosmic";

/*
 * The Benchmark graph's chapter rail (rebuilt SPEC §3.2): the kit's
 * SectionRail markup and styles (.cs-section-rail, fuel cells filled with
 * each chapter's read progress), with one difference the spec asks of this
 * page: on each scroll frame every chapter's rect is read first and every
 * cell's fill written after, so the frame never forces a second layout
 * (style.md §14; the kit's rail reads and writes in one loop, fine for its
 * six cards). A pin request asks for the kit to batch the same way, after
 * which this file can go. A cell first asks the page to prepare its
 * chapter (`onJump`), then moves focus to the chapter's heading and scrolls
 * it under the top bar.
 */

const LANDING = 76;

export const ChapterRail = memo(function ChapterRail({
  sections,
  label,
  className = "",
  reduced,
  onJump,
}: {
  sections: { id: string; label: string }[];
  label: string;
  className?: string;
  /** Reduced motion (either trigger): a jump lands at once. */
  reduced: boolean;
  onJump?: (id: string) => void;
}) {
  const list = useRef<HTMLOListElement>(null);
  const [current, setCurrent] = useState(sections[0]?.id ?? "");
  useEffect(() => {
    const root = list.current;
    if (!root) return;
    const cells = sections.map((s) =>
      root.querySelector<HTMLElement>(`[data-section="${CSS.escape(s.id)}"]`),
    );
    const written = new Map<string, string>();
    let shown = "";
    // The engine reports at once on subscribing; the first read waits for the
    // next frame instead, so the view's mount never forces a layout here.
    let armed = false;
    const update = () => {
      const mid = window.innerHeight / 2;
      // Reads: every chapter's box …
      const boxes = sections.map(
        (s) => document.getElementById(s.id)?.getBoundingClientRect() ?? null,
      );
      // … then writes: every cell's fill.
      let here = "";
      boxes.forEach((box, i) => {
        const cell = cells[i];
        if (!box || !cell) return;
        const fill = Math.min(
          1,
          Math.max(0, (mid - box.top) / Math.max(1, box.height)),
        );
        if (box.top <= mid) here = sections[i].id;
        const value = fill.toFixed(2);
        if (written.get(sections[i].id) !== value) {
          written.set(sections[i].id, value);
          cell.style.setProperty("--fill", value);
        }
      });
      here ||= sections[0]?.id ?? "";
      if (here !== shown) {
        shown = here;
        setCurrent(here);
      }
    };
    const unsubscribe = subscribeScroll(() => {
      if (armed) update();
    });
    const frame = window.requestAnimationFrame(() => {
      armed = true;
      update();
    });
    return () => {
      window.cancelAnimationFrame(frame);
      unsubscribe();
    };
  }, [sections]);

  const go = (id: string) => {
    onJump?.(id);
    const section = document.getElementById(id);
    if (!section) return;
    const heading = section.querySelector<HTMLElement>("h2, h3") ?? section;
    if (!heading.hasAttribute("tabindex"))
      heading.setAttribute("tabindex", "-1");
    heading.focus({ preventScroll: true });
    window.scrollTo({
      top: section.getBoundingClientRect().top + window.scrollY - LANDING,
      behavior: reduced ? "auto" : "smooth",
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
});

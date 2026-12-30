/*
 * A pinned stage: the words, the fuse and one picture stand while the page
 * scrolls past, and the scroll says which picture is there. The Model space,
 * the Agent Monitor and the Evidence page tell their stories on it.
 */
import { useEffect, useRef } from "react";
import type { CSSProperties, ReactNode, Ref } from "react";
import { prefersReducedMotion } from "../lib/motion";
import "./tale.css";

/** One picture to the next, in stage heights. */
const STEP = 0.95;
export interface Beat {
  id: string;
  title: string;
  line: string;
  /** What can be chosen here, under the words. */
  choose?: ReactNode;
}

export function TaleStage({
  beats,
  current,
  onCurrent,
  onNear,
  label,
  legend,
  className = "",
  children,
  titleRef,
}: {
  beats: readonly Beat[];
  current: number;
  onCurrent: (index: number) => void;
  /** The reader is close enough to see it. */
  onNear?: () => void;
  /** What the steps are, for those who cannot see them. */
  label: string;
  /** What the colours mean. */
  legend?: ReactNode;
  className?: string;
  /** The picture, and the foot under it. */
  children: ReactNode;
  /** Where the page starts with this stage, its first words are its title. */
  titleRef?: Ref<HTMLHeadingElement>;
}) {
  const long = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const tell = useRef({ onCurrent, onNear });
  tell.current = { onCurrent, onNear };
  const count = beats.length;

  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      const [box, still] = [long.current, stage.current];
      if (!box || !still) return;
      const top = parseFloat(getComputedStyle(still).top) || 0;
      const from = (top - box.getBoundingClientRect().top) / still.clientHeight;
      const at = Math.min(count - 1, Math.max(0, from / STEP));
      // Half the way to the next one it is still this one.
      tell.current.onCurrent(Math.round(at));
      if (from > -0.5) tell.current.onNear?.();
      still.style.setProperty("--at", at.toFixed(3));
    };
    const ask = () => {
      frame ||= requestAnimationFrame(read);
    };
    read();
    window.addEventListener("scroll", ask, { passive: true });
    window.addEventListener("resize", ask);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", ask);
      window.removeEventListener("resize", ask);
    };
  }, [count]);
  const goTo = (index: number) => {
    const top = parseFloat(getComputedStyle(stage.current!).top) || 0;
    window.scrollTo({
      top:
        window.scrollY +
        long.current!.getBoundingClientRect().top -
        top +
        index * STEP * stage.current!.clientHeight,
      behavior: prefersReducedMotion() ? "instant" : "smooth",
    });
  };

  return (
    <div
      className={`tale ${className}`}
      ref={long}
      style={{ "--steps": (count - 1) * STEP } as CSSProperties}
    >
      <div className="tale-stage" ref={stage}>
        <nav className="tale-fuse" aria-label={label}>
          {beats.map(({ id, title }, i) => (
            <button
              key={id}
              aria-label={title}
              aria-current={i === current ? "step" : undefined}
              style={{ "--i": i } as CSSProperties}
              onClick={() => goTo(i)}
            />
          ))}
        </nav>
        <div className="tale-words">
          {beats.map(({ id, title, line, choose }, i) => (
            <div
              key={id}
              data-on={i === current || undefined}
              inert={i !== current}
            >
              {titleRef && !i ? (
                <h1 ref={titleRef} tabIndex={-1}>
                  {title}
                </h1>
              ) : (
                <h2>{title}</h2>
              )}
              <p>{line}</p>
              {choose}
            </div>
          ))}
        </div>
        {legend}
        {children}
      </div>
    </div>
  );
}

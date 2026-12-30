/*
 * A simple page: one pinned picture, a few steps of words (Picture.tsx), and
 * then the ways on.
 */
import type { RefObject } from "react";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { Scrolly } from "./Picture";
import type { Story, StoryGo } from "./types";

export function Stage({
  story,
  titleRef,
  open,
}: {
  story: Story;
  titleRef: RefObject<HTMLHeadingElement | null>;
  open: (go: StoryGo) => void;
}) {
  const { cells, steps, unit = "record", keys, everything, next, asOf } = story;
  return (
    <div className="story">
      <Scrolly {...{ cells, steps, unit, keys, titleRef, open }} />
      <section className="story-end" aria-label="Where to go next">
        <button
          className="story-all"
          onClick={() => open({ to: "everything" })}
        >
          <strong>See everything</strong>
          <span>{everything}</span>
          <ArrowUpRight size={28} aria-hidden="true" />
        </button>
        {next.map((door) => (
          <button key={door.label} onClick={() => open(door.go)}>
            <strong>{door.label}</strong>
            <span>{door.line}</span>
            <ArrowRight size={18} aria-hidden="true" />
          </button>
        ))}
        <p>{asOf}</p>
      </section>
    </div>
  );
}

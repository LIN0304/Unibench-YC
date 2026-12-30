/*
 * The picture a Journal essay opens with: the same pinned picture and passing
 * cards as on a simple page. The essay itself follows below; nothing is said
 * only here.
 */
import { useMemo } from "react";
import { essays } from "./essays";
import { Scrolly } from "./Picture";
import type { StoryGo } from "./types";
import "./story.css";
import "./essay.css";

export default function Essay({
  slug,
  open,
}: {
  slug: string;
  open: (go: StoryGo) => void;
}) {
  const { cells, steps, unit, keys, note } = useMemo(
    () => essays[slug](),
    [slug],
  );
  return (
    <section className="essay" aria-label="This essay in pictures">
      <div className="story">
        <Scrolly {...{ cells, steps, unit, keys, open }} essay />
        {note && <p className="essay-note">{note}</p>}
      </div>
    </section>
  );
}

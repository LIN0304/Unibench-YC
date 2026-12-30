/*
 * The Evidence page: how far a number here can be trusted, in four pictures
 * on one pinned stage (pictures.ts). The long words stand folded under it.
 */
import { useMemo, useRef, useState } from "react";
import type { CSSProperties, RefObject } from "react";
import { ArrowRight, ArrowUpRight, RotateCcw, Shuffle } from "lucide-react";
import { EvidenceInFull } from "../components/ReferenceViews";
import { useReducedMotion } from "../lib/motion";
import { snapshotDay } from "../lib/referenceData";
import type { View } from "../lib/views";
import { CellStage, useCellRoom } from "../pulse/CellStage";
import type { CellStageHandle, Told } from "../pulse/CellStage";
import { TaleStage } from "../pulse/TaleStage";
import {
  checked,
  limits,
  named,
  proofCounts,
  proofs,
  reports,
  scored,
  trails,
  whys,
} from "./facts";
import { pictureOf } from "./pictures";
import type { SceneId } from "./pictures";
import "../quiet-shell.css";
import "./evidence.css";

const scenes: SceneId[] = ["sure", "trail", "scores", "limits"];
const goOn: { view: View; name: string; line: string }[] = [
  {
    view: "sources",
    name: "Where the tests come from.",
    line: "Every source, by size.",
  },
  {
    view: "reviews",
    name: "Can you trust a test?",
    line: "What independent reviewers found.",
  },
  {
    view: "explore",
    name: "Look one up.",
    line: "Every test, with its page.",
  },
];

export default function EvidencePage({
  titleRef,
  onNavigate,
}: {
  titleRef: RefObject<HTMLHeadingElement | null>;
  onNavigate: (view: View) => void;
}) {
  const reduced = useReducedMotion();
  const player = useRef<CellStageHandle>(null);
  const [current, setCurrent] = useState(0);
  const [near, setNear] = useState(false);
  const [turn, setTurn] = useState(0);
  const [room, measure] = useCellRoom();
  const [told, setTold] = useState<Told | null>(null);
  const scene = scenes[current];
  const trail = trails[turn % trails.length];
  const picture = useMemo(
    () => (room.w && room.h > 120 ? pictureOf(scene, room, trail) : null),
    [scene, room, trail],
  );
  const all = checked.length;
  const beats = [
    {
      id: "sure",
      title: `We opened ${proofCounts[0]} of ${all} tests.`,
      line: "One cell is one test. The surer we are, the nearer the middle.",
    },
    {
      id: "trail",
      title: "Follow one number home.",
      line: "Nothing here is typed in from memory.",
    },
    {
      id: "scores",
      title: "Most tests are never named.",
      line: `${reports} model reports name ${named.size} of them. We have scores for ${scored.size}.`,
    },
    {
      id: "limits",
      title: `${limits.length} things to keep in mind.`,
      line: "Pages that would not open, and numbers that can mislead.",
    },
  ];
  const key =
    scene === "limits"
      ? whys.map(({ word, ink }) => ({ word, ink, hollow: false }))
      : scene === "trail"
        ? []
        : proofs.map(({ short, ink, empty }, i) => ({
            word: `${short} ${proofCounts[i]}`,
            ink,
            hollow: Boolean(empty),
          }));

  return (
    <div className="evidence">
      <TaleStage
        className="evidence-tale"
        titleRef={titleRef}
        label="How sure we are"
        beats={beats}
        current={current}
        onCurrent={setCurrent}
        onNear={() => setNear(true)}
        legend={
          <ul className="tale-key" aria-label="What the colours mean">
            {key.map(({ word, ink, hollow }) => (
              <li
                key={word}
                data-hollow={hollow || undefined}
                style={{ "--ink": ink } as CSSProperties}
              >
                {word}
              </li>
            ))}
          </ul>
        }
      >
        <CellStage
          ref={player}
          fits
          ready={near}
          picture={picture}
          w={room.w}
          label={
            scene === "trail"
              ? trail.stops
                  .map(({ what, is, more }) => `${what}: ${is}. ${more ?? ""}`)
                  .join(" ")
              : `${beats[current].title} ${beats[current].line}`
          }
          onRoom={measure}
          onPick={setTold}
        />
        <div className="tale-foot">
          {scene === "trail" ? (
            <>
              <button className="cs-hex" onClick={() => setTurn(turn + 1)}>
                <Shuffle size={15} aria-hidden="true" /> Another number
              </button>
              <a
                className="cs-hex"
                href={trail.test.url}
                target="_blank"
                rel="noreferrer"
              >
                Open the page <ArrowUpRight size={15} aria-hidden="true" />
              </a>
            </>
          ) : (
            <>
              <p aria-live="polite">
                {told ? (
                  <>
                    <strong>{told.title}</strong> {told.lines.join(". ")}
                  </>
                ) : (
                  "Press a cell to read it."
                )}
              </p>
              {!reduced && (
                <button
                  className="cs-hex"
                  onClick={() => player.current?.replay()}
                >
                  <RotateCcw size={15} aria-hidden="true" /> Replay
                </button>
              )}
            </>
          )}
        </div>
      </TaleStage>
      <section className="tale-end">
        {goOn.map(({ view, name, line }) => (
          <button
            key={view}
            className="tale-next"
            onClick={() => onNavigate(view)}
          >
            <strong>{name}</strong>
            <span>
              {line}
              <ArrowRight size={20} aria-hidden="true" />
            </span>
          </button>
        ))}
        <EvidenceInFull />
        <p className="evidence-day">Tests as of {snapshotDay()}.</p>
      </section>
    </div>
  );
}

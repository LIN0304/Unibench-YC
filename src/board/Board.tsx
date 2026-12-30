/*
 * The Leaderboard: who is best, six ways of asking. One set of cells stands
 * in all six pictures (pictures.ts) and flies from one into the next
 * (player.ts). Everything is chosen with a button or a list and read by
 * pressing a cell; nothing is dragged and nothing scrolls sideways.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { CSSProperties, RefObject } from "react";
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  Flag,
  Grid3x3,
  Hexagon,
  ListOrdered,
  Plus,
  RotateCcw,
  Swords,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { CompanyMark } from "../components/CompanyMark";
import { HeldStrip } from "../components/deck/HeldStrip";
import { ModelPicker } from "../components/deck/ModelPicker";
import { PixelNumber } from "../cosmic/PixelNumber";
import { css, heat } from "../lib/crystal";
import { ELSE, HOMES } from "../lib/makers";
import { useReducedMotion } from "../lib/motion";
import { useMyModels } from "../lib/publicModels";
import { useSeen } from "../lib/useSeen";
import { createPlayer } from "../pulse/player";
import type { Hit, Player } from "../pulse/player";
import { RECENT, dayWords, keyOf, models, readAt, within } from "../space/data";
import { fighters, finding, nameOf, tableOf, tested, tests } from "./facts";
import type { PictureId, SpaceModel, TestId } from "./facts";
import { duelInks, pictureOf } from "./pictures";
import type { Label, Told } from "./pictures";
import "../quiet-shell.css";
import "../components/deck/deck.css";
import "../cosmic/tag.css";
import "./board.css";

/** Ground round the picture, for shadows and for a board that turns. */
const PAD = { x: 16, y: 14 };
const PICTURES: { id: PictureId; label: string; icon: LucideIcon }[] = [
  { id: "rank", label: "Ranking", icon: ListOrdered },
  { id: "exams", label: "All exams", icon: Grid3x3 },
  { id: "battles", label: "Battles", icon: Swords },
  { id: "race", label: "Race", icon: Flag },
  { id: "value", label: "Price", icon: CircleDollarSign },
  { id: "duel", label: "Duel", icon: Hexagon },
];
/** These three are about one exam at a time. */
const ONE_EXAM: readonly PictureId[] = ["rank", "race", "value"];
/** The pictures hold this many models; the reader may add more than that. */
const MOST = 40;
/** The line from the frame to the name, in pixels. */
const TAG_LINE = 16;

const newestFirst = [...models].reverse();
const listed = newestFirst.map((model) => ({
  ...model,
  key: keyOf(model),
  current: within(model, RECENT),
}));
const byKey = new Map(listed.map((model) => [model.key, model.index]));
const ran = newestFirst.filter(tested);

/** The names beside the cells; one that stands in both pictures moves. */
function Labels({ labels }: { labels: readonly Label[] }) {
  // Always in one order: a name that changes places in the page would lose
  // its move. The pictures' own order is in the table.
  const inOrder = [...labels].sort((a, b) => (a.id < b.id ? -1 : 1));
  return inOrder.map(
    ({ id, x, y, text, sub, maker, align = "left", wide, look, dim }) => (
      <p
        key={id}
        className="board-label"
        data-look={look}
        data-align={align}
        data-dim={dim || undefined}
        style={
          {
            "--x": `${x + PAD.x}px`,
            "--y": `${y + PAD.y}px`,
            maxWidth: wide,
          } as CSSProperties
        }
      >
        {maker && <CompanyMark provider={maker} size={18} />}
        {text && <span>{text}</span>}
        {sub && <small>{sub}</small>}
      </p>
    ),
  );
}

export default function Board({
  titleRef,
  onOpenModel,
}: {
  titleRef: RefObject<HTMLHeadingElement | null>;
  onOpenModel: (id: string) => void;
}) {
  const reduced = useReducedMotion();
  const mine = useMyModels();
  const [id, setId] = useState<PictureId>("rank");
  const [test, setTest] = useState<TestId>("maths");
  /** The company that stands out; "" is all of them. */
  const [maker, setMaker] = useState("");
  const [picking, setPicking] = useState(false);
  const [more, setMore] = useState(false);
  const [picked, setPicked] = useState<(Hit & Told) | null>(null);

  /** The last sixty days, and what the reader added, the last added first. */
  const field = useMemo(() => {
    const own = [...mine]
      .reverse()
      .map((key) => byKey.get(key))
      .filter((index) => index !== undefined)
      .map((index) => models[index])
      .filter((model) => !within(model, RECENT));
    return [...newestFirst.filter((m) => within(m, RECENT)), ...own]
      .filter(tested)
      .slice(0, MOST);
  }, [mine]);
  const [chosen, setChosen] = useState<[number, number] | null>(null);
  const pair = useMemo((): [SpaceModel, SpaceModel] => {
    if (chosen) return [models[chosen[0]], models[chosen[1]]];
    // The two best of two companies.
    const order = fighters(field).map(({ model }) => model);
    const [first = ran[0]] = order;
    return [first, order.find((m) => m.maker !== first.maker) ?? ran[1]];
  }, [chosen, field]);
  const asked = useMemo(() => ({ field, test, pair }), [field, test, pair]);
  const found = useMemo(() => finding(id, asked), [id, asked]);
  const table = useMemo(() => tableOf(id, asked), [id, asked]);
  const makers = useMemo(() => {
    const counts = new Map<string, number>();
    for (const one of id === "race" ? ran : field)
      counts.set(one.maker, (counts.get(one.maker) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [field, id]);
  const own = maker && makers.some(([name]) => name === maker) ? maker : "";

  /* ---- The picture ------------------------------------------------------- */
  const player = useRef<Player | null>(null);
  const frame = useSeen((seen) => player.current?.awake(seen && !reduced));
  const plane = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ w: 0, wide: false });
  useLayoutEffect(() => {
    const box = frame.current!;
    const measure = () => {
      const w = box.clientWidth - PAD.x * 2;
      setRoom((was) => (was.w === w ? was : { w, wide: w >= 620 }));
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(box);
    return () => watch.disconnect();
  }, [frame]);
  const picture = useMemo(
    () => (room.w ? pictureOf(id, { ...asked, ...room, maker: own }) : null),
    [id, asked, room, own],
  );
  useEffect(() => {
    const made = createPlayer(frame.current!, plane.current!, PAD);
    player.current = made;
    return () => {
      made.stop();
      player.current = null;
    };
  }, [frame]);
  useEffect(() => player.current?.still(reduced), [reduced]);
  useEffect(() => {
    setPicked(null);
    if (picture) player.current?.show(picture, room.w);
  }, [picture, room.w]);

  const drop = useCallback(() => {
    setPicked(null);
    player.current?.hold(null);
  }, []);
  const pick = (event: { clientX: number; clientY: number }) => {
    const box = frame.current!.getBoundingClientRect();
    const hit = player.current?.find(
      event.clientX - box.left,
      event.clientY - box.top,
    );
    const told = hit && picture?.tell(hit.mark);
    if (!hit || !told) return drop();
    player.current?.hold(hit.mark);
    setPicked((was) => (was?.mark === hit.mark ? was : { ...hit, ...told }));
  };
  useEffect(() => {
    if (!picked) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.querySelector("dialog[open]"))
        drop();
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [picked, drop]);

  /* ---- The name at the chosen cell --------------------------------------- */
  const tag = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = tag.current;
    if (!box || !picked) return;
    const half = box.offsetWidth / 2;
    const full = frame.current!.clientWidth;
    const x = Math.max(half + 6, Math.min(full - half - 6, picked.x));
    const reach = 22 + TAG_LINE;
    const above = picked.y - reach - box.offsetHeight >= 4;
    box.dataset.side = above ? "above" : "below";
    box.style.left = `${x}px`;
    box.style.top = `${above ? picked.y - reach - box.offsetHeight : picked.y + reach}px`;
    box.style.setProperty("--at", `${picked.x - x + half}px`);
  }, [picked, frame]);

  const step = (by: number) => {
    const at = tests.findIndex((one) => one.id === test);
    setTest(tests[(at + by + tests.length) % tests.length].id);
  };
  const duel = ([a, b]: readonly SpaceModel[]) => {
    const other =
      b ?? (pair[0] === a ? pair[1] : pair[1] === a ? pair[0] : pair[0]);
    setChosen([a.index, other.index]);
    setId("duel");
  };
  const exam = tests.find((one) => one.id === test)!;
  const inks = duelInks(pair);
  const shown = makers.filter(([name], i) => more || i < 7 || name === own);
  const legend = Object.keys(HOMES).filter((name) =>
    makers.some(([one]) => one === name),
  );

  return (
    <div className="board">
      <header className="board-head">
        <h1 ref={titleRef} tabIndex={-1}>
          Who is the best AI?
        </h1>
        <p>
          {field.length} models, {tests.length} exams, six ways to ask.
        </p>
      </header>

      <div className="board-tabs" role="group" aria-label="Picture">
        {PICTURES.map(({ id: one, label, icon: Icon }) => (
          <button
            key={one}
            className="cs-hex"
            aria-pressed={one === id}
            onClick={() => setId(one)}
          >
            <Icon size={16} aria-hidden="true" /> {label}
          </button>
        ))}
      </div>

      <section className="board-figure" aria-labelledby="board-finding">
        <div className="board-words">
          {found.figure && (
            <p className="board-number">
              <PixelNumber key={id}>{found.figure}</PixelNumber>
              <small>{found.unit}</small>
            </p>
          )}
          <h2 id="board-finding" aria-live="polite">
            {found.head}
          </h2>
          <p>{found.body}</p>

          {ONE_EXAM.includes(id) && (
            <div className="board-choose" role="group" aria-label="Exam">
              <button
                className="cs-hex"
                aria-label="The exam before"
                onClick={() => step(-1)}
              >
                <ChevronLeft size={18} aria-hidden="true" />
              </button>
              <select
                aria-label="Exam"
                value={test}
                onChange={(event) => setTest(event.target.value as TestId)}
              >
                {tests.map((one) => (
                  <option key={one.id} value={one.id}>
                    {one.label}
                  </option>
                ))}
              </select>
              <button
                className="cs-hex"
                aria-label="The exam after"
                onClick={() => step(1)}
              >
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            </div>
          )}
          {id === "duel" && (
            <div className="board-pair" role="group" aria-label="Two models">
              {pair.map((model, side) => (
                <label
                  key={side}
                  style={{ "--ink": inks[side] } as CSSProperties}
                >
                  <CompanyMark provider={model.maker} size={20} />
                  <select
                    aria-label={side ? "Second model" : "First model"}
                    value={model.index}
                    onChange={(event) => {
                      const next = Number(event.target.value);
                      const [a, b] = pair.map((one) => one.index);
                      // The other one, chosen again, changes sides.
                      setChosen(
                        side
                          ? [next === a ? b : a, next]
                          : [next, next === b ? a : b],
                      );
                    }}
                  >
                    {ran.map((one) => (
                      <option key={one.index} value={one.index}>
                        {one.name}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          )}
        </div>

        <div className="board-stage">
          <div
            className="board-picture"
            ref={frame}
            role="img"
            aria-label={`${found.head} The table after this picture has the same numbers.`}
            style={{ height: picture ? picture.h + PAD.y * 2 : undefined }}
            onPointerMove={(event) => {
              if (event.pointerType !== "mouse") return;
              const box = event.currentTarget.getBoundingClientRect();
              player.current?.tip(
                ((event.clientX - box.left) / box.width) * 2 - 1,
                ((event.clientY - box.top) / box.height) * 2 - 1,
              );
              pick(event);
            }}
            onPointerLeave={(event) => {
              if (event.pointerType !== "mouse") return;
              player.current?.tip(0, 0);
              drop();
            }}
            onClick={pick}
          >
            <div className="board-plane" ref={plane} aria-hidden="true">
              {picture && <Labels labels={picture.labels} />}
            </div>
            {picked && (
              <div
                key={picked.mark}
                className="lock-tag board-tag"
                ref={tag}
                aria-hidden="true"
              >
                <CompanyMark
                  provider={picked.maker || picked.models[0].maker}
                  size={22}
                />
                <b>{picked.title}</b>
                <span>
                  {picked.lines.map((line) => (
                    <span key={line}>{line}</span>
                  ))}
                </span>
              </div>
            )}
          </div>
          <div className="board-under">
            <p>
              {picture?.key.ramp && (
                <span className="board-ramp">
                  {picture.key.ramp[0]}
                  <i
                    style={{
                      background: `linear-gradient(90deg, ${[0, 0.25, 0.5, 0.75, 1].map((v) => css(heat(v))).join()})`,
                    }}
                  />
                  {picture.key.ramp[1]}
                </span>
              )}
              {picture?.key.inks && (
                <span className="board-legend">
                  {legend.map((name) => (
                    <span key={name}>
                      <i style={{ background: HOMES[name] }} />
                      {name}
                    </span>
                  ))}
                  <span>
                    <i style={{ background: ELSE }} />
                    Others
                  </span>
                </span>
              )}
              {id === "duel" && (
                <span className="board-legend">
                  {pair.map((model, side) => (
                    <span key={side}>
                      <i style={{ background: inks[side] }} />
                      {nameOf(model)}
                    </span>
                  ))}
                </span>
              )}
              {picture?.key.text}
              {ONE_EXAM.includes(id) && (
                <span>
                  {exam.label}: {exam.what}{" "}
                  <a href={exam.url} target="_blank" rel="noopener noreferrer">
                    {exam.name}
                    <ArrowUpRight size={13} aria-hidden="true" />
                  </a>
                </span>
              )}
            </p>
            {!reduced && (
              <button
                className="cs-hex"
                onClick={() => {
                  drop();
                  player.current?.replay();
                }}
              >
                <RotateCcw size={15} aria-hidden="true" /> Replay
              </button>
            )}
          </div>
          <div className="board-act" aria-live="polite">
            {picked ? (
              <>
                <p>
                  <strong>{picked.title}</strong> {picked.lines.join(". ")}.
                </p>
                {id !== "duel" && (
                  <button
                    className="cs-hex"
                    onClick={() => duel(picked.models)}
                  >
                    <Hexagon size={15} aria-hidden="true" />{" "}
                    {picked.models[1] ? "See their duel" : "Put it in a duel"}
                  </button>
                )}
                {picked.models
                  .filter((model) => model.id)
                  .map((model) => (
                    <button
                      key={model.index}
                      className="cs-hex"
                      onClick={() => onOpenModel(model.id!)}
                    >
                      {nameOf(model)}
                      <ArrowUpRight size={15} aria-hidden="true" />
                    </button>
                  ))}
              </>
            ) : (
              <p>Press a cell to read it.</p>
            )}
          </div>
        </div>

        {id !== "duel" && (
          <div className="board-makers" role="group" aria-label="Company">
            <button
              className="cs-hex"
              aria-pressed={!own}
              onClick={() => setMaker("")}
            >
              All
            </button>
            {shown.map(([name, n]) => (
              <button
                key={name}
                className="cs-hex"
                aria-pressed={name === own}
                onClick={() => setMaker(name === own ? "" : name)}
              >
                <CompanyMark provider={name} size={18} />
                {name} <small>{n}</small>
              </button>
            ))}
            {makers.length > 7 && (
              <button
                className="cs-hex"
                aria-expanded={more}
                onClick={() => setMore(!more)}
              >
                {more ? "Fewer" : `+${makers.length - shown.length}`}
              </button>
            )}
          </div>
        )}
      </section>

      <footer className="board-foot">
        <button className="cs-hex" onClick={() => setPicking(true)}>
          <Plus size={16} aria-hidden="true" /> Add an older model
        </button>
        <details className="deck-held board-table">
          <summary>
            <span>Read it as a table</span>
          </summary>
          <table>
            <thead>
              <tr>
                {table.heads.map((head, i) => (
                  <th key={i} scope="col">
                    {head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map(({ key, cells }) => (
                <tr key={key}>
                  {cells.map((cell, i) =>
                    i ? (
                      <td key={i}>{cell}</td>
                    ) : (
                      <th key={i} scope="row">
                        {cell}
                      </th>
                    ),
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </details>
        <HeldStrip />
        <details className="deck-held">
          <summary>
            <span>Where the numbers come from</span>
          </summary>
          <p>
            The scores and their margins of error are{" "}
            <a
              href="https://epoch.ai/benchmarks"
              target="_blank"
              rel="noopener noreferrer"
            >
              Epoch AI&apos;s
              <ArrowUpRight size={13} aria-hidden="true" />
            </a>{" "}
            (CC BY 4.0), read {dayWords(Date.parse(readAt) / 86_400_000, true)}.
            The prices are from the makers&apos; own pages. A model is only set
            against others in an exam both of them sat, and no exam counts more
            than another. A margin of error is 95 in 100 sure.
          </p>
          <p>
            A battle here is one exam. It is not a vote between two answers, as
            on{" "}
            <a
              href="https://arena.ai/leaderboard"
              target="_blank"
              rel="noopener noreferrer"
            >
              Arena
              <ArrowUpRight size={13} aria-hidden="true" />
            </a>
            , whose numbers are not used here.
          </p>
        </details>
      </footer>
      {picking && (
        <ModelPicker models={listed} onClose={() => setPicking(false)} />
      )}
    </div>
  );
}

/*
 * The way back to an older model: choose a company, then press its models.
 * Whatever is pressed stays with the visitor, on every page that shows
 * models, until they press it again (src/lib/publicModels.ts).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Search, X } from "lucide-react";
import {
  setMyModels,
  toggleMyModel,
  useMyModels,
} from "../../lib/publicModels";
import "./deck.css";

export interface Older {
  key: string;
  name: string;
  maker: string;
  /** "2025-08-07", or "" when nobody gives one. */
  date: string;
}
const FEW = 5;
const OTHERS = "Others";
const month = new Intl.DateTimeFormat("en-GB", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

export function ModelPicker({
  models,
  onClose,
}: {
  /** Older than sixty days, newest first. */
  models: readonly Older[];
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const mine = useMyModels();
  const [query, setQuery] = useState("");
  // A company with a button of its own has a few models; the rest share one.
  const { makers, rowOf } = useMemo(() => {
    const counts = new Map<string, number>();
    for (const { maker } of models)
      counts.set(maker, (counts.get(maker) ?? 0) + 1);
    const rowOf = (maker: string) =>
      (counts.get(maker) ?? 0) >= FEW ? maker : OTHERS;
    const own = [...counts].filter(([maker]) => rowOf(maker) !== OTHERS);
    const rest = models.length - own.reduce((sum, [, n]) => sum + n, 0);
    own.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    return {
      rowOf,
      makers: rest ? [...own, [OTHERS, rest] as const] : own,
    };
  }, [models]);
  const [whichMaker, setMaker] = useState(makers[0]?.[0] ?? "");
  const years = useMemo(
    () => [
      ...new Set(
        models
          .filter((m) => rowOf(m.maker) === whichMaker)
          .map((m) => m.date.slice(0, 4)),
      ),
    ],
    [models, whichMaker, rowOf],
  );
  const [year, setYear] = useState(years[0] ?? "");
  const own = new Set(mine);
  const added = models.filter(({ key }) => own.has(key));

  useEffect(() => {
    // The page behind keeps its place.
    dialog.current!.showModal();
  }, []);

  const asked = query.trim().toLowerCase();
  /** The very model that was asked for, then names that begin so, then the rest. */
  const near = ({ name }: { name: string }) => {
    const said = name.toLowerCase();
    return said === asked ? 0 : said.startsWith(asked) ? 1 : 2;
  };
  const found = asked
    ? models
        .filter(({ name, maker }) =>
          `${maker} ${name}`.toLowerCase().includes(asked),
        )
        .sort((a, b) => near(a) - near(b))
    : [];
  const list = asked
    ? found.slice(0, 24)
    : models.filter(
        (m) => rowOf(m.maker) === whichMaker && m.date.startsWith(year),
      );
  const whole = list.length > 0 && list.every(({ key }) => own.has(key));

  return (
    <dialog
      ref={dialog}
      className="deck-picker"
      aria-labelledby="deck-picker-title"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialog.current) dialog.current.close();
      }}
    >
      <div className="deck-picker-body">
        <header>
          <h2 id="deck-picker-title">Add an older model</h2>
          <button
            className="icon-button"
            aria-label="Close"
            onClick={() => dialog.current!.close()}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        <p>
          Models from the last 60 days are always shown. Press an older one to
          add it; it stays until you press it again.
        </p>
        <label className="deck-search">
          <span className="sr-only">Search older models</span>
          <Search size={16} aria-hidden="true" />
          <input
            className="cs-input"
            type="search"
            placeholder="Search older models"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        {!asked && (
          <>
            <div className="deck-measures" role="group" aria-label="Company">
              {makers.map(([name, count]) => (
                <button
                  key={name}
                  className="cs-hex"
                  aria-pressed={name === whichMaker}
                  onClick={() => {
                    setMaker(name);
                    setYear(
                      models
                        .find((m) => rowOf(m.maker) === name)!
                        .date.slice(0, 4),
                    );
                  }}
                >
                  {name} <small>{count}</small>
                </button>
              ))}
            </div>
            <div className="deck-measures" role="group" aria-label="Year">
              {years.map((one) => (
                <button
                  key={one}
                  className="cs-hex"
                  aria-pressed={one === year}
                  onClick={() => setYear(one)}
                >
                  {one || "No date"}
                </button>
              ))}
            </div>
          </>
        )}
        <ul className="deck-older">
          {list.map(({ key, name, maker, date }) => (
            <li key={key}>
              <button
                className="deck-old"
                aria-pressed={own.has(key)}
                onClick={() => toggleMyModel(key)}
              >
                <i aria-hidden="true">
                  {own.has(key) && <Check size={14} strokeWidth={3} />}
                </i>
                <span>
                  {name}
                  <small>
                    {asked || whichMaker === OTHERS ? `${maker}, ` : ""}
                    {date
                      ? month.format(new Date(`${date}T00:00:00Z`))
                      : "No date"}
                  </small>
                </span>
              </button>
            </li>
          ))}
        </ul>
        {!list.length && <p>No older model has that name.</p>}
        {found.length > list.length && (
          <p>
            The first {list.length} of {found.length}. Type more of the name to
            see the others.
          </p>
        )}
        <footer>
          <span role="status">{added.length} added</span>
          {added.length > 0 && (
            <button
              className="cs-button"
              onClick={() => {
                const here = new Set(models.map(({ key }) => key));
                setMyModels(mine.filter((key) => !here.has(key)));
              }}
            >
              Clear
            </button>
          )}
          {list.length > 1 && !whole && (
            <button
              className="cs-button"
              onClick={() =>
                setMyModels([...mine, ...list.map(({ key }) => key)])
              }
            >
              Add these {list.length}
            </button>
          )}
          <button
            className="cs-button primary"
            onClick={() => dialog.current!.close()}
          >
            Done
          </button>
        </footer>
      </div>
    </dialog>
  );
}

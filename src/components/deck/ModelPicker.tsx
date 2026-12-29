/*
 * Every model in one list, the newest first. The ones from the last sixty
 * days stand on every page by themselves; an older one is pressed to add it
 * and stays with the visitor, on every page that shows models, until they
 * press it again (src/lib/publicModels.ts).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, LayoutGrid, Search, X } from "lucide-react";
import {
  setMyModels,
  toggleMyModel,
  useMyModels,
} from "../../lib/publicModels";
import { CompanyMark } from "../CompanyMark";
import "./deck.css";
import { makerWords } from "../../lib/makerNames";

export interface Listed {
  key: string;
  name: string;
  maker: string;
  /** "2025-08-07", or "" when nobody gives one. */
  date: string;
  /** Shown to everyone already: there is nothing to add. */
  current: boolean;
}
/** Companies with a button before the rest are asked for. */
const FIRST = 8;
const PAGE = 24;
const NEW = "Last 60 days";
const MONTH = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
/** "22 Dec", "Aug", or "Aug 2026" where no button above says the year. */
function when({ date, current }: Listed, year: boolean): string {
  if (!date) return "no date";
  const [y, m, d] = date.split("-").map(Number);
  return `${current ? `${d} ` : ""}${MONTH[m - 1]}${year ? ` ${y}` : ""}`;
}
const spanOf = (model: Listed) =>
  model.current ? NEW : model.date.slice(0, 4) || "No date";

export function ModelPicker({
  models,
  onClose,
}: {
  /** Every model, newest first. */
  models: readonly Listed[];
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const mine = useMyModels();
  const [query, setQuery] = useState("");
  /** "" is every company. */
  const [maker, setMaker] = useState("");
  const [everyone, setEveryone] = useState(false);
  const makers = useMemo(() => {
    const counts = new Map<string, number>();
    for (const model of models)
      counts.set(model.maker, (counts.get(model.maker) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [models]);
  const theirs = useMemo(
    () => (maker ? models.filter((model) => model.maker === maker) : models),
    [models, maker],
  );
  const spans = useMemo(() => {
    const all = [...new Set(theirs.map(spanOf))];
    // An older model can be newer than one that is shown already.
    return all.includes(NEW) ? [NEW, ...all.filter((one) => one !== NEW)] : all;
  }, [theirs]);
  const [wanted, setSpan] = useState(NEW);
  const span = spans.includes(wanted) ? wanted : spans[0];
  const [shown, setShown] = useState(PAGE);
  const own = new Set(mine);
  const added = models.filter(({ key, current }) => !current && own.has(key));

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
        .filter((model) =>
          `${makerWords(model.maker)} ${model.name}`
            .toLowerCase()
            .includes(asked),
        )
        .sort((a, b) => near(a) - near(b))
    : theirs.filter((model) => spanOf(model) === span);
  const list = found.slice(0, shown);
  const open = list.filter(({ key, current }) => !current && !own.has(key));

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
          <h2 id="deck-picker-title">Add a model</h2>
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
          <span className="sr-only">Search every model</span>
          <Search size={16} aria-hidden="true" />
          <input
            className="cs-input"
            type="search"
            placeholder="Search every model"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setShown(PAGE);
            }}
          />
        </label>
        {!asked && (
          <>
            <div className="deck-measures" role="group" aria-label="Company">
              <button
                className="cs-hex"
                aria-pressed={!maker}
                onClick={() => {
                  setMaker("");
                  setShown(PAGE);
                }}
              >
                <LayoutGrid size={15} aria-hidden="true" />
                All <small>{models.length}</small>
              </button>
              {makers
                .filter(([name], i) => everyone || i < FIRST || name === maker)
                .map(([name, count]) => (
                  <button
                    key={name}
                    className="cs-hex"
                    aria-pressed={name === maker}
                    onClick={() => {
                      setMaker(name === maker ? "" : name);
                      setShown(PAGE);
                    }}
                  >
                    <span aria-hidden="true">
                      <CompanyMark provider={name} size={16} />
                    </span>
                    {name} <small>{count}</small>
                  </button>
                ))}
              {makers.length > FIRST && (
                <button
                  className="cs-hex"
                  aria-expanded={everyone}
                  onClick={() => setEveryone(!everyone)}
                >
                  {everyone
                    ? "Fewer companies"
                    : `${makers.length - FIRST} more companies`}
                </button>
              )}
            </div>
            <div className="deck-measures" role="group" aria-label="Released">
              {spans.map((one) => (
                <button
                  key={one}
                  className="cs-hex"
                  aria-pressed={one === span}
                  onClick={() => {
                    setSpan(one);
                    setShown(PAGE);
                  }}
                >
                  {one}
                </button>
              ))}
            </div>
          </>
        )}
        <ul className="deck-older">
          {list.map((model) => {
            const { key, name, maker: by, current } = model;
            const row = (
              <>
                <span className="deck-who" aria-hidden="true">
                  <CompanyMark provider={by} size={24} />
                </span>
                <span>
                  {name}
                  <small>
                    {(asked || !maker) && `${by}, `}
                    {when(model, !!asked)}
                  </small>
                </span>
                <i aria-hidden="true">
                  {(current || own.has(key)) && (
                    <Check size={14} strokeWidth={3} />
                  )}
                </i>
              </>
            );
            return (
              <li key={key}>
                {current ? (
                  <div className="deck-old" data-current="">
                    {row}
                    <span className="sr-only">, always shown</span>
                  </div>
                ) : (
                  <button
                    className="deck-old"
                    aria-pressed={own.has(key)}
                    onClick={() => toggleMyModel(key)}
                  >
                    {row}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        {!list.length && <p>No model has that name.</p>}
        {found.length > list.length && (
          <button
            className="cs-button deck-rest"
            onClick={() => setShown(shown + PAGE)}
          >
            Show {Math.min(PAGE, found.length - list.length)} more
          </button>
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
          {open.length > 1 && (
            <button
              className="cs-button"
              onClick={() =>
                setMyModels([...mine, ...open.map(({ key }) => key)])
              }
            >
              Add these {open.length}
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

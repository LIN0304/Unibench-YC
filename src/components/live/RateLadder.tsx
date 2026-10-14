import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import type { CSSProperties } from "react";
import { strideLabels } from "../evidence/labelStride";
import { ModelCardLink } from "../modelcard/ModelCardLink";
import { identityName } from "../../lib/modelCardData";
import { providerColor } from "../../lib/modelScores";
import {
  countWords,
  logPosition,
  priceLabel,
  priceRowId,
  rateLadders,
} from "../../lib/liveSources";
import type { LogScale, ModelPrice } from "../../lib/liveSources";

const SPOKEN_CURRENCY: Record<string, string> = {
  USD: "US dollars",
  CNY: "Chinese yuan",
};

// Ticks print as plain numbers ("0.1", "20"); the head's words carry the
// currency and the unit.
const tickFormat = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 3,
});

/** Minimum clear space between two printed tick labels, in ems (as DimensionHead). */
const LABEL_GAP_EM = 0.75;

/**
 * A log dimension head in the Model Card's B1 grammar: the words, the 1-2-5
 * ticks and extension lines that cross the ladder's top rule, printed
 * outside the frame. It is not a count head: a price has no zero on a log
 * scale, so countScale does not apply. Labels that would collide at this
 * width are thinned at an even stride; their extension lines stay.
 */
function LogHead({ scale, words }: { scale: LogScale; words: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const tickKey = scale.ticks.join(",");
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const labels = [...root.querySelectorAll<HTMLElement>(".ev-head-label")];
    if (labels.length < 2) return;
    const fit = () => {
      for (const label of labels) label.removeAttribute("data-thin");
      const boxes = labels.map((label) => label.getBoundingClientRect());
      if (!boxes.some((box) => box.width > 0)) return;
      const size = parseFloat(getComputedStyle(labels[0]).fontSize) || 12;
      const keep = new Set(strideLabels(boxes, size * LABEL_GAP_EM));
      labels.forEach((label, i) => {
        if (!keep.has(i)) label.setAttribute("data-thin", "");
      });
    };
    fit();
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(fit);
    observer?.observe(root);
    document.fonts?.ready.then(fit).catch(() => undefined);
    return () => observer?.disconnect();
  }, [tickKey]);
  return (
    <div
      ref={ref}
      className="ev-head rate-ladder-head"
      data-placement="above"
      data-kind="log"
      // A price is neither better higher nor better lower here: the head
      // carries no direction (and is not a count head either).
      data-direction="none"
      data-scale-min={scale.min}
      data-scale-max={scale.max}
      aria-hidden="true"
    >
      <span className="ev-head-words">{words}</span>
      <span className="ev-head-scale">
        {scale.ticks.map((tick) => {
          const x = logPosition(scale, tick);
          return (
            <span
              key={tick}
              className="ev-head-tick"
              style={{ "--at": `${x}%` } as CSSProperties}
              data-tick={tick}
              data-edge={x <= 0.5 ? "start" : x >= 99.5 ? "end" : undefined}
            >
              <span className="ev-head-label">{tickFormat.format(tick)}</span>
            </span>
          );
        })}
      </span>
    </div>
  );
}

/**
 * Hairlines at the head's ticks, drawn as the track's own background so
 * every row carries the same verticals as the head: ground under the marks.
 */
const gridFor = (scale: LogScale) =>
  scale.ticks
    .map((tick) => {
      const x = logPosition(scale, tick).toFixed(3);
      return `linear-gradient(to right, transparent calc(${x}% - 0.5px), var(--rate-ladder-grid) calc(${x}% - 0.5px), var(--rate-ladder-grid) calc(${x}% + 0.5px), transparent calc(${x}% + 0.5px))`;
    })
    .join(", ");

/**
 * The rate ladder: each verified identity's default listed input (filled
 * circle) and output (filled square) per 1M tokens, one ladder per
 * currency on its own log scale. Currencies are never converted and never
 * share a scale. Values print verbatim beside the marks; the marks are
 * decoration for them, in the provider's ink. Rows sort by the listed input
 * rate: a price, not a quality rank. A row with more tiers than its listed
 * rate links to its ledger row, where every tier is listed. A rate of zero
 * has no place on a log scale: it prints as recorded and says why it has no
 * mark. The ladder's links (a card per name, a chip per tiered row) are
 * many tab stops, so its first link skips them to the ledger.
 *
 * Each ladder's head stays under the top bar while its rows scroll past
 * (a ladder of thirty rows is taller than a screen), so every mark is read
 * against labelled ticks, not bare hairlines. Stuck, its ground widens to
 * the ladder's full width, so a row slides under it whole (name, marks,
 * values and chip together) and is never shown with its marks cut away; at
 * rest it covers only its lane, beside the caption. A link that keyboard
 * focus brings in under the plate is moved out from under it, so focus is
 * never hidden by it.
 */
export function RateLadder({
  models,
  onOpenTiers,
  onSkip,
}: {
  models: ModelPrice[];
  onOpenTiers: (modelId: string) => void;
  /** Moves focus past the ladder, to the ledger's own controls. */
  onSkip: () => void;
}) {
  const ladders = useMemo(() => rateLadders(models), [models]);
  const rootRef = useRef<HTMLElement>(null);
  const hasLadders = ladders.length > 0;
  // Whether each head is stuck: its rows' top rule has passed under it.
  // Read on scroll and resize, a frame at a time, and written only when it
  // changes, so an idle page does nothing. The ladder's own size changes
  // too when its tab is shown again (a hidden panel measures nothing) or
  // its rows change; the page does not scroll then, so that is watched as
  // well, or a ladder shown mid-scroll would keep the plate of the moment it
  // was hidden.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      for (const figure of root.querySelectorAll<HTMLElement>(
        ".rate-ladder-currency",
      )) {
        const head = figure.querySelector<HTMLElement>(".rate-ladder-headrow");
        const rows = figure.querySelector<HTMLElement>(".rate-ladder-rows");
        if (!head || !rows) continue;
        const plate = head.getBoundingClientRect();
        const stuck = rows.getBoundingClientRect().top < plate.bottom - 0.5;
        if (stuck !== head.hasAttribute("data-stuck"))
          head.toggleAttribute("data-stuck", stuck);
        if (!stuck) continue;
        const box = figure.getBoundingClientRect();
        const start = `${Math.round(plate.left - box.left)}px`;
        const end = `${Math.round(box.right - plate.right)}px`;
        if (head.style.getPropertyValue("--plate-start") !== start)
          head.style.setProperty("--plate-start", start);
        if (head.style.getPropertyValue("--plate-end") !== end)
          head.style.setProperty("--plate-end", end);
      }
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    schedule();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(schedule);
    observer?.observe(root);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [hasLadders]);
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let frame = 0;
    const clear = (target: HTMLElement) => {
      if (document.activeElement !== target) return;
      const figure = target.closest(".rate-ladder-currency");
      const head = figure?.querySelector<HTMLElement>(".rate-ladder-headrow");
      if (!figure || !head || head.contains(target)) return;
      // Stuck, the plate spans the ladder's width; at rest the rows lie
      // below it, so its width never matters then. Near the ladder's end
      // the plate is pushed up by it, and moving the row down lets the
      // plate come down too, so the cover is measured again after each
      // step (two at most in practice).
      for (let step = 0; step < 3; step++) {
        const plate = head.getBoundingClientRect();
        const width = figure.getBoundingClientRect();
        const box = target.getBoundingClientRect();
        const covered =
          box.top < plate.bottom &&
          box.bottom > plate.top &&
          box.left < width.right &&
          box.right > width.left;
        if (!covered) return;
        window.scrollBy({
          top: box.top - plate.bottom - 8,
          behavior: "instant",
        });
      }
    };
    const onFocus = (event: FocusEvent) => {
      if (!(event.target instanceof HTMLElement)) return;
      const target = event.target;
      cancelAnimationFrame(frame);
      // After the browser's own scroll to bring the focus into view.
      frame = requestAnimationFrame(() => clear(target));
    };
    root.addEventListener("focusin", onFocus);
    return () => {
      cancelAnimationFrame(frame);
      root.removeEventListener("focusin", onFocus);
    };
  }, [hasLadders]);
  if (!hasLadders) return null;
  return (
    <section
      className="rate-ladder"
      aria-labelledby="rate-ladder-title"
      ref={rootRef}
    >
      <div className="rate-ladder-heading">
        <h3 id="rate-ladder-title">Listed rates, one currency at a time</h3>
        <p>
          Each verified identity's default listed rate per 1M tokens:{" "}
          <span className="rate-ladder-key" data-mark="input">
            <i aria-hidden="true" />
            input
          </span>{" "}
          and{" "}
          <span className="rate-ladder-key" data-mark="output">
            <i aria-hidden="true" />
            output
          </span>
          . Currencies are never converted. Tiers, cache writes and conditions
          stay with each row in the ledger below.
        </p>
        <a
          className="rate-ladder-skip"
          href="#live-price-search"
          onClick={(event) => {
            event.preventDefault();
            onSkip();
          }}
        >
          Skip to the ledger
        </a>
      </div>
      {ladders.map(({ currency, rows, scale, verified }) => (
        <figure
          key={currency}
          className="rate-ladder-currency"
          data-currency={currency}
          aria-labelledby={`rate-ladder-${currency}`}
        >
          <figcaption id={`rate-ladder-${currency}`}>
            <span className="rate-ladder-code">{currency}</span>
            <span>
              {SPOKEN_CURRENCY[currency] ?? currency} ·{" "}
              {countWords(rows.length)} verified{" "}
              {rows.length === 1 ? "identity" : "identities"}, sorted by listed
              input rate
            </span>
            <span className="rate-ladder-verified">{verified}</span>
          </figcaption>
          {scale && (
            <div className="rate-ladder-headrow">
              <LogHead
                scale={scale}
                words={`${currency} per 1M tokens · log scale · a price, not a quality rank`}
              />
            </div>
          )}
          <ol
            className="rate-ladder-rows"
            style={
              scale
                ? ({ "--rate-ladder-lines": gridFor(scale) } as CSSProperties)
                : undefined
            }
          >
            {rows.map((row) => {
              const at = (value: number | null) =>
                scale && value != null && value > 0
                  ? logPosition(scale, value)
                  : null;
              const input = at(row.input);
              const output = at(row.output);
              const zero = row.input === 0 || row.output === 0;
              const hasCard = Boolean(identityName(row.modelId));
              return (
                <li
                  key={row.modelId}
                  className="rate-ladder-row"
                  data-ladder-model={row.modelId}
                >
                  <span className="rate-ladder-name">
                    {hasCard ? (
                      <ModelCardLink
                        modelId={row.modelId}
                        className="rate-ladder-link"
                      >
                        {row.modelName}
                      </ModelCardLink>
                    ) : (
                      row.modelName
                    )}
                  </span>
                  <span
                    className="rate-ladder-track ev-ink"
                    style={
                      {
                        "--ev-ink": providerColor(row.provider),
                      } as CSSProperties
                    }
                    aria-hidden="true"
                  >
                    {input != null && output != null && (
                      <span
                        className="rate-ladder-span"
                        style={
                          {
                            "--from": Math.min(input, output),
                            "--to": Math.max(input, output),
                          } as CSSProperties
                        }
                      />
                    )}
                    {input != null && (
                      <span
                        className="rate-ladder-mark"
                        data-mark="input"
                        style={{ "--at": input } as CSSProperties}
                      />
                    )}
                    {output != null && (
                      <span
                        className="rate-ladder-mark"
                        data-mark="output"
                        style={{ "--at": output } as CSSProperties}
                      />
                    )}
                  </span>
                  <span className="rate-ladder-value">
                    <span className="sr-only">Input </span>
                    {priceLabel(row.input, currency)}
                    <span aria-hidden="true"> · </span>
                    <span className="sr-only">, output </span>
                    {priceLabel(row.output, currency)}
                    {zero && (
                      <span className="rate-ladder-zero">
                        A zero rate has no mark on a log scale
                      </span>
                    )}
                  </span>
                  <span className="rate-ladder-more">
                    {row.extraTiers > 0 && (
                      <a
                        className="rate-ladder-tiers"
                        href={`#${priceRowId(row.modelId)}`}
                        aria-label={`+${row.extraTiers} ${row.extraTiers === 1 ? "tier" : "tiers"} for ${row.modelName} in the ledger`}
                        onClick={(event) => {
                          event.preventDefault();
                          onOpenTiers(row.modelId);
                        }}
                      >
                        +{row.extraTiers}{" "}
                        {row.extraTiers === 1 ? "tier" : "tiers"}
                      </a>
                    )}
                  </span>
                </li>
              );
            })}
          </ol>
        </figure>
      ))}
    </section>
  );
}

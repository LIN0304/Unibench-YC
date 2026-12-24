import { Fragment, useEffect, useMemo, useRef } from "react";
import type { ReactNode } from "react";
import { ArrowUpRight, IdCard, Info } from "lucide-react";
import { CompanyMark } from "../CompanyMark";
import { ModelCardLink } from "../modelcard/ModelCardLink";
import { safeUrl } from "../../lib/catalog";
import { identityName } from "../../lib/modelCardData";
import { providerColor } from "../../lib/modelScores";
import {
  datelineOrder,
  plural,
  releaseKindsParts,
  releaseKindsWords,
  releaseState,
  releaseStateCounts,
  roundupSections,
} from "../../lib/journal";
import type { RoundupPost, RoundupRelease } from "../../lib/journal";
import { evidenceDay } from "../../lib/journalFigures";
import { FigureChip } from "./FigureChip";
import type { OpenDestination } from "./FigureChip";

interface Props {
  post: RoundupPost;
  onOpen: OpenDestination;
  onOpenModel: (modelId: string) => void;
}

/**
 * What a release has imported, in words. A release that groups several
 * configurations prints its total beside the count of the one identity its
 * button opens, so no configuration's results read as another's. Each kind
 * without a number is its own phrase, kept on one line with the "·" before
 * it, so a wrapped pill never starts a line with a separator.
 */
function evidenceWords(r: RoundupRelease) {
  const own = r.configurations.find((c) => c.modelId === r.scoredModelId);
  const kinds = releaseKindsParts(r);
  const missing = kinds.join(" · ");
  const grouped = r.configurations.length > 1 && own;
  const lead = grouped
    ? ` numeric across ${r.configurations.length} configurations (${own.numeric} for ${identityName(own.modelId) ?? r.name})`
    : " numeric";
  return {
    count: String(r.numeric),
    lead,
    kinds,
    spoken: grouped
      ? `${r.numeric} numeric across ${r.configurations.length} configurations, ${own.numeric} for ${identityName(own.modelId) ?? r.name}${missing ? `; ${missing}` : ""}`
      : `${r.numeric} numeric${missing ? `; ${missing}` : ""}`,
  };
}

/**
 * Phrases joined by "·", each kept whole on its line with the "·" after
 * it, so a wrapped pill ends a line with the separator and never starts
 * one with it. The head (a count and what it counts) may wrap inside.
 */
function Phrases({ head, phrases }: { head?: ReactNode; phrases: string[] }) {
  return (
    <span>
      {head}
      {head && phrases.length > 0 && "\u00a0·"}
      {phrases.map((phrase, i) => (
        <Fragment key={phrase}>
          {(head || i > 0) && " "}
          <span className="jr-release-kind">
            {phrase}
            {i < phrases.length - 1 && "\u00a0·"}
          </span>
        </Fragment>
      ))}
    </span>
  );
}

/**
 * A release that groups several configurations lists each one with its own
 * count, so the release total never reads as any one identity's: the
 * eight agent harnesses of DeepSeek V4.1 Flash each print their own 2.
 * Each name opens that configuration's own model card.
 */
function Configurations({ release }: { release: RoundupRelease }) {
  return (
    <details className="jr-release-configs">
      <summary>
        {release.configurations.length} configurations, each its own count
      </summary>
      <ul>
        {release.configurations.map((c) => (
          <li key={c.modelId}>
            <ModelCardLink modelId={c.modelId} className="jr-release-config">
              <span data-verbatim="">
                {identityName(c.modelId) ?? c.modelId}
              </span>
            </ModelCardLink>
            <span className="jr-release-config-n">
              <Phrases
                head={
                  <>
                    <strong>{c.numeric.toLocaleString("en")}</strong> numeric
                  </>
                }
                phrases={releaseKindsParts(c)}
              />
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** The release registry, read as an editorial roundup. */
export function ReleaseRoundup({ post, onOpen, onOpenModel }: Props) {
  const counts = releaseStateCounts(post.releases);
  const listRef = useRef<HTMLDivElement>(null);
  const fig = (key: string) => (
    <FigureChip kind="fig" figureKey={key} onOpen={onOpen} />
  );
  // The dateline's release numbers, so an entry can be found in the figure.
  const numberOf = useMemo(() => {
    const { dated, undated } = datelineOrder(post.releases);
    return new Map([...dated, ...undated].map((r, i) => [r.id, i + 1]));
  }, [post.releases]);

  // Pointing at or focusing an entry outlines its slot in the dateline
  // above, in text ink: the figure and the list are the same releases.
  useEffect(() => {
    const root = listRef.current;
    if (!root) return;
    let current: string | null = null;
    const mark = (id: string | null) => {
      if (id === current) return;
      current = id;
      for (const slot of document.querySelectorAll<HTMLElement>(
        ".release-dateline .jr-dl-slot",
      ))
        slot.toggleAttribute("data-hovered", slot.dataset.release === id);
    };
    const from = (event: Event) =>
      (event.target as Element | null)?.closest<HTMLElement>(".jr-release")
        ?.dataset.release ?? null;
    const over = (event: Event) => mark(from(event));
    const out = (event: PointerEvent) => {
      const next = (
        event.relatedTarget as Element | null
      )?.closest<HTMLElement>(".jr-release");
      if (!next) mark(null);
    };
    const blur = (event: FocusEvent) => {
      const next = (
        event.relatedTarget as Element | null
      )?.closest<HTMLElement>(".jr-release");
      mark(next?.dataset.release ?? null);
    };
    root.addEventListener("pointerover", over);
    root.addEventListener("pointerout", out);
    root.addEventListener("focusin", over);
    root.addEventListener("focusout", blur);
    return () => {
      mark(null);
      root.removeEventListener("pointerover", over);
      root.removeEventListener("pointerout", out);
      root.removeEventListener("focusin", over);
      root.removeEventListener("focusout", blur);
    };
  }, []);

  return (
    <div className="jr-roundup" ref={listRef}>
      <p className="jr-lead">
        The release registry records when a frontier model was announced, from
        its official source, and whether UniBench has imported any of its
        scores. It tracks {fig("releases")} releases from{" "}
        {fig("release-providers")} providers. {fig("releases-numeric")} arrive
        with imported numeric results
        {counts["cells-only"] > 0 && (
          <>
            , {fig("releases-no-numeric")} with imported score cells but no
            numeric result
          </>
        )}
        , and {fig("releases-unscored")} with nothing imported yet; nothing is
        filled in for them.
      </p>

      <dl className="jr-facts">
        <div>
          <dt>Tracked releases</dt>
          <dd>{post.releases.length}</dd>
        </div>
        <div>
          <dt>With numeric results</dt>
          <dd>{counts.numeric}</dd>
        </div>
        {counts["cells-only"] > 0 && (
          <div>
            <dt>Cells but no number</dt>
            <dd>{counts["cells-only"]}</dd>
          </div>
        )}
        <div>
          <dt>Nothing imported yet</dt>
          <dd>{counts.none}</dd>
        </div>
        <div>
          <dt>Date not confirmed</dt>
          <dd>{post.releases.filter((r) => !r.releasedAt).length}</dd>
        </div>
      </dl>

      {roundupSections(post).map((section) => (
        <section key={section.id} aria-labelledby={section.id}>
          <h2 id={section.id} tabIndex={-1}>
            {section.title}
          </h2>
          <ol className="jr-releases">
            {section.releases.map((r) => {
              const source = safeUrl(r.sourceUrl);
              const cardName = identityName(r.cardModelId);
              const state = releaseState(r);
              const words = evidenceWords(r);
              return (
                <li
                  key={r.id}
                  className="jr-release"
                  data-release={r.id}
                  data-state={state}
                >
                  <span
                    className="jr-release-mark"
                    style={{ color: providerColor(r.provider) }}
                  >
                    <CompanyMark provider={r.provider} size={30} />
                  </span>
                  <div className="jr-release-main">
                    <h3>{r.name}</h3>
                    <p className="jr-release-meta">
                      <span
                        className="jr-release-n"
                        title="Its slot in the dateline above"
                      >
                        [{numberOf.get(r.id)}]
                      </span>{" "}
                      {r.provider}
                      <span aria-hidden="true"> · </span>
                      {r.releasedAt
                        ? evidenceDay(r.releasedAt)
                        : "Release date not confirmed"}
                      <span aria-hidden="true"> · </span>
                      Source checked {evidenceDay(r.verifiedAt)}
                    </p>
                    <p className="jr-release-notes">{r.notes}</p>
                    {r.configurations.length > 1 && (
                      <Configurations release={r} />
                    )}
                  </div>
                  <div className="jr-release-side">
                    {r.scoredModelId && state === "numeric" ? (
                      <button
                        className="jr-release-evidence"
                        aria-label={`${words.spoken}. Open ${r.name} in Model scores`}
                        onClick={() => onOpenModel(r.scoredModelId!)}
                      >
                        <Phrases
                          head={
                            <>
                              <strong>{words.count}</strong>
                              {words.lead}
                            </>
                          }
                          phrases={words.kinds}
                        />
                        <ArrowUpRight size={14} aria-hidden="true" />
                      </button>
                    ) : r.scoredModelId ? (
                      // Cells were imported, but none holds a number.
                      <button
                        className="jr-release-evidence"
                        data-state="cells-only"
                        aria-label={`No numeric results; ${plural(r.observations, "cell")} imported, ${releaseKindsWords(r)}. Open ${r.name} in Model scores`}
                        onClick={() => onOpenModel(r.scoredModelId!)}
                      >
                        <Phrases
                          phrases={[
                            ...releaseKindsParts(r),
                            "no numeric result",
                          ]}
                        />
                        <ArrowUpRight size={14} aria-hidden="true" />
                      </button>
                    ) : (
                      <span className="jr-release-none">
                        No imported scores yet
                      </span>
                    )}
                    {/* Every release has a card: its scored identity's, or
                        a registry-only card that keeps the absence visible. */}
                    {cardName && (
                      <ModelCardLink
                        modelId={r.cardModelId}
                        className="jr-release-card"
                      >
                        <IdCard size={14} aria-hidden="true" />
                        <span className="sr-only">{cardName}</span>
                        <span aria-hidden="true">Model card</span>
                      </ModelCardLink>
                    )}
                    {source && (
                      <a
                        className="jr-release-source"
                        href={source}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Official source
                        <span className="sr-only"> (opens in a new tab)</span>
                        <ArrowUpRight size={13} aria-hidden="true" />
                      </a>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      ))}

      <aside className="jr-note" aria-label="Note">
        <Info size={17} aria-hidden="true" />
        <p>
          A release entry is not a score. It records an official announcement
          and when UniBench last checked it. Scores join only when a primary
          report is retrieved and imported, and each keeps that report’s
          conditions.
        </p>
      </aside>
    </div>
  );
}

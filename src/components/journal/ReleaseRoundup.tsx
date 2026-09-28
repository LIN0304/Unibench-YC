import { ArrowUpRight, IdCard, Info } from "lucide-react";
import { CompanyMark } from "../CompanyMark";
import { ModelCardLink } from "../modelcard/ModelCardLink";
import { safeUrl } from "../../lib/catalog";
import { identityName } from "../../lib/modelCardData";
import { providerColor } from "../../lib/modelScores";
import { roundupSections } from "../../lib/journal";
import type { RoundupPost } from "../../lib/journal";
import { shortDate } from "../../lib/overview";
import { FigureChip } from "./FigureChip";
import type { OpenDestination } from "./FigureChip";

interface Props {
  post: RoundupPost;
  onOpen: OpenDestination;
  onOpenModel: (modelId: string) => void;
}

/** The release registry, read as an editorial roundup. */
export function ReleaseRoundup({ post, onOpen, onOpenModel }: Props) {
  const scored = post.releases.filter((r) => r.observations > 0).length;
  const fig = (key: string) => (
    <FigureChip kind="fig" figureKey={key} onOpen={onOpen} />
  );
  return (
    <div className="jr-roundup">
      <p className="jr-lead">
        The release registry records when a frontier model was announced, from
        its official source, and whether UniBench has imported any of its
        scores. It tracks {fig("releases")} releases from{" "}
        {fig("release-providers")} providers. {fig("releases-scored")} arrive
        with imported score observations; {fig("releases-unscored")} do not yet,
        and nothing is filled in for them.
      </p>

      <dl className="jr-facts">
        <div>
          <dt>Tracked releases</dt>
          <dd>{post.releases.length}</dd>
        </div>
        <div>
          <dt>With imported scores</dt>
          <dd>{scored}</dd>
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
              return (
                <li key={r.id} className="jr-release">
                  <span
                    className="jr-release-mark"
                    style={{ color: providerColor(r.provider) }}
                  >
                    <CompanyMark provider={r.provider} size={30} />
                  </span>
                  <div className="jr-release-main">
                    <h3>{r.name}</h3>
                    <p className="jr-release-meta">
                      {r.provider}
                      <span aria-hidden="true"> · </span>
                      {r.releasedAt
                        ? shortDate(r.releasedAt, true)
                        : "Release date not confirmed"}
                      <span aria-hidden="true"> · </span>
                      Source checked {shortDate(r.verifiedAt, true)}
                    </p>
                    <p className="jr-release-notes">{r.notes}</p>
                  </div>
                  <div className="jr-release-side">
                    {r.scoredModelId ? (
                      <button
                        className="jr-release-evidence"
                        aria-label={`${r.numeric} numeric of ${r.observations} cells. Open ${r.name} in Model scores`}
                        onClick={() => onOpenModel(r.scoredModelId!)}
                      >
                        <strong>{r.numeric}</strong> numeric of {r.observations}{" "}
                        cells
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
                      <a href={source} target="_blank" rel="noreferrer">
                        Official source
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

import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { EmptyPanel } from "../../cosmic";
import {
  formatAvailabilityDate,
  type AvailabilityDetail,
  type ChecksFile,
} from "../../lib/availability";
import {
  discoveredWords,
  evidenceSource,
  laneWords,
  seedWords,
} from "./availabilityModel";

/** An id a monitor run saw that no identity maps (data/availability/discovered.json). */
export interface DiscoveredId {
  apiId: string;
  provider: string;
  platform: string;
  sourceId: string;
  status?: string;
  snippet?: string;
  firstSeen?: string;
}

/**
 * The change record (SPEC §3.4 item 6): status changes the monitor
 * confirmed (models.json recentChanges, from the per-entry record that loads
 * with the tab), then the ids a run saw that no entry maps. Empty, it says
 * what that means: no change confirmed yet, and what the seed took each entry
 * from; never "0 changes".
 */
export function ChangeFeed({
  detail,
  checks,
  discovered,
}: {
  /** null while the record loads; "failed" if it could not be loaded. */
  detail: AvailabilityDetail | null | "failed";
  checks: ChecksFile;
  discovered: readonly DiscoveredId[];
}) {
  // A live region is in the page empty and filled after mount, so its words
  // are announced (C-12.6).
  const [status, setStatus] = useState("");
  useEffect(() => {
    setStatus(detail === null ? "Loading the change record" : "");
  }, [detail]);
  const unmapped = discoveredWords(checks, discovered.length);
  const changes = detail && detail !== "failed" ? detail.recentChanges : [];
  const runsOf = (key: string, at: string) =>
    detail && detail !== "failed"
      ? (detail.models
          .find((m) => m.key === key)
          ?.history.find((h) => h.at === at)?.runIds ?? [])
      : [];
  return (
    <div className="av-feed">
      <p className="cs-sr" role="status">
        {status}
      </p>
      {detail === "failed" ? (
        <EmptyPanel
          role="alert"
          frame="CHANGE RECORD :: NOT LOADED"
          reason="The change record could not be loaded."
        />
      ) : detail === null ? (
        <p className="cs-loading av-feed-wait" aria-hidden="true">
          <span className="cs-spinner" aria-hidden="true" /> Loading the change
          record
        </p>
      ) : changes.length === 0 ? (
        <p className="av-feed-empty">{seedWords(detail.models)}</p>
      ) : (
        <ol className="av-feed-list">
          {changes.map((change, i) => {
            const source = evidenceSource(change.url);
            const runs = runsOf(change.key, change.at);
            return (
              <li
                key={`${change.key}|${change.at}`}
                style={{ "--i": Math.min(i, 8) } as CSSProperties}
              >
                <span className="av-feed-what">
                  {change.apiId ?? change.key} ·{" "}
                  {laneWords(change.provider, change.platform)}: {change.from} →{" "}
                  {change.to}
                </span>{" "}
                <span className="av-feed-when">
                  confirmed {formatAvailabilityDate(change.at)}
                  {source ? ` · source ${source.host}` : ""}
                  {runs.length ? ` · runs ${runs.join(", ")}` : ""}
                </span>
              </li>
            );
          })}
        </ol>
      )}
      <h4 className="av-subhead">Ids no entry maps</h4>
      {unmapped ? (
        <p className="av-feed-empty">{unmapped}</p>
      ) : (
        <ul className="av-feed-list">
          {discovered.map((id) => (
            <li key={`${id.platform}|${id.apiId}`}>
              <code className="av-api-id">{id.apiId}</code>{" "}
              <span className="av-feed-when">
                {laneWords(id.provider, id.platform)}
                {id.status ? ` · seen as ${id.status}` : ""}
                {id.firstSeen
                  ? ` · first seen ${formatAvailabilityDate(id.firstSeen)} by source ${id.sourceId}`
                  : ` · source ${id.sourceId}`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

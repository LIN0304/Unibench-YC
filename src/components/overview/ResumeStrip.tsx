import { useEffect, useState } from "react";
import {
  ArrowRight,
  BookOpenText,
  FileText,
  IdCard,
  Newspaper,
  Orbit,
  Sparkles,
} from "lucide-react";
import { ModelCardLink } from "../modelcard/ModelCardLink";
import { identityName } from "../../lib/modelCardData";
import { readPulsePlace } from "../../lib/pulse";
import { markSeenLatest, readResume, readSeenLatest } from "../../lib/resume";
import type { ResumeItem } from "../../lib/resume";
import {
  latestSourceId,
  shortDate,
  sourceSummaryById,
} from "../../lib/overview";

interface Props {
  onOpenSource: (sourceId: string) => void;
  onOpenModel: (modelId: string) => void;
  onOpenPost: (slug: string) => void;
}

const icons = { report: FileText, model: Orbit, post: BookOpenText };

/** Pick up where you left off: Pulse chapter, recent evidence and what is new. */
export function ResumeStrip({ onOpenSource, onOpenModel, onOpenPost }: Props) {
  const [pulse] = useState(readPulsePlace);
  const [recent] = useState(readResume);
  const [unseen] = useState(() => {
    const seen = readSeenLatest();
    return seen !== null && seen !== latestSourceId;
  });
  useEffect(() => {
    if (latestSourceId) markSeenLatest(latestSourceId);
  }, []);

  const latest = sourceSummaryById.get(latestSourceId);
  if (!pulse && !recent.length && !unseen) return null;

  const open = (item: ResumeItem) =>
    item.kind === "report"
      ? onOpenSource(item.id)
      : item.kind === "model"
        ? onOpenModel(item.id)
        : onOpenPost(item.id);

  return (
    <nav className="ov-resume" aria-label="Pick up where you left off">
      {unseen && latest && (
        <button
          className="ov-resume-new"
          onClick={() => onOpenSource(latest.source.id)}
        >
          <Sparkles size={15} aria-hidden="true" />
          <span>
            New since your last visit: <strong>{latest.source.name}</strong>
            <small>{shortDate(latest.source.publishedAt, true)}</small>
          </span>
        </button>
      )}
      {pulse && (
        <a className="ov-resume-pulse" href={`/pulse${pulse.hash}`}>
          <Newspaper size={15} aria-hidden="true" />
          <span>
            Continue Frontier Pulse
            <small>
              Chapter {String(pulse.chapter.act).padStart(2, "0")} ·{" "}
              {pulse.chapter.name}
            </small>
          </span>
          <ArrowRight size={15} aria-hidden="true" />
        </a>
      )}
      {recent.map((item) => {
        // A model you opened comes back as its Model Card, a real link
        // named "<Model> model card". Reports and posts stay buttons.
        const name = item.kind === "model" ? identityName(item.id) : null;
        if (name)
          return (
            <ModelCardLink
              key={`${item.kind}:${item.id}`}
              modelId={item.id}
              variant="button"
              className="ov-resume-item ov-resume-model"
            >
              <IdCard size={14} aria-hidden="true" />
              <span className="ov-resume-label">{name}</span>
            </ModelCardLink>
          );
        const Icon = icons[item.kind];
        return (
          <button
            key={`${item.kind}:${item.id}`}
            className="ov-resume-item"
            onClick={() => open(item)}
          >
            <Icon size={14} aria-hidden="true" />
            <span className="ov-resume-label">{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}

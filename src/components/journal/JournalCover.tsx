import { useMemo } from "react";
import {
  frontierModelById,
  providerColor,
  scoreObservations,
} from "../../lib/modelScores";
import { categoryColors } from "../../lib/journal";
import type { JournalPost } from "../../lib/journal";

const W = 480;
const H = 270;
const PAD = 26;

/** Deterministic 0–1 hash so covers never change between renders. */
const hash = (text: string) => {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return (h >>> 0) / 4294967295;
};

interface Cell {
  x: number;
  y: number;
  size: number;
  color: string;
  filled: boolean;
  opacity: number;
}

/** A digest's cover is its report: one square per score cell, models × evaluations. */
function reportCells(sourceId: string): Cell[] {
  const rows = scoreObservations.filter((o) => o.sourceId === sourceId);
  const models = [...new Set(rows.map((o) => o.modelId))];
  const evaluations = [...new Set(rows.map((o) => o.benchmarkId))];
  if (!rows.length) return [];
  const pitch = Math.min(
    (W - PAD * 2) / evaluations.length,
    (H - PAD * 2) / models.length,
    22,
  );
  const size = Math.max(2, pitch * 0.72);
  const left = (W - pitch * evaluations.length) / 2;
  const top = (H - pitch * models.length) / 2;
  return rows.map((o) => ({
    x: left + evaluations.indexOf(o.benchmarkId) * pitch,
    y: top + models.indexOf(o.modelId) * pitch,
    size,
    color: providerColor(frontierModelById.get(o.modelId)?.provider || ""),
    filled: o.value !== null,
    opacity: 0.92,
  }));
}

/** Articles get a seeded field of cells in their category colour. */
function patternCells(slug: string, color: string, fine: boolean): Cell[] {
  const cols = fine ? 60 : 24;
  const rows = fine ? 14 : 12;
  const pitch = Math.min((W - PAD * 2) / cols, (H - PAD * 2) / rows);
  const size = pitch * 0.7;
  const left = (W - pitch * cols) / 2;
  const top = (H - pitch * rows) / 2;
  const a = 1 + hash(`${slug}:a`) * 3;
  const b = 1 + hash(`${slug}:b`) * 3;
  const phase = hash(`${slug}:p`) * Math.PI * 2;
  const cells: Cell[] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const wave =
        Math.sin((c / cols) * Math.PI * a + phase) *
          Math.cos((r / rows) * Math.PI * b - phase / 2) *
          0.5 +
        0.5;
      const jitter = hash(`${slug}:${r}:${c}`);
      if (wave + jitter * 0.35 < 0.42) continue;
      cells.push({
        x: left + c * pitch,
        y: top + r * pitch,
        size,
        color,
        filled: wave > 0.62,
        opacity: (0.25 + wave * 0.7) * (fine ? 0.75 : 1),
      });
    }
  return cells;
}

export function JournalCover({
  post,
  variant = "card",
  className = "",
}: {
  post: JournalPost;
  /** Banners use a finer, calmer pattern than cards. */
  variant?: "card" | "banner";
  className?: string;
}) {
  const color = categoryColors[post.category];
  const cells = useMemo(
    () =>
      post.kind === "digest"
        ? reportCells(post.summary.source.id)
        : patternCells(post.slug, color, variant === "banner"),
    [post, color, variant],
  );
  const id = `cover-${variant}-${post.slug}`;
  return (
    <svg
      className={`jr-cover ${className}`}
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <radialGradient id={`${id}-glow`} cx="18%" cy="0%" r="95%">
          <stop offset="0" stopColor={color} stopOpacity="0.2" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width={W} height={H} className="jr-cover-bg" />
      <rect width={W} height={H} fill={`url(#${id}-glow)`} />
      {cells.length ? (
        cells.map((cell, i) => (
          <rect
            key={i}
            x={cell.x}
            y={cell.y}
            width={cell.size}
            height={cell.size}
            rx={Math.min(3, cell.size / 4)}
            fill={cell.filled ? cell.color : "none"}
            stroke={cell.filled ? "none" : cell.color}
            strokeWidth={cell.filled ? 0 : 1}
            opacity={cell.filled ? cell.opacity : cell.opacity * 0.55}
          />
        ))
      ) : (
        <rect
          x={PAD * 3}
          y={PAD * 2}
          width={W - PAD * 6}
          height={H - PAD * 4}
          rx="10"
          fill="none"
          stroke={color}
          strokeOpacity="0.45"
          strokeDasharray="6 6"
        />
      )}
    </svg>
  );
}

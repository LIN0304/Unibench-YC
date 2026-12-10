import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { CSSProperties, KeyboardEvent, PointerEvent } from "react";
import { FrameLine, TargetLock } from "../../cosmic";
import { bayerAt } from "../../cosmic/pixelGrammar";
import { useReducedMotion } from "../../lib/motion";
import type {
  FamilySummary,
  FamilyView,
  LineageGraph,
} from "../../lib/benchmarkGraph";
import {
  ARC_R,
  BEAD_R,
  CENTER,
  HIT,
  VIEW_MIN,
  VIEW_SPAN,
  ringTarget,
  universeTargets,
  universeVisibility,
  type Bead,
  type LabelLayout,
  type RingTarget,
  type UniverseLayout,
} from "../../lib/lineageLayout";
import { DomainBoard } from "./DomainBoard";
import { FamilyDossier } from "./FamilyDossier";
import { Key } from "./Key";
import type { Level } from "./lineageState";
import { OutlineList } from "./OutlineList";
import {
  dateName,
  domainCountWords,
  domainName,
  drawnWords,
  familyName,
  filterWords,
  frames,
  KEYS_WORDS,
  preparingWords,
  universeDeck,
  universeName,
  versionName,
} from "./words";

/*
 * Chapter 01, the Universe (rebuilt SPEC §3.2 item 1): every family a point
 * in its capability domain's sector, every multi-version family's versions
 * a bead chain pointing inward, three levels in one square frame (L0 the
 * Universe, L1 a domain's board, L2 a family's dossier), and below a
 * 700 px container the outline list instead of the graph.
 *
 * Cheap by construction (C-12): the chips, toggles and words come from the
 * summary families.json alone gives, so they are in the first paint with
 * the frame at its final size; the graph is drawn once its layout and its
 * labels have been computed in idle slices, and only then is it focusable
 * (data-graph-ready). Marks never move: filters change opacity only.
 */

export interface UniverseState {
  layout: UniverseLayout;
  labels: LabelLayout;
}
export interface Filters {
  domains: string[];
  singles: boolean;
  onlyVersions: boolean;
}
type Arrival = "waiting" | "playing" | "done";
type Move =
  | "enter-forward"
  | "enter-back"
  | "leave-forward"
  | "leave-back"
  | undefined;

const rad = (deg: number) => (deg * Math.PI) / 180;
/** The sector arc, at the arcs' radius, from its start angle to its end. */
function arcPath(start: number, end: number) {
  const x0 = CENTER + ARC_R * Math.cos(rad(start)),
    y0 = CENTER + ARC_R * Math.sin(rad(start));
  const x1 = CENTER + ARC_R * Math.cos(rad(end)),
    y1 = CENTER + ARC_R * Math.sin(rad(end));
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${ARC_R} ${ARC_R} 0 ${end - start > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}
/** A link between two beads, short of both discs, with an open 8-unit arrowhead. */
function linkPaths(x1: number, y1: number, x2: number, y2: number) {
  const dx = x2 - x1,
    dy = y2 - y1;
  const length = Math.hypot(dx, dy) || 1;
  const ux = dx / length,
    uy = dy / length;
  const gap = BEAD_R + 2;
  const ax = x1 + ux * gap,
    ay = y1 + uy * gap;
  const bx = x2 - ux * gap,
    by = y2 - uy * gap;
  const head = 8,
    wing = 4.5;
  const hx = bx - ux * head,
    hy = by - uy * head;
  return {
    line: `M${ax.toFixed(2)} ${ay.toFixed(2)}L${bx.toFixed(2)} ${by.toFixed(2)}`,
    head: `M${(hx - uy * wing).toFixed(2)} ${(hy + ux * wing).toFixed(2)}L${bx.toFixed(2)} ${by.toFixed(2)}L${(hx + uy * wing).toFixed(2)} ${(hy - ux * wing).toFixed(2)}`,
  };
}
/** A bead's date status. Beads are not on a date axis, so they carry no C-17 data-mark. */
const beadStatus = (bead: Bead) => bead.status;

/* ---- the drawn marks (memoised: hover and focus never re-render them) ----- */

const UniverseMarks = memo(function UniverseMarks({
  layout,
  labels,
  opacity,
  colors,
}: {
  layout: UniverseLayout;
  labels: LabelLayout;
  opacity: Map<string, number>;
  colors: Map<string, string>;
}) {
  // Points arrive in four batches by the Bayer threshold of their 4 px cell.
  const batchOf = (x: number, y: number) =>
    Math.min(
      3,
      Math.floor(
        bayerAt(
          Math.floor((x - VIEW_MIN) / 4),
          Math.floor((y - VIEW_MIN) / 4),
        ) * 4,
      ),
    );
  const beadsByFamily = new Map<string, Bead[]>();
  for (const bead of layout.beads)
    beadsByFamily.set(bead.familyId, [
      ...(beadsByFamily.get(bead.familyId) ?? []),
      bead,
    ]);
  const domainOf = new Map(layout.families.map((f) => [f.id, f.domain]));
  return (
    <>
      <g className="lg-arcs" aria-hidden="true">
        {layout.sectors.map((sector, i) => (
          <path
            key={sector.domain}
            className={`lg-arc${sector.empty ? " is-empty" : ""}`}
            d={arcPath(sector.start, sector.end)}
            data-series={sector.empty ? undefined : sector.domain}
            data-empty={sector.empty ? "" : undefined}
            style={
              {
                stroke: sector.empty ? undefined : sector.color,
                "--d": `${i * 16}ms`,
                "--len": `${Math.ceil(ARC_R * rad(sector.end - sector.start))}`,
              } as CSSProperties
            }
          />
        ))}
      </g>
      <g className="lg-related" aria-hidden="true">
        {layout.related.map((chord) => (
          <path
            key={`${chord.from}>${chord.to}`}
            className="lg-chord"
            d={`M${chord.x1} ${chord.y1}Q${CENTER} ${CENTER} ${chord.x2} ${chord.y2}`}
            style={{
              opacity: Math.min(
                opacity.get(chord.from) ?? 1,
                opacity.get(chord.to) ?? 1,
              ),
            }}
          />
        ))}
      </g>
      <g className="lg-points" aria-hidden="true">
        {layout.families.map((point) => (
          <circle
            key={point.id}
            className="lg-point"
            cx={point.x}
            cy={point.y}
            r={point.r}
            data-family={point.id}
            data-series={point.domain}
            opacity={opacity.get(point.id) ?? 1}
            style={
              {
                fill: colors.get(point.domain),
                "--d": `${240 + batchOf(point.x, point.y) * 90}ms`,
              } as CSSProperties
            }
          />
        ))}
      </g>
      <g className="lg-chains" aria-hidden="true">
        {[...beadsByFamily.entries()].map(([familyId, beads]) => {
          const domain = domainOf.get(familyId) ?? "";
          const ink = colors.get(domain);
          const links = layout.links.filter((l) =>
            beads.some((b) => b.nodeId === l.from),
          );
          return (
            <g
              key={familyId}
              className="lg-chain"
              data-series={domain}
              opacity={opacity.get(familyId) ?? 1}
              style={{ color: ink }}
            >
              {links.map((link, i) => {
                const path = linkPaths(link.x1, link.y1, link.x2, link.y2);
                return (
                  <g
                    key={`${link.from}>${link.to}`}
                    className="lg-link"
                    style={{ "--d": `${600 + i * 60}ms` } as CSSProperties}
                  >
                    <path className="lg-link-line" d={path.line} />
                    <path className="lg-link-head" d={path.head} />
                  </g>
                );
              })}
              {beads.map((bead) => (
                <g key={bead.nodeId} className="lg-bead-group">
                  <circle
                    className={`lg-bead is-${bead.fill}`}
                    cx={bead.x}
                    cy={bead.y}
                    r={BEAD_R}
                    data-status={beadStatus(bead)}
                    data-version={bead.nodeId}
                  />
                  {bead.sourcedOnly && (
                    <circle
                      className="lg-bead-ring"
                      cx={bead.x}
                      cy={bead.y}
                      r={BEAD_R + 3.5}
                      data-status="sourced-only"
                    />
                  )}
                </g>
              ))}
            </g>
          );
        })}
      </g>
      <g
        className="lg-labels"
        aria-hidden="true"
        style={{ fontSize: `${labels.fontSize}px` }}
      >
        {labels.plates.map((plate) => (
          <text
            key={plate.id}
            className="lg-plate"
            x={plate.x}
            y={plate.y}
            transform={
              plate.rotate
                ? `rotate(${plate.rotate} ${plate.x} ${plate.y})`
                : undefined
            }
            style={{ fill: colors.get(plate.id.slice("domain:".length)) }}
          >
            {plate.text}
          </text>
        ))}
        {labels.labels.map((label) => (
          <text
            key={label.id}
            className="lg-label"
            x={label.x}
            y={label.y}
            opacity={opacity.get(label.id) ?? 1}
          >
            {label.text}
          </text>
        ))}
      </g>
    </>
  );
});

interface TargetMeta {
  id: string;
  name: string;
  /** The hit box in view-box units. */
  box: { x: number; y: number; width: number; height: number };
  kind: "domain" | "family";
  /** The sector it sits in (the arrow keys walk the ring by it). */
  group: string;
}

const UniverseTargets = memo(function UniverseTargets({
  targets,
  active,
}: {
  targets: TargetMeta[];
  active: string;
}) {
  return (
    <g className="lg-targets">
      {targets.map((target) => (
        <g
          key={target.id}
          className="lg-target"
          role="button"
          tabIndex={target.id === active ? 0 : -1}
          aria-label={target.name}
          aria-describedby="lg-key"
          data-target={target.id}
        >
          {target.kind === "domain" ? (
            <rect
              className="lg-hit"
              x={target.box.x}
              y={target.box.y}
              width={target.box.width}
              height={target.box.height}
            />
          ) : (
            <circle
              className="lg-hit"
              cx={target.box.x + target.box.width / 2}
              cy={target.box.y + target.box.height / 2}
              r={target.box.width / 2}
            />
          )}
        </g>
      ))}
    </g>
  );
});

/* ---- the chapter ------------------------------------------------------------ */

export const UniverseChapter = memo(function UniverseChapter({
  summary,
  graph,
  universe,
  narrow,
  level,
  onLevel,
  onFrameWidth,
  deepLinked,
  releaseWords,
  onOpenRecord,
  onOpenReview,
  outlineCount,
  onOutlineSettled,
}: {
  summary: FamilySummary;
  graph: LineageGraph | null;
  universe: UniverseState | null;
  /** Null until the view has measured its width. */
  narrow: boolean | null;
  level: Level;
  onLevel: (level: Level) => void;
  onFrameWidth: (px: number) => void;
  /** Opened at a level by the URL: the Universe then arrives at rest. */
  deepLinked: boolean;
  releaseWords: Map<string, string>;
  onOpenRecord: (recordId: string, event?: { preventDefault(): void }) => void;
  onOpenReview: (
    researchRecord: string,
    event?: { preventDefault(): void },
  ) => void;
  outlineCount: number;
  onOutlineSettled: () => void;
}) {
  const reduced = useReducedMotion();
  const [filters, setFilters] = useState<Filters>({
    domains: [],
    singles: true,
    onlyVersions: false,
  });
  const frameRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [frameWidth, setFrameWidth] = useState(0);
  const [arrival, setArrival] = useState<Arrival>("waiting");
  const [active, setActive] = useState("");
  const [hover, setHover] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const [announce, setAnnounce] = useState("");
  const [status, setStatus] = useState("");
  // How each layer moves while a level opens or closes: the Universe, the
  // level coming in, and the level going out (kept 200 ms, inert).
  const [move, setMove] = useState<{
    universe?: Move;
    entering?: Move;
    leaving?: Move;
    origin?: string;
  }>({});
  const [leaving, setLeaving] = useState<Level | null>(null);
  const [chipIndex, setChipIndex] = useState(0);
  const targetsRef = useRef<RingTarget[]>([]);
  const colors = useMemo(
    () => new Map(summary.domains.map((d) => [d.id, d.color])),
    [summary],
  );
  const domainLabel = useMemo(
    () => new Map(summary.domains.map((d) => [d.id, d.label])),
    [summary],
  );
  const chips = useMemo(
    () => summary.domains.filter((d) => d.families > 0),
    [summary],
  );
  const largest = Math.max(...chips.map((d) => d.families), 1);

  // The frame's width: the drawn scale of the view box, and the label bucket.
  // The observer's first report comes after the browser's own layout, so the
  // first paint never waits on a forced one.
  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!frame || narrow !== false) return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (!width) return;
      setFrameWidth(width);
      onFrameWidth(width);
    });
    observer.observe(frame);
    return () => observer.disconnect();
  }, [narrow, onFrameWidth]);

  // The status words: empty at mount, then said while the graph is prepared
  // (a real load), then what to do with it once drawn.
  useEffect(() => {
    if (narrow !== false) return;
    setStatus(
      universe
        ? drawnWords(summary.families)
        : preparingWords(summary.families),
    );
  }, [narrow, universe, summary.families]);

  // The arrival plays once, the first time half the graph is in view after
  // it is drawn; reduced motion, a deep link or a level opened first leave
  // it at rest.
  useEffect(() => {
    if (!universe || arrival !== "waiting") return;
    if (reduced || deepLinked || level.kind !== "universe") {
      setArrival("done");
      return;
    }
    const frame = frameRef.current;
    if (!frame) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.intersectionRatio >= 0.5)) {
          observer.disconnect();
          setArrival("playing");
        }
      },
      { threshold: [0.5] },
    );
    observer.observe(frame);
    return () => observer.disconnect();
  }, [universe, arrival, reduced, deepLinked, level.kind]);
  useEffect(() => {
    if (arrival !== "playing") return;
    const timer = window.setTimeout(() => setArrival("done"), 900);
    return () => window.clearTimeout(timer);
  }, [arrival]);

  // Filters: opacity only, from the summary (no graph needed).
  const opacity = useMemo(() => {
    if (!universe) return new Map<string, number>();
    const ink = universeVisibility(universe.layout, {
      domains: filters.domains,
      showSingles: filters.singles,
      onlyVersions: filters.onlyVersions,
    });
    return new Map(
      [...ink.entries()].map(([id, value]) => [id, value.opacity]),
    );
  }, [universe, filters]);
  const lit = useMemo(() => {
    const picked = new Set(filters.domains);
    return summary.rows.filter(
      (row) =>
        (!picked.size || picked.has(row.domain)) &&
        (filters.singles || row.records > 1) &&
        (!filters.onlyVersions || row.versionCount >= 2),
    ).length;
  }, [summary, filters]);
  const words = filterWords({
    lit,
    total: summary.families,
    domains: filters.domains.map((id) => domainLabel.get(id) ?? id),
    onlyVersions: filters.onlyVersions,
    singles: filters.singles,
  });
  const setFilter = (next: Filters) => {
    setFilters(next);
    setAnnounce(
      filterWords({
        lit: summary.rows.filter(
          (row) =>
            (!next.domains.length || next.domains.includes(row.domain)) &&
            (next.singles || row.records > 1) &&
            (!next.onlyVersions || row.versionCount >= 2),
        ).length,
        total: summary.families,
        domains: next.domains.map((id) => domainLabel.get(id) ?? id),
        onlyVersions: next.onlyVersions,
        singles: next.singles,
      }),
    );
  };

  // Targets: the sectors (their plates), then the focusable families.
  const familyById = useMemo(
    () => new Map((graph?.families ?? []).map((f) => [f.id, f])),
    [graph],
  );
  const targets: TargetMeta[] = useMemo(() => {
    if (!universe || !graph) return [];
    const plates = new Map(universe.labels.plates.map((p) => [p.id, p]));
    const order = universeTargets(universe.layout, universe.labels.plates);
    const domainView = new Map(graph.domains.map((d) => [d.id, d]));
    const point = new Map(universe.layout.families.map((f) => [f.id, f]));
    return order.map((t) => {
      if (t.id.startsWith("domain:")) {
        const id = t.id.slice("domain:".length);
        const plate = plates.get(t.id);
        const d = domainView.get(id)!;
        const w = Math.max(plate?.width ?? HIT, HIT),
          h = Math.max(plate?.height ?? HIT, HIT);
        return {
          id: t.id,
          kind: "domain" as const,
          group: t.group,
          name: domainName(d.label, d.families.length, d.counts.records),
          box: { x: t.x - w / 2, y: t.y - h / 2, width: w, height: h },
        };
      }
      const id = t.id.slice("family:".length);
      const family = familyById.get(id)!;
      const p = point.get(id)!;
      return {
        id: t.id,
        kind: "family" as const,
        group: t.group,
        name: familyName(
          family,
          domainLabel.get(family.domain) ?? family.domain,
          releaseWords.get(id) ?? "",
        ),
        box: { x: p.x - HIT / 2, y: p.y - HIT / 2, width: HIT, height: HIT },
      };
    });
  }, [universe, graph, familyById, domainLabel, releaseWords]);
  const targetById = useMemo(
    () => new Map(targets.map((t) => [t.id, t])),
    [targets],
  );
  const activeId =
    active && targetById.has(active) ? active : (targets[0]?.id ?? "");
  // Key handlers read the targets of the commit on screen.
  useLayoutEffect(() => {
    targetsRef.current = targets.map((t) => ({
      id: t.id,
      x: t.box.x + t.box.width / 2,
      y: t.box.y + t.box.height / 2,
      group: t.group,
      sector: t.kind === "domain",
    }));
  }, [targets]);

  const focusTarget = useCallback((id: string) => {
    const el = svgRef.current?.querySelector<SVGGElement>(
      `[data-target="${CSS.escape(id)}"]`,
    );
    el?.focus();
  }, []);

  const frameOrigin = (id: string) => {
    const t = targetById.get(id);
    if (!t || !frameWidth) return undefined;
    const scale = frameWidth / VIEW_SPAN;
    if (t.kind === "domain") {
      // Zoom toward the sector's centroid, not its plate.
      const sector = universe?.layout.sectors.find(
        (s) => `domain:${s.domain}` === id,
      );
      if (sector) {
        const mid = rad((sector.start + sector.end) / 2);
        return `${((CENTER + 330 * Math.cos(mid) - VIEW_MIN) * scale).toFixed(0)}px ${((CENTER + 330 * Math.sin(mid) - VIEW_MIN) * scale).toFixed(0)}px`;
      }
    }
    return `${((t.box.x + t.box.width / 2 - VIEW_MIN) * scale).toFixed(0)}px ${((t.box.y + t.box.height / 2 - VIEW_MIN) * scale).toFixed(0)}px`;
  };

  // Opening a level: the new level commits now, with focus (its own layout
  // effect moves it); the old one zooms away for 200 ms, inert.
  const go = useCallback(
    (next: Level, origin?: string) => {
      if (arrival !== "done") setArrival("done");
      if (!reduced && next.kind !== level.kind) {
        const depth = { universe: 0, domain: 1, family: 2 };
        const forward = depth[next.kind] > depth[level.kind];
        setMove({
          universe:
            level.kind === "universe"
              ? "leave-forward"
              : next.kind === "universe"
                ? "enter-back"
                : undefined,
          entering:
            next.kind === "universe"
              ? undefined
              : forward
                ? "enter-forward"
                : "enter-back",
          leaving:
            level.kind === "universe"
              ? undefined
              : forward
                ? "leave-forward"
                : "leave-back",
          origin,
        });
        if (level.kind !== "universe") setLeaving(level);
      }
      onLevel(next);
    },
    [arrival, reduced, level, onLevel],
  );
  useEffect(() => {
    if (!move.universe && !move.entering && !leaving) return;
    const timer = window.setTimeout(() => {
      setMove({});
      setLeaving(null);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [move, leaving]);

  const open = (id: string) => {
    if (id.startsWith("domain:"))
      go(
        { kind: "domain", domain: id.slice("domain:".length) },
        frameOrigin(id),
      );
    else
      go(
        { kind: "family", family: id.slice("family:".length) },
        frameOrigin(id),
      );
  };

  // Back to the Universe: focus the sector the board was opened from, once
  // per return (a later re-render never takes focus back).
  const returned = useRef<Level | null>(null);
  useLayoutEffect(() => {
    if (level.kind !== "universe" || !level.focus || returned.current === level)
      return;
    if (!targetById.has(level.focus)) return;
    returned.current = level;
    setActive(level.focus);
    focusTarget(level.focus);
  }, [level, targetById, focusTarget]);

  // Announce each level as it opens (the region is empty at mount).
  const lastLevel = useRef(level);
  useEffect(() => {
    if (lastLevel.current === level) return;
    lastLevel.current = level;
    if (level.kind === "universe")
      setAnnounce(universeName(summary.domains.length, summary.families));
    else if (level.kind === "domain") {
      const d = summary.domains.find((x) => x.id === level.domain);
      if (d)
        setAnnounce(`${d.label}: ${domainCountWords(d.families, d.records)}`);
    } else {
      const row = summary.rows.find((r) => r.id === level.family);
      if (row) setAnnounce(`${row.family}: family dossier`);
    }
  }, [level, summary]);

  const onSvgKey = (event: KeyboardEvent<SVGSVGElement>) => {
    const id = (event.target as Element)
      .closest("[data-target]")
      ?.getAttribute("data-target");
    if (!id) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      open(id);
      return;
    }
    const next = ringTarget(event.key, id, targetsRef.current);
    if (next === undefined) return;
    event.preventDefault();
    if (!next) return;
    setActive(next.id);
    focusTarget(next.id);
  };
  const targetOf = (event: { target: EventTarget }) =>
    (event.target as Element)
      .closest?.("[data-target]")
      ?.getAttribute("data-target") ?? null;

  const onFrameKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Escape") return;
    if (level.kind === "family") {
      event.preventDefault();
      const family = familyById.get(level.family);
      const domain =
        family?.domain ??
        summary.rows.find((r) => r.id === level.family)?.domain;
      if (domain) go({ kind: "domain", domain, focus: level.family });
    } else if (level.kind === "domain") {
      event.preventDefault();
      go({ kind: "universe", focus: `domain:${level.domain}` });
    }
  };

  // The reticle and the tip follow the hovered target, else the focused one.
  const shown = hover ?? focused;
  const shownTarget = shown ? targetById.get(shown) : undefined;
  const scale = frameWidth / VIEW_SPAN;
  const lockBox =
    shownTarget && frameWidth && level.kind === "universe"
      ? {
          x: (shownTarget.box.x - VIEW_MIN) * scale,
          y: (shownTarget.box.y - VIEW_MIN) * scale,
          width: shownTarget.box.width * scale,
          height: shownTarget.box.height * scale,
        }
      : null;

  const onChipKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const keys: Record<string, number> = {
      ArrowRight: 1,
      ArrowDown: 1,
      ArrowLeft: -1,
      ArrowUp: -1,
    };
    let next = chipIndex;
    if (event.key in keys)
      next = (chipIndex + keys[event.key] + chips.length) % chips.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = chips.length - 1;
    else return;
    event.preventDefault();
    setChipIndex(next);
    event.currentTarget
      .querySelectorAll<HTMLButtonElement>("button")
      [next]?.focus();
  };

  const emptyDomains = summary.domains
    .filter((d) => !d.families)
    .map((d) => d.id);
  const deck = universeDeck({
    families: summary.families,
    records: summary.records,
    domains: summary.domains.filter((d) => d.id !== "unresolved").length,
    emptyDomains: emptyDomains.map((id) => shortName(id)),
    unplaced: summary.domains.find((d) => d.id === "unresolved")?.families ?? 0,
  });
  const graphReady = !!universe && !!graph;
  const boardLevel =
    level.kind === "domain"
      ? level
      : leaving?.kind === "domain"
        ? leaving
        : null;
  const dossierLevel =
    level.kind === "family"
      ? level
      : leaving?.kind === "family"
        ? leaving
        : null;

  return (
    <section
      className="lg-chapter lg-chapter-universe"
      id="lg-ch-universe"
      aria-labelledby="lg-universe-title"
    >
      <header className="lg-chapter-head">
        <FrameLine
          className="lg-frame-long"
          label={frames.universe(summary.families, summary.records)}
        />
        <FrameLine
          className="lg-frame-short"
          label={frames.universeShort(summary.families)}
        />
        <h2
          id="lg-universe-title"
          className="cs-display cs-h2"
          data-cs-heading=""
        >
          Universe
        </h2>
        <p className="lg-deck">{deck}</p>
      </header>
      <p className="cs-sr" aria-live="polite">
        {announce}
      </p>
      {narrow === true && level.kind !== "family" && (
        <OutlineList
          summary={summary}
          count={outlineCount}
          focus={
            level.kind === "domain"
              ? { domain: level.domain, family: level.focus }
              : level.focus?.startsWith("domain:")
                ? { domain: level.focus.slice("domain:".length) }
                : undefined
          }
          onOpenFamily={(id) => onLevel({ kind: "family", family: id })}
          onSettled={onOutlineSettled}
        />
      )}
      {narrow === true && level.kind === "family" && (
        <div className="lg-frame lg-frame-narrow" onKeyDown={onFrameKey}>
          {graph && familyById.get(level.family) ? (
            <FamilyDossier
              graph={graph}
              family={familyById.get(level.family)!}
              domainLabel={domainLabel}
              colors={colors}
              releaseWords={releaseWords.get(level.family) ?? ""}
              onBack={(next) => onLevel(next)}
              onOpenRecord={onOpenRecord}
              onOpenReview={onOpenReview}
              narrow
            />
          ) : (
            <p className="lg-graph-status" role="status">
              Preparing the dossier
            </p>
          )}
        </div>
      )}
      {narrow !== true && (
        <div className="lg-universe-body">
          <div className="lg-controls">
            <div
              className="lg-chips"
              role="toolbar"
              aria-label="Capability domains: each lights its families; the others dim"
              onKeyDown={onChipKey}
            >
              {chips.map((d, i) => {
                const pressed = filters.domains.includes(d.id);
                return (
                  <button
                    key={d.id}
                    type="button"
                    className="lg-chip"
                    aria-pressed={pressed}
                    tabIndex={i === chipIndex ? 0 : -1}
                    onFocus={() => setChipIndex(i)}
                    onClick={() =>
                      setFilter({
                        ...filters,
                        domains: pressed
                          ? filters.domains.filter((x) => x !== d.id)
                          : [...filters.domains, d.id],
                      })
                    }
                    style={
                      {
                        "--ink": d.color,
                        "--share": d.families / largest,
                      } as CSSProperties
                    }
                  >
                    <span className="lg-chip-name">
                      <i
                        className="lg-chip-ink"
                        data-series={d.id}
                        aria-hidden="true"
                      />
                      {d.label}
                    </span>
                    <span className="lg-chip-bar" aria-hidden="true">
                      <i data-series={d.id} />
                    </span>
                    <span className="lg-chip-words">
                      {domainCountWords(d.families, d.records)}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="lg-toggles">
              <button
                type="button"
                className="lg-toggle"
                aria-pressed={filters.singles}
                onClick={() =>
                  setFilter({ ...filters, singles: !filters.singles })
                }
              >
                Show single-record families
              </button>
              <button
                type="button"
                className="lg-toggle"
                aria-pressed={filters.onlyVersions}
                onClick={() =>
                  setFilter({ ...filters, onlyVersions: !filters.onlyVersions })
                }
              >
                Only families with versions
              </button>
            </div>
            <p className="lg-filter-words">{words}</p>
          </div>
          <div
            className="lg-frame"
            ref={frameRef}
            data-level={level.kind}
            onKeyDown={onFrameKey}
          >
            <div
              className="lg-level lg-level-universe"
              hidden={
                level.kind !== "universe" && move.universe !== "leave-forward"
              }
              inert={level.kind !== "universe" || undefined}
              data-move={move.universe}
              style={
                { "--lg-origin": move.origin ?? "50% 50%" } as CSSProperties
              }
            >
              {graphReady && (
                <svg
                  ref={svgRef}
                  className="lg-universe-svg"
                  viewBox={`${VIEW_MIN} ${VIEW_MIN} ${VIEW_SPAN} ${VIEW_SPAN}`}
                  role="group"
                  aria-label={universeName(
                    graph.domains.length,
                    graph.families.length,
                  )}
                  data-graph-ready=""
                  data-arrival={arrival}
                  onKeyDown={onSvgKey}
                  onClick={(event) => {
                    const id = targetOf(event);
                    if (id) open(id);
                  }}
                  onPointerOver={(event: PointerEvent<SVGSVGElement>) =>
                    setHover(targetOf(event))
                  }
                  onPointerLeave={() => setHover(null)}
                  onFocus={(event) => {
                    const id = targetOf(event);
                    if (!id) return;
                    setFocused(id);
                    setActive(id);
                    if (arrival !== "done") setArrival("done");
                  }}
                  onBlur={() => setFocused(null)}
                >
                  <UniverseMarks
                    layout={universe.layout}
                    labels={universe.labels}
                    opacity={opacity}
                    colors={colors}
                  />
                  <UniverseTargets targets={targets} active={activeId} />
                </svg>
              )}
              <p
                className={`lg-graph-status${graphReady ? " is-drawn" : ""}`}
                role="status"
              >
                {!graphReady && status && (
                  <span className="cs-spinner" aria-hidden="true" />
                )}
                {status}
              </p>
              {lockBox && <TargetLock box={lockBox} />}
              {shownTarget && lockBox && (
                <UniverseTip
                  target={shownTarget}
                  family={familyById.get(shownTarget.id.slice(7))}
                  box={lockBox}
                  frame={frameWidth}
                  releaseWords={releaseWords}
                />
              )}
            </div>
            {boardLevel && graph && (
              <DomainBoard
                key={`board:${boardLevel.domain}`}
                graph={graph}
                domain={boardLevel.domain}
                focus={boardLevel.focus}
                colors={colors}
                domainLabel={domainLabel}
                leaving={level.kind !== "domain"}
                move={level.kind === "domain" ? move.entering : move.leaving}
                origin={move.origin}
                onOpenFamily={(id, origin) =>
                  go({ kind: "family", family: id }, origin)
                }
                onBack={() =>
                  go({ kind: "universe", focus: `domain:${boardLevel.domain}` })
                }
              />
            )}
            {dossierLevel && graph && familyById.get(dossierLevel.family) && (
              <FamilyDossier
                key={`dossier:${dossierLevel.family}`}
                graph={graph}
                family={familyById.get(dossierLevel.family)!}
                domainLabel={domainLabel}
                colors={colors}
                releaseWords={releaseWords.get(dossierLevel.family) ?? ""}
                leaving={level.kind !== "family"}
                move={level.kind === "family" ? move.entering : move.leaving}
                origin={move.origin}
                onBack={(next) => go(next)}
                onOpenRecord={onOpenRecord}
                onOpenReview={onOpenReview}
              />
            )}
            {dossierLevel && !graph && (
              <p className="lg-graph-status" role="status">
                Preparing the dossier
              </p>
            )}
          </div>
          {/* At L2 the dossier carries its own key, with only the lines it draws. */}
          {level.kind !== "family" && (
            <Key id="lg-key" level={level.kind} keys={KEYS_WORDS[level.kind]} />
          )}
        </div>
      )}
    </section>
  );
});

/** Ontology short names for the deck ("Efficiency and robotics hold no family yet"). */
const SHORT: Record<string, string> = {
  efficiency: "Efficiency",
  robotics: "Robotics",
};
const shortName = (id: string) => SHORT[id] ?? id;

/** The tip on the hovered or focused target: every fact the mark encodes, in words. */
function UniverseTip({
  target,
  family,
  box,
  frame,
  releaseWords,
}: {
  target: TargetMeta;
  family: FamilyView | undefined;
  box: { x: number; y: number; width: number; height: number };
  frame: number;
  releaseWords: Map<string, string>;
}) {
  const below = box.y + box.height / 2 < frame / 2;
  const left = Math.min(
    Math.max(box.x + box.width / 2 - 150, 4),
    Math.max(frame - 304, 4),
  );
  const style: CSSProperties = below
    ? { left, top: box.y + box.height + 8 }
    : { left, bottom: frame - box.y + 8 };
  return (
    <div className="cs-tip lg-tip" aria-hidden="true" style={style}>
      {target.kind === "domain" || !family ? (
        <p>{target.name}. Enter opens its board.</p>
      ) : (
        <>
          <p className="lg-tip-title">{family.label}</p>
          <p>
            {family.records.length === 1
              ? "1 catalog record"
              : `${family.records.length} catalog records`}
          </p>
          {family.versions.length > 0 && (
            <ul>
              {family.versions.map((v) => (
                <li key={v.id}>{versionName(v)}</li>
              ))}
            </ul>
          )}
          <p>
            {family.released?.date
              ? `Release date: ${dateName(family.released)}`
              : releaseWords.get(family.id)}
          </p>
          <p>Enter opens its dossier.</p>
        </>
      )}
    </div>
  );
}

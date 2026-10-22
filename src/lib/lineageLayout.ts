/*
 * Where the Benchmark graph draws everything (SPEC §4.3): pure, deterministic
 * functions with no force simulation and no dependency.
 *
 *  - L0 Universe: one sector per domain around a 1000 × 1000 view box; each
 *    family a node inside its sector; multi-version families as bead chains.
 *  - L1 Domain: a lineage board, one row per family.
 *  - L2 Family: a layered diagram of versions, tracks and ports.
 *
 * The layout runs once for the full node set. Filters and toggles change ink
 * and opacity only (`universeVisibility`), never a position, so a reader's
 * eye never has to find a node again after a filter (D-7).
 */
import type { FamilyView, LineageGraph } from "./benchmarkGraph";

export const VIEW = 1000;
export const CENTER = VIEW / 2;
const GAP_DEG = 2;
const EMPTY_DEG = 6;
const PAD_DEG = 1.2;
const R_MIN = 170;
const R_MAX = 490;
const ARC_R = 505;
const GOLDEN = 0.6180339887;
/** The narrowest graph the page draws; below it chapter 01 is a list (§4.3). */
export const MIN_GRAPH_PX = 700;
/**
 * The smallest hit target in view-box units: 24 px at the narrowest graph,
 * where the 1000-unit view box is 700 px wide (24 × 1000 / 700 ≈ 34.3), so
 * a focusable node keeps a 24 px target at every width the graph is drawn.
 */
export const HIT = Math.ceil((24 * VIEW) / MIN_GRAPH_PX);
const BEAD_STEP = 11;
const RELAX_STEPS = 40;

const rad = (deg: number) => (deg * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;
const frac = (x: number) => x - Math.floor(x);
const round = (x: number) => Math.round(x * 100) / 100;
/**
 * Code-unit order for tie-breaks. `localeCompare` builds a collator per call,
 * which made the first L0 layout a 170 ms task in Chromium; the order only
 * has to be stable, not linguistic.
 */
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export interface Sector {
  domain: string;
  label: string;
  color: string;
  /** Degrees, clockwise from 3 o'clock; the first sector starts at −90°. */
  start: number;
  end: number;
  families: number;
  records: number;
  empty: boolean;
  /** Where the domain's arc label plate sits, outside the arc. */
  label_x: number;
  label_y: number;
}
export interface FamilyPoint {
  id: string;
  domain: string;
  x: number;
  y: number;
  r: number;
  angle: number;
  radius: number;
  members: number;
  versions: number;
  /** Focusable at L0: multi-member families; singletons are aria-hidden dots. */
  focusable: boolean;
  /** L0 labels only multi-version families and the 12 largest per sector. */
  labelled: boolean;
}
export interface Bead {
  familyId: string;
  versionId: string;
  nodeId: string;
  x: number;
  y: number;
  /** "filled" when confirmed-dated, "hollow" otherwise, "dashed" when sourced-only. */
  fill: "filled" | "hollow" | "dashed";
}
export interface UniverseLayout {
  view: number;
  sectors: Sector[];
  families: FamilyPoint[];
  beads: Bead[];
  links: { from: string; to: string }[];
  arcRadius: number;
}

/**
 * Sector widths ∝ max(families, 4), a 2° gap after each, and a 6° sector for
 * a domain with no primary families ("No primary records").
 */
export function sectorsOf(graph: LineageGraph): Sector[] {
  const domains = graph.domains;
  const empty = domains.filter((d) => d.families.length === 0).length;
  const weights = domains.map((d) => (d.families.length ? Math.max(d.families.length, 4) : 0));
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  const free = 360 - GAP_DEG * domains.length - EMPTY_DEG * empty;
  let cursor = -90;
  return domains.map((domain, index) => {
    const width = domain.families.length ? (free * weights[index]) / total : EMPTY_DEG;
    const start = cursor;
    const end = cursor + width;
    cursor = end + GAP_DEG;
    const middle = rad((start + end) / 2);
    return {
      domain: domain.id,
      label: domain.label,
      color: domain.color,
      start: round(start),
      end: round(end),
      families: domain.families.length,
      records: domain.counts.records,
      empty: domain.families.length === 0,
      label_x: round(CENTER + (ARC_R + 26) * Math.cos(middle)),
      label_y: round(CENTER + (ARC_R + 26) * Math.sin(middle)),
    };
  });
}

/** Families in a sector: most versions, then most members, then by name. */
export function sectorOrder(families: FamilyView[]): FamilyView[] {
  return [...families].sort(
    (a, b) =>
      b.versions.length - a.versions.length ||
      b.records.length - a.records.length ||
      byText(a.label, b.label) ||
      byText(a.id, b.id),
  );
}

export const nodeRadius = (members: number) => 3 + 2.2 * Math.sqrt(Math.max(members, 1));

const universeCache = new WeakMap<LineageGraph, UniverseLayout>();

/**
 * The deterministic L0 layout of every family and version bead, computed
 * once per graph: re-renders, filters and zooms reuse it. Treat the result
 * as read-only.
 */
export function layoutUniverse(graph: LineageGraph): UniverseLayout {
  const cached = universeCache.get(graph);
  if (cached) return cached;
  const layout = computeUniverse(graph);
  universeCache.set(graph, layout);
  return layout;
}

function computeUniverse(graph: LineageGraph): UniverseLayout {
  const sectors = sectorsOf(graph);
  const byId = new Map(graph.families.map((f) => [f.id, f]));
  const points: FamilyPoint[] = [];
  for (const sector of sectors) {
    const families = sectorOrder(
      graph.domains.find((d) => d.id === sector.domain)!.families.map((id) => byId.get(id)!),
    );
    const n = families.length;
    const width = sector.end - sector.start;
    const usable = Math.max(width - 2 * PAD_DEG, 0);
    const largest = new Set(
      [...families].sort((a, b) => b.records.length - a.records.length || byText(a.id, b.id)).slice(0, 12).map((f) => f.id),
    );
    families.forEach((family, i) => {
      const radius = 180 + 300 * Math.sqrt((i + 0.5) / n);
      const angle = sector.start + PAD_DEG + frac(i * GOLDEN) * usable;
      const members = family.records.length;
      points.push({
        id: family.id,
        domain: sector.domain,
        x: CENTER + radius * Math.cos(rad(angle)),
        y: CENTER + radius * Math.sin(rad(angle)),
        r: nodeRadius(members),
        angle,
        radius,
        members,
        versions: family.versions.length,
        focusable: members > 1,
        labelled: family.versions.length >= 2 || largest.has(family.id),
      });
    });
  }
  relax(points, sectors);

  const beads: Bead[] = [];
  const links: { from: string; to: string }[] = [];
  for (const point of points) {
    const family = byId.get(point.id)!;
    if (family.versions.length < 2) continue;
    // Beads along the tangent, 11 units apart, centred on the family.
    const tx = -Math.sin(rad(point.angle));
    const ty = Math.cos(rad(point.angle));
    const n = family.versions.length;
    family.versions.forEach((version, i) => {
      const offset = (i - (n - 1) / 2) * BEAD_STEP;
      beads.push({
        familyId: family.id,
        versionId: version.id,
        nodeId: version.nodeId,
        x: round(point.x + tx * offset),
        y: round(point.y + ty * offset),
        fill: version.sourcedOnly
          ? "dashed"
          : version.released?.check === "confirmed"
            ? "filled"
            : "hollow",
      });
    });
    if (family.ordered)
      for (let i = 1; i < family.versions.length; i += 1)
        links.push({ from: family.versions[i - 1].nodeId, to: family.versions[i].nodeId });
  }
  for (const point of points) {
    point.x = round(point.x);
    point.y = round(point.y);
    point.angle = round(point.angle);
    point.radius = round(point.radius);
    point.r = round(point.r);
  }
  return { view: VIEW, sectors, families: points, beads, links, arcRadius: ARC_R };
}

/** The distance two family nodes must keep: their discs, or two hit targets. */
function spacing(a: FamilyPoint, b: FamilyPoint) {
  const reach = (p: FamilyPoint) => (p.focusable ? Math.max(p.r, HIT / 2) : p.r);
  return reach(a) + reach(b) + 2;
}

/**
 * 40 rounds of pairwise push-apart inside each sector band, then a clamp to
 * the sector (kept clear of its edges by the node's own reach) and to the
 * radius band. Pairs are visited in a fixed order: no randomness.
 */
function relax(points: FamilyPoint[], sectors: Sector[]) {
  const bySector = new Map<string, FamilyPoint[]>();
  for (const point of points) bySector.set(point.domain, [...(bySector.get(point.domain) ?? []), point]);
  const sectorOf = new Map(sectors.map((s) => [s.domain, s]));
  for (let step = 0; step < RELAX_STEPS; step += 1) {
    for (const [domain, group] of bySector) {
      for (let i = 0; i < group.length; i += 1)
        for (let j = i + 1; j < group.length; j += 1) {
          const a = group[i],
            b = group[j];
          let dx = b.x - a.x,
            dy = b.y - a.y;
          const want = spacing(a, b);
          // Squared distances first: most pairs are already far apart, and
          // Math.hypot is slow on a cold start.
          const squared = dx * dx + dy * dy;
          if (squared >= want * want) continue;
          let distance = Math.sqrt(squared);
          if (distance < 1e-6) {
            // Coincident: separate along the radius, deterministically.
            dx = Math.cos(rad(a.angle));
            dy = Math.sin(rad(a.angle));
            distance = 1;
          }
          const push = (want - distance) / 2;
          const ux = dx / distance,
            uy = dy / distance;
          a.x -= ux * push;
          a.y -= uy * push;
          b.x += ux * push;
          b.y += uy * push;
        }
      for (const point of group) clamp(point, sectorOf.get(domain)!);
    }
  }
}

function clamp(point: FamilyPoint, sector: Sector) {
  const dx = point.x - CENTER,
    dy = point.y - CENTER;
  let radius = Math.min(Math.max(Math.sqrt(dx * dx + dy * dy), R_MIN), R_MAX);
  let angle = deg(Math.atan2(dy, dx));
  // atan2 gives −180..180; sectors run from −90 to 270.
  while (angle < sector.start - 180) angle += 360;
  while (angle > sector.start + 180) angle -= 360;
  const reach = (point.focusable ? Math.max(point.r, HIT / 2) : point.r) + GAP_DEG;
  const margin = deg(reach / radius);
  const low = sector.start + Math.min(margin, (sector.end - sector.start) / 2);
  const high = sector.end - Math.min(margin, (sector.end - sector.start) / 2);
  angle = Math.min(Math.max(angle, low), high);
  radius = Math.min(Math.max(radius, R_MIN), R_MAX);
  point.angle = angle;
  point.radius = radius;
  point.x = CENTER + radius * Math.cos(rad(angle));
  point.y = CENTER + radius * Math.sin(rad(angle));
}

/** A stable digest of a layout, for the determinism test and caching. */
export function layoutDigest(layout: UniverseLayout): string {
  const text = JSON.stringify([
    layout.sectors.map((s) => [s.domain, s.start, s.end]),
    layout.families.map((f) => [f.id, f.x, f.y]),
    layout.beads.map((b) => [b.nodeId, b.x, b.y, b.fill]),
  ]);
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/* ---- filters change ink, never positions ---------------------------------- */

export interface UniverseFilters {
  /** Domains the reader picked; the rest dim. Empty = all. */
  domains?: string[];
  showSingles?: boolean;
  showTracks?: boolean;
  showImplementations?: boolean;
  /** A family to lock on: it and its links stay at full strength. */
  focus?: string | null;
}
export interface Ink {
  visible: boolean;
  /** 1 full strength, 0.35 dimmed (the §4.5 dim level). */
  opacity: number;
}

export function universeVisibility(
  layout: UniverseLayout,
  filters: UniverseFilters = {},
): Map<string, Ink> {
  const ink = new Map<string, Ink>();
  const domains = filters.domains?.length ? new Set(filters.domains) : null;
  for (const family of layout.families) {
    const visible = filters.showSingles !== false || family.members > 1;
    const lit =
      (!domains || domains.has(family.domain)) && (!filters.focus || filters.focus === family.id);
    ink.set(family.id, { visible, opacity: lit ? 1 : 0.35 });
  }
  for (const bead of layout.beads) {
    const parent = ink.get(bead.familyId)!;
    ink.set(bead.nodeId, parent);
  }
  return ink;
}

/* ---- L1: the domain board ------------------------------------------------- */

export const BOARD = { labelWidth: 200, slot: 64, rowHeight: 40, satellite: 16, countsWidth: 140, top: 8 };

export interface BoardRow {
  familyId: string;
  label: string;
  y: number;
  height: number;
  chain: { versionId: string; nodeId: string; x: number; y: number }[];
  satellites: { label: string; records: string[]; kind: "track" | "implementation"; x: number; y: number }[];
  countsX: number;
  /** Members whose primary domain differs: a ghost square in that domain's ink. */
  crossDomain: { recordId: string; domain: string }[];
}
export interface BoardLayout {
  domain: string;
  width: number;
  height: number;
  rows: BoardRow[];
}

/** One row per family: multi-version first, then by member count. */
export function layoutDomainBoard(
  graph: LineageGraph,
  domainId: string,
  recordDomain: (recordId: string) => string = () => domainId,
): BoardLayout {
  const families = graph.families
    .filter((f) => f.domain === domainId)
    .sort(
      (a, b) =>
        Number(b.versions.length >= 2) - Number(a.versions.length >= 2) ||
        b.records.length - a.records.length ||
        byText(a.label, b.label),
    );
  let y = BOARD.top;
  let widest = 0;
  const rows: BoardRow[] = families.map((family) => {
    const satellitesBelow = family.tracks.length + family.implementations.length > 0;
    const height = Math.max(BOARD.rowHeight, satellitesBelow ? BOARD.rowHeight + BOARD.satellite : BOARD.rowHeight);
    const middle = y + BOARD.rowHeight / 2;
    const chain = family.versions.map((version, i) => ({
      versionId: version.id,
      nodeId: version.nodeId,
      x: BOARD.labelWidth + 20 + i * BOARD.slot,
      y: middle,
    }));
    const column = (version: string | null | undefined) => {
      const i = family.versions.findIndex((v) => v.id === version);
      return BOARD.labelWidth + 20 + Math.max(i, 0) * BOARD.slot;
    };
    const satellites: BoardRow["satellites"] = [];
    const perColumn = new Map<number, number>();
    const place = (label: string, records: string[], kind: "track" | "implementation", version: string | null | undefined) => {
      const x = column(version);
      const k = perColumn.get(x) ?? 0;
      perColumn.set(x, k + 1);
      satellites.push({ label, records, kind, x: x + k * 12, y: middle + BOARD.satellite });
    };
    for (const track of family.tracks) place(track.label, track.records, "track", track.version);
    for (const impl of family.implementations) place(impl.label, impl.records, "implementation", impl.version);
    const countsX = BOARD.labelWidth + 40 + Math.max(family.versions.length, 1) * BOARD.slot;
    widest = Math.max(widest, countsX + BOARD.countsWidth, ...satellites.map((s) => s.x + 12));
    const row = {
      familyId: family.id,
      label: family.label,
      y,
      height,
      chain,
      satellites,
      countsX,
      crossDomain: family.records
        .filter((id) => recordDomain(id) !== domainId)
        .map((id) => ({ recordId: id, domain: recordDomain(id) })),
    };
    y += height;
    return row;
  });
  return { domain: domainId, width: Math.max(widest, 600), height: y + BOARD.top, rows };
}

/* ---- L2: the family's layered lineage ------------------------------------- */

export type RelationStroke = "solid-arrow" | "dashed-4-3" | "double" | "dotted-1-3" | "dashed-2-4" | "dash-dot";
export const RELATION_STROKE: Record<string, RelationStroke> = {
  precedes: "solid-arrow",
  "track-of": "dashed-4-3",
  "subset-of": "double",
  implements: "dotted-1-3",
  related: "dashed-2-4",
  "derived-from": "dash-dot",
};

export interface FamilyLayoutNode {
  id: string;
  label: string;
  row: 0 | 1 | 2 | 3;
  kind: "version" | "track" | "implementation" | "related" | "formerly";
  x: number;
  y: number;
  records: string[];
}
export interface FamilyLayout {
  width: number;
  height: number;
  nodes: FamilyLayoutNode[];
  links: { from: string; to: string; relation: string; stroke: RelationStroke }[];
}

const L2 = { left: 40, slot: 150, row: 96, side: 200 };

/** Row 0 versions in order, row 1 tracks and subsets, row 2 ports, side column related. */
export function layoutFamily(family: FamilyView): FamilyLayout {
  const nodes: FamilyLayoutNode[] = [];
  const links: FamilyLayout["links"] = [];
  const versionX = new Map<string, number>();
  family.versions.forEach((version, i) => {
    const x = L2.left + i * L2.slot;
    versionX.set(version.id, x);
    nodes.push({ id: version.nodeId, label: version.label, row: 0, kind: "version", x, y: L2.row / 2, records: version.records });
    if (family.ordered && i > 0)
      links.push({ from: family.versions[i - 1].nodeId, to: version.nodeId, relation: "precedes", stroke: RELATION_STROKE.precedes });
    if (version.formerly) {
      const id = `formerly:${family.id}@${version.id}`;
      nodes.push({ id, label: `formerly ${version.formerly}`, row: 3, kind: "formerly", x: 0, y: 0, records: [] });
      links.push({ from: version.nodeId, to: id, relation: "derived-from", stroke: RELATION_STROKE["derived-from"] });
    }
  });
  const columnFor = (version: string | null | undefined, k: number) =>
    version && versionX.has(version) ? (versionX.get(version) as number) + (k % 2) * 40 : L2.left + k * L2.slot * 0.6;
  family.tracks.forEach((track, k) => {
    const id = `track:${family.id}:${track.id}`;
    nodes.push({ id, label: track.label, row: 1, kind: "track", x: columnFor(track.version, k), y: L2.row * 1.5, records: track.records });
    const relation = track.relation === "subset-of" ? "subset-of" : "track-of";
    if (track.version && versionX.has(track.version))
      links.push({ from: id, to: `version:${family.id}@${track.version}`, relation, stroke: RELATION_STROKE[relation] });
  });
  family.implementations.forEach((impl, k) => {
    const id = `impl:${family.id}:${impl.records.join("+")}`;
    nodes.push({ id, label: impl.label, row: 2, kind: "implementation", x: columnFor(impl.version, k), y: L2.row * 2.5, records: impl.records });
    if (impl.version && versionX.has(impl.version))
      links.push({ from: id, to: `version:${family.id}@${impl.version}`, relation: "implements", stroke: RELATION_STROKE.implements });
  });
  const width = Math.max(
    600,
    ...nodes.filter((n) => n.row < 3).map((n) => n.x + L2.slot),
  );
  // Side column: related families and former names, stacked on the right.
  let sideY = L2.row / 2;
  for (const node of nodes.filter((n) => n.row === 3)) {
    node.x = width + 20;
    node.y = sideY;
    sideY += 40;
  }
  for (const related of family.related) {
    const id = `family:${related.family}`;
    nodes.push({ id, label: related.family, row: 3, kind: "related", x: width + 20, y: sideY, records: [] });
    links.push({ from: family.nodeId, to: id, relation: "related", stroke: RELATION_STROKE.related });
    sideY += 40;
  }
  return { width: width + L2.side, height: Math.max(L2.row * 3, sideY + 20), nodes, links };
}

/* ---- keyboard ------------------------------------------------------------- */

export interface Target {
  id: string;
  x: number;
  y: number;
}

/**
 * Arrow keys move by position, Home and End by order (as in CapabilityMap):
 * the nearest target in the pressed direction, ties broken by id.
 */
export function nextTarget(key: string, id: string, targets: Target[]): Target | null | undefined {
  const current = targets.find((target) => target.id === id);
  if (!current) return undefined;
  if (key === "Home") return targets[0];
  if (key === "End") return targets[targets.length - 1];
  if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(key)) return undefined;
  const horizontal = key === "ArrowLeft" || key === "ArrowRight";
  const sign = key === "ArrowLeft" || key === "ArrowUp" ? -1 : 1;
  return (
    targets
      .filter(
        (target) =>
          target.id !== id &&
          (horizontal ? target.x - current.x : target.y - current.y) * sign > 0.01,
      )
      .map((target) => ({
        target,
        distance:
          Math.hypot(target.x - current.x, target.y - current.y) +
          Math.abs(horizontal ? target.y - current.y : target.x - current.x) * 0.6,
      }))
      .sort((a, b) => a.distance - b.distance || byText(a.target.id, b.target.id))[0]?.target ?? null
  );
}

/** The L0 focus order: domain sectors, then focusable families, clockwise. */
export function universeTargets(layout: UniverseLayout): Target[] {
  const sectors = layout.sectors
    .filter((s) => !s.empty)
    .map((s) => ({ id: `domain:${s.domain}`, x: s.label_x, y: s.label_y }));
  const families = layout.families
    .filter((f) => f.focusable)
    .sort((a, b) => a.angle - b.angle || a.radius - b.radius)
    .map((f) => ({ id: `family:${f.id}`, x: f.x, y: f.y }));
  return [...sectors, ...families];
}

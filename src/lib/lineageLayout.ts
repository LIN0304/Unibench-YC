/*
 * Where the Benchmark graph draws everything (SPEC §4.3; rebuilt SPEC §3.2):
 * pure, deterministic functions with no force simulation and no dependency.
 *
 *  - L0 Universe: one sector per domain around a 1000 × 1000 placement
 *    square, drawn in a −120 … 1,120 view box so the sector arcs and their
 *    label plates fit; each family a node inside its sector; each
 *    multi-version family's versions as a bead chain pointing inward, along
 *    the radius toward the empty centre.
 *  - L1 Domain: a lineage board, one row per family.
 *  - L2 Family: a layered diagram of versions, tracks and ports.
 *
 * The L0 layout runs once for the full node set, in one step per sector
 * plus a final step for the chains, so the view can spread it over idle
 * slices (`universeBuild`); `layoutUniverse` runs the same steps at once.
 * Filters and toggles change opacity only (`universeVisibility`), never a
 * position, so a reader's eye never has to find a node again after a
 * filter (D-7). Labels are placed greedily at the drawn size, per width
 * bucket, and a label that would touch another label or a mark is not
 * drawn: the family's name stays in its tip and accessible name.
 */
import type { FamilyView, GraphEdge, LineageGraph } from "./benchmarkGraph";

/** The placement square families are laid out in (0 … 1000). */
export const VIEW = 1000;
export const CENTER = VIEW / 2;
/** The drawn view box: −120 … 1,120 on both axes (the arcs and plates fit). */
export const VIEW_MIN = -120;
export const VIEW_SPAN = 1240;
const VIEW_MAX = VIEW_MIN + VIEW_SPAN;
const GAP_DEG = 2;
const EMPTY_DEG = 6;
const PAD_DEG = 1.2;
const R_MIN = 170;
const R_MAX = 490;
/** The sector arcs' radius; their label plates sit outside it. */
export const ARC_R = 505;
const PLATE_R = ARC_R + 26;
const GOLDEN = 0.6180339887;
/** The narrowest graph the page draws; below it chapter 01 is a list (§4.3). */
export const MIN_GRAPH_PX = 700;
/**
 * The smallest hit target in view-box units: 24 px at the narrowest graph,
 * where the 1,240-unit view box is 700 px wide (24 × 1240 / 700 ≈ 42.5),
 * so a target keeps 24 px at every width the graph is drawn. Version beads
 * sit one HIT apart, so each precedes link is at least 24 px long.
 */
export const HIT = Math.ceil((24 * VIEW_SPAN) / MIN_GRAPH_PX);
/** A version bead's drawn radius, in view-box units. */
export const BEAD_R = 5;
/** The air between a family's disc and its first bead. */
const BEAD_GAP = 2;
/** How far a chain may turn off the radius to clear a neighbour. */
const CHAIN_TURN_DEG = 4;
const RELAX_STEPS = 40;
/** The width buckets labels are placed for (px); the graph's drawn width picks one. */
export const LABEL_BUCKETS = [700, 840, 1000, 1190] as const;
/** Rendered label size (px) at its bucket's width; wider graphs draw it larger. */
const LABEL_PX = 12;
/** Plex Mono's advance is 600/1000 em: a label's width is exact, not guessed. */
const MONO_ADVANCE = 0.6;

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
}
export type BeadStatus = "confirmed" | "unverified" | "disputed" | "undated";
export interface Bead {
  familyId: string;
  versionId: string;
  nodeId: string;
  x: number;
  y: number;
  /** "filled" when confirmed-dated, "hollow" when its date rests on one source or is disputed, "undated" with no date. */
  fill: "filled" | "hollow" | "undated";
  status: BeadStatus;
  /** Known only from a sourced check (no catalog record of its own): a dashed outline. */
  sourcedOnly: boolean;
  /** Linked by `precedes` (false for a version outside the curated order). */
  onChain: boolean;
}
export interface Segment {
  from: string;
  to: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}
export interface UniverseLayout {
  view: number;
  viewMin: number;
  viewSpan: number;
  sectors: Sector[];
  families: FamilyPoint[];
  beads: Bead[];
  /** Precedes links between beads, from the graph's own `precedes` edges. */
  links: Segment[];
  /** Related families, as chords between their points. */
  related: Segment[];
  arcRadius: number;
}

/**
 * Sector widths ∝ max(families, 4), a 2° gap after each, and a 6° sector for
 * a domain with no families ("No families yet").
 */
export function sectorsOf(graph: Pick<LineageGraph, "domains">): Sector[] {
  const domains = graph.domains;
  const empty = domains.filter((d) => d.families.length === 0).length;
  const weights = domains.map((d) =>
    d.families.length ? Math.max(d.families.length, 4) : 0,
  );
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  const free = 360 - GAP_DEG * domains.length - EMPTY_DEG * empty;
  let cursor = -90;
  return domains.map((domain, index) => {
    const width = domain.families.length
      ? (free * weights[index]) / total
      : EMPTY_DEG;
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
      label_x: round(CENTER + PLATE_R * Math.cos(middle)),
      label_y: round(CENTER + PLATE_R * Math.sin(middle)),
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

export const nodeRadius = (members: number) =>
  3 + 2.2 * Math.sqrt(Math.max(members, 1));

/** How far a family's mark (or its hit target, when focusable) reaches. */
const reach = (p: FamilyPoint) => (p.focusable ? Math.max(p.r, HIT / 2) : p.r);

const universeCache = new WeakMap<LineageGraph, UniverseLayout>();

export interface UniverseBuild {
  /** One step per sector (that sector's families only), then the chain step (sector null). */
  steps: { sector: string | null; run: () => void }[];
  /** The finished layout, once every step has run (cached for `layoutUniverse`). */
  result: () => UniverseLayout;
}

/** A sector's placed families, the turn of each chain and its beads. */
interface PlacedSector {
  points: FamilyPoint[];
  turns: Map<string, number>;
}

/**
 * The L0 layout as steps the view can run across idle slices: each sector
 * places its chained families and relaxes the rest around them (sectors
 * never interact, so the order of the steps cannot change a position);
 * then one step lays the chains, settles any clash between chains of
 * different sectors and moves any family a bead still touches. Running
 * every step gives exactly `layoutUniverse(graph)`.
 */
export function universeBuild(graph: LineageGraph): UniverseBuild {
  const cached = universeCache.get(graph);
  if (cached) return { steps: [], result: () => cached };
  const sectors = sectorsOf(graph);
  const byId = new Map(graph.families.map((f) => [f.id, f]));
  const placed = new Map<string, PlacedSector>();
  let chains: { beads: Bead[]; links: Segment[]; related: Segment[] } | null =
    null;
  const steps: UniverseBuild["steps"] = sectors.map((sector) => ({
    sector: sector.domain,
    run: () => {
      const domain = graph.domains.find((d) => d.id === sector.domain)!;
      placed.set(
        sector.domain,
        placeSector(
          sector,
          domain.families.map((id) => byId.get(id)!),
        ),
      );
    },
  }));
  steps.push({
    sector: null,
    run: () => {
      const points = sectors.flatMap((s) => placed.get(s.domain)?.points ?? []);
      const turns = new Map(
        sectors.flatMap((s) => [...(placed.get(s.domain)?.turns ?? [])]),
      );
      chains = layChains(graph, points, turns, sectors, byId);
    },
  });
  let done: UniverseLayout | null = null;
  return {
    steps,
    result: () => {
      if (done) return done;
      if (!chains || placed.size !== sectors.length)
        throw new Error("universeBuild: run every step first");
      const points = sectors.flatMap((s) => placed.get(s.domain)?.points ?? []);
      const built = chains as {
        beads: Bead[];
        links: Segment[];
        related: Segment[];
      };
      for (const point of points) {
        point.x = round(point.x);
        point.y = round(point.y);
        point.angle = round(point.angle);
        point.radius = round(point.radius);
        point.r = round(point.r);
      }
      done = {
        view: VIEW,
        viewMin: VIEW_MIN,
        viewSpan: VIEW_SPAN,
        sectors,
        families: points,
        beads: built.beads,
        links: built.links,
        related: built.related,
        arcRadius: ARC_R,
      };
      universeCache.set(graph, done);
      return done;
    },
  };
}

/** Whether the L0 layout of this graph has been computed (and cached). */
export const universeReady = (graph: LineageGraph) => universeCache.has(graph);

/**
 * The deterministic L0 layout of every family and version bead, computed
 * once per graph: re-renders, filters and zooms reuse it. Treat the result
 * as read-only.
 */
export function layoutUniverse(graph: LineageGraph): UniverseLayout {
  const cached = universeCache.get(graph);
  if (cached) return cached;
  const build = universeBuild(graph);
  for (const step of build.steps) step.run();
  return build.result();
}

type Spot = { x: number; y: number; angle: number; radius: number; r: number };
const at = (angle: number, radius: number) => ({
  x: CENTER + radius * Math.cos(rad(angle)),
  y: CENTER + radius * Math.sin(rad(angle)),
});
const near = (
  a: { x: number; y: number },
  b: { x: number; y: number },
  d: number,
) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 < d * d;
/** Bead centres of a chain of `count` hanging inward from `spot`, turned `turn` degrees. */
function chainSpokes(
  spot: Spot,
  count: number,
  turn: number,
): { x: number; y: number }[] {
  const a = rad(spot.angle + 180 + turn);
  const ux = Math.cos(a),
    uy = Math.sin(a);
  const first = spot.r + BEAD_GAP + BEAD_R;
  return Array.from({ length: count }, (_, i) => ({
    x: spot.x + ux * (first + i * HIT),
    y: spot.y + uy * (first + i * HIT),
  }));
}
/** The turns a chain may take, smallest first. */
const TURNS = (() => {
  const turns = [0];
  for (let t = 0.5; t <= CHAIN_TURN_DEG + 1e-9; t += 0.5) turns.push(t, -t);
  return turns;
})();
/** The angles a family of this reach may take at `radius` (the clamp's band). */
const angleBand = (sector: Sector, radius: number, reachUnits: number) => {
  const margin = deg((reachUnits + GAP_DEG) / radius);
  const half = (sector.end - sector.start) / 2;
  return [
    sector.start + Math.min(margin, half),
    sector.end - Math.min(margin, half),
  ];
};

/**
 * One sector: its chained families first, placed together (each at the
 * nearest spot and turn that keeps its beads HIT clear of the chains
 * already placed and of their families), then the other families on
 * golden-angle spokes, relaxed around the chained ones and their beads.
 */
function placeSector(sector: Sector, families: FamilyView[]): PlacedSector {
  const ordered = sectorOrder(families);
  const n = ordered.length;
  const width = sector.end - sector.start;
  const usable = Math.max(width - 2 * PAD_DEG, 0);
  const chainCount = ordered.filter((f) => f.versions.length >= 2).length;
  const points: FamilyPoint[] = ordered.map((family, i) => {
    const radius = 180 + 300 * Math.sqrt((i + 0.5) / n);
    const angle = sector.start + PAD_DEG + frac(i * GOLDEN) * usable;
    const members = family.records.length;
    return {
      id: family.id,
      domain: sector.domain,
      ...at(angle, radius),
      r: nodeRadius(members),
      angle,
      radius,
      members,
      versions: family.versions.length,
      focusable: members > 1,
    };
  });
  const turns = new Map<string, number>();
  const fixed = new Set<string>();
  const beads: { x: number; y: number }[] = [];
  // Chained families take the sector's edges first, then its middle, as far
  // apart as their reach allows, each at the inner radius it would have had.
  const chained = points.filter((p) => p.versions >= 2);
  chained.forEach((point, j) => {
    const order = [
      0,
      chainCount - 1,
      ...Array.from({ length: Math.max(chainCount - 2, 0) }, (_, k) => k + 1),
    ];
    const [low, high] = angleBand(sector, point.radius, reach(point));
    const wanted =
      chainCount < 2
        ? (low + high) / 2
        : low + (order[j] / (chainCount - 1)) * (high - low);
    const settled = chained.slice(0, j);
    const fits = (angle: number, radius: number, turn: number) => {
      const spot = { ...at(angle, radius), angle, radius, r: point.r };
      const own = chainSpokes(spot, point.versions, turn);
      if (own.some((b) => beads.some((o) => near(b, o, HIT)))) return null;
      if (settled.some((o) => near(o, spot, spacing(o, point)))) return null;
      if (settled.some((o) => own.some((b) => near(b, o, HIT / 2 + reach(o)))))
        return null;
      if (beads.some((b) => near(b, spot, HIT / 2 + reach(point)))) return null;
      return { spot, own, turn };
    };
    // The wanted spot first (a sector's first chain always fits there);
    // else the nearest spot and smallest turn that fit, by displacement.
    let found =
      TURNS.map((turn) => fits(wanted, point.radius, turn)).find(Boolean) ??
      null;
    if (!found) {
      const options: {
        angle: number;
        radius: number;
        turn: number;
        cost: number;
      }[] = [];
      for (let radius = R_MIN; radius <= 320; radius += 6) {
        const [lo, hi] = angleBand(sector, radius, reach(point));
        for (let angle = lo; angle <= hi + 1e-9; angle += 0.5)
          for (const turn of TURNS)
            options.push({
              angle,
              radius,
              turn,
              cost:
                Math.hypot(
                  radius - point.radius,
                  rad(angle - wanted) * radius,
                ) + Math.abs(turn),
            });
      }
      options.sort(
        (a, b) =>
          a.cost - b.cost ||
          a.radius - b.radius ||
          a.angle - b.angle ||
          a.turn - b.turn,
      );
      for (const option of options) {
        found = fits(option.angle, option.radius, option.turn);
        if (found) break;
      }
    }
    if (found) {
      Object.assign(point, found.spot);
      turns.set(point.id, found.turn);
      beads.push(...found.own);
    }
    fixed.add(point.id);
  });
  relax(points, sector, fixed, beads);
  return { points, turns };
}

/** The distance two family nodes must keep: their discs, or two hit targets. */
function spacing(a: FamilyPoint, b: FamilyPoint) {
  return reach(a) + reach(b) + 2;
}

/**
 * 40 rounds of pairwise push-apart inside one sector band, then a clamp to
 * the sector (kept clear of its edges by the node's own reach) and to the
 * radius band. A chained family holds its place (only its neighbour moves)
 * and every family keeps clear of the sector's beads. Pairs are visited in
 * a fixed order: no randomness.
 */
function relax(
  group: FamilyPoint[],
  sector: Sector,
  fixed: Set<string> = new Set(),
  beads: { x: number; y: number }[] = [],
) {
  for (let step = 0; step < RELAX_STEPS; step += 1) {
    for (let i = 0; i < group.length; i += 1)
      for (let j = i + 1; j < group.length; j += 1) {
        const a = group[i],
          b = group[j];
        const holdA = fixed.has(a.id),
          holdB = fixed.has(b.id);
        if (holdA && holdB) continue;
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
        const push = holdA || holdB ? want - distance : (want - distance) / 2;
        const ux = dx / distance,
          uy = dy / distance;
        if (!holdA) {
          a.x -= ux * push;
          a.y -= uy * push;
        }
        if (!holdB) {
          b.x += ux * push;
          b.y += uy * push;
        }
      }
    for (const point of group) {
      if (fixed.has(point.id)) continue;
      for (const bead of beads) {
        const want = reach(point) + HIT / 2;
        const dx = point.x - bead.x,
          dy = point.y - bead.y;
        const squared = dx * dx + dy * dy;
        if (squared >= want * want) continue;
        const distance = Math.sqrt(squared) || 1;
        point.x += (dx / distance) * (want - distance);
        point.y += (dy / distance) * (want - distance);
      }
      clamp(point, sector);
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
  const margin = deg((reach(point) + GAP_DEG) / radius);
  const low = sector.start + Math.min(margin, (sector.end - sector.start) / 2);
  const high = sector.end - Math.min(margin, (sector.end - sector.start) / 2);
  angle = Math.min(Math.max(angle, low), high);
  radius = Math.min(Math.max(radius, R_MIN), R_MAX);
  point.angle = angle;
  point.radius = radius;
  point.x = CENTER + radius * Math.cos(rad(angle));
  point.y = CENTER + radius * Math.sin(rad(angle));
}

/** A bead's status from its version's date. */
function beadStatus(version: FamilyView["versions"][number]): BeadStatus {
  const check = version.released?.date ? version.released.check : "undated";
  if (check === "confirmed") return "confirmed";
  if (check === "rejected") return "disputed";
  if (check === "unverified") return "unverified";
  return "undated";
}

/**
 * The version chains: each multi-version family's beads run along the radius
 * toward the empty centre, the first just outside the family's disc, one
 * every HIT units, turned as its sector placed it. A chain that comes within
 * HIT of a chain from another sector turns again (up to ±4°, the smallest
 * turn that clears it), else its family moves to the nearest free spot in
 * its sector that keeps every relax spacing. Then any family a bead still
 * touches moves to the nearest free spot of its own. Links come from the
 * graph's own `precedes` edges, so a version outside the curated order
 * (CyberSecEval 1) is drawn but never linked.
 */
function layChains(
  graph: LineageGraph,
  points: FamilyPoint[],
  turns: Map<string, number>,
  sectors: Sector[],
  byId: Map<string, FamilyView>,
): { beads: Bead[]; links: Segment[]; related: Segment[] } {
  const precedes = graph.edges.filter((e) => e.type === "precedes");
  const linked = new Set(precedes.flatMap((e) => [e.source, e.target]));
  const pointById = new Map(points.map((p) => [p.id, p]));
  const sectorOf = new Map(sectors.map((s) => [s.domain, s]));
  const versionsOf = (point: FamilyPoint) => {
    const family = byId.get(point.id)!;
    return [
      ...family.versions.filter((v) => linked.has(v.nodeId)),
      ...family.versions.filter((v) => !linked.has(v.nodeId)),
    ];
  };
  const chained = points
    .filter((p) => (byId.get(p.id)?.versions.length ?? 0) >= 2)
    .sort((a, b) => b.versions - a.versions || byText(a.id, b.id));
  const isChained = new Set(chained.map((p) => p.id));
  const placed = new Map<string, { x: number; y: number }[]>();
  const others = (id: string) =>
    [...placed.entries()]
      .filter(([k]) => k !== id)
      .flatMap(([, beads]) => beads);
  const clashes = (
    point: FamilyPoint,
    spot: Spot,
    beads: { x: number; y: number }[],
  ) => {
    const theirs = others(point.id);
    let n = 0;
    for (const bead of beads) {
      for (const other of theirs) if (near(bead, other, HIT)) n += 1;
      for (const id of isChained) {
        if (id === point.id) continue;
        const q = pointById.get(id)!;
        if (near(bead, q, HIT / 2 + reach(q))) n += 1;
      }
    }
    for (const other of theirs)
      if (near(spot, other, HIT / 2 + reach(point))) n += 1;
    return n;
  };
  // Candidate spots near a point, nearest first; each clamped to its sector.
  const spotsNear = (point: FamilyPoint) => {
    const sector = sectorOf.get(point.domain)!;
    const offsets: [number, number][] = [];
    for (let dr = -60; dr <= 120; dr += 4)
      for (let dt = -10; dt <= 10; dt += 0.5) offsets.push([dr, dt]);
    offsets.sort(
      (a, b) =>
        Math.hypot(a[0], point.radius * rad(a[1])) -
          Math.hypot(b[0], point.radius * rad(b[1])) ||
        a[0] - b[0] ||
        a[1] - b[1],
    );
    return offsets.map(([dr, dt]) => {
      const spot = {
        ...point,
        radius: point.radius + dr,
        angle: point.angle + dt,
      };
      Object.assign(spot, at(spot.angle, spot.radius));
      clamp(spot, sector);
      return spot;
    });
  };
  const spaced = (spot: FamilyPoint, self: FamilyPoint) =>
    points.every((q) => q === self || !near(spot, q, spacing(spot, q)));
  const moveTo = (point: FamilyPoint, spot: FamilyPoint) => {
    point.x = spot.x;
    point.y = spot.y;
    point.angle = spot.angle;
    point.radius = spot.radius;
  };
  for (const point of chained) {
    const own = turns.get(point.id) ?? 0;
    const ordered = [own, ...TURNS.filter((t) => t !== own)];
    let chosen: { x: number; y: number }[] | null = null;
    for (const turn of ordered) {
      const beads = chainSpokes(point, point.versions, turn);
      if (!clashes(point, point, beads)) {
        chosen = beads;
        break;
      }
    }
    if (!chosen)
      for (const spot of spotsNear(point)) {
        if (!spaced(spot, point)) continue;
        const turn = TURNS.find(
          (t) => !clashes(point, spot, chainSpokes(spot, point.versions, t)),
        );
        if (turn !== undefined) {
          moveTo(point, spot);
          chosen = chainSpokes(point, point.versions, turn);
          break;
        }
      }
    placed.set(point.id, chosen ?? chainSpokes(point, point.versions, own));
  }
  const allBeads = [...placed.entries()].flatMap(([id, beads]) =>
    beads.map((b) => ({ id, ...b })),
  );
  const touches = (spot: { x: number; y: number }, q: FamilyPoint) =>
    allBeads.some(
      (bead) => bead.id !== q.id && near(bead, spot, HIT / 2 + reach(q)),
    );
  for (const q of [...points].sort((a, b) => byText(a.id, b.id))) {
    if (isChained.has(q.id) || !touches(q, q)) continue;
    for (const spot of spotsNear(q))
      if (spaced(spot, q) && !touches(spot, q)) {
        moveTo(q, spot);
        break;
      }
  }
  // Beads and links in the family order points are drawn in.
  const beads: Bead[] = [];
  const links: Segment[] = [];
  for (const point of points) {
    const chain = placed.get(point.id);
    if (!chain) continue;
    versionsOf(point).forEach((version, i) => {
      const status = beadStatus(version);
      beads.push({
        familyId: point.id,
        versionId: version.id,
        nodeId: version.nodeId,
        x: round(chain[i].x),
        y: round(chain[i].y),
        fill:
          status === "confirmed"
            ? "filled"
            : status === "undated"
              ? "undated"
              : "hollow",
        status,
        sourcedOnly: version.sourcedOnly,
        onChain: linked.has(version.nodeId),
      });
    });
  }
  const beadAt = new Map(beads.map((b) => [b.nodeId, b]));
  for (const edge of precedes) {
    const a = beadAt.get(edge.source),
      b = beadAt.get(edge.target);
    if (a && b)
      links.push({
        from: edge.source,
        to: edge.target,
        x1: a.x,
        y1: a.y,
        x2: b.x,
        y2: b.y,
      });
  }
  const related: Segment[] = [];
  for (const edge of graph.edges.filter((e) => e.type === "related")) {
    const a = pointById.get(edge.source.replace(/^family:/, "")),
      b = pointById.get(edge.target.replace(/^family:/, ""));
    if (a && b)
      related.push({
        from: a.id,
        to: b.id,
        x1: round(a.x),
        y1: round(a.y),
        x2: round(b.x),
        y2: round(b.y),
      });
  }
  return { beads, links, related };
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

/* ---- labels: greedy placement at the drawn size ---------------------------- */

export interface PlacedLabel {
  /** The family id, or `domain:<id>` for a sector plate. */
  id: string;
  text: string;
  /** Centre of the label box; text is drawn middle-anchored on it. */
  x: number;
  y: number;
  /** The drawn box (after any rotation). */
  width: number;
  height: number;
  /** Degrees: a plate at the left or right of the ring runs along its arc (±90). */
  rotate: number;
}
export interface LabelLayout {
  bucket: number;
  /** Label size in view-box units: 12 px at the bucket's width. */
  fontSize: number;
  plates: PlacedLabel[];
  labels: PlacedLabel[];
}

/** The bucket a graph drawn `px` wide places its labels for: the widest one it reaches. */
export function labelBucket(px: number): number {
  let bucket: number = LABEL_BUCKETS[0];
  for (const b of LABEL_BUCKETS) if (px >= b) bucket = b;
  return bucket;
}

const labelCache = new WeakMap<UniverseLayout, Map<number, LabelLayout>>();

type Box = { x0: number; y0: number; x1: number; y1: number };
const boxOf = (cx: number, cy: number, w: number, h: number): Box => ({
  x0: cx - w / 2,
  y0: cy - h / 2,
  x1: cx + w / 2,
  y1: cy + h / 2,
});
const boxesTouch = (a: Box, b: Box) =>
  a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const boxTouchesCircle = (b: Box, cx: number, cy: number, r: number) => {
  const nx = Math.min(Math.max(cx, b.x0), b.x1),
    ny = Math.min(Math.max(cy, b.y0), b.y1);
  return (nx - cx) ** 2 + (ny - cy) ** 2 < r * r;
};
const segmentsCross = (
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
) => {
  const d1 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  const d2 = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
  const d3 = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx);
  const d4 = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx);
  return d1 * d2 < 0 && d3 * d4 < 0;
};
const boxTouchesSegment = (
  b: Box,
  s: { x1: number; y1: number; x2: number; y2: number },
) => {
  const inside = (x: number, y: number) =>
    x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1;
  if (inside(s.x1, s.y1) || inside(s.x2, s.y2)) return true;
  const edges: [number, number, number, number][] = [
    [b.x0, b.y0, b.x1, b.y0],
    [b.x1, b.y0, b.x1, b.y1],
    [b.x1, b.y1, b.x0, b.y1],
    [b.x0, b.y1, b.x0, b.y0],
  ];
  return edges.some(([x1, y1, x2, y2]) =>
    segmentsCross(s.x1, s.y1, s.x2, s.y2, x1, y1, x2, y2),
  );
};
/** Whether a box crosses the sector arcs' ring (a label sits wholly inside or outside it). */
const boxCrossesRing = (b: Box) => {
  const corners = [
    [b.x0, b.y0],
    [b.x1, b.y0],
    [b.x0, b.y1],
    [b.x1, b.y1],
  ].map(([x, y]) => Math.hypot(x - CENTER, y - CENTER));
  const nx = Math.min(Math.max(CENTER, b.x0), b.x1),
    ny = Math.min(Math.max(CENTER, b.y0), b.y1);
  const near = Math.hypot(nx - CENTER, ny - CENTER);
  const far = Math.max(...corners);
  return near < ARC_R + 3 && far > ARC_R - 3;
};

export interface LabelBuild {
  steps: (() => void)[];
  result: () => LabelLayout;
}

/**
 * Labels for one width bucket, placed greedily in priority order (the
 * multi-version families, then by records, then by name): outward from the
 * family's disc first, then along either tangent; a label that would touch
 * another label, a plate, a family's disc, a bead, a link, the arc ring or
 * the view box edge is not drawn. Sector plates come first, pushed outward
 * past any plate they would touch. In steps of 60 candidates, for idle
 * slices; `placeLabels` runs them at once.
 */
export function labelBuild(
  layout: UniverseLayout,
  names: Map<string, string>,
  bucket: number,
  shortNames: Map<string, string> = new Map(),
): LabelBuild {
  const held = labelCache.get(layout)?.get(bucket);
  if (held) return { steps: [], result: () => held };
  const fontSize = (LABEL_PX * VIEW_SPAN) / bucket;
  // Plex Mono's ascent and descent span 1.3 em: the box the page measures.
  const height = fontSize * 1.4;
  const widthOf = (text: string) => text.length * MONO_ADVANCE * fontSize + 4;
  const placedBoxes: Box[] = [];
  const plates: PlacedLabel[] = [];
  const labels: PlacedLabel[] = [];
  const inView = (b: Box) =>
    b.x0 >= VIEW_MIN &&
    b.y0 >= VIEW_MIN &&
    b.x1 <= VIEW_MAX &&
    b.y1 <= VIEW_MAX;
  const discs = [
    ...layout.families.map((f) => ({ x: f.x, y: f.y, r: f.r + 1.5 })),
    ...layout.beads.map((b) => ({ x: b.x, y: b.y, r: BEAD_R + 1.5 })),
  ];
  const segments = [...layout.links, ...layout.related];
  // Plates: the domain's short name outside its arc, pushed outward until
  // clear of the plates already placed. A plate that cannot lie flat inside
  // the view box (the ring's left and right ends) runs along its arc
  // instead, turned a quarter. Empty sectors carry no plate.
  for (const sector of layout.sectors) {
    if (sector.empty) continue;
    const text = shortNames.get(sector.domain) ?? sector.label;
    const mid = rad((sector.start + sector.end) / 2);
    const ux = Math.cos(mid),
      uy = Math.sin(mid);
    const turned = ux < 0 ? -90 : 90;
    for (const rotate of [0, turned]) {
      const w = rotate ? height : widthOf(text);
      const h = rotate ? widthOf(text) : height;
      const support = Math.abs(ux) * (w / 2) + Math.abs(uy) * (h / 2);
      let done = false;
      for (let out = 0; out < 200; out += 4) {
        const d = ARC_R + 8 + support + out;
        const box = boxOf(CENTER + ux * d, CENTER + uy * d, w, h);
        if (!inView(box)) break;
        if (placedBoxes.some((b) => boxesTouch(b, box))) continue;
        placedBoxes.push(box);
        plates.push({
          id: `domain:${sector.domain}`,
          text,
          x: round(CENTER + ux * d),
          y: round(CENTER + uy * d),
          width: round(w),
          height: round(h),
          rotate,
        });
        done = true;
        break;
      }
      if (done) break;
    }
  }
  const versionFirst = [...layout.families].sort(
    (a, b) =>
      Number(b.versions >= 2) - Number(a.versions >= 2) ||
      b.members - a.members ||
      byText(names.get(a.id) ?? a.id, names.get(b.id) ?? b.id),
  );
  // A chained family may also be named at the inner end of its chain, in
  // the empty centre, where its beads already lead the eye.
  const innerBead = new Map<string, Bead>();
  for (const bead of layout.beads) innerBead.set(bead.familyId, bead);
  const steps: (() => void)[] = [];
  for (let start = 0; start < versionFirst.length; start += 60) {
    const slice = versionFirst.slice(start, start + 60);
    steps.push(() => {
      for (const point of slice) {
        const text = names.get(point.id) ?? point.id;
        const w = widthOf(text);
        const a = rad(point.angle);
        // Anchors in order: outward, then along either tangent, then the
        // four sides; then the chain's inner end, if it has one.
        const anchors: [number, number, number, number, number][] = [
          [Math.cos(a), Math.sin(a)],
          [-Math.sin(a), Math.cos(a)],
          [Math.sin(a), -Math.cos(a)],
          [1, 0],
          [-1, 0],
          [0, -1],
          [0, 1],
        ].map(([ux, uy]) => [point.x, point.y, point.r + 3, ux, uy]);
        const inner = innerBead.get(point.id);
        if (inner) {
          const ia = Math.atan2(inner.y - point.y, inner.x - point.x);
          for (const [ux, uy] of [
            [Math.cos(ia), Math.sin(ia)],
            [-Math.sin(ia), Math.cos(ia)],
            [Math.sin(ia), -Math.cos(ia)],
          ])
            anchors.push([inner.x, inner.y, BEAD_R + 3, ux, uy]);
        }
        for (const [ox, oy, gap, ux, uy] of anchors) {
          const support = Math.abs(ux) * (w / 2) + Math.abs(uy) * (height / 2);
          const d = gap + support;
          const cx = ox + ux * d,
            cy = oy + uy * d;
          const box = boxOf(cx, cy, w, height);
          if (!inView(box) || boxCrossesRing(box)) continue;
          if (placedBoxes.some((b) => boxesTouch(b, box))) continue;
          if (discs.some((c) => boxTouchesCircle(box, c.x, c.y, c.r))) continue;
          if (segments.some((s) => boxTouchesSegment(box, s))) continue;
          placedBoxes.push(box);
          labels.push({
            id: point.id,
            text,
            x: round(cx),
            y: round(cy),
            width: round(w),
            height: round(height),
            rotate: 0,
          });
          break;
        }
      }
    });
  }
  let done: LabelLayout | null = null;
  return {
    steps,
    result: () => {
      if (done) return done;
      done = { bucket, fontSize: round(fontSize), plates, labels };
      let byBucket = labelCache.get(layout);
      if (!byBucket) {
        byBucket = new Map();
        labelCache.set(layout, byBucket);
      }
      byBucket.set(bucket, done);
      return done;
    },
  };
}

/** Whether labels for this layout and bucket have been placed. */
export const labelsReady = (layout: UniverseLayout, bucket: number) =>
  !!labelCache.get(layout)?.has(bucket);

export function placeLabels(
  layout: UniverseLayout,
  names: Map<string, string>,
  bucket: number,
  shortNames?: Map<string, string>,
): LabelLayout {
  const build = labelBuild(layout, names, bucket, shortNames);
  for (const step of build.steps) step();
  return build.result();
}

/* ---- filters change opacity, never positions ------------------------------- */

export interface UniverseFilters {
  /** Domains the reader picked; the rest dim. Empty = all. */
  domains?: string[];
  /** Off: single-record families dim. */
  showSingles?: boolean;
  /** On: families with fewer than two versions dim. */
  onlyVersions?: boolean;
  /** A family to lock on: it and its links stay at full strength. */
  focus?: string | null;
}
export interface Ink {
  /** Always true: a filter dims, it never hides or moves a mark (SPEC R-12, C-14). */
  visible: boolean;
  /** 1 full strength, .55 dimmed: the lowest level at which every domain ink keeps 3:1. */
  opacity: number;
}
/** The dim level (SPEC R-12). */
export const DIM = 0.55;

export function universeVisibility(
  layout: UniverseLayout,
  filters: UniverseFilters = {},
): Map<string, Ink> {
  const ink = new Map<string, Ink>();
  const domains = filters.domains?.length ? new Set(filters.domains) : null;
  for (const family of layout.families) {
    const lit =
      (!domains || domains.has(family.domain)) &&
      (filters.showSingles !== false || family.members > 1) &&
      (!filters.onlyVersions || family.versions >= 2) &&
      (!filters.focus || filters.focus === family.id);
    ink.set(family.id, { visible: true, opacity: lit ? 1 : DIM });
  }
  for (const bead of layout.beads)
    ink.set(bead.nodeId, ink.get(bead.familyId)!);
  return ink;
}

/* ---- L1: the domain board ------------------------------------------------- */

export const BOARD = {
  labelWidth: 200,
  slot: 64,
  rowHeight: 40,
  satellite: 16,
  countsWidth: 140,
  top: 8,
};

export interface BoardRow {
  familyId: string;
  label: string;
  y: number;
  height: number;
  chain: { versionId: string; nodeId: string; x: number; y: number }[];
  satellites: {
    label: string;
    records: string[];
    kind: "track" | "implementation";
    x: number;
    y: number;
  }[];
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
    const satellitesBelow =
      family.tracks.length + family.implementations.length > 0;
    const height = Math.max(
      BOARD.rowHeight,
      satellitesBelow ? BOARD.rowHeight + BOARD.satellite : BOARD.rowHeight,
    );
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
    const place = (
      label: string,
      records: string[],
      kind: "track" | "implementation",
      version: string | null | undefined,
    ) => {
      const x = column(version);
      const k = perColumn.get(x) ?? 0;
      perColumn.set(x, k + 1);
      satellites.push({
        label,
        records,
        kind,
        x: x + k * 12,
        y: middle + BOARD.satellite,
      });
    };
    for (const track of family.tracks)
      place(track.label, track.records, "track", track.version);
    for (const impl of family.implementations)
      place(impl.label, impl.records, "implementation", impl.version);
    const countsX =
      BOARD.labelWidth + 40 + Math.max(family.versions.length, 1) * BOARD.slot;
    widest = Math.max(
      widest,
      countsX + BOARD.countsWidth,
      ...satellites.map((s) => s.x + 12),
    );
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
  return {
    domain: domainId,
    width: Math.max(widest, 600),
    height: y + BOARD.top,
    rows,
  };
}

/* ---- L2: the family's layered lineage ------------------------------------- */

export type RelationStroke =
  | "solid-arrow"
  | "dashed-4-3"
  | "double"
  | "dotted-1-3"
  | "dashed-2-4"
  | "dash-dot"
  | "dashed-6-3"
  | "thin";
export const RELATION_STROKE: Record<string, RelationStroke> = {
  precedes: "solid-arrow",
  "track-of": "dashed-4-3",
  "variant-of": "dashed-6-3",
  "subset-of": "double",
  implements: "dotted-1-3",
  related: "dashed-2-4",
  "derived-from": "dash-dot",
  member: "thin",
};
/** The word each L2 edge carries (the dash is secondary; the word is the meaning). */
export const RELATION_WORDS: Record<string, string> = {
  precedes: "precedes",
  "track-of": "track of",
  "variant-of": "variant of",
  "subset-of": "subset of",
  implements: "port",
  related: "related",
  "derived-from": "formerly",
  member: "member record",
};

export interface FamilyLayoutNode {
  id: string;
  label: string;
  /** -1 the family, 0 versions, 1 tracks, 2+ ports (wrapped), 3 side column. */
  row: number;
  kind:
    | "family"
    | "version"
    | "track"
    | "implementation"
    | "related"
    | "formerly"
    | "members";
  x: number;
  y: number;
  records: string[];
}
export interface FamilyLayout {
  width: number;
  height: number;
  nodes: FamilyLayoutNode[];
  links: {
    from: string;
    to: string;
    relation: string;
    stroke: RelationStroke;
  }[];
}

/** L2 geometry in px (drawn 1:1, so its 12 px words stay 12 px). */
export const L2 = {
  left: 24,
  top: 28,
  slot: 150,
  row: 76,
  side: 230,
  perRow: 6,
};

/**
 * The family's diagram: the family at the top left, then its versions in a
 * row linked by the graph's own `precedes` edges, then a band of tracks and
 * a band of ports, at most 6 to a line (DesignArena's 31 records once made
 * this diagram 3,090 units wide). Each track or port hangs from the version
 * it names, else from the family; its edge carries a word ("track of",
 * "variant of", "subset of", "port"). The side column holds former names,
 * related families and the family's member records.
 */
export function layoutFamily(
  family: FamilyView,
  graph: Pick<LineageGraph, "edges">,
): FamilyLayout {
  const nodes: FamilyLayoutNode[] = [];
  const links: FamilyLayout["links"] = [];
  const familyNode = family.nodeId;
  nodes.push({
    id: familyNode,
    label: family.label,
    row: -1,
    kind: "family",
    x: L2.left,
    y: L2.top,
    records: [],
  });
  const versionX = new Map<string, number>();
  const versionsY = L2.top + L2.row;
  family.versions.forEach((version, i) => {
    const x = L2.left + i * L2.slot;
    versionX.set(version.id, x);
    nodes.push({
      id: version.nodeId,
      label: version.label,
      row: 0,
      kind: "version",
      x,
      y: versionsY,
      records: version.records,
    });
  });
  const ids = new Set(family.versions.map((v) => v.nodeId));
  for (const edge of graph.edges)
    if (
      edge.type === "precedes" &&
      ids.has(edge.source) &&
      ids.has(edge.target)
    )
      links.push({
        from: edge.source,
        to: edge.target,
        relation: "precedes",
        stroke: RELATION_STROKE.precedes,
      });
  // Children in version order (those under no version last), wrapped.
  const column = (version: string | null | undefined) =>
    version && versionX.has(version)
      ? family.versions.findIndex((v) => v.id === version)
      : Number.MAX_SAFE_INTEGER;
  let bandY = versionsY + (family.versions.length ? L2.row : 0);
  const band = <T extends { version?: string | null }>(items: T[]) => {
    const sorted = items
      .map((item, k) => ({ item, k }))
      .sort(
        (a, b) => column(a.item.version) - column(b.item.version) || a.k - b.k,
      );
    const at = sorted.map(({ item, k }, n) => ({
      item,
      k,
      x: L2.left + (n % L2.perRow) * L2.slot,
      y: bandY + Math.floor(n / L2.perRow) * L2.row,
      line: Math.floor(n / L2.perRow),
    }));
    if (items.length) bandY += Math.ceil(items.length / L2.perRow) * L2.row;
    return at;
  };
  for (const { item: track, x, y, line } of band(family.tracks)) {
    const id = `track:${family.id}:${track.id}`;
    nodes.push({
      id,
      label: track.label,
      row: 1 + line,
      kind: "track",
      x,
      y,
      records: track.records,
    });
    const relation =
      track.relation === "subset-of"
        ? "subset-of"
        : track.relation === "variant-of"
          ? "variant-of"
          : "track-of";
    const to =
      track.version && versionX.has(track.version)
        ? `version:${family.id}@${track.version}`
        : familyNode;
    links.push({ from: id, to, relation, stroke: RELATION_STROKE[relation] });
  }
  for (const { item: impl, k, x, y, line } of band(family.implementations)) {
    const id = `impl:${family.id}:${k}`;
    nodes.push({
      id,
      label: impl.label,
      row: 2 + line,
      kind: "implementation",
      x,
      y,
      records: impl.records,
    });
    const to =
      impl.version && versionX.has(impl.version)
        ? `version:${family.id}@${impl.version}`
        : familyNode;
    links.push({
      from: id,
      to,
      relation: "implements",
      stroke: RELATION_STROKE.implements,
    });
  }
  const columns = Math.max(
    1,
    family.versions.length,
    Math.min(
      L2.perRow,
      Math.max(family.tracks.length, family.implementations.length),
    ),
  );
  const width = L2.left + columns * L2.slot;
  // Side column: former names, related families and the member records.
  let sideY = L2.top;
  const side = (node: Omit<FamilyLayoutNode, "x" | "y" | "row">) => {
    nodes.push({ ...node, row: 3, x: width + 24, y: sideY });
    sideY += L2.row / 1.5;
  };
  for (const version of family.versions)
    if (version.formerly) {
      const id = `formerly:${family.id}@${version.id}`;
      side({
        id,
        label: `formerly ${version.formerly}`,
        kind: "formerly",
        records: [],
      });
      links.push({
        from: version.nodeId,
        to: id,
        relation: "derived-from",
        stroke: RELATION_STROKE["derived-from"],
      });
    }
  for (const related of family.related) {
    const id = `family:${related.family}`;
    side({ id, label: related.family, kind: "related", records: [] });
    links.push({
      from: familyNode,
      to: id,
      relation: "related",
      stroke: RELATION_STROKE.related,
    });
  }
  const placedRecords = new Set([
    ...family.versions.flatMap((v) => v.records),
    ...family.tracks.flatMap((t) => t.records),
    ...family.implementations.flatMap((i) => i.records),
  ]);
  const members = family.records.filter((id) => !placedRecords.has(id));
  if (members.length) {
    const id = `members:${family.id}`;
    side({
      id,
      label: `${members.length} member ${members.length === 1 ? "record" : "records"}`,
      kind: "members",
      records: members,
    });
    links.push({
      from: id,
      to: familyNode,
      relation: "member",
      stroke: RELATION_STROKE.member,
    });
  }
  const bottom = Math.max(bandY, versionsY, sideY);
  return { width: width + L2.side, height: bottom + L2.top, nodes, links };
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
export function nextTarget(
  key: string,
  id: string,
  targets: Target[],
): Target | null | undefined {
  const current = targets.find((target) => target.id === id);
  if (!current) return undefined;
  if (key === "Home") return targets[0];
  if (key === "End") return targets[targets.length - 1];
  if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(key))
    return undefined;
  const horizontal = key === "ArrowLeft" || key === "ArrowRight";
  const sign = key === "ArrowLeft" || key === "ArrowUp" ? -1 : 1;
  return (
    targets
      .filter(
        (target) =>
          target.id !== id &&
          (horizontal ? target.x - current.x : target.y - current.y) * sign >
            0.01,
      )
      .map((target) => ({
        target,
        distance:
          Math.hypot(target.x - current.x, target.y - current.y) +
          Math.abs(horizontal ? target.y - current.y : target.x - current.x) *
            0.6,
      }))
      .sort(
        (a, b) => a.distance - b.distance || byText(a.target.id, b.target.id),
      )[0]?.target ?? null
  );
}

/** A Universe target with its place in the ring: a sector, or a family inside one. */
export interface RingTarget extends Target {
  /** The domain (sector) it belongs to. */
  group: string;
  sector: boolean;
}

/** The L0 focus order: domain sectors, then focusable families, clockwise. */
export function universeTargets(
  layout: UniverseLayout,
  plates?: PlacedLabel[],
): RingTarget[] {
  const plateAt = new Map((plates ?? []).map((p) => [p.id, p]));
  const sectors = layout.sectors
    .filter((s) => !s.empty)
    .map((s) => {
      const plate = plateAt.get(`domain:${s.domain}`);
      return {
        id: `domain:${s.domain}`,
        x: plate?.x ?? s.label_x,
        y: plate?.y ?? s.label_y,
        group: s.domain,
        sector: true,
      };
    });
  const families = layout.families
    .filter((f) => f.focusable)
    .sort((a, b) => a.angle - b.angle || a.radius - b.radius)
    .map((f) => ({
      id: `family:${f.id}`,
      x: f.x,
      y: f.y,
      group: f.domain,
      sector: false,
    }));
  return [...sectors, ...families];
}

/**
 * The Universe's arrow keys follow the ring, not the nearest point: family
 * points sit between the sector plates, so moving by position (nextTarget)
 * stepped onto whatever point lay nearest and could not reach some sectors
 * at all. Left and Right step round the domains (wrapping), or along one
 * domain's families in clockwise order; Down goes into a domain's families
 * and Up comes back out to its sector; Home and End go to the first and last
 * of the same tier.
 */
export function ringTarget(
  key: string,
  id: string,
  targets: RingTarget[],
): RingTarget | null | undefined {
  const current = targets.find((target) => target.id === id);
  if (!current) return undefined;
  const members = targets.filter(
    (target) => !target.sector && target.group === current.group,
  );
  const tier = current.sector
    ? targets.filter((target) => target.sector)
    : members;
  const at = tier.indexOf(current);
  switch (key) {
    case "Home":
      return tier[0];
    case "End":
      return tier[tier.length - 1];
    case "ArrowRight":
    case "ArrowLeft":
      return tier.length < 2
        ? null
        : tier[
            (at + (key === "ArrowRight" ? 1 : -1) + tier.length) % tier.length
          ];
    case "ArrowDown":
      return current.sector ? (members[0] ?? null) : null;
    case "ArrowUp":
      return current.sector
        ? null
        : (targets.find(
            (target) => target.sector && target.group === current.group,
          ) ?? null);
    default:
      return undefined;
  }
}

/** Precedes edges of one family, for callers holding only the graph. */
export const familyPrecedes = (
  graph: Pick<LineageGraph, "edges">,
  familyId: string,
): GraphEdge[] =>
  graph.edges.filter(
    (e) => e.type === "precedes" && e.source.startsWith(`version:${familyId}@`),
  );

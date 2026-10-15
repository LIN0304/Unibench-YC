import { domains } from "../data/ontology";
import type { Benchmark } from "./catalog";

export type ObservatoryMode = "atlas" | "helix" | "matrix" | "evidence";
export type Point3 = [number, number, number];

export interface ObservatoryNode {
  id: string;
  domain: string;
  color: string;
  reportOnly: boolean;
  evidence: string;
  positions: Record<ObservatoryMode, Point3>;
}

export interface ObservatoryGroup {
  id: string;
  label: string;
  color: string;
  count: number;
  positions: Record<ObservatoryMode, Point3>;
}

export interface ObservatoryLayout {
  nodes: ObservatoryNode[];
  groups: ObservatoryGroup[];
  /** How far the points reach from the centre, in scale units, over a whole
      turn at the resting pitch: what the view must fit (x across, y down). */
  extents: Record<ObservatoryMode, { x: number; y: number }>;
  evidenceLayers: {
    id: string;
    label: string;
    count: number;
    height: number;
  }[];
}

/* One palette across the dashboard: a capability is drawn in its ontology
   colour here exactly as on the catalog map, the treemap and the ontology.
   Records without a primary capability share the catalog's unresolved ink. */
export const UNRESOLVED_INK = "#bcc9d8";
/** The point field's ground, in both themes (the field stays dark). */
export const OBSERVATORY_GROUND = "#0c0e13";

export function observatoryInk(domainId: string) {
  return (
    domains.find((domain) => domain.id === domainId)?.color ?? UNRESOLVED_INK
  );
}

export const observatoryModes: Record<
  ObservatoryMode,
  { label: string; caption: string }
> = {
  atlas: {
    label: "Atlas",
    caption:
      "Primary-domain clusters on a schematic sphere. Distance and depth are layout coordinates, not capability scores.",
  },
  helix: {
    label: "Helix",
    caption:
      "Catalog records ordered by primary domain and stable record ID along a helix. The spine is a navigation guide, not a measured relationship.",
  },
  matrix: {
    label: "Matrix",
    caption:
      "One row per primary domain. Records follow stable ID order in ten-record columns. Each point is one catalog record; positions are not scores.",
  },
  evidence: {
    label: "Evidence",
    caption:
      "Four categorical planes separate the supplied evidence statuses, from the top: page retrieved, search indexed, source linked, report only. Every point remains one catalog record; color still identifies its domain. Plane order is not a confidence ranking or performance score.",
  },
};

function hash(value: string) {
  let result = 2166136261;
  for (const character of value) {
    result ^= character.charCodeAt(0);
    result = Math.imul(result, 16777619);
  }
  return (result >>> 0) / 4294967296;
}

/** Build from the entire catalog once; filtering never changes a record's coordinates. */
export function buildObservatoryLayout(
  records: Benchmark[],
): ObservatoryLayout {
  const definitions: { id: string; label: string }[] = domains.map(
    (domain) => ({ id: domain.id, label: domain.shortLabel }),
  );
  const known = new Set(definitions.map((domain) => domain.id));
  [...new Set(records.map((record) => record.classification.primaryDomain))]
    .filter((domain) => !known.has(domain))
    .sort()
    .forEach((id) => {
      definitions.push({ id, label: id === "unresolved" ? "Unresolved" : id });
    });
  const nodes: ObservatoryNode[] = [];
  const groups: ObservatoryGroup[] = [];
  const statusLabels: Record<string, string> = {
    "page-retrieved": "Page retrieved",
    "search-indexed-primary": "Search indexed",
    "source-linked": "Source linked",
    "report-only": "Report only",
  };
  const statuses = [
    ...Object.keys(statusLabels),
    ...[...new Set(records.map((record) => record.verification_status))]
      .filter((status) => !(status in statusLabels))
      .sort(),
  ];
  const evidencePositions = new Map<string, Point3>();
  const evidenceLayers = statuses.map((id, layerIndex) => {
    const members = records
      .filter((record) => record.verification_status === id)
      .sort((a, b) => a.id.localeCompare(b.id));
    const columns = Math.max(1, Math.ceil(Math.sqrt(members.length)));
    const rows = Math.max(1, Math.ceil(members.length / columns));
    const spacing = Math.min(0.105, 1.6 / Math.max(columns, rows));
    const height = (layerIndex / Math.max(1, statuses.length - 1) - 0.5) * 1.55;
    members.forEach((record, index) =>
      evidencePositions.set(record.id, [
        ((index % columns) - (columns - 1) / 2) * spacing,
        height,
        (Math.floor(index / columns) - (rows - 1) / 2) * spacing,
      ]),
    );
    return {
      id,
      label: statusLabels[id] || id || "Status not supplied",
      count: members.length,
      height,
    };
  });
  let globalIndex = 0;
  const golden = Math.PI * (3 - Math.sqrt(5));
  definitions.forEach((definition, groupIndex) => {
    const members = records
      .filter((record) => record.classification.primaryDomain === definition.id)
      .sort((a, b) => a.id.localeCompare(b.id));
    const latitude = Math.acos(
      1 - (2 * (groupIndex + 0.5)) / definitions.length,
    );
    const longitude = golden * groupIndex;
    const normal: Point3 = [
      Math.sin(latitude) * Math.cos(longitude),
      Math.cos(latitude),
      Math.sin(latitude) * Math.sin(longitude),
    ];
    const tangent: Point3 = [-Math.sin(longitude), 0, Math.cos(longitude)];
    const bitangent: Point3 = [
      Math.cos(latitude) * Math.cos(longitude),
      -Math.sin(latitude),
      Math.cos(latitude) * Math.sin(longitude),
    ];
    const center: Point3 = [normal[0] * 0.9, normal[1] * 0.74, normal[2] * 0.9];
    const color = observatoryInk(definition.id);
    const matrixY =
      (groupIndex / Math.max(1, definitions.length - 1) - 0.5) * 1.66;
    const groupHelixT =
      (globalIndex + members.length / 2) / Math.max(1, records.length);
    const groupHelixAngle = groupHelixT * Math.PI * 5 - Math.PI / 2;
    groups.push({
      ...definition,
      color,
      count: members.length,
      positions: {
        atlas: center.map((value) => value * 1.29) as Point3,
        helix: [
          Math.cos(groupHelixAngle) * 0.71,
          (groupHelixT - 0.5) * 1.84,
          Math.sin(groupHelixAngle) * 0.71,
        ],
        matrix: [MATRIX_ANCHOR_X, matrixY, 0],
        evidence: center,
      },
    });
    members.forEach((record, memberIndex) => {
      const phase = memberIndex * golden + hash(definition.id) * Math.PI * 2;
      const radius =
        Math.sqrt((memberIndex + 0.5) / Math.max(1, members.length)) *
        Math.min(0.37, 0.115 + Math.sqrt(members.length) * 0.025);
      const depth = (hash(record.id) - 0.5) * 0.09;
      const atlas = center.map(
        (value, axis) =>
          value +
          tangent[axis] * Math.cos(phase) * radius +
          bitangent[axis] * Math.sin(phase) * radius +
          normal[axis] * depth,
      ) as Point3;
      const helixT = (globalIndex + 0.5) / Math.max(1, records.length);
      const helixAngle = helixT * Math.PI * 5 - Math.PI / 2;
      const helixRadius = 0.51 + (memberIndex % 5) * 0.017;
      nodes.push({
        id: record.id,
        domain: definition.id,
        color,
        reportOnly: record.verification_status === "report-only",
        evidence: record.verification_status,
        positions: {
          atlas,
          helix: [
            Math.cos(helixAngle) * helixRadius,
            (helixT - 0.5) * 1.79,
            Math.sin(helixAngle) * helixRadius,
          ],
          matrix: [
            -0.74 +
              Math.floor(memberIndex / 10) * 0.138 +
              (memberIndex % 5) * 0.024,
            matrixY + ((Math.floor(memberIndex / 5) % 2) - 0.5) * 0.026,
            0,
          ],
          evidence: evidencePositions.get(record.id)!,
        },
      });
      globalIndex += 1;
    });
  });
  return { nodes, groups, evidenceLayers, extents: layoutExtents(nodes) };
}

/** The pitch each layout rests at (the matrix faces the reader). */
export const restingPitch: Record<ObservatoryMode, number> = {
  atlas: -0.09,
  helix: -0.09,
  matrix: 0,
  evidence: -0.22,
};

function layoutExtents(nodes: ObservatoryNode[]) {
  const extents = {} as Record<ObservatoryMode, { x: number; y: number }>;
  for (const mode of ["atlas", "helix", "matrix", "evidence"] as const) {
    let x = 0;
    let y = 0;
    const turns = mode === "matrix" ? 1 : 72;
    for (let step = 0; step < turns; step += 1) {
      const yaw = (step / turns) * Math.PI * 2;
      for (const node of nodes) {
        const point = projectObservatoryPoint(
          node.positions[mode],
          yaw,
          restingPitch[mode],
          2,
          2,
          1 / 0.74,
          mode === "evidence" ? 0 : 1,
        );
        x = Math.max(x, Math.abs(point.x - 1));
        y = Math.max(y, Math.abs(point.y - 1));
      }
    }
    extents[mode] = {
      x: Math.round(Math.max(x, 0.1) * 1000) / 1000,
      y: Math.round(Math.max(y, 0.1) * 1000) / 1000,
    };
  }
  return extents;
}

export function filterObservatoryRecords(
  records: Benchmark[],
  query: string,
  domain: string,
) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return records.filter((record) => {
    const text =
      `${record.id} ${record.name} ${record.family} ${record.category} ${record.source} ${record.notes}`.toLowerCase();
    return (
      (!domain || record.classification.primaryDomain === domain) &&
      words.every((word) => text.includes(word))
    );
  });
}

export function projectObservatoryPoint(
  point: Point3,
  yaw: number,
  pitch: number,
  width: number,
  height: number,
  zoom = 1,
  perspectiveStrength = 1,
) {
  const x = point[0] * Math.cos(yaw) + point[2] * Math.sin(yaw);
  const z = -point[0] * Math.sin(yaw) + point[2] * Math.cos(yaw);
  const y = point[1] * Math.cos(pitch) - z * Math.sin(pitch);
  const depth = point[1] * Math.sin(pitch) + z * Math.cos(pitch);
  const perspective = 1 + (3.8 / (3.8 + depth) - 1) * perspectiveStrength;
  const scale = Math.min(width * 0.37, height * 0.37) * zoom;
  return {
    x: width / 2 + x * scale * perspective,
    y: height / 2 + y * scale * perspective,
    depth,
    scale: perspective,
  };
}

export function interpolateObservatoryAngle(
  from: number,
  to: number,
  progress: number,
) {
  const delta = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + delta * progress;
}

export function nextObservatorySelection(
  ids: string[],
  selected: string,
  key: string,
) {
  if (!ids.length) return "";
  const current = Math.max(0, ids.indexOf(selected));
  if (key === "Home") return ids[0];
  if (key === "End") return ids[ids.length - 1];
  const direction = key === "ArrowLeft" || key === "ArrowUp" ? -1 : 1;
  return ids[(current + direction + ids.length) % ids.length];
}

/* ---- Views -------------------------------------------------------------
   A view is the rectangle the points are fitted into and the scale that
   fits them. Four layouts share one projection: the matrix keeps the whole
   canvas (its geometry is what the drag test measures), the three turning
   layouts are fitted between the label lanes, so no point is ever drawn
   under a label. */
export interface ObservatoryView {
  x: number;
  y: number;
  w: number;
  h: number;
  scale: number;
}

/** The canvas-wide view the matrix uses: the same numbers projectObservatoryPoint uses. */
export function canvasView(width: number, height: number): ObservatoryView {
  return {
    x: 0,
    y: 0,
    w: width,
    h: height,
    scale: Math.min(width * 0.37, height * 0.37),
  };
}

/** Where every matrix row's label anchor sits, in layout units. */
export const MATRIX_ANCHOR_X = -1.05;

/**
 * The matrix without label lanes (a stage under 700px, which scrolls sideways
 * when it is narrower than the matrix): the canvas-wide scale, with the rows'
 * label anchors `lane` px from the left edge. The names fit in that lane
 * beside their rows, and the scroll ends with the last column instead of
 * running on over empty ground.
 */
export function scrollingMatrixView(
  width: number,
  height: number,
  lane = LANE_WIDTH,
): ObservatoryView {
  const base = canvasView(width, height);
  // A stage wide enough to centre the matrix with its lane still clear
  // centres it, as the canvas-wide view does.
  const centre = Math.max(width / 2, lane - MATRIX_ANCHOR_X * base.scale);
  return { ...base, x: centre - width / 2 };
}

/**
 * Below 700px the matrix's row names sit in a lane this wide, right-aligned
 * against the first column (no leader): wide enough for the longest name with
 * "none in view". The matrix keeps this lane whether or not its stage scrolls,
 * so a mid-width stage never pushes the names past the left edge.
 */
export const MATRIX_NAME_LANE = 152;
/** Below 700px the evidence planes are named in a left lane this wide. */
export const PLANE_NAME_LANE = 80;

/* ---- The matrix as a table ----------------------------------------------
   Its rows are named like a table's row heads: each name ends
   MATRIX_NAME_GAP px before MATRIX_NAME_X (the first column, clear of a
   selection ring there), and the last column with a dot's radius ends at
   MATRIX_RIGHT_X. The names and the columns are laid out as one block. */
export const MATRIX_NAME_X = -0.77;
export const MATRIX_RIGHT_X = 0.75;
export const MATRIX_NAME_GAP = 18;
/** The least room between the block and the stage's edge. */
export const MATRIX_EDGE = 12;
/** The rows' extent in layout units (their own ±0.83, a dot's offset and
    a selection ring's room above the first and below the last). */
export const MATRIX_ROWS_SPAN = 1.78;
/**
 * From a stage this wide the matrix is fitted to its field, the names and
 * columns centred as one block. Narrower stages with lanes (700 to 960px,
 * 1440px windows among them) keep the canvas-wide view, whose projection
 * the 1440 drag test pins.
 */
export const MATRIX_FIT_STAGE = 960;
/** A row name's 16px line box and half a pixel of air: the least row pitch
    that keeps two neighbouring names' boxes apart. */
export const MATRIX_NAME_PITCH = 16.5;

/** The width the matrix's block takes at `scale`, its widest name `names`
    px wide, with MATRIX_EDGE on either side. */
export function matrixTableWidth(scale: number, names: number) {
  return (
    2 * MATRIX_EDGE +
    names +
    MATRIX_NAME_GAP +
    (MATRIX_RIGHT_X - MATRIX_NAME_X) * scale
  );
}

/**
 * The matrix read as a table inside `field`: its row names (the widest
 * `names` px) and its columns as one block, centred when the field has room
 * and starting MATRIX_EDGE px in when it has not (a phone's matrix, which
 * then scrolls sideways and ends with its last column). The rows are centred
 * on the field's height.
 */
export function matrixTableView(
  field: { x: number; y: number; w: number; h: number },
  scale: number,
  names: number,
): ObservatoryView {
  const block = matrixTableWidth(scale, names) - 2 * MATRIX_EDGE;
  const left = field.x + Math.max(MATRIX_EDGE, (field.w - block) / 2);
  const centre = left + names + MATRIX_NAME_GAP - MATRIX_NAME_X * scale;
  return { ...field, x: centre - field.w / 2, scale };
}

/**
 * The scale a wide stage's matrix is fitted at: as large as the field's
 * height and width allow for the rows and the block, and never smaller than
 * `least` (the canvas-wide scale it would otherwise have).
 */
export function matrixFitScale(
  field: { w: number; h: number },
  names: number,
  least: number,
) {
  const byHeight = field.h / MATRIX_ROWS_SPAN;
  const byWidth =
    (field.w - 2 * MATRIX_EDGE - names - MATRIX_NAME_GAP) /
    (MATRIX_RIGHT_X - MATRIX_NAME_X);
  return Math.max(least, Math.min(byHeight, byWidth));
}

/**
 * The least zoom at which the matrix's rows keep their names apart: the row
 * pitch at that zoom is at least MATRIX_NAME_PITCH. In tenths, as the zoom
 * steps, between `min` and 1 (a matrix that fits keeps every step).
 */
export function matrixZoomFloor(rowPitch: number, min = 0.7) {
  if (!(rowPitch > 0)) return min;
  const floor = Math.ceil((MATRIX_NAME_PITCH / rowPitch) * 10 - 1e-9) / 10;
  return Math.min(1, Math.max(min, floor));
}

/** Fits a layout's full turn inside `field` with a margin (0.88 of the room:
    the extents already hold every pose of the turn, so this is breathing
    room only). */
export function fitView(
  extent: { x: number; y: number },
  field: { x: number; y: number; w: number; h: number },
): ObservatoryView {
  const scale = Math.max(
    1,
    Math.min(field.w / (2 * extent.x), field.h / (2 * extent.y)) * 0.88,
  );
  return { ...field, scale };
}

export function blendViews(
  from: ObservatoryView,
  to: ObservatoryView,
  t: number,
): ObservatoryView {
  const mix = (a: number, b: number) => a + (b - a) * t;
  return {
    x: mix(from.x, to.x),
    y: mix(from.y, to.y),
    w: mix(from.w, to.w),
    h: mix(from.h, to.h),
    scale: mix(from.scale, to.scale),
  };
}

/**
 * projectObservatoryPoint inside a view: the view's centre is the sphere's
 * centre and `view.scale × zoom` is one layout unit. `depth` grows away from
 * the reader, so a point behind the sphere's centre has depth > 0.
 */
export function projectInView(
  point: Point3,
  yaw: number,
  pitch: number,
  view: ObservatoryView,
  zoom = 1,
  perspectiveStrength = 1,
) {
  const x = point[0] * Math.cos(yaw) + point[2] * Math.sin(yaw);
  const z = -point[0] * Math.sin(yaw) + point[2] * Math.cos(yaw);
  const y = point[1] * Math.cos(pitch) - z * Math.sin(pitch);
  const depth = point[1] * Math.sin(pitch) + z * Math.cos(pitch);
  const perspective = 1 + (3.8 / (3.8 + depth) - 1) * perspectiveStrength;
  const scale = view.scale * zoom;
  return {
    x: view.x + view.w / 2 + x * scale * perspective,
    y: view.y + view.h / 2 + y * scale * perspective,
    depth,
    scale: perspective,
  };
}

/* ---- Label lanes -------------------------------------------------------
   From a 700px stage, capability labels leave the point field for two
   132px lanes, one each side, joined to their cluster by a leader. */
export const LANE_WIDTH = 132;
export const LANE_MIN_STAGE = 700;
export const LANE_PITCH = 18;
export type LaneSide = "left" | "right";

/** "Coding · 91", or "Efficiency · none": exact counts, never a lower bound or a padded code. */
export function exactCountLabel(label: string, count: number, empty = "none") {
  return `${label} · ${count > 0 ? count.toLocaleString("en") : empty}`;
}

/**
 * The word for an empty count. Two different absences must not read alike:
 * a capability the catalog has no records for is "none", and one whose
 * records are all outside the current filter (still drawn faint, as
 * background) is "none in view".
 */
export function emptyCountWord(catalogCount: number) {
  return catalogCount > 0 ? "none in view" : "none";
}

/**
 * The lane a label belongs in. It follows the side of its centroid's
 * projected x, but only switches while the centroid is behind the sphere's
 * centre (`towardReader < 0`, where its leader is faint) and has crossed the
 * centre line by more than 8% of the stage width. A label in front never
 * jumps across the field.
 */
export function nextLaneSide(
  current: LaneSide | undefined,
  x: number,
  towardReader: number,
  centre: number,
  stageWidth: number,
): LaneSide {
  const wanted: LaneSide = x < centre ? "left" : "right";
  if (!current || current === wanted) return wanted;
  if (towardReader < 0 && Math.abs(x - centre) > stageWidth * 0.08)
    return wanted;
  return current;
}

/**
 * The selected record's lane is simply the nearer one: its name sits on the
 * side of the field its point is on, in front or behind. A dead band of
 * `deadBand` px about the centre line keeps a point that is crossing slowly
 * (or being dragged to and fro) from flickering between the lanes.
 */
export function nearestLaneSide(
  current: LaneSide | undefined,
  x: number,
  centre: number,
  deadBand: number,
): LaneSide {
  const wanted: LaneSide = x < centre ? "left" : "right";
  if (!current || current === wanted) return wanted;
  return Math.abs(x - centre) > deadBand ? wanted : current;
}

/**
 * How strongly a capability leader is drawn. In front of the sphere's centre
 * it is 40% of its ink, behind it 15%, with a smooth step between. A label
 * keeps its lane while its cluster crosses the front (it may switch only
 * behind), so a leader whose cluster has passed the centre line away from
 * its lane is drawn at the back strength: no leader crosses the field at
 * full strength. The step runs over 8% of the stage past the centre line.
 */
export function leaderStrength(
  towardReader: number,
  x: number,
  side: LaneSide,
  centre: number,
  stageWidth: number,
) {
  const smooth = (t: number) => {
    const c = Math.max(0, Math.min(1, t));
    return c * c * (3 - 2 * c);
  };
  const front = 0.15 + 0.25 * smooth((towardReader + 0.12) / 0.24);
  const past =
    (side === "left" ? x - centre : centre - x) / (stageWidth * 0.08);
  return front - (front - 0.15) * smooth(past);
}

/**
 * The record a group's leader starts from: the member in view nearest the
 * group's centroid in layout space. A leader then always ends on a point of
 * its own group (a helix coil's centroid lies in the empty space inside it).
 * Rotation does not change 3-D distances, so the anchor holds still as the
 * atlas turns and changes only with the filter or a layout morph.
 */
export function anchorIndex(positions: Point3[], members: number[]) {
  if (!members.length) return -1;
  const centre = [0, 1, 2].map(
    (axis) =>
      members.reduce((sum, index) => sum + positions[index][axis], 0) /
      members.length,
  );
  let best = members[0];
  let bestDistance = Infinity;
  for (const index of members) {
    const point = positions[index];
    const distance =
      (point[0] - centre[0]) ** 2 +
      (point[1] - centre[1]) ** 2 +
      (point[2] - centre[2]) ** 2;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = index;
    }
  }
  return best;
}

/**
 * One-dimensional placement inside a lane: labels keep their order by
 * wanted centre y, sit at least `gap` apart edge to edge (18px centre to
 * centre for one-line labels), and a crowded run centres itself on its
 * members' wanted positions. The run is then clamped inside [top, bottom].
 * Positions change continuously as the wanted positions do.
 */
export function placeInLane<K>(
  items: { key: K; y: number; h: number }[],
  top: number,
  bottom: number,
  gap = LANE_PITCH - 16,
) {
  const sorted = [...items].sort((a, b) => a.y - b.y);
  // Blocks of touching labels; each block's top is the mean of its members'
  // wanted tops minus their offsets inside the block (pool adjacent violators).
  type Block = {
    first: number;
    last: number;
    sum: number;
    count: number;
    height: number;
  };
  const blocks: Block[] = [];
  const offsets: number[] = [];
  sorted.forEach((item, index) => {
    let block: Block = {
      first: index,
      last: index,
      sum: item.y - item.h / 2,
      count: 1,
      height: item.h,
    };
    offsets[index] = 0;
    for (;;) {
      const previous = blocks.at(-1);
      if (!previous) break;
      const previousTop = previous.sum / previous.count;
      const top = block.sum / block.count;
      if (previousTop + previous.height + gap <= top) break;
      blocks.pop();
      const shift = previous.height + gap;
      for (let i = block.first; i <= block.last; i += 1) offsets[i] += shift;
      block = {
        first: previous.first,
        last: block.last,
        sum: previous.sum + block.sum - shift * block.count,
        count: previous.count + block.count,
        height: previous.height + gap + block.height,
      };
    }
    blocks.push(block);
  });
  const placed = new Map<K, number>();
  // Clamp the whole stack inside the lane: first push down from the top,
  // then up from the bottom (a stack taller than the lane keeps its top).
  const tops = blocks.map((block) => block.sum / block.count);
  let floor = top;
  blocks.forEach((block, index) => {
    tops[index] = Math.max(tops[index], floor);
    floor = tops[index] + block.height + gap;
  });
  let ceiling = bottom;
  for (let index = blocks.length - 1; index >= 0; index -= 1) {
    const block = blocks[index];
    tops[index] = Math.max(top, Math.min(tops[index], ceiling - block.height));
    ceiling = tops[index] - gap;
  }
  blocks.forEach((block, index) => {
    for (let i = block.first; i <= block.last; i += 1)
      placed.set(sorted[i].key, tops[index] + offsets[i] + sorted[i].h / 2);
  });
  return placed;
}

/* ---- Contrast floor ----------------------------------------------------
   Depth dims the points at the back of the sphere, but never below the
   alpha at which a colour still reaches 3:1 on the field's ground. */
export function parseHex(colour: string): [number, number, number] {
  const hex = colour.replace("#", "");
  const full =
    hex.length === 3
      ? hex
          .split("")
          .map((c) => c + c)
          .join("")
      : hex.slice(0, 6);
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as [
    number,
    number,
    number,
  ];
}

/** `colour` at `alpha` painted over `ground`, as the opaque sRGB it makes. */
export function mixOver(colour: string, ground: string, alpha: number) {
  const c = parseHex(colour);
  const g = parseHex(ground);
  return c.map((value, i) => Math.round(g[i] + (value - g[i]) * alpha)) as [
    number,
    number,
    number,
  ];
}

function luminance([r, g, b]: [number, number, number]) {
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrastRatio(
  a: [number, number, number],
  b: [number, number, number],
) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** The least alpha (to 0.01, rounded up) at which `colour` over `ground` reaches `ratio`. */
export function alphaFloor(
  colour: string,
  ground = OBSERVATORY_GROUND,
  ratio = 3.1,
) {
  const g = parseHex(ground);
  for (let step = 0; step <= 100; step += 1) {
    const alpha = step / 100;
    if (contrastRatio(mixOver(colour, ground, alpha), g) >= ratio) return alpha;
  }
  return 1;
}

/* ---- Easing ------------------------------------------------------------
   Script motion follows the CSS grammar: the morph reads --ease-standard
   and evaluates the same cubic-bezier the stylesheets use. */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number) {
  const bezier = (a: number, b: number, t: number) =>
    3 * a * (1 - t) ** 2 * t + 3 * b * (1 - t) * t ** 2 + t ** 3;
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let lo = 0;
    let hi = 1;
    let t = x;
    for (let i = 0; i < 30; i += 1) {
      const value = bezier(x1, x2, t);
      if (Math.abs(value - x) < 1e-5) break;
      if (value < x) lo = t;
      else hi = t;
      t = (lo + hi) / 2;
    }
    return bezier(y1, y2, t);
  };
}

/** A CSS `cubic-bezier(…)` string as a function; anything else gives the standard ease. */
export function parseCubicBezier(css: string) {
  const match =
    /cubic-bezier\(\s*([^,]+),\s*([^,]+),\s*([^,]+),\s*([^)]+)\)/.exec(css);
  const values = match ? match.slice(1).map(Number) : [];
  return values.length === 4 && values.every(Number.isFinite)
    ? cubicBezier(values[0], values[1], values[2], values[3])
    : cubicBezier(0.2, 0, 0, 1);
}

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
  evidenceLayers: {
    id: string;
    label: string;
    count: number;
    height: number;
  }[];
}

const palette = [
  "#f2c27b",
  "#8bcccb",
  "#edb692",
  "#aaa5e1",
  "#8fbbea",
  "#d3dfb8",
  "#d7b2cd",
  "#91c9a5",
  "#d4c491",
  "#93b7b1",
  "#c8cce0",
  "#d8ae9b",
  "#b6c67e",
  "#b3b7c8",
  "#929f9e",
];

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
      "Four categorical planes separate the supplied evidence statuses. Every point remains one catalog record; color still identifies its domain. Plane order is not a confidence ranking or performance score.",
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
    const color = palette[groupIndex % palette.length];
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
        matrix: [-1.05, matrixY, 0],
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
  return { nodes, groups, evidenceLayers };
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

import type { Benchmark } from "./catalog";
import { domains } from "../data/ontology";

export type GalaxyPosition = [number, number, number];

export interface GalaxySystem {
  id: string;
  label: string;
  shortLabel: string;
  color: string;
  position: GalaxyPosition;
  radius: number;
  count: number;
}

export interface GalaxyPlanet {
  id: string;
  domainId: string;
  position: GalaxyPosition;
  radius: number;
  reportOnly: boolean;
}

export interface GalaxyLayout {
  systems: GalaxySystem[];
  planets: GalaxyPlanet[];
}

function hash(value: string) {
  let result = 2166136261;
  for (const character of value) {
    result ^= character.charCodeAt(0);
    result = Math.imul(result, 16777619);
  }
  return (result >>> 0) / 4294967295;
}

/** Build from the complete catalog; filter the result, never recompute positions. */
export function buildGalaxyLayout(records: Benchmark[]): GalaxyLayout {
  const groups = new Map<string, Benchmark[]>();
  for (const record of records) {
    const id = record.classification.primaryDomain;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id)!.push(record);
  }
  const knownIds = new Set(domains.map((domain) => domain.id as string));
  const definitions = [
    ...domains,
    ...[...groups.keys()]
      .filter((id) => !knownIds.has(id))
      .sort()
      .map((id) => ({
        id,
        label: "Unresolved identity",
        shortLabel: "Unresolved",
        color: "#bcc9d8",
      })),
  ];
  const planets: GalaxyPlanet[] = [];
  const systems = definitions.map((definition, index): GalaxySystem => {
    const members = [...(groups.get(definition.id) || [])].sort((a, b) =>
      a.id.localeCompare(b.id),
    );
    const arm = index % 3;
    const tier = Math.floor(index / 3);
    const angle = (arm * Math.PI * 2) / 3 + tier * 0.66 - 0.45;
    const distance = 13.5 + tier * 8.6;
    const position: GalaxyPosition = [
      Math.cos(angle) * distance,
      Math.sin(angle * 2) * 1.5,
      Math.sin(angle) * distance,
    ];
    const radius = Math.min(
      7.6,
      Math.max(3.1, Math.sqrt(members.length) * 0.78),
    );
    const phase = hash(definition.id) * Math.PI * 2;
    members.forEach((record, rank) => {
      const localAngle = rank * 2.399963229728653 + phase;
      const orbit = 1.4 + Math.sqrt((rank + 0.5) / members.length) * radius;
      planets.push({
        id: record.id,
        domainId: definition.id,
        position: [
          position[0] + Math.cos(localAngle) * orbit,
          position[1] + (hash(record.id) - 0.5) * 2.5,
          position[2] + Math.sin(localAngle) * orbit,
        ],
        radius: 0.31,
        reportOnly: record.verification_status === "report-only",
      });
    });
    return { ...definition, position, radius, count: members.length };
  });
  return { systems, planets };
}

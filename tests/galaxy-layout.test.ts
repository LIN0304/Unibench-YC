import { describe, expect, it } from "vitest";
import { benchmarks, byId } from "../src/lib/catalog";
import type { Benchmark } from "../src/lib/catalog";
import { domains } from "../src/data/ontology";
import { buildGalaxyLayout } from "../src/lib/galaxyLayout";

const layout = buildGalaxyLayout(benchmarks);

describe("benchmark galaxy identity and geometry", () => {
  it("places every recovered record exactly once in its actual primary domain", () => {
    expect(layout.planets).toHaveLength(527);
    expect(new Set(layout.planets.map((planet) => planet.id))).toEqual(
      new Set(benchmarks.map((record) => record.id)),
    );
    expect(layout.systems).toHaveLength(domains.length + 1);
    expect(
      layout.systems.reduce((total, system) => total + system.count, 0),
    ).toBe(527);
    for (const planet of layout.planets)
      expect(planet.domainId).toBe(
        byId.get(planet.id)!.classification.primaryDomain,
      );
    for (const system of layout.systems)
      expect(system.count).toBe(
        layout.planets.filter((planet) => planet.domainId === system.id).length,
      );
  });

  it("keeps unresolved identities explicit and preserves report-only evidence encoding", () => {
    const unresolved = layout.systems.find(
      (system) => system.id === "unresolved",
    )!;
    expect(unresolved.count).toBe(5);
    expect(unresolved.label).toBe("Unresolved identity");
    expect(
      layout.planets
        .filter((planet) => planet.reportOnly)
        .map((planet) => planet.id)
        .sort(),
    ).toEqual(
      benchmarks
        .filter((record) => record.verification_status === "report-only")
        .map((record) => record.id)
        .sort(),
    );
  });

  it("produces deterministic finite geometry independent of incoming record order", () => {
    expect(buildGalaxyLayout([...benchmarks].reverse())).toEqual(layout);
    expect(
      new Set(layout.planets.map((planet) => planet.position.join(","))).size,
    ).toBe(527);
    for (const object of [...layout.planets, ...layout.systems]) {
      expect(object.position).toHaveLength(3);
      expect(object.position.every(Number.isFinite)).toBe(true);
      expect(Number.isFinite(object.radius)).toBe(true);
      expect(object.radius).toBeGreaterThan(0);
    }
  });

  it("uses equal planet size instead of inventing a model-performance magnitude", () => {
    expect(new Set(layout.planets.map((planet) => planet.radius)).size).toBe(1);
    const systems = new Map(
      layout.systems.map((system) => [system.id, system]),
    );
    for (const planet of layout.planets) {
      const system = systems.get(planet.domainId)!;
      const planarDistance = Math.hypot(
        planet.position[0] - system.position[0],
        planet.position[2] - system.position[2],
      );
      expect(planarDistance).toBeLessThanOrEqual(system.radius + 1.4);
    }
  });

  it("handles empty catalogs and preserves an unfamiliar primary identity without losing the record", () => {
    const empty = buildGalaxyLayout([]);
    expect(empty.planets).toEqual([]);
    expect(empty.systems.every((system) => system.count === 0)).toBe(true);
    const fixture: Benchmark = {
      ...benchmarks[0],
      id: "fixture-unknown",
      classification: {
        ...benchmarks[0].classification,
        primaryDomain: "unreviewed-fixture-domain",
      },
    };
    const unknown = buildGalaxyLayout([fixture]);
    expect(unknown.planets).toHaveLength(1);
    expect(unknown.planets[0].domainId).toBe("unreviewed-fixture-domain");
    expect(
      unknown.systems.find(
        (system) => system.id === "unreviewed-fixture-domain",
      ),
    ).toMatchObject({
      label: "Unresolved identity",
      count: 1,
    });
  });
});

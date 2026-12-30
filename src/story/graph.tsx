/*
 * The simple Benchmark graph. It is in a file of its own because it is the one
 * simple page that may load families.json, and only through import().
 */
import { useEffect, useMemo, useState } from "react";
import { benchmarks } from "../lib/catalog";
import recordFamilies from "../../data/benchmarks/record-families.json";
import { asOf, toCatalog, toReviews, toScores, total } from "./catalog";
import {
  SKILLS,
  domainInk,
  groupBy,
  num,
  recordCells,
  recordIndex,
} from "./cells";
import { chain, rows } from "./figures";
import { Pick } from "./results";
import type { Story, StoryGo } from "./types";

interface Released {
  date: string;
}
interface Part {
  label: string;
  records?: string[];
  released?: Released;
}
interface Family {
  id: string;
  label: string;
  domain: string;
  versionOrder?: string[];
  versions?: (Part & { id: string })[];
}

const familyOf = recordFamilies as unknown as Record<string, [string, string]>;
const when = (date?: string) => {
  if (!date) return "No date";
  const [y, m] = date.split("-");
  return m
    ? new Date(Date.UTC(+y, +m - 1)).toLocaleDateString("en-US", {
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      })
    : y;
};

export function useLineage(): Story {
  const [families, setFamilies] = useState<Family[]>([]);
  const [chosen, setChosen] = useState("");
  useEffect(() => {
    let on = true;
    void import("../../data/benchmarks/families.json").then((file) => {
      if (on) setFamilies(file.default.families as unknown as Family[]);
    });
    return () => {
      on = false;
    };
  }, []);
  return useMemo(() => {
    const sizes = groupBy(benchmarks, (b) => familyOf[b.id]?.[1]);
    const several = sizes.filter((g) => g.members.length > 1);
    // Families whose own maker numbered two versions or more, in order.
    const lines = families
      .map((f) => {
        const order = f.versionOrder ?? [];
        const versions = (f.versions ?? [])
          .filter((v) => order.includes(v.id))
          .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
        return { ...f, versions };
      })
      .filter((f) => f.versions.length > 1)
      .sort(
        (a, b) =>
          b.versions.length - a.versions.length ||
          a.label.localeCompare(b.label),
      );
    const line = lines.find((f) => f.id === chosen) ?? lines[0];
    const cells = [...recordCells];
    const chainOf = line?.versions.map((v, i) => {
      const record = v.records
        ?.map((id) => recordIndex.get(id))
        .find((n) => n !== undefined);
      // A version the catalog has no record of is a gap, drawn hollow.
      const index =
        record ??
        cells.push({
          name: `${line.label} ${v.label}`,
          note: "No record of its own in the catalog",
          color: domainInk(line.domain),
          hollow: true,
        }) - 1;
      return {
        index,
        label: v.label,
        value: when(v.released?.date),
        column: i,
        lane: 0,
        from: i ? [i - 1] : [],
        go: v.records?.[0]
          ? ({ to: "record", id: v.records[0] } as StoryGo)
          : undefined,
      };
    });
    const steps: Story["steps"] = [
      {
        title: "Tests come in families.",
        line: `${num(total)} records belong to ${num(sizes.length)} families. These are the largest.`,
        draw: rows(
          several
            .slice(0, 12)
            .map((g) => ({ label: g.key, members: g.members })),
        ),
      },
    ];
    if (line && chainOf)
      steps.push({
        title: `${line.label} keeps changing.`,
        line: "A score only counts for its own version.",
        draw: chain(chainOf),
        control: (
          <Pick label="Family" value={line.id} onChange={setChosen}>
            {lines.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </Pick>
        ),
      });
    return {
      cells,
      unit: "test",
      keys: SKILLS,
      steps,
      asOf,
      everything: "The full graph view.",
      next: [toCatalog, toReviews, toScores],
    };
  }, [families, chosen]);
}

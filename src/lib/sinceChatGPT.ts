/*
 * Every AI model that came out since ChatGPT, each counted once.
 *
 * The list is written by scripts/build-since.mjs from three places: the
 * release ledger, the models Epoch AI tested, and ChatGPT itself, the first.
 * From the day it was written on, the live list (liveModels.ts) adds what
 * reached a public API since. The rules, the same for all of them:
 * - sizes of one model that came out together are one release;
 * - a preview and the finished model are one release, on its first day;
 * - a dated snapshot, a mode or a host's own copy is not a release;
 * - a model nobody outside can use is not in it (publicModels.ts).
 */
import file from "../../data/releases/since-chatgpt.json";
import type { LiveModel } from "./liveModels";
import { isHeld } from "./publicModels";

export interface Release {
  name: string;
  maker: string;
  /** "2026-12-21", or "2026-08" where only the month is known. */
  date: string;
  /** Days from the epoch; a month stands on its last day it can mean. */
  day: number;
  /** Who says so; empty where it is Epoch AI's list. */
  source: string;
  /** The day has one source we could not check again. */
  loose?: boolean;
  /** Added by the live list, not yet in ours. */
  live?: boolean;
}

export const FIRST_DAY = "2022-11-30";
/** The companies whose own pages were gone through, by the site's names. */
const NAMES: Record<string, string> = {
  SpaceXAI: "xAI",
  "Thinking Machines Lab": "Thinking Machines",
  "Microsoft Research": "Microsoft",
};
export const makerName = (maker: string) => {
  const [first] = maker.split(",");
  return NAMES[first] ?? first;
};

const SIZES = /[\s-]*\b(\d+x)?\d+(\.\d+)?[bm]\b([\s-]*a\d+b\b)?/gi;
const LOOSE = /preview|beta|early access/i;
/** The name without its sizes: "Qwen3-235B-A22B" is a size of "Qwen3". */
export const sizeless = (name: string) => name.replace(SIZES, "").trim();

/** What a name comes down to, however a list spells it. */
export function baseOf(name: string, maker: string): string {
  return name
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(new RegExp(`^${maker.toLowerCase().split(" ")[0]}\\b`), " ")
    .replace(/\b(preview|beta|early access|open weights|free|latest)\b/g, " ")
    .replace(/[\s-]+(20\d\d-\d\d-\d\d|(0[1-9]|1[0-2])[0-3]\d)(?=\s*$)/, " ")
    .replace(/([a-z])[\s-]+(?=\d)/g, "$1")
    .replace(/[^a-z0-9.]+/g, "");
}
export function dayOf(date: string): number {
  if (date.length > 7) return Date.parse(`${date}T00:00:00Z`) / 86_400_000;
  const [year, month] = date.split("-").map(Number);
  return Date.UTC(year, month, 0) / 86_400_000;
}

/** Sizes this many days apart still came out together. */
const TOGETHER = 60;

/** One line for each release, on its first day, oldest first. */
export function onceEach(list: readonly Release[]): Release[] {
  const kept: Release[] = [];
  /** Every full name a kept line stands for. */
  const names: Set<string>[] = [];
  const at = new Map<string, number[]>();
  for (const one of [...list].sort((a, b) => a.day - b.day)) {
    if (one.date < FIRST_DAY || isHeld(one.name)) continue;
    const key = `${one.maker}/${baseOf(sizeless(one.name), one.maker)}`;
    const same = at.get(key) ?? [];
    const own = same.find(
      (i) =>
        one.day - kept[i].day <= TOGETHER ||
        names[i].has(baseOf(one.name, one.maker)),
    );
    if (own === undefined) {
      at.set(key, [...same, kept.length]);
      kept.push(one);
      names.push(new Set([baseOf(one.name, one.maker)]));
      continue;
    }
    const first = kept[own];
    names[own].add(baseOf(one.name, one.maker));
    const [was, is] = [first, one].map(({ name }) => baseOf(name, one.maker));
    // The finished name wins over the preview's; the first day stays.
    if (was === is) {
      if (LOOSE.test(first.name) && !LOOSE.test(one.name))
        kept[own] = { ...first, name: one.name };
    } else kept[own] = { ...first, name: sizeless(first.name) };
  }
  return kept;
}

export const readAt = file.readAt;
export const surveyedThrough = file.surveyedThrough;
export const releases: Release[] = file.releases.map((line) => {
  const [date, maker, name, source, loose] = line.split("|");
  return {
    name,
    maker,
    date,
    day: dayOf(date),
    source,
    ...(loose ? { loose: true } : {}),
  };
});
/** Companies with a release of their own here; the live list keeps to them. */
const known = new Set(releases.map(({ maker }) => maker));

/** Our list and whatever the live one has that is newer than our survey. */
export function withLive(models: readonly LiveModel[] | undefined): Release[] {
  if (!models?.length) return releases;
  const since = dayOf(surveyedThrough);
  const fresh = models.flatMap((model): Release[] => {
    const maker = makerName(model.company);
    const day = model.since ? dayOf(model.since.slice(0, 10)) : 0;
    if (day <= since || !known.has(maker)) return [];
    // A closed model on a maker's own list is not open until OpenRouter has it.
    if (isHeld(model.name, model.id) && !model.from.includes("openrouter"))
      return [];
    return [
      {
        name: model.name.replace(/ \([^)]*\)$/, ""),
        maker,
        date: model.since!.slice(0, 10),
        day,
        source: model.url,
        live: true,
      },
    ];
  });
  return onceEach([...releases, ...fresh]);
}

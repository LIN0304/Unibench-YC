/** Frontier Pulse chapters, as titled by scripts/pulse-session-hooks.py. */
export const pulseChapters = [
  { act: 0, id: "opening", name: "Field", title: "Not a score. A system." },
  {
    act: 1,
    id: "origins",
    name: "Origins",
    title: "Everything starts somewhere.",
  },
  {
    act: 2,
    id: "absence",
    name: "Absence",
    title: "Read between the numbers.",
  },
  {
    act: 3,
    id: "context",
    name: "Context",
    title: "Look closer. Then decide.",
  },
  { act: 4, id: "compare", name: "Compare", title: "Beyond the leaderboard." },
  { act: 5, id: "lineage", name: "Lineage", title: "A number is not enough." },
  { act: 6, id: "workflow", name: "Workflow", title: "Intention into action." },
  {
    act: 7,
    id: "horizon",
    name: "Scenario",
    title: "Change the assumptions. See the consequences.",
  },
] as const;

/**
 * The chapter a Frontier Pulse link such as `/pulse#v=4&act=compare` opens, if
 * any. Links saved while the story stood at "/" have no path.
 */
export function chapterForHref(href: string) {
  const hash = /^\/(?:pulse)?#(.*)$/.exec(href)?.[1] ?? "";
  const act = hash ? new URLSearchParams(hash).get("act") : null;
  return pulseChapters.find((c) => c.id === act) ?? null;
}

/** The chapter, report and cell a Frontier Pulse place (`#v=4&act=…`) names. */
export function pulseHashState(hash: string) {
  if (!hash.startsWith("#v=4&") || hash.length > 6000) return null;
  const params = new URLSearchParams(hash.slice(1));
  const chapter = pulseChapters.find((c) => c.id === params.get("act"));
  if (!chapter) return null;
  return {
    chapter,
    report: params.get("report") || null,
    cell: params.get("cell") || null,
  };
}

/** Where the journal integration saves the reader's place (same tab, same origin). */
const SESSION_KEY = "unibench.pulse.workspace.v1";

export interface PulsePlace {
  hash: string;
  chapter: (typeof pulseChapters)[number];
}

/** The chapter a reader left Frontier Pulse on in this tab, if any. */
export function readPulsePlace(
  storage: Pick<Storage, "getItem"> | null = safeSession(),
): PulsePlace | null {
  if (!storage) return null;
  try {
    const saved = JSON.parse(storage.getItem(SESSION_KEY) || "null");
    const hash = saved?.hash;
    if (typeof hash !== "string" || !hash.startsWith("#v=4&")) return null;
    const act = new URLSearchParams(hash.slice(1)).get("act");
    const chapter = pulseChapters.find((c) => c.id === act);
    return chapter && chapter.act > 0 ? { hash, chapter } : null;
  } catch {
    return null;
  }
}

function safeSession() {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

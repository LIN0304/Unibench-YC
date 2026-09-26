/**
 * Local "pick up where you left off" memory for the Overview: the last
 * reports, models and journal posts a reader opened, and the newest report
 * they have already seen. Browser storage only; nothing leaves the device.
 */

export type ResumeItem =
  | { kind: "report"; id: string; label: string }
  | { kind: "model"; id: string; label: string }
  | { kind: "post"; id: string; label: string };

const RESUME_KEY = "unibench-resume-v1";
const SEEN_KEY = "unibench-seen-latest-v1";
const LIMIT = 4;

type Store = Pick<Storage, "getItem" | "setItem">;

const local = (): Store | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

const valid = (item: unknown): item is ResumeItem => {
  const value = item as ResumeItem;
  return (
    Boolean(value) &&
    ["report", "model", "post"].includes(value.kind) &&
    typeof value.id === "string" &&
    typeof value.label === "string"
  );
};

export function readResume(store: Store | null = local()): ResumeItem[] {
  try {
    const parsed = JSON.parse(store?.getItem(RESUME_KEY) || "[]");
    return Array.isArray(parsed) ? parsed.filter(valid).slice(0, LIMIT) : [];
  } catch {
    return [];
  }
}

export function recordResume(item: ResumeItem, store: Store | null = local()) {
  const next = [
    item,
    ...readResume(store).filter(
      (i) => i.kind !== item.kind || i.id !== item.id,
    ),
  ].slice(0, LIMIT);
  try {
    store?.setItem(RESUME_KEY, JSON.stringify(next));
  } catch {
    /* Resuming is a convenience; the workspace works without storage. */
  }
}

/** The newest report id this reader had already seen, or null on a first visit. */
export function readSeenLatest(store: Store | null = local()): string | null {
  try {
    return store?.getItem(SEEN_KEY) ?? null;
  } catch {
    return null;
  }
}

export function markSeenLatest(
  latestId: string,
  store: Store | null = local(),
) {
  try {
    store?.setItem(SEEN_KEY, latestId);
  } catch {
    /* Without storage every visit is treated as a first visit. */
  }
}

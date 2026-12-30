/*
 * How much a page shows: "simple", a short picture story, or "full", the
 * whole workspace. The address says which, so a shared link opens as sent;
 * the reader's own choice is remembered in this browser.
 */
export type Depth = "simple" | "full";
const KEY = "unibench-depth";

export function readDepth(params: URLSearchParams, hash = ""): Depth {
  const asked = params.get("depth");
  if (asked === "simple" || asked === "full") return asked;
  // A link to a chapter of the first Pulse studio, which stands in full only.
  if (params.get("view") === "continuum" && /[#&]act=/.test(hash))
    return "full";
  // A link to one exact report, record or filter needs the page that shows it.
  // `3d` only says how the pictures are painted (pulse/carries.ts).
  const plain =
    params.get("view") === "model" ? ["view", "3d", "model"] : ["view", "3d"];
  if ([...params.keys()].some((key) => !plain.includes(key))) return "full";
  try {
    return localStorage.getItem(KEY) === "full" ? "full" : "simple";
  } catch {
    return "simple";
  }
}

export function keepDepth(depth: Depth) {
  try {
    localStorage.setItem(KEY, depth);
  } catch {
    /* The choice still holds for this page. */
  }
}

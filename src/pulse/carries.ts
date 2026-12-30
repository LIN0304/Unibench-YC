/*
 * Whether this device can carry the solid picture (solid.ts, in Three.js).
 * A graphics chip can; a processor that plays the part of one cannot, and it
 * gets the light painter (marks.ts), which draws the same cells flat.
 * `?3d=on` and `?3d=off` settle it by hand, for tests and for a look.
 */
const asked = () => new URLSearchParams(window.location.search).get("3d");
/** Asked for by hand, it keeps its full sharpness however slow it is. */
export const insists = () => asked() === "on";
export function carries() {
  if (asked()) return insists();
  const link = (navigator as { connection?: { saveData?: boolean } })
    .connection;
  if (link?.saveData) return false;
  const probe = document.createElement("canvas").getContext("webgl2");
  if (!probe) return false;
  const info = probe.getExtension("WEBGL_debug_renderer_info");
  const chip = String(
    probe.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : probe.RENDERER),
  );
  probe.getExtension("WEBGL_lose_context")?.loseContext();
  return !/swiftshader|llvmpipe|software|basic render/i.test(chip);
}

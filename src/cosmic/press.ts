/*
 * What a press looks like, on every button and link of the site: it gives way
 * under the finger, a flat light opens from the point it was touched, and it
 * springs back when it is let go. One listener per document; a page adds
 * nothing. The press moves `scale` alone, so whatever else moves the control
 * (its place, a reveal) is left to it.
 */
import { prefersReducedMotion, reducedMotionQuery } from "../lib/motion";

const PRESSED = "button, a[href], summary, [role=button]";
const IN = "cubic-bezier(0.2, 0, 0, 1)";
/** A spring, let go: once past its rest by a fifth, then still. */
const SPRING =
  "linear(0, 0.35 11%, 0.78 22%, 1.06 34%, 1.16 43%, 1.13 53%, 1.01 68%, 0.975 79%, 0.992 90%, 1)";
const INK = "rgb(255 241 228 / 0.2)";

/** The same few px at every size: an icon gives more of itself than a row. */
export const squeeze = (w: number, h: number) =>
  1 - Math.min(0.08, Math.max(0.012, 7 / Math.max(w, h, 1)));

interface Held {
  el: HTMLElement;
  down: Animation;
  light: HTMLElement;
  small: number;
}

function lightAt(el: HTMLElement, x: number, y: number): HTMLElement {
  const doc = el.ownerDocument;
  const box = el.getBoundingClientRect();
  const look = doc.defaultView!.getComputedStyle(el);
  const light = doc.createElement("i");
  light.setAttribute("aria-hidden", "true");
  light.dataset.press = "";
  light.style.cssText = `position:fixed;left:0;top:0;z-index:2147483000;width:${box.width}px;height:${box.height}px;border-radius:${look.borderRadius};corner-shape:${look.getPropertyValue("corner-shape") || "round"};overflow:hidden;pointer-events:none;contain:strict`;
  // Something modal covers everything outside it.
  (el.closest("dialog[open]") ?? doc.body).append(light);
  const at = light.getBoundingClientRect();
  light.style.left = `${box.left - at.left}px`;
  light.style.top = `${box.top - at.top}px`;
  const [px, py] = [x - box.left, y - box.top];
  const reach = Math.hypot(
    Math.max(px, box.width - px),
    Math.max(py, box.height - py),
  );
  const disc = doc.createElement("i");
  disc.style.cssText = `position:absolute;left:${px - reach}px;top:${py - reach}px;width:${reach * 2}px;height:${reach * 2}px;border-radius:50%;background:${INK}`;
  light.append(disc);
  disc.animate(
    { scale: ["0.12", "1"] },
    { duration: 380, easing: "cubic-bezier(0.16, 1, 0.3, 1)", fill: "both" },
  );
  return light;
}

/** Gives every control in `doc` its press. Returns how to take it back. */
export function pressable(doc: Document = document) {
  let held: Held | null = null;
  const springs = new Set<Animation>();

  const press = (el: HTMLElement, x: number, y: number) => {
    release();
    if (prefersReducedMotion() || el.matches(":disabled, [aria-disabled=true]"))
      return;
    const look = doc.defaultView!.getComputedStyle(el);
    // A word in a line of text is not a thing that gives way.
    if (look.display === "inline") return;
    const small = squeeze(el.offsetWidth, el.offsetHeight);
    const light = lightAt(el, x, y);
    const [down] = [el, light].map((one) =>
      one.animate(
        { scale: ["1", `${small}`] },
        { duration: 110, easing: IN, fill: "forwards" },
      ),
    );
    held = { el, small, down, light };
  };

  const release = () => {
    if (!held) return;
    const { el, down, light, small } = held;
    held = null;
    // From wherever a quick tap left it.
    const now = Number(doc.defaultView!.getComputedStyle(el).scale) || small;
    down.cancel();
    const back = el.animate(
      { scale: [`${Math.min(now, 1 - (1 - small) * 0.6)}`, "1"] },
      { duration: 460, easing: SPRING },
    );
    const fade = light.animate(
      { scale: "1", opacity: "0" },
      { duration: 340, easing: "ease-out", fill: "forwards" },
    );
    springs.add(back).add(fade);
    back.onfinish = back.oncancel = () => springs.delete(back);
    fade.onfinish = () => {
      springs.delete(fade);
      light.remove();
    };
  };
  // Motion was turned off, perhaps by this very press: it is still at once.
  const query = reducedMotionQuery();
  const settle = () => {
    if (!prefersReducedMotion()) return;
    release();
    for (const spring of springs) spring.finish();
  };

  const down = (event: PointerEvent) => {
    if (event.button !== 0) return;
    const el = (event.target as Element | null)?.closest?.<HTMLElement>(
      PRESSED,
    );
    if (el && "offsetWidth" in el) press(el, event.clientX, event.clientY);
  };
  const key = (event: KeyboardEvent) => {
    if (event.repeat || (event.key !== "Enter" && event.key !== " ")) return;
    const el = event.target as HTMLElement;
    if (!el.matches?.(PRESSED) || !("offsetWidth" in el)) return;
    const box = el.getBoundingClientRect();
    press(el, box.left + box.width / 2, box.top + box.height / 2);
  };
  const on: [string, (event: never) => void][] = [
    ["pointerdown", down],
    ["pointerup", release],
    ["pointercancel", release],
    ["dragstart", release],
    ["keydown", key],
    ["keyup", release],
  ];
  const how = { capture: true, passive: true };
  for (const [name, act] of on)
    doc.addEventListener(name, act as EventListener, how);
  query.addEventListener("change", settle);
  return () => {
    release();
    query.removeEventListener("change", settle);
    for (const [name, act] of on)
      doc.removeEventListener(name, act as EventListener, how);
  };
}

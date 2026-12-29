/*
 * A large orange number in pixel alloy (pixelAlloy.ts). It is as high as the
 * type it stands in for, so a page sizes it with font-size. Its plates come
 * together once when it is first seen, and a glint passes over it then, when
 * it is pointed at, and now and again while the reader is there. The number
 * itself stays in the page as text; a sign the set does not have leaves it
 * in plain type.
 */
import { useLayoutEffect, useRef } from "react";
import { prefersReducedMotion } from "../lib/motion";
import { GLINT, ROWS, grain, plate, plates } from "./pixelAlloy";
import "./pixel-number.css";

const JOIN_MS = 760;
const PASS_MS = 1100;
const AGAIN_MS = 7000;
/** A digit is this much of its type's size. */
const CAP = 0.74;

export function PixelNumber({ children: text }: { children: string }) {
  const root = useRef<HTMLSpanElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  /** When its plates began to come together. */
  const began = useRef(0);
  const set = plates(text);

  useLayoutEffect(() => {
    const [own, sheet] = [root.current, canvas.current];
    const ink = sheet?.getContext("2d");
    if (!own || !sheet || !ink || !set) return;
    let frame = 0;
    let timer = 0;
    let seen = false;
    let passing = 0;
    let glint: number = GLINT[0];
    // A number that counts up changes its text on the way.
    const come = (now: number) =>
      began.current ? Math.min(1, (now - began.current) / JOIN_MS) : 0;
    let p = prefersReducedMotion() ? 1 : come(performance.now());

    const draw = () => {
      const zoom = own.getBoundingClientRect().width / own.offsetWidth || 1;
      const ratio = Math.min(4, (window.devicePixelRatio || 1) * zoom);
      const size = parseFloat(getComputedStyle(own).fontSize);
      // Whole device pixels, so that every plate has four sharp edges.
      const step = Math.max(1, Math.round((size * CAP * ratio) / ROWS));
      const gap = step > 3 ? Math.max(1, Math.round(step * 0.12)) : 0;
      const [w, h] = [set.w * step - gap, set.h * step - gap];
      if (sheet.width !== w || sheet.height !== h) {
        sheet.width = w;
        sheet.height = h;
        sheet.style.width = `${w / ratio}px`;
        sheet.style.height = `${h / ratio}px`;
        sheet.style.marginBottom = `${((ROWS - set.h) * step) / ratio}px`;
      }
      ink.clearRect(0, 0, w, h);
      const hair = Math.max(1, ratio * 0.5);
      set.at.forEach(([x, y], i) => {
        const [u, v] = [x / set.w, y / (ROWS - 1)];
        // Left to right, a little out of turn.
        const own = Math.min(
          1,
          Math.max(0, (p * 1.6 - u * 0.35 - grain(i) * 0.25) / 0.6),
        );
        if (own <= 0) return;
        const side = (step - gap) * (0.3 + 0.7 * own);
        const mid = (step - gap) / 2;
        ink.globalAlpha = own < 1 ? 0.35 + 0.65 * own : 1;
        plate(
          ink,
          x * step + mid,
          y * step + mid,
          own < 1 ? side : step - gap,
          hair,
          u,
          Math.min(1, v),
          i,
          own < 1 ? u + v * 0.3 + (own - 0.3) * 0.12 : glint,
        );
      });
      ink.globalAlpha = 1;
    };
    const run = (now: number) => {
      frame = 0;
      if (!seen) return;
      if (p < 1) {
        began.current ||= now;
        p = come(now);
        if (p === 1) passing = now;
      }
      if (passing) {
        const t = Math.min(1, (now - passing) / PASS_MS);
        glint = GLINT[0] + (GLINT[1] - GLINT[0]) * t;
        if (t === 1) {
          passing = 0;
          timer = window.setTimeout(pass, AGAIN_MS);
        }
      }
      draw();
      if (p < 1 || passing) frame = requestAnimationFrame(run);
    };
    const go = () => {
      frame ||= requestAnimationFrame(run);
    };
    const pass = () => {
      if (!seen || passing || p < 1 || document.hidden) return;
      if (prefersReducedMotion()) return;
      window.clearTimeout(timer);
      passing = performance.now();
      go();
    };
    draw();
    const eye = new IntersectionObserver(([part]) => {
      seen = part.isIntersecting;
      if (!seen) return;
      if (p < 1) go();
      else pass();
    });
    eye.observe(own);
    const room = new ResizeObserver(draw);
    room.observe(own);
    own.addEventListener("pointerenter", pass);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      eye.disconnect();
      room.disconnect();
      own.removeEventListener("pointerenter", pass);
    };
  }, [set]);

  if (!set) return <>{text}</>;
  return (
    <span className="px-number" ref={root}>
      <span className="px-text">{text}</span>
      <canvas ref={canvas} aria-hidden="true" />
    </span>
  );
}

/** A value with its figures in pixel alloy and its unit in type beside them. */
export function PixelValue({ children }: { children: string }) {
  const [, figures, unit] = children.match(/^([-$\d.,+]*)(.*)$/)!;
  return (
    <span className="px-value">
      {figures && <PixelNumber>{figures}</PixelNumber>}
      {unit && <small>{unit}</small>}
    </span>
  );
}

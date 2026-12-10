// The story backdrop (SPEC §2.5, D-4, D-30; docs/COSMIC.md § Backdrop and
// § Forge): the matter behind a story band — the Overview hero (the ASCII
// forge, or the 2D field when the forge is not allowed), the Model releases
// intro and the Journal masthead (the 2D field). At most one per page.
//
// This host is the eager part and stays small: the field and the forge are
// lazy chunks (`cosmic-field`, `cosmic-forge`), loaded only when a page
// mounts a backdrop; three.js loads only inside the forge's worker
// (forge/worker.ts), never on the page. It owns:
//   - the clock: frames come from the shared cosmic loop (useMotionFrame),
//     velocity from the scroll engine (subscribeScroll); a scroll-geared
//     flow clock (adapted from LIN0304/ray-blog app/cosmic-scale/fx/gear.ts
//     @42a3fb2, same owner) idles at FLOW_IDLE s per s and surges with scroll;
//   - the rest rule (D-4): it runs while there is input and SETTLES to a
//     still frame SETTLE_MS after the last scroll or pointer input; it also
//     stops while the document is hidden or the band is off screen; under
//     reduced motion (the system or the dashboard switch) it draws one still
//     frame and never starts the loop;
//   - pacing: at most 15 frames per second at rest (IDLE_FRAME_MS), 30
//     while the pointer trail is live, 60 while scrolling;
//   - the reading contract: every [data-fx-exclude] element in the band
//     (the backdrop's parent) is a copy rect the matter gives way to, and
//     the field caps the matter under it at .12 alpha; copy that arrives or
//     moves later (async words, a relayout, a heading that rides the
//     scroll) is re-measured on the next drawn frame, never more often;
//   - the forge rule (D-30): the forge runs only with WebGL, without
//     Save-Data, on more than 4 cores, and while its frames stay inside
//     FORGE_BUDGET_MS; otherwise the 2D field draws the same atom.
// It consumes only data the page passes in: beacons (real items), rain
// tokens (real names) and the atom's counts (score dataset files, source
// reports). The canvas is aria-hidden; the page says the same in text.

import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { useReducedMotion } from "../lib/motion";
import { subscribeScroll } from "./motion/scrollEngine";
import { useMotionFrame } from "./motion/useMotionFrame";
import type { Field } from "./field/runtime";
import type {
  AtomCounts,
  Beacon,
  FieldLayer,
  FrameState,
  Rect,
} from "./field/types";
import type { Forge, ForgeCounts } from "./forge/runtime";

export type { AtomCounts, Beacon, FieldLayer } from "./field/types";

/** Still frame this long after the last scroll or pointer input (D-4). */
export const SETTLE_MS = 8000;
/**
 * At rest the field draws at most every this many ms (15 fps; SPEC §2.5
 * allows 30). Idle matter moves under a pixel a frame (the flow clock idles
 * at FLOW_IDLE), so more frames add nothing to see; fewer frames are fewer
 * main-thread tasks for a busy machine to stretch past the 50ms line (the
 * backdrop spec's §7 passed in every full run at this rate, and failed some
 * at 30 fps under the same load).
 */
export const IDLE_FRAME_MS = 66;
/** While the pointer trail is live, at most every this many ms (30 fps). */
export const TRAIL_FRAME_MS = 33;
/** Backing-store ratio cap (SPEC §2.5 budgets). */
export const MAX_DPR = 1.5;
/** A forge frame over this many main-thread ms (median) fails the budget. */
export const FORGE_BUDGET_MS = 16;
/** Frames the forge is timed over before the budget is judged. */
export const FORGE_PROBE_FRAMES = 12;
/**
 * The second half of the budget: a glyph pass is sliced (≤ 2 ms a frame),
 * so a slow machine shows as a world that lags rather than a slow frame.
 * Over the first FORGE_PASS_PROBE passes, a median above this many frames
 * a pass (2 s at the idle rate) fails the budget too.
 */
export const FORGE_PASS_FRAMES_MAX = 30;
export const FORGE_PASS_PROBE = 3;
/** Flow clock: seconds of flow per second at rest, per |velocity|, per px. */
export const FLOW_IDLE = 0.25;
export const FLOW_SPEED_GAIN = 2.5;
export const FLOW_DIST_GAIN = 1 / 300;
const COMPACT_WIDTH = 860;
/** A releasable band gives up its canvas this long after leaving the view. */
export const RELEASE_AFTER_MS = 600;

export type BackdropVariant = "forge" | "field";
/** Why the forge did not run (D-30); null when it runs or was not asked for. */
export type ForgeVeto = "save-data" | "cores" | "webgl" | "budget" | null;

export type CosmicBackdropProps = {
  variant: BackdropVariant;
  /** Field layers; the default follows the variant (see defaultLayers). */
  layers?: readonly FieldLayer[];
  /** Real items marked as beacons (≤ 12 drawn). */
  beacons?: readonly Beacon[];
  /** Real words the cipher rain spells (the Journal's category names). */
  rainTokens?: readonly string[];
  /** The atom's real counts: rings = score dataset files, electrons = source reports. */
  atom?: AtomCounts;
  /** Band height (px or any CSS length); default: the parent's full height. */
  height?: number | string;
  /** Called each time the backdrop comes to rest (and after a reduced still frame). */
  onSettle?: () => void;
  /**
   * Release the canvas while the band is off screen (SPEC §2.5, Model
   * releases intro): the field is disposed and its canvas leaves the DOM
   * once the band has been out of view for RELEASE_AFTER_MS, and is built
   * again when the band comes back.
   */
  release?: boolean;
  className?: string;
};

/** The forge's environment veto, before WebGL is even tried (D-30). */
export function forgeVeto(env: {
  saveData?: boolean;
  cores?: number;
}): ForgeVeto {
  if (env.saveData) return "save-data";
  if (typeof env.cores === "number" && env.cores <= 4) return "cores";
  return null;
}

/** The layers a backdrop draws when the page names none. */
export function defaultLayers(
  variant: BackdropVariant,
  forgeLive: boolean,
  rain: boolean,
): FieldLayer[] {
  if (variant === "forge")
    return forgeLive
      ? ["stars", "trail"]
      : ["stars", "nebula", "constellation", "trail"];
  if (rain) return ["stars", "rain"];
  return ["stars", "horizon", "constellation"];
}

/** Advances the flow clock by one frame; returns the new value. */
export function advanceFlow(
  flow: number,
  dtSeconds: number,
  velocity: number,
  scrolledPx: number,
): number {
  const dt = dtSeconds > 0 ? Math.min(0.1, dtSeconds) : 0;
  return (
    flow +
    dt * (FLOW_IDLE + FLOW_SPEED_GAIN * Math.abs(velocity)) +
    Math.min(400, Math.abs(scrolledPx)) * FLOW_DIST_GAIN
  );
}

/** Resolves in a later task, so the work before and after it are two tasks. */
const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Median of a list of numbers (the forge's budget probe). */
export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

type Engine = {
  field: Field | null;
  forge: Forge | null;
  state: FrameState;
  startedAt: number;
  lastInput: number;
  lastFrameT: number;
  lastDraw: number;
  lastScrollY: number;
  vel: number;
  probe: number[];
  /** Frames per whole glyph pass of the forge's first passes. */
  passProbe: number[];
  /** The forge's paint count when the pass probe last looked. */
  paintsSeen: number;
  exclusions: number;
  /** The copy rects last handed to the field, as a comparable key. */
  rectsKey: string;
  /** Copy in the band changed since the last measure (a mutation). */
  dirty: boolean;
  /** The pending coalesced re-measure at rest (a rAF id), 0 when none. */
  measureRaf: number;
  fine: boolean;
};

const freshState = (): FrameState => ({
  width: 0,
  height: 0,
  dpr: 1,
  clock: 0,
  flow: 0,
  vel: 0,
  progress: 0,
  pointerX: 0,
  pointerY: 0,
  pointerIn: false,
  reduced: false,
  compact: false,
  frame: 0,
});

const pageProgress = () => {
  const max = document.documentElement.scrollHeight - window.innerHeight;
  return max > 8 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
};

type BackdropStats = {
  shown: BackdropVariant | null;
  veto: ForgeVeto;
  running: boolean;
  active: boolean;
  settled: boolean;
  frames: number;
  lastMs: number;
  /** The last frame's ms per stage (see field/runtime.ts FieldStats.stageMs). */
  stageMs: number[];
  forgeMs: number;
  /** The forge's worlds, glyph passes, worker contexts and timings. */
  forgeCounts: ForgeCounts | null;
  /** The atom the forge draws, and whether a count was capped. */
  forgeAtom: { rings: number; electrons: number; capped: boolean } | null;
  /** Main-thread ms of the forge's first frames (the D-30 budget probe). */
  forgeProbe: number[];
  /** Frames per glyph pass of the forge's first passes (the budget's lag half). */
  forgePasses: number[];
  layers: string;
  exclusions: number;
  trail: { blocks: number; shards: number; bursts: number; stamped: number };
};

declare global {
  interface Window {
    /** Dev-only probe for the backdrop specs (tests/e2e/cosmic-backdrop.spec.ts). */
    __cosmicBackdrop?: () => BackdropStats;
  }
}

export function CosmicBackdrop({
  variant,
  layers,
  beacons,
  rainTokens,
  atom,
  height,
  onSettle,
  release = false,
  className,
}: CosmicBackdropProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotion();
  const [ready, setReady] = useState(false);
  const [running, setRunning] = useState(true);
  const [onScreen, setOnScreen] = useState(true);
  const [hidden, setHidden] = useState(
    () => typeof document !== "undefined" && document.hidden,
  );
  const [shown, setShown] = useState<BackdropVariant | null>(null);
  const [veto, setVeto] = useState<ForgeVeto>(null);
  const [released, setReleased] = useState(false);
  const engine = useRef<Engine>({
    field: null,
    forge: null,
    state: freshState(),
    startedAt: 0,
    lastInput: 0,
    lastFrameT: 0,
    lastDraw: 0,
    lastScrollY: 0,
    vel: 0,
    probe: [],
    passProbe: [],
    paintsSeen: 0,
    exclusions: 0,
    rectsKey: "",
    dirty: false,
    measureRaf: 0,
    fine: false,
  });
  const settleRef = useRef(onSettle);
  settleRef.current = onSettle;
  const reducedRef = useRef(reduced);
  reducedRef.current = reduced;
  const runningRef = useRef(running);
  runningRef.current = running;
  const activeRef = useRef(false);

  // What the field is built from, as one stable key: a page that passes new
  // arrays with the same contents does not rebuild the field.
  const dataKey = JSON.stringify([
    variant,
    layers ?? null,
    (beacons ?? []).map((b) => b.id),
    rainTokens ?? [],
    atom ? [atom.rings, atom.electrons] : null,
  ]);

  // Sizes the canvas and the forge to the band and re-reads the copy rects;
  // true when the size or a copy rect changed.
  const measure = (): boolean => {
    const wrap = wrapRef.current;
    const e = engine.current;
    if (!wrap || !e.field) return false;
    let changed = false;
    const box = wrap.getBoundingClientRect();
    const width = Math.round(box.width);
    const h = Math.round(box.height);
    const dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
    const s = e.state;
    if (width !== s.width || h !== s.height || dpr !== s.dpr) {
      s.width = width;
      s.height = h;
      s.dpr = dpr;
      s.compact = width < COMPACT_WIDTH;
      e.field.resize(width, h, dpr);
      e.forge?.resize(width, h);
      changed = true;
    }
    const rects: Rect[] = [];
    const parent = wrap.parentElement;
    parent?.querySelectorAll<HTMLElement>("[data-fx-exclude]").forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return;
      rects.push({
        x: r.left - box.left,
        y: r.top - box.top,
        width: r.width,
        height: r.height,
      });
    });
    const key = rects
      .map(
        (r) =>
          `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)},${Math.round(r.height)}`,
      )
      .join(" ");
    if (changed || key !== e.rectsKey) {
      e.rectsKey = key;
      e.field.setExclusion(rects);
      e.exclusions = rects.length;
      changed = true;
    }
    return changed;
  };

  // One frame.
  //   live    advances the clocks and draws (the running loop);
  //   still   the reduced-motion frame: every clock, the velocity and the
  //           pointer are 0, so it is a pure function of size and scroll,
  //           and two draws with the same inputs are byte-identical;
  //   repeat  draws the current state again without advancing anything
  //           (a resize at rest, a forge read that just landed).
  const drawFrame = (t: number, mode: "live" | "still" | "repeat") => {
    const e = engine.current;
    if (!e.field) return;
    const s = e.state;
    if (mode === "still") {
      s.reduced = true;
      s.progress = pageProgress();
      s.clock = 0;
      s.flow = 0;
      s.vel = 0;
      s.pointerIn = false;
    } else if (mode === "live") {
      s.reduced = false;
      s.progress = pageProgress();
      const dt = e.lastFrameT ? (t - e.lastFrameT) / 1000 : 0;
      const y = window.scrollY;
      s.vel = e.vel;
      s.flow = advanceFlow(s.flow, dt, e.vel, y - e.lastScrollY);
      s.clock = (performance.now() - e.startedAt) / 1000;
      e.lastScrollY = y;
      e.lastFrameT = t;
      e.lastDraw = t;
    }
    s.frame += 1;
    e.field.draw(s);
    if (
      e.forge &&
      mode === "live" &&
      e.probe.length < FORGE_PROBE_FRAMES &&
      e.field.stats().composed
    ) {
      // The whole frame's main-thread time: the forge's glyphs and the
      // field around them (the world renders in the forge's worker). Only
      // frames that showed the forge count: the 2D stand-in's frames before
      // the first world lands say nothing about the forge.
      e.probe.push(e.field.stats().lastMs);
    }
    if (e.forge && mode === "live" && e.passProbe.length < FORGE_PASS_PROBE) {
      const { paints, passFrames } = e.forge.counts();
      // The reduced-motion still frame and the first pass after a resize
      // are whole at once or short; only sliced passes count.
      if (paints !== e.paintsSeen) {
        e.paintsSeen = paints;
        if (passFrames > 0) e.passProbe.push(passFrames);
      }
    }
    if (
      e.forge &&
      ((e.probe.length === FORGE_PROBE_FRAMES &&
        median(e.probe) > FORGE_BUDGET_MS) ||
        (e.passProbe.length === FORGE_PASS_PROBE &&
          median(e.passProbe) > FORGE_PASS_FRAMES_MAX))
    ) {
      // The forge is too slow here: the 2D field takes over (D-30).
      e.forge.dispose();
      e.forge = null;
      e.field.setComposite(null);
      e.field.setLayers(
        layers ?? defaultLayers(variant, false, Boolean(rainTokens?.length)),
      );
      setVeto("budget");
      setShown("field");
    }
  };

  // Measures now and, on a real change, draws now: the copy cap must hold
  // from the moment the copy is there. Only a real change redraws, so a
  // page whose copy ticks in place (a live clock, a count-up) does not keep
  // the field awake.
  const remeasure = () => {
    const e = engine.current;
    e.dirty = false;
    if (!measure()) return;
    drawFrame(performance.now(), reducedRef.current ? "still" : "repeat");
    // A new size or place is input too: the loop runs again (and settles
    // 8 s later), so the layers that repaint a slice per frame finish.
    if (!reducedRef.current) {
      e.lastInput = performance.now();
      if (!runningRef.current) setRunning(true);
    }
  };

  // Build the field (and the forge) for this band.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || released) return;
    let cancelled = false;
    const e = engine.current;
    const nav = navigator as Navigator & {
      connection?: { saveData?: boolean };
    };
    const envVeto =
      variant === "forge"
        ? forgeVeto({
            saveData: nav.connection?.saveData,
            cores: nav.hardwareConcurrency,
          })
        : null;
    const wantForge = variant === "forge" && envVeto === null;
    (async () => {
      const [fieldMod, forgeMod] = await Promise.all([
        import("./field/runtime"),
        wantForge ? import("./forge/runtime") : Promise.resolve(null),
      ]);
      await fieldMod.fontsReady();
      // The chunk's evaluation, the glyph atlas and the field's tables are
      // separate tasks: on a busy machine each stretches, and together they
      // came near the 50ms long-task line.
      await nextTask();
      if (cancelled) return;
      fieldMod.prepareField();
      await nextTask();
      if (cancelled) return;
      const field = fieldMod.createField(canvas, {
        layers: [],
        beacons: beacons ?? [],
        rainTokens: rainTokens ?? [],
        atom: atom ?? null,
      });
      if (!field) return;
      // Until the forge is built and its first glyph pass is whole, the 2D
      // field draws the same atom in its place.
      field.setLayers(
        layers ?? defaultLayers(variant, false, Boolean(rainTokens?.length)),
      );
      e.field = field;
      e.forge = null;
      e.state = freshState();
      e.probe = [];
      e.rectsKey = "";
      e.startedAt = performance.now();
      e.lastInput = e.startedAt;
      e.lastFrameT = 0;
      e.lastScrollY = window.scrollY;
      e.fine =
        window.matchMedia?.("(hover: hover) and (pointer: fine)").matches ??
        false;
      const forgeMaybe = variant === "forge" && Boolean(forgeMod && atom);
      setVeto(
        variant === "forge" ? (envVeto ?? (forgeMaybe ? null : "webgl")) : null,
      );
      setShown(forgeMaybe ? null : "field");
      // Sizing (a layout read, the canvas's backing store, the layers'
      // tables) and the first frame are tasks of their own too.
      await nextTask();
      if (cancelled || e.field !== field) return;
      measure();
      await nextTask();
      if (cancelled || e.field !== field) return;
      // The first frame is drawn now, whatever the clock: content never
      // waits for motion, and a stub or stalled loop still shows the field.
      drawFrame(performance.now(), reducedRef.current ? "still" : "repeat");
      setReady(true);
      setRunning(true);
      if (!forgeMaybe || !forgeMod || !atom) return;

      // The forge's world builds in its worker (the WebGL context, the
      // scene, the shader compile), off the main thread (SPEC §8 U2,
      // acceptance 7); the 2D stand-in shows until its first world lands.
      const left = () => cancelled || e.field !== field;
      const pause = () => nextTask().then(left);
      const forge = await forgeMod.createForge(atom, pause);
      if (left()) {
        forge?.dispose();
        return;
      }
      if (!forge) {
        setVeto("webgl");
        setShown("field");
        return;
      }
      e.forge = forge;
      e.probe = [];
      e.passProbe = [];
      e.paintsSeen = 0;
      forge.resize(e.state.width, e.state.height);
      field.setComposite(forge);
      field.setLayers(
        layers ?? defaultLayers(variant, true, Boolean(rainTokens?.length)),
      );
      // A read that lands while the loop is still (reduced motion, at
      // rest) is shown by drawing the same frame again.
      forge.onFresh = () => {
        if (!activeRef.current) drawFrame(performance.now(), "repeat");
      };
      setShown("forge");
      drawFrame(performance.now(), reducedRef.current ? "still" : "repeat");
    })();
    return () => {
      cancelled = true;
      e.forge?.dispose();
      e.field?.dispose();
      e.forge = null;
      e.field = null;
      setReady(false);
    };
    // dataKey carries every input the build reads.
  }, [dataKey, released]);

  // Resize and copy-rect changes: re-measure, and redraw a still frame
  // when the loop is not running (reduced motion, or at rest).
  useEffect(() => {
    if (!ready) return;
    const wrap = wrapRef.current;
    if (!wrap) return;
    const e = engine.current;
    // A resize is measured in the observer's own callback (layout is fresh
    // there, so the read costs nothing) and drawn at once: the backing
    // store must follow the box.
    const observer = new ResizeObserver(remeasure);
    const watched = new WeakSet<Element>();
    const watch = () =>
      wrap.parentElement
        ?.querySelectorAll<HTMLElement>("[data-fx-exclude]")
        .forEach((el) => {
          if (watched.has(el)) return;
          watched.add(el);
          observer.observe(el);
        });
    observer.observe(wrap);
    watch();
    // Copy that arrives after the backdrop (async words), moves without
    // resizing (a line above it wraps, a heading that rides the scroll) or
    // rewrites itself (decoding text) only marks the band dirty: while the
    // loop runs, its next drawn frame re-measures (one layout read per drawn
    // frame at most, inside the frame's own pacing); at rest, one re-measure
    // is coalesced into the next animation frame, however many mutations
    // came before it. The backdrop's own canvas is not observed.
    const mutations = new MutationObserver(() => {
      watch();
      e.dirty = true;
      if (activeRef.current || e.measureRaf) return;
      e.measureRaf = requestAnimationFrame(() => {
        e.measureRaf = 0;
        // The loop took over meanwhile: its next frame measures.
        if (!e.dirty || activeRef.current) return;
        remeasure();
      });
    });
    if (wrap.parentElement)
      mutations.observe(wrap.parentElement, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: ["data-fx-exclude", "class", "style", "hidden"],
      });
    return () => {
      observer.disconnect();
      mutations.disconnect();
      if (e.measureRaf) cancelAnimationFrame(e.measureRaf);
      e.measureRaf = 0;
    };
  }, [ready]);

  // Under reduced motion: one still frame, and nothing runs (D-4).
  useEffect(() => {
    if (!ready) return;
    if (reduced) {
      measure();
      drawFrame(performance.now(), "still");
      settleRef.current?.();
    } else {
      engine.current.lastInput = performance.now();
      setRunning(true);
    }
  }, [ready, reduced]);

  // Input wakes the field; the pointer feeds the trail inside the band.
  useEffect(() => {
    if (!ready) return;
    const e = engine.current;
    const wake = () => {
      e.lastInput = performance.now();
      if (!runningRef.current && !reducedRef.current) setRunning(true);
    };
    const inside = (event: PointerEvent) => {
      const r = wrapRef.current?.getBoundingClientRect();
      if (!r) return null;
      const x = event.clientX - r.left;
      const y = event.clientY - r.top;
      return x >= 0 && y >= 0 && x < r.width && y < r.height ? { x, y } : null;
    };
    const clock = () => (performance.now() - e.startedAt) / 1000;
    const trailOn = () =>
      e.fine && !reducedRef.current && e.state.width >= COMPACT_WIDTH;
    const onMove = (event: PointerEvent) => {
      wake();
      if (!trailOn() || event.pointerType !== "mouse") return;
      const at = inside(event);
      if (at) e.field?.pointer(at.x, at.y, clock());
      else e.field?.pointerLeave();
    };
    const onDown = (event: PointerEvent) => {
      wake();
      if (!e.fine || reducedRef.current || event.pointerType !== "mouse")
        return;
      const at = inside(event);
      if (at) e.field?.burst(at.x, at.y, clock(), e.state.compact);
    };
    const offScroll = subscribeScroll((sample) => {
      e.vel = sample.vel;
    });
    window.addEventListener("scroll", wake, { passive: true });
    window.addEventListener("wheel", wake, { passive: true });
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onDown, { passive: true });
    return () => {
      offScroll();
      window.removeEventListener("scroll", wake);
      window.removeEventListener("wheel", wake);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [ready]);

  // Off screen or in a hidden tab, nothing is drawn.
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    let timer = 0;
    const io = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        setOnScreen(entry.isIntersecting);
        window.clearTimeout(timer);
        if (entry.isIntersecting) setReleased(false);
        else if (release)
          timer = window.setTimeout(() => setReleased(true), RELEASE_AFTER_MS);
      }
    });
    io.observe(wrap);
    const onVisibility = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearTimeout(timer);
      io.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [release]);

  const active = ready && running && onScreen && !hidden && !reduced;
  activeRef.current = active;

  useMotionFrame((t) => {
    const e = engine.current;
    if (!e.field) return;
    const now = performance.now();
    const clock = (now - e.startedAt) / 1000;
    if (!runningRef.current) return;
    if (now - e.lastInput >= SETTLE_MS && !e.field.trailLive(clock)) {
      // Copy that changed since the last drawn frame is measured (and
      // capped) before the loop stops.
      if (e.dirty) {
        e.dirty = false;
        if (measure()) drawFrame(t, "repeat");
      }
      // At rest: the last frame stays on the canvas and the loop stops.
      runningRef.current = false;
      setRunning(false);
      settleRef.current?.();
      return;
    }
    // 15 fps at rest, 30 while the trail is live, every frame while the
    // reader scrolls.
    if (Math.abs(e.vel) < 0.02 && e.lastDraw) {
      const gap = e.field.trailLive(clock) ? TRAIL_FRAME_MS : IDLE_FRAME_MS;
      if (t - e.lastDraw < gap - 1) return;
    }
    // Copy in the band changed since the last drawn frame: re-measure it
    // now, once, for this frame (see the mutation observer).
    if (e.dirty) {
      e.dirty = false;
      measure();
    }
    drawFrame(t, "live");
  }, active);

  // Copy that changed while the band was off screen or the tab hidden is
  // measured when the band is seen again (the loop, if it runs, does it on
  // its next frame).
  useEffect(() => {
    if (!ready || !onScreen || hidden || active) return;
    const e = engine.current;
    if (!e.dirty) return;
    const id = requestAnimationFrame(() => {
      if (e.dirty && !activeRef.current) remeasure();
    });
    return () => cancelAnimationFrame(id);
  }, [ready, onScreen, hidden, active]);

  // A loop that restarts after rest must not see the rest as one long frame.
  useEffect(() => {
    if (active) engine.current.lastFrameT = 0;
  }, [active]);

  // Dev-only probe for the specs: frame counts, state and the forge outcome.
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const e = engine.current;
    window.__cosmicBackdrop = () => {
      const field = e.field?.stats();
      return {
        shown,
        veto,
        running: runningRef.current,
        active: activeRef.current,
        settled: !runningRef.current || reducedRef.current,
        frames: field?.frames ?? 0,
        lastMs: field?.lastMs ?? 0,
        stageMs: field ? Array.from(field.stageMs) : [],
        forgeMs: e.forge?.lastMs() ?? 0,
        forgeCounts: e.forge?.counts() ?? null,
        forgeAtom: e.forge?.atom ?? null,
        forgeProbe: [...e.probe],
        forgePasses: [...e.passProbe],
        layers: field?.layers ?? "",
        exclusions: e.exclusions,
        trail: field?.trail ?? { blocks: 0, shards: 0, bursts: 0, stamped: 0 },
      };
    };
    return () => {
      delete window.__cosmicBackdrop;
    };
  }, [shown, veto]);

  const style: CSSProperties = {
    position: "absolute",
    left: 0,
    top: 0,
    width: "100%",
    height:
      height === undefined
        ? "100%"
        : typeof height === "number"
          ? `${height}px`
          : height,
    pointerEvents: "none",
    overflow: "hidden",
    zIndex: 0,
  };
  return (
    <div
      ref={wrapRef}
      className={className ? `cs-backdrop ${className}` : "cs-backdrop"}
      style={style}
      aria-hidden="true"
      data-ambient=""
      data-cs-backdrop={shown ?? "loading"}
      data-forge-veto={veto ?? undefined}
      data-settled={ready && (!running || reduced) ? "" : undefined}
      data-released={released ? "" : undefined}
    >
      {released ? null : (
        <canvas
          ref={canvasRef}
          style={{ display: "block", width: "100%", height: "100%" }}
        />
      )}
    </div>
  );
}

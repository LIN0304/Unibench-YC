import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { benchmarks } from "../../lib/catalog";
import { motionToken } from "../../lib/motion";
import {
  LANE_MIN_STAGE,
  LANE_WIDTH,
  MATRIX_FIT_STAGE,
  MATRIX_NAME_LANE,
  MATRIX_RIGHT_X,
  OBSERVATORY_GROUND,
  PLANE_NAME_LANE,
  alphaFloor,
  anchorIndex,
  blendViews,
  buildObservatoryLayout,
  canvasView,
  exactCountLabel,
  fitView,
  interpolateObservatoryAngle,
  leaderStrength,
  matrixFitScale,
  matrixTableView,
  matrixTableWidth,
  matrixZoomFloor,
  mixOver,
  nearestLaneSide,
  nextLaneSide,
  nextObservatorySelection,
  parseCubicBezier,
  parseHex,
  placeInLane,
  projectInView,
  scrollingMatrixView,
} from "../../lib/observatory";
import type {
  LaneSide,
  ObservatoryMode,
  ObservatoryView,
  Point3,
} from "../../lib/observatory";

export const observatoryLayout = buildObservatoryLayout(benchmarks);

/** One label's place in a frame, as the lanes and the tests read it. */
export interface ProjectedCentroid {
  key: string;
  /** Where the leader starts, in stage pixels: a capability's anchor (its
      record nearest the centroid), a row's first column, a plane's edge. */
  x: number;
  y: number;
  /** Toward the reader: below 0 the centroid is behind the sphere's centre. */
  z: number;
  /** A capability's projected centroid x: the side its label follows. */
  cx?: number;
  lane: LaneSide | null;
  /** Where the leader ends: the lane's inner edge at the label's centre. */
  ax: number;
  ay: number;
  opacity: number;
  /** The leader's strength before any fade (0.4 in front, 0.15 behind or
      once it would cross the field). */
  leader?: number;
}

export interface ProjectedFrame {
  mode: ObservatoryMode | null;
  lanes: boolean;
  /** Present only under automation (see TELEMETRY). The last entry, keyed
      "selected", is the selected record's point and its name's place. */
  centroids?: ProjectedCentroid[];
}

interface Props {
  mode: ObservatoryMode;
  selected: string;
  visibleIds: Set<string>;
  paused: boolean;
  reducedMotion: boolean;
  zoom: number;
  cameraAction: { id: number; type: "reset" | "focus" };
  onSelect: (id: string) => void;
  onHover: (id: string) => void;
  descriptionId: string;
  /** The aria-hidden label layer KineticObservatory renders over the canvas. */
  labels: RefObject<HTMLDivElement | null>;
  /** Every painted frame's label geometry (the lanes' telemetry). */
  onProjectedCentroids?: (frame: ProjectedFrame) => void;
  /** The turn is held while the reader points at the stage or works it
      from the keyboard: the toolbar says so. */
  onHeldChange?: (held: boolean) => void;
  /** The least zoom this layout reads at (the matrix's rows keep their
      names apart): the zoom-out control stops there. */
  onZoomFloor?: (floor: number) => void;
}

interface ProjectedNode {
  id: string;
  x: number;
  y: number;
  depth: number;
  color: string;
  reportOnly: boolean;
  domain: string;
}

/* Timing (the Taste motion playbook's layers, read from the CSS tokens):
   labels step aside in an acknowledgement, all points travel together on the
   standard ease, labels return in a disclosure once the points have landed. */
const MORPH_MS = 520;
const LANE_SWITCH_HALF_MS = 100;
const ROTATION_PER_MS = 0.000037;
const AMBER = "#ffa24c";
const LANE_RULE = "#32281f";
const PLANE_INK = "#9d9085";
const SELECTED_CORE = "#fff4e8";
const HOVER_RING = "#cfc6be";
/** A phone's matrix canvas height (observatory.css sets it): its scale
    follows the height, so the name lane and the width can be worked out
    before the matrix is shown. */
const PHONE_MATRIX_HEIGHT = 440;
/** The least zoom of every layout (the toolbar's own limit). */
const ZOOM_MIN = 0.7;
/** The ground at no opacity: where an edge fade starts. */
const GROUND_CLEAR = `rgba(${parseHex(OBSERVATORY_GROUND).join(", ")}, 0)`;
/** Records outside the filter are ground: 6% of their ink. */
const GHOST_ALPHA = 0.06;
/* The frame's full geometry (camera, label places, lane log) is published as
   data attributes for the end-to-end tests only: under automation. A
   reader's browser does not serialise it on every frame. */
const TELEMETRY =
  typeof navigator !== "undefined" && navigator.webdriver === true;
const round = (value: number, places = 1) =>
  Math.round(value * 10 ** places) / 10 ** places;
const rgb = ([r, g, b]: [number, number, number]) => `rgb(${r}, ${g}, ${b})`;

export default function ObservatoryCanvas(props: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const invalidate = useRef<() => void>(() => {});
  const modeChangedAt = useRef(0);
  const lastModeProp = useRef(props.mode);
  const [fallback, setFallback] = useState(false);

  useEffect(() => {
    const foundCanvas = canvasRef.current;
    if (!foundCanvas) return;
    const foundContext = foundCanvas.getContext("2d", { alpha: false });
    if (!foundContext) {
      setFallback(true);
      return;
    }
    const canvas: HTMLCanvasElement = foundCanvas;
    const ctx: CanvasRenderingContext2D = foundContext;
    const stage = canvas.parentElement as HTMLElement;
    let frame = 0;
    let paintCount = 0;
    let disposed = false;
    let visible = true;
    let width = 1;
    let height = 1;
    let lastTime = 0;
    let yaw = -0.2;
    let pitch = -0.09;
    let modeFromYaw = yaw;
    let modeFromPitch = pitch;
    let lastSceneYaw = yaw;
    let lastScenePitch = pitch;
    let modeFromProjection = 1;
    let lastProjection = 1;
    let cameraCenter: Point3 = [0, 0, 0];
    let cameraFromCenter: Point3 = [0, 0, 0];
    let cameraTargetCenter: Point3 = [0, 0, 0];
    let cameraFromYaw = yaw;
    let cameraTargetYaw = yaw;
    let cameraFromPitch = pitch;
    let cameraTargetPitch = pitch;
    let cameraProgress = 1;
    let cameraStart = 0;
    let lastCameraAction = propsRef.current.cameraAction.id;
    let focused = false;
    let held = false;
    let pointerInside = false;
    let focusInside = false;
    let drawnMode: ObservatoryMode = propsRef.current.mode;
    let blend = 1;
    let morphStart = 0;
    // Which label set is showing: the old one while it steps aside, none
    // while the points travel, the new one once they have landed.
    let labelMode: ObservatoryMode | null = drawnMode;
    let labelAlpha = 1;
    let labelOutFrom = 1;
    let labelInStart = 0;
    let lastPositions: Point3[] = observatoryLayout.nodes.map((node) => [
      ...node.positions[drawnMode],
    ]);
    let fromPositions = lastPositions;
    let lastGroupPositions: Point3[] = observatoryLayout.groups.map((group) => [
      ...group.positions[drawnMode],
    ]);
    let fromGroupPositions = lastGroupPositions;
    let lastView: ObservatoryView | null = null;
    let fromView: ObservatoryView | null = null;
    let projected: ProjectedNode[] = [];
    let lastClip = { x: 0, y: 0, w: 1, h: 1 };
    let lastSelected = "";
    let hoveredId = "";
    // Enter and retire: how present each record is (0 = ground, 1 = in view).
    // A filter changes the counts at once; the marks follow, a record leaving
    // fading to ground over an acknowledgement, one arriving over a disclosure.
    const presence = new Float32Array(observatoryLayout.nodes.length);
    let presenceReady = false;
    let presenceTime = 0;
    let lastVisibleIds: Set<string> | null = null;
    const chrome = { top: 0, bottom: 1 };
    // A label's lane and any switch in progress. A switch fades the label
    // out where it is, moves it only while its centroid is still behind the
    // sphere's centre, and fades it in on the other side.
    const lanes = new Map<
      string,
      {
        side: LaneSide;
        switching?: { to: LaneSide; start: number; moved?: boolean };
      }
    >();
    const laneLog: string[] = [];
    // The labels this frame lays out in a lane (see the sweep after them).
    const laidOut = new Set<string>();
    // The matrix's row names, measured in their own face off-screen, so the
    // matrix can be laid out before a name is shown. A face that arrives
    // later clears the measures.
    const measureContext = document.createElement("canvas").getContext("2d");
    const measured = new Map<string, number>();
    let measureFont = "";
    /** Read once per frame: the row names' face, as the sheet sets it. */
    const readRowFont = () => {
      const row =
        propsRef.current.labels.current?.querySelector<HTMLElement>(
          ".obs-row-label",
        );
      if (!row) return;
      const style = getComputedStyle(row);
      const font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      if (font !== measureFont) {
        measured.clear();
        measureFont = font;
      }
    };
    const nameWidth = (text: string) => {
      if (!measureContext || !measureFont) return 0;
      let value = measured.get(text);
      if (value === undefined) {
        measureContext.font = measureFont;
        value = Math.ceil(measureContext.measureText(text).width);
        measured.set(text, value);
      }
      return value;
    };
    const fontsArrived = () => {
      measured.clear();
      schedule();
    };
    /** The widest row name with every capability at its catalog count. */
    const restNames = () =>
      Math.max(
        0,
        ...observatoryLayout.groups.map((group) =>
          nameWidth(exactCountLabel(group.label, group.count)),
        ),
      );
    /** The widest row name any filter can print: a wide stage keeps this
        room, so filtering never moves its matrix. */
    const reservedNames = () =>
      Math.max(
        restNames(),
        ...observatoryLayout.groups
          .filter((group) => group.count > 0)
          .map((group) =>
            nameWidth(exactCountLabel(group.label, 0, "none in view")),
          ),
      );
    /** A phone's matrix keeps only the room its names need now (its width
        is scarce); a filter that prints "none in view" widens it. */
    const phoneNames = () => {
      const rows =
        propsRef.current.labels.current?.querySelectorAll(".obs-row-label");
      let widest = restNames();
      for (const row of rows ?? [])
        widest = Math.max(widest, nameWidth(row.textContent ?? ""));
      return widest;
    };
    // The phone matrix's name room glides when a filter changes it (the
    // columns make room for the longer names), and its canvas is exactly
    // as wide as its block.
    let tableNames = 0;
    let tableFrom = 0;
    let tableTo = 0;
    let tableStart = 0;
    let zoomFloor = ZOOM_MIN;
    let drag: {
      x: number;
      y: number;
      originX: number;
      originY: number;
      moved: boolean;
      pointerId: number;
    } | null = null;
    const ease = parseCubicBezier(
      motionToken("--ease-standard", "cubic-bezier(0.2, 0, 0, 1)"),
    );
    const tokenMs = (name: string, fallback: number) => {
      const value = parseFloat(motionToken(name, `${fallback}ms`));
      return Number.isFinite(value) && value > 0 ? value : fallback;
    };
    const ackMs = tokenMs("--motion-ack", 110);
    const discloseMs = tokenMs("--motion-disclose", 200);
    const continuityMs = tokenMs("--motion-continuity", 340);
    // Each colour's least alpha that still reads at 3:1 on the ground.
    const floors = new Map<string, number>();
    for (const group of observatoryLayout.groups)
      floors.set(group.color, alphaFloor(group.color));
    canvas.dataset.alphaFloor = JSON.stringify(
      Object.fromEntries(
        observatoryLayout.groups.map((group) => [
          group.id,
          floors.get(group.color),
        ]),
      ),
    );
    // Points are painted opaque in their colour already mixed with the
    // ground, so whatever lies beneath (leaders, rings, the cage) never
    // tints them: ground stays under marks.
    const inks = new Map<string, string>();
    const ink = (colour: string, alpha: number) => {
      const key = `${colour}|${Math.round(alpha * 100)}`;
      let value = inks.get(key);
      if (!value) {
        value = rgb(
          mixOver(colour, OBSERVATORY_GROUND, Math.round(alpha * 100) / 100),
        );
        inks.set(key, value);
      }
      return value;
    };

    const schedule = () => {
      if (!frame && !disposed && visible && !document.hidden)
        frame = requestAnimationFrame(draw);
    };

    const measureChrome = () => {
      const header = stage.querySelector<HTMLElement>(".obs-stage-header");
      const footer = stage.querySelector<HTMLElement>(".obs-stage-bottom");
      chrome.top = header ? header.offsetTop + header.offsetHeight + 8 : 8;
      chrome.bottom = footer ? footer.offsetTop - 8 : height - 8;
    };

    const resize = () => {
      // Layout size, not the client rect: the instrument arrives with a
      // brief scale, and the backing store must match the untransformed box.
      width = Math.max(1, canvas.clientWidth);
      height = Math.max(1, canvas.clientHeight);
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      // Setting a canvas's size clears it, even to the same size: only a
      // real change does, so a resize of the stage alone keeps the picture.
      const backingWidth = Math.round(width * ratio);
      const backingHeight = Math.round(height * ratio);
      const cleared =
        canvas.width !== backingWidth || canvas.height !== backingHeight;
      if (cleared) {
        canvas.width = backingWidth;
        canvas.height = backingHeight;
      }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      measureChrome();
      // A cleared canvas is painted again before the page is (a resize is
      // observed after layout, before paint), never shown blank for a frame.
      if (cleared && !disposed) {
        if (frame) {
          cancelAnimationFrame(frame);
          frame = 0;
        }
        draw(performance.now());
      } else schedule();
    };

    /** Where the field starts on the left without lanes: the evidence planes
        keep a narrow lane of their own for their names. */
    const phoneInset = (mode: ObservatoryMode) =>
      mode === "evidence" ? PLANE_NAME_LANE : 0;
    /** The rectangle a layout is fitted into (and clipped to). */
    const fieldFor = (lanesOn: boolean, mode: ObservatoryMode) =>
      lanesOn
        ? {
            x: LANE_WIDTH,
            y: chrome.top,
            w: Math.max(1, width - 2 * LANE_WIDTH),
            h: Math.max(1, chrome.bottom - chrome.top),
          }
        : {
            // Phones keep a band under the header for the selected name.
            x: phoneInset(mode),
            y: chrome.top + 42,
            w: Math.max(1, width - phoneInset(mode)),
            h: Math.max(1, chrome.bottom - chrome.top - 42),
          };
    // The matrix's rows are named beside their first column, like a table's
    // row heads. A phone lays the names and the columns out as one block
    // with only the room its names need, and scrolls sideways when the block
    // is wider than the stage. From 700px the last column stays clear of
    // the right lane, where the selected name sits: up to a 960px stage the
    // matrix keeps the canvas-wide view, and a wider stage fits it to the
    // field (as large as the field's height allows), names and columns
    // centred together.
    const matrixView = (lanesOn: boolean) => {
      if (!lanesOn)
        return matrixTableView(
          { x: 0, y: 0, w: width, h: height },
          PHONE_MATRIX_HEIGHT * 0.37,
          tableNames,
        );
      if (width >= MATRIX_FIT_STAGE) {
        const field = {
          x: 0,
          y: chrome.top,
          w: width - LANE_WIDTH - 8,
          h: Math.max(1, chrome.bottom - chrome.top),
        };
        const names = reservedNames();
        return matrixTableView(
          field,
          matrixFitScale(field, names, canvasView(width, height).scale),
          names,
        );
      }
      const view = scrollingMatrixView(width, height, MATRIX_NAME_LANE);
      const right = view.x + view.w / 2 + MATRIX_RIGHT_X * view.scale;
      const over = right - (width - LANE_WIDTH - 8);
      return over > 0 ? { ...view, x: view.x - over } : view;
    };
    const viewFor = (mode: ObservatoryMode, lanesOn: boolean) =>
      mode === "matrix"
        ? matrixView(lanesOn)
        : fitView(observatoryLayout.extents[mode], fieldFor(lanesOn, mode));

    /* A capability label switches lanes only behind the sphere's centre;
       the selected record's name (`nearest`) always sits in the lane on its
       point's side, switching with the same 200ms fade. */
    function laneFor(
      key: string,
      x: number,
      towardReader: number,
      now: number,
      reduced: boolean,
      nearest = false,
    ) {
      laidOut.add(key);
      let state = lanes.get(key);
      const wanted = nearest
        ? nearestLaneSide(state?.side, x, width / 2, 4)
        : nextLaneSide(state?.side, x, towardReader, width / 2, width);
      if (!state) {
        state = { side: wanted };
        lanes.set(key, state);
        return { side: wanted, opacity: 1 };
      }
      // The log records capability labels' switches (the tests read it); the
      // selected name is not bound to the back of the sphere.
      const flip = () => {
        if (nearest) return;
        laneLog.push(`${key}:${towardReader.toFixed(3)}`);
        if (laneLog.length > 60) laneLog.shift();
      };
      if (state.switching) {
        const t = now - state.switching.start;
        if (t < LANE_SWITCH_HALF_MS)
          return { side: state.side, opacity: 1 - t / LANE_SWITCH_HALF_MS };
        if (nearest) {
          // Halfway, the name reappears on whichever side is nearer now.
          if (!state.switching.moved) {
            state.side = wanted;
            state.switching.to = wanted;
            state.switching.moved = true;
          }
        } else if (state.side !== state.switching.to) {
          // The move itself happens only while the centroid is behind.
          if (towardReader < 0) {
            state.side = state.switching.to;
            flip();
          } else state.switching.to = state.side;
        }
        if (t < 2 * LANE_SWITCH_HALF_MS)
          return {
            side: state.side,
            opacity: (t - LANE_SWITCH_HALF_MS) / LANE_SWITCH_HALF_MS,
          };
        state.switching = undefined;
        return { side: state.side, opacity: 1 };
      }
      if (wanted !== state.side) {
        if (reduced) {
          state.side = wanted;
          flip();
        } else state.switching = { to: wanted, start: now };
      }
      return { side: state.side, opacity: 1 };
    }

    function draw(now: number) {
      frame = 0;
      if (disposed || !visible || document.hidden) return;
      const state = propsRef.current;
      const reduced = state.reducedMotion;
      const elapsed = lastTime ? Math.min(48, now - lastTime) : 16;
      lastTime = now;
      laidOut.clear();
      const lanesOn = width >= LANE_MIN_STAGE;
      const layer = state.labels.current;
      if (layer && layer.dataset.lanes !== String(lanesOn))
        layer.dataset.lanes = String(lanesOn);
      if (stage.dataset.lanes !== String(lanesOn))
        stage.dataset.lanes = String(lanesOn);
      // A phone's matrix is wider than its stage and scrolls sideways: the
      // footer says so only then, and the scroller's open edge fades.
      const scrolls =
        !lanesOn && state.mode === "matrix" && width > stage.clientWidth + 1;
      if (stage.dataset.scrolls !== String(scrolls))
        stage.dataset.scrolls = String(scrolls);
      if (state.selected !== lastSelected) {
        lastSelected = state.selected;
        lanes.delete("selected");
      }
      readRowFont();
      // A phone's matrix: the room its names need, gliding to a new room
      // while the matrix shows (a filter that prints "none in view"), and a
      // canvas exactly as wide as the block, set before the matrix is shown
      // so entering it repaints once.
      let tableMoving = false;
      if (!lanesOn) {
        const wanted = phoneNames();
        const showing =
          state.mode === "matrix" && drawnMode === "matrix" && blend === 1;
        if (!tableTo || reduced || !showing) {
          tableFrom = tableTo = tableNames = wanted;
        } else if (wanted !== tableTo) {
          tableFrom = tableNames;
          tableTo = wanted;
          tableStart = now;
        }
        if (tableNames !== tableTo) {
          const t = Math.min(1, (now - tableStart) / continuityMs);
          tableNames =
            t >= 1 ? tableTo : tableFrom + (tableTo - tableFrom) * ease(t);
          tableMoving = t < 1;
        }
        const room = `${Math.ceil(
          matrixTableWidth(
            PHONE_MATRIX_HEIGHT * 0.37,
            tableMoving ? Math.max(tableFrom, tableTo) : tableTo,
          ),
        )}px`;
        if (stage.style.getPropertyValue("--obs-matrix-w") !== room)
          stage.style.setProperty("--obs-matrix-w", room);
      }
      const targetView = viewFor(state.mode, lanesOn);
      // The matrix's rows keep their names apart at every zoom it allows:
      // the zoom-out control stops where the row pitch would drop below a
      // name's line.
      const floor =
        state.mode === "matrix"
          ? matrixZoomFloor(
              (1.66 / Math.max(1, observatoryLayout.groups.length - 1)) *
                targetView.scale,
              ZOOM_MIN,
            )
          : ZOOM_MIN;
      if (floor !== zoomFloor) {
        zoomFloor = floor;
        state.onZoomFloor?.(floor);
      }
      const zoom = Math.max(state.zoom, zoomFloor);
      if (state.mode !== drawnMode) {
        fromPositions = lastPositions.map((point) => [...point]);
        fromGroupPositions = lastGroupPositions.map((point) => [...point]);
        fromView = lastView ?? targetView;
        drawnMode = state.mode;
        modeFromYaw = lastSceneYaw;
        modeFromPitch = lastScenePitch;
        modeFromProjection = lastProjection;
        // Measured from the press, so a busy first frame does not stretch it.
        morphStart = Math.min(now, modeChangedAt.current || now);
        blend = reduced ? 1 : 0;
        labelOutFrom = labelAlpha;
        lanes.clear();
      }
      if (blend < 1)
        blend = reduced ? 1 : Math.min(1, (now - morphStart) / MORPH_MS);
      const easing = ease(blend);
      if (reduced) {
        labelMode = drawnMode;
        labelAlpha = 1;
      } else if (blend < 1) {
        labelAlpha = Math.max(
          0,
          labelOutFrom * (1 - (now - morphStart) / ackMs),
        );
        if (labelAlpha === 0) labelMode = null;
      } else {
        if (labelMode !== drawnMode) {
          labelMode = drawnMode;
          labelInStart = now;
          labelAlpha = 0;
        }
        labelAlpha = Math.min(
          1,
          Math.max(labelAlpha, (now - labelInStart) / discloseMs),
        );
      }

      let cameraNeedsCommit = false;
      if (state.cameraAction.id !== lastCameraAction) {
        cameraNeedsCommit = true;
        lastCameraAction = state.cameraAction.id;
        cameraFromCenter = [...cameraCenter];
        cameraFromYaw = yaw;
        cameraFromPitch = pitch;
        focused = state.cameraAction.type === "focus";
        const domain = observatoryLayout.nodes.find(
          (node) => node.id === state.selected,
        )?.domain;
        const members = observatoryLayout.nodes.filter(
          (node) => node.domain === domain,
        );
        cameraTargetCenter =
          focused && members.length
            ? ([0, 1, 2].map(
                (axis) =>
                  members.reduce(
                    (sum, node) => sum + node.positions[state.mode][axis],
                    0,
                  ) / members.length,
              ) as Point3)
            : [0, 0, 0];
        cameraTargetYaw = focused
          ? yaw
          : interpolateObservatoryAngle(yaw, -0.2, 1);
        cameraTargetPitch = focused ? pitch : -0.09;
        cameraStart = now;
        cameraProgress = reduced ? 1 : 0;
      }
      if (cameraProgress < 1 || cameraNeedsCommit) {
        cameraProgress = reduced
          ? 1
          : Math.min(1, (now - cameraStart) / continuityMs);
        const progress = ease(cameraProgress);
        cameraCenter = cameraTargetCenter.map(
          (value, axis) =>
            cameraFromCenter[axis] +
            (value - cameraFromCenter[axis]) * progress,
        ) as Point3;
        yaw = cameraFromYaw + (cameraTargetYaw - cameraFromYaw) * progress;
        pitch =
          cameraFromPitch + (cameraTargetPitch - cameraFromPitch) * progress;
      }
      // The atlas turns by itself unless the reader paused it, asked for
      // reduced motion, focused a domain or chose the static matrix; it
      // also holds while the reader points at it or works inside the stage.
      const rotating =
        !state.paused && !reduced && state.mode !== "matrix" && !focused;
      const advancing =
        rotating && !held && !drag && blend === 1 && cameraProgress === 1;
      if (advancing) yaw += elapsed * ROTATION_PER_MS;
      const targetYaw = state.mode === "matrix" ? 0 : yaw;
      const targetPitch =
        state.mode === "matrix"
          ? 0
          : state.mode === "evidence"
            ? pitch - 0.13
            : pitch;
      const sceneYaw = interpolateObservatoryAngle(
        modeFromYaw,
        targetYaw,
        easing,
      );
      const scenePitch = modeFromPitch + (targetPitch - modeFromPitch) * easing;
      lastSceneYaw = sceneYaw;
      lastScenePitch = scenePitch;
      const projection =
        modeFromProjection +
        ((state.mode === "evidence" ? 0 : 1) - modeFromProjection) * easing;
      lastProjection = projection;
      const view =
        blend < 1 && fromView
          ? blendViews(fromView, targetView, easing)
          : targetView;
      lastView = view;
      const project = (point: Point3) =>
        projectInView(
          point.map((value, axis) => value - cameraCenter[axis]) as Point3,
          sceneYaw,
          scenePitch,
          view,
          zoom,
          projection,
        );
      // Marks never pass under the lanes, the header or the footer: the
      // field is clipped to its own frame (only a zoom can push past it).
      // Without lanes, the planes' names keep their own lane once the
      // evidence layout has landed.
      const inset = lanesOn
        ? LANE_WIDTH
        : labelMode === "evidence"
          ? phoneInset("evidence")
          : 0;
      const clip = {
        x: inset,
        y: chrome.top - 4,
        w: lanesOn ? width - 2 * LANE_WIDTH : width - inset,
        h: chrome.bottom - chrome.top + 8,
      };
      lastClip = clip;
      const clipField = () => {
        ctx.beginPath();
        ctx.rect(clip.x, clip.y, clip.w, clip.h);
        ctx.clip();
      };

      ctx.fillStyle = OBSERVATORY_GROUND;
      ctx.fillRect(0, 0, width, height);

      const line = (a: Point3, b: Point3, color: string) => {
        const start = project(a);
        const end = project(b);
        ctx.strokeStyle = color;
        ctx.beginPath();
        ctx.moveTo(start.x, start.y);
        ctx.lineTo(end.x, end.y);
        ctx.stroke();
      };

      ctx.save();
      clipField();
      ctx.lineWidth = 0.75;
      if ((state.mode !== "matrix" && state.mode !== "evidence") || blend < 1) {
        ctx.globalAlpha = state.mode === "matrix" ? 1 - easing : 1;
        const edge = 1.03;
        for (let tick = -4; tick <= 4; tick += 1) {
          const t = (tick / 4) * edge;
          line([-edge, edge, t], [edge, edge, t], "#332920");
          line([t, edge, -edge], [t, edge, edge], "#332920");
          line([-edge, -edge, t], [-edge, edge, t], "#281f18");
          line([-edge, t, -edge], [-edge, t, edge], "#281f18");
        }
        for (const x of [-edge, edge])
          for (const z of [-edge, edge])
            line([x, -edge, z], [x, edge, z], "#382e25");
        for (const y of [-edge, edge]) {
          line([-edge, y, -edge], [edge, y, -edge], "#382e25");
          line([-edge, y, edge], [edge, y, edge], "#382e25");
          line([-edge, y, -edge], [-edge, y, edge], "#382e25");
          line([edge, y, -edge], [edge, y, edge], "#382e25");
        }
        ctx.globalAlpha = 1;
      }
      if (state.mode === "evidence") {
        ctx.globalAlpha = easing;
        for (const layer of observatoryLayout.evidenceLayers) {
          const y = layer.height;
          for (let tick = -4; tick <= 4; tick += 1) {
            const offset = tick * 0.22;
            line([-0.88, y, offset], [0.88, y, offset], "#3a302766");
            line([offset, y, -0.88], [offset, y, 0.88], "#3a302766");
          }
          line([-0.88, y, -0.88], [0.88, y, -0.88], "#9d908577");
          line([-0.88, y, 0.88], [0.88, y, 0.88], "#9d908577");
          line([-0.88, y, -0.88], [-0.88, y, 0.88], "#9d908577");
          line([0.88, y, -0.88], [0.88, y, 0.88], "#9d908577");
        }
        ctx.globalAlpha = 1;
      }
      ctx.restore();

      lastPositions = observatoryLayout.nodes.map(
        (node, index) =>
          node.positions[state.mode].map(
            (value, axis) =>
              fromPositions[index][axis] +
              (value - fromPositions[index][axis]) * easing,
          ) as Point3,
      );
      lastGroupPositions = observatoryLayout.groups.map(
        (group, index) =>
          group.positions[state.mode].map(
            (value, axis) =>
              fromGroupPositions[index][axis] +
              (value - fromGroupPositions[index][axis]) * easing,
          ) as Point3,
      );
      projected = observatoryLayout.nodes.map((node, index) => ({
        ...node,
        ...project(lastPositions[index]),
      }));
      const selectedIndex = projected.findIndex(
        (node) => node.id === state.selected,
      );
      const selectedNode =
        selectedIndex >= 0 && state.visibleIds.has(state.selected)
          ? projected[selectedIndex]
          : undefined;
      const selectedGroup = selectedNode?.domain;

      /* ---- Labels: which set, where, and their leaders ---------------- */
      const labelItems: {
        key: string;
        kind: "domain" | "plane" | "row";
        x: number;
        y: number;
        z: number;
        ink: string;
        /** Where the leader starts: a capability's anchor (the record
            nearest its centroid), a row's first mark or a plane's edge. */
        fromX: number;
        fromY: number;
        count: number;
      }[] = [];
      if (labelMode) {
        if (labelMode === "evidence") {
          for (const layerDef of observatoryLayout.evidenceLayers) {
            const centre = project([0, layerDef.height, 0]);
            const corners = [
              [-0.88, -0.88],
              [-0.88, 0.88],
              [0.88, -0.88],
              [0.88, 0.88],
            ].map(([x, z]) => project([x, layerDef.height, z]));
            const left = Math.min(...corners.map((corner) => corner.x));
            labelItems.push({
              key: `plane:${layerDef.id}`,
              kind: "plane",
              x: left,
              y: centre.y,
              z: -centre.depth,
              ink: PLANE_INK,
              fromX: left - 6,
              fromY: centre.y,
              count: 0,
            });
          }
        } else if (labelMode === "matrix") {
          observatoryLayout.groups.forEach((group, index) => {
            const anchor = project(lastGroupPositions[index]);
            const count = projected.filter(
              (node) =>
                node.domain === group.id && state.visibleIds.has(node.id),
            ).length;
            const start = project([
              -0.77,
              lastGroupPositions[index][1],
              lastGroupPositions[index][2],
            ]);
            labelItems.push({
              key: `row:${group.id}`,
              kind: "row",
              x: anchor.x,
              y: anchor.y,
              z: 0,
              ink: group.color,
              fromX: start.x,
              fromY: start.y,
              count,
            });
          });
        } else {
          // A capability's label follows its centroid: the centroid's
          // projected x picks the side, and its depth gates a switch (only
          // behind the sphere's centre). The leader starts at the anchor,
          // the record in view nearest that centroid, so it always ends on
          // one of the group's own points (a helix coil's centroid lies in
          // the empty space inside it).
          const members = new Map<string, number[]>();
          observatoryLayout.nodes.forEach((node, index) => {
            if (!state.visibleIds.has(node.id)) return;
            const list = members.get(node.domain);
            if (list) list.push(index);
            else members.set(node.domain, [index]);
          });
          observatoryLayout.groups.forEach((group) => {
            const list = members.get(group.id);
            if (!list?.length) return;
            const centroid = project(
              [0, 1, 2].map(
                (axis) =>
                  list.reduce(
                    (sum, index) => sum + lastPositions[index][axis],
                    0,
                  ) / list.length,
              ) as Point3,
            );
            const anchor = projected[anchorIndex(lastPositions, list)];
            labelItems.push({
              key: `domain:${group.id}`,
              kind: "domain",
              x: centroid.x,
              y: anchor.y,
              z: -centroid.depth,
              ink: group.color,
              fromX: anchor.x,
              fromY: anchor.y,
              count: list.length,
            });
          });
        }
      }
      const placed = new Map<
        string,
        {
          lane: LaneSide | null;
          y: number;
          ax: number;
          ay: number;
          opacity: number;
        }
      >();
      const leftLaneX = LANE_WIDTH - 4;
      const rightLaneX = width - LANE_WIDTH + 4;
      // The selected record's name: in a lane from 700px, in the band under
      // the header below that.
      const selectedLabel = layer?.querySelector<HTMLElement>(
        ".obs-selected-label",
      );
      // A scrolled phone matrix's frozen name column ends here (see below).
      let frozenEdge: number | null = null;
      let selectedPlace:
        | {
            x: number;
            y: number;
            w: number;
            h: number;
            lane: LaneSide | null;
            opacity: number;
          }
        | undefined;
      if (selectedLabel) {
        const maxWidth = lanesOn
          ? `${LANE_WIDTH - 16}px`
          : `${Math.max(120, stage.clientWidth - 24)}px`;
        if (selectedLabel.style.maxWidth !== maxWidth)
          selectedLabel.style.maxWidth = maxWidth;
      }
      // A selected record outside the visible field (scrolled away in a
      // phone's matrix, or pushed out by a zoom) gets no leader and no ring:
      // its name points the way instead (data-offscreen).
      const awayOf = (node: ProjectedNode | undefined) => {
        if (!node) return null;
        const visibleLeft = Math.max(clip.x, lanesOn ? 0 : stage.scrollLeft);
        const visibleRight = Math.min(
          clip.x + clip.w,
          lanesOn ? width : stage.scrollLeft + stage.clientWidth,
        );
        return node.x < visibleLeft
          ? "left"
          : node.x > visibleRight
            ? "right"
            : node.y < clip.y || node.y > clip.y + clip.h
              ? "out"
              : null;
      };
      /* Labels are measured as they will be shown. A label the canvas has
         not shown yet is display: none and measures 0 × 0, and a still field
         (the matrix, a pause, reduced motion, a held turn) draws no later
         frame to correct a place worked out from that. So every label this
         frame shows is switched on (the selected name with its arrow, if
         any) before anything is read: the writes first, then the reads, all
         before this frame paints. The write pass below switches off whatever
         this frame does not place. */
      const switchOn = (element: Element | null | undefined) => {
        if (element && !element.hasAttribute("data-on"))
          element.setAttribute("data-on", "");
      };
      const prepareSelected = (away: string | null) => {
        if (!selectedLabel) return;
        switchOn(selectedLabel);
        if (away === "left" || away === "right") {
          if (selectedLabel.dataset.offscreen !== away)
            selectedLabel.dataset.offscreen = away;
        } else if (selectedLabel.dataset.offscreen)
          delete selectedLabel.dataset.offscreen;
      };
      const sizeOf = (element: HTMLElement | null | undefined) =>
        element
          ? { w: element.offsetWidth, h: element.offsetHeight }
          : { w: 0, h: 0 };
      const labelElements = layer
        ? [
            ...layer.querySelectorAll<HTMLElement>(
              ".obs-lane-label, .obs-row-label, .obs-plane-label",
            ),
          ]
        : [];
      const laneOf = (element: HTMLElement): LaneSide | null => {
        const lane = element.parentElement?.classList;
        return lane?.contains("obs-lane-left")
          ? "left"
          : lane?.contains("obs-lane-right")
            ? "right"
            : null;
      };
      // Label heights (a lane label may wrap to a second line in its 132px
      // lane, a plane's name always does below 700px) and widths, as shown.
      const heights = new Map<string, number>();
      const widths = new Map<string, number>();
      const rowPitch =
        (1.66 / Math.max(1, observatoryLayout.groups.length - 1)) *
        view.scale *
        zoom;
      // Names outside the lanes (the matrix's rows at every width, the
      // planes below 700px): switched on, then read (as above).
      const nameKind =
        labelMode === "matrix"
          ? "row"
          : labelMode === "evidence" && !lanesOn
            ? "plane"
            : null;
      if (nameKind) {
        for (const element of labelElements)
          if (
            labelAlpha > 0 &&
            !laneOf(element) &&
            element.dataset.kind === nameKind
          )
            switchOn(element);
        for (const element of labelElements)
          if (!laneOf(element) && element.hasAttribute("data-on")) {
            const key = element.dataset.key ?? "";
            const size = sizeOf(element);
            widths.set(key, size.w);
            heights.set(key, size.h || 16);
          }
      }
      if (labelMode === "matrix") {
        // The matrix's rows are named beside their first column, like a
        // table's row heads: a name ends 18px before its row's first mark
        // (clear of a selection ring there) and needs no leader. When the
        // names would leave the view (a phone's matrix scrolled sideways,
        // or a zoom) they stay at its left edge as a frozen column, like a
        // table's first column: the marks pass under the column's edge and
        // are cropped there (scrolling back shows them), so a name never
        // sits over a mark and every row in view stays named.
        const visibleLeft = lanesOn ? 0 : stage.scrollLeft;
        let columnShift = 0;
        let columnLeft = Infinity;
        let columnRight = -Infinity;
        for (const item of labelItems) {
          if (item.kind !== "row") continue;
          const labelWidth = widths.get(item.key);
          if (labelWidth === undefined) {
            columnLeft = Infinity;
            break;
          }
          columnLeft = Math.min(columnLeft, item.fromX - 18 - labelWidth);
          columnRight = Math.max(columnRight, item.fromX - 18);
        }
        if (Number.isFinite(columnLeft))
          columnShift = Math.max(0, visibleLeft + 12 - columnLeft);
        if (columnShift > 0) {
          clip.x = Math.max(clip.x, columnRight + columnShift + 6);
          clip.w = Math.max(1, (lanesOn ? width - LANE_WIDTH : width) - clip.x);
          frozenEdge = clip.x;
        }
        for (const item of labelItems)
          if (item.kind === "row")
            placed.set(item.key, {
              lane: null,
              y: item.y,
              ax: item.fromX - 10 + columnShift,
              ay: item.y,
              opacity: labelAlpha,
            });
      }
      if (lanesOn && labelMode) {
        const sideOf = new Map<string, { side: LaneSide; opacity: number }>();
        for (const item of labelItems)
          if (item.kind !== "row")
            sideOf.set(
              item.key,
              item.kind === "domain"
                ? laneFor(item.key, item.x, item.z, now, reduced)
                : { side: "left", opacity: 1 },
            );
        let selectedLane:
          | { side: LaneSide; opacity: number; want: number }
          | undefined;
        if (selectedNode) {
          if (labelMode === "matrix")
            selectedLane = {
              side: "right",
              opacity: 1,
              want: selectedNode.y - rowPitch / 2,
            };
          else
            selectedLane = {
              ...laneFor(
                "selected",
                selectedNode.x,
                -selectedNode.depth,
                now,
                reduced,
                true,
              ),
              want: selectedNode.y,
            };
        }
        // Writes: switch on every label this frame shows, in its lane.
        for (const element of labelElements) {
          const lane = laneOf(element);
          const wanted = sideOf.get(element.dataset.key ?? "");
          if (
            lane &&
            wanted &&
            wanted.side === lane &&
            wanted.opacity * labelAlpha > 0
          )
            switchOn(element);
        }
        if (selectedLane) prepareSelected(awayOf(selectedNode));
        // Reads: their sizes as shown.
        for (const element of labelElements)
          if (laneOf(element) && element.hasAttribute("data-on"))
            heights.set(element.dataset.key ?? "", element.offsetHeight || 16);
        const selectedSize = selectedLane
          ? sizeOf(selectedLabel)
          : { w: 0, h: 0 };
        const perLane: Record<
          LaneSide,
          { key: string; y: number; h: number }[]
        > = { left: [], right: [] };
        for (const item of labelItems) {
          const lane = sideOf.get(item.key);
          if (!lane) continue;
          perLane[lane.side].push({
            key: item.key,
            y: item.y,
            h: heights.get(item.key) ?? 16,
          });
          placed.set(item.key, {
            lane: lane.side,
            y: item.y,
            ax: lane.side === "left" ? leftLaneX : rightLaneX,
            ay: item.y,
            opacity: lane.opacity * labelAlpha,
          });
        }
        if (selectedLane)
          perLane[selectedLane.side].push({
            key: "selected",
            y: selectedLane.want,
            h: selectedSize.h || 16,
          });
        for (const side of ["left", "right"] as const) {
          const positions = placeInLane(
            perLane[side],
            chrome.top,
            chrome.bottom,
          );
          for (const [key, y] of positions) {
            if (key === "selected" && selectedLane) {
              selectedPlace = {
                x:
                  side === "left"
                    ? LANE_WIDTH - 8 - selectedSize.w
                    : width - LANE_WIDTH + 8,
                y: y - selectedSize.h / 2,
                w: selectedSize.w,
                h: selectedSize.h,
                lane: side,
                opacity: selectedLane.opacity * labelAlpha,
              };
              continue;
            }
            const entry = placed.get(key);
            if (entry) {
              entry.y = y;
              entry.ay = y;
            }
          }
        }
      } else if (labelMode) {
        // No lanes: the evidence planes are named in a narrow lane of their
        // own; the turning layouts leave naming to the domain band below.
        if (labelMode === "evidence") {
          // Each plane's name sits in its lane, right-aligned at the lane's
          // edge, kept apart from its neighbours as in a lane from 700px.
          const lane = phoneInset("evidence");
          const positions = placeInLane(
            labelItems
              .filter((item) => item.kind === "plane")
              .map((item) => ({
                key: item.key,
                y: item.y,
                h: heights.get(item.key) ?? 32,
              })),
            chrome.top + 42,
            chrome.bottom,
          );
          for (const [key, y] of positions)
            placed.set(key, {
              lane: null,
              y,
              ax: lane,
              ay: y,
              opacity: labelAlpha,
            });
        }
        if (selectedNode) {
          prepareSelected(awayOf(selectedNode));
          const size = sizeOf(selectedLabel);
          const left = stage.scrollLeft;
          const room = stage.clientWidth;
          const x = Math.max(
            left + 12,
            Math.min(left + room - 12 - size.w, selectedNode.x - 16),
          );
          selectedPlace = {
            x,
            y: chrome.top,
            w: size.w,
            h: size.h,
            lane: null,
            opacity: labelAlpha,
          };
        }
      }
      // A lane switch belongs to a label this frame lays out. One begun for
      // a label the frame no longer places (the old layout's names as they
      // step aside, the selected name once the matrix pins it to the right,
      // a capability a filter empties) ends here: left running, it would
      // keep a still field repainting the same picture on every frame.
      for (const [key, lane] of lanes)
        if (lane.switching && !laidOut.has(key)) lane.switching = undefined;
      // Below 700px the selected name has the band under the header: the
      // field starts below it, so no mark is drawn under the name (a zoom
      // can bring marks up there).
      if (!lanesOn) {
        const band = chrome.top + Math.max(17, selectedPlace?.h ?? 0) + 6;
        if (band > clip.y) {
          clip.h = Math.max(1, clip.h - (band - clip.y));
          clip.y = band;
        }
      }
      // A row whose line a zoom has pushed out of the field is cropped with
      // its marks: its name goes too, never over the header or the footer.
      for (const item of labelItems) {
        if (item.kind !== "row") continue;
        const entry = placed.get(item.key);
        if (entry && (item.y < clip.y + 8 || item.y > clip.y + clip.h - 8))
          entry.opacity = 0;
      }
      const selectedAway = awayOf(selectedNode);

      // Leaders and the inner frame rules are ground, painted before every
      // mark. From 700px they are clipped to the field plus a 4px stub into
      // each lane, so nothing is ever drawn under a label.
      ctx.save();
      const ruleTop = Math.round(chrome.top);
      const ruleTall = Math.max(0, Math.round(chrome.bottom) - ruleTop);
      ctx.fillStyle = LANE_RULE;
      // The matrix is a table whose names sit across the left lane's edge:
      // both lane rules step aside together while its names show (fading
      // as they arrive), so the frame stays even.
      const rules = labelMode === "matrix" ? 1 - labelAlpha : 1;
      if (lanesOn && rules > 0) {
        ctx.globalAlpha = rules;
        ctx.fillRect(LANE_WIDTH, ruleTop, 1, ruleTall);
        ctx.fillRect(width - LANE_WIDTH - 1, ruleTop, 1, ruleTall);
        ctx.globalAlpha = 1;
      }
      // A frozen name column's edge is a rule too, and nothing crosses it.
      // It runs beside the rows only, below the selected name's band.
      if (frozenEdge !== null)
        ctx.fillRect(
          Math.round(frozenEdge) - 3,
          Math.round(clip.y),
          1,
          Math.max(0, Math.round(clip.h)),
        );
      if (lanesOn || frozenEdge !== null) {
        const left = Math.max(
          lanesOn ? LANE_WIDTH - 4 : 0,
          frozenEdge ?? -Infinity,
        );
        const right = lanesOn ? width - LANE_WIDTH + 4 : width;
        ctx.beginPath();
        ctx.rect(left, 0, right - left, height);
        ctx.clip();
      }
      ctx.lineWidth = 1;
      const strengths = new Map<string, number>();
      for (const item of labelItems) {
        const entry = placed.get(item.key);
        if (!entry || entry.opacity <= 0) continue;
        // A row's name sits against its first mark and needs no leader.
        if (item.kind === "row") continue;
        // A capability's leader dims with its centroid, as its lane does.
        const strength = leaderStrength(
          item.z,
          item.kind === "domain" ? item.x : item.fromX,
          entry.lane ?? "left",
          width / 2,
          width,
        );
        strengths.set(item.key, strength);
        ctx.globalAlpha = strength * entry.opacity;
        ctx.strokeStyle = item.ink;
        ctx.beginPath();
        ctx.moveTo(item.fromX, item.fromY);
        ctx.lineTo(entry.ax, entry.ay);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      let leaderLength = 0;
      // A selected record outside the visible field (scrolled away in a
      // phone's matrix, or pushed out by a zoom) gets no leader: its name
      // points the way instead (data-offscreen), never a line to nowhere.
      if (
        selectedNode &&
        selectedPlace &&
        selectedPlace.opacity > 0 &&
        !selectedAway
      ) {
        const path: [number, number][] = [];
        const { x, y } = selectedNode;
        if (selectedPlace.lane) {
          const endX = selectedPlace.lane === "left" ? leftLaneX : rightLaneX;
          const endY = selectedPlace.y + selectedPlace.h / 2;
          if (labelMode === "matrix") {
            // Up into the gap between rows, then along it: never over a row.
            const gapY = y - rowPitch / 2;
            path.push([x, y - 11], [x, gapY], [endX, endY]);
          } else {
            const angle = Math.atan2(endY - y, endX - x);
            path.push(
              [x + Math.cos(angle) * 11, y + Math.sin(angle) * 11],
              [endX, endY],
            );
          }
        } else {
          const endX = Math.max(
            selectedPlace.x + 6,
            Math.min(selectedPlace.x + selectedPlace.w - 6, x),
          );
          const endY = selectedPlace.y + selectedPlace.h + 3;
          const angle = Math.atan2(endY - y, endX - x);
          path.push(
            [x + Math.cos(angle) * 11, y + Math.sin(angle) * 11],
            [endX, endY],
          );
        }
        ctx.strokeStyle = AMBER;
        ctx.globalAlpha = selectedPlace.opacity;
        ctx.beginPath();
        path.forEach(([px, py], index) => {
          if (index) {
            ctx.lineTo(px, py);
            leaderLength += Math.hypot(
              px - path[index - 1][0],
              py - path[index - 1][1],
            );
          } else ctx.moveTo(px, py);
        });
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      ctx.restore();

      ctx.save();
      clipField();
      // The selected record's other capabilities: dashed ground to each
      // cluster's centroid, beneath the points.
      if (selectedNode && state.mode === "atlas" && blend === 1) {
        const memberships =
          benchmarks.find((record) => record.id === state.selected)
            ?.classification.domains || [];
        ctx.lineWidth = 0.7;
        ctx.setLineDash([2, 5]);
        for (const item of labelItems) {
          if (item.kind !== "domain") continue;
          if (!memberships.includes(item.key.slice("domain:".length))) continue;
          ctx.strokeStyle = item.ink;
          ctx.globalAlpha = 0.53;
          ctx.beginPath();
          ctx.moveTo(selectedNode.x, selectedNode.y);
          ctx.lineTo(item.fromX, item.fromY);
          ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
      }
      // The selection ring is painted before the points, so a neighbour
      // inside it is never covered. A selected record scrolled under the
      // matrix's name column keeps no stray arc at the column's edge.
      if (selectedNode && !selectedAway) {
        ctx.strokeStyle = AMBER;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(selectedNode.x, selectedNode.y, 10, 0, Math.PI * 2);
        ctx.stroke();
      }
      // The record under the pointer (the one the footer names) gets a
      // neutral ring, also beneath the points.
      const hoveredNode =
        hoveredId &&
        hoveredId !== state.selected &&
        state.visibleIds.has(hoveredId)
          ? projected.find((node) => node.id === hoveredId)
          : undefined;
      if (hoveredNode) {
        ctx.strokeStyle = HOVER_RING;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.arc(hoveredNode.x, hoveredNode.y, 7, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (state.visibleIds !== lastVisibleIds) {
        lastVisibleIds = state.visibleIds;
        presenceTime = now - 16;
      }
      const presenceStep = Math.max(0, now - presenceTime);
      presenceTime = now;
      let presenceMoving = false;
      observatoryLayout.nodes.forEach((node, index) => {
        const target = state.visibleIds.has(node.id) ? 1 : 0;
        if (!presenceReady || reduced) presence[index] = target;
        else if (presence[index] !== target) {
          const rate = presenceStep / (target ? discloseMs : ackMs);
          presence[index] = target
            ? Math.min(1, presence[index] + rate)
            : Math.max(0, presence[index] - rate);
          if (presence[index] !== target) presenceMoving = true;
        }
      });
      presenceReady = true;
      const radius =
        state.mode === "evidence" ? (width < 600 ? 1.3 : 1.7) : 2.1;
      const dot = (node: ProjectedNode, fill: string) => {
        ctx.beginPath();
        ctx.arc(node.x, node.y, radius, 0, Math.PI * 2);
        if (node.reportOnly) {
          // Report-only records stay hollow: ground inside, ink on the rim.
          ctx.fillStyle = OBSERVATORY_GROUND;
          ctx.fill();
          ctx.strokeStyle = fill;
          ctx.lineWidth = 1.2;
          ctx.stroke();
        } else {
          ctx.fillStyle = fill;
          ctx.fill();
        }
      };
      const alphaOf = (node: ProjectedNode, index: number) => {
        const depthAlpha =
          Math.max(0.42, Math.min(1, 0.82 - node.depth * 0.2)) *
          (node.domain === selectedGroup ? 1 : 0.8);
        const full = Math.max(floors.get(node.color) ?? 0.5, depthAlpha);
        return GHOST_ALPHA + (full - GHOST_ALPHA) * ease(presence[index]);
      };
      // Records outside the filter are declared ground: faint, and painted
      // first so they never cover a record in view.
      projected.forEach((node, index) => {
        if (!state.visibleIds.has(node.id))
          dot(node, ink(node.color, alphaOf(node, index)));
      });
      const inView = projected
        .map((node, index) => ({ node, index }))
        .filter(({ node }) => state.visibleIds.has(node.id))
        .sort((a, b) => b.node.depth - a.node.depth);
      for (const { node, index } of inView)
        dot(node, ink(node.color, alphaOf(node, index)));
      if (selectedNode && !selectedAway) {
        ctx.fillStyle = SELECTED_CORE;
        ctx.beginPath();
        ctx.arc(selectedNode.x, selectedNode.y, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      // The scroller's edge: while more of the matrix lies to the right, the
      // rows fade into the ground over the last 28px of the view (the
      // footer's words say it scrolls). The band under the header, where
      // the selected name sits, is left alone.
      const viewRight = stage.scrollLeft + stage.clientWidth;
      if (scrolls && labelMode === "matrix" && width - viewRight > 1) {
        const fade = ctx.createLinearGradient(viewRight - 28, 0, viewRight, 0);
        fade.addColorStop(0, GROUND_CLEAR);
        fade.addColorStop(1, OBSERVATORY_GROUND);
        ctx.fillStyle = fade;
        const top = chrome.top + 24;
        ctx.fillRect(viewRight - 28, top, 28, Math.max(0, chrome.bottom - top));
      }
      // The frozen name column's edge: the marks scrolled under it come out
      // of the ground over 16px past its rule, never cut mid-dot.
      if (frozenEdge !== null) {
        const fade = ctx.createLinearGradient(
          frozenEdge,
          0,
          frozenEdge + 16,
          0,
        );
        fade.addColorStop(0, OBSERVATORY_GROUND);
        fade.addColorStop(1, GROUND_CLEAR);
        ctx.fillStyle = fade;
        ctx.fillRect(frozenEdge, clip.y, 16, clip.h);
      }
      ctx.restore();

      /* ---- Write the label layer: same frame as the leaders ----------- */
      if (layer) {
        for (const element of labelElements) {
          const key = element.dataset.key ?? "";
          const entry = placed.get(key);
          const lane = laneOf(element);
          const on = Boolean(
            entry &&
              entry.opacity > 0 &&
              (lanesOn ? entry.lane === lane : lane === null),
          );
          if (!on) {
            if (element.hasAttribute("data-on"))
              element.removeAttribute("data-on");
            continue;
          }
          if (!element.hasAttribute("data-on"))
            element.setAttribute("data-on", "");
          // The individual translate property: a move, never a scale, so the
          // text keeps its measured size.
          const half = (heights.get(key) ?? 16) / 2;
          const translate = lane
            ? `0px ${(entry!.y - half).toFixed(1)}px`
            : `calc(${(entry!.ax - 8).toFixed(1)}px - 100%) ${(entry!.y - half).toFixed(1)}px`;
          if (element.style.translate !== translate)
            element.style.translate = translate;
          const opacity = String(Math.round(entry!.opacity * 1000) / 1000);
          if (element.style.opacity !== opacity)
            element.style.opacity = opacity;
        }
        if (selectedLabel) {
          if (selectedPlace && selectedPlace.opacity > 0) {
            if (!selectedLabel.hasAttribute("data-on"))
              selectedLabel.setAttribute("data-on", "");
            selectedLabel.dataset.lane = selectedPlace.lane ?? "band";
            if (selectedAway === "left" || selectedAway === "right")
              selectedLabel.dataset.offscreen = selectedAway;
            else if (selectedLabel.dataset.offscreen)
              delete selectedLabel.dataset.offscreen;
            const translate = `${selectedPlace.x.toFixed(1)}px ${selectedPlace.y.toFixed(1)}px`;
            if (selectedLabel.style.translate !== translate)
              selectedLabel.style.translate = translate;
            const opacity = String(
              Math.round(selectedPlace.opacity * 1000) / 1000,
            );
            if (selectedLabel.style.opacity !== opacity)
              selectedLabel.style.opacity = opacity;
          } else if (selectedLabel.hasAttribute("data-on"))
            selectedLabel.removeAttribute("data-on");
        }
      }
      let centroids: ProjectedCentroid[] | undefined;
      if (TELEMETRY) {
        centroids = labelItems.map((item) => {
          const entry = placed.get(item.key);
          return {
            key: item.key,
            x: round(item.fromX),
            y: round(item.fromY),
            z: round(item.z, 3),
            ...(item.kind === "domain" ? { cx: round(item.x) } : {}),
            lane: entry?.lane ?? null,
            ax: round(entry?.ax ?? item.x),
            ay: round(entry?.ay ?? item.y),
            opacity: round(entry?.opacity ?? 0, 3),
            leader: round(strengths.get(item.key) ?? 0, 3),
          };
        });
        if (selectedNode && selectedPlace)
          centroids.push({
            key: "selected",
            x: round(selectedNode.x),
            y: round(selectedNode.y),
            z: round(-selectedNode.depth, 3),
            lane: selectedPlace.lane,
            ax: round(
              selectedPlace.lane === "left"
                ? leftLaneX
                : selectedPlace.lane === "right"
                  ? rightLaneX
                  : selectedPlace.x,
            ),
            ay: round(selectedPlace.y + selectedPlace.h / 2),
            opacity: round(selectedPlace.opacity, 3),
          });
      }
      state.onProjectedCentroids?.({
        mode: labelMode,
        lanes: lanesOn,
        centroids,
      });

      canvas.dataset.layout = state.mode;
      canvas.dataset.motion = rotating ? "running" : "paused";
      canvas.dataset.held = String(held);
      canvas.dataset.visibleRecords = String(state.visibleIds.size);
      canvas.dataset.selectedId = state.selected;
      canvas.dataset.frame = String(++paintCount);
      canvas.dataset.cameraFocus = focused ? "domain" : "all";
      canvas.dataset.cameraMoving = String(cameraProgress < 1);
      canvas.dataset.blend = String(Math.round(blend * 1000) / 1000);
      canvas.dataset.leaderLength = String(round(leaderLength));
      if (TELEMETRY) {
        canvas.dataset.laneLog = laneLog.join(" ");
        canvas.dataset.view = JSON.stringify({
          yaw: sceneYaw,
          pitch: scenePitch,
          zoom,
          projection,
          center: cameraCenter,
          view,
        });
      }
      const fading =
        presenceMoving ||
        (labelMode !== null && labelAlpha < 1) ||
        [...lanes.values()].some((lane) => lane.switching);
      if (
        advancing ||
        blend < 1 ||
        cameraProgress < 1 ||
        tableMoving ||
        (fading && !reduced)
      )
        schedule();
    }

    const hit = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      const inField = (node: ProjectedNode) =>
        node.x >= lastClip.x &&
        node.x <= lastClip.x + lastClip.w &&
        node.y >= lastClip.y &&
        node.y <= lastClip.y + lastClip.h;
      return (
        projected
          .filter(
            (node) => propsRef.current.visibleIds.has(node.id) && inField(node),
          )
          .map((node) => ({
            id: node.id,
            distance: Math.hypot(node.x - x, node.y - y),
          }))
          .filter((node) => node.distance < 13)
          .sort((a, b) => a.distance - b.distance)[0]?.id || ""
      );
    };
    const setHeld = () => {
      const next = pointerInside || focusInside;
      if (next === held) return;
      held = next;
      canvas.dataset.held = String(held);
      propsRef.current.onHeldChange?.(held);
      if (!held) {
        lastTime = 0;
        schedule();
      }
    };
    // The reader is pointing at the field: hold the turn so a target does
    // not drift away from the pointer. A real move or press starts the hold
    // (a scroll that brings the stage under a still pointer does not).
    const pointerOver = () => {
      if (pointerInside) return;
      pointerInside = true;
      setHeld();
    };
    const pointerAway = () => {
      pointerInside = false;
      setHeld();
    };
    // Focus holds the turn when the reader works the stage from the
    // keyboard. A mouse click on Recenter, Focus or a zoom button also
    // leaves focus inside the stage, but that reader is pointing, and the
    // pointer's own hold ends when it leaves; so only keyboard focus
    // (:focus-visible), or a key pressed while focus is inside, holds.
    const keyboardFocus = (target: EventTarget | null) => {
      try {
        return target instanceof Element && target.matches(":focus-visible");
      } catch {
        return true;
      }
    };
    const focusIn = (event: FocusEvent) => {
      focusInside = keyboardFocus(event.target);
      setHeld();
    };
    const keyDown = () => {
      if (focusInside || !stage.contains(document.activeElement)) return;
      focusInside = true;
      setHeld();
    };
    const focusOut = (event: FocusEvent) => {
      if (
        event.relatedTarget instanceof Node &&
        stage.contains(event.relatedTarget)
      )
        return;
      focusInside = false;
      setHeld();
    };
    const pointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      cameraProgress = 1;
      drag = {
        x: event.clientX,
        y: event.clientY,
        originX: event.clientX,
        originY: event.clientY,
        moved: false,
        pointerId: event.pointerId,
      };
      canvas.setPointerCapture(event.pointerId);
    };
    const pointerMove = (event: PointerEvent) => {
      if (drag) {
        const dx = event.clientX - drag.x;
        const dy = event.clientY - drag.y;
        if (
          Math.hypot(
            event.clientX - drag.originX,
            event.clientY - drag.originY,
          ) > 4
        )
          drag.moved = true;
        if (propsRef.current.mode !== "matrix") {
          yaw += dx * 0.004;
          pitch = Math.max(-0.8, Math.min(0.8, pitch + dy * 0.004));
        }
        drag.x = event.clientX;
        drag.y = event.clientY;
        schedule();
      } else {
        const id = hit(event);
        canvas.style.cursor = id
          ? "pointer"
          : propsRef.current.mode === "matrix"
            ? "default"
            : "grab";
        if (id !== hoveredId) {
          hoveredId = id;
          schedule();
        }
        propsRef.current.onHover(id);
      }
    };
    const pointerUp = (event: PointerEvent) => {
      if (!drag) return;
      if (!drag.moved) {
        const id = hit(event);
        if (id) propsRef.current.onSelect(id);
      }
      if (canvas.hasPointerCapture(drag.pointerId))
        canvas.releasePointerCapture(drag.pointerId);
      drag = null;
      schedule();
    };
    const pointerCancel = () => {
      drag = null;
      schedule();
    };
    const pointerLeave = () => {
      if (hoveredId) {
        hoveredId = "";
        schedule();
      }
      propsRef.current.onHover("");
    };
    const visibilityChange = () => {
      lastTime = 0;
      if (document.hidden && frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      } else schedule();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    observer.observe(stage);
    // One callback can carry several changes for the canvas (out and back in
    // within a frame, as when the window is resized and restored): the last
    // one is the current state.
    const intersection = new IntersectionObserver((entries) => {
      const entry = entries[entries.length - 1];
      visible = entry.isIntersecting;
      canvas.dataset.visibility = visible ? "visible" : "offscreen";
      lastTime = 0;
      if (!visible && frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      } else schedule();
    });
    intersection.observe(canvas);
    canvas.dataset.held = "false";
    canvas.addEventListener("pointerdown", pointerDown);
    canvas.addEventListener("pointermove", pointerMove);
    canvas.addEventListener("pointerup", pointerUp);
    canvas.addEventListener("pointercancel", pointerCancel);
    canvas.addEventListener("pointerleave", pointerLeave);
    stage.addEventListener("pointermove", pointerOver);
    stage.addEventListener("pointerdown", pointerOver);
    stage.addEventListener("pointerleave", pointerAway);
    stage.addEventListener("pointercancel", pointerAway);
    stage.addEventListener("focusin", focusIn);
    stage.addEventListener("focusout", focusOut);
    stage.addEventListener("keydown", keyDown);
    // A phone's matrix scrolls sideways: the selected name follows the view.
    stage.addEventListener("scroll", schedule, { passive: true });
    document.addEventListener("visibilitychange", visibilityChange);
    void document.fonts?.ready.then(() => {
      if (!disposed) resize();
    });
    // A face that arrives later changes the labels' sizes: place them again
    // (a still field draws no frame of its own).
    document.fonts?.addEventListener?.("loadingdone", fontsArrived);
    invalidate.current = schedule;
    resize();
    return () => {
      disposed = true;
      if (frame) cancelAnimationFrame(frame);
      observer.disconnect();
      intersection.disconnect();
      canvas.removeEventListener("pointerdown", pointerDown);
      canvas.removeEventListener("pointermove", pointerMove);
      canvas.removeEventListener("pointerup", pointerUp);
      canvas.removeEventListener("pointercancel", pointerCancel);
      canvas.removeEventListener("pointerleave", pointerLeave);
      stage.removeEventListener("pointermove", pointerOver);
      stage.removeEventListener("pointerdown", pointerOver);
      stage.removeEventListener("pointerleave", pointerAway);
      stage.removeEventListener("pointercancel", pointerAway);
      stage.removeEventListener("focusin", focusIn);
      stage.removeEventListener("focusout", focusOut);
      stage.removeEventListener("keydown", keyDown);
      stage.removeEventListener("scroll", schedule);
      document.removeEventListener("visibilitychange", visibilityChange);
      document.fonts?.removeEventListener?.("loadingdone", fontsArrived);
      invalidate.current = () => {};
    };
  }, []);

  // The morph is timed from the press, not from its first frame, so a busy
  // main thread cannot stretch it past its 520ms.
  useEffect(() => {
    if (props.mode === lastModeProp.current) return;
    lastModeProp.current = props.mode;
    modeChangedAt.current = performance.now();
  }, [props.mode]);

  useEffect(() => {
    invalidate.current();
  }, [
    props.mode,
    props.selected,
    props.visibleIds,
    props.paused,
    props.reducedMotion,
    props.zoom,
    props.cameraAction,
  ]);

  return (
    <>
      <canvas
        ref={canvasRef}
        className="obs-canvas"
        tabIndex={0}
        role="group"
        aria-label={`Interactive ${props.mode} benchmark catalog, ${props.visibleIds.size} records. Use arrow keys to select a record, Home or End to jump.`}
        aria-describedby={props.descriptionId}
        onKeyDown={(event) => {
          if (
            ![
              "ArrowLeft",
              "ArrowRight",
              "ArrowUp",
              "ArrowDown",
              "Home",
              "End",
            ].includes(event.key)
          )
            return;
          event.preventDefault();
          const selected = nextObservatorySelection(
            [...props.visibleIds],
            props.selected,
            event.key,
          );
          if (selected) props.onSelect(selected);
        }}
      >
        Interactive catalog visualization. The data ledger below provides every
        record as an accessible table.
      </canvas>
      {fallback && (
        <p className="obs-canvas-fallback">
          Canvas is unavailable. Every record remains available in the data
          ledger below.
        </p>
      )}
    </>
  );
}

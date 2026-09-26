import { useEffect, useRef, useState } from "react";
import { benchmarks } from "../../lib/catalog";
import {
  buildObservatoryLayout,
  nextObservatorySelection,
  projectObservatoryPoint,
  interpolateObservatoryAngle,
} from "../../lib/observatory";
import type { ObservatoryMode, Point3 } from "../../lib/observatory";

export const observatoryLayout = buildObservatoryLayout(benchmarks);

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

export default function ObservatoryCanvas(props: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const invalidate = useRef<() => void>(() => {});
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
    let lastCameraAction = propsRef.current.cameraAction.id;
    let focused = false;
    let drawnMode: ObservatoryMode = propsRef.current.mode;
    let blend = 1;
    let lastPositions: Point3[] = observatoryLayout.nodes.map((node) => [
      ...node.positions[drawnMode],
    ]);
    let fromPositions = lastPositions;
    let lastGroupPositions: Point3[] = observatoryLayout.groups.map((group) => [
      ...group.positions[drawnMode],
    ]);
    let fromGroupPositions = lastGroupPositions;
    let projected: ProjectedNode[] = [];
    let drag: {
      x: number;
      y: number;
      originX: number;
      originY: number;
      moved: boolean;
      pointerId: number;
    } | null = null;
    const names = new Map(benchmarks.map((record) => [record.id, record.name]));

    const schedule = () => {
      if (!frame && !disposed && visible && !document.hidden)
        frame = requestAnimationFrame(draw);
    };

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      schedule();
    };

    function draw(now: number) {
      frame = 0;
      if (disposed || !visible || document.hidden) return;
      const state = propsRef.current;
      const elapsed = lastTime ? Math.min(48, now - lastTime) : 16;
      lastTime = now;
      if (state.mode !== drawnMode) {
        fromPositions = lastPositions.map((point) => [...point]);
        fromGroupPositions = lastGroupPositions.map((point) => [...point]);
        drawnMode = state.mode;
        modeFromYaw = lastSceneYaw;
        modeFromPitch = lastScenePitch;
        modeFromProjection = lastProjection;
        blend = state.reducedMotion ? 1 : 0;
      }
      blend = state.reducedMotion ? 1 : Math.min(1, blend + elapsed / 680);
      const easing = 1 - Math.pow(1 - blend, 3);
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
        cameraProgress = state.reducedMotion ? 1 : 0;
      }
      if (cameraProgress < 1 || cameraNeedsCommit) {
        cameraProgress = state.reducedMotion
          ? 1
          : Math.min(1, cameraProgress + elapsed / 420);
        const progress = 1 - Math.pow(1 - cameraProgress, 3);
        cameraCenter = cameraTargetCenter.map(
          (value, axis) =>
            cameraFromCenter[axis] +
            (value - cameraFromCenter[axis]) * progress,
        ) as Point3;
        yaw = cameraFromYaw + (cameraTargetYaw - cameraFromYaw) * progress;
        pitch =
          cameraFromPitch + (cameraTargetPitch - cameraFromPitch) * progress;
      }
      const playing =
        !state.paused &&
        !state.reducedMotion &&
        state.mode !== "matrix" &&
        !drag &&
        !focused &&
        blend === 1 &&
        cameraProgress === 1;
      if (playing) yaw += elapsed * 0.000037;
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
      const project = (point: Point3) =>
        projectObservatoryPoint(
          point.map((value, axis) => value - cameraCenter[axis]) as Point3,
          sceneYaw,
          scenePitch,
          width,
          height,
          state.zoom,
          projection,
        );
      ctx.fillStyle = "#0c0e13";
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

      ctx.lineWidth = 0.75;
      if ((state.mode !== "matrix" && state.mode !== "evidence") || blend < 1) {
        ctx.globalAlpha = state.mode === "matrix" ? 1 - easing : 1;
        const edge = 1.03;
        for (let tick = -4; tick <= 4; tick += 1) {
          const t = (tick / 4) * edge;
          line([-edge, edge, t], [edge, edge, t], "#262b36");
          line([t, edge, -edge], [t, edge, edge], "#262b36");
          line([-edge, -edge, t], [-edge, edge, t], "#1d212a");
          line([-edge, t, -edge], [-edge, t, edge], "#1d212a");
        }
        for (const x of [-edge, edge])
          for (const z of [-edge, edge])
            line([x, -edge, z], [x, edge, z], "#2b303b");
        for (const y of [-edge, edge]) {
          line([-edge, y, -edge], [edge, y, -edge], "#2b303b");
          line([-edge, y, edge], [edge, y, edge], "#2b303b");
          line([-edge, y, -edge], [-edge, y, edge], "#2b303b");
          line([edge, y, -edge], [edge, y, edge], "#2b303b");
        }
        ctx.globalAlpha = 1;
      }
      if (state.mode === "evidence") {
        ctx.globalAlpha = easing;
        for (const layer of observatoryLayout.evidenceLayers) {
          const y = layer.height;
          for (let tick = -4; tick <= 4; tick += 1) {
            const offset = tick * 0.22;
            line([-0.88, y, offset], [0.88, y, offset], "#2c323f66");
            line([offset, y, -0.88], [offset, y, 0.88], "#2c323f66");
          }
          line([-0.88, y, -0.88], [0.88, y, -0.88], "#8a93a577");
          line([-0.88, y, 0.88], [0.88, y, 0.88], "#8a93a577");
          line([-0.88, y, -0.88], [-0.88, y, 0.88], "#8a93a577");
          line([0.88, y, -0.88], [0.88, y, 0.88], "#8a93a577");
        }
        ctx.globalAlpha = 1;
      }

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
      const selectedNode = projected.find((node) => node.id === state.selected);
      const selectedGroup = selectedNode?.domain;

      // Links show only the selected record's supplied domain memberships.
      ctx.lineWidth = 0.7;
      ctx.setLineDash([2, 5]);
      if (
        selectedNode &&
        state.visibleIds.has(selectedNode.id) &&
        state.mode === "atlas"
      ) {
        const memberships =
          benchmarks.find((record) => record.id === state.selected)
            ?.classification.domains || [];
        observatoryLayout.groups.forEach((group, index) => {
          if (!memberships.includes(group.id)) return;
          const anchor = project(lastGroupPositions[index]);
          ctx.strokeStyle = `${group.color}88`;
          ctx.beginPath();
          ctx.moveTo(selectedNode.x, selectedNode.y);
          ctx.lineTo(anchor.x, anchor.y);
          ctx.stroke();
        });
      }
      ctx.setLineDash([]);

      for (const node of [...projected].sort((a, b) => b.depth - a.depth)) {
        const included = state.visibleIds.has(node.id);
        const selected = node.id === state.selected && included;
        const focused = node.domain === selectedGroup;
        ctx.globalAlpha = included
          ? Math.max(0.42, Math.min(1, 0.82 - node.depth * 0.2))
          : 0.06;
        ctx.strokeStyle = selected ? "#fff4e8" : node.color;
        ctx.fillStyle = selected ? "#fff4e8" : node.color;
        ctx.lineWidth = focused ? 1.05 : 0.85;
        ctx.beginPath();
        ctx.arc(
          node.x,
          node.y,
          selected
            ? 4
            : state.mode === "evidence"
              ? width < 600
                ? 1.3
                : 1.7
              : 2.1,
          0,
          Math.PI * 2,
        );
        if (node.reportOnly) ctx.stroke();
        else {
          ctx.globalAlpha *= focused || selected ? 1 : 0.8;
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;

      ctx.font = '500 12px "Inter Variable", Inter, sans-serif';
      const labelBoxes: {
        x: number;
        y: number;
        width: number;
        height: number;
      }[] = [];
      // Labels sit over dense point clouds; a background-coloured halo keeps
      // them legible without an opaque box.
      const haloText = (text: string, x: number, y: number) => {
        const fill = ctx.fillStyle;
        ctx.lineJoin = "round";
        ctx.lineWidth = 4;
        ctx.strokeStyle = "#0c0e13e6";
        ctx.strokeText(text, x, y);
        ctx.fillStyle = fill;
        ctx.fillText(text, x, y);
      };
      const boundLabelX = (x: number, textWidth: number, right: boolean) =>
        right
          ? Math.max(textWidth + 14, Math.min(width - 14, x))
          : Math.max(14, Math.min(width - textWidth - 14, x));
      let selectedLabel:
        | { text: string; x: number; y: number; towards: number }
        | undefined;
      if (selectedNode && state.visibleIds.has(selectedNode.id)) {
        let text = names.get(state.selected) || state.selected;
        const maxWidth = Math.min(250, width - 40);
        while (ctx.measureText(text).width > maxWidth && text.length > 4)
          text = text.replace(/…$/, "").slice(0, -1) + "…";
        const textWidth = ctx.measureText(text).width;
        const towards = selectedNode.x > width * 0.65 ? -1 : 1;
        const x = boundLabelX(
          selectedNode.x + towards * 36,
          textWidth,
          towards < 0,
        );
        const y =
          width < 500
            ? 67
            : Math.max(84, Math.min(height - 60, selectedNode.y - 38));
        selectedLabel = { text, x, y, towards };
        labelBoxes.push({
          x: (towards < 0 ? x - textWidth : x) - 4,
          y: y - 24,
          width: textWidth + 8,
          height: 20,
        });
      }
      const groupCandidates = observatoryLayout.groups
        .map((group, index) => ({
          group,
          anchor: project(lastGroupPositions[index]),
        }))
        .sort(
          (a, b) =>
            Number(b.group.id === selectedGroup) -
              Number(a.group.id === selectedGroup) ||
            a.anchor.depth - b.anchor.depth,
        );
      for (const { group, anchor } of groupCandidates) {
        if (state.mode === "evidence") continue;
        if (!group.count && state.mode !== "matrix") continue;
        if (
          state.mode !== "matrix" &&
          anchor.depth > 0.24 &&
          group.id !== selectedGroup
        )
          continue;
        const visibleCount = projected.filter(
          (node) => node.domain === group.id && state.visibleIds.has(node.id),
        ).length;
        if (!visibleCount && state.mode !== "matrix") continue;
        ctx.fillStyle = !visibleCount
          ? "#7b8190"
          : group.id === selectedGroup
            ? group.color
            : "#a3a9b6";
        const right = state.mode === "matrix" || anchor.x < width / 2;
        ctx.textAlign = right ? "right" : "left";
        const text = `${group.label.toUpperCase()}  ${String(visibleCount).padStart(2, "0")}`;
        const textWidth = ctx.measureText(text).width;
        const preferredX =
          state.mode === "matrix"
            ? anchor.x - 4
            : anchor.x + (anchor.x < width / 2 ? -10 : 10);
        const textX = boundLabelX(preferredX, textWidth, right);
        const candidateY = (
          state.mode === "matrix" ? [0] : [0, -18, 18, -36, 36]
        ).map((offset) => anchor.y + 4 + offset);
        const textY = candidateY.find((y) => {
          if (y < 67 || y > height - 64) return false;
          const box = {
            x: (right ? textX - textWidth : textX) - 4,
            y: y - 13,
            width: textWidth + 8,
            height: 17,
          };
          return !labelBoxes.some(
            (placed) =>
              box.x < placed.x + placed.width &&
              box.x + box.width > placed.x &&
              box.y < placed.y + placed.height &&
              box.y + box.height > placed.y,
          );
        });
        if (textY === undefined) continue;
        labelBoxes.push({
          x: (right ? textX - textWidth : textX) - 4,
          y: textY - 13,
          width: textWidth + 8,
          height: 17,
        });
        haloText(text, textX, textY);
        ctx.lineWidth = 1;
        ctx.strokeStyle = `${group.color}88`;
        ctx.beginPath();
        ctx.moveTo(anchor.x - 3, anchor.y);
        ctx.lineTo(anchor.x + 3, anchor.y);
        ctx.moveTo(anchor.x, anchor.y - 3);
        ctx.lineTo(anchor.x, anchor.y + 3);
        ctx.stroke();
      }
      if (state.mode === "evidence") {
        ctx.font = '500 12px "Inter Variable", Inter, sans-serif';
        ctx.textAlign = "left";
        for (const layer of observatoryLayout.evidenceLayers) {
          const count = observatoryLayout.nodes.filter(
            (node) =>
              node.evidence === layer.id && state.visibleIds.has(node.id),
          ).length;
          const anchor = project([-0.91, layer.height, 0.96]);
          const text = `${layer.label.toUpperCase()} / ${count}`;
          const textX = Math.max(
            16,
            Math.min(width - ctx.measureText(text).width - 16, anchor.x),
          );
          const textY = Math.max(68, Math.min(height - 70, anchor.y + 17));
          ctx.fillStyle = "#d5d9e1";
          ctx.fillText(text, textX, textY);
        }
      }

      if (selectedNode && selectedLabel) {
        const { x, y } = selectedNode;
        ctx.strokeStyle = "#ffa24c";
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.arc(x, y, 10, 0, Math.PI * 2);
        ctx.stroke();
        const { towards, x: labelX, y: labelY, text } = selectedLabel;
        ctx.strokeStyle = "#ffa24c77";
        ctx.beginPath();
        ctx.moveTo(x + towards * 9, y - 4);
        ctx.lineTo(labelX, labelY);
        ctx.lineTo(labelX + towards * 16, labelY);
        ctx.stroke();
        ctx.textAlign = towards > 0 ? "left" : "right";
        ctx.fillStyle = "#f7f3ec";
        haloText(text, labelX, labelY - 9);
        ctx.lineWidth = 1;
      }
      canvas.dataset.layout = state.mode;
      canvas.dataset.motion = playing ? "running" : "paused";
      canvas.dataset.visibleRecords = String(state.visibleIds.size);
      canvas.dataset.selectedId = state.selected;
      canvas.dataset.frame = String(++paintCount);
      canvas.dataset.cameraFocus = focused ? "domain" : "all";
      canvas.dataset.cameraMoving = String(cameraProgress < 1);
      if (playing || blend < 1 || cameraProgress < 1) schedule();
    }

    const hit = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      return (
        projected
          .filter((node) => propsRef.current.visibleIds.has(node.id))
          .map((node) => ({
            id: node.id,
            distance: Math.hypot(node.x - x, node.y - y),
          }))
          .filter((node) => node.distance < 13)
          .sort((a, b) => a.distance - b.distance)[0]?.id || ""
      );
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
    const pointerLeave = () => propsRef.current.onHover("");
    const visibilityChange = () => {
      lastTime = 0;
      if (document.hidden && frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      } else schedule();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    const intersection = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      canvas.dataset.visibility = visible ? "visible" : "offscreen";
      lastTime = 0;
      if (!visible && frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      } else schedule();
    });
    intersection.observe(canvas);
    canvas.addEventListener("pointerdown", pointerDown);
    canvas.addEventListener("pointermove", pointerMove);
    canvas.addEventListener("pointerup", pointerUp);
    canvas.addEventListener("pointercancel", pointerCancel);
    canvas.addEventListener("pointerleave", pointerLeave);
    document.addEventListener("visibilitychange", visibilityChange);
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
      document.removeEventListener("visibilitychange", visibilityChange);
      invalidate.current = () => {};
    };
  }, []);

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

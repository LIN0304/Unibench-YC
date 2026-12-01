import { useEffect, useRef, useState } from "react";
import { Box, Orbit, Pause, RotateCcw } from "lucide-react";
import * as THREE from "three";
import { useReducedMotion } from "../../lib/motion";
export interface StagePoint {
  id: string;
  name: string;
  value: number;
  label: string;
  color: string;
}
interface Props {
  points: StagePoint[];
  maximum: number;
  selected: string;
  onSelect: (id: string) => void;
  unit: string;
}
export function ScoreStage({
  points,
  maximum,
  selected,
  onSelect,
  unit,
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [supported, setSupported] = useState(true);
  const [orbiting, setOrbiting] = useState(false);
  // The system preference or the dashboard's Motion switch: either stops
  // the orbit and lands the bars without growing them.
  const reducedMotion = useReducedMotion();
  if (reducedMotion && orbiting) setOrbiting(false);
  const reducedRef = useRef(reducedMotion);
  reducedRef.current = reducedMotion;
  const orbitRef = useRef(false);
  orbitRef.current = orbiting && !reducedMotion;
  const data = useRef({ points, maximum, selected, onSelect });
  data.current = { points, maximum, selected, onSelect };
  const resetRef = useRef<() => void>(() => {});
  const invalidateRef = useRef<() => void>(() => {});
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const container = element;
    let renderer: THREE.WebGLRenderer;
    try {
      const c = document.createElement("canvas");
      const gl = c.getContext("webgl2", { alpha: true, antialias: true });
      if (!gl) {
        setSupported(false);
        return;
      }
      renderer = new THREE.WebGLRenderer({
        canvas: c,
        context: gl,
        alpha: true,
        antialias: true,
      });
    } catch {
      setSupported(false);
      return;
    }
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.7));
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(renderer.domElement);
    renderer.domElement.setAttribute("aria-hidden", "true");
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
    camera.position.set(10, 8.4, 15);
    camera.lookAt(0, 2, 0);
    const world = new THREE.Group();
    scene.add(world);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x625c4b, 3));
    const light = new THREE.DirectionalLight(0xffffff, 4);
    light.position.set(4, 12, 8);
    scene.add(light);
    const plane = new THREE.Mesh(
      new THREE.CylinderGeometry(8, 8, 0.13, 80),
      new THREE.MeshStandardMaterial({
        color: 0xd8dccf,
        metalness: 0.22,
        roughness: 0.8,
        transparent: true,
        opacity: 0.38,
      }),
    );
    plane.position.y = -0.14;
    world.add(plane);
    const grid = new THREE.GridHelper(17, 34, 0x8b9684, 0xb5bcac);
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.28;
    world.add(grid);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(7.6, 0.018, 8, 120),
      new THREE.MeshBasicMaterial({
        color: 0xbb7b4e,
        transparent: true,
        opacity: 0.55,
      }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.02;
    world.add(ring);
    const bars = new THREE.Group();
    world.add(bars);
    let signature = "";
    let animation = 0;
    let disposed = false;
    let contextLost = false;
    let visible = true;
    let dragging = false;
    let lastX = 0;
    let moved = 0;
    let targetRotation = 0;
    let currentRotation = 0;
    let elapsed = 0;
    let previous = performance.now();
    let dirty = true;
    function schedule() {
      if (
        !animation &&
        !disposed &&
        !contextLost &&
        visible &&
        !document.hidden
      )
        animation = requestAnimationFrame(frame);
    }
    function invalidate() {
      dirty = true;
      if (!animation) previous = performance.now();
      schedule();
    }
    function suspend() {
      cancelAnimationFrame(animation);
      animation = 0;
    }
    invalidateRef.current = invalidate;
    const applySceneTheme = () => {
      const dark = document.documentElement.dataset.theme !== "light";
      plane.material.color.set(dark ? 0x151922 : 0xdfe3ea);
      plane.material.opacity = dark ? 0.72 : 0.38;
      ring.material.color.set(dark ? 0xffa24c : 0xad5000);
      ring.material.opacity = dark ? 0.4 : 0.45;
      (grid.material as THREE.Material).opacity = dark ? 0.17 : 0.26;
      invalidate();
    };
    const themeObserver = new MutationObserver(applySceneTheme);
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    applySceneTheme();
    type Bar = {
      mesh: THREE.Mesh;
      edges: THREE.LineSegments;
      cap: THREE.Mesh;
      target: number;
      id: string;
      label: HTMLSpanElement;
    };
    let barObjects: Bar[] = [];
    const disposeObject = (obj: THREE.Object3D) =>
      obj.traverse((child) => {
        if (
          child instanceof THREE.Mesh ||
          child instanceof THREE.LineSegments
        ) {
          child.geometry.dispose();
          const materials = Array.isArray(child.material)
            ? child.material
            : [child.material];
          materials.forEach((m) => m.dispose());
        }
      });
    const rebuild = () => {
      barObjects.forEach((b) => b.label.remove());
      bars.children.forEach(disposeObject);
      bars.clear();
      barObjects = [];
      const p = data.current.points.slice(0, 18);
      const spacing = Math.min(2, 13 / Math.max(1, p.length));
      p.forEach((point, i) => {
        const target = Math.max(
          0.001,
          (point.value / Math.max(1, data.current.maximum)) * 5.4,
        );
        const material = new THREE.MeshStandardMaterial({
          color: point.color,
          metalness: 0.28,
          roughness: 0.34,
          transparent: true,
          opacity: 0.88,
          emissive: point.color,
          emissiveIntensity: 0.08,
        });
        const mesh = new THREE.Mesh(
          new THREE.BoxGeometry(Math.min(1.05, spacing * 0.58), 1, 0.9),
          material,
        );
        mesh.position.set((i - (p.length - 1) / 2) * spacing, 0.0005, 0);
        mesh.scale.y = 0.001;
        mesh.userData.id = point.id;
        const edges = new THREE.LineSegments(
          new THREE.EdgesGeometry(mesh.geometry),
          new THREE.LineBasicMaterial({
            color: point.color,
            transparent: true,
            opacity: 0.65,
          }),
        );
        edges.position.copy(mesh.position);
        edges.scale.copy(mesh.scale);
        const cap = new THREE.Mesh(
          new THREE.BoxGeometry(Math.min(1.12, spacing * 0.65), 0.035, 0.98),
          new THREE.MeshBasicMaterial({ color: point.color }),
        );
        cap.position.set(mesh.position.x, 0.001, 0);
        bars.add(mesh, edges, cap);
        const label = document.createElement("span");
        label.className = "projected-score-label";
        label.setAttribute("aria-hidden", "true");
        const index = document.createElement("small");
        index.textContent = String(i + 1).padStart(2, "0");
        const value = document.createElement("strong");
        value.textContent = point.label;
        label.append(index, value);
        container.appendChild(label);
        barObjects.push({ mesh, edges, cap, target, id: point.id, label });
      });
      elapsed = 0;
      dirty = true;
    };
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const pick = (event: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.set(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        (-(event.clientY - rect.top) / rect.height) * 2 + 1,
      );
      raycaster.setFromCamera(pointer, camera);
      return raycaster.intersectObjects(barObjects.map((b) => b.mesh))[0]
        ?.object.userData.id as string | undefined;
    };
    const down = (e: PointerEvent) => {
      orbitRef.current = false;
      setOrbiting(false);
      dragging = true;
      lastX = e.clientX;
      moved = 0;
      renderer.domElement.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (!dragging) {
        renderer.domElement.style.cursor = pick(e) ? "pointer" : "grab";
        return;
      }
      const diff = e.clientX - lastX;
      lastX = e.clientX;
      moved += Math.abs(diff);
      targetRotation = Math.max(
        -0.7,
        Math.min(0.7, targetRotation + diff * 0.005),
      );
      invalidate();
    };
    const up = (e: PointerEvent) => {
      dragging = false;
      if (moved < 6) {
        const id = pick(e);
        if (id) data.current.onSelect(id);
      }
    };
    renderer.domElement.addEventListener("pointerdown", down);
    renderer.domElement.addEventListener("pointermove", move);
    renderer.domElement.addEventListener("pointerup", up);
    renderer.domElement.addEventListener("pointercancel", up);
    renderer.domElement.style.touchAction = "pan-y";
    const resize = () => {
      const w = container.clientWidth,
        h = container.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.position.z = w < 500 ? 24 : 15;
      camera.lookAt(0, 2, 0);
      camera.updateProjectionMatrix();
      invalidate();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(container);
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible) invalidate();
      else suspend();
    });
    io.observe(container);
    resetRef.current = () => {
      orbitRef.current = false;
      setOrbiting(false);
      targetRotation = 0;
      invalidate();
    };
    const visibility = () => {
      if (document.hidden) suspend();
      else invalidate();
    };
    const loseContext = () => {
      contextLost = true;
      suspend();
    };
    const restoreContext = () => {
      contextLost = false;
      invalidate();
    };
    document.addEventListener("visibilitychange", visibility);
    renderer.domElement.addEventListener("webglcontextlost", loseContext);
    renderer.domElement.addEventListener(
      "webglcontextrestored",
      restoreContext,
    );
    function frame(now: number) {
      animation = 0;
      if (disposed || contextLost || !visible || document.hidden) return;
      // A frame's timestamp can precede the performance.now() taken when it
      // was requested; a negative step would pull landed bars back below
      // their reported height.
      const dt = Math.max(0, Math.min(0.05, (now - previous) / 1000));
      previous = now;
      const sig =
        data.current.points
          .map((p) => `${p.id}:${p.value}:${p.label}:${p.name}:${p.color}`)
          .join("|") +
        "@" +
        data.current.maximum;
      if (sig !== signature) {
        signature = sig;
        rebuild();
      }
      elapsed += dt;
      if (reducedRef.current) elapsed = Math.max(elapsed, 1.05);
      if (orbitRef.current && !reducedRef.current) {
        targetRotation = Math.sin(elapsed * 0.28) * 0.48;
        dirty = true;
      }
      const tween = reducedRef.current
        ? 1
        : 1 - Math.pow(1 - Math.min(1, elapsed / 1.05), 4);
      currentRotation = reducedRef.current
        ? targetRotation
        : THREE.MathUtils.damp(currentRotation, targetRotation, 8, dt);
      world.rotation.y = currentRotation;
      const activeAnimation =
        tween < 1 || Math.abs(currentRotation - targetRotation) > 0.0001;
      barObjects.forEach((b) => {
        b.mesh.scale.y = Math.max(0.001, b.target * tween);
        b.mesh.position.y = b.mesh.scale.y / 2;
        b.edges.scale.copy(b.mesh.scale);
        b.edges.position.copy(b.mesh.position);
        b.cap.position.y = b.mesh.scale.y + 0.02;
        const selectedBar = b.id === data.current.selected;
        (b.mesh.material as THREE.MeshStandardMaterial).emissiveIntensity =
          selectedBar ? 0.26 : 0.05;
      });
      if (dirty || activeAnimation || lastSelected !== data.current.selected) {
        renderer.render(scene, camera);
        const projected = barObjects.map((b) => {
          const position = new THREE.Vector3(
            b.mesh.position.x,
            b.cap.position.y + 0.25,
            0,
          );
          world.localToWorld(position);
          position.project(camera);
          return {
            b,
            x: ((position.x + 1) / 2) * container.clientWidth,
            y: ((1 - position.y) / 2) * container.clientHeight,
          };
        });
        const xs = projected.map((p) => p.x).sort((a, b) => a - b);
        const crowded = xs.some((x, i) => i > 0 && x - xs[i - 1] < 94);
        projected.forEach(({ b, x, y }) => {
          b.label.style.left = `${x}px`;
          b.label.style.top = `${y}px`;
          b.label.classList.toggle("selected", b.id === data.current.selected);
          b.label.classList.toggle(
            "compact",
            container.clientWidth < 500 || crowded || barObjects.length > 10,
          );
        });
        dirty = false;
        lastSelected = data.current.selected;
      }
      if (activeAnimation || (orbitRef.current && !reducedRef.current))
        schedule();
    }
    let lastSelected = "";
    resize();
    schedule();
    return () => {
      disposed = true;
      suspend();
      invalidateRef.current = () => {};
      resetRef.current = () => {};
      ro.disconnect();
      io.disconnect();
      themeObserver.disconnect();
      document.removeEventListener("visibilitychange", visibility);
      renderer.domElement.removeEventListener("webglcontextlost", loseContext);
      renderer.domElement.removeEventListener(
        "webglcontextrestored",
        restoreContext,
      );
      renderer.domElement.removeEventListener("pointerdown", down);
      renderer.domElement.removeEventListener("pointermove", move);
      renderer.domElement.removeEventListener("pointerup", up);
      renderer.domElement.removeEventListener("pointercancel", up);
      disposeObject(world);
      barObjects.forEach((b) => b.label.remove());
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    };
  }, []);
  useEffect(() => {
    invalidateRef.current();
  }, [points, maximum, selected, orbiting, reducedMotion]);
  const focus = points.find((p) => p.id === selected);
  return (
    <div className="score-spatial">
      <div className="score-stage-top">
        <span>
          <Box size={15} /> SPATIAL COMPARISON
        </span>
        {focus && (
          <span className="stage-selected-score">
            {focus.name}
            {/* A new model or evaluation swaps the reading; it never rolls. */}
            <strong key={`${focus.id}:${focus.label}`}>{focus.label}</strong>
          </span>
        )}
        {supported && (
          <button
            className="stage-orbit-control"
            aria-label={
              orbiting
                ? "Pause automatic score orbit"
                : "Start automatic score orbit"
            }
            aria-pressed={orbiting}
            disabled={reducedMotion}
            title={
              reducedMotion
                ? "Automatic orbit is disabled by your reduced-motion preference"
                : "Animate the camera without changing score values"
            }
            onClick={() => setOrbiting((value) => !value)}
          >
            {orbiting ? <Pause size={14} /> : <Orbit size={14} />}
            <span>{orbiting ? "Pause" : "Orbit"}</span>
          </button>
        )}
        <button
          className="icon-button"
          aria-label="Reset 3D score camera"
          onClick={() => resetRef.current()}
        >
          <RotateCcw size={16} />
        </button>
      </div>
      <div
        ref={host}
        className="score-stage-canvas"
        data-testid="score-stage"
      />
      {!supported && (
        <p className="webgl-fallback">
          The exact score chart is available below. This browser could not start
          the 3D view.
        </p>
      )}
      <div className="stage-scale-note">
        HEIGHT = REPORTED SCORE · 0–{maximum}
        {unit === "%" ? "%" : ""}
        <span>Drag to orbit · select a column</span>
      </div>
      <div className="stage-key">
        {points.slice(0, 18).map((p, i) => (
          <button
            key={p.id}
            className={selected === p.id ? "selected" : ""}
            onClick={() => onSelect(p.id)}
          >
            <i style={{ background: p.color }} />
            <span>
              <small>{String(i + 1).padStart(2, "0")}</small>
              {p.name}
            </span>
            <strong>{p.label}</strong>
          </button>
        ))}
      </div>
      {points.length > 18 && (
        <p className="score-stage-remainder">
          Showing 18 of {points.length} configurations. Bars and Every score
          include the full cohort.
        </p>
      )}
    </div>
  );
}

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { Benchmark } from "../../lib/catalog";
import { reducedMotionQuery } from "../../lib/motion";
import type {
  GalaxyLayout,
  GalaxyPlanet,
  GalaxySystem,
} from "../../lib/galaxyLayout";

interface SceneData {
  items: Benchmark[];
  selected: string;
  domain: string;
}

interface SceneOptions {
  host: HTMLDivElement;
  labels: HTMLDivElement;
  telemetry: HTMLDivElement;
  layout: GalaxyLayout;
  initial: SceneData;
  onSelect: (id: string) => void;
  onDomain: (id: string) => void;
  onHover: (id: string) => void;
  onReady: () => void;
  onFallback: () => void;
  onOrbitChange: (running: boolean) => void;
}

export interface GalaxyScene {
  update: (data: SceneData) => void;
  focus: (id: string) => void;
  reset: () => void;
  zoom: (factor: number) => void;
  rotate: (horizontal: number, vertical: number) => void;
  setOrbit: (enabled: boolean) => void;
  dispose: () => void;
}

type SystemObjects = {
  system: GalaxySystem;
  group: THREE.Group;
  label: HTMLButtonElement;
  glow: THREE.Sprite;
  count: number;
};

function glowTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const context = canvas.getContext("2d")!;
  const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.12, "rgba(255,255,255,.7)");
  gradient.addColorStop(0.36, "rgba(255,255,255,.14)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

function circleGeometry(radius: number) {
  return new THREE.BufferGeometry().setFromPoints(
    Array.from({ length: 97 }, (_, index) => {
      const angle = (index / 96) * Math.PI * 2;
      return new THREE.Vector3(
        Math.cos(angle) * radius,
        0,
        Math.sin(angle) * radius,
      );
    }),
  );
}

/** One renderer owns the scene. React owns the inspector and keyboard controls. */
export function createGalaxyScene(options: SceneOptions): GalaxyScene {
  const { host, labels, telemetry, layout } = options;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
  renderer.setClearColor(0x050911, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.22;
  const canvas = renderer.domElement;
  canvas.setAttribute("role", "img");
  canvas.setAttribute(
    "aria-label",
    "Interactive three-dimensional benchmark galaxy",
  );
  host.appendChild(canvas);

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x040810, 0.0028);
  const camera = new THREE.PerspectiveCamera(43, 1, 0.1, 650);
  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = false;
  controls.enableDamping = true;
  controls.dampingFactor = 0.11;
  controls.minDistance = 5;
  controls.maxDistance = 400;
  controls.minPolarAngle = 0.17;
  controls.maxPolarAngle = Math.PI * 0.83;
  controls.autoRotateSpeed = 0.35;
  // Explicit buttons own zoom; the canvas does not trap normal page scrolling.
  controls.enableZoom = false;
  controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_ROTATE };

  scene.add(new THREE.AmbientLight(0xa8c6e8, 1.6));
  const light = new THREE.DirectionalLight(0xf6f4df, 3.5);
  light.position.set(20, 45, 25);
  scene.add(light);
  const rim = new THREE.DirectionalLight(0x81b7ff, 2.1);
  rim.position.set(-40, 10, -40);
  scene.add(rim);

  const planetGeometry = new THREE.SphereGeometry(1, 16, 12);
  const planetMaterial = new THREE.MeshStandardMaterial({
    roughness: 0.52,
    metalness: 0.24,
    emissive: 0x45556d,
    emissiveIntensity: 0.48,
  });
  const reportMaterial = new THREE.MeshStandardMaterial({
    roughness: 0.55,
    metalness: 0.1,
    wireframe: true,
    emissive: 0x58758c,
    emissiveIntensity: 0.52,
  });
  const planetMesh = new THREE.InstancedMesh(
    planetGeometry,
    planetMaterial,
    layout.planets.length,
  );
  const reportMesh = new THREE.InstancedMesh(
    planetGeometry,
    reportMaterial,
    layout.planets.length,
  );
  const ringGeometry = new THREE.TorusGeometry(1.5, 0.07, 5, 28);
  const ringMaterial = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0.84,
  });
  const reportRings = new THREE.InstancedMesh(
    ringGeometry,
    ringMaterial,
    layout.planets.length,
  );
  [planetMesh, reportMesh, reportRings].forEach((mesh) => {
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(mesh);
  });
  const texture = glowTexture();
  const glowMaterials: THREE.SpriteMaterial[] = [];
  const addGlow = (color: string, size: number) => {
    const material = new THREE.SpriteMaterial({
      map: texture,
      color,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    glowMaterials.push(material);
    const sprite = new THREE.Sprite(material);
    sprite.scale.setScalar(size);
    return sprite;
  };
  const root = new THREE.Group();
  const core = new THREE.Mesh(
    new THREE.SphereGeometry(1.1, 28, 20),
    new THREE.MeshBasicMaterial({ color: 0xfff1e2 }),
  );
  root.add(core, addGlow("#ffc98f", 16));
  [3.1, 4, 5.8].forEach((radius, index) => {
    const orbit = new THREE.Line(
      circleGeometry(radius),
      new THREE.LineBasicMaterial({
        color: 0xd9a878,
        transparent: true,
        opacity: 0.35 - index * 0.07,
      }),
    );
    orbit.rotation.z = 0.16;
    root.add(orbit);
  });
  scene.add(root);

  const rootLabel = document.createElement("span");
  rootLabel.className = "galaxy-root-label";
  rootLabel.textContent = "ONTOLOGY CORE";
  labels.appendChild(rootLabel);
  const systemObjects: SystemObjects[] = layout.systems.map((system) => {
    const group = new THREE.Group();
    group.position.fromArray(system.position);
    const sun = new THREE.Mesh(
      new THREE.SphereGeometry(0.56, 20, 14),
      new THREE.MeshBasicMaterial({ color: system.color }),
    );
    sun.userData.domainId = system.id;
    const glow = addGlow(system.color, 5.8);
    group.add(sun, glow);
    for (const radius of [system.radius * 0.48 + 1.4, system.radius + 1.4]) {
      group.add(
        new THREE.Line(
          circleGeometry(radius),
          new THREE.LineBasicMaterial({
            color: system.color,
            transparent: true,
            opacity: 0.22,
          }),
        ),
      );
    }
    scene.add(group);
    const label = document.createElement("button");
    label.className = "galaxy-system-label";
    label.style.setProperty("--system-color", system.color);
    label.type = "button";
    label.addEventListener("click", () => options.onDomain(system.id));
    labels.appendChild(label);
    return { system, group, label, glow, count: 0 };
  });

  // Three static guide curves show the primary-domain spiral, not trajectories or scores.
  for (let arm = 0; arm < 3; arm++) {
    const points = Array.from({ length: 170 }, (_, index) => {
      const progress = index / 169;
      const tier = progress * 4.65;
      const angle = (arm * Math.PI * 2) / 3 + tier * 0.66 - 0.45;
      const distance = 5 + tier * 9.6;
      return new THREE.Vector3(
        Math.cos(angle) * distance,
        -1.1,
        Math.sin(angle) * distance,
      );
    });
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    scene.add(
      new THREE.Line(
        geometry,
        new THREE.LineBasicMaterial({
          color: 0x7aa0b8,
          transparent: true,
          opacity: 0.18,
        }),
      ),
    );
  }

  const selectedRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.75, 0.045, 6, 60),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      depthTest: false,
    }),
  );
  const selectedGlow = addGlow("#ffffff", 3.5);
  selectedRing.renderOrder = 5;
  scene.add(selectedRing, selectedGlow);
  const crosslinks = new THREE.Group();
  scene.add(crosslinks);

  const selectedLabel = document.createElement("span");
  selectedLabel.className = "galaxy-selected-label";
  labels.appendChild(selectedLabel);

  let data = options.initial;
  let linkedPlanets: GalaxyPlanet[] = [];
  let reportPlanets: GalaxyPlanet[] = [];
  let visiblePlanetIds = new Set<string>();
  const planetById = new Map(
    layout.planets.map((planet) => [planet.id, planet]),
  );
  const systemById = new Map(
    layout.systems.map((system) => [system.id, system]),
  );
  const matrix = new THREE.Object3D();
  const projected = new THREE.Vector3();
  const selectedPosition = new THREE.Vector3();
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  // Follows the system preference and the dashboard's Motion switch alike:
  // either one stops auto-orbit and camera flights while the scene is open.
  const motion = reducedMotionQuery();
  let frame = 0;
  let visible = true;
  let disposed = false;
  let lost = false;
  let ready = false;
  let dragging = false;
  let pointerStart = { x: 0, y: 0 };
  const activePointers = new Set<number>();
  let pickPointer: number | null = null;
  let wasGesture = false;
  let hovered = "";
  let width = 1;
  let height = 1;
  let previous = performance.now();
  let renderCount = 0;
  let cameraMode = "overview";
  let transition: null | {
    start: number;
    cameraFrom: THREE.Vector3;
    cameraTo: THREE.Vector3;
    targetFrom: THREE.Vector3;
    targetTo: THREE.Vector3;
  } = null;

  function requestRender() {
    if (!frame && !disposed && !lost && visible && !document.hidden)
      frame = requestAnimationFrame(render);
  }

  function overviewPosition() {
    const aspect = Math.max(0.42, width / height);
    let distance = Math.max(112, 106 / aspect);
    const direction = new THREE.Vector3(0.12, 0.7, 0.73).normalize();
    const fitCamera = camera.clone();
    const point = new THREE.Vector3();
    fitCamera.aspect = width / height;
    fitCamera.updateProjectionMatrix();
    for (let attempt = 0; attempt < 12; attempt++) {
      fitCamera.position.copy(direction).multiplyScalar(distance);
      fitCamera.lookAt(0, 0, 0);
      fitCamera.updateMatrixWorld(true);
      const fits = layout.planets.every((planet) => {
        point.fromArray(planet.position).project(fitCamera);
        return Math.abs(point.x) < 0.87 && Math.abs(point.y) < 0.82;
      });
      if (fits || distance >= controls.maxDistance) break;
      distance = Math.min(controls.maxDistance, distance * 1.09);
    }
    return direction.multiplyScalar(distance);
  }

  function moveTo(
    position: THREE.Vector3,
    target: THREE.Vector3,
    mode: string,
  ) {
    cameraMode = mode;
    telemetry.dataset.camera = mode;
    if (motion.matches) {
      transition = null;
      camera.position.copy(position);
      controls.target.copy(target);
      controls.update();
    } else {
      transition = {
        start: performance.now(),
        cameraFrom: camera.position.clone(),
        cameraTo: position,
        targetFrom: controls.target.clone(),
        targetTo: target,
      };
    }
    requestRender();
  }

  function stopOrbit() {
    if (controls.autoRotate) {
      controls.autoRotate = false;
      options.onOrbitChange(false);
      telemetry.dataset.autoOrbit = "false";
    }
  }

  function focus(id: string) {
    const planet = planetById.get(id);
    if (!planet || !visiblePlanetIds.has(id)) return;
    stopOrbit();
    const target = new THREE.Vector3().fromArray(planet.position);
    const offset = camera.position
      .clone()
      .sub(controls.target)
      .normalize()
      .multiplyScalar(width < 500 ? 16 : 20);
    moveTo(target.clone().add(offset), target, "focus");
  }

  function reset() {
    stopOrbit();
    moveTo(overviewPosition(), new THREE.Vector3(0, 0, 0), "overview");
  }

  function updateLabels() {
    const reserved: { x: number; y: number; w: number; h: number }[] = [];
    const fits = (x: number, y: number, w: number, h: number) =>
      x > 8 &&
      y > 40 &&
      x + w < width - 8 &&
      y + h < height - 30 &&
      !reserved.some(
        (box) =>
          x < box.x + box.w + 4 &&
          x + w + 4 > box.x &&
          y < box.y + box.h + 4 &&
          y + h + 4 > box.y,
      );
    const positionLabel = (
      label: HTMLElement,
      position: THREE.Vector3,
      textWidth: number,
      offset: number,
    ) => {
      projected.copy(position).project(camera);
      const x = (projected.x * 0.5 + 0.5) * width - textWidth / 2;
      const y = (-projected.y * 0.5 + 0.5) * height + offset;
      const show =
        projected.z > -1 && projected.z < 1 && fits(x, y, textWidth, 30);
      label.style.display = show ? "" : "none";
      if (show) {
        label.style.transform = `translate3d(${Math.round(x)}px,${Math.round(y)}px,0)`;
        reserved.push({ x, y, w: textWidth, h: 30 });
      }
    };
    const selected = planetById.get(data.selected);
    if (selected && visiblePlanetIds.has(selected.id)) {
      selectedPosition.fromArray(selected.position);
      selectedRing.quaternion.copy(camera.quaternion);
      const record = data.items.find((item) => item.id === selected.id);
      selectedLabel.textContent = record?.name || selected.id;
      const textWidth = Math.min(
        240,
        Math.max(90, (record?.name.length || 12) * 7.1 + 20),
      );
      positionLabel(selectedLabel, selectedPosition, textWidth, 16);
      projected.copy(selectedPosition).project(camera);
      telemetry.dataset.selectedX = ((projected.x * 0.5 + 0.5) * width).toFixed(
        2,
      );
      telemetry.dataset.selectedY = (
        (-projected.y * 0.5 + 0.5) *
        height
      ).toFixed(2);
    } else {
      selectedLabel.style.display = "none";
      delete telemetry.dataset.selectedX;
      delete telemetry.dataset.selectedY;
    }
    positionLabel(rootLabel, new THREE.Vector3(0, 0, 0), 124, 24);
    [...systemObjects]
      .sort(
        (a, b) =>
          Number(b.system.id === data.domain) -
            Number(a.system.id === data.domain) || b.count - a.count,
      )
      .forEach((item) => {
        if (!item.count) {
          item.label.style.display = "none";
          return;
        }
        const position = new THREE.Vector3().fromArray(item.system.position);
        positionLabel(
          item.label,
          position,
          item.system.shortLabel.length * 7.6 + 47,
          -36,
        );
      });
  }

  function render(now: number) {
    frame = 0;
    if (disposed || lost || !visible || document.hidden) return;
    const delta = Math.min(0.05, (now - previous) / 1000);
    previous = now;
    if (transition) {
      const progress = Math.min(1, (now - transition.start) / 760);
      const ease = 1 - Math.pow(1 - progress, 3);
      camera.position.lerpVectors(
        transition.cameraFrom,
        transition.cameraTo,
        ease,
      );
      controls.target.lerpVectors(
        transition.targetFrom,
        transition.targetTo,
        ease,
      );
      if (progress === 1) transition = null;
    }
    const changed = controls.update(delta);
    renderer.render(scene, camera);
    updateLabels();
    telemetry.dataset.renderCount = String(++renderCount);
    telemetry.dataset.cameraPosition = camera.position
      .toArray()
      .map((n) => n.toFixed(3))
      .join(",");
    let inView = 0;
    const bounds = {
      minX: Infinity,
      minY: Infinity,
      maxX: -Infinity,
      maxY: -Infinity,
    };
    const cameraPoint = new THREE.Vector3();
    for (const planet of [...linkedPlanets, ...reportPlanets]) {
      projected.fromArray(planet.position).project(camera);
      if (
        Math.abs(projected.x) <= 1 &&
        Math.abs(projected.y) <= 1 &&
        projected.z > -1 &&
        projected.z < 1
      )
        inView++;
      cameraPoint
        .fromArray(planet.position)
        .applyMatrix4(camera.matrixWorldInverse);
      const radius =
        planet.id === data.selected
          ? 0.8
          : planet.radius * (planet.reportOnly ? 1.6 : 1);
      const pixels =
        (height * camera.projectionMatrix.elements[5] * radius) /
        (2 * Math.max(0.1, -cameraPoint.z - radius));
      const x = (projected.x * 0.5 + 0.5) * width;
      const y = (-projected.y * 0.5 + 0.5) * height;
      bounds.minX = Math.min(bounds.minX, x - pixels);
      bounds.minY = Math.min(bounds.minY, y - pixels);
      bounds.maxX = Math.max(bounds.maxX, x + pixels);
      bounds.maxY = Math.max(bounds.maxY, y + pixels);
    }
    telemetry.dataset.planetsInView = String(inView);
    telemetry.dataset.planetBounds = JSON.stringify(inView ? bounds : null);
    if (!ready) {
      ready = true;
      options.onReady();
    }
    if (transition || controls.autoRotate || changed) requestRender();
  }

  function update(next: SceneData) {
    const previousDomain = data.domain;
    data = next;
    visiblePlanetIds = new Set(data.items.map((item) => item.id));
    linkedPlanets = layout.planets.filter(
      (planet) => visiblePlanetIds.has(planet.id) && !planet.reportOnly,
    );
    reportPlanets = layout.planets.filter(
      (planet) => visiblePlanetIds.has(planet.id) && planet.reportOnly,
    );
    const populate = (
      mesh: THREE.InstancedMesh,
      planets: GalaxyPlanet[],
      rings = false,
    ) => {
      mesh.count = planets.length;
      planets.forEach((planet, index) => {
        matrix.position.fromArray(planet.position);
        matrix.scale.setScalar(
          planet.radius * (planet.id === data.selected ? 1.4 : 1),
        );
        matrix.rotation.set(rings ? Math.PI * 0.58 : 0, 0, rings ? 0.4 : 0);
        matrix.updateMatrix();
        mesh.setMatrixAt(index, matrix.matrix);
        mesh.setColorAt(
          index,
          new THREE.Color(systemById.get(planet.domainId)?.color || "#c1cbd6"),
        );
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
    };
    populate(planetMesh, linkedPlanets);
    populate(reportMesh, reportPlanets);
    populate(reportRings, reportPlanets, true);
    systemObjects.forEach((item) => {
      item.count = data.items.filter(
        (record) => record.classification.primaryDomain === item.system.id,
      ).length;
      item.group.visible = item.count > 0;
      item.glow.material.opacity = data.domain === item.system.id ? 0.9 : 0.55;
      item.label.textContent = `${item.system.shortLabel} · ${item.count}`;
      item.label.setAttribute(
        "aria-label",
        `Explore ${item.system.label}: ${item.count} primary records in view; opens all assigned records`,
      );
      item.label.setAttribute(
        "aria-pressed",
        String(data.domain === item.system.id),
      );
    });
    const selected = planetById.get(data.selected);
    selectedRing.visible = selectedGlow.visible = Boolean(
      selected && visiblePlanetIds.has(selected.id),
    );
    if (selected) {
      selectedRing.position.fromArray(selected.position);
      selectedGlow.position.copy(selectedRing.position);
    }
    crosslinks.children.forEach((object) => {
      const line = object as THREE.Line;
      line.geometry.dispose();
      (line.material as THREE.Material).dispose();
    });
    crosslinks.clear();
    const selectedRecord = data.items.find((item) => item.id === data.selected);
    if (selected && selectedRecord) {
      for (const id of selectedRecord.classification.domains.filter(
        (id) => id !== selected.domainId,
      )) {
        const target = systemById.get(id);
        if (!target) continue;
        const from = new THREE.Vector3().fromArray(selected.position);
        const to = new THREE.Vector3().fromArray(target.position);
        const middle = from.clone().lerp(to, 0.5);
        middle.y += 9;
        const curve = new THREE.QuadraticBezierCurve3(from, middle, to);
        const line = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(curve.getPoints(48)),
          new THREE.LineDashedMaterial({
            color: target.color,
            transparent: true,
            opacity: 0.5,
            dashSize: 0.6,
            gapSize: 0.55,
          }),
        );
        line.computeLineDistances();
        crosslinks.add(line);
      }
    }
    if (previousDomain !== data.domain) reset();
    else if (!selected || !visiblePlanetIds.has(selected.id)) {
      if (cameraMode === "focus") reset();
    }
    telemetry.dataset.count = String(
      linkedPlanets.length + reportPlanets.length,
    );
    telemetry.dataset.reportCount = String(reportPlanets.length);
    telemetry.dataset.selected = data.selected;
    requestRender();
  }

  function intersect(event: PointerEvent) {
    const rect = canvas.getBoundingClientRect();
    pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    raycaster.setFromCamera(pointer, camera);
    const hit = raycaster.intersectObjects([planetMesh, reportMesh], false)[0];
    if (hit?.instanceId !== undefined) {
      return (
        (hit.object === planetMesh ? linkedPlanets : reportPlanets)[
          hit.instanceId
        ]?.id || ""
      );
    }
    return "";
  }

  function pointerDown(event: PointerEvent) {
    if (activePointers.size === 0) {
      pointerStart = { x: event.clientX, y: event.clientY };
      pickPointer = event.pointerId;
      wasGesture = event.button !== 0;
    } else wasGesture = true;
    activePointers.add(event.pointerId);
    dragging = true;
    transition = null;
    stopOrbit();
  }
  function pointerMove(event: PointerEvent) {
    if (dragging) {
      if (
        event.pointerId === pickPointer &&
        Math.hypot(
          event.clientX - pointerStart.x,
          event.clientY - pointerStart.y,
        ) > 5
      )
        wasGesture = true;
      return;
    }
    if (event.pointerType === "touch") return;
    const id = intersect(event);
    if (id !== hovered) {
      hovered = id;
      options.onHover(id);
      canvas.style.cursor = id ? "pointer" : "grab";
    }
  }
  function pointerUp(event: PointerEvent) {
    if (!activePointers.has(event.pointerId)) return;
    const mayPick =
      event.pointerId === pickPointer &&
      activePointers.size === 1 &&
      event.button === 0 &&
      !wasGesture;
    activePointers.delete(event.pointerId);
    dragging = activePointers.size > 0;
    if (!dragging) pickPointer = null;
    if (
      !mayPick ||
      Math.hypot(
        event.clientX - pointerStart.x,
        event.clientY - pointerStart.y,
      ) > 5
    ) {
      cameraMode = "orbit";
      telemetry.dataset.camera = "orbit";
      return;
    }
    const id = intersect(event);
    if (id) {
      telemetry.dataset.lastPicked = id;
      options.onSelect(id);
    }
  }
  function pointerLeave() {
    if (hovered) {
      hovered = "";
      options.onHover("");
    }
  }
  function pointerCancel(event: PointerEvent) {
    activePointers.delete(event.pointerId);
    wasGesture = true;
    dragging = activePointers.size > 0;
    if (!dragging) pickPointer = null;
  }
  function resize() {
    width = Math.max(1, host.clientWidth);
    height = Math.max(1, host.clientHeight);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    if (cameraMode === "overview") {
      camera.position.copy(overviewPosition());
      controls.target.set(0, 0, 0);
      transition = null;
    }
    controls.update();
    requestRender();
  }
  function visibility() {
    if (document.hidden) {
      cancelAnimationFrame(frame);
      frame = 0;
    } else {
      previous = performance.now();
      requestRender();
    }
  }
  function motionChange() {
    controls.enableDamping = !motion.matches;
    if (motion.matches) {
      stopOrbit();
      if (transition) {
        camera.position.copy(transition.cameraTo);
        controls.target.copy(transition.targetTo);
        transition = null;
      }
    }
    requestRender();
  }
  function contextLost(event: Event) {
    event.preventDefault();
    lost = true;
    stopOrbit();
    cancelAnimationFrame(frame);
    frame = 0;
    labels.style.visibility = "hidden";
    options.onFallback();
  }
  function contextRestored() {
    lost = false;
    labels.style.visibility = "";
    ready = false;
    requestRender();
  }

  controls.addEventListener("change", requestRender);
  controls.addEventListener("start", stopOrbit);
  canvas.addEventListener("pointerdown", pointerDown);
  canvas.addEventListener("pointermove", pointerMove);
  canvas.addEventListener("pointerup", pointerUp);
  canvas.addEventListener("pointerleave", pointerLeave);
  canvas.addEventListener("pointercancel", pointerCancel);
  canvas.addEventListener("webglcontextlost", contextLost);
  canvas.addEventListener("webglcontextrestored", contextRestored);
  document.addEventListener("visibilitychange", visibility);
  motion.addEventListener("change", motionChange);
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(host);
  const observer = new IntersectionObserver(
    ([entry]) => {
      visible = entry.isIntersecting;
      if (!visible) {
        cancelAnimationFrame(frame);
        frame = 0;
      } else {
        previous = performance.now();
        requestRender();
      }
    },
    { threshold: 0.01 },
  );
  observer.observe(host);
  telemetry.dataset.camera = cameraMode;
  telemetry.dataset.autoOrbit = "false";
  motionChange();
  update(data);
  resize();

  return {
    update,
    focus,
    reset,
    zoom(factor) {
      stopOrbit();
      const offset = camera.position.clone().sub(controls.target);
      const distance = THREE.MathUtils.clamp(
        offset.length() * factor,
        controls.minDistance,
        controls.maxDistance,
      );
      moveTo(
        controls.target
          .clone()
          .add(offset.normalize().multiplyScalar(distance)),
        controls.target.clone(),
        "orbit",
      );
    },
    rotate(horizontal, vertical) {
      stopOrbit();
      const offset = camera.position.clone().sub(controls.target);
      const spherical = new THREE.Spherical().setFromVector3(offset);
      spherical.theta += horizontal;
      spherical.phi = THREE.MathUtils.clamp(
        spherical.phi + vertical,
        controls.minPolarAngle,
        controls.maxPolarAngle,
      );
      moveTo(
        controls.target
          .clone()
          .add(new THREE.Vector3().setFromSpherical(spherical)),
        controls.target.clone(),
        "orbit",
      );
    },
    setOrbit(enabled) {
      controls.autoRotate = enabled && !motion.matches;
      transition = null;
      if (controls.autoRotate) cameraMode = "orbit";
      telemetry.dataset.camera = cameraMode;
      telemetry.dataset.autoOrbit = String(controls.autoRotate);
      options.onOrbitChange(controls.autoRotate);
      requestRender();
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      controls.removeEventListener("change", requestRender);
      controls.removeEventListener("start", stopOrbit);
      controls.dispose();
      resizeObserver.disconnect();
      observer.disconnect();
      document.removeEventListener("visibilitychange", visibility);
      motion.removeEventListener("change", motionChange);
      canvas.removeEventListener("pointerdown", pointerDown);
      canvas.removeEventListener("pointermove", pointerMove);
      canvas.removeEventListener("pointerup", pointerUp);
      canvas.removeEventListener("pointerleave", pointerLeave);
      canvas.removeEventListener("pointercancel", pointerCancel);
      canvas.removeEventListener("webglcontextlost", contextLost);
      canvas.removeEventListener("webglcontextrestored", contextRestored);
      const geometries = new Set<THREE.BufferGeometry>();
      const materials = new Set<THREE.Material>();
      scene.traverse((object) => {
        if (
          object instanceof THREE.Mesh ||
          object instanceof THREE.Line ||
          object instanceof THREE.Sprite
        ) {
          if ("geometry" in object) geometries.add(object.geometry);
          (Array.isArray(object.material)
            ? object.material
            : [object.material]
          ).forEach((material) => materials.add(material));
        }
        if (object instanceof THREE.InstancedMesh) object.dispose();
      });
      geometries.forEach((geometry) => geometry.dispose());
      materials.forEach((material) => material.dispose());
      texture.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
      labels.replaceChildren();
    },
  };
}

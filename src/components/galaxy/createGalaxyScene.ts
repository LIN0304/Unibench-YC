import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { Benchmark } from "../../lib/catalog";
import { domains } from "../../data/ontology";
import { motionToken, reducedMotionQuery } from "../../lib/motion";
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
  /** The stage rail's readout: the system the camera is inside, if any. */
  place: HTMLElement;
  /** The lower rail's echo of the selected name, when the field has no room. */
  echo: HTMLElement;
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
  /** False for records whose primary capability is not in the ontology. */
  resolved: boolean;
  group: THREE.Group;
  label: HTMLButtonElement;
  text: HTMLSpanElement;
  glow: THREE.Sprite | null;
  /** Primary records of this system in view. */
  count: number;
  width: number;
  height: number;
  /** Last frame's spot: 0-3 beside its system, 100 + k a leader spot, -1 none. */
  spot: number;
  /** Frames, and since when, a hidden name's room has held while the camera moves. */
  waiting: number;
  waitingSince: number;
};

type Rect = { x: number; y: number; w: number; h: number };
type Circle = { x: number; y: number; r: number };
type Segment = { x1: number; y1: number; x2: number; y2: number };
type Disc = Circle & {
  id: string;
  index: number;
  /** The sun's projected radius (0 for records with no capability). */
  sun: number;
  /** How many of its planets are on the field. */
  seen: number;
  /** A few tight circles that hold everything drawn of the system. */
  cover: Circle[];
  /** What is drawn of it on the field: its sun and planets, as circles. */
  drawn: Circle[];
  /** The cover's bounding box, for a quick test before its circles. */
  box: Rect;
};

/** The current selection's ring: the one amber mark on the canvas. */
const SELECTED_RING = "#ffa24c";
/**
 * Leader ink. A fine line is antialiased below its own colour wherever it
 * falls between pixels, so it starts brighter than the 3:1 it must keep on
 * the field (#6a7180 rendered at only 2.7:1).
 */
const LEADER_INK = "#8f97a6";
/** A fly-to (a planet, the overview, a new system) takes this long. */
const FLY_MS = 680;
/** Space kept between a label and the circle or label it avoids. */
const GAP = 4;
/** Label anchor: the gap between what is drawn of a system and its label. */
const LABEL_OFFSET = 8;
/** Where the selected name looks for room: below, above, beside, then between. */
const NAME_ANGLES = [
  90, 270, 0, 180, 45, 135, 315, 225, 67.5, 112.5, 292.5, 247.5, 22.5, 157.5,
  337.5, 202.5,
].map((degrees) => (degrees * Math.PI) / 180);
const NAME_DISTANCES = [22, 40, 62, 88, 118, 152];
/**
 * How far the selected name may sit from its ring: 88px, or a fifth of the
 * field's shorter side on a large field. Further out a long leader ties it
 * to nothing the eye can follow, and the lower rail says the name better.
 */
const NAME_REACH = 0.2;
const NAME_REACH_MIN = 88;
/**
 * A system whose name has no room above, below or beside it looks all
 * round it: first straight away from the middle of the field, then turning
 * either way, at widening gaps from its edge. The nearest gap needs no
 * leader; further out, a leader ties the name back to the system.
 */
const LEADER_TURNS = [
  0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 7, -7, 8,
].map((step) => (step * Math.PI) / 8);
const LEADER_DISTANCES = [10, 24, 42, 64, 90, 120, 156, 200, 250];
/**
 * A name beside its system (with no leader) keeps at least this much more
 * room from every other system than from its own, so it reads as its own
 * system's and never as a neighbour's.
 */
const OWNER_MARGIN = 4;
/**
 * A name out on a leader takes a place with this much room from every
 * other system, so it never seems to sit with a neighbour; half as much on
 * a phone-sized field (under PHONE_FIELD wide), where room is short. A
 * place it already holds stays good down to half, so a turn of the camera
 * does not send it elsewhere for a pixel or two.
 */
const LEADER_CLEARANCE = 12;
const PHONE_FIELD = 480;
/**
 * Closer than this to another system, a name out on a leader costs more,
 * so of spots alike the one standing clear of its neighbours is chosen.
 */
const NEIGHBOUR_ROOM = 18;
/** Closer than this to its system a name needs no leader (a dash would only be noise). */
const LEADER_MIN = 16;
/** A leader this long (in pixels) is worth shortening by moving a name. */
const LONG_LEADER = 48;
/** Further orders tried when a name has no room. */
const ARRANGE_ROUNDS = 7;
/**
 * While the camera turns or flies, a hidden name that finds room again
 * shows once that room has held for this many frames and milliseconds: a
 * name never flashes on between two moments that hide it. At rest it
 * shows at once.
 */
const SHOW_FRAMES = 8;
const SHOW_MS = 240;
/** At most this many circles hold one system on screen. */
const COVER_SLICES = 8;
/** A slanted leader's width, in pixels (a level or plumb one is 1px). */
const LEADER_SLANT = 1.5;
/** Room for every system's leader and the selected name's. */
const MAX_LEADERS = 16;
/** Screen-grid cell for the planet lookup, in pixels. */
const BUCKET = 48;
/** A planet this small on screen (its radius, in pixels) is drawn from the coarse sphere. */
const COARSE_PX = 4;

const resolvedIds = new Set<string>(domains.map((domain) => domain.id));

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

/**
 * A stylesheet `cubic-bezier(…)` as a function of progress, so a camera
 * flight eases exactly like the CSS glides. --ease-standard never
 * overshoots, so the camera never passes its target and comes back.
 */
function cubicBezierEase(css: string) {
  const match =
    /cubic-bezier\(\s*([^,]+),\s*([^,]+),\s*([^,]+),\s*([^)]+)\)/.exec(css);
  const parsed = match ? match.slice(1).map(Number) : [];
  const [x1, y1, x2, y2] =
    parsed.length === 4 && parsed.every(Number.isFinite)
      ? parsed
      : [0.2, 0, 0, 1];
  const curve = (a: number, b: number, t: number) =>
    3 * a * (1 - t) ** 2 * t + 3 * b * (1 - t) * t ** 2 + t ** 3;
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let lo = 0;
    let hi = 1;
    let t = x;
    for (let step = 0; step < 32; step++) {
      const value = curve(x1, x2, t);
      if (Math.abs(value - x) < 1e-5) break;
      if (value < x) lo = t;
      else hi = t;
      t = (lo + hi) / 2;
    }
    return curve(y1, y2, t);
  };
}

const standardEase = () =>
  cubicBezierEase(motionToken("--ease-standard", "cubic-bezier(0.2, 0, 0, 1)"));
const tokenMs = (name: string, fallback: number) => {
  const value = parseFloat(motionToken(name, `${fallback}ms`));
  return Number.isFinite(value) && value > 0 ? value : fallback;
};

const overlapsRect = (a: Rect, b: Rect, gap: number) =>
  a.x < b.x + b.w + gap &&
  a.x + a.w + gap > b.x &&
  a.y < b.y + b.h + gap &&
  a.y + a.h + gap > b.y;

/** True when the segment, or a point within `gap` of it, enters the rectangle. */
function segmentHitsRect(segment: Segment, rect: Rect, gap: number) {
  // Liang-Barsky clipping against the grown rectangle.
  const dx = segment.x2 - segment.x1;
  const dy = segment.y2 - segment.y1;
  let lo = 0;
  let hi = 1;
  const edges: [number, number][] = [
    [-dx, segment.x1 - (rect.x - gap)],
    [dx, rect.x + rect.w + gap - segment.x1],
    [-dy, segment.y1 - (rect.y - gap)],
    [dy, rect.y + rect.h + gap - segment.y1],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return false;
    } else {
      const t = q / p;
      if (p < 0) lo = Math.max(lo, t);
      else hi = Math.min(hi, t);
      if (lo > hi) return false;
    }
  }
  return true;
}

/** True when the segment passes within `gap` of the circle. */
function segmentHitsCircle(segment: Segment, circle: Circle, gap: number) {
  const dx = segment.x2 - segment.x1;
  const dy = segment.y2 - segment.y1;
  const length = dx * dx + dy * dy || 1;
  const t = Math.max(
    0,
    Math.min(
      1,
      ((circle.x - segment.x1) * dx + (circle.y - segment.y1) * dy) / length,
    ),
  );
  const ex = segment.x1 + t * dx - circle.x;
  const ey = segment.y1 + t * dy - circle.y;
  const reach = circle.r + gap;
  return ex * ex + ey * ey < reach * reach;
}

/**
 * A few circles that together hold every point drawn of one system (each
 * planet and the sun, with its own radius). A system's planets orbit in one
 * plane, so seen at an angle they make a flattened ellipse: one circle round
 * it is mostly empty ground, and a name pushed out past that circle floats
 * far from what it names. The points are cut into slices along the
 * ellipse's long axis, each held by its own circle; a round cluster keeps
 * one circle.
 */
function coverOf(xs: number[], ys: number[], rs: number[]): Circle[] {
  const n = xs.length;
  if (!n) return [];
  let mx = 0;
  let my = 0;
  for (let i = 0; i < n; i++) {
    mx += xs[i];
    my += ys[i];
  }
  mx /= n;
  my /= n;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx;
    const dy = ys[i] - my;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  // The long axis (u) and the short one (v), from the points' spread.
  const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const s: number[] = new Array(n);
  const t: number[] = new Array(n);
  let sLo = Infinity;
  let sHi = -Infinity;
  let tLo = Infinity;
  let tHi = -Infinity;
  let centreLo = Infinity;
  let centreHi = -Infinity;
  for (let i = 0; i < n; i++) {
    s[i] = (xs[i] - mx) * ux + (ys[i] - my) * uy;
    t[i] = -(xs[i] - mx) * uy + (ys[i] - my) * ux;
    sLo = Math.min(sLo, s[i] - rs[i]);
    sHi = Math.max(sHi, s[i] + rs[i]);
    tLo = Math.min(tLo, t[i] - rs[i]);
    tHi = Math.max(tHi, t[i] + rs[i]);
    centreLo = Math.min(centreLo, s[i]);
    centreHi = Math.max(centreHi, s[i]);
  }
  const slice = (count: number) => {
    const span = (centreHi - centreLo) / count || 1;
    const bins = Array.from({ length: count }, () => ({
      sLo: Infinity,
      sHi: -Infinity,
      tLo: Infinity,
      tHi: -Infinity,
      members: [] as number[],
    }));
    for (let i = 0; i < n; i++) {
      const bin =
        bins[Math.min(count - 1, Math.floor((s[i] - centreLo) / span))];
      bin.sLo = Math.min(bin.sLo, s[i] - rs[i]);
      bin.sHi = Math.max(bin.sHi, s[i] + rs[i]);
      bin.tLo = Math.min(bin.tLo, t[i] - rs[i]);
      bin.tHi = Math.max(bin.tHi, t[i] + rs[i]);
      bin.members.push(i);
    }
    return bins
      .filter((bin) => bin.members.length)
      .map((bin) => {
        const cs = (bin.sLo + bin.sHi) / 2;
        const ct = (bin.tLo + bin.tHi) / 2;
        let r = 0;
        for (const i of bin.members)
          r = Math.max(
            r,
            Math.sqrt((s[i] - cs) ** 2 + (t[i] - ct) ** 2) + rs[i],
          );
        return {
          x: mx + ux * cs - uy * ct,
          y: my + uy * cs + ux * ct,
          r: r + 1,
        };
      });
  };
  const whole = slice(1);
  const count = Math.max(
    1,
    Math.min(
      COVER_SLICES,
      Math.round((6 * (sHi - sLo)) / Math.max(1, tHi - tLo)),
    ),
  );
  if (count === 1) return whole;
  // Narrow slices hug the cluster's long edges (a slice's circle reaches
  // past them by about its half-width squared over the cluster's
  // thickness). They pay off only on a flattened cluster: on a round one
  // each slice's circle is as large as the whole one, and one is kept.
  const slices = slice(count);
  return Math.max(...slices.map((circle) => circle.r)) < 0.95 * whole[0].r
    ? slices
    : whole;
}

/** True when two segments cross (sharing no more than a touch). */
function segmentsCross(a: Segment, b: Segment) {
  const side = (
    px: number,
    py: number,
    qx: number,
    qy: number,
    rx: number,
    ry: number,
  ) => Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px));
  return (
    side(a.x1, a.y1, a.x2, a.y2, b.x1, b.y1) *
      side(a.x1, a.y1, a.x2, a.y2, b.x2, b.y2) <
      0 &&
    side(b.x1, b.y1, b.x2, b.y2, a.x1, a.y1) *
      side(b.x1, b.y1, b.x2, b.y2, a.x2, a.y2) <
      0
  );
}

/**
 * A leader from a circle's edge to the nearest point of a name, or null
 * when the name already sits within `near` pixels of the circle.
 */
function leaderTo(circle: Circle, rect: Rect, near: number): Segment | null {
  const endX = Math.max(rect.x, Math.min(circle.x, rect.x + rect.w));
  const endY = Math.max(rect.y, Math.min(circle.y, rect.y + rect.h));
  const distance = Math.hypot(endX - circle.x, endY - circle.y);
  if (distance - circle.r < near) return null;
  return {
    x1: circle.x + ((endX - circle.x) / distance) * circle.r,
    y1: circle.y + ((endY - circle.y) / distance) * circle.r,
    x2: endX,
    y2: endY,
  };
}

/** True when the circle, grown by `gap`, reaches into the rectangle. */
function overlapsCircle(rect: Rect, circle: Circle, gap: number) {
  const dx = circle.x - Math.max(rect.x, Math.min(circle.x, rect.x + rect.w));
  const dy = circle.y - Math.max(rect.y, Math.min(circle.y, rect.y + rect.h));
  const reach = circle.r + gap;
  return dx * dx + dy * dy < reach * reach;
}

/** The room between a rectangle and a circle (negative inside). */
function roomToCircle(rect: Rect, circle: Circle) {
  const dx =
    circle.x < rect.x
      ? rect.x - circle.x
      : circle.x > rect.x + rect.w
        ? circle.x - rect.x - rect.w
        : 0;
  const dy =
    circle.y < rect.y
      ? rect.y - circle.y
      : circle.y > rect.y + rect.h
        ? circle.y - rect.y - rect.h
        : 0;
  return Math.sqrt(dx * dx + dy * dy) - circle.r;
}

/**
 * The room between a rectangle and the nearest of the circles (negative
 * inside). It runs many times a frame: plain arithmetic, no allocation.
 */
function roomTo(rect: Rect, circles: Circle[]) {
  let room = Infinity;
  for (let index = 0; index < circles.length; index++) {
    const gap = roomToCircle(rect, circles[index]);
    if (gap < room) room = gap;
  }
  return room;
}

const plural = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;

/** One renderer owns the scene. React owns the inspector and keyboard controls. */
export function createGalaxyScene(options: SceneOptions): GalaxyScene {
  const {
    host,
    labels,
    place: placeReadout,
    echo,
    telemetry,
    layout,
  } = options;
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
  // Distance fades toward the field's own ground colour.
  scene.fog = new THREE.FogExp2(0x06080c, 0.0028);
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
  // One finger belongs to the page: it scrolls past the galaxy (and a tap
  // still picks a planet). Two fingers turn the galaxy.
  controls.touches = { ONE: null, TWO: THREE.TOUCH.DOLLY_ROTATE };
  // OrbitControls sets touch-action: none inline when it attaches, which
  // would trap every swipe that starts over the canvas.
  canvas.style.touchAction = "pan-y";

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
  // Every planet at full detail, linked and report-only: what a pointer
  // picks. These two are never drawn themselves; each frame draws their
  // planets from the fine and coarse copies below.
  const [planetMesh, reportMesh] = [planetMaterial, reportMaterial].map(
    (material) => {
      const mesh = new THREE.InstancedMesh(
        planetGeometry,
        material,
        layout.planets.length,
      );
      mesh.visible = false;
      // Its colours exist from the start, even with no planet to colour yet.
      mesh.instanceColor = new THREE.InstancedBufferAttribute(
        new Float32Array(layout.planets.length * 3),
        3,
      );
      return mesh;
    },
  );
  // A planet drawn at most COARSE_PX in radius is drawn from a coarser
  // sphere, the rest from the full one. At that size the coarse outline
  // keeps within half a pixel of the full one, so the field looks the
  // same, and a field of small planets asks far less of a renderer
  // without a graphics card.
  const coarseGeometry = new THREE.SphereGeometry(1, 8, 6);
  const drawn = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
    const mesh = new THREE.InstancedMesh(
      geometry,
      material,
      layout.planets.length,
    );
    mesh.instanceColor = new THREE.InstancedBufferAttribute(
      new Float32Array(layout.planets.length * 3),
      3,
    );
    mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    // Planets fill the field; the mesh is never culled as a whole.
    mesh.frustumCulled = false;
    mesh.count = 0;
    return mesh;
  };
  const planetCopies = [
    { pick: planetMesh, fine: drawn(planetGeometry, planetMaterial) },
    { pick: reportMesh, fine: drawn(planetGeometry, reportMaterial) },
  ].map((copies) => ({
    ...copies,
    coarse: drawn(coarseGeometry, copies.pick.material as THREE.Material),
  }));
  /** Per visible planet: 1 when drawn from the full sphere, 0 the coarse one. */
  const fineness = new Uint8Array(layout.planets.length);
  /** True when the planets' matrices or colours changed since they were last sorted. */
  let sortStale = true;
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
  [
    planetMesh,
    reportMesh,
    ...planetCopies.flatMap(({ fine, coarse }) => [fine, coarse]),
    reportRings,
  ].forEach((mesh) => {
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(mesh);
  });
  const texture = glowTexture();
  const addGlow = (color: string, size: number) => {
    const material = new THREE.SpriteMaterial({
      map: texture,
      color,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const sprite = new THREE.Sprite(material);
    sprite.scale.setScalar(size);
    return sprite;
  };

  // No "core" at the centre: the ontology has no such node, so nothing is
  // drawn there. Only capability systems get a sun, a glow and orbit rings;
  // records without a resolved capability keep their planets and a plain
  // label, but are never drawn as a thirteenth system.
  let sunCount = 0;
  const systemObjects: SystemObjects[] = layout.systems.map((system) => {
    const resolved = resolvedIds.has(system.id);
    const group = new THREE.Group();
    group.position.fromArray(system.position);
    let glow: THREE.Sprite | null = null;
    if (resolved) {
      const sun = new THREE.Mesh(
        new THREE.SphereGeometry(0.56, 20, 14),
        new THREE.MeshBasicMaterial({ color: system.color }),
      );
      sun.userData.domainId = system.id;
      glow = addGlow(system.color, 5.8);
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
    }
    scene.add(group);
    const label = document.createElement("button");
    label.className = resolved
      ? "galaxy-system-label"
      : "galaxy-system-label is-unresolved";
    label.style.setProperty("--system-color", system.color);
    label.type = "button";
    label.dataset.system = system.id;
    const swatch = document.createElement("i");
    swatch.setAttribute("aria-hidden", "true");
    const text = document.createElement("span");
    label.append(swatch, text);
    label.addEventListener("click", () =>
      options.onDomain(data.domain === system.id ? "" : system.id),
    );
    // Hidden until the first frame places it.
    label.dataset.hidden = "";
    label.style.visibility = "hidden";
    label.tabIndex = -1;
    labels.appendChild(label);
    return {
      system,
      resolved,
      group,
      label,
      text,
      glow,
      count: 0,
      width: 0,
      height: 0,
      spot: -1,
      waiting: 0,
      waitingSince: 0,
    };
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

  // The selected planet's ring: amber (it is the current selection), flat,
  // facing the camera and a constant 2px wide. It is painted before every
  // planet and writes no depth, so each planet (nearer ones included) paints
  // over it: the ring can never cover a planet, and it has no halo.
  const selectedRing = new THREE.Mesh(
    new THREE.BufferGeometry(),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(SELECTED_RING),
      toneMapped: false,
      fog: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  selectedRing.renderOrder = -1;
  selectedRing.frustumCulled = false;
  let ringRadiusKey = 0;
  /** Ring geometry in pixel units (scaled to world units each frame). */
  function setRingRadius(radius: number) {
    const key = Math.round(radius * 2) / 2;
    if (key === ringRadiusKey) return;
    ringRadiusKey = key;
    selectedRing.geometry.dispose();
    selectedRing.geometry = new THREE.RingGeometry(key - 1, key + 1, 72);
  }
  scene.add(selectedRing);
  // A name set apart from what it names (the selected planet's, or a system
  // with no room right beside it) is tied back by a fine leader. Like
  // the ring, leaders are painted before the planets without writing depth,
  // so they run beneath every planet, never over one. Each is a thin strip
  // sized in pixels (a GL line is one antialiased pixel, which a slanted
  // leader spreads over two at half strength).
  const leaderGeometry = new THREE.BufferGeometry();
  leaderGeometry.setAttribute(
    "position",
    new THREE.BufferAttribute(new Float32Array(MAX_LEADERS * 12), 3),
  );
  const leaderIndex = new Uint16Array(MAX_LEADERS * 6);
  for (let strip = 0; strip < MAX_LEADERS; strip++)
    leaderIndex.set(
      [0, 1, 2, 2, 1, 3].map((corner) => strip * 4 + corner),
      strip * 6,
    );
  leaderGeometry.setIndex(new THREE.BufferAttribute(leaderIndex, 1));
  leaderGeometry.setDrawRange(0, 0);
  const leaders = new THREE.Mesh(
    leaderGeometry,
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(LEADER_INK),
      toneMapped: false,
      fog: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  leaders.renderOrder = -1;
  leaders.frustumCulled = false;
  scene.add(leaders);
  const leaderPoint = new THREE.Vector3();
  /** This frame's leaders, by the id of what they name ("selected" or a system). */
  let leaderList: { id: string; segment: Segment }[] = [];
  const crosslinks = new THREE.Group();
  scene.add(crosslinks);

  const selectedLabel = document.createElement("span");
  selectedLabel.className = "galaxy-selected-label";
  selectedLabel.setAttribute("aria-hidden", "true");
  selectedLabel.dataset.hidden = "";
  selectedLabel.style.visibility = "hidden";
  labels.appendChild(selectedLabel);
  let selectedLabelSize = { width: 0, height: 0 };

  let data = options.initial;
  let visiblePlanets: GalaxyPlanet[] = [];
  let linkedPlanets: GalaxyPlanet[] = [];
  let reportPlanets: GalaxyPlanet[] = [];
  let visiblePlanetIds = new Set<string>();
  /** For each visible planet, the index of its system in systemObjects. */
  let planetSystem: number[] = [];
  const planetById = new Map(
    layout.planets.map((planet) => [planet.id, planet]),
  );
  const systemById = new Map(
    layout.systems.map((system) => [system.id, system]),
  );
  const systemIndex = new Map(
    layout.systems.map((system, index) => [system.id, index]),
  );
  // Screen positions of the visible planets, refreshed every frame.
  const screenX = new Float32Array(layout.planets.length);
  const screenY = new Float32Array(layout.planets.length);
  const screenR = new Float32Array(layout.planets.length);
  const inFront = new Uint8Array(layout.planets.length);
  const matrix = new THREE.Object3D();
  const projected = new THREE.Vector3();
  const cameraPoint = new THREE.Vector3();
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
  let rotatedByPointer = false;
  let pointerStart = { x: 0, y: 0 };
  const activePointers = new Set<number>();
  let pickPointer: number | null = null;
  let wasGesture = false;
  let hovered = "";
  let width = 1;
  let height = 1;
  /** The system named in the stage rail's readout ("" when none is). */
  let placeId: string | null = null;
  /** The name echoed in the lower rail ("" when the field holds it). */
  let echoed: string | null = null;
  /** The selected name's spot last frame (its index among the candidates). */
  let selectedSpot = -1;
  /** False until the names are arranged afresh for these records and this field. */
  let arranged = false;
  /** This frame's camera pose, and the pose last searched for a fresh arrangement. */
  let pose = "";
  let searchedPose = "";
  /** What the last frame projected, for placing the names again without a frame. */
  let lastProjection: { discs: Disc[]; ring: Circle | null } | null = null;
  /** The records drawn, by id, so a re-render with the same ones changes nothing. */
  let recordsKey = "";
  /** False until the first data is drawn. */
  let populated = false;
  let previous = performance.now();
  let renderCount = 0;
  let cameraMode = "overview";
  let orbitRequested = false;
  // Focus inside the labels holds a running orbit, so a focused label never
  // travels into a planet while the reader is on it.
  let held = false;
  let transition: null | {
    start: number;
    duration: number;
    ease: (x: number) => number;
    cameraFrom: THREE.Vector3;
    cameraTo: THREE.Vector3;
    targetFrom: THREE.Vector3;
    targetTo: THREE.Vector3;
  } = null;
  // The ring locks on to a newly selected planet (1.5× → 1× its size) and
  // the dashed arcs to its other capabilities draw out from it.
  let ringLock: null | { start: number; ease: (x: number) => number } = null;
  let linkDraw: null | { start: number; ease: (x: number) => number } = null;

  function requestRender() {
    if (!frame && !disposed && !lost && visible && !document.hidden)
      frame = requestAnimationFrame(render);
  }

  /**
   * The overview: the nearest camera that holds every planet with a margin
   * left round the galaxy for the names (beside their systems or out on
   * leaders), on whatever shape of field. The galaxy is not centred on its
   * origin as seen from above and in front, so the camera aims at the middle
   * of what it draws, and the margins come out even on every side.
   */
  function overviewPose() {
    const direction = new THREE.Vector3(0.12, 0.7, 0.73).normalize();
    const fitCamera = camera.clone();
    const point = new THREE.Vector3();
    fitCamera.aspect = width / height;
    fitCamera.updateProjectionMatrix();
    const target = new THREE.Vector3();
    const extent = { x0: 0, x1: 0, y0: 0, y1: 0 };
    const fits = (distance: number) => {
      fitCamera.position.copy(direction).multiplyScalar(distance).add(target);
      fitCamera.lookAt(target);
      fitCamera.updateMatrixWorld(true);
      extent.x0 = extent.y0 = Infinity;
      extent.x1 = extent.y1 = -Infinity;
      for (const planet of layout.planets) {
        point.fromArray(planet.position).project(fitCamera);
        extent.x0 = Math.min(extent.x0, point.x);
        extent.x1 = Math.max(extent.x1, point.x);
        extent.y0 = Math.min(extent.y0, point.y);
        extent.y1 = Math.max(extent.y1, point.y);
      }
      return (
        Math.max(-extent.x0, extent.x1) < 0.84 &&
        Math.max(-extent.y0, extent.y1) < 0.76
      );
    };
    // The nearest of the distances 60 × 1.03ⁿ (up to the farthest the
    // controls allow) that holds every planet. Farther always holds more,
    // so the ladder is searched by halves rather than climbed rung by rung.
    const rung = (step: number) =>
      Math.min(controls.maxDistance, 60 * 1.03 ** step);
    const fit = () => {
      let lo = 0;
      let hi = Math.ceil(Math.log(controls.maxDistance / 60) / Math.log(1.03));
      while (lo < hi) {
        const middle = (lo + hi) >> 1;
        if (fits(rung(middle))) hi = middle;
        else lo = middle + 1;
      }
      // The extent read below is the chosen distance's own.
      fits(rung(lo));
      return rung(lo);
    };
    let distance = fit();
    // Shift the aim by the drawn galaxy's off-centre in screen space, then
    // fit again from there.
    const half =
      distance * Math.tan(THREE.MathUtils.degToRad(fitCamera.fov / 2));
    const right = new THREE.Vector3().setFromMatrixColumn(
      fitCamera.matrixWorld,
      0,
    );
    const up = new THREE.Vector3().setFromMatrixColumn(
      fitCamera.matrixWorld,
      1,
    );
    target
      .addScaledVector(
        right,
        ((extent.x0 + extent.x1) / 2) * half * fitCamera.aspect,
      )
      .addScaledVector(up, ((extent.y0 + extent.y1) / 2) * half);
    distance = fit();
    return {
      position: direction.multiplyScalar(distance).add(target),
      target,
    };
  }

  function moveTo(
    position: THREE.Vector3,
    target: THREE.Vector3,
    mode: string,
    duration = FLY_MS,
  ) {
    cameraMode = mode;
    telemetry.dataset.camera = mode;
    if (motion.matches) {
      // Reduced motion: a cut, never a flight.
      transition = null;
      camera.position.copy(position);
      controls.target.copy(target);
      controls.update();
    } else {
      // A new target retargets from where the camera is drawn now.
      transition = {
        start: performance.now(),
        duration,
        ease: standardEase(),
        cameraFrom: camera.position.clone(),
        cameraTo: position,
        targetFrom: controls.target.clone(),
        targetTo: target,
      };
    }
    requestRender();
  }

  /** Where the camera is heading: a step builds on the running target. */
  function heading() {
    return transition
      ? {
          position: transition.cameraTo.clone(),
          target: transition.targetTo.clone(),
        }
      : { position: camera.position.clone(), target: controls.target.clone() };
  }

  function syncOrbit() {
    controls.autoRotate = orbitRequested && !held && !motion.matches;
    telemetry.dataset.orbitHeld = String(orbitRequested && held);
  }

  function stopOrbit() {
    if (orbitRequested) {
      orbitRequested = false;
      syncOrbit();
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
    const pose = overviewPose();
    moveTo(pose.position, pose.target, "overview");
  }

  /**
   * Under any filter a system's count is the records of it in view, and
   * says so (as the select does): pressing the name shows all of its own
   * records, which can be more.
   */
  const filtered = () => data.items.length !== layout.planets.length;
  function labelText(item: SystemObjects) {
    const scope = filtered() ? " in view" : "";
    return item.resolved
      ? `${item.system.shortLabel} · ${item.count} primary${scope}`
      : `Unresolved · ${plural(item.count, "record", "records")}${scope}`;
  }

  /**
   * Label sizes, read once per text change (never per frame). True when
   * any size changed.
   */
  function measureLabels() {
    let changed = false;
    for (const item of systemObjects) {
      const width = item.label.offsetWidth;
      const height = item.label.offsetHeight;
      if (width !== item.width || height !== item.height) changed = true;
      item.width = width;
      item.height = height;
    }
    const width = selectedLabel.offsetWidth;
    const height = selectedLabel.offsetHeight;
    if (
      width !== selectedLabelSize.width ||
      height !== selectedLabelSize.height
    )
      changed = true;
    selectedLabelSize = { width, height };
    return changed;
  }

  // A hidden label keeps its place in the DOM (visibility, not display) and
  // leaves the tab order, so focus never lands on something unseen. What
  // each label shows is remembered here, so a frame that changes nothing
  // writes nothing to the page.
  const shown = new WeakSet<HTMLElement>();
  const setHidden = (element: HTMLElement, hidden: boolean) => {
    if (hidden !== shown.has(element)) return;
    const control = element instanceof HTMLButtonElement;
    if (hidden) {
      shown.delete(element);
      element.dataset.hidden = "";
      element.style.visibility = "hidden";
      if (control) element.tabIndex = -1;
    } else {
      shown.add(element);
      delete element.dataset.hidden;
      element.style.visibility = "";
      if (control) element.tabIndex = 0;
    }
  };
  const placedAt = new WeakMap<HTMLElement, string>();
  const place = (element: HTMLElement, rect: Rect) => {
    // The individual translate property, not transform: the label is moved,
    // never scaled, and a reader of its size sees its real type size.
    const at = `${Math.round(rect.x)}px ${Math.round(rect.y)}px`;
    if (placedAt.get(element) === at) return;
    placedAt.set(element, at);
    element.style.translate = at;
  };

  /**
   * Draws each planet from the full sphere or the coarse one by its size
   * this frame (in device pixels). The drawn copies change only when a
   * planet crosses COARSE_PX, or when the planets themselves change.
   */
  function sortPlanets() {
    const ratio = renderer.getPixelRatio();
    let changed = sortStale;
    for (let index = 0; index < visiblePlanets.length; index++) {
      const fine = inFront[index] && screenR[index] * ratio > COARSE_PX ? 1 : 0;
      if (fine !== fineness[index]) {
        fineness[index] = fine;
        changed = true;
      }
    }
    if (!changed) return;
    sortStale = false;
    // Linked planets come first among the visible ones, then report-only.
    let offset = 0;
    for (const { pick, fine, coarse } of planetCopies) {
      const matrices = pick.instanceMatrix.array as Float32Array;
      const colors = pick.instanceColor!.array as Float32Array;
      let fineCount = 0;
      let coarseCount = 0;
      for (let index = 0; index < pick.count; index++) {
        const isFine = fineness[offset + index] === 1;
        const mesh = isFine ? fine : coarse;
        const slot = isFine ? fineCount++ : coarseCount++;
        (mesh.instanceMatrix.array as Float32Array).set(
          matrices.subarray(index * 16, index * 16 + 16),
          slot * 16,
        );
        (mesh.instanceColor!.array as Float32Array).set(
          colors.subarray(index * 3, index * 3 + 3),
          slot * 3,
        );
      }
      fine.count = fineCount;
      coarse.count = coarseCount;
      for (const mesh of [fine, coarse]) {
        mesh.instanceMatrix.needsUpdate = true;
        mesh.instanceColor!.needsUpdate = true;
      }
      offset += pick.count;
    }
  }

  /** Projects every visible planet and system; returns the system circles. */
  function project() {
    const pixelsPerUnit = (depth: number) =>
      (height * camera.projectionMatrix.elements[5]) / (2 * depth);
    let inView = 0;
    const bounds = {
      minX: Infinity,
      minY: Infinity,
      maxX: -Infinity,
      maxY: -Infinity,
    };
    // The selected ring, sized in pixels from its planet's depth.
    const selected = planetById.get(data.selected);
    let ring: (Circle & { area: number }) | null = null;
    selectedRing.visible = false;
    if (selected && visiblePlanetIds.has(selected.id)) {
      selectedPosition.fromArray(selected.position);
      cameraPoint
        .copy(selectedPosition)
        .applyMatrix4(camera.matrixWorldInverse);
      const depth = -cameraPoint.z;
      projected.copy(selectedPosition).project(camera);
      if (depth > 0.2 && projected.z < 1) {
        const scale = pixelsPerUnit(depth);
        const planetPixels = selected.radius * 1.4 * scale;
        const lock = ringLock
          ? 1 +
            0.5 *
              (1 -
                ringLock.ease(
                  (performance.now() - ringLock.start) /
                    tokenMs("--motion-disclose", 200),
                ))
          : 1;
        const radius = Math.max(9, planetPixels + 5) * lock;
        setRingRadius(radius);
        selectedRing.position.copy(selectedPosition);
        selectedRing.quaternion.copy(camera.quaternion);
        selectedRing.scale.setScalar(1 / scale);
        selectedRing.visible = true;
        ring = {
          x: (projected.x * 0.5 + 0.5) * width,
          y: (-projected.y * 0.5 + 0.5) * height,
          r: ringRadiusKey + 1,
          // The annulus actually drawn: π((r + 1)² − (r − 1)²).
          area: 4 * Math.PI * ringRadiusKey,
        };
      }
    }
    visiblePlanets.forEach((planet, index) => {
      // Into the camera's space once; the projection carries on from there
      // (the same two steps Vector3.project takes).
      cameraPoint
        .fromArray(planet.position)
        .applyMatrix4(camera.matrixWorldInverse);
      projected.copy(cameraPoint).applyMatrix4(camera.projectionMatrix);
      const front = projected.z > -1 && projected.z < 1 && -cameraPoint.z > 0;
      if (
        Math.abs(projected.x) <= 1 &&
        Math.abs(projected.y) <= 1 &&
        projected.z > -1 &&
        projected.z < 1
      )
        inView++;
      const radius =
        planet.radius *
        (planet.id === data.selected ? 1.4 : planet.reportOnly ? 1.6 : 1);
      const pixels =
        (height * camera.projectionMatrix.elements[5] * radius) /
        (2 * Math.max(0.1, -cameraPoint.z - radius));
      const x = (projected.x * 0.5 + 0.5) * width;
      const y = (-projected.y * 0.5 + 0.5) * height;
      screenX[index] = x;
      screenY[index] = y;
      screenR[index] = pixels;
      inFront[index] = front ? 1 : 0;
      const extent = planet.id === data.selected && ring ? ring.r : pixels;
      bounds.minX = Math.min(bounds.minX, x - extent);
      bounds.minY = Math.min(bounds.minY, y - extent);
      bounds.maxX = Math.max(bounds.maxX, x + extent);
      bounds.maxY = Math.max(bounds.maxY, y + extent);
    });
    sortPlanets();
    // Each system on screen: one circle centred on its sun that holds
    // every planet of it, and a few tight circles that hold what is drawn.
    const discs: Disc[] = [];
    const radii = new Map<number, number>();
    // Where each system's sun is drawn, or null when the camera is so deep
    // inside the system that its sun is behind it: its planets around the
    // camera are still drawn, still kept clear and still named.
    const centres = new Map<number, Circle | null>();
    systemObjects.forEach((item, index) => {
      if (!item.count) return;
      projected.fromArray(item.system.position).project(camera);
      cameraPoint
        .fromArray(item.system.position)
        .applyMatrix4(camera.matrixWorldInverse);
      const depth = -cameraPoint.z;
      if (depth <= 0.2 || projected.z >= 1) {
        centres.set(index, null);
        radii.set(index, 0);
        return;
      }
      const sun = item.resolved ? 0.56 * pixelsPerUnit(depth) : 0;
      centres.set(index, {
        x: (projected.x * 0.5 + 0.5) * width,
        y: (-projected.y * 0.5 + 0.5) * height,
        r: sun,
      });
      radii.set(index, sun);
    });
    const seen = new Map<number, number>();
    // What is drawn of each system on the field: its sun, then its planets.
    // A name sits beside what the reader can see, never beside planets
    // beyond the field's edge.
    const onField = (x: number, y: number, r: number) =>
      x + r >= 0 && x - r <= width && y + r >= 0 && y - r <= height;
    const points = new Map<
      number,
      { xs: number[]; ys: number[]; rs: number[] }
    >();
    centres.forEach((centre, index) =>
      points.set(
        index,
        centre && centre.r && onField(centre.x, centre.y, centre.r)
          ? { xs: [centre.x], ys: [centre.y], rs: [centre.r] }
          : { xs: [], ys: [], rs: [] },
      ),
    );
    let sunless = false;
    visiblePlanets.forEach((_, index) => {
      if (!inFront[index]) return;
      const system = planetSystem[index];
      const own = points.get(system);
      if (!own) return;
      if (
        screenX[index] >= 0 &&
        screenX[index] <= width &&
        screenY[index] >= 0 &&
        screenY[index] <= height
      )
        seen.set(system, (seen.get(system) ?? 0) + 1);
      const centre = centres.get(system);
      if (centre) {
        const dx = screenX[index] - centre.x;
        const dy = screenY[index] - centre.y;
        radii.set(
          system,
          Math.max(
            radii.get(system) ?? 0,
            Math.sqrt(dx * dx + dy * dy) + screenR[index],
          ),
        );
      } else sunless = true;
      if (!onField(screenX[index], screenY[index], screenR[index])) return;
      own.xs.push(screenX[index]);
      own.ys.push(screenY[index]);
      own.rs.push(screenR[index]);
    });
    // A system with its sun behind the camera is centred on the middle of
    // what is drawn of it, and its circle reaches its farthest planet.
    const middles = new Map<number, { x: number; y: number }>();
    if (sunless) {
      centres.forEach((centre, index) => {
        const own = points.get(index)!;
        if (centre || !own.xs.length) return;
        let x = 0;
        let y = 0;
        for (let i = 0; i < own.xs.length; i++) {
          x += own.xs[i];
          y += own.ys[i];
        }
        middles.set(index, { x: x / own.xs.length, y: y / own.ys.length });
      });
      visiblePlanets.forEach((_, index) => {
        const middle = middles.get(planetSystem[index]);
        if (!middle || !inFront[index]) return;
        const dx = screenX[index] - middle.x;
        const dy = screenY[index] - middle.y;
        radii.set(
          planetSystem[index],
          Math.max(
            radii.get(planetSystem[index]) ?? 0,
            Math.sqrt(dx * dx + dy * dy) + screenR[index],
          ),
        );
      });
    }
    centres.forEach((centre, index) => {
      const own = points.get(index)!;
      const cover = coverOf(own.xs, own.ys, own.rs);
      if (!cover.length) return;
      const middle = centre ?? middles.get(index)!;
      const box = { x: Infinity, y: Infinity, w: 0, h: 0 };
      let right = -Infinity;
      let bottom = -Infinity;
      for (const circle of cover) {
        box.x = Math.min(box.x, circle.x - circle.r);
        box.y = Math.min(box.y, circle.y - circle.r);
        right = Math.max(right, circle.x + circle.r);
        bottom = Math.max(bottom, circle.y + circle.r);
      }
      box.w = right - box.x;
      box.h = bottom - box.y;
      discs.push({
        id: systemObjects[index].system.id,
        index,
        x: middle.x,
        y: middle.y,
        // One circle round the whole system, centred on its sun (the stage
        // rail's readout asks whether the camera is inside it).
        r: (radii.get(index) ?? 0) + 1,
        sun: centre?.r ?? 0,
        seen: seen.get(index) ?? 0,
        cover,
        drawn: own.xs.map((x, i) => ({ x, y: own.ys[i], r: own.rs[i] })),
        box,
      });
    });
    return { discs, ring, inView, bounds };
  }

  /**
   * Places the names for this frame so that none covers a planet, a
   * system, the selected ring, another name or a leader. The selected
   * planet's name goes first, near its planet. Each system's name then sits
   * beside what is drawn of its system (above, below, right or left), or
   * further out with a leader that runs back to the system's edge. A name
   * with no room anywhere is hidden in place (visibility, not display, and
   * out of the tab order), except the one that holds focus.
   *
   * Names hold still. While the camera moves, each name keeps last frame's
   * place for as long as that place stays clear, and only a name that has
   * lost its room (or had none) looks again. A fresh arrangement of every
   * name is searched for on the first frame, after the records or the field
   * change, and once each time the camera comes to rest; it replaces the
   * kept one only when it names more systems.
   */
  function updateLabels(
    discs: Disc[],
    ring: Circle | null,
    atRest: boolean,
    steady: boolean,
  ) {
    const placed: Rect[] = [];
    const segments: Segment[] = [];
    leaderList = [];
    const inside = (rect: Rect) =>
      rect.x >= 4 &&
      rect.y >= 4 &&
      rect.x + rect.w <= width - 4 &&
      rect.y + rect.h <= height - 4;
    const clampX = (x: number, w: number) =>
      Math.max(4, Math.min(x, width - 4 - w));
    const active = document.activeElement;

    // The selected record's name: beside its planet, clear of every planet.
    const selected = planetById.get(data.selected);
    const selectedIndex = selected
      ? visiblePlanets.findIndex((planet) => planet.id === selected.id)
      : -1;
    if (ring && selectedIndex >= 0) {
      const w = selectedLabelSize.width;
      const h = selectedLabelSize.height;
      const px = screenX[selectedIndex];
      const py = screenY[selectedIndex];
      const pr = ring.r;
      const candidates: Rect[] = [
        { x: clampX(px - w / 2, w), y: py + pr + 6, w, h },
        { x: clampX(px - w / 2, w), y: py - pr - 6 - h, w, h },
        { x: px + pr + 8, y: py - h / 2, w, h },
        { x: px - pr - 8 - w, y: py - h / 2, w, h },
      ];
      // Close to a planet its neighbours are large: look further out in
      // widening rings, nearest first; the leader ties the name back. Past
      // its reach the lower rail says the name instead.
      const reach = Math.max(
        NAME_REACH_MIN,
        NAME_REACH * Math.min(width, height),
      );
      for (const distance of NAME_DISTANCES) {
        if (distance > reach) break;
        for (const angle of NAME_ANGLES) {
          const cos = Math.cos(angle);
          const sin = Math.sin(angle);
          candidates.push({
            x: px + cos * (pr + distance + w / 2) - w / 2,
            y: py + sin * (pr + distance + h / 2) - h / 2,
            w,
            h,
          });
        }
      }
      // Planet circles bucketed on a coarse screen grid, so each candidate
      // is tested against the few planets near it, not all of them.
      const buckets = new Map<number, number[]>();
      const cell = (value: number) => Math.floor(value / BUCKET);
      for (let index = 0; index < visiblePlanets.length; index++) {
        if (!inFront[index]) continue;
        const reach = screenR[index] + 2;
        for (
          let gx = cell(screenX[index] - reach);
          gx <= cell(screenX[index] + reach);
          gx++
        )
          for (
            let gy = cell(screenY[index] - reach);
            gy <= cell(screenY[index] + reach);
            gy++
          ) {
            const key = gx * 4096 + gy;
            const bucket = buckets.get(key);
            if (bucket) bucket.push(index);
            else buckets.set(key, [index]);
          }
      }
      const clear = (rect: Rect) => {
        if (!inside(rect) || overlapsCircle(rect, ring, GAP)) return false;
        for (let gx = cell(rect.x); gx <= cell(rect.x + rect.w); gx++)
          for (let gy = cell(rect.y); gy <= cell(rect.y + rect.h); gy++)
            for (const index of buckets.get(gx * 4096 + gy) ?? [])
              if (
                overlapsCircle(
                  rect,
                  { x: screenX[index], y: screenY[index], r: screenR[index] },
                  2,
                )
              )
                return false;
        return true;
      };
      const tie = (rect: Rect) =>
        leaderTo({ x: ring.x, y: ring.y, r: ring.r + 2 }, rect, 12);
      // Each planet near a rectangle (grown by `reach`), but the selected one.
      const near = (
        rect: Rect,
        reach: number,
        visit: (i: number) => boolean,
      ) => {
        for (
          let gx = cell(rect.x - reach);
          gx <= cell(rect.x + rect.w + reach);
          gx++
        )
          for (
            let gy = cell(rect.y - reach);
            gy <= cell(rect.y + rect.h + reach);
            gy++
          )
            for (const index of buckets.get(gx * 4096 + gy) ?? [])
              if (index !== selectedIndex && !visit(index)) return false;
        return true;
      };
      // The name and its leader keep off every other system, so neither
      // seems to name a neighbour; with no such room the lower rail says it.
      // Its leader runs beneath no other planet (one of its own system's
      // included), so the line is seen to reach the ring.
      const own = selected?.domainId;
      const apart = (rect: Rect) => {
        if (!clear(rect)) return false;
        const segment = tie(rect);
        if (
          !discs.every(
            (disc) =>
              disc.id === own ||
              (roomTo(rect, disc.cover) >= 2 &&
                !(
                  segment &&
                  disc.cover.some((circle) =>
                    segmentHitsCircle(segment, circle, 1),
                  )
                )),
          )
        )
          return false;
        if (!segment) return true;
        const box = {
          x: Math.min(segment.x1, segment.x2),
          y: Math.min(segment.y1, segment.y2),
          w: Math.abs(segment.x2 - segment.x1),
          h: Math.abs(segment.y2 - segment.y1),
        };
        return near(
          box,
          0,
          (index) =>
            !segmentHitsCircle(
              segment,
              { x: screenX[index], y: screenY[index], r: screenR[index] },
              1,
            ),
        );
      };
      // Best of all, the ringed planet is the one nearest the name, so the
      // name reads as its own before the leader is followed.
      const owned = (rect: Rect) => {
        const room = roomToCircle(rect, ring);
        return near(
          rect,
          room,
          (index) =>
            roomToCircle(rect, {
              x: screenX[index],
              y: screenY[index],
              r: screenR[index],
            }) >= room,
        );
      };
      // Last frame's place holds while it stays good, so the name does not
      // hop from side to side as the camera turns; once the camera rests,
      // a place the ringed planet owns replaces one it does not. One pass:
      // the first place the ring owns, else the first good one.
      const kept =
        selectedSpot >= 0 &&
        selectedSpot < candidates.length &&
        apart(candidates[selectedSpot])
          ? selectedSpot
          : -1;
      let index = kept;
      if (kept < 0 || (atRest && !owned(candidates[kept]))) {
        for (let k = 0; k < candidates.length; k++) {
          if (k === kept || !apart(candidates[k])) continue;
          if (owned(candidates[k])) {
            index = k;
            break;
          }
          if (index < 0) index = k;
        }
      }
      selectedSpot = index;
      const spot = index >= 0 ? candidates[index] : null;
      if (spot) {
        place(selectedLabel, spot);
        placed.push(spot);
        // Set apart from its ring, the name is tied back by a leader.
        const segment = tie(spot);
        if (segment) {
          segments.push(segment);
          leaderList.push({ id: "selected", segment: crisp(segment) });
        }
      }
      setHidden(selectedLabel, !spot);
      setEcho(spot ? "" : (selectedLabel.textContent ?? ""));
    } else {
      selectedSpot = -1;
      setHidden(selectedLabel, true);
      setEcho("");
    }

    const discAt = new Map(discs.map((disc) => [disc.index, disc]));
    const ranked = systemObjects
      .map((item, index) => ({ item, index }))
      .sort(
        (a, b) =>
          Number(b.item.label === active) - Number(a.item.label === active) ||
          Number(b.item.system.id === data.domain) -
            Number(a.item.system.id === data.domain) ||
          b.item.count - a.item.count,
      );
    // On the field and off the selected ring.
    const open = (rect: Rect) =>
      inside(rect) && !(ring && overlapsCircle(rect, ring, GAP));
    // True when the rectangle keeps `gap` from every system but `own`.
    const apartFrom = (rect: Rect, own: Disc, gap: number) => {
      for (const other of discs) {
        if (
          other === own ||
          rect.x > other.box.x + other.box.w + gap ||
          rect.x + rect.w < other.box.x - gap ||
          rect.y > other.box.y + other.box.h + gap ||
          rect.y + rect.h < other.box.y - gap
        )
          continue;
        if (roomTo(rect, other.cover) < gap) return false;
      }
      return true;
    };
    // The room between the rectangle and the nearest system but `own`, up
    // to `limit`.
    const roomToOthers = (rect: Rect, own: Disc, limit: number) => {
      let room = limit;
      for (const other of discs) {
        if (
          other === own ||
          rect.x > other.box.x + other.box.w + room ||
          rect.x + rect.w < other.box.x - room ||
          rect.y > other.box.y + other.box.h + room ||
          rect.y + rect.h < other.box.y - room
        )
          continue;
        room = Math.min(room, roomTo(rect, other.cover));
      }
      return room;
    };
    // True when the leader passes clear of every system but its own.
    const leaderClear = (segment: Segment, own: Disc) => {
      const box = {
        x: Math.min(segment.x1, segment.x2),
        y: Math.min(segment.y1, segment.y2),
        w: Math.abs(segment.x2 - segment.x1),
        h: Math.abs(segment.y2 - segment.y1),
      };
      for (const other of discs) {
        if (other === own || !overlapsRect(box, other.box, 1)) continue;
        if (other.cover.some((circle) => segmentHitsCircle(segment, circle, 1)))
          return false;
      }
      return true;
    };

    // A system with no planet on the field gets no name on it. The selected
    // planet's system ranks next after the focused and filtered ones: the
    // reader is looking there.
    const selectedSystem = selected?.domainId;
    const nameable = ranked
      .flatMap(({ item, index }) => {
        const disc = discAt.get(index);
        return disc && item.count && disc.seen ? [{ item, disc }] : [];
      })
      .sort(
        (a, b) =>
          Number(b.item.label === active) - Number(a.item.label === active) ||
          Number(b.item.system.id === data.domain) -
            Number(a.item.system.id === data.domain) ||
          Number(b.item.system.id === selectedSystem) -
            Number(a.item.system.id === selectedSystem),
      );
    type Entry = (typeof nameable)[number];
    const rank = new Map(nameable.map(({ item }, index) => [item, index]));
    // The focused label and the filtered system keep their place at the
    // head of every arrangement. The selected planet's system comes next in
    // line but is not placed ahead of the rest: its planet is named already,
    // and an eager leader of its own would take a neighbour's room.
    const head = ({ item }: Entry) =>
      item.label === active || item.system.id === data.domain;
    const heads = nameable.filter(head).length;

    // Apart, with a leader: outward from the middle of the field first,
    // nearest first. A name far from its system is hard to tie back to it,
    // and on a small field long leaders criss-cross it: the reach scales
    // with the field. Only the focused label and the filtered system may
    // reach further.
    const farthest = Math.max(90, 0.3 * Math.min(width, height));
    const near =
      LEADER_TURNS.length *
      LEADER_DISTANCES.filter((distance) => distance <= farthest).length;
    const far = LEADER_TURNS.length * LEADER_DISTANCES.length;
    const reachOf = ({ item }: Entry) =>
      item.label === active || item.system.id === data.domain ? far : near;
    type Placement = {
      rect: Rect;
      /** 0-3 beside the system, 100 + k the k-th leader spot. */
      spot: number;
      segment: Segment | null;
      /** Pixels of leader, plus a little for each turn off straight out. */
      cost: number;
      /** The cost, plus a little for crowding a neighbour (choosing a spot). */
      score: number;
    };
    /**
     * The name of `entry` at `spot`, or null when the spot is no good
     * whatever else is placed (off the field, on the ring, too near another
     * system, or a leader that would cross one).
     * Beside: LABEL_OFFSET from the nearest circle of its own system, and
     * further from every other system than from its own. Apart: out along
     * a direction, a set distance clear of the system; the nearest of
     * these sit beside it too, and the rest are tied back by a leader that
     * touches the system and crosses no other.
     */
    const shape = (
      { item, disc }: Entry,
      spot: number,
      kept: boolean,
    ): Placement | null => {
      const w = item.width;
      const h = item.height;
      if (spot < 100) {
        // Above and to the left the name's far edge is the least of the
        // circles' edges; below and to the right, the greatest.
        let edge = spot === 0 || spot === 3 ? Infinity : -Infinity;
        if (spot < 2) {
          // Above (0) or below (1), centred on the sun.
          const x = clampX(disc.x - w / 2, w);
          for (const circle of disc.cover) {
            const dx =
              circle.x < x
                ? x - circle.x
                : circle.x > x + w
                  ? circle.x - x - w
                  : 0;
            const reach = circle.r + LABEL_OFFSET;
            if (dx >= reach) continue;
            const rise = Math.sqrt(reach * reach - dx * dx);
            edge =
              spot === 0
                ? Math.min(edge, circle.y - rise)
                : Math.max(edge, circle.y + rise);
          }
          if (!Number.isFinite(edge)) return null;
          const rect = { x, y: spot === 0 ? edge - h : edge, w, h };
          return open(rect) &&
            apartFrom(rect, disc, LABEL_OFFSET + OWNER_MARGIN)
            ? { rect, spot, segment: null, cost: 0, score: 0 }
            : null;
        }
        // Right (2) or left (3), level with the sun.
        const y = disc.y - h / 2;
        for (const circle of disc.cover) {
          const dy =
            circle.y < y
              ? y - circle.y
              : circle.y > y + h
                ? circle.y - y - h
                : 0;
          const reach = circle.r + LABEL_OFFSET;
          if (dy >= reach) continue;
          const run = Math.sqrt(reach * reach - dy * dy);
          edge =
            spot === 2
              ? Math.max(edge, circle.x + run)
              : Math.min(edge, circle.x - run);
        }
        if (!Number.isFinite(edge)) return null;
        const rect = { x: spot === 2 ? edge : edge - w, y, w, h };
        return open(rect) && apartFrom(rect, disc, LABEL_OFFSET + OWNER_MARGIN)
          ? { rect, spot, segment: null, cost: 0, score: 0 }
          : null;
      }
      const k = spot - 100;
      const turn = k % LEADER_TURNS.length;
      const distance = LEADER_DISTANCES[Math.floor(k / LEADER_TURNS.length)];
      // The nearest ring of spots sits beside the system, with no leader.
      const tied = distance >= LEADER_MIN;
      // A leader needs its sun on the field: a line out of the edge would
      // point at nothing the reader can see.
      if (
        tied &&
        (disc.x < 0 || disc.x > width || disc.y < 0 || disc.y > height)
      )
        return null;
      const outward =
        Math.hypot(disc.x - width / 2, disc.y - height / 2) < 24
          ? -Math.PI / 2
          : Math.atan2(disc.y - height / 2, disc.x - width / 2);
      const cos = Math.cos(outward + LEADER_TURNS[turn]);
      const sin = Math.sin(outward + LEADER_TURNS[turn]);
      // The name's near side faces the system.
      const at = (reach: number) => ({
        x: disc.x + cos * reach + ((cos - 1) * w) / 2,
        y: disc.y + sin * reach + ((sin - 1) * h) / 2,
        w,
        h,
      });
      // The name stands `distance` clear of the nearest circle of its own
      // system, not of its farthest one that way: a system seen at a slant
      // reaches further on one side than the other, and a name set past
      // its farthest reach would float off its near edge. Found by halves
      // between the sun and past the system's farthest circle that way.
      let support = 0;
      for (const circle of disc.cover)
        support = Math.max(
          support,
          (circle.x - disc.x) * cos + (circle.y - disc.y) * sin + circle.r,
        );
      let lo = 0;
      let hi = support + distance;
      // Slanted out from a wide name, its near corner can still be short
      // of the gap there: step out until it is not.
      for (
        let step = 0;
        step < 8 && roomTo(at(hi), disc.cover) < distance;
        step++
      )
        hi += Math.max(12, distance);
      for (let step = 0; step < 10; step++) {
        const middle = (lo + hi) / 2;
        if (roomTo(at(middle), disc.cover) >= distance) hi = middle;
        else lo = middle;
      }
      const rect = at(hi);
      if (!open(rect) || roomTo(rect, disc.cover) < distance - 1) return null;
      const bend = 6 * Math.abs(Math.round(LEADER_TURNS[turn] / (Math.PI / 8)));
      if (!tied)
        return apartFrom(rect, disc, distance + OWNER_MARGIN)
          ? {
              rect,
              spot,
              segment: null,
              cost: distance + bend,
              score: distance + bend,
            }
          : null;
      if (
        !apartFrom(
          rect,
          disc,
          kept || width < PHONE_FIELD ? LEADER_CLEARANCE / 2 : LEADER_CLEARANCE,
        )
      )
        return null;
      // The leader ties the name to the planet of its system nearest to
      // it, stopping just short of that planet: it touches what it names,
      // at the edge that faces the name.
      let target = disc.drawn[0];
      let nearest = Infinity;
      for (const circle of disc.drawn) {
        // A planet further off along either axis than the nearest so far
        // cannot be nearer: most are passed over without a square root.
        const ax =
          circle.x < rect.x
            ? rect.x - circle.x
            : circle.x > rect.x + w
              ? circle.x - rect.x - w
              : 0;
        if (ax - circle.r >= nearest) continue;
        const ay =
          circle.y < rect.y
            ? rect.y - circle.y
            : circle.y > rect.y + h
              ? circle.y - rect.y - h
              : 0;
        if (ay - circle.r >= nearest) continue;
        const room = Math.sqrt(ax * ax + ay * ay) - circle.r;
        if (room < nearest) {
          nearest = room;
          target = circle;
        }
      }
      if (!target) return null;
      const endX = Math.max(rect.x, Math.min(target.x, rect.x + w));
      const endY = Math.max(rect.y, Math.min(target.y, rect.y + h));
      const reach = Math.hypot(endX - target.x, endY - target.y) || 1;
      const segment = {
        x1: target.x + ((endX - target.x) / reach) * (target.r + 3),
        y1: target.y + ((endY - target.y) / reach) * (target.r + 3),
        x2: endX,
        y2: endY,
      };
      if (
        (ring && segmentHitsCircle(segment, ring, 2)) ||
        !leaderClear(segment, disc)
      )
        return null;
      // A name out on a leader that sits close beside another system
      // reads first as that system's: of a name's spots alike, the one with
      // more room from its neighbours is chosen.
      const cost =
        Math.hypot(segment.x2 - segment.x1, segment.y2 - segment.y1) + bend;
      const crowding = Math.max(
        0,
        Math.min(distance + OWNER_MARGIN, NEIGHBOUR_ROOM) -
          roomToOthers(rect, disc, NEIGHBOUR_ROOM),
      );
      return { rect, spot, segment, cost, score: cost + 2 * crowding };
    };
    // Each spot's shape is the same for every arrangement tried this frame:
    // it is worked out once, and only the names and leaders already placed
    // are checked each time.
    const shapes = new Map<number, Placement | null>();
    const fit = (
      entry: Entry,
      spot: number,
      taken: Rect[],
      lines: Segment[],
      kept = false,
    ): Placement | null => {
      const key = rank.get(entry.item)! * 1000 + spot + (kept ? 500 : 0);
      let found = shapes.get(key);
      if (found === undefined) {
        found = shape(entry, spot, kept);
        shapes.set(key, found);
      }
      if (
        !found ||
        taken.some((other) => overlapsRect(found.rect, other, GAP)) ||
        lines.some((segment) => segmentHitsRect(segment, found.rect, 2))
      )
        return null;
      const segment = found.segment;
      return segment &&
        (taken.some((other) => segmentHitsRect(segment, other, 2)) ||
          lines.some((other) => segmentsCross(segment, other)))
        ? null
        : found;
    };
    // The cheapest leader spot within `total`: short and straight out.
    const leaderSpot = (
      entry: Entry,
      taken: Rect[],
      lines: Segment[],
      total: number,
    ) => {
      let best: Placement | null = null;
      for (let k = 0; k < total; k++) {
        // Spots further out only cost more once a spot is found.
        if (
          best &&
          LEADER_DISTANCES[Math.floor(k / LEADER_TURNS.length)] >
            best.score + 24
        )
          break;
        const found = fit(entry, 100 + k, taken, lines);
        if (found && (!best || found.score < best.score)) best = found;
      }
      return best;
    };
    /**
     * Names the systems in this order. With `keep`, each system first
     * tries last frame's spot. The first `eager` of the rest take a spot
     * beside their system or out on a leader before anyone else is placed;
     * the others take every free spot beside a system first, and only then
     * go out on leaders, since a name beside its system needs no line.
     */
    const arrange = (order: Entry[], eager: number, keep: boolean) => {
      const taken = [...placed];
      const lines = [...segments];
      const spots = new Map<SystemObjects, Placement>();
      let spent = 0;
      let ranks = 0;
      const commit = (entry: Entry, found: Placement) => {
        spots.set(entry.item, found);
        taken.push(found.rect);
        if (found.segment) lines.push(found.segment);
        spent += found.cost;
        ranks += rank.get(entry.item)!;
      };
      const beside = (entry: Entry) => {
        for (let side = 0; side < 4; side++) {
          const found = fit(entry, side, taken, lines);
          if (found) {
            commit(entry, found);
            return true;
          }
        }
        return false;
      };
      const apart = (entry: Entry) => {
        const found = leaderSpot(entry, taken, lines, reachOf(entry));
        if (found) commit(entry, found);
      };
      let rest = order;
      if (keep) {
        rest = order.filter((entry) => {
          const spot = entry.item.spot;
          const found =
            spot >= 0 && (spot < 100 || spot - 100 < reachOf(entry))
              ? fit(entry, spot, taken, lines, true)
              : null;
          if (found) commit(entry, found);
          return !found;
        });
        // The order puts the head first, so the head of the rest is too.
        eager = rest.filter(head).length;
      }
      rest.slice(0, eager).forEach((entry) => beside(entry) || apart(entry));
      rest
        .slice(eager)
        .filter((entry) => !beside(entry))
        .forEach(apart);
      return { order, spots, spent, ranks };
    };
    // Largest systems first. The central systems are the crowded ones, and
    // the order decides who finds room: a system left without any goes
    // first (and is placed before anyone else) in the next arrangement. The
    // best of a few is kept: the most systems named, then the higher-ranked
    // ones, then the shortest leaders. Nothing here depends on last frame,
    // so the same view always gets the same names.
    type Arrangement = ReturnType<typeof arrange>;
    const better = (a: Arrangement, b: Arrangement) =>
      a.spots.size !== b.spots.size
        ? a.spots.size > b.spots.size
        : a.ranks !== b.ranks
          ? a.ranks < b.ranks
          : a.spent < b.spent;
    const search = () => {
      // An order already tried gives the same names again (nothing else
      // changes within a frame), so the search stops when it comes round.
      const key = (order: Entry[], eager: number) =>
        `${eager}:${order.map(({ item }) => item.system.id).join(",")}`;
      let current = arrange(nameable, heads, false);
      let best = current;
      const tried = new Set([key(nameable, heads)]);
      // Every system left without room in any round so far, in the order
      // they first were: each keeps its place near the front, so a later
      // round does not undo what an earlier one fixed.
      const bumped: Entry[] = [];
      for (let round = 0; round < ARRANGE_ROUNDS; round++) {
        const settled = current;
        const troubled = nameable.filter(
          (entry) =>
            !head(entry) &&
            !settled.spots.has(entry.item) &&
            !bumped.includes(entry),
        );
        if (!troubled.length) break;
        bumped.push(...troubled);
        const first = [...nameable.filter(head), ...bumped];
        const order = [
          ...first,
          ...nameable.filter((entry) => !first.includes(entry)),
        ];
        if (tried.has(key(order, first.length))) break;
        tried.add(key(order, first.length));
        current = arrange(order, first.length, false);
        if (better(current, best)) best = current;
      }
      // One more order: the crowded middle of the field first, where a
      // small system has the least room, and the open edges last.
      if (best.spots.size < nameable.length) {
        const fromMiddle = ({ disc }: Entry) =>
          Math.hypot(disc.x - width / 2, disc.y - height / 2);
        const middleFirst = [
          ...nameable.filter(head),
          ...nameable
            .filter((entry) => !head(entry))
            .sort((a, b) => fromMiddle(a) - fromMiddle(b)),
        ];
        if (!tried.has(key(middleFirst, heads))) {
          const central = arrange(middleFirst, heads, false);
          if (better(central, best)) best = central;
        }
      }
      return shorten(improve(best));
    };
    /**
     * A system still without room may find some when one name already
     * placed moves aside: each unnamed system tries each placed one in
     * turn (the smallest first) and keeps the first swap that names both.
     * Every other name stays where it is.
     */
    const fresh = (entry: Entry, taken: Rect[], lines: Segment[]) => {
      for (let side = 0; side < 4; side++) {
        const found = fit(entry, side, taken, lines);
        if (found) return found;
      }
      return leaderSpot(entry, taken, lines, reachOf(entry));
    };
    /** Every name and leader of `spots` but those of `skip`. */
    const others = (spots: Map<SystemObjects, Placement>, skip: Entry[]) => {
      const taken = [...placed];
      const lines = [...segments];
      spots.forEach((found, item) => {
        if (skip.some((entry) => entry.item === item)) return;
        taken.push(found.rect);
        if (found.segment) lines.push(found.segment);
      });
      return { taken, lines };
    };
    const improve = (arrangement: Arrangement): Arrangement => {
      const spots = new Map(arrangement.spots);
      for (const entry of nameable) {
        if (spots.has(entry.item)) continue;
        for (const other of [...nameable].reverse()) {
          if (!spots.has(other.item)) continue;
          const { taken, lines } = others(spots, [other]);
          const mine = fresh(entry, taken, lines);
          if (!mine) continue;
          taken.push(mine.rect);
          if (mine.segment) lines.push(mine.segment);
          const theirs = fresh(other, taken, lines);
          if (!theirs) continue;
          spots.set(entry.item, mine);
          spots.set(other.item, theirs);
          break;
        }
      }
      if (spots.size === arrangement.spots.size) return arrangement;
      return tally(arrangement.order, spots);
    };
    const tally = (order: Entry[], spots: Map<SystemObjects, Placement>) => {
      let spent = 0;
      let ranks = 0;
      spots.forEach((found, item) => {
        spent += found.cost;
        ranks += rank.get(item)!;
      });
      return { order, spots, spent, ranks };
    };
    /**
     * A long leader through the field is hard to follow. Each name out on
     * one (the longest first) looks again with every other name in place,
     * then again with each other name free to move as well, and takes the
     * pair of places whose leaders are shortest together. No name is lost,
     * so the same systems stay named.
     */
    const shorten = (arrangement: Arrangement): Arrangement => {
      const spots = new Map(arrangement.spots);
      const long = nameable
        .filter((entry) => (spots.get(entry.item)?.cost ?? 0) >= LONG_LEADER)
        .sort((a, b) => spots.get(b.item)!.cost - spots.get(a.item)!.cost);
      if (!long.length) return arrangement;
      for (const entry of long) {
        const mine = spots.get(entry.item)!;
        let best: { moves: [Entry, Placement][]; gain: number } | null = null;
        const alone = others(spots, [entry]);
        const moved = fresh(entry, alone.taken, alone.lines);
        if (moved && mine.cost - moved.cost > 8)
          best = { moves: [[entry, moved]], gain: mine.cost - moved.cost };
        for (const other of nameable) {
          const theirs = spots.get(other.item);
          if (other === entry || !theirs) continue;
          const { taken, lines } = others(spots, [entry, other]);
          const a = fresh(entry, taken, lines);
          if (!a) continue;
          taken.push(a.rect);
          if (a.segment) lines.push(a.segment);
          const b = fresh(other, taken, lines);
          if (!b) continue;
          const gain = mine.cost + theirs.cost - a.cost - b.cost;
          if (gain > (best?.gain ?? 8))
            best = {
              moves: [
                [entry, a],
                [other, b],
              ],
              gain,
            };
        }
        best?.moves.forEach(([moving, found]) => spots.set(moving.item, found));
      }
      return tally(arrangement.order, spots);
    };
    let result: Arrangement;
    // A fresh arrangement (the first, or for new records or a new field)
    // shows its names at once, as a view at rest does.
    const rearranged = !arranged;
    if (!arranged) {
      result = search();
      arranged = true;
      searchedPose = pose;
    } else {
      result = arrange(nameable, heads, true);
      if (atRest && searchedPose !== pose) {
        // At rest, the kept names first make room where they can (moving
        // one name each); a fresh arrangement replaces them only when it
        // names more systems still.
        searchedPose = pose;
        result = improve(result);
        const searched = search();
        if (searched.spots.size > result.spots.size) result = searched;
      }
    }
    const now = performance.now();
    for (const { item } of ranked) {
      const found = result.spots.get(item);
      if (!found) {
        item.spot = -1;
        item.waiting = 0;
        // Focus never vanishes: the focused label stays where it is.
        setHidden(item.label, item.label !== active);
        continue;
      }
      place(item.label, found.rect);
      // While the camera moves, a hidden name waits until its room has held
      // (its room stays kept for it meanwhile, and it draws no leader).
      if (
        !steady &&
        !rearranged &&
        !shown.has(item.label) &&
        item.label !== active
      ) {
        if (item.waiting === 0 || found.spot !== item.spot) {
          item.waiting = 1;
          item.waitingSince = now;
        } else item.waiting++;
        item.spot = found.spot;
        if (item.waiting < SHOW_FRAMES || now - item.waitingSince < SHOW_MS)
          continue;
      }
      item.waiting = 0;
      setHidden(item.label, false);
      item.spot = found.spot;
      if (found.segment)
        leaderList.push({ id: item.system.id, segment: crisp(found.segment) });
    }
  }

  /**
   * Close in, the selected planet's neighbours can leave its name no room:
   * the lower rail, off the field, says it instead, beside the ring's echo.
   */
  function setEcho(name: string) {
    if (name === echoed) return;
    echoed = name;
    telemetry.dataset.selectedEcho = String(Boolean(name));
    echo.replaceChildren();
    if (!name) return;
    const ring = document.createElement("i");
    ring.className = "galaxy-echo-ring is-selected";
    const strong = document.createElement("strong");
    strong.textContent = name;
    const small = document.createElement("small");
    small.textContent = "selected";
    echo.append(ring, strong, small);
  }

  /**
   * A 1px leader that runs between two rows of pixels is drawn across both
   * at half strength, too faint to hold its 3:1 on the field. Its ends sit
   * on pixel centres, and a leader within a pixel of level (or of plumb) is
   * drawn exactly level, so it stays one pixel wide at full strength.
   */
  function crisp(segment: Segment): Segment {
    const ratio = renderer.getPixelRatio();
    const snap = (value: number) => (Math.floor(value * ratio) + 0.5) / ratio;
    const x1 = snap(segment.x1);
    const y1 = snap(segment.y1);
    let x2 = snap(segment.x2);
    let y2 = snap(segment.y2);
    if (Math.abs(y2 - y1) * ratio <= 1.01) y2 = y1;
    if (Math.abs(x2 - x1) * ratio <= 1.01) x2 = x1;
    return { x1, y1, x2, y2 };
  }

  /** Writes this frame's leaders, in screen space, beneath every planet. */
  function drawLeaders() {
    const positions = leaderGeometry.getAttribute(
      "position",
    ) as THREE.BufferAttribute;
    const count = Math.min(MAX_LEADERS, leaderList.length);
    for (let index = 0; index < count; index++) {
      const { x1, y1, x2, y2 } = leaderList[index].segment;
      const length = Math.hypot(x2 - x1, y2 - y1) || 1;
      // A level or plumb leader is one crisp pixel; a slanted one is a
      // little wider, so its strongest pixel keeps the line's ink.
      const half = x1 === x2 || y1 === y2 ? 0.5 : LEADER_SLANT / 2;
      const nx = (-(y2 - y1) / length) * half;
      const ny = ((x2 - x1) / length) * half;
      [
        [x1 + nx, y1 + ny],
        [x1 - nx, y1 - ny],
        [x2 + nx, y2 + ny],
        [x2 - nx, y2 - ny],
      ].forEach(([x, y], corner) => {
        leaderPoint
          .set((x / width) * 2 - 1, -(y / height) * 2 + 1, 0)
          .unproject(camera);
        positions.setXYZ(
          index * 4 + corner,
          leaderPoint.x,
          leaderPoint.y,
          leaderPoint.z,
        );
      });
    }
    positions.needsUpdate = true;
    leaderGeometry.setDrawRange(0, count * 6);
  }

  /**
   * Close in, one system fills the view: the stage rail, off the field,
   * says which system the camera is inside (its name on the field may be
   * far off at the edge, or have no room at all).
   */
  function updatePlace(discs: Disc[]) {
    const half = Math.min(width, height) / 2;
    const fromMiddle = (disc: Disc) =>
      Math.hypot(disc.x - width / 2, disc.y - height / 2);
    // The camera is inside a system when the system fills the view and
    // what is drawn of it holds the middle of the field (a neighbour's wide
    // circle reaching across the middle does not count).
    const holding = discs
      .filter(
        (disc) =>
          disc.r >= half &&
          disc.cover.some(
            (circle) =>
              Math.hypot(circle.x - width / 2, circle.y - height / 2) <
              circle.r,
          ),
      )
      .sort((a, b) => fromMiddle(a) - fromMiddle(b));
    const selected = planetById.get(data.selected);
    const chosen =
      (cameraMode === "focus" &&
        holding.find((disc) => disc.id === selected?.domainId)) ||
      holding[0];
    const id = chosen?.id ?? "";
    if (id === placeId) return;
    placeId = id;
    telemetry.dataset.cameraPlace = id;
    placeReadout.replaceChildren();
    if (!chosen) return;
    const item = systemObjects[chosen.index];
    // A new place swaps in (one opacity fade, in CSS) rather than morphing.
    const words = document.createElement("span");
    words.className = "galaxy-place-words";
    const swatch = document.createElement("i");
    swatch.style.setProperty("--system-color", item.system.color);
    words.dataset.resolved = String(item.resolved);
    const text = document.createElement("span");
    if (item.resolved) {
      const lead = document.createElement("span");
      lead.className = "galaxy-place-long";
      lead.textContent = "the ";
      const tail = document.createElement("span");
      tail.className = "galaxy-place-long";
      tail.textContent = " system";
      text.append("Inside ", lead, item.system.shortLabel, tail);
    } else text.append("Among unresolved records");
    words.append(swatch, text);
    placeReadout.append(words);
  }

  function render(now: number) {
    frame = 0;
    if (disposed || lost || !visible || document.hidden) return;
    const delta = Math.min(0.05, (now - previous) / 1000);
    previous = now;
    if (transition) {
      const progress = Math.min(
        1,
        (now - transition.start) / transition.duration,
      );
      const ease = transition.ease(progress);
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
    camera.updateMatrixWorld();
    if (ringLock && now - ringLock.start >= tokenMs("--motion-disclose", 200))
      ringLock = null;
    const { discs, ring, inView, bounds } = project();
    if (linkDraw) {
      const progress = Math.min(
        1,
        (now - linkDraw.start) / tokenMs("--motion-disclose", 200),
      );
      const share = linkDraw.ease(progress);
      crosslinks.children.forEach((object) => {
        const line = object as THREE.Line;
        const points = line.geometry.getAttribute("position").count;
        line.geometry.setDrawRange(0, Math.max(2, Math.ceil(points * share)));
      });
      if (progress === 1) linkDraw = null;
    }
    // Another frame follows only while something still moves: a flight, the
    // orbit, the controls' glide, the ring locking on or the arcs drawing in.
    const moving = Boolean(
      transition || controls.autoRotate || changed || ringLock || linkDraw,
    );
    pose = `${width}x${height}|${camera.position
      .toArray()
      .map((n) => n.toFixed(3))
      .join(",")}|${controls.target
      .toArray()
      .map((n) => n.toFixed(3))
      .join(",")}`;
    lastProjection = { discs, ring };
    // When nothing moves on and no pointer holds the field, this frame shows
    // the view the camera comes to rest on: its names are arranged afresh
    // here, in the frame that draws that view, never in a frame of their own.
    updateLabels(discs, ring, !moving && activePointers.size === 0, !moving);
    drawLeaders();
    updatePlace(discs);
    renderer.render(scene, camera);
    telemetry.dataset.renderCount = String(++renderCount);
    telemetry.dataset.cameraPosition = camera.position
      .toArray()
      .map((n) => n.toFixed(3))
      .join(",");
    telemetry.dataset.planetsInView = String(inView);
    // The test hooks that describe the whole field (its bounds, leaders and
    // system circles) are written in each frame that leaves the camera at
    // rest, and in every frame while the planet probe is on: a reader of a
    // still scene always finds them current, and a moving one costs nothing.
    if (!moving || telemetry.dataset.probePoints !== undefined) {
      telemetry.dataset.planetBounds = JSON.stringify(inView ? bounds : null);
      telemetry.dataset.leaders = JSON.stringify(
        leaderList.map(({ id, segment }) => ({
          id,
          x1: Math.round(segment.x1 * 10) / 10,
          y1: Math.round(segment.y1 * 10) / 10,
          x2: Math.round(segment.x2 * 10) / 10,
          y2: Math.round(segment.y2 * 10) / 10,
        })),
      );
      // Each system's projected circles: the few tight circles that hold
      // what is drawn of it (several for a system seen at a slant), which
      // every name keeps clear of.
      telemetry.dataset.systemDiscs = JSON.stringify(
        discs.flatMap((disc) =>
          disc.cover.map((circle) => ({
            id: disc.id,
            x: Math.round(circle.x * 10) / 10,
            y: Math.round(circle.y * 10) / 10,
            r: Math.round(circle.r * 10 + 0.5) / 10,
          })),
        ),
      );
    }
    if (ring) {
      telemetry.dataset.selectedX = ring.x.toFixed(2);
      telemetry.dataset.selectedY = ring.y.toFixed(2);
      telemetry.dataset.selectedRing = JSON.stringify({
        x: Math.round(ring.x * 10) / 10,
        y: Math.round(ring.y * 10) / 10,
        r: ring.r,
        area: Math.round(ring.area),
      });
    } else {
      delete telemetry.dataset.selectedX;
      delete telemetry.dataset.selectedY;
      delete telemetry.dataset.selectedRing;
    }
    // A test hook: the drawn planet circles, written only when asked for.
    if (telemetry.dataset.probePoints !== undefined)
      telemetry.dataset.planetPoints = JSON.stringify(
        visiblePlanets.flatMap((_, index) =>
          inFront[index]
            ? [
                [
                  Math.round(screenX[index] * 10) / 10,
                  Math.round(screenY[index] * 10) / 10,
                  Math.round(screenR[index] * 10) / 10,
                ],
              ]
            : [],
        ),
      );
    if (!ready) {
      ready = true;
      options.onReady();
    }
    if (moving) requestRender();
  }

  /** The names' leaders as drawn, to tell whether placing them again changed any. */
  const leaderKey = () =>
    leaderList
      .map(
        ({ id, segment }) =>
          `${id}:${segment.x1},${segment.y1},${segment.x2},${segment.y2}`,
      )
      .join("|");

  /**
   * A drag can end with the camera already still: reduced motion has no
   * glide, and a pointer held still lets the glide end first. No frame is
   * left to draw, and none is added for the names: they stay where the
   * drag's last frame placed them (each clear of every planet, name and
   * leader), and that arrangement stands for this view. A drag that ends
   * mid-glide is placed afresh in the glide's last frame, which draws the
   * view the camera comes to rest on.
   */
  function dragEnded() {
    if (!frame) searchedPose = pose;
  }
  /** The names placed again for the view as drawn, without drawing a frame. */
  function relabel() {
    // A frame on its way places them itself.
    if (
      frame ||
      disposed ||
      lost ||
      !visible ||
      document.hidden ||
      !arranged ||
      !lastProjection
    )
      return;
    const before = leaderKey();
    updateLabels(
      lastProjection.discs,
      lastProjection.ring,
      activePointers.size === 0,
      true,
    );
    if (leaderKey() !== before) requestRender();
  }

  function update(next: SceneData) {
    // The same records, selection and filter again (the component hands
    // the scene its first data, then the same data once more on mount):
    // there is nothing to redo, and no frame to draw.
    if (
      populated &&
      next.items === data.items &&
      next.selected === data.selected &&
      next.domain === data.domain
    )
      return;
    populated = true;
    const previousDomain = data.domain;
    const previousSelected = data.selected;
    // New records (or a new filter) change every name and count: the names
    // are arranged afresh. A new selection keeps them where they are.
    const records = next.items.map((item) => item.id).join(",");
    if (records !== recordsKey || next.domain !== data.domain) {
      recordsKey = records;
      arranged = false;
    }
    if (next.selected !== data.selected) selectedSpot = -1;
    data = next;
    visiblePlanetIds = new Set(data.items.map((item) => item.id));
    linkedPlanets = layout.planets.filter(
      (planet) => visiblePlanetIds.has(planet.id) && !planet.reportOnly,
    );
    reportPlanets = layout.planets.filter(
      (planet) => visiblePlanetIds.has(planet.id) && planet.reportOnly,
    );
    visiblePlanets = [...linkedPlanets, ...reportPlanets];
    planetSystem = visiblePlanets.map(
      (planet) => systemIndex.get(planet.domainId) ?? -1,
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
    // The drawn copies are sorted again from these in the next frame.
    sortStale = true;
    populate(reportRings, reportPlanets, true);
    sunCount = 0;
    systemObjects.forEach((item) => {
      item.count = data.items.filter(
        (record) => record.classification.primaryDomain === item.system.id,
      ).length;
      item.group.visible = item.count > 0;
      if (item.resolved && item.count > 0) sunCount++;
      if (item.glow)
        item.glow.material.opacity =
          data.domain === item.system.id ? 0.85 : 0.5;
      // On a narrow field the name stands alone (the index under the field
      // gives every count); the label's accessible name always has it.
      const count = document.createElement("span");
      count.className = "galaxy-label-count";
      // On the field a filtered count is short ("14 in view"); its
      // accessible name says "14 primary in view" in full.
      count.textContent = filtered()
        ? ` · ${item.count} in view`
        : item.resolved
          ? ` · ${item.count} primary`
          : ` · ${plural(item.count, "record", "records")}`;
      item.text.replaceChildren(
        item.resolved ? item.system.shortLabel : "Unresolved",
        count,
      );
      const pressed = data.domain === item.system.id;
      const scope = item.resolved
        ? `every record assigned to ${item.system.label}`
        : "the records with no resolved capability";
      item.label.setAttribute(
        "aria-label",
        pressed
          ? `${labelText(item)}. Showing ${scope}; press to show every system`
          : `${labelText(item)}. Show ${scope}`,
      );
      item.label.setAttribute("aria-pressed", String(pressed));
    });
    const selected = planetById.get(data.selected);
    const selectedRecord = data.items.find((item) => item.id === data.selected);
    selectedLabel.textContent = selectedRecord?.name || "";
    measureLabels();
    crosslinks.children.forEach((object) => {
      const line = object as THREE.Line;
      line.geometry.dispose();
      (line.material as THREE.Material).dispose();
    });
    crosslinks.clear();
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
    // A selection made after the scene arrived locks its ring on and draws
    // its arcs out from the planet; the first selection is drawn at rest.
    if (ready && data.selected !== previousSelected && !motion.matches) {
      const ease = standardEase();
      ringLock = { start: performance.now(), ease };
      linkDraw = crosslinks.children.length
        ? { start: performance.now(), ease }
        : null;
      if (linkDraw)
        crosslinks.children.forEach((object) =>
          (object as THREE.Line).geometry.setDrawRange(0, 2),
        );
    } else if (data.selected !== previousSelected) {
      ringLock = null;
      linkDraw = null;
    }
    if (previousDomain !== data.domain) reset();
    else if (!selected || !visiblePlanetIds.has(selected.id)) {
      if (cameraMode === "focus") reset();
    }
    telemetry.dataset.count = String(visiblePlanets.length);
    telemetry.dataset.reportCount = String(reportPlanets.length);
    telemetry.dataset.suns = String(sunCount);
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
      // rotatedByPointer is not reset here: OrbitControls listened first and
      // may already have started a turn for this very press.
    } else wasGesture = true;
    activePointers.add(event.pointerId);
    dragging = true;
    // One finger scrolls the page or taps a planet: neither is a camera
    // gesture, so a running flight or orbit carries on.
    if (event.pointerType === "touch" && activePointers.size === 1) return;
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
    const turned = rotatedByPointer;
    if (!dragging) {
      pickPointer = null;
      rotatedByPointer = false;
      if (turned) dragEnded();
    }
    if (
      !mayPick ||
      Math.hypot(
        event.clientX - pointerStart.x,
        event.clientY - pointerStart.y,
      ) > 5
    ) {
      // Only a drag that could turn the camera leaves it in orbit: a
      // one-finger swipe (the page's) or a right click does not.
      if (turned) {
        cameraMode = "orbit";
        telemetry.dataset.camera = "orbit";
      }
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
    if (!dragging) {
      pickPointer = null;
      if (rotatedByPointer) {
        cameraMode = "orbit";
        telemetry.dataset.camera = "orbit";
        dragEnded();
      }
      rotatedByPointer = false;
    }
  }
  function controlsStart() {
    rotatedByPointer = true;
    stopOrbit();
  }
  function resize() {
    const previousWidth = width;
    const previousHeight = height;
    width = Math.max(1, host.clientWidth);
    height = Math.max(1, host.clientHeight);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    if (cameraMode === "overview") {
      const pose = overviewPose();
      camera.position.copy(pose.position);
      controls.target.copy(pose.target);
      transition = null;
    }
    controls.update();
    measureLabels();
    // A new size of field gets a fresh arrangement of names.
    if (width !== previousWidth || height !== previousHeight) arranged = false;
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
      ringLock = null;
      if (linkDraw) {
        linkDraw = null;
        crosslinks.children.forEach((object) =>
          (object as THREE.Line).geometry.setDrawRange(0, Infinity),
        );
      }
      if (transition) {
        camera.position.copy(transition.cameraTo);
        controls.target.copy(transition.targetTo);
        transition = null;
      }
    }
    syncOrbit();
    requestRender();
  }
  function labelsFocusIn() {
    held = true;
    syncOrbit();
  }
  function labelsFocusOut(event: FocusEvent) {
    if (labels.contains(event.relatedTarget as Node | null)) return;
    held = false;
    syncOrbit();
    // A held orbit carries on; otherwise the name that held focus (kept in
    // place while it did) is placed again like any other.
    if (controls.autoRotate) requestRender();
    else relabel();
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
  controls.addEventListener("start", controlsStart);
  canvas.addEventListener("pointerdown", pointerDown);
  canvas.addEventListener("pointermove", pointerMove);
  canvas.addEventListener("pointerup", pointerUp);
  canvas.addEventListener("pointerleave", pointerLeave);
  canvas.addEventListener("pointercancel", pointerCancel);
  canvas.addEventListener("webglcontextlost", contextLost);
  canvas.addEventListener("webglcontextrestored", contextRestored);
  labels.addEventListener("focusin", labelsFocusIn);
  labels.addEventListener("focusout", labelsFocusOut);
  document.addEventListener("visibilitychange", visibility);
  motion.addEventListener("change", motionChange);
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(host);
  // Asking for the planet circles (a test hook) draws a frame that writes them.
  const probeObserver = new MutationObserver(requestRender);
  probeObserver.observe(telemetry, {
    attributes: true,
    attributeFilter: ["data-probe-points"],
  });
  // Label widths change once the web font arrives (if it was not here yet).
  document.fonts?.ready.then(() => {
    if (disposed) return;
    if (measureLabels()) {
      arranged = false;
      requestRender();
    }
  });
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
      const { position, target } = heading();
      const offset = position.sub(target);
      const distance = THREE.MathUtils.clamp(
        offset.length() * factor,
        controls.minDistance,
        controls.maxDistance,
      );
      moveTo(
        target.clone().add(offset.normalize().multiplyScalar(distance)),
        target,
        "orbit",
        tokenMs("--motion-continuity", 340),
      );
    },
    rotate(horizontal, vertical) {
      stopOrbit();
      const { position, target } = heading();
      const spherical = new THREE.Spherical().setFromVector3(
        position.sub(target),
      );
      spherical.theta += horizontal;
      spherical.phi = THREE.MathUtils.clamp(
        spherical.phi + vertical,
        controls.minPolarAngle,
        controls.maxPolarAngle,
      );
      moveTo(
        target.clone().add(new THREE.Vector3().setFromSpherical(spherical)),
        target,
        "orbit",
        tokenMs("--motion-continuity", 340),
      );
    },
    setOrbit(enabled) {
      orbitRequested = enabled && !motion.matches;
      syncOrbit();
      transition = null;
      if (orbitRequested) cameraMode = "orbit";
      telemetry.dataset.camera = cameraMode;
      telemetry.dataset.autoOrbit = String(orbitRequested);
      options.onOrbitChange(orbitRequested);
      requestRender();
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      controls.removeEventListener("change", requestRender);
      controls.removeEventListener("start", controlsStart);
      controls.dispose();
      resizeObserver.disconnect();
      probeObserver.disconnect();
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
      labels.removeEventListener("focusin", labelsFocusIn);
      labels.removeEventListener("focusout", labelsFocusOut);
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

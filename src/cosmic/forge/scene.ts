// The forge's three.js world (SPEC §2.5, D-30). It runs only inside the
// forge worker (worker.ts): the main thread never imports three for the
// forge, so building, compiling and rendering this scene can never be a
// main-thread long task (SPEC §8 U2, acceptance 7).
//
// Adapted from LIN0304/ray-blog app/cosmic-scale/fx3d/{scene3d,forgeCore,
// atomRig}.ts @42a3fb2 (same owner), cut down to two subjects:
//   - a particle nebula: a hash-seeded two-arm disc and a thin haze shell,
//     counter-rotating on the flow clock;
//   - the evidence atom: an icosahedral nucleus, ONE ORBITAL RING PER SCORE
//     DATASET FILE and ONE ELECTRON PER SOURCE REPORT. Both counts are passed
//     in by the page from the real data; electrons are spread evenly round
//     their rings by index, and nothing else in the scene stands for data.
//
// No Math.random (hash01); no allocation per frame (electron positions live
// in a preallocated buffer).

import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  EdgesGeometry,
  Group,
  IcosahedronGeometry,
  LineBasicMaterial,
  LineLoop,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Points,
  PointsMaterial,
  Scene,
} from "three";
import { BACKDROP_GLYPH } from "../../lib/inks";
import { hash01 } from "../pixelGrammar";
import {
  ATOM_RADIUS,
  ELECTRONS_MAX,
  RINGS_MAX,
  WORLD_STEPS,
  drawnAtom,
} from "./shared";
import type { AtomCounts, ForgeView } from "./shared";

const NEBULA = 2400;
const NEBULA_COMPACT = 1200;
const HAZE = 520;
const GHOSTS = 3;
const FOV = 38;
/** The camera distance the point sizes below were tuned at. */
const TUNED_DISTANCE = 13.5;

/** Ring radius for ring i of n, in world units (always < ATOM_RADIUS). */
export const ringRadius = (i: number, n: number) =>
  2.1 + (1.9 * (i + 1)) / (n + 1);

export type ForgeScene = {
  scene: Scene;
  camera: PerspectiveCamera;
  /** Sizes the camera and the points to a cell grid and an atom placement. */
  view(view: ForgeView): void;
  /** Poses the world for a flow step and a page progress (both pure inputs). */
  pose(step: number, progress: number): void;
  dispose(): void;
};

export function buildForgeScene(atom: AtomCounts): ForgeScene {
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(item: T): T => {
    disposables.push(item);
    return item;
  };
  const { rings, electrons } = drawnAtom(atom);
  const [HOT_HEX, GOLD_HEX, FLARE_HEX, EMBER_HEX] = BACKDROP_GLYPH;

  const scene = new Scene();
  const camera = new PerspectiveCamera(FOV, 1, 0.1, 120);
  const world = new Group();
  scene.add(world);

  // Nebula: two hash-seeded arms in a tilted disc plus a sparse haze shell.
  const nebulaGeo = track(new BufferGeometry());
  const nebulaPos = new Float32Array(NEBULA * 3);
  const nebulaCol = new Float32Array(NEBULA * 3);
  const tone = [EMBER_HEX, FLARE_HEX, GOLD_HEX, HOT_HEX].map(
    (hex) => new Color(hex),
  );
  for (let i = 0; i < NEBULA; i += 1) {
    const n = i + 1;
    const shell = i % 5 === 0;
    let x: number;
    let y: number;
    let z: number;
    if (shell) {
      const u = hash01(n * 1.37) * 2 - 1;
      const t = hash01(n * 2.91) * Math.PI * 2;
      const r = 6.5 + hash01(n * 4.13) * 3.5;
      const s = Math.sqrt(1 - u * u);
      x = r * s * Math.cos(t);
      y = r * u * 0.55;
      z = r * s * Math.sin(t);
    } else {
      const arm = i % 2;
      // The arms start outside the outermost ring, so the atom's rings and
      // electrons read clear of the nebula's glyphs.
      const d = ATOM_RADIUS + 0.7 + Math.pow(hash01(n * 3.17), 0.7) * 5.2;
      const theta = arm * Math.PI + d * 0.62 + (hash01(n * 5.03) - 0.5) * 0.9;
      const spread = 0.35 + d * 0.06;
      x = Math.cos(theta) * d + (hash01(n * 7.7) - 0.5) * spread;
      z = Math.sin(theta) * d + (hash01(n * 8.3) - 0.5) * spread;
      y = (hash01(n * 9.1) - 0.5) * (0.5 + d * 0.05);
    }
    nebulaPos[i * 3] = x;
    nebulaPos[i * 3 + 1] = y;
    nebulaPos[i * 3 + 2] = z;
    const heat = hash01(n * 6.6);
    const c = tone[heat < 0.5 ? 0 : heat < 0.78 ? 1 : heat < 0.94 ? 2 : 3];
    const k = shell ? 0.07 : 0.1 + hash01(n * 2.2) * 0.18;
    nebulaCol[i * 3] = c.r * k;
    nebulaCol[i * 3 + 1] = c.g * k;
    nebulaCol[i * 3 + 2] = c.b * k;
  }
  nebulaGeo.setAttribute("position", new BufferAttribute(nebulaPos, 3));
  nebulaGeo.setAttribute("color", new BufferAttribute(nebulaCol, 3));
  const points = () =>
    track(
      new PointsMaterial({
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        sizeAttenuation: true,
      }),
    );
  const nebulaMat = points();
  const nebula = new Points(nebulaGeo, nebulaMat);
  nebula.rotation.x = 0.32;
  world.add(nebula);
  // Haze: the same disc as a few hundred wide, faint sprites, so the cells
  // between the bright points read as the low end of the ramp (. : -)
  // instead of empty, as the reference's volume does.
  const hazeGeo = track(new BufferGeometry());
  const hazePos = new Float32Array(HAZE * 3);
  const hazeCol = new Float32Array(HAZE * 3);
  for (let i = 0; i < HAZE; i += 1) {
    const n = i + 7001;
    const d = ATOM_RADIUS + 0.3 + Math.pow(hash01(n * 3.17), 0.8) * 5.4;
    const theta = (i % 2) * Math.PI + d * 0.62 + (hash01(n * 5.03) - 0.5) * 1.8;
    hazePos[i * 3] = Math.cos(theta) * d;
    hazePos[i * 3 + 1] = (hash01(n * 9.1) - 0.5) * 1.6;
    hazePos[i * 3 + 2] = Math.sin(theta) * d;
    const c = tone[hash01(n * 6.6) < 0.7 ? 0 : 1];
    const k = 0.016 + hash01(n * 2.2) * 0.022;
    hazeCol[i * 3] = c.r * k;
    hazeCol[i * 3 + 1] = c.g * k;
    hazeCol[i * 3 + 2] = c.b * k;
  }
  hazeGeo.setAttribute("position", new BufferAttribute(hazePos, 3));
  hazeGeo.setAttribute("color", new BufferAttribute(hazeCol, 3));
  const hazeMat = points();
  const haze = new Points(hazeGeo, hazeMat);
  nebula.add(haze);

  // The atom.
  const atomGroup = new Group();
  atomGroup.rotation.set(0.42, 0, -0.18);
  world.add(atomGroup);
  const nucleus = new Mesh(
    track(new IcosahedronGeometry(1.05, 1)),
    track(
      new MeshBasicMaterial({
        color: new Color(FLARE_HEX).multiplyScalar(0.2),
      }),
    ),
  );
  atomGroup.add(nucleus);
  const edges = new LineSegments(
    track(new EdgesGeometry(track(new IcosahedronGeometry(1.08, 1)))),
    track(
      new LineBasicMaterial({
        color: new Color(GOLD_HEX).multiplyScalar(0.9),
        transparent: true,
        blending: AdditiveBlending,
      }),
    ),
  );
  atomGroup.add(edges);
  // Each ring is a circle in its own tilted plane; the plane's basis is kept
  // so electrons are placed on it without a matrix per frame.
  const ringU = new Float32Array(RINGS_MAX * 3);
  const ringV = new Float32Array(RINGS_MAX * 3);
  const ringMat = track(
    new LineBasicMaterial({
      color: new Color(GOLD_HEX).multiplyScalar(0.85),
      transparent: true,
      blending: AdditiveBlending,
    }),
  );
  for (let i = 0; i < rings; i += 1) {
    const tilt = (hash01((i + 1) * 4.7) - 0.5) * 2.2;
    const spin = hash01((i + 1) * 8.9) * Math.PI;
    const ux = Math.cos(spin);
    const uz = Math.sin(spin);
    const vx = -uz * Math.sin(tilt);
    const vy = Math.cos(tilt);
    const vz = ux * Math.sin(tilt);
    ringU[i * 3] = ux;
    ringU[i * 3 + 2] = uz;
    ringV[i * 3] = vx;
    ringV[i * 3 + 1] = vy;
    ringV[i * 3 + 2] = vz;
    const r = ringRadius(i, rings);
    const steps = 160;
    const pts = new Float32Array(steps * 3);
    for (let k = 0; k < steps; k += 1) {
      const t = (k / steps) * Math.PI * 2;
      const c = Math.cos(t) * r;
      const s = Math.sin(t) * r;
      pts[k * 3] = ux * c + vx * s;
      pts[k * 3 + 1] = vy * s;
      pts[k * 3 + 2] = uz * c + vz * s;
    }
    const geo = track(new BufferGeometry());
    geo.setAttribute("position", new BufferAttribute(pts, 3));
    atomGroup.add(new LineLoop(geo, ringMat));
  }
  // Electrons: one point per source report, plus cooling ghosts behind it.
  const electronGeo = track(new BufferGeometry());
  const electronPos = new Float32Array(Math.max(1, ELECTRONS_MAX * GHOSTS) * 3);
  const electronCol = new Float32Array(electronPos.length);
  const ghostTone = [
    new Color(HOT_HEX),
    new Color(GOLD_HEX),
    new Color(FLARE_HEX),
  ];
  for (let j = 0; j < electrons; j += 1)
    for (let g = 0; g < GHOSTS; g += 1) {
      const c = ghostTone[g];
      const k = 1 - g * 0.3;
      const o = (j * GHOSTS + g) * 3;
      electronCol[o] = c.r * k;
      electronCol[o + 1] = c.g * k;
      electronCol[o + 2] = c.b * k;
    }
  const electronAttr = new BufferAttribute(electronPos, 3);
  electronGeo.setAttribute("position", electronAttr);
  electronGeo.setAttribute("color", new BufferAttribute(electronCol, 3));
  electronGeo.setDrawRange(0, electrons * GHOSTS);
  const electronMat = points();
  const electronPoints = new Points(electronGeo, electronMat);
  electronPoints.frustumCulled = false;
  atomGroup.add(electronPoints);

  let distance = TUNED_DISTANCE;

  const placeElectrons = (flow: number) => {
    for (let j = 0; j < electrons; j += 1) {
      const ring = j % rings;
      const onRing = Math.ceil((electrons - ring) / rings);
      const slot = Math.floor(j / rings);
      const r = ringRadius(ring, rings);
      const speed = 0.55 / (0.6 + ring * 0.22);
      const o = ring * 3;
      for (let g = 0; g < GHOSTS; g += 1) {
        const t = (slot / onRing) * Math.PI * 2 + flow * speed - g * 0.09;
        const c = Math.cos(t) * r;
        const s = Math.sin(t) * r;
        const p = (j * GHOSTS + g) * 3;
        electronPos[p] = ringU[o] * c + ringV[o] * s;
        electronPos[p + 1] = ringV[o + 1] * s;
        electronPos[p + 2] = ringU[o + 2] * c + ringV[o + 2] * s;
      }
    }
    electronAttr.needsUpdate = true;
  };

  return {
    scene,
    camera,
    view({ cols, rows, compact, centerY, atomRows }) {
      nebulaGeo.setDrawRange(0, compact ? NEBULA_COMPACT : NEBULA);
      camera.aspect = (cols * 8) / Math.max(1, rows * 14);
      // Far enough that the outermost ring spans `atomRows` cell rows: the
      // focal length in rows over the wanted radius in rows.
      const focalRows = rows / 2 / Math.tan(((FOV / 2) * Math.PI) / 180);
      distance = (focalRows * ATOM_RADIUS) / Math.max(4, atomRows);
      // The atom sits at `centerY` of the band (0 top, 1 bottom): on phones
      // that is the open strip under the copy. A view offset shifts the
      // image without tilting the camera.
      const shift = Math.round(rows * (0.5 - centerY));
      camera.setViewOffset(cols, rows, 0, shift, cols, rows);
      camera.updateProjectionMatrix();
      // Point sizes follow the target's rows and the camera distance, so a
      // phone band and a desktop band show the same matter at their own
      // cell counts.
      const k = rows * (distance / TUNED_DISTANCE);
      // The nebula's grain follows the atom's size (a desktop atom spans
      // ~0.43 of the rows), so a phone's smaller atom keeps the same matter
      // around it instead of a coarser one; electrons keep their size.
      const grain = k * Math.min(1, atomRows / (0.43 * rows));
      nebulaMat.size = 1.1 * grain;
      hazeMat.size = 4.6 * grain;
      electronMat.size = 1.6 * k;
      // A phone's strip is a few dozen cells: the nebula is dimmed and its
      // haze dropped there, so the atom (its rings and electrons, the real
      // counts) reads first.
      nebulaMat.opacity = compact ? 0.55 : 0.9;
      haze.visible = !compact;
    },
    pose(step, progress) {
      const flow = step / WORLD_STEPS;
      // The dial: scroll turns the world absolutely (reversible); the flow
      // adds the idle drift and the surge.
      const orbit = 0.6 + progress * 1.4 + flow * 0.07;
      camera.position.set(
        Math.sin(orbit) * distance,
        (2.6 + Math.sin(flow * 0.11) * 0.6) * (distance / TUNED_DISTANCE),
        Math.cos(orbit) * distance,
      );
      camera.lookAt(0, 0, 0);
      nebula.rotation.y = -flow * 0.05;
      atomGroup.rotation.y = flow * 0.22;
      placeElectrons(flow);
    },
    dispose() {
      for (const item of disposables) {
        try {
          item.dispose();
        } catch {
          /* disposal never throws during teardown */
        }
      }
      disposables.length = 0;
    },
  };
}

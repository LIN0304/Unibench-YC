// The forge worker (SPEC §2.5, D-30; SPEC §8 U2, acceptance 7). It owns the
// forge's one WebGL context, on an OffscreenCanvas that is never shown, and
// does every GL step there: the context, the renderer, the shader compile
// and link, each world render and its readback. Built on the main thread
// these steps measured 21-80ms each under a software GL (SwiftShader) on a
// busy machine, and three's link check and context setup cannot be cut
// into smaller tasks; here they cost the page's main thread nothing.
//
// The world renders into a target with exactly one texel per 8×14 CSS-px
// character cell (a 690×600 band is ~86×42 texels), and those few thousand
// texels are read back (~14 kB) and posted to the main thread, which draws
// them as glyphs on the band's one visible 2D canvas (runtime.ts). The
// reference ran this pass as a full-screen ASCII shader and composited the
// GL canvas; copying a full-size GL frame to the page cost ~200ms a frame
// under SwiftShader, while a cell-sized readback is cheap anywhere.
//
// The worker renders only when asked (one request in flight at a time), so
// it is idle whenever the backdrop is at rest, hidden or off screen.

import { NearestFilter, WebGLRenderTarget, WebGLRenderer } from "three";
import { buildForgeScene } from "./scene";
import type { ForgeScene } from "./scene";
import type { ForgeView, FromWorker, ToWorker } from "./shared";

type WorkerScope = {
  postMessage(message: FromWorker, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent<ToWorker>) => void) | null;
  close(): void;
};
const scope = self as unknown as WorkerScope;

let renderer: WebGLRenderer | null = null;
let world: ForgeScene | null = null;
let target: WebGLRenderTarget | null = null;
let shown = "";

function init(atom: Parameters<typeof buildForgeScene>[0]) {
  const started = performance.now();
  if (typeof OffscreenCanvas === "undefined") {
    scope.postMessage({ type: "fail", reason: "no OffscreenCanvas" });
    return;
  }
  const canvas = new OffscreenCanvas(1, 1);
  const attributes: WebGLContextAttributes = {
    alpha: false,
    antialias: false,
    depth: true,
    premultipliedAlpha: false,
    preserveDrawingBuffer: false,
    powerPreference: "low-power",
  };
  let context: WebGL2RenderingContext | null = null;
  try {
    context = canvas.getContext(
      "webgl2",
      attributes,
    ) as WebGL2RenderingContext | null;
  } catch {
    context = null;
  }
  if (!context) {
    scope.postMessage({ type: "fail", reason: "no WebGL 2" });
    return;
  }
  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    scope.postMessage({ type: "lost" });
  });
  try {
    renderer = new WebGLRenderer({ canvas, context, ...attributes });
  } catch {
    scope.postMessage({ type: "fail", reason: "renderer" });
    return;
  }
  renderer.setClearColor(0x000000, 1);
  // The GL canvas stays 1×1: the world draws into the cell target. three
  // sizes attenuated points by this 1px height (scale 0.5), which the point
  // sizes in scene.ts are tuned for.
  renderer.setPixelRatio(1);
  renderer.setSize(1, 1, false);
  world = buildForgeScene(atom);
  target = new WebGLRenderTarget(1, 1, {
    minFilter: NearestFilter,
    magFilter: NearestFilter,
    depthBuffer: true,
  });
  // Compile and link every program now, and draw once, so the first frame
  // the page asks for is a plain render.
  renderer.compile(world.scene, world.camera);
  renderer.setRenderTarget(target);
  renderer.render(world.scene, world.camera);
  renderer.setRenderTarget(null);
  scope.postMessage({
    type: "ready",
    contexts: 1,
    buildMs: Math.round(performance.now() - started),
  });
}

function render(
  id: number,
  step: number,
  progress: number,
  view: ForgeView,
  buffer: ArrayBuffer | null,
) {
  if (!renderer || !world || !target) return;
  const started = performance.now();
  const key = `${view.cols} ${view.rows} ${view.compact} ${view.centerY} ${view.atomRows}`;
  if (key !== shown) {
    target.setSize(view.cols, view.rows);
    world.view(view);
    shown = key;
  }
  world.pose(step, progress);
  renderer.setRenderTarget(target);
  renderer.render(world.scene, world.camera);
  const bytes = view.cols * view.rows * 4;
  // The main thread hands its spent buffer back, so a steady loop
  // allocates nothing.
  const out =
    buffer && buffer.byteLength === bytes
      ? new Uint8Array(buffer)
      : new Uint8Array(bytes);
  renderer.readRenderTargetPixels(target, 0, 0, view.cols, view.rows, out);
  renderer.setRenderTarget(null);
  scope.postMessage(
    {
      type: "frame",
      id,
      step,
      cols: view.cols,
      rows: view.rows,
      pixels: out.buffer as ArrayBuffer,
      renderMs: performance.now() - started,
    },
    [out.buffer as ArrayBuffer],
  );
}

function dispose() {
  world?.dispose();
  target?.dispose();
  if (renderer) {
    renderer.dispose();
    renderer.forceContextLoss();
  }
  world = null;
  target = null;
  renderer = null;
  scope.close();
}

scope.onmessage = (event) => {
  const message = event.data;
  if (message.type === "init") init(message.atom);
  else if (message.type === "render")
    render(
      message.id,
      message.step,
      message.progress,
      message.view,
      message.buffer,
    );
  else if (message.type === "dispose") dispose();
};

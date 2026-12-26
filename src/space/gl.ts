/*
 * The space's own small renderer: solids, honeycomb cells, lines and glows,
 * each drawn as many copies of one shape in one call (WebGL 2). A library
 * would weigh more than the whole page and this needs nothing else from it.
 *
 * A solid has one number for its form, and every value between is a shape on
 * the way: 0 a tile (the company mark, and nothing else), 1 a honeycomb
 * column, 2 a dot. So the same mark can be a dot in one chart, fill a cell
 * in the next and close up into the mark in the last.
 */
import { GROUND, inkRgb01 } from "../lib/inks";
import { DOT_GLSL } from "./dot";
import { WALL_GLSL, WAVES } from "./wall";
import type { Lamp } from "./wall";

export type Mat4 = Float32Array;

export interface Camera {
  /** World to clip space, column by column. */
  view: Mat4;
  /** Unit vector from the scene to the eye. */
  eye: [number, number, number];
  /** Distance from the eye to the room's centre, and the room's reach. */
  far: number;
  reach: number;
  /** How much the far end sinks into the dark, 0 to 1. */
  haze: number;
  /**
   * The part of the canvas the honeycomb may use, in px, and how softly it
   * ends there: so it never runs under words, and never ends in a frame.
   */
  window?: { x: number; y: number; w: number; h: number; soft: number };
  /** The honeycomb wall far behind the room; none without it. */
  wall?: Wall;
}
/** All in px of the canvas. */
export interface Wall {
  /** How present it is, 0 to 1. */
  power: number;
  seconds: number;
  /** How far it has moved: it follows the room, but slower. */
  drift: { x: number; y: number };
  lamp: Lamp;
  /** Words stand left of this or above it. */
  quiet: { x: number; y: number };
  /** Rings of light: where they began, and how many seconds ago. */
  waves?: readonly { x: number; y: number; age: number }[];
}

/** Numbers per copy in each batch. */
export const BLOCK = 14; // x y z, w h d, r g b, filled, flat, turn, form, lay
export const [TILE_FORM, COLUMN_FORM, DOT_FORM] = [0, 1, 2];
/** `facing`: 0 lies on the floor, 1 stands across the x axis, 2 across z. */
export const CELL = 10; // x y z, half width, r g b, fill, rim, facing
export const LINE = 12; // x y z, x y z, r g b, alpha, width, dash
export const GLOW = 8; // x y z, radius, r g b, alpha

export interface Batch {
  data: Float32Array;
  count: number;
}
export const batch = (size: number, most: number): Batch => ({
  data: new Float32Array(size * most),
  count: 0,
});

const HEAD = `#version 300 es
precision highp float;`;
const HAZE = `
uniform vec3 uHaze; // distance, reach, strength
uniform vec3 uGround;
float haze(float w) {
  return uHaze.z * smoothstep(-0.35, 1.0, (w - uHaze.x) / uHaze.y);
}`;

const BLOCK_VERT = `${HEAD}
layout(location=0) in vec4 ring; // cos, sin, and its place on the profile: out, up
layout(location=1) in vec2 ball; // the same place on a dot: out, up
layout(location=2) in vec3 iAt;
layout(location=3) in vec3 iSize;
layout(location=4) in vec3 iInk;
layout(location=5) in vec3 iLook; // filled, flat (-1: lit, without a rim), turn
layout(location=6) in vec2 iForm; // form, lay (1: the column lies along x)
uniform mat4 uView;
uniform vec3 uEye;
${HAZE}
out vec3 vPlace;
out vec3 vWorld;
out float vFar; // on a dot: from its middle (0) to its edge (1)
out vec3 vInk;
flat out vec4 vLook; // filled, flat, form, 0
out float vHaze;
void main() {
  vec2 a = abs(ring.xy);
  float box = 0.5 / max(a.x, a.y);
  float hex = 0.5 / max(a.x, a.x * 0.5 + a.y * 0.8660254);
  float round_ = clamp(iForm.x - 1., 0., 1.);
  float out_ = mix(mix(box, hex, clamp(iForm.x, 0., 1.)), 0.5, round_);
  vec2 shape = mix(ring.zw, ball, round_);
  vPlace = vec3(ring.xy * out_ * shape.x, shape.y).xzy;
  float c = cos(iLook.z), s = sin(iLook.z);
  mat3 turn = mat3(c, 0., -s, 0., 1., 0., s, 0., c);
  float lc = cos(iForm.y * 1.5707963), ls = sin(iForm.y * 1.5707963);
  mat3 lay = mat3(lc, -ls, 0., ls, lc, 0., 0., 0., 1.);
  // A dot is a disc that faces the eye, whatever way its block was turned.
  vec3 right = normalize(cross(abs(uEye.y) > 0.99 ? vec3(0., 0., 1.) : vec3(0., 1., 0.), uEye));
  // It stands before its own glow, which is drawn round its middle.
  vec3 disc = ((right * ring.x + cross(uEye, right) * ring.y) * ball.x + uEye) * 0.5 * iSize.x;
  vWorld = mix(turn * lay * (vPlace * iSize), disc, round_);
  vFar = ball.x;
  gl_Position = uView * vec4(iAt + vWorld, 1.);
  vInk = iInk;
  vLook = vec4(iLook.xy, iForm.x, 0.);
  vHaze = haze(gl_Position.w);
}`;
const BLOCK_FRAG = `${HEAD}
in vec3 vPlace;
in vec3 vWorld;
in float vFar;
in vec3 vInk;
flat in vec4 vLook;
in float vHaze;
uniform vec3 uEye;
uniform vec3 uGround;
out vec4 ink;
float px(float d) { return d / max(fwidth(d), 1e-5); }
${DOT_GLSL}
void main() {
  float round_ = clamp(vLook.z - 1., 0., 1.);
  vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  if (dot(n, uEye) < 0.) n = -n;
  float see = clamp(dot(n, uEye), 0., 1.);
  // A lamp at the reader's shoulder, and a little more from above.
  float lamp = 0.4 + 0.6 * see + 0.16 * max(n.y, 0.) - 0.1 * abs(n.x) * abs(uEye.z);
  float light = mix(lamp, 1., max(vLook.y, 0.));

  // How far, in px, to the nearest hard edge of a tile or a column.
  vec2 a = abs(vPlace.xz);
  bool six = vLook.z > 0.5;
  float slant = a.x * 0.5 + a.y * 0.8660254;
  float reach = six ? max(a.x, slant) : max(a.x, a.y);
  // Along the side it is on, from the middle of that side.
  float along = six ? (a.x > slant ? a.y : abs(a.y * 0.5 - a.x * 0.8660254)) : min(a.x, a.y);
  float wall = px(0.5 - reach);
  float edge = min(max(wall, px(0.5 - abs(vPlace.y))), max(wall, px((six ? 0.2886751 : 0.5) - along)));
  float hard = 1. - smoothstep(0.02, 0.3, abs(vLook.z - floor(vLook.z + 0.5)));
  // A dot has no edge but its outline.
  float rim = mix((1. - smoothstep(1.2, 2.2, edge)) * hard, 1. - smoothstep(1.2, 2.2, px(1. - vFar)), round_);
  rim *= 1. + min(vLook.y, 0.);

  float filled = vLook.x;
  vec3 body = mix(mix(uGround, vInk, 0.2), vInk, filled);
  vec3 lit = mix(body * light, vInk * min(1.25, light + 0.25), rim * (1. - filled * mix(0.55, 1., round_)));
  vec3 dot_ = mix(mix(uGround, vInk, 0.12), flatDot(vFar, vInk, uGround), filled);
  lit = mix(lit, mix(dot_, vInk, rim * (1. - filled)), round_);
  ink = vec4(mix(lit, uGround, vHaze), 1.);
}`;

const CELL_VERT = `${HEAD}
layout(location=0) in vec2 corner;
layout(location=1) in vec4 iAt; // x y z, half width
layout(location=2) in vec3 iInk;
layout(location=3) in vec3 iLook; // fill, rim, facing
uniform mat4 uView;
${HAZE}
out vec2 vPlace;
flat out vec3 vInk;
flat out vec2 vLook;
out float vHaze;
void main() {
  vPlace = corner * vec2(1.04, 1.2);
  vec2 at = vPlace * iAt.w;
  vec3 off = iLook.z < 0.5 ? vec3(at.x, 0., at.y) : iLook.z < 1.5 ? vec3(0., at.x, at.y) : vec3(at.y, at.x, 0.);
  gl_Position = uView * vec4(iAt.xyz + off, 1.);
  vInk = iInk;
  vLook = iLook.xy;
  vHaze = haze(gl_Position.w);
}`;
const CELL_FRAG = `${HEAD}
in vec2 vPlace;
flat in vec3 vInk;
flat in vec2 vLook;
in float vHaze;
uniform vec4 uWindow; // middle and half its size, in the canvas's own pixels
uniform float uSoft;
out vec4 ink;
void main() {
  vec2 in_ = (uWindow.zw - abs(gl_FragCoord.xy - uWindow.xy)) / uSoft;
  float seen = smoothstep(0., 1., in_.x) * smoothstep(0., 1., in_.y);
  vec2 a = abs(vPlace);
  float reach = max(a.x, a.x * 0.5 + a.y * 0.8660254);
  float one = max(fwidth(reach), 1e-5);
  float inside = 1. - smoothstep(0.93 - one, 0.93 + one, reach);
  float line = inside * smoothstep(0.93 - one * 2.6, 0.93 - one * 1.2, reach);
  // Fuller towards its rim, so a lit cell reads as glass and not as paint.
  float body = inside * vLook.x * (0.55 + 0.45 * reach * reach);
  float alpha = max(body, line * vLook.y) * (1. - vHaze) * seen;
  if (alpha < 0.004) discard;
  ink = vec4(vInk, alpha);
}`;

const LINE_VERT = `${HEAD}
layout(location=0) in vec2 corner; // 0..1 along, -1..1 across
layout(location=1) in vec3 iFrom;
layout(location=2) in vec3 iTo;
layout(location=3) in vec4 iInk;
layout(location=4) in vec2 iPen; // width, dash
uniform mat4 uView;
uniform vec2 uSize;
${HAZE}
out vec4 vInk;
out float vAlong;
flat out float vDash;
out float vHaze;
void main() {
  vec4 a = uView * vec4(iFrom, 1.);
  vec4 b = uView * vec4(iTo, 1.);
  vec2 pa = a.xy / a.w * uSize * 0.5;
  vec2 pb = b.xy / b.w * uSize * 0.5;
  vec2 along = pb - pa;
  float len = length(along);
  vec2 side = len > 0.001 ? vec2(-along.y, along.x) / len : vec2(0.);
  vec4 at = mix(a, b, corner.x);
  at.xy += side * corner.y * iPen.x / uSize * at.w;
  gl_Position = at;
  vAlong = corner.x * len;
  vDash = iPen.y;
  vInk = iInk;
  vHaze = haze(at.w);
}`;
const LINE_FRAG = `${HEAD}
in vec4 vInk;
in float vAlong;
flat in float vDash;
in float vHaze;
out vec4 ink;
void main() {
  if (vDash > 0. && fract(vAlong / (vDash * 2.)) > 0.5) discard;
  ink = vec4(vInk.rgb, vInk.a * (1. - vHaze));
}`;

const GLOW_VERT = `${HEAD}
layout(location=0) in vec2 corner;
layout(location=1) in vec4 iAt; // x y z radius
layout(location=2) in vec4 iInk;
uniform mat4 uView;
uniform vec2 uSize;
${HAZE}
out vec2 vCorner;
out vec4 vInk;
void main() {
  gl_Position = uView * vec4(iAt.xyz, 1.);
  float near = uHaze.x / gl_Position.w;
  gl_Position.xy += corner * iAt.w * near * 2. / uSize * gl_Position.w;
  vCorner = corner;
  vInk = vec4(iInk.rgb, iInk.a * (1. - haze(gl_Position.w)));
}`;
const GLOW_FRAG = `${HEAD}
in vec2 vCorner;
in vec4 vInk;
out vec4 ink;
void main() {
  float far = 1. - min(1., length(vCorner));
  ink = vec4(vInk.rgb * vInk.a * far * far, 0.);
}`;

const WALL_VERT = `${HEAD}
layout(location=0) in vec2 corner;
void main() { gl_Position = vec4(corner, .999, 1.); }`;
const WALL_FRAG = `${HEAD}
uniform vec2 uSize;
uniform float uRatio;
uniform vec4 uLamp;
uniform vec4 uWall; // how present, seconds, moved by
uniform vec2 uQuiet;
uniform vec3 uWaves[${WAVES}];
out vec4 ink;
${WALL_GLSL}
void main() {
  vec2 px = vec2(gl_FragCoord.x / uRatio, uSize.y - gl_FragCoord.y / uRatio);
  // The wall lies farther off than the room, so its cells look smaller.
  const float far = 1.6;
  vec2 at = (px - uSize * .5) * far;
  vec2 light = comb(at + uWall.zw, -uWall.zw + uSize * .5 + at * (1. / far - 1.), uLamp, uWall.y, uWaves);
  ink = combInk(light, combRoom(px, uSize, uQuiet) * uWall.x, px);
}`;

/**
 * One closed skin round the upright axis, by rings from pole to pole. The
 * steps round are a multiple of 24, on which the corners of a square and of a
 * hexagon both fall.
 */
function skin(
  ROUND = 24,
  RINGS = 8,
): { shape: Float32Array; order: Uint16Array } {
  const shape: number[] = [];
  const order: number[] = [];
  for (let ring = 0; ring <= RINGS; ring += 1) {
    const pole = ring === 0 || ring === RINGS;
    const up = clampTo((ring - 1) / (RINGS - 2)) - 0.5;
    const tilt = (ring / RINGS - 0.5) * Math.PI;
    for (let step = 0; step < ROUND; step += 1) {
      const turn = (step / ROUND) * Math.PI * 2;
      shape.push(Math.cos(turn), Math.sin(turn), pole ? 0 : 1, up);
      shape.push(Math.cos(tilt), Math.sin(tilt) / 2);
      if (ring === RINGS) continue;
      const [a, b] = [ring * ROUND + step, ring * ROUND + ((step + 1) % ROUND)];
      if (ring) order.push(a, a + ROUND, b);
      if (ring < RINGS - 1) order.push(b, a + ROUND, b + ROUND);
    }
  }
  return { shape: new Float32Array(shape), order: new Uint16Array(order) };
}
const clampTo = (t: number) => Math.min(1, Math.max(0, t));

export interface Scene {
  /** Behind everything: the walls, then the lines on them. */
  panels: Batch;
  walls: Batch;
  /** The honeycomb: on the floor, or on the wall behind a chart. */
  cells?: Batch;
  blocks: Batch;
  /** The few that are big on the screen, with a smoother outline. */
  large?: Batch;
  /** Between the blocks: threads and guides. */
  threads: Batch;
  glows: Batch;
}

export function createPainter(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: true,
    powerPreference: "high-performance",
  });
  if (!gl) return null;

  type Uniforms = Record<
    "uView" | "uEye" | "uSize" | "uHaze" | "uGround" | "uWindow" | "uSoft",
    WebGLUniformLocation | null
  >;
  interface Kit {
    program: WebGLProgram;
    vao: WebGLVertexArrayObject;
    copies: WebGLBuffer;
    corners: number;
    /** Whether the corners are read through a list of which comes next. */
    listed: boolean;
    size: number;
    at: Uniforms;
  }
  let kits: Record<"blocks" | "large" | "cells" | "lines" | "glows", Kit>;
  let wall: {
    program: WebGLProgram;
    vao: WebGLVertexArrayObject;
    at: Record<string, WebGLUniformLocation | null>;
  };

  const program = (vert: string, frag: string) => {
    const made = gl.createProgram()!;
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vert],
      [gl.FRAGMENT_SHADER, frag],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(made, shader);
    }
    gl.linkProgram(made);
    if (!gl.getProgramParameter(made, gl.LINK_STATUS) && !gl.isContextLost())
      throw new Error(gl.getProgramInfoLog(made) ?? "shader");
    return made;
  };
  const kit = (
    vert: string,
    frag: string,
    shape: Float32Array,
    shapeParts: number[],
    copyParts: number[],
    order?: Uint16Array,
  ): Kit => {
    const made = program(vert, frag);
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const sum = (parts: number[]) => parts.reduce((a, b) => a + b, 0);
    let slot = 0;
    const bind = (parts: number[], each: number) => {
      let from = 0;
      for (const part of parts) {
        gl.enableVertexAttribArray(slot);
        gl.vertexAttribPointer(
          slot,
          part,
          gl.FLOAT,
          false,
          sum(parts) * 4,
          from * 4,
        );
        gl.vertexAttribDivisor(slot, each);
        slot += 1;
        from += part;
      }
    };
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, shape, gl.STATIC_DRAW);
    bind(shapeParts, 0);
    const copies = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, copies);
    bind(copyParts, 1);
    if (order) {
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, order, gl.STATIC_DRAW);
    }
    gl.bindVertexArray(null);
    const where = (name: string) => gl.getUniformLocation(made, name);
    return {
      program: made,
      vao,
      copies,
      corners: order ? order.length : shape.length / sum(shapeParts),
      listed: Boolean(order),
      size: sum(copyParts),
      at: {
        uView: where("uView"),
        uEye: where("uEye"),
        uSize: where("uSize"),
        uHaze: where("uHaze"),
        uGround: where("uGround"),
        uWindow: where("uWindow"),
        uSoft: where("uSoft"),
      },
    };
  };
  const ground = inkRgb01(GROUND);
  const build = () => {
    const strip = new Float32Array([0, -1, 1, -1, 1, 1, 0, -1, 1, 1, 0, 1]);
    const quad = new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]);
    const { shape, order } = skin();
    const fine = skin(96, 36);
    kits = {
      large: kit(
        BLOCK_VERT,
        BLOCK_FRAG,
        fine.shape,
        [4, 2],
        [3, 3, 3, 3, 2],
        fine.order,
      ),
      blocks: kit(
        BLOCK_VERT,
        BLOCK_FRAG,
        shape,
        [4, 2],
        [3, 3, 3, 3, 2],
        order,
      ),
      cells: kit(CELL_VERT, CELL_FRAG, quad, [2], [4, 3, 3]),
      lines: kit(LINE_VERT, LINE_FRAG, strip, [2], [3, 3, 4, 2]),
      glows: kit(GLOW_VERT, GLOW_FRAG, quad, [2], [4, 4]),
    };
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    const hung = program(WALL_VERT, WALL_FRAG);
    wall = {
      program: hung,
      vao,
      at: Object.fromEntries(
        ["uSize", "uRatio", "uLamp", "uWall", "uQuiet", "uWaves"].map(
          (name) => [name, gl.getUniformLocation(hung, name)],
        ),
      ),
    };
    gl.clearColor(...ground, 1);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
  };
  build();

  let [wide, high] = [1, 1];
  const draw = (kit: Kit, { data, count }: Batch, camera: Camera) => {
    if (!count) return;
    gl.useProgram(kit.program);
    gl.bindVertexArray(kit.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, kit.copies);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      data.subarray(0, count * kit.size),
      gl.DYNAMIC_DRAW,
    );
    gl.uniformMatrix4fv(kit.at.uView, false, camera.view);
    gl.uniform3f(kit.at.uEye, ...camera.eye);
    gl.uniform2f(kit.at.uSize, wide, high);
    gl.uniform3f(kit.at.uHaze, camera.far, camera.reach, camera.haze);
    gl.uniform3f(kit.at.uGround, ...ground);
    if (kit.at.uWindow) {
      const sharp = canvas.width / wide;
      const { x, y, w, h, soft } = camera.window ?? {
        x: -wide,
        y: -high,
        w: wide * 3,
        h: high * 3,
        soft: 1,
      };
      gl.uniform4f(
        kit.at.uWindow,
        (x + w / 2) * sharp,
        // The canvas counts its rows from the bottom.
        (high - y - h / 2) * sharp,
        (w / 2) * sharp,
        (h / 2) * sharp,
      );
      gl.uniform1f(kit.at.uSoft, Math.max(1, soft * sharp));
    }
    if (kit.listed)
      gl.drawElementsInstanced(
        gl.TRIANGLES,
        kit.corners,
        gl.UNSIGNED_SHORT,
        0,
        count,
      );
    else gl.drawArraysInstanced(gl.TRIANGLES, 0, kit.corners, count);
  };

  const hang = ({ power, seconds, drift, lamp, quiet, waves = [] }: Wall) => {
    gl.useProgram(wall.program);
    gl.bindVertexArray(wall.vao);
    const { at } = wall;
    gl.uniform2f(at.uSize, wide, high);
    gl.uniform1f(at.uRatio, canvas.width / wide);
    gl.uniform4f(at.uLamp, lamp.x, lamp.y, 0, lamp.power);
    gl.uniform4f(at.uWall, power, seconds, drift.x, drift.y);
    gl.uniform2f(at.uQuiet, quiet.x, quiet.y);
    const rings = Array.from({ length: WAVES }, (_, i) => waves[i]);
    gl.uniform3fv(
      at.uWaves,
      rings.flatMap((ring) => (ring ? [ring.x, ring.y, ring.age] : [0, 0, 0])),
    );
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  };

  const lost = (event: Event) => event.preventDefault();
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", build);
  return {
    resize(w: number, h: number, ratio: number) {
      [wide, high] = [w, h];
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
    },
    draw(scene: Scene, camera: Camera) {
      if (gl.isContextLost()) return;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.depthMask(true);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.depthMask(false);
      if (camera.wall && camera.wall.power > 0.01) hang(camera.wall);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      draw(kits.blocks, scene.panels, camera);
      if (scene.cells) draw(kits.cells, scene.cells, camera);
      draw(kits.lines, scene.walls, camera);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      draw(kits.blocks, scene.blocks, camera);
      if (scene.large) draw(kits.large, scene.large, camera);
      gl.enable(gl.BLEND);
      gl.depthMask(false);
      draw(kits.lines, scene.threads, camera);
      gl.blendFunc(gl.ONE, gl.ONE);
      draw(kits.glows, scene.glows, camera);
      gl.depthMask(true);
    },
    dispose() {
      canvas.removeEventListener("webglcontextlost", lost);
      canvas.removeEventListener("webglcontextrestored", build);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
export type Painter = NonNullable<ReturnType<typeof createPainter>>;

/** The camera that looks at the room's centre from `yaw` and `pitch`. */
export function lookFrom(
  yaw: number,
  pitch: number,
  fov: number,
  zoom: number,
  size: { w: number; h: number },
  /** Where on the canvas the room's centre stands, in px. */
  centre: { x: number; y: number },
  reach: number,
  haze: number,
): Camera & { project: (x: number, y: number, z: number) => Point } {
  const [a, b] = [(yaw * Math.PI) / 180, (pitch * Math.PI) / 180];
  const eye: [number, number, number] = [
    Math.sin(a) * Math.cos(b),
    Math.sin(b),
    Math.cos(a) * Math.cos(b),
  ];
  const right = [Math.cos(a), 0, -Math.sin(a)];
  const up = [
    -Math.sin(a) * Math.sin(b),
    Math.cos(b),
    -Math.cos(a) * Math.sin(b),
  ];
  // One px of the room is `zoom` px of the canvas at the room's centre.
  const lens = 1 / Math.tan((fov * Math.PI) / 360);
  const far = (size.h * lens) / (2 * zoom);
  const [near, end] = [Math.max(1, far - reach * 2), far + reach * 2];
  const [sx, sy] = [(lens * size.h) / size.w, lens];
  const [ox, oy] = [(centre.x / size.w) * 2 - 1, 1 - (centre.y / size.h) * 2];
  const [zz, zw] = [
    (end + near) / (end - near),
    (-2 * end * near) / (end - near),
  ];
  // w = far - eye·p, x = sx right·p + ox w, y = sy up·p + oy w.
  const view = new Float32Array(16);
  for (let i = 0; i < 3; i += 1) {
    view[i * 4] = sx * right[i] - ox * eye[i];
    view[i * 4 + 1] = sy * up[i] - oy * eye[i];
    view[i * 4 + 2] = -zz * eye[i];
    view[i * 4 + 3] = -eye[i];
  }
  view[12] = ox * far;
  view[13] = oy * far;
  view[14] = zz * far + zw;
  view[15] = far;
  const project = (x: number, y: number, z: number): Point => {
    const w = view[3] * x + view[7] * y + view[11] * z + view[15];
    const px = view[0] * x + view[4] * y + view[8] * z + view[12];
    const py = view[1] * x + view[5] * y + view[9] * z + view[13];
    return {
      x: (px / w / 2 + 0.5) * size.w,
      y: (0.5 - py / w / 2) * size.h,
      near: far / w,
    };
  };
  return { view, eye, far, reach, haze, project };
}
export interface Point {
  x: number;
  y: number;
  /** Bigger than 1 in front of the room's centre. */
  near: number;
}

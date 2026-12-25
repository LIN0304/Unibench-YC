/*
 * The space's own small renderer: blocks, lines and glows, each drawn as many
 * copies of one shape in one call (WebGL 2). A library would weigh more than
 * the whole page and this needs nothing else from it.
 */
import { GROUND, inkRgb01 } from "../lib/inks";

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
}

/** Numbers per copy in each batch. */
export const BLOCK = 12; // x y z, w h d, r g b, filled, flat, turn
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
layout(location=0) in vec3 corner;
layout(location=1) in vec3 normal;
layout(location=2) in vec2 face;
layout(location=3) in vec3 iAt;
layout(location=4) in vec3 iSize;
layout(location=5) in vec3 iInk;
layout(location=6) in vec3 iLook; // filled, flat (-1: lit, without a rim), turn
uniform mat4 uView;
uniform vec3 uEye;
${HAZE}
out vec2 vFace;
out vec3 vInk;
flat out float vFilled;
flat out float vLight;
flat out float vRim;
out float vHaze;
void main() {
  float c = cos(iLook.z), s = sin(iLook.z);
  mat3 turn = mat3(c, 0., -s, 0., 1., 0., s, 0., c);
  vec3 n = turn * normal;
  gl_Position = uView * vec4(iAt + turn * (corner * iSize), 1.);
  // A lamp at the reader's shoulder, and a little more from above.
  float lamp = 0.4 + 0.6 * abs(dot(n, uEye)) + 0.16 * max(n.y, 0.) - 0.1 * abs(n.x) * abs(uEye.z);
  vLight = mix(lamp, 1., max(iLook.y, 0.));
  vRim = 1. + min(iLook.y, 0.);
  vFace = face;
  vInk = iInk;
  vFilled = iLook.x;
  vHaze = haze(gl_Position.w);
}`;
const BLOCK_FRAG = `${HEAD}
in vec2 vFace;
in vec3 vInk;
flat in float vFilled;
flat in float vLight;
flat in float vRim;
in float vHaze;
uniform vec3 uGround;
out vec4 ink;
void main() {
  vec2 rim = min(vFace, 1. - vFace) / max(fwidth(vFace), 1e-5);
  float edge = vRim * (1. - smoothstep(1.4, 2.4, min(rim.x, rim.y)));
  vec3 body = mix(mix(uGround, vInk, 0.2), vInk, vFilled);
  vec3 lit = mix(body * vLight, vInk * min(1.25, vLight + 0.25), edge * (1. - vFilled * 0.55));
  ink = vec4(mix(lit, uGround, vHaze), 1.);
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

/** A cube's 36 corners: place, normal, and where on its face. */
function cube(): Float32Array {
  const out: number[] = [];
  for (let axis = 0; axis < 3; axis += 1)
    for (const sign of [-1, 1])
      for (const [u, v] of [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 0],
        [1, 1],
        [0, 1],
      ]) {
        const at = [0, 0, 0];
        const normal = [0, 0, 0];
        at[axis] = sign / 2;
        normal[axis] = sign;
        at[(axis + 1) % 3] = u - 0.5;
        at[(axis + 2) % 3] = v - 0.5;
        out.push(...at, ...normal, u, v);
      }
  return new Float32Array(out);
}

export interface Scene {
  /** Behind everything: the walls, then the lines on them. */
  panels: Batch;
  walls: Batch;
  blocks: Batch;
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
    "uView" | "uEye" | "uSize" | "uHaze" | "uGround",
    WebGLUniformLocation | null
  >;
  interface Kit {
    program: WebGLProgram;
    vao: WebGLVertexArrayObject;
    copies: WebGLBuffer;
    corners: number;
    size: number;
    at: Uniforms;
  }
  let kits: { blocks: Kit; lines: Kit; glows: Kit };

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
    gl.bindVertexArray(null);
    const where = (name: string) => gl.getUniformLocation(made, name);
    return {
      program: made,
      vao,
      copies,
      corners: shape.length / sum(shapeParts),
      size: sum(copyParts),
      at: {
        uView: where("uView"),
        uEye: where("uEye"),
        uSize: where("uSize"),
        uHaze: where("uHaze"),
        uGround: where("uGround"),
      },
    };
  };
  const ground = inkRgb01(GROUND);
  const build = () => {
    const strip = new Float32Array([0, -1, 1, -1, 1, 1, 0, -1, 1, 1, 0, 1]);
    const quad = new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]);
    kits = {
      blocks: kit(BLOCK_VERT, BLOCK_FRAG, cube(), [3, 3, 2], [3, 3, 3, 3]),
      lines: kit(LINE_VERT, LINE_FRAG, strip, [2], [3, 3, 4, 2]),
      glows: kit(GLOW_VERT, GLOW_FRAG, quad, [2], [4, 4]),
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
    gl.drawArraysInstanced(gl.TRIANGLES, 0, kit.corners, count);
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
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      draw(kits.blocks, scene.panels, camera);
      draw(kits.lines, scene.walls, camera);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      draw(kits.blocks, scene.blocks, camera);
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

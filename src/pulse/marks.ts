/*
 * The painter of the film's marks: one instanced draw of the site's own
 * hexagon (lib/crystalGlsl.ts), amber glass in an alloy edge, with two walls
 * where the picture leans back. There is no blur and no halo anywhere.
 * Without WebGL 2 the same marks are drawn flat on a plain canvas.
 */
import { CUT_GLSL } from "../lib/crystalGlsl";
import { MARKS, SPREAD, STRIDE, poseOf } from "./sheet";
import type { Moment } from "./sheet";

const VERTEX = `#version 300 es
precision highp float;
layout(location=0) in vec2 corner;
layout(location=1) in vec4 a0;
layout(location=2) in vec4 a1;
layout(location=3) in vec4 a2;
layout(location=4) in vec4 aOn;
layout(location=5) in vec4 aOff;
layout(location=6) in vec4 b0;
layout(location=7) in vec4 b1;
layout(location=8) in vec4 b2;
layout(location=9) in vec4 bOn;
layout(location=10) in vec4 bOff;
uniform vec2 size;
uniform vec2 pivot;
uniform float t, phase, lean, dive, dpr, rise, time, spin;
uniform vec4 clock;
out vec2 at;
out vec2 place;
flat out float r, high, squash, level, cells, alpha, flip, square;
flat out vec4 front, back;
float luck(float i){ return fract(sin(i * 127.1 + 11.7) * 43758.5453); }
float ease(float v){ return v * v * v * (v * (v * 6. - 15.) + 10.); }
float part(float v, float a, float b){ return clamp((v - a) / (b - a), 0., 1.); }
vec3 spot(vec4 p, vec4 q){
  if (q.z < 0.) return p.xyz;
  float s = fract(q.z + phase);
  return vec3(mix(p.x, q.x, s), mix(p.y, q.y, ease(s)), p.z * part(s, 0., .05) * part(s, 1., .95));
}
float turned(float when, float now, float turn){
  return when < 0. ? 1. : clamp((now - when) / turn, 0., 1.);
}
void main(){
  float i = float(gl_InstanceID);
  float own = ease(dive > .5 ? t : clamp(t * ${(1 + SPREAD).toFixed(2)} - (b2.w * .72 + luck(i) * .28) * ${SPREAD.toFixed(2)}, 0., 1.));
  vec3 a = spot(a0, a1), b = spot(b0, b1);
  vec2 way = b.xy - a.xy;
  float up = dive > .5 ? 0. : sin(3.14159265 * own);
  vec2 c = a.xy + way * own + vec2(-way.y, way.x) * up * (luck(i + 7.) - .5) * .5;
  float far = min(length(way) / 260., 1.);
  r = mix(a.z, b.z, own) * (1. + up * far * .5);
  float onA = turned(a2.x, clock.x, clock.y), onB = turned(b2.x, clock.z, clock.w);
  // A large cell does not turn: its clock is how far it has filled.
  level = mix(a2.z > 0. ? a2.y * ease(onA) : 1., b2.z > 0. ? b2.y * ease(onB) : 1., own);
  onA = a2.z > 0. ? 1. : onA;
  onB = b2.z > 0. ? 1. : onB;
  float on = mix(onA, onB, own);
  // It turns over like a tile: thin at the half way, then its other face.
  flip = on > 0. && on < 1. ? abs(cos(3.14159265 * on)) : 1.;
  vec4 A = on < .5 ? aOff : aOn, B = on < .5 ? bOff : bOn;
  front = mix(A, B, own);
  back = mix(aOff, bOff, own);
  cells = own < .5 ? a2.z : b2.z;
  square = mix(step(a2.z, -.5), step(b2.z, -.5), own);
  alpha = mix(a1.w, b1.w, own);
  float tilt = lean * 1.02;
  squash = max(cos(tilt), .2);
  // Leaning back, what is lower on the screen is nearer.
  vec2 d = mat2(cos(spin), sin(spin), -sin(spin), cos(spin)) * (c - pivot);
  float depth = d.y * sin(tilt) / size.y;
  float near = 1. / max(1. - depth * .9, .25);
  c = pivot + vec2(d.x, d.y * squash) * near;
  r *= near;
  // The columns grow out of the ground once, and then they breathe.
  float grown = ease(clamp(rise * 1.7 - (c.x / size.x * .3 + luck(i + 3.) * .4), 0., 1.));
  high = mix(a0.w, b0.w, own) * sin(tilt) * near * grown * (1. + .09 * sin(time + c.x * .012 - c.y * .009));
  float pad = 2.;
  vec2 low = vec2(-r - pad, -high - r * 1.16 - pad);
  vec2 top = vec2(r + pad, r * 1.16 + pad);
  at = mix(low, top, corner * .5 + .5);
  place = c + at;
  vec2 clip = place / size * 2. - 1.;
  gl_Position = r * alpha < .02 ? vec4(2., 2., 2., 1.) : vec4(clip.x, -clip.y, 0., 1.);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 at;
in vec2 place;
flat in float r, high, squash, level, cells, alpha, flip, square;
flat in vec4 front, back;
uniform vec2 size;
uniform float dpr, light, glint;
out vec4 ink;
${CUT_GLSL}
// A whole cell: p from its middle, r to the middle of a side, corners up.
vec3 crystal(vec2 p, float r, vec3 tone, vec2 lamp){
  vec2 a = abs(p), side = a.x > a.x * .5 + a.y * .8660254 ? vec2(sign(p.x), 0.) : sign(p) * vec2(.5, .8660254);
  if (square > .5) side = a.x > a.y ? vec2(sign(p.x), 0.) : vec2(0., sign(p.y));
  return glass(tone, dot(p, lamp) / r, dot(side, lamp), .5 - dot(p, side) * .5 / r);
}
float hex(vec2 p, float s){ p = abs(p); return max(p.x, mix(p.x * .5 + p.y * .8660254, p.y, square)) - s; }
float luck(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main(){
  float thin = 1. / dpr;
  float sq = squash * flip;
  vec2 p = at + vec2(0., high);
  vec2 u = vec2(p.x, p.y / sq);
  float face = hex(u, r);
  float hull = hex(vec2(at.x, (at.y - clamp(at.y, -high, 0.)) / sq), r);
  float cover = clamp(.5 - hull / max(fwidth(hull), 1e-4), 0., 1.);
  if (cover * alpha < .004) discard;
  vec2 lamp = vec2(cos(light), sin(light));
  vec4 tone = front;
  vec2 q = u;
  float s = r, seam = 0.;
  if (cells > 0.) {
    // A large cell is itself a comb. It fills from below, cell by cell.
    float w = 2. * r / cells;
    vec2 g = vec2(w, w * 1.7320508);
    vec2 m = mod(u, g) - g * .5, n = mod(u - g * .5, g) - g * .5;
    q = dot(m, m) < dot(n, n) ? m : n;
    vec2 id = u - q;
    float fill = .5 - id.y / (r * 2.31) + (luck(floor(id / g * 2. + .5)) - .5) * .09;
    tone = mix(vec4(back.rgb, 0.), front, step(fill, level));
    s = w * .5;
    seam = smoothstep(-thin * 1.4, 0., hex(q, s)) * step(5., w * dpr);
  }
  vec3 body = tone.rgb;
  vec3 solid = mix(crystal(q, s, body, lamp), vec3(.02, .015, .012), .8 * seam);
  // The light runs over the picture once in a while: a band with two edges.
  float band = abs(dot(place / size, vec2(.42, .9)) - glint);
  solid += shine(body) * .22 * step(band, .03) * step(face, 0.);
  // An empty cell is its setting: an edge of dark metal and nothing in it.
  float wide = max(thin * 1.5, s * .13);
  float line = smoothstep(-wide - thin, -wide, hex(q, s));
  vec3 hollow = mix(body * .1 + vec3(.014, .011, .009), cut(body * .62, dot(normalize(q + 1e-4), lamp)), line);
  vec3 c = mix(hollow, solid, tone.a);
  if (face > 0. && high > .5) {
    // Two walls: the one to the lamp is lit glass, the other lies in shade.
    float down = clamp(p.y / (high + r), 0., 1.);
    float wall = p.x < 0. ? .72 : .36;
    c = body * wall * mix(1.05, .3, down);
    c = mix(c, cut(body, .7), smoothstep(thin * 2., thin * .8, face));
  }
  ink = vec4(c * cover * alpha, cover * alpha);
}`;

export interface Look extends Moment {
  /** Where the lamp stands, in radians. */
  light: number;
  /** Where the band of light is; far off when there is none. */
  glint: number;
  pivot: { x: number; y: number };
  /** How far the columns have grown, and the seconds they breathe by. */
  rise: number;
  time: number;
  /** How far the board has turned on its own ground, in radians. */
  spin: number;
  /** The board turns and steps back with the camera (solid.ts only). */
  swing?: { x: number; y: number; z: number };
  /**
   * A ball the marks lie on, in the first picture (`from`) and the second
   * (`to`), 0 to 1: each stands up from it where it is (solid.ts only).
   */
  ball?: { x: number; y: number; r: number; from: number; to: number };
  /** The mark that is held, and how far it has been lifted. */
  held?: number;
  up?: number;
}
export interface Painter {
  /** The two ends of the move on show. */
  load(from: Float32Array, to: Float32Array): void;
  resize(w: number, h: number, ratio: number): void;
  draw(look: Look): void;
  /** Without shadows, on a chip that cannot keep up. */
  plain?(on: boolean): void;
  destroy(): void;
}

function compile(gl: WebGL2RenderingContext) {
  const program = gl.createProgram();
  for (const [type, text] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (gl.getProgramParameter(program, gl.LINK_STATUS)) return program;
  if (gl.isContextLost()) return null;
  const why = gl
    .getAttachedShaders(program)!
    .map((shader) => gl.getShaderInfoLog(shader))
    .join("\n");
  throw new Error(`marks: ${why || gl.getProgramInfoLog(program)}`);
}

const NAMES = [
  ...["size", "pivot", "t", "phase", "lean", "dive", "dpr", "clock"],
  ...["light", "glint", "rise", "time", "spin"],
] as const;

export function createPainter(canvas: HTMLCanvasElement): Painter {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    antialias: false,
    premultipliedAlpha: true,
    powerPreference: "high-performance",
  });
  return gl ? glPainter(canvas, gl) : flatPainter(canvas);
}

function glPainter(
  canvas: HTMLCanvasElement,
  gl: WebGL2RenderingContext,
): Painter {
  let program: WebGLProgram | null = null;
  let at = {} as Record<(typeof NAMES)[number], WebGLUniformLocation | null>;
  let ends: WebGLBuffer[] = [];
  let kept: [Float32Array, Float32Array] | null = null;
  let last: Look | null = null;
  let size = { w: 1, h: 1, ratio: 1 };

  const upload = () => {
    kept?.forEach((data, i) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, ends[i]);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    });
  };
  const start = () => {
    program = compile(gl);
    if (!program) return;
    gl.useProgram(program);
    at = Object.fromEntries(
      NAMES.map((name) => [name, gl.getUniformLocation(program!, name)]),
    ) as typeof at;
    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW,
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    ends = [gl.createBuffer(), gl.createBuffer()];
    ends.forEach((buffer, side) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, MARKS * STRIDE * 4, gl.DYNAMIC_DRAW);
      for (let k = 0; k < 5; k += 1) {
        const slot = 1 + side * 5 + k;
        gl.enableVertexAttribArray(slot);
        gl.vertexAttribDivisor(slot, 1);
        if (k < 3)
          gl.vertexAttribPointer(slot, 4, gl.FLOAT, false, STRIDE * 4, k * 16);
        else
          gl.vertexAttribPointer(
            ...([slot, 4, gl.UNSIGNED_BYTE, true] as const),
            STRIDE * 4,
            48 + (k - 3) * 4,
          );
      }
    });
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0);
    upload();
  };
  const draw = (look: Look) => {
    last = look;
    if (!program || gl.isContextLost()) return;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(at.size, size.w, size.h);
    gl.uniform2f(at.pivot, look.pivot.x, look.pivot.y);
    gl.uniform1f(at.t, look.t);
    gl.uniform1f(at.phase, look.phase);
    gl.uniform1f(at.lean, look.lean);
    gl.uniform1f(at.dive, Number(look.dive));
    gl.uniform1f(at.dpr, size.ratio);
    gl.uniform1f(at.light, look.light);
    gl.uniform1f(at.glint, look.glint);
    gl.uniform1f(at.rise, look.rise);
    gl.uniform1f(at.time, look.time);
    gl.uniform1f(at.spin, look.spin);
    gl.uniform4f(at.clock, look.clockA, look.turnA, look.clockB, look.turnB);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, MARKS);
  };
  // A phone takes the picture back when memory is short, and returns it.
  const lost = (event: Event) => event.preventDefault();
  const back = () => {
    start();
    if (last) draw(last);
  };
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", back);
  start();

  return {
    load(from, to) {
      kept = [from, to];
      if (program && !gl.isContextLost()) upload();
    },
    resize(w, h, ratio) {
      size = { w, h, ratio };
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
    },
    draw,
    destroy() {
      canvas.removeEventListener("webglcontextlost", lost);
      canvas.removeEventListener("webglcontextrestored", back);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}

function flatPainter(canvas: HTMLCanvasElement): Painter {
  const ink = canvas.getContext("2d");
  let ends: [Float32Array, Float32Array] | null = null;
  let size = { w: 1, h: 1, ratio: 1 };
  return {
    load(from, to) {
      ends = [from, to];
    },
    resize(w, h, ratio) {
      size = { w, h, ratio };
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
    },
    draw(look) {
      if (!ink || !ends) return;
      ink.setTransform(size.ratio, 0, 0, size.ratio, 0, 0);
      ink.clearRect(0, 0, size.w, size.h);
      const colours = ends.map(({ buffer }) => new Uint8Array(buffer));
      for (let i = 0; i < MARKS; i += 1) {
        const { x, y, r, alpha, on } = poseOf(i, ...ends, look);
        if (r * alpha < 0.05) continue;
        const from = colours[look.t < 0.5 ? 0 : 1];
        const k = i * STRIDE * 4 + 48 + (on < 0.5 ? 4 : 0);
        ink.globalAlpha = alpha;
        ink.beginPath();
        if (ends[look.t < 0.5 ? 0 : 1][i * STRIDE + 10] < 0)
          ink.rect(x - r, y - r, r * 2, r * 2);
        else
          for (let c = 0; c < 6; c += 1) {
            const angle = (c * Math.PI) / 3 + Math.PI / 6;
            const far = r / Math.cos(Math.PI / 6);
            ink.lineTo(x + Math.cos(angle) * far, y + Math.sin(angle) * far);
          }
        ink.closePath();
        const color = `rgb(${from[k]} ${from[k + 1]} ${from[k + 2]})`;
        if (from[k + 3] > 127) {
          ink.fillStyle = color;
          ink.fill();
        } else {
          ink.strokeStyle = color;
          ink.lineWidth = 1;
          ink.stroke();
        }
      }
      ink.globalAlpha = 1;
    },
    destroy() {},
  };
}

/*
 * The picture behind the front door: every published result as one tile, in
 * one WebGL scene that the scroll flies through. Four pictures, one flight:
 *
 *   0  a turning disc, one band per report, that projects the scoreboard
 *   1  a tunnel of the same tiles; one of them stops in front of the reader
 *   2  a wall of all of them, where the gaps light up
 *   3  the company mark
 *
 * The page's words never depend on it: without WebGL 2 the words, the
 * scoreboard and the links stand as they are. It draws nothing while nothing
 * moves, and what turns by itself rests 30 s after the reader's last move.
 */
import { EMBER_RAMP, inkRgb01, LINE_MARK } from "../lib/inks";
import { packDisc } from "../lib/disc";
import type { Seat } from "../lib/disc";
import { prefersReducedMotion } from "../lib/motion";

export const LIFTS = 5;
export const SCENES = 4;
/** One hoop of the tunnel holds this many tiles. */
const HOOP = 113;
const HOOPS = 18;
const TURN = Math.PI * 2;
const INTRO_MS = 1150;
const SWAP_MS = 620;
export const WARP_MS = 460;
const AWAKE_MS = 30_000;
const SLOWING_MS = 2500;

const clamp = (n: number) => Math.min(1, Math.max(0, n));
const ease = (t: number) => t * t * (3 - 2 * t);
const hash = (i: number, k = 0.618034) => (i * k) % 1;

export interface Tile extends Seat {
  ink: string;
  hollow: boolean;
}

/** Every result on the disc: a band per report, a lane per few of them. */
export function seats(field: readonly string[], inks: readonly string[]) {
  const letters = field.join("");
  const { seats, pitch } = packDisc(field.map((row) => row.length));
  const tiles = seats.map((seat, i): Tile => {
    const small = letters[i].toLowerCase();
    return {
      ...seat,
      ink: inks[small.charCodeAt(0) - 97],
      hollow: small !== letters[i],
    };
  });
  return { tiles, pitch };
}

/** Where a flying tile lands: its middle and side on the page, in px. */
export interface Spot {
  x: number;
  y: number;
  side: number;
}
/** Everything the picture reads from the page, in px of the stage. */
export interface Plan {
  /** The disc: its middle, its reach, and how flat it lies (0 edge-on). */
  disc: { x: number; y: number; reach: number; flat: number };
  /** The scoreboard the disc projects. */
  board: { left: number; right: number; top: number; bottom: number };
  /** Where each row's tile sits at the end of its bar. */
  heads: Spot[];
  /** The one tile that is followed to its source. */
  tile: Spot;
  wall: { left: number; top: number; width: number; height: number };
  mark: { x: number; y: number; tile: number };
  /** The words of each scene; tiles stay dim beneath them. */
  calm: { left: number; right: number; top: number; bottom: number }[];
}

export interface Pilot {
  /** How far the reader has scrolled, 0 to SCENES - 1. */
  at: () => number;
  plan: () => Plan;
  /** Called as the tile of a row lands, and as rows are taken off again. */
  onLand: (row: number, landed: boolean) => void;
  /** The shown position of the flight, every frame it changes. */
  onMove: (at: number) => void;
}

const PLACE = /* glsl */ `
uniform vec2 res;
uniform float focal;
uniform vec4 disc;
uniform vec4 wall;
uniform vec3 mark;
uniform vec2 lean;
const float TURN = 6.2831853;
float seg(float p, float from, float seed) {
  float t = clamp((p - from - .2 - seed * .24) / .42, 0., 1.);
  return t * t * (3. - 2. * t);
}
/* Screen x, y; scale; strength. s: scroll, arrival, warp, seconds. */
vec4 place(vec4 seat, vec2 hoop, float idx, vec4 s, out float high) {
  float seed = seat.z;
  float seed2 = fract(idx * .754877);
  // 0: the disc.
  float a = seat.y + s.w * .035 / (.25 + seat.x);
  vec2 flatw = seat.x * disc.z * vec2(cos(a), sin(a));
  float lie = disc.w + lean.y * .1;
  vec3 P = vec3(flatw.x, flatw.y * lie, flatw.y * sqrt(max(0., 1. - lie * lie)));
  float roll = -.16 + lean.x * .1;
  P.xy = mat2(cos(roll), sin(roll), -sin(roll), cos(roll)) * P.xy;
  P.xy += disc.xy - res * .5;
  high = lie * 1.25;
  float near = .5 + .5 * sin(a);
  float show = .34 + .66 * near;
  // Arrival: out of the dark behind the reader, down onto the disc.
  float in1 = clamp((s.y - seed * .3) / .7, 0., 1.);
  float gone = pow(1. - in1, 3.);
  P += gone * vec3(cos(a) * focal * .9, sin(a) * focal * .9, focal * (.35 + .6 * seed2));
  // 1: the tunnel.
  float t1 = seg(s.x, 0., seed);
  float depth = fract(hoop.x / ${HOOPS}. - s.x * .42 - s.w * .004);
  depth = focal * (.16 + 3.4 * depth);
  float b = hoop.y + hoop.x * .21 + s.w * .02 + s.x * .5;
  float wide = min(max(res.x, res.y) * .42, res.x * .62);
  vec3 Q = vec3(cos(b) * wide + lean.x * 26., sin(b) * wide + lean.y * 26., focal - depth);
  P = mix(P, Q, t1);
  P.z += sin(3.14159 * t1) * focal * .35 * seed2;
  high = mix(high, 1., t1);
  show = mix(show, smoothstep(3.6, 1.2, depth / focal), t1);
  // 2: the wall.
  float t2 = seg(s.x, 1., seed);
  float col = mod(idx, wall.w);
  float row = floor(idx / wall.w);
  vec3 R = vec3(wall.xy + (vec2(col, row) + .5) * wall.z - res * .5, 0.);
  P = mix(P, R, t2);
  P.z += sin(3.14159 * t2) * focal * .5 * (seed2 - .3);
  show = mix(show, 1., t2);
  // 3: the company mark.
  float t3 = seg(s.x, 2., seed);
  float n7 = mod(idx, 7.);
  vec2 cell = n7 < 3. ? vec2(0., n7) : n7 < 4. ? vec2(1., 2.) : vec2(2., 6. - n7);
  float own = floor(idx / 7.);
  float layer = floor(own / 256.);
  own = mod(own, 256.);
  float fine = mark.z * .8 / 16.;
  vec2 inside = vec2(mod(own, 16.), floor(own / 16.)) - 7.5;
  vec3 M = vec3(mark.xy + (cell - 1.) * mark.z + inside * fine - res * .5, 0.);
  P = mix(P, M, t3);
  P.z += sin(3.14159 * t3) * focal * .45 * seed2;
  show = mix(show, layer > 0. ? 0. : 1., t3);
  // Out: the reader dives through.
  P.xy *= 1. + s.z * s.z * .6;
  P.z += s.z * s.z * focal * (.5 + .7 * seed2);
  float ahead = focal - P.z;
  float k = focal / max(ahead, focal * .05);
  show *= smoothstep(.05, .2, ahead / focal);
  // Shoulder to shoulder at the end, so the mark stands solid.
  float side = mix(mix(mix(seat.w, focal * .0072, t1), wall.z * .66, t2), fine * 1.08, t3);
  return vec4(res * .5 + P.xy * k, side * k, show);
}`;

const TILES_V = /* glsl */ `#version 300 es
precision highp float;
layout(location=0) in vec2 corner;
layout(location=1) in vec4 seat;
layout(location=2) in vec4 ink;
layout(location=3) in vec4 more; // hoop, angle in it, lift slot, band
${PLACE}
uniform vec4 now;
uniform vec4 was;
uniform vec4 lift[${LIFTS * 2}];
uniform vec4 calm;
uniform float hush;
uniform vec3 wave;
uniform float band;
uniform float pulse;
uniform float front;
uniform vec3 ember;
uniform vec3 hot;
out vec2 at;
out vec2 half2;
out vec2 tail;
out vec4 tint;
out float hollow;
out float glow;
void main() {
  float idx = float(gl_InstanceID);
  float high;
  float ignored;
  vec4 a = place(seat, more.xy, idx, now, high);
  vec4 b = place(seat, more.xy, idx, was, ignored);
  float lifted = 0.;
  if (more.z >= 0.) {
    vec4 l = lift[int(more.z)];
    float u = l.w;
    lifted = u;
    vec2 to = l.xy;
    float bow = sin(3.14159 * u) * 46. * (mod(more.z, 2.) * 2. - 1.);
    a.xy = mix(a.xy, to, u) + vec2(bow, 0.);
    b.xy = mix(b.xy, to, u) + vec2(bow, 0.);
    a.z = mix(a.z, l.z, u);
    a.w = max(a.w, min(1., u * 3.));
    high = mix(high, 1., u);
  }
  float up = a.w;
  // The report on the board shines; the others step back while it shows.
  float first = 1. - smoothstep(.1, .5, now.x);
  float mine = abs(more.w - band) < .5 ? 1. : 0.;
  up *= mix(1., mix(.72, 1., mine), first * (1. - lifted));
  glow = .3 * mine * first + lifted * .7;
  // A light runs out over the disc when the board changes.
  float crest = exp(-pow((seat.x - pulse * 1.5) / .09, 2.)) * step(.001, pulse) * first;
  up = min(1., up + crest * .8);
  glow += crest;
  // The wall: numbers step back, gaps light up.
  float gaps = smoothstep(1.72, 1.96, now.x) * (1. - smoothstep(2.1, 2.4, now.x));
  up *= mix(1., mix(.3, 1., ink.a), gaps);
  glow += gaps * ink.a * .9;
  // Where the reader touched, the tiles ride a wave.
  if (wave.z > 0.) {
    vec2 d = a.xy - wave.xy;
    float r = length(d) + .001;
    float w = exp(-pow((r - wave.z * 620.) / 44., 2.)) * exp(-wave.z * 2.2);
    a.xy += d / r * w * 26.;
    a.z *= 1. + w * .7;
    glow += w * 1.4;
    up = min(1., up + w * .5);
  }
  vec2 edge = max(calm.xy - a.xy, a.xy - calm.zw);
  float under = 1. - smoothstep(-6., 26., max(edge.x, edge.y));
  up *= 1. - .93 * under * hush * (1. - lifted);
  tail = b.xy - a.xy;
  float len = length(tail);
  float most = 240. + res.y * .1;
  if (len > most) { tail *= most / len; len = most; }
  half2 = max(vec2(a.z, a.z * high) * .5, vec2(.55));
  float margin = half2.x + 1.5 + min(half2.x * (.8 + 2.4 * min(1., glow)), 64.);
  vec2 dir = len > .5 ? tail / len : vec2(1., 0.);
  vec2 side = vec2(-dir.y, dir.x);
  float along = corner.x < 0. ? -margin : len + margin;
  at = dir * along + side * corner.y * margin;
  // The company mark: six tiles of ember, and the picked one white-hot.
  float signed = smoothstep(2.35, 2.9, now.x);
  vec3 official = mod(idx, 7.) > 5.5 ? hot : ember;
  // A tile off the disc burns in full ember; on the mark nothing glows.
  tint = vec4(mix(mix(ink.rgb, ember, lifted), official, signed), up);
  glow = mix(glow, -.2, signed);
  hollow = ink.a * (1. - lifted) * (1. - signed);
  vec2 px = a.xy + at;
  // Two passes: the tiles on the board lie over all the others.
  if ((lifted > 0. ? 1. : 0.) != front) up = 0.;
  gl_Position = up < .004 ? vec4(2., 2., 0., 1.)
    : vec4(px / res * vec2(2., -2.) + vec2(-1., 1.), 0., 1.);
}`;

const TILES_F = /* glsl */ `#version 300 es
precision highp float;
uniform float ratio;
in vec2 at;
in vec2 half2;
in vec2 tail;
in vec4 tint;
in float hollow;
in float glow;
out vec4 paint;
void main() {
  vec2 d = abs(at) - half2;
  float box = max(d.x, d.y);
  float aa = .75 / ratio;
  float body = 1. - smoothstep(-aa, aa, box);
  float line = max(.9, half2.x * .26);
  body *= mix(1., smoothstep(-line - aa, -line + aa, box), hollow);
  float halo = exp(-length(max(d, 0.)) / (min(half2.x * .55, 15.) + .6)) * (1. - body);
  halo *= .1 + .5 * min(glow, 1.2);
  float len = length(tail);
  float trail = 0.;
  if (len > 1.5) {
    vec2 dir = tail / len;
    float u = dot(at, dir) / len;
    float off = abs(at.x * dir.y - at.y * dir.x);
    float thick = half2.x * (1. - .75 * clamp(u, 0., 1.));
    trail = step(0., u) * pow(1. - clamp(u, 0., 1.), 1.7)
      * (1. - smoothstep(thick - aa, thick + aa, off)) * (1. - body) * .75;
  }
  // The body covers what is behind it; light only adds.
  paint = vec4(tint.rgb * (body + halo + trail), body) * tint.a;
}`;

const LINES_V = /* glsl */ `#version 300 es
precision highp float;
layout(location=0) in vec4 seat;
layout(location=1) in vec2 hoop;
${PLACE}
uniform vec4 now;
uniform vec4 calm;
uniform float hush;
out float up;
void main() {
  float high;
  vec4 a = place(vec4(seat.xy, .5, 1.), hoop, 0., now, high);
  vec2 edge = max(calm.xy - a.xy, a.xy - calm.zw);
  float under = 1. - smoothstep(-6., 26., max(edge.x, edge.y));
  up = a.w * (1. - smoothstep(1.2, 1.45, now.x)) * smoothstep(.5, 1., now.y)
    * (1. - now.z) * (1. - .9 * under * hush);
  gl_Position = vec4(a.xy / res * vec2(2., -2.) + vec2(-1., 1.), 0., 1.);
}`;
const LINES_F = /* glsl */ `#version 300 es
precision mediump float;
uniform vec3 ink;
in float up;
out vec4 paint;
void main() { paint = vec4(ink * up * .5, 0.); }`;

/* The light between the disc and the scoreboard. */
const BEAM_V = /* glsl */ `#version 300 es
precision highp float;
layout(location=0) in vec2 corner;
out vec2 uv;
void main() { uv = corner * .5 + .5; gl_Position = vec4(corner, 0., 1.); }`;
const BEAM_F = /* glsl */ `#version 300 es
precision highp float;
uniform vec2 res;
uniform vec4 disc;
uniform vec4 board; // left, right, top, bottom
uniform float seconds;
uniform float power;
uniform float flash;
in vec2 uv;
out vec4 paint;
const vec3 EMBER = vec3(1., .48, .1);
const vec3 HOT = vec3(1., .86, .66);
float hash(float n) { return fract(sin(n * 91.7) * 43758.5); }
void main() {
  vec2 p = vec2(uv.x, 1. - uv.y) * res;
  vec3 c = vec3(0.);
  // The lens in the middle of the disc.
  vec2 e = (p - disc.xy) / (disc.z * vec2(.3, .3 * disc.w + .02));
  float lens = exp(-dot(e, e) * 1.5);
  c += mix(EMBER, HOT, lens) * lens * (.5 + .5 * flash);
  vec2 g = (p - disc.xy) / (disc.z * vec2(1.5, .9));
  c += EMBER * exp(-dot(g, g) * 2.2) * .13;
  // The cone: narrow at the lens, as wide as the board at its foot, and on
  // up behind it, fading.
  float up = (disc.y - p.y) / max(1., disc.y - board.w);
  if (up > 0.) {
    float middle = mix(disc.x, (board.x + board.y) * .5, min(up, 1.));
    float wide = mix(disc.z * .2, (board.y - board.x) * .52, min(up, 1.));
    float x = (p.x - middle) / wide;
    float edge = 1. - smoothstep(.72, 1.02, abs(x));
    float rim = exp(-pow((abs(x) - .93) / .045, 2.));
    float tall = smoothstep(0., .22, up) * (up < 1. ? mix(1., .42, up)
      : .42 * (1. - smoothstep(0., 1., (up - 1.) * (disc.y - board.w) / max(1., board.w - board.z))));
    float scan = .72 + .28 * step(.5, fract((p.y + seconds * 22.) / 5.));
    float sweep = exp(-pow((fract(up * .45 - seconds * .16) - .5) / .035, 2.)) * .5;
    // Sparks rise in their own columns.
    float col = floor((x * .5 + .5) * 26.);
    float rise = fract(up * .8 - seconds * (.1 + .16 * hash(col)) + hash(col + 7.));
    float spark = smoothstep(.985, 1., rise) * step(.45, hash(col + 3.)) * edge;
    c += EMBER * (edge * .1 + rim * .15) * tall * scan * (1. + flash * 1.6);
    c += HOT * (sweep * edge * .11 + spark * .5) * tall;
  }
  // Grain under one step of colour, so the glow does not show its steps.
  c += (hash(dot(p, vec2(.129898, .78233))) - .5) / 255.;
  paint = vec4(max(c * power, 0.), 0.);
}`;

type Uniforms = Record<string, WebGLUniformLocation | null>;

function program(gl: WebGL2RenderingContext, vertex: string, pixel: string) {
  const made = gl.createProgram()!;
  for (const [kind, text] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, pixel],
  ] as const) {
    const shader = gl.createShader(kind)!;
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    gl.attachShader(made, shader);
    if (
      !gl.getShaderParameter(shader, gl.COMPILE_STATUS) &&
      !gl.isContextLost()
    )
      throw new Error(gl.getShaderInfoLog(shader) ?? "shader");
  }
  gl.linkProgram(made);
  const at: Uniforms = {};
  const many = gl.getProgramParameter(made, gl.ACTIVE_UNIFORMS) as number;
  for (let i = 0; i < many; i += 1) {
    const { name } = gl.getActiveUniform(made, i)!;
    at[name.replace("[0]", "")] = gl.getUniformLocation(made, name);
  }
  return { made, at };
}

/** Starts the picture; null when this browser cannot draw it. */
export function fly(
  paper: HTMLCanvasElement,
  { tiles, pitch }: ReturnType<typeof seats>,
  pilot: Pilot,
) {
  const context = paper.getContext("webgl2", {
    antialias: false,
    powerPreference: "high-performance",
  });
  if (!context) return null;
  const gl = context;
  const n = tiles.length;
  let parts;
  try {
    parts = {
      beam: program(gl, BEAM_V, BEAM_F),
      lines: program(gl, LINES_V, LINES_F),
      tiles: program(gl, TILES_V, TILES_F),
    };
  } catch (error) {
    console.error("front door picture:", error);
    return null;
  }

  const attribute = (
    at: number,
    size: number,
    data: Float32Array,
    each = 0,
    usage: number = gl.STATIC_DRAW,
  ) => {
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, usage);
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, size, gl.FLOAT, false, 0, 0);
    if (each) gl.vertexAttribDivisor(at, each);
    return buffer;
  };
  const corners = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
  const screen = gl.createVertexArray();
  gl.bindVertexArray(screen);
  attribute(0, 2, corners);

  // A line where each report's band ends, and a hoop of the tunnel for each.
  const rings = Array.from({ length: HOOPS }, (_, r) => {
    const lanes = tiles.filter((t) => t.band === r).map((t) => t.far);
    return lanes.length ? Math.max(...lanes) + pitch * 0.75 : 0;
  }).filter(Boolean);
  const STEPS = 96;
  const lineSeats = new Float32Array(rings.length * (STEPS + 1) * 4);
  const lineHoops = new Float32Array(rings.length * (STEPS + 1) * 2);
  rings.forEach((far, r) => {
    for (let s = 0; s <= STEPS; s += 1) {
      const k = r * (STEPS + 1) + s;
      const turn = (s / STEPS) * TURN;
      lineSeats.set([far, turn, 0, 0], k * 4);
      lineHoops.set([r, turn], k * 2);
    }
  });
  const lines = gl.createVertexArray();
  gl.bindVertexArray(lines);
  attribute(0, 4, lineSeats);
  attribute(1, 2, lineHoops);

  const all = gl.createVertexArray();
  gl.bindVertexArray(all);
  attribute(0, 2, corners);
  const seat = new Float32Array(n * 4);
  const ink = new Float32Array(n * 4);
  const more = new Float32Array(n * 4);
  tiles.forEach((tile, i) => {
    seat.set([tile.far, tile.turn, hash(i), 1], i * 4);
    ink.set([...inkRgb01(tile.ink), tile.hollow ? 1 : 0], i * 4);
    const hoop = Math.floor(i / HOOP);
    more.set([hoop, ((i % HOOP) / HOOP) * TURN, -1, tile.band], i * 4);
  });
  const seatBuffer = attribute(1, 4, seat, 1, gl.DYNAMIC_DRAW);
  attribute(2, 4, ink, 1);
  const moreBuffer = attribute(3, 4, more, 1, gl.DYNAMIC_DRAW);
  gl.bindVertexArray(null);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  // The page's own ground shows through.
  gl.clearColor(0, 0, 0, 0);

  let [W, H, ratio, most] = [0, 0, 1, 2];
  let frame = 0;
  let seen = true;
  let before = 0;
  let at = -1;
  let speed = 0;
  let seconds = 0;
  let stirred = performance.now();
  const born = performance.now();
  let warped = 0;
  let wave = { x: 0, y: 0, start: -1e9 };
  const pointer = { x: 0, y: 0 };
  const lean = { x: 0, y: 0 };
  /** The rows on the board now, and the ones on their way back. */
  let up: number[] = [];
  let down: number[] = [];
  let swapped = born + INTRO_MS * 0.42;
  let landed: boolean[] = [];
  let band = -1;
  const lift = new Float32Array(LIFTS * 2 * 4);
  let slow = 0;
  let drawn = "";

  function size() {
    const box = paper.getBoundingClientRect();
    ratio = Math.min(most, window.devicePixelRatio || 1);
    [W, H] = [box.width, box.height];
    const [wide, high] = [Math.round(W * ratio), Math.round(H * ratio)];
    if (paper.width === wide && paper.height === high) return;
    paper.width = wide;
    paper.height = high;
    drawn = "";
  }

  const tick = (time: number) => {
    frame = 0;
    if (!seen || gl.isContextLost()) return;
    const still = prefersReducedMotion();
    const passed = Math.min(50, Math.max(1, time - before)) / 1000;
    before = time;
    const target = pilot.at();
    const old = at;
    if (still) at = Math.round(target);
    else if (at < 0 || Math.abs(target - at) < 0.0004) at = target;
    else at += (target - at) * (1 - Math.exp(-passed * 11));
    const pace = still
      ? 0
      : 1 - clamp((time - stirred - AWAKE_MS) / SLOWING_MS);
    speed += ((old < 0 ? 0 : (at - old) / passed) - speed) * 0.35;
    if (Math.abs(speed) < 0.002) speed = 0;
    seconds += passed * pace;
    const soft = 1 - Math.exp(-passed * 5);
    lean.x += ((still ? 0 : pointer.x) - lean.x) * soft;
    lean.y += ((still ? 0 : pointer.y) - lean.y) * soft;
    const arrive = still ? 1 : clamp((time - born) / INTRO_MS);
    const leave = warped && !still ? clamp((time - warped) / WARP_MS) : 0;
    const swap = still ? 9 : (time - swapped) / SWAP_MS;
    const age = (time - wave.start) / 1000;
    const settling =
      Math.abs(pointer.x - lean.x) + Math.abs(pointer.y - lean.y) > 0.004;
    const moving =
      at !== target ||
      speed !== 0 ||
      arrive < 1 ||
      (leave > 0 && leave < 1) ||
      swap < 2 ||
      age < 1.6 ||
      settling ||
      pace > 0;
    const state = [at, W, H, up, band, still, lean.x.toFixed(3)].join();
    if (moving || state !== drawn) {
      draw(arrive, leave, swap, age, still);
      drawn = state;
    }
    if (at !== old) pilot.onMove(at);
    // A machine that cannot keep up gets fewer pixels, not fewer frames.
    if (arrive >= 1 && !document.hidden) {
      slow += ((passed > 0.03 ? 1 : 0) - slow) * 0.04;
      if (slow > 0.6 && most > 1) {
        most = 1;
        slow = 0;
        size();
      }
    }
    if (moving) frame = requestAnimationFrame(tick);
  };

  function draw(
    arrive: number,
    leave: number,
    swap: number,
    age: number,
    still: boolean,
  ) {
    const plan = pilot.plan();
    const focal = Math.max(W, H) * 1.05;
    const { disc, board, wall, mark } = plan;
    // Tiles on the wall: as large as lets all of them in.
    let pitchWall = Math.sqrt((wall.width * wall.height) / n);
    let columns = Math.floor(wall.width / pitchWall);
    while (Math.ceil(n / columns) * (wall.width / columns) > wall.height)
      columns += 1;
    pitchWall = wall.width / columns;

    const now = [at, arrive, leave, seconds];
    const shutter = still ? 0 : 0.036;
    const was = [
      at - speed * shutter,
      Math.max(0, arrive - (arrive < 1 ? (shutter * 1000) / INTRO_MS : 0)),
      Math.max(0, leave - (leave ? (shutter * 1000) / WARP_MS : 0)),
      seconds,
    ];

    // The rows' tiles: up out of the disc, one after the other, and back.
    lift.fill(0);
    const stay = 1 - ease(clamp((at - 0.06) / 0.4));
    const follow = ease(clamp(at / 0.78));
    const leaves = 1 - ease(clamp((at - 1.24) / 0.34));
    for (let row = 0; row < LIFTS; row += 1) {
      const head = plan.heads[row];
      const t = ease(clamp(swap * 1.35 - row * 0.12));
      if (head && up[row] !== undefined) {
        const here = still || t >= 1;
        if (here !== (landed[row] ?? false)) {
          landed[row] = here;
          pilot.onLand(row, here);
        }
        const one = row === 0;
        const to = one ? plan.tile : head;
        const go = one ? follow : 0;
        lift.set(
          [
            head.x + (to.x - head.x) * go,
            head.y + (to.y - head.y) * go,
            head.side + (to.side - head.side) * go,
            t * (one ? leaves : stay),
          ],
          row * 4,
        );
      }
      if (head && down[row] !== undefined)
        lift.set(
          [head.x, head.y, head.side, stay * (1 - ease(clamp(swap * 2.2)))],
          (LIFTS + row) * 4,
        );
    }

    const near = Math.round(at);
    const calm = plan.calm[near];
    const hush = clamp(1 - (Math.abs(at - near) - 0.2) / 0.25);

    gl.viewport(0, 0, paper.width, paper.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const share = (u: Uniforms) => {
      gl.uniform2f(u.res, W, H);
      gl.uniform1f(u.focal, focal);
      gl.uniform4f(u.disc, disc.x, disc.y, disc.reach, disc.flat);
      gl.uniform4f(u.wall, wall.left, wall.top, pitchWall, columns);
      gl.uniform3f(u.mark, mark.x, mark.y, mark.tile);
      gl.uniform2f(u.lean, lean.x, lean.y);
      gl.uniform4fv(u.now, now);
      gl.uniform4f(u.calm, calm.left, calm.top, calm.right, calm.bottom);
      gl.uniform1f(u.hush, hush);
    };

    const first = 1 - ease(clamp(at / 0.42));
    if (first > 0.01) {
      const { made, at: u } = parts!.beam;
      gl.useProgram(made);
      gl.bindVertexArray(screen);
      gl.uniform2f(u.res, W, H);
      gl.uniform4f(u.disc, disc.x, disc.y, disc.reach, disc.flat);
      gl.uniform4f(u.board, board.left, board.right, board.top, board.bottom);
      gl.uniform1f(u.seconds, seconds);
      gl.uniform1f(u.flash, still ? 0 : Math.exp(-Math.max(0, swap) * 2.4));
      gl.uniform1f(
        u.power,
        first * ease(clamp((arrive - 0.3) / 0.4)) * (1 - leave),
      );
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    if (at < 1.5) {
      const { made, at: u } = parts!.lines;
      gl.useProgram(made);
      gl.bindVertexArray(lines);
      share(u);
      gl.uniform3f(u.ink, ...inkRgb01(LINE_MARK));
      for (let ring = 0; ring < rings.length; ring += 1)
        gl.drawArrays(gl.LINE_STRIP, ring * (STEPS + 1), STEPS + 1);
    }
    const { made, at: u } = parts!.tiles;
    gl.useProgram(made);
    gl.bindVertexArray(all);
    share(u);
    gl.uniform4fv(u.was, was);
    gl.uniform4fv(u.lift, lift);
    gl.uniform3f(u.wave, wave.x, wave.y, still || age > 1.6 ? 0 : age);
    gl.uniform1f(u.band, band);
    gl.uniform1f(u.pulse, still || swap > 2 ? 0 : Math.max(0, swap * 0.5));
    gl.uniform1f(u.ratio, ratio);
    gl.uniform3f(u.hot, ...inkRgb01(EMBER_RAMP[0]));
    gl.uniform3f(u.ember, ...inkRgb01(EMBER_RAMP[2]));
    // The side of a tile on the disc follows the disc's reach.
    const side = disc.reach * pitch * 0.64;
    if (seat[3] !== side) {
      for (let i = 3; i < seat.length; i += 4) seat[i] = side;
      gl.bindBuffer(gl.ARRAY_BUFFER, seatBuffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, seat);
    }
    for (const front of [0, 1]) {
      gl.uniform1f(u.front, front);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    }
  }

  const start = () => {
    if (frame || document.hidden) return;
    before = performance.now() - 16;
    frame = requestAnimationFrame(tick);
  };
  const stir = () => {
    stirred = performance.now();
    start();
  };
  const move = (event: PointerEvent) => {
    if (event.pointerType === "mouse") {
      pointer.x = (event.clientX / window.innerWidth) * 2 - 1;
      pointer.y = (event.clientY / window.innerHeight) * 2 - 1;
    }
    stir();
  };
  const touch = (event: PointerEvent) => {
    const box = paper.getBoundingClientRect();
    wave = {
      x: event.clientX - box.left,
      y: event.clientY - box.top,
      start: performance.now(),
    };
    stir();
  };
  const lost = (event: Event) => {
    event.preventDefault();
    paper.hidden = true;
    for (let row = 0; row < LIFTS; row += 1) pilot.onLand(row, true);
  };
  const eye = new IntersectionObserver(([part]) => {
    seen = part.isIntersecting;
    if (seen) start();
  });
  eye.observe(paper);
  const room = new ResizeObserver(() => {
    size();
    start();
  });
  room.observe(paper);
  paper.addEventListener("webglcontextlost", lost);
  window.addEventListener("scroll", stir, { passive: true });
  window.addEventListener("pointermove", move, { passive: true });
  window.addEventListener("pointerdown", touch, { passive: true });
  window.addEventListener("keydown", stir);
  document.addEventListener("visibilitychange", stir);
  size();
  start();

  return {
    wake: start,
    /** Puts these tiles on the board, and sends the ones before them home. */
    show(squares: number[], ring: number) {
      down = up;
      up = squares;
      band = ring;
      if (down.length || performance.now() > born + INTRO_MS)
        swapped = performance.now();
      landed = [];
      for (let i = 0; i < n; i += 1) more[i * 4 + 2] = -1;
      down.forEach((square, row) => (more[square * 4 + 2] = LIFTS + row));
      up.forEach((square, row) => (more[square * 4 + 2] = row));
      gl.bindBuffer(gl.ARRAY_BUFFER, moreBuffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, more);
      drawn = "";
      stir();
    },
    /** Dives through the picture, on the way to another page. */
    warp(on: boolean) {
      warped = on ? performance.now() : 0;
      drawn = "";
      stir();
    },
    stop() {
      cancelAnimationFrame(frame);
      eye.disconnect();
      room.disconnect();
      paper.removeEventListener("webglcontextlost", lost);
      window.removeEventListener("scroll", stir);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerdown", touch);
      window.removeEventListener("keydown", stir);
      document.removeEventListener("visibilitychange", stir);
    },
  };
}

/*
 * The site's own small renderer (WebGL 2): columns of smoked glass on a
 * polished honeycomb floor, points of light, cells and lines, each drawn as
 * many copies of one shape in one call and seen through one lens (lens.ts).
 * A library would weigh more than the whole page.
 *
 * What is lit is told by its ink alone: a mark in ember or cream gives light,
 * a mark in a darker ink is dark glass that only catches it. The floor takes
 * its light from the marks that stand on it, and mirrors them.
 *
 * A solid has one number for its form, and every value between is a shape on
 * the way: 0 a tile (the company mark, and nothing else), 1 a honeycomb
 * column, 2 a point of light.
 */
import { GROUND, inkRgb01 } from "../lib/inks";
import { GLSL, LIGHT_GLSL, compile, createLens } from "./lens";
import type { Plate, Program } from "./lens";

export type Mat4 = Float32Array;

export interface Camera {
  /** World to clip space, column by column. */
  view: Mat4;
  /** Unit vector from the scene to the eye, and where the eye is. */
  eye: [number, number, number];
  from: [number, number, number];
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
  floor?: Floor;
  /** What is sharp: this far from the eye, give or take `reach`. */
  focus?: { at: number; reach: number; blur: number };
  seconds?: number;
  /** How strongly light spreads: 1 as it is meant to be. */
  glow?: number;
  /** How far the corners sink into the dark: 0 leaves every colour as it is. */
  edge?: number;
}
/** The polished honeycomb the marks stand on. */
export interface Floor {
  y: number;
  /** Half the width of a cell. */
  half: number;
  /** How present it is, 0 to 1. */
  power: number;
  /** How well it mirrors, 0 to 1. */
  gloss: number;
  /** How plainly its cells are drawn; at 0 it is one black mirror. */
  seams: number;
  /** How far the light of one mark reaches over it. */
  spread: number;
  /** A light held over it, by the pointer. */
  lamp?: { x: number; z: number; power: number };
  /** Rings of light: where they began, and how many seconds ago. */
  waves?: readonly { x: number; z: number; age: number }[];
}
const WAVES = 3;

/** Numbers per copy in each batch. */
export const BLOCK = 14; // x y z, w h d, r g b, filled, flat, turn, form, lay
export const [TILE_FORM, COLUMN_FORM, DOT_FORM] = [0, 1, 2];
/** `facing`: 0 lies on the floor, 1 stands across the x axis, 2 across z. */
export const CELL = 10; // x y z, half width, r g b, fill, rim, facing
export const LINE = 12; // x y z, x y z, r g b, alpha, width, dash (below 0: it tapers off)
export const GLOW = 8; // x y z, radius, r g b, alpha

export interface Batch {
  data: Float32Array;
  count: number;
}
export const batch = (size: number, most: number): Batch => ({
  data: new Float32Array(size * most),
  count: 0,
});

const HEAD = `${GLSL}
uniform vec3 uHaze; // distance, reach, strength
uniform vec3 uGround;
uniform vec3 uFocus; // distance, reach, blur
uniform vec4 uFloor; // y, half a cell, power, gloss
uniform vec3 uFrom; // where the eye is
uniform vec4 uLit; // the part of the floor that is lit: x z, x z
uniform sampler2D uLight;
float haze(float w) {
  return uHaze.z * smoothstep(-0.35, 1.0, (w - uHaze.x) / uHaze.y);
}
float blurAt(float w) {
  return clamp(abs(w - uFocus.x) / uFocus.y - .12, 0., 1.) * uFocus.z;
}
float lightAt(vec2 xz) {
  // Many lights together are brighter than one, but never blinding.
  return 1. - exp(-textureLod(uLight, (xz - uLit.xy) / (uLit.zw - uLit.xy), 0.).r * 1.15);
}
${LIGHT_GLSL}
// The light that prints as this very ink; an ink above one is brighter still.
vec3 asInk(vec3 ink) {
  vec3 c = linear(ink);
  float most = max(max(c.r, c.g), max(c.b, 1e-4));
  float t = min(most, .9), b = .59 * t - .03, a = 2.51 - 2.43 * t;
  return c / most * (b + sqrt(b * b + .56 * a * t)) / (2. * a) * max(1., most);
}
const vec3 EMBER = vec3(1., .185, .014);
const vec3 HOT = vec3(1., .3, .055);
// What the glass mirrors: a dark room with one long warm window, low on a side.
vec3 room(vec3 d) {
  float low = exp(-pow(max(d.y - .02, 0.) * 5.5, 1.3));
  float side = smoothstep(-.9, .9, d.x * .8 - d.z * .6);
  return EMBER * low * (.05 + .55 * side * side)
    + vec3(1., .5, .28) * .05 * smoothstep(.55, .95, d.y);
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
uniform float uMirror;
out vec3 vPlace;
out vec3 vOff;
out vec3 vWorld;
out float vFar; // on a dot: from its middle (0) to its edge (1)
flat out vec3 vInk;
flat out vec4 vLook; // filled, flat, form, the light it gives
flat out vec3 vSize;
flat out float vNear; // the light on the floor round its foot
out float vW;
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
  vec3 disc = ((right * ring.x + cross(uEye, right) * ring.y) * ball.x + uEye) * 0.5 * iSize.x;
  vOff = mix(turn * lay * (vPlace * iSize), disc, round_);
  vWorld = iAt + vOff;
  if (uMirror < 0.) { vWorld.y = 2. * uFloor.x - vWorld.y; vOff.y = -vOff.y; }
  vFar = ball.x;
  gl_Position = uView * vec4(vWorld, 1.);
  vW = gl_Position.w;
  vInk = iInk;
  vec3 light = linear(iInk);
  float lit = smoothstep(.62, .95, max(light.r, max(light.g, light.b))) * iLook.x;
  vLook = vec4(iLook.xy, iForm.x, lit);
  vSize = iSize;
  vNear = uFloor.z > 0. ? lightAt(iAt.xz) * uFloor.z : 0.;
}`;
const BLOCK_FRAG = `${HEAD}
in vec3 vPlace;
in vec3 vOff;
in vec3 vWorld;
in float vFar;
flat in vec3 vInk;
flat in vec4 vLook;
flat in vec3 vSize;
flat in float vNear;
in float vW;
uniform vec3 uEye;
uniform float uMirror;
out vec4 ink;
float px(float d) { return d / max(fwidth(d), 1e-5); }
void main() {
  float round_ = clamp(vLook.z - 1., 0., 1.);
  vec3 n = normalize(cross(dFdx(vOff), dFdy(vOff)));
  vec3 to = normalize(uFrom - vWorld);
  if (dot(n, to) < 0.) n = -n;
  float filled = vLook.x, lit = vLook.w;
  vec3 own = asInk(vInk);

  // How far to the nearest hard edge of a tile or a column.
  vec2 a = abs(vPlace.xz);
  bool six = vLook.z > 0.5;
  float slant = a.x * 0.5 + a.y * 0.8660254;
  float reach = six ? max(a.x, slant) : max(a.x, a.y);
  // Along the side it is on, from the middle of that side.
  float along = six ? (a.x > slant ? a.y : abs(a.y * 0.5 - a.x * 0.8660254)) : min(a.x, a.y);
  float corner = (six ? 0.2886751 : 0.5) - along;
  float wide = max(min(vSize.x, vSize.z), 1e-3);
  float wall = 0.5 - reach, cap = 0.5 - abs(vPlace.y);
  bool top = px(cap) < px(wall);

  // The polished edge between two faces tilts, and catches the light.
  float bevel = top ? 1. - smoothstep(0., .07, wall) : 1. - smoothstep(0., .07, cap * vSize.y / wide);
  vec3 m = top ? normalize(n + normalize(vec3(vPlace.x, 0., vPlace.z) + 1e-4) * bevel * .8)
    : normalize(n + vec3(0., uMirror, 0.) * bevel * .8);
  float see = clamp(dot(m, to), 0., 1.);
  float fresnel = .035 + .965 * pow(1. - see, 5.);
  vec3 dark = room(reflect(-to, m)) * fresnel * 1.35;

  // Smoked glass: the light sits in the head and sinks down inside it.
  float below = max(cap, 0.) * vSize.y / wide;
  if (vPlace.y * uMirror * uMirror < 0.) below = (0.5 - vPlace.y) * vSize.y / wide;
  float head = exp(-below * .5), core = exp(-below * 1.5), tail = exp(-below * .16);
  float line = 1. - smoothstep(.7, 1.8, px(corner));
  float thick = smoothstep(2., 9., px(corner) + px(.2886751 - corner));
  vec3 hue = mix(linear(vInk), vec3(1.), .0);
  vec3 hot = hue + vec3(0., .115, .041);
  vec3 side = hot * 6. * core + hue * (1.5 * head + .05 * tail) * (.4 + .9 * pow(1. - see, 3.))
    + hue * line * mix(.35, 1., thick) * (1.8 * head + .6 * tail);
  float r = length(vPlace.xz) * 1.8;
  vec3 cap_ = mix(hot * 9., hue * 5., smoothstep(.1, 1., r));
  vec3 glass = dark + (top ? cap_ : side) * lit;
  // Dark glass keeps its own ink in its edges, so it is still seen.
  float edges = 1. - smoothstep(1., 2., min(max(px(wall), px(cap)), max(px(wall), px(corner))));
  glass += hue * (1. - lit) * (edges * mix(.3, 1., thick) * (.14 + .22 * vNear) + (top ? .05 : .01)) * filled;
  // Light from the floor climbs up it.
  float foot = max((vWorld.y - uFloor.x) * uMirror, 0.) / wide;
  if (!top) glass += EMBER * vNear * exp(-foot * .8) * .16;
  // Nothing but an outline where nothing is known.
  glass = mix(uGround + hue * edges * .9, glass, filled);

  // The company mark: its own two colours, lit evenly from within.
  vec3 tile = own * mix(.42, 1.12, pow(max(dot(n, uEye), 0.), 2.)) * filled;
  vec3 solid = six ? glass : mix(tile, glass, smoothstep(0., .5, vLook.z));
  solid = mix(solid, own, max(vLook.y, 0.));

  // A point of light, or a ring where nothing is known.
  float ring = 1. - smoothstep(1.2, 2.2, px(1. - vFar));
  vec3 dot_ = mix(uGround + own * ring, (own + vec3(0., .16, .08) * lit) * mix(1., 4.2 - 3. * vFar, lit), filled);
  vec3 light = mix(solid, dot_, round_);
  if (uMirror < 0.) light *= exp(-foot * (six ? .1 : .16));
  ink = expose(mix(light, uGround, haze(vW)), blurAt(vW));
}`;

const FLOOR_VERT = `${HEAD}
uniform mat4 uView;
out vec3 vWorld;
out float vW;
void main() {
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  vWorld = vec3(q.x, 0., q.y) * uHaze.y * 5. + vec3(0., uFloor.x, 0.);
  gl_Position = uView * vec4(vWorld, 1.);
  vW = gl_Position.w;
}`;
const FLOOR_FRAG = `${HEAD}
in vec3 vWorld;
in float vW;
uniform vec3 uEye;
uniform vec4 uSize; // the canvas in its own pixels, seconds, spread
uniform vec4 uLamp; // x, z, power, and how plainly the cells are drawn
uniform vec3 uWaves[${WAVES}];
uniform sampler2D uGlass;
out vec4 ink;
float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
void main() {
  vec2 g = vWorld.xz, q = g / (2. * uFloor.y);
  // Which cell, and how far from its edge.
  vec2 r = vec2(1., 1.7320508), h = r * .5;
  vec2 a = mod(q, r) - h, b = mod(q - h, r) - h, v = dot(a, a) < dot(b, b) ? a : b, id = q - v;
  vec2 s = abs(v);
  float slant = dot(s, vec2(.5, .8660254)), d = .5 - max(s.x, slant);
  vec2 dir = s.x > slant ? vec2(sign(v.x), 0.) : vec2(sign(v.x) * .5, sign(v.y) * .8660254);
  vec3 to = normalize(uFrom - vWorld);
  float px = max(length(dFdx(q)), length(dFdy(q))) * .75;
  // Too far off to tell one cell from the next, it is an even sheen.
  float fine = 1. - smoothstep(.06, .26, px);
  float seam = mix(.08, clamp((.022 - d) / max(px, .012) + .5, 0., 1.), fine) * uLamp.w;
  float slope = smoothstep(.13, .02, d) * fine * uLamp.w;
  float luck = mix(.5, hash(floor(id * 2. + .5)), uLamp.w);
  vec3 n = normalize(vec3(dir.x * slope * .8 + (luck - .5) * .03, 1., dir.y * slope * .8 + (fract(luck * 9.) - .5) * .03));
  vec2 cell = id * 2. * uFloor.y;
  float L = lightAt(g), C = lightAt(cell), e = uSize.w * .09;
  vec2 fall = vec2(lightAt(g + vec2(e, 0.)) - lightAt(g - vec2(e, 0.)), lightAt(g + vec2(0., e)) - lightAt(g - vec2(0., e)));
  // The light the reader holds, and the rings that run out over the floor.
  vec2 off = (cell - uLamp.xy) / (uSize.w * .55);
  float held = exp(-dot(off, off)) * uLamp.z, crest = 0.;
  for (int i = 0; i < ${WAVES}; i += 1) {
    if (uWaves[i].z <= 0.) continue;
    float at = (length(cell - uWaves[i].xy) - uWaves[i].z * uHaze.y * 1.1) / (uSize.w * .3);
    crest += exp(-at * at) * exp(-uWaves[i].z * 1.5);
  }
  float beat = pow(.5 + .5 * sin(uSize.z * .5 + luck * 40.), 14.);
  float fresnel = .04 + .96 * pow(1. - clamp(dot(n, to), 0., 1.), 5.);
  vec3 light = room(reflect(-to, n)) * fresnel * .3;
  light += EMBER * max(dot(n.xz, fall), 0.) * 1.6;
  light += EMBER * (C * .01 * (.4 + 1.2 * luck) + (held * .035 + crest * .05) * (.5 + luck) + beat * .012 * (.2 + C));
  light += mix(EMBER, HOT, clamp(L - .5, 0., 1.)) * seam * (L * L * .85 + L * .06 + .005 + held * .4 + crest * .8);
  float gloss = clamp(.18 + fresnel * 2.4, 0., .95) * (.75 + .5 * luck) * uFloor.w;
  vec3 seen = textureLod(uGlass, gl_FragCoord.xy / uSize.xy + n.xz * .05, 1.2 + luck * 1.6).rgb;
  light += seen / (1.02 - min(max(seen.r, max(seen.g, seen.b)), .9)) * gloss * (1. - seam);
  // It ends in the dark, never in an edge.
  float gone = smoothstep(.55, 1.7, length(g) / uHaze.y);
  light = mix(light, vec3(0.), max(gone, 1. - uFloor.z));
  ink = expose(uGround + light, blurAt(vW));
}`;
// The light of every mark, laid on the floor as a soft spot under it.
const SPOT_VERT = `${HEAD}
layout(location=2) in vec3 iAt;
layout(location=3) in vec3 iSize;
layout(location=4) in vec3 iInk;
layout(location=5) in vec3 iLook;
uniform float uSpread;
out vec2 vCorner;
flat out float vPower;
void main() {
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  vCorner = q;
  vec3 light = linear(iInk);
  float lifted = max(iAt.y - iSize.y * .5 - uFloor.x, 0.) / uSpread;
  vPower = smoothstep(.62, .95, max(light.r, max(light.g, light.b))) * iLook.x * exp(-lifted * 2.)
    * smoothstep(0., .02, iSize.y / uSpread);
  gl_Position = vec4((iAt.xz + q * uSpread - uLit.xy) / (uLit.zw - uLit.xy) * 2. - 1., 0., 1.);
}`;
const SPOT_FRAG = `${HEAD}
in vec2 vCorner;
flat in float vPower;
out vec4 ink;
void main() {
  float far = dot(vCorner, vCorner) * 6.5;
  ink = vec4(vPower * (exp(-far) * .5 + exp(-far * 5.2) * .35) * step(far, 6.5));
}`;

const CELL_VERT = `${HEAD}
layout(location=0) in vec2 corner;
layout(location=1) in vec4 iAt; // x y z, half width
layout(location=2) in vec3 iInk;
layout(location=3) in vec3 iLook; // fill, rim, facing
uniform mat4 uView;
out vec2 vPlace;
flat out vec3 vInk;
flat out vec2 vLook;
out float vHaze;
void main() {
  vPlace = corner * vec2(1.04, 1.2);
  vec2 at = vPlace * iAt.w;
  vec3 off = iLook.z < 0.5 ? vec3(at.x, 0., at.y) : iLook.z < 1.5 ? vec3(0., at.x, at.y) : vec3(at.y, at.x, 0.);
  gl_Position = uView * vec4(iAt.xyz + off, 1.);
  vInk = asInk(iInk);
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
  float body = inside * vLook.x * (0.35 + 0.65 * reach * reach);
  float alpha = max(body, line * vLook.y) * (1. - vHaze) * seen;
  if (alpha < 0.004) discard;
  ink = vec4(expose(vInk * (1. + vLook.x), 0.).rgb, alpha);
}`;

const LINE_VERT = `${HEAD}
layout(location=0) in vec2 corner; // 0..1 along, -1..1 across
layout(location=1) in vec3 iFrom;
layout(location=2) in vec3 iTo;
layout(location=3) in vec4 iInk;
layout(location=4) in vec2 iPen; // width, dash
uniform mat4 uView;
uniform vec4 uSize;
out vec4 vInk;
out vec3 vAt; // along and across it in px, and the depth both are held against
flat out vec3 vPen; // half its width, dash, length
out float vHaze;
void main() {
  vec4 a = uView * vec4(iFrom, 1.);
  vec4 b = uView * vec4(iTo, 1.);
  vec2 pa = a.xy / a.w * uSize.xy * 0.5;
  vec2 pb = b.xy / b.w * uSize.xy * 0.5;
  vec2 along = pb - pa;
  float len = length(along);
  vec2 side = len > 0.001 ? vec2(-along.y, along.x) / len : vec2(0.);
  vec4 at = mix(a, b, corner.x);
  // A px wider than it is, so that its edge can be soft.
  float across = corner.y * (iPen.x * .5 + 1.);
  at.xy += side * across * 2. / uSize.xy * at.w;
  gl_Position = at;
  vAt = vec3(corner.x * len, across, 1.) * at.w;
  vPen = vec3(iPen.x * .5, iPen.y, len);
  vInk = vec4(expose(asInk(iInk.rgb), 0.).rgb, iInk.a);
  vHaze = haze(at.w);
}`;
const LINE_FRAG = `${HEAD}
in vec4 vInk;
in vec3 vAt;
flat in vec3 vPen;
in float vHaze;
out vec4 ink;
void main() {
  vec2 at = vAt.xy / vAt.z;
  if (vPen.y > 0. && fract(at.x / (vPen.y * 2.)) > 0.5) discard;
  float left = vPen.y < 0. ? 1. - clamp(at.x / max(vPen.z, 1e-3), 0., 1.) : 1.;
  // Never thinner than the canvas can show: it gets fainter instead.
  float one = max(length(vec2(dFdx(at.y), dFdy(at.y))), 1e-4), half_ = vPen.x * left;
  float seen = clamp((max(half_, one * .5) - abs(at.y)) / one + .5, 0., 1.) * min(1., half_ / (one * .5));
  ink = vec4(vInk.rgb, vInk.a * left * seen * (1. - vHaze));
}`;

const GLOW_VERT = `${HEAD}
layout(location=0) in vec2 corner;
layout(location=1) in vec4 iAt; // x y z radius
layout(location=2) in vec4 iInk;
uniform mat4 uView;
uniform vec4 uSize;
out vec2 vCorner;
out vec4 vInk;
void main() {
  gl_Position = uView * vec4(iAt.xyz, 1.);
  float near = uHaze.x / gl_Position.w;
  gl_Position.xy += corner * iAt.w * near * 2. / uSize.xy * gl_Position.w;
  vCorner = corner;
  vInk = vec4(linear(iInk.rgb), iInk.a * (1. - haze(gl_Position.w)));
}`;
const GLOW_FRAG = `${HEAD}
in vec2 vCorner;
in vec4 vInk;
out vec4 ink;
void main() {
  float far = 1. - min(1., length(vCorner));
  ink = vec4(vInk.rgb * vInk.a * far * far * far * .5, 0.);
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
    antialias: false,
    depth: false,
    powerPreference: "high-performance",
  });
  if (!gl) return null;

  interface Kit extends Program {
    vao: WebGLVertexArrayObject;
    copies: WebGLBuffer;
    corners: number;
    /** Whether the corners are read through a list of which comes next. */
    listed: boolean;
    size: number;
  }
  type Name = "blocks" | "large" | "cells" | "lines" | "glows";
  let kits: Record<Name, Kit>;
  let floor: Program;
  let spot: Program;
  /** The light on the floor, and what the floor mirrors. */
  let light: Plate;
  let glass: Plate;
  let dark: Plate;
  const lens = createLens(gl);

  const kit = (
    vert: string,
    frag: string,
    shape: Float32Array,
    shapeParts: number[],
    copyParts: number[],
    order?: Uint16Array,
  ): Kit => {
    const made = compile(gl, vert, frag);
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
    return {
      ...made,
      vao,
      copies,
      corners: order ? order.length : shape.length / sum(shapeParts),
      listed: Boolean(order),
      size: sum(copyParts),
    };
  };
  const ground = inkRgb01(GROUND);
  /** The ground as light: what prints as GROUND. */
  const under = ground.map((part) => {
    const t = Math.max(1e-4, part ** 2.2);
    const [a, b] = [2.51 - 2.43 * t, 0.59 * t - 0.03];
    return (b + Math.sqrt(b * b + 0.56 * a * t)) / (2 * a);
  }) as [number, number, number];
  const build = () => {
    const strip = new Float32Array([0, -1, 1, -1, 1, 1, 0, -1, 1, 1, 0, 1]);
    const quad = new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]);
    const solid = ({ shape, order }: ReturnType<typeof skin>) =>
      kit(BLOCK_VERT, BLOCK_FRAG, shape, [4, 2], [3, 3, 3, 3, 2], order);
    kits = {
      large: solid(skin(96, 36)),
      blocks: solid(skin()),
      cells: kit(CELL_VERT, CELL_FRAG, quad, [2], [4, 3, 3]),
      lines: kit(LINE_VERT, LINE_FRAG, strip, [2], [3, 3, 4, 2]),
      glows: kit(GLOW_VERT, GLOW_FRAG, quad, [2], [4, 4]),
    };
    floor = compile(gl, FLOOR_VERT, FLOOR_FRAG);
    spot = compile(gl, SPOT_VERT, SPOT_FRAG);
    light = lens.plate(256, 256, true);
    dark = lens.plate(1, 1, true);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
  };
  build();

  let [wide, high, ratio, smooth] = [1, 1, 1, true];
  const size = () => {
    if (!lens.resize(canvas.width, canvas.height, ratio, smooth)) return;
    const [w, h] = [canvas.width >> 1, canvas.height >> 1].map((px) =>
      Math.max(1, px),
    );
    glass = lens.plate(w, h);
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      gl.LINEAR_MIPMAP_LINEAR,
    );
    lens.depth(w, h, 0);
  };

  /** What every program is told about the camera. */
  let lit = [0, 0, 1, 1];
  const tell = (
    { at }: Program,
    { view, eye, from, far, reach, haze, floor: ground_, focus }: Camera,
  ) => {
    gl.uniformMatrix4fv(at.uView, false, view);
    gl.uniform3f(at.uEye, ...eye);
    gl.uniform3f(at.uFrom, ...from);
    gl.uniform3f(at.uHaze, far, reach, haze);
    gl.uniform3f(at.uGround, ...under);
    gl.uniform3f(
      at.uFocus,
      focus?.at ?? far,
      focus?.reach ?? 1e6,
      focus?.blur ?? 0,
    );
    gl.uniform4f(
      at.uFloor,
      ground_?.y ?? -1e6,
      ground_?.half ?? 1,
      ground_?.power ?? 0,
      ground_?.gloss ?? 0,
    );
    gl.uniform4f(at.uLit, lit[0], lit[1], lit[2], lit[3]);
    if (at.uLight) lens.read(0, at.uLight, ground_?.power ? light : dark);
  };
  const fill = (kit: Kit, { data, count }: Batch) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, kit.copies);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      data.subarray(0, count * kit.size),
      gl.DYNAMIC_DRAW,
    );
  };
  const draw = (
    kit: Kit,
    batch: Batch,
    camera: Camera,
    { mirror = 1, filled = false } = {},
  ) => {
    if (!batch.count) return;
    gl.useProgram(kit.program);
    gl.bindVertexArray(kit.vao);
    if (!filled) fill(kit, batch);
    tell(kit, camera);
    gl.uniform4f(kit.at.uSize, wide, high, 0, 0);
    gl.uniform1f(kit.at.uMirror, mirror);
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
        batch.count,
      );
    else gl.drawArraysInstanced(gl.TRIANGLES, 0, kit.corners, batch.count);
  };

  /** The light the marks lay on the floor, and their likeness in it. */
  const prepare = (scene: Scene, camera: Camera, at: Floor) => {
    const reach = camera.reach * 1.5;
    lit = [-reach, -reach, reach, reach];
    const { blocks, large } = kits;
    lens.onto(light);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(spot.program);
    tell({ ...spot, at: { ...spot.at, uLight: null } }, camera);
    gl.uniform1f(spot.at.uSpread, at.spread);
    for (const [kit, batch] of [
      [blocks, scene.blocks],
      [large, scene.large],
    ] as const) {
      if (!batch?.count) continue;
      gl.bindVertexArray(kit.vao);
      fill(kit, batch);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, batch.count);
    }
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    lens.onto(glass);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (at.gloss > 0) {
      const again = { mirror: -1, filled: true };
      draw(blocks, scene.blocks, camera, again);
      if (scene.large) draw(large, scene.large, camera, again);
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, glass.tex);
    gl.generateMipmap(gl.TEXTURE_2D);
  };
  const lay = (camera: Camera, at: Floor) => {
    gl.useProgram(floor.program);
    gl.bindVertexArray(lens.bare());
    tell(floor, camera);
    lens.read(1, floor.at.uGlass!, glass);
    const { width, height } = canvas;
    gl.uniform4f(floor.at.uSize, width, height, camera.seconds ?? 0, at.spread);
    const { x, z, power } = at.lamp ?? { x: 0, z: 0, power: 0 };
    gl.uniform4f(floor.at.uLamp, x, z, power, at.seams);
    gl.uniform3fv(
      floor.at.uWaves,
      Array.from({ length: WAVES }, (_, i) => at.waves?.[i]).flatMap((ring) =>
        ring ? [ring.x, ring.z, ring.age] : [0, 0, 0],
      ),
    );
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  const lost = (event: Event) => event.preventDefault();
  const again = () => {
    lens.build();
    build();
    size();
  };
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", again);
  return {
    /** `fine` smooths every edge; a slow machine goes without. */
    resize(w: number, h: number, px: number, fine = true) {
      [wide, high, ratio, smooth] = [w, h, px, fine];
      canvas.width = Math.round(w * px);
      canvas.height = Math.round(h * px);
    },
    draw(scene: Scene, camera: Camera) {
      if (gl.isContextLost()) return;
      size();
      const under_ =
        camera.floor && camera.floor.power > 0.004 ? camera.floor : null;
      gl.depthMask(true);
      if (under_) prepare(scene, camera, under_);
      lens.open(
        under.map((part) => part / (1 + Math.max(...under))),
        0,
      );
      gl.disable(gl.BLEND);
      draw(kits.blocks, scene.blocks, camera);
      if (scene.large) draw(kits.large, scene.large, camera);
      // After them, so it is only worked out where it is seen.
      if (under_) lay(camera, under_);
      const over = () =>
        gl.blendFuncSeparate(
          gl.SRC_ALPHA,
          gl.ONE_MINUS_SRC_ALPHA,
          // What is drawn here is sharp, whatever lies behind it.
          gl.ZERO,
          gl.ONE_MINUS_SRC_ALPHA,
        );
      gl.enable(gl.BLEND);
      over();
      gl.depthMask(false);
      draw(kits.blocks, scene.panels, camera);
      if (scene.cells) draw(kits.cells, scene.cells, camera);
      draw(kits.lines, scene.walls, camera);
      draw(kits.lines, scene.threads, camera);
      gl.blendFunc(gl.ONE, gl.ONE);
      draw(kits.glows, scene.glows, camera);
      gl.depthMask(true);
      lens.close({
        glow: camera.glow,
        seconds: camera.seconds,
        edge: camera.edge,
      });
    },
    dispose() {
      canvas.removeEventListener("webglcontextlost", lost);
      canvas.removeEventListener("webglcontextrestored", again);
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
  /** The point of the room that stands there; its middle if not said. */
  aim: readonly [number, number, number] = [0, 0, 0],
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
  // The floor runs on well past the room, on both sides.
  const [near, end] = [Math.max(far * 0.04, far - reach * 5), far + reach * 5];
  const [sx, sy] = [(lens * size.h) / size.w, lens];
  const [ox, oy] = [(centre.x / size.w) * 2 - 1, 1 - (centre.y / size.h) * 2];
  const [zz, zw] = [
    (end + near) / (end - near),
    (-2 * end * near) / (end - near),
  ];
  // For p from the aim: w = far - eye·p, x = sx right·p + ox w, y = sy up·p + oy w.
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
  for (let row = 0; row < 4; row += 1)
    for (let i = 0; i < 3; i += 1) view[12 + row] -= view[i * 4 + row] * aim[i];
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
  const from = eye.map((part, i) => part * far + aim[i]) as typeof eye;
  return { view, eye, from, far, reach, haze, project };
}
export interface Point {
  x: number;
  y: number;
  /** Bigger than 1 in front of the room's centre. */
  near: number;
}

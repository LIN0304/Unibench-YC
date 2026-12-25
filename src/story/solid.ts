/*
 * The marks as things with weight (WebGL 2): every dot a lit ball, every cell
 * a block of honeycomb with sides that run back into the dark, in front of a
 * wall of cells. The eye stands before the picture, and only its place moves:
 * so a mark's face is always exactly where its figure says, and the names on
 * the page need no projection. On the way between two pictures the whole
 * board turns. player.ts says where everything is; nothing here knows why.
 */
import { GROUND, inkRgb01 } from "../lib/inks";

/** Where the reader stands, and what lights the room. All in px, y down. */
export interface Look {
  W: number;
  H: number;
  /** Canvas pixels per px. */
  ratio: number;
  /** The point the sides run towards, and how far the eye is. */
  eye: { x: number; y: number; far: number };
  /** The board's own turn about the middle of the stage, in radians. */
  yaw: number;
  pitch: number;
  lamp: { x: number; y: number; power: number };
  /** The passing light: how far across it is, 0 to 1, or -1. */
  sweep: number;
  /** Left of this and above it are words: the wall is dimmer there. */
  quiet: { x: number; y: number };
  /** How present the wall is, and what it goes by. */
  wall: number;
  seconds: number;
  /** How far the page has scrolled past it, in px. */
  scroll: number;
  /** x, y, seconds since: where the reader touched. */
  waves: readonly { x: number; y: number; age: number }[];
}

const HEAD = `#version 300 es
precision highp float;
uniform vec2 uSize;
uniform vec3 uEye;
uniform vec4 uTurn; // cos and sin of yaw, then of pitch
vec3 turned(vec3 p) {
  p.xz = vec2(uTurn.x * p.x + uTurn.y * p.z, uTurn.x * p.z - uTurn.y * p.x);
  p.yz = vec2(uTurn.z * p.y - uTurn.w * p.z, uTurn.w * p.y + uTurn.z * p.z);
  return p;
}
`;
const PLACE = `
vec3 board(vec3 p) {
  vec3 pivot = vec3(uSize * 0.5, 0.);
  p = turned(p - pivot) + pivot;
  p.z = min(p.z, uEye.z * 0.96);
  return p;
}
vec4 seen(vec3 p) {
  vec2 at = uEye.xy + (p.xy - uEye.xy) * uEye.z / (uEye.z - p.z);
  return vec4(at.x / uSize.x * 2. - 1., 1. - at.y / uSize.y * 2., clamp(-p.z / 3000., -1., 1.), 1.);
}
`;

const MARK_VERT = `${HEAD}${PLACE}
layout(location=0) in vec3 skin; // cos, sin, ring
layout(location=1) in vec4 iAt; // x, y, width, height
layout(location=2) in vec4 iForm; // nearness, form (-1 tile, 0 cell, 1 dot), thickness in px, full
layout(location=3) in vec4 iInk;
layout(location=4) in vec2 iSpin; // about x, about y
// Rings from the middle of the face over its edge to the back.
const float OUT[7] = float[7](0., .84, .84, 1., 1., 1., 0.);
const float DOT_OUT[7] = float[7](0., .7, .7, 1., 1., 1., 1.);
const float DOT_UP[7] = float[7](.5, .357, .357, 0., 0., 0., 0.);
out vec3 vAt;
out vec3 vNormal;
out vec3 vPlace; // ring, how far back, how round
flat out vec4 vInk;
flat out float vHole;
void main() {
  int ring = int(skin.z);
  float round_ = max(iForm.y, 0.);
  float turn = atan(skin.y, skin.x);
  vec2 a = abs(skin.xy);
  bool tile = iForm.y < 0.;
  float reach = tile ? .5 / max(a.x, a.y) : .5 / max(a.y, a.x * .8660254 + a.y * .5);
  float side = tile ? floor(turn / 1.5707963 + .5) * 1.5707963 : (floor(turn / 1.0471976) + .5) * 1.0471976;
  vec2 out_ = normalize(mix(vec2(cos(side), sin(side)), skin.xy, round_));
  float edge = min(.07, 2.4 / iAt.w) * iAt.w;
  float up = ring < 3 ? 0. : ring < 5 ? -edge : -iForm.z;
  vec3 at = vec3(skin.xy * mix(reach * OUT[ring], .5 * DOT_OUT[ring], round_) * iAt.zw, mix(up, DOT_UP[ring] * iAt.z, round_));
  vec3 flat_ = ring < 2 ? vec3(0., 0., 1.) : ring < 4 ? vec3(out_ * .72, .69) : ring < 6 ? vec3(out_, 0.) : vec3(0., 0., -1.);
  vec3 ball = vec3(skin.xy * DOT_OUT[ring], DOT_UP[ring] * 2.);
  vec3 normal = normalize(mix(flat_, ball, round_));
  float angle = length(iSpin);
  if (angle > 1e-3) {
    vec3 k = vec3(iSpin / angle, 0.);
    float c = cos(angle), s = sin(angle);
    at = at * c + cross(k, at) * s + k * dot(k, at) * (1. - c);
    normal = normal * c + cross(k, normal) * s + k * dot(k, normal) * (1. - c);
  }
  // Nearer, and yet at the same place on the page.
  float small = 1. - iForm.x;
  vec3 middle = vec3(uEye.xy + (iAt.xy - uEye.xy) * small, uEye.z * iForm.x);
  vAt = board(middle + at * small);
  // A ball looks round from everywhere, so it is laid out facing the eye.
  vAt = mix(vAt, board(middle) + vec3(at.xy * small, 0.), round_);
  vNormal = turned(normal);
  gl_Position = seen(vAt);
  vPlace = vec3(mix(OUT[ring], DOT_OUT[ring], round_), ring < 5 ? 0. : 1., round_);
  vInk = iInk;
  float line = max(1.1, iAt.w * .12) * 2. / iAt.w;
  vHole = iForm.w > .5 ? -1. : max(.2, 1. - line);
}`;
const MARK_FRAG = `${HEAD}
in vec3 vAt;
in vec3 vNormal;
in vec3 vPlace;
flat in vec4 vInk;
flat in float vHole;
uniform vec4 uLamp; // x, y, height, power
uniform float uSweep;
uniform vec3 uGround;
out vec4 ink;
void main() {
  float soft = fwidth(vPlace.x);
  float cover = vHole < 0. ? 1. : max(smoothstep(vHole - soft, vHole + soft, vPlace.x), step(.001, vPlace.y));
  if (cover < .02) discard;
  vec3 n = normalize(vNormal);
  vec3 eye = normalize(vec3(uEye.xy - vAt.xy, uEye.z - vAt.z));
  // Inside a hollow one the light falls on its far walls.
  if (dot(n, eye) < 0.) n = -n * .4;
  float key = max(dot(n, vec3(-.32, -.71, .63)), 0.);
  vec3 to = uLamp.xyz - vAt;
  float near = uLamp.w / (1. + dot(to.xy, to.xy) / 230000.);
  to = normalize(to);
  float lamp = max(dot(n, to), 0.) * near;
  float shine = pow(max(dot(n, normalize(to + eye)), 0.), 34.) * near;
  float gloss = pow(max(dot(n, normalize(vec3(-.32, -.71, .63) + eye)), 0.), 30.);
  float face = clamp(n.z, 0., 1.);
  float light = mix(.12, .7, face * face) + .34 * key + .3 * lamp;
  light *= 1. - .62 * vPlace.y * (1. - vPlace.z);
  vec3 lit = vInk.rgb * light + (vInk.rgb * .7 + .09) * (gloss * mix(.22, .9, vPlace.z) + shine * .4);
  float band = ((vAt.x + vAt.y * .5) / (uSize.x + uSize.y * .5) - uSweep * 1.3 + .15) / .05;
  if (uSweep >= 0.) lit += (.25 + vInk.rgb * vec3(.75, 1., 1.1)) * exp(-band * band) * .5 * face;
  ink = vec4(mix(uGround, lit, vInk.a), 1.) * cover;
}`;

const LIGHT_VERT = `${HEAD}${PLACE}
layout(location=0) in vec2 corner;
layout(location=1) in vec4 iFrom; // x, y, and where it came from
layout(location=2) in vec4 iInk;
layout(location=3) in vec2 iPen; // half width, 1 for a streak
out vec2 vCorner;
flat out vec4 vInk;
flat out float vStreak;
void main() {
  vec4 a = seen(board(vec3(iFrom.xy, 0.)));
  vec4 b = seen(board(vec3(iFrom.zw, 0.)));
  vec2 way = (b.xy - a.xy) * uSize;
  float far = length(way);
  vec2 along = far > .01 ? way / far : vec2(1., 0.);
  vec2 off = iPen.y > .5
    ? along * (corner.x * .5 + .5) * far + vec2(-along.y, along.x) * corner.y * iPen.x * 2.
    : corner * iPen.x * 2.;
  gl_Position = vec4(a.xy + off / uSize, 0., 1.);
  vCorner = corner;
  vInk = iInk;
  vStreak = iPen.y;
}`;
const LIGHT_FRAG = `${HEAD}
in vec2 vCorner;
flat in vec4 vInk;
flat in float vStreak;
out vec4 ink;
void main() {
  float glow = 1. - min(1., length(vCorner));
  float tail = (.5 - vCorner.x * .5) * (1. - vCorner.y * vCorner.y);
  float light = vStreak > .5 ? tail * tail : glow * glow * glow;
  ink = vec4(vInk.rgb * vInk.a * light, 0.);
}`;

const WALL_VERT = `${HEAD}
layout(location=0) in vec2 corner;
void main() { gl_Position = vec4(corner, .999, 1.); }`;
const WALL_FRAG = `${HEAD}
uniform float uRatio;
uniform vec4 uLamp;
uniform vec3 uWall; // how present, seconds, scrolled
uniform vec2 uQuiet;
uniform vec3 uWaves[3];
out vec4 ink;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec2 px = vec2(gl_FragCoord.x / uRatio, uSize.y - gl_FragCoord.y / uRatio);
  // Back along the line of sight to the wall, which turns with the board.
  vec3 pivot = vec3(uSize * .5, 0.);
  vec3 from = vec3(uEye.xy, uEye.z) - pivot;
  vec3 way = vec3(px - uEye.xy, -uEye.z);
  mat3 turn = mat3(turned(vec3(1., 0., 0.)), turned(vec3(0., 1., 0.)), turned(vec3(0., 0., 1.)));
  from = from * turn;
  way = way * turn;
  vec2 at = from.xy + way.xy * (-420. - from.z) / way.z + vec2(0., uWall.z * .3);
  const float a = 27.;
  vec2 s = vec2(3.4641016, 2.) * a;
  vec2 p = mod(at, s) - s * .5;
  vec2 q = mod(at - s * .5, s) - s * .5;
  vec2 g = dot(p, p) < dot(q, q) ? p : q;
  vec2 cell = at - g;
  float edge = a - max(abs(g.y), abs(g.x) * .8660254 + abs(g.y) * .5);
  float one = length(vec2(dFdx(at.y), dFdy(at.y)));
  float line = 1. - smoothstep(one * .2, one * 1.5, edge - 1.);
  vec2 centre = cell + pivot.xy - vec2(0., uWall.z * .3);
  vec2 to = (centre - uLamp.xy) / 330.;
  float lamp = exp(-dot(to, to)) * uLamp.w;
  float own = hash(floor(cell / a + .5));
  float beat = pow(.5 + .5 * sin(uWall.y * .5 + own * 40.), 14.);
  float crest = 0.;
  for (int i = 0; i < 3; i += 1) {
    if (uWaves[i].z <= 0.) continue;
    float far = (length(centre - uWaves[i].xy) - uWaves[i].z * 760.) / 70.;
    crest += exp(-far * far) * exp(-uWaves[i].z * 2.2);
  }
  vec2 rim = min(px, uSize - px) / (uSize * vec2(.16, .2));
  float room = clamp(rim.x, 0., 1.) * clamp(rim.y, 0., 1.);
  room *= mix(.3, 1., smoothstep(uQuiet.y - 90., uQuiet.y + 40., px.y)) * mix(.3, 1., smoothstep(uQuiet.x - 130., uQuiet.x, px.x + 1.));
  float light = line * (.07 + .2 * lamp + .5 * crest)
    + smoothstep(0., 9., edge) * (.018 * own + (.035 + .1 * own) * lamp + .05 * beat + .22 * crest);
  vec3 hot = mix(vec3(1., .4, .08), vec3(1., .66, .34), crest);
  ink = vec4(hot * light * room * uWall.x + (hash(px) - .5) / 340., 0.);
}`;

const RINGS = 7;
const ROUND = 24;
/** Numbers per copy. */
const MARK = 14;
const LIGHT = 10;

const inks = new Map<string, [number, number, number]>();
const rgb = (hex: string) => {
  let own = inks.get(hex);
  if (!own) inks.set(hex, (own = inkRgb01(hex)));
  return own;
};

/** A growing list of copies. */
function copies(size: number) {
  let data = new Float32Array(size * 256);
  let count = 0;
  return {
    clear: () => void (count = 0),
    count: () => count,
    data: () => data.subarray(0, count * size),
    add(...numbers: number[]) {
      if ((count + 1) * size > data.length) {
        const more = new Float32Array(data.length * 2);
        more.set(data);
        data = more;
      }
      data.set(numbers, count * size);
      count += 1;
    },
  };
}

export function createSolids(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    antialias: true,
    premultipliedAlpha: true,
    powerPreference: "high-performance",
  });
  if (!gl) return null;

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
    const at = new Map<string, WebGLUniformLocation | null>();
    return {
      made,
      at(name: string) {
        if (!at.has(name)) at.set(name, gl.getUniformLocation(made, name));
        return at.get(name)!;
      },
    };
  };
  type Program = ReturnType<typeof program>;
  let kit: {
    marks: Program;
    lights: Program;
    wall: Program;
    markSkin: WebGLVertexArrayObject;
    markCopies: WebGLBuffer;
    lightSkin: WebGLVertexArrayObject;
    lightCopies: WebGLBuffer;
    corners: number;
  };
  const build = () => {
    /** One shape's corners, and one buffer of copies beside them. */
    const skin = (shape: number[], own: number, parts: number[]) => {
      const vao = gl.createVertexArray()!;
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(shape), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, own, gl.FLOAT, false, 0, 0);
      const buffer = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      const stride = parts.reduce((a, b) => a + b, 0) * 4;
      let from = 0;
      parts.forEach((part, i) => {
        gl.enableVertexAttribArray(i + 1);
        gl.vertexAttribPointer(i + 1, part, gl.FLOAT, false, stride, from * 4);
        gl.vertexAttribDivisor(i + 1, 1);
        from += part;
      });
      gl.bindVertexArray(null);
      return [vao, buffer] as const;
    };
    const rings: number[] = [];
    for (let ring = 0; ring < RINGS; ring += 1)
      for (let i = 0; i < ROUND; i += 1) {
        const turn = (i / ROUND) * Math.PI * 2;
        rings.push(Math.cos(turn), Math.sin(turn), ring);
      }
    const order: number[] = [];
    // Two of the rings share a place: where a normal breaks, no strip joins.
    for (const ring of [0, 2, 4, 5])
      for (let i = 0; i < ROUND; i += 1) {
        const [a, b] = [ring * ROUND + i, ring * ROUND + ((i + 1) % ROUND)];
        if (ring) order.push(a, a + ROUND, b);
        if (ring < 5) order.push(b, a + ROUND, b + ROUND);
      }
    const [markSkin, markCopies] = skin(rings, 3, [4, 4, 4, 2]);
    gl.bindVertexArray(markSkin);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(
      gl.ELEMENT_ARRAY_BUFFER,
      new Uint16Array(order),
      gl.STATIC_DRAW,
    );
    gl.bindVertexArray(null);
    const quad = [-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1];
    const [lightSkin, lightCopies] = skin(quad, 2, [4, 4, 2]);
    kit = {
      marks: program(MARK_VERT, MARK_FRAG),
      lights: program(LIGHT_VERT, LIGHT_FRAG),
      wall: program(WALL_VERT, WALL_FRAG),
      markSkin,
      markCopies,
      lightSkin,
      lightCopies,
      corners: order.length,
    };
    gl.clearColor(0, 0, 0, 0);
  };
  build();

  const marks = copies(MARK);
  const lights = copies(LIGHT);
  const lost = (event: Event) => event.preventDefault();
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", build);

  const use = ({ made, at }: Program, look: Look) => {
    gl.useProgram(made);
    gl.uniform2f(at("uSize"), look.W, look.H);
    gl.uniform3f(at("uEye"), look.eye.x, look.eye.y, look.eye.far);
    gl.uniform4f(
      at("uTurn"),
      Math.cos(look.yaw),
      Math.sin(look.yaw),
      Math.cos(look.pitch),
      Math.sin(look.pitch),
    );
    gl.uniform4f(at("uLamp"), look.lamp.x, look.lamp.y, 260, look.lamp.power);
  };
  const fill = (buffer: WebGLBuffer, data: Float32Array) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
  };
  const ground = inkRgb01(GROUND);

  return {
    /** A mark, its middle at x, y; `form`: -1 a tile, 0 a cell, 1 a dot. */
    mark(
      x: number,
      y: number,
      w: number,
      h: number,
      form: number,
      ink: string,
      alpha: number,
      full: boolean,
      near = 0,
      spinX = 0,
      spinY = 0,
    ) {
      const [r, g, b] = rgb(ink);
      const thick = Math.min(90, 8 + Math.max(w, h));
      // What is larger stands nearer, so it covers what is behind it.
      const deep = Math.min(0.94, near + w / 2600);
      marks.add(
        ...[x, y, w, h, deep, form, thick, full ? 1 : 0],
        ...[r, g, b, alpha, spinX, spinY],
      );
    },
    /** A soft light round a place, or a streak from one to another. */
    glow(x: number, y: number, radius: number, ink: string, alpha: number) {
      lights.add(x, y, x, y, ...rgb(ink), alpha, radius, 0);
    },
    streak(
      x: number,
      y: number,
      fromX: number,
      fromY: number,
      half: number,
      ink: string,
      alpha: number,
    ) {
      lights.add(x, y, fromX, fromY, ...rgb(ink), alpha, half, 1);
    },
    /** Draws what was added since the last time, and forgets it. */
    draw(look: Look) {
      const [wide, high] = [look.W * look.ratio, look.H * look.ratio].map(
        Math.round,
      );
      if (canvas.width !== wide || canvas.height !== high) {
        canvas.width = wide;
        canvas.height = high;
      }
      if (!gl.isContextLost()) {
        gl.viewport(0, 0, wide, high);
        gl.depthMask(true);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.disable(gl.DEPTH_TEST);
        gl.bindVertexArray(kit.lightSkin);
        if (look.wall > 0) {
          const { at } = kit.wall;
          use(kit.wall, look);
          gl.uniform1f(at("uRatio"), look.ratio);
          gl.uniform3f(at("uWall"), look.wall, look.seconds, look.scroll);
          gl.uniform2f(at("uQuiet"), look.quiet.x, look.quiet.y);
          gl.uniform3fv(
            at("uWaves"),
            [0, 1, 2].flatMap((i) => {
              const wave = look.waves[i];
              return wave ? [wave.x, wave.y, wave.age] : [0, 0, 0];
            }),
          );
          gl.drawArrays(gl.TRIANGLES, 0, 6);
        }
        if (lights.count()) {
          use(kit.lights, look);
          fill(kit.lightCopies, lights.data());
          gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, lights.count());
        }
        if (marks.count()) {
          gl.disable(gl.BLEND);
          gl.enable(gl.DEPTH_TEST);
          gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
          use(kit.marks, look);
          gl.uniform1f(kit.marks.at("uSweep"), look.sweep);
          gl.uniform3f(kit.marks.at("uGround"), ...ground);
          gl.bindVertexArray(kit.markSkin);
          fill(kit.markCopies, marks.data());
          gl.drawElementsInstanced(
            gl.TRIANGLES,
            kit.corners,
            gl.UNSIGNED_SHORT,
            0,
            marks.count(),
          );
          gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
        }
        gl.bindVertexArray(null);
      }
      marks.clear();
      lights.clear();
    },
    dispose() {
      canvas.removeEventListener("webglcontextlost", lost);
      canvas.removeEventListener("webglcontextrestored", build);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
export type Solids = NonNullable<ReturnType<typeof createSolids>>;

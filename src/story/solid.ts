/*
 * The marks as lights (WebGL 2): every dot a point of light, hottest in its
 * middle, and every cell a block of honeycomb glass lit from inside, seen
 * through the same lens as the home page (src/space/lens.ts). The eye stands
 * before the picture, and only its place moves: so a mark's face is always
 * exactly where its figure says, and the names on the page need no
 * projection. On the way between two pictures the whole board turns, and what
 * flies close to the eye goes out of focus. player.ts says where everything
 * is; nothing here knows why.
 */
import { GLSL, LIGHT_GLSL, compile, createLens } from "../space/lens";
import type { Lens, Program } from "../space/lens";
import { inkRgb01 } from "../lib/inks";

/** Where the reader stands, and what lights the room. All in px, y down. */
export interface Look {
  W: number;
  H: number;
  /** Canvas pixels per px. */
  ratio: number;
  /** Whether there is time to smooth every edge. */
  fine: boolean;
  /** The point the sides run towards, and how far the eye is. */
  eye: { x: number; y: number; far: number };
  /** The board's own turn about the middle of the stage, in radians. */
  yaw: number;
  pitch: number;
  /** The light the reader holds. */
  lamp: { x: number; y: number; power: number };
  /** The passing light: how far across it is, 0 to 1, or -1. */
  sweep: number;
  seconds: number;
  /** x, y, seconds since: where the reader touched. */
  waves: readonly { x: number; y: number; age: number }[];
}
const WAVES = 3;

const HEAD = `${GLSL}
uniform vec2 uSize;
uniform vec3 uEye;
uniform vec4 uTurn; // cos and sin of yaw, then of pitch
vec3 turned(vec3 p) {
  p.xz = vec2(uTurn.x * p.x + uTurn.y * p.z, uTurn.x * p.z - uTurn.y * p.x);
  p.yz = vec2(uTurn.z * p.y - uTurn.w * p.z, uTurn.w * p.y + uTurn.z * p.z);
  return p;
}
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
${LIGHT_GLSL}
`;

const MARK_VERT = `${HEAD}
layout(location=0) in vec3 skin; // cos, sin, ring
layout(location=1) in vec4 iAt; // x, y, width, height
layout(location=2) in vec4 iForm; // nearness, form (-1 tile, 0 cell, 1 dot), thickness in px, full
layout(location=3) in vec4 iInk;
layout(location=4) in vec2 iSpin; // about x, about y
uniform vec4 uLamp; // x, y, power
uniform vec3 uWaves[${WAVES}];
// Rings from the middle of the face over its edge to the back.
const float OUT[7] = float[7](0., .8, .8, 1., 1., 1., 0.);
const float DOT_OUT[7] = float[7](0., .5, .5, 1., 1., 1., 1.);
out vec3 vAt;
out vec3 vNormal;
out vec3 vPlace; // ring, how far back, how round
flat out vec4 vInk;
flat out vec4 vLook; // width in px, 1 where it is an outline, blur, the light on it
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
  vec3 at = vec3(skin.xy * mix(reach * OUT[ring], .5 * DOT_OUT[ring], round_) * iAt.zw, up * (1. - round_));
  vec3 normal = ring < 2 ? vec3(0., 0., 1.) : ring < 4 ? vec3(out_ * .72, .69) : ring < 6 ? vec3(out_, 0.) : vec3(0., 0., -1.);
  float angle = length(iSpin) * (1. - round_);
  if (angle > 1e-3) {
    vec3 k = vec3(normalize(iSpin), 0.);
    float c = cos(angle), s = sin(angle);
    at = at * c + cross(k, at) * s + k * dot(k, at) * (1. - c);
    normal = normal * c + cross(k, normal) * s + k * dot(k, normal) * (1. - c);
  }
  // Nearer, and yet at the same place on the page.
  float small = 1. - iForm.x;
  vec3 middle = vec3(uEye.xy + (iAt.xy - uEye.xy) * small, uEye.z * iForm.x);
  vAt = board(middle + at * small);
  // A dot looks round from everywhere, so it is laid out facing the eye.
  vAt = mix(vAt, board(middle) + vec3(at.xy * small, 0.), round_);
  vNormal = turned(normal);
  gl_Position = seen(vAt);
  vPlace = vec3(mix(OUT[ring], DOT_OUT[ring], round_), ring < 5 ? 0. : 1., round_);
  vInk = vec4(linear(iInk.rgb), iInk.a);
  vec2 off = (iAt.xy - uLamp.xy) / 210.;
  float held = exp(-dot(off, off)) * uLamp.z;
  for (int i = 0; i < ${WAVES}; i += 1) {
    if (uWaves[i].z <= 0.) continue;
    float far = (length(iAt.xy - uWaves[i].xy) - uWaves[i].z * 760.) / 60.;
    held += exp(-far * far) * exp(-uWaves[i].z * 2.) * 1.6;
  }
  vLook = vec4(iAt.w, 1. - iForm.w, smoothstep(.1, .55, iForm.x), 1. + held);
}`;
const MARK_FRAG = `${HEAD}
in vec3 vAt;
in vec3 vNormal;
in vec3 vPlace;
flat in vec4 vInk;
flat in vec4 vLook;
uniform float uSweep;
out vec4 ink;
void main() {
  vec3 hue = vInk.rgb;
  // How much of a light it is: grey stays grey, orange burns.
  float most = max(hue.r, max(hue.g, hue.b));
  float lit = smoothstep(.34, .8, most) * smoothstep(.2, .6, most - hue.b);
  vec3 hot = hue + vec3(0., .13, .05) * lit;
  float r = vPlace.x;
  vec3 light;
  if (vLook.y > .5) {
    // An outline: nothing is known here.
    float wide = max(1.2, vLook.x * .1) * 2. / vLook.x, soft = fwidth(r);
    light = hue * 1.2 * smoothstep(1. - wide - soft, 1. - wide + soft, r) * (1. - .85 * vPlace.y);
  } else {
    vec3 n = normalize(vNormal);
    float key = max(dot(n, vec3(-.25, -.83, .5)), 0.);
    // Glass with the light inside it: bright in the middle of its face, a
    // clear edge above, and what is left of it runs back into the dark.
    vec3 face = mix(hot * (1. + 1.5 * lit), hue * (.8 + .16 * lit), smoothstep(.0, .95, r));
    face *= mix(.86, 1.08, key);
    if (r > .8) face = hue * (.5 + 1.1 * key * key);
    vec3 back = hue * (.05 + .34 * exp(-vPlace.y * 7.)) * (.5 + key);
    vec3 cell = vPlace.y > .001 ? back : face;
    // A point of light: a white-hot middle, and a rim that melts away.
    float rim = 1. - smoothstep(1. - max(fwidth(r) * 1.6, .1), 1., r);
    vec3 dot_ = mix(hue, mix(hot * 3.6, hue * .85, smoothstep(0., .8, r)), lit) * rim;
    light = mix(cell, dot_, vPlace.z);
  }
  float band = ((vAt.x + vAt.y * .5) / (uSize.x + uSize.y * .5) - uSweep * 1.3 + .15) / .05;
  if (uSweep >= 0.) light += (light * 2. + hot * .1) * exp(-band * band);
  ink = expose(light * vInk.a * vLook.w, vLook.z);
}`;

const LIGHT_VERT = `${HEAD}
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
  vInk = vec4(linear(iInk.rgb), iInk.a);
  vStreak = iPen.y;
}`;
const LIGHT_FRAG = `${HEAD}
in vec2 vCorner;
flat in vec4 vInk;
flat in float vStreak;
out vec4 ink;
void main() {
  float glow = 1. - min(1., length(vCorner));
  // A comet: bright and wide at its head, a hair at its end.
  float left = .5 - vCorner.x * .5;
  float across = abs(vCorner.y) / max(left, .04);
  float tail = left * left * (1. - smoothstep(.2, 1., across));
  float light = vStreak > .5 ? tail : glow * glow * glow;
  ink = vec4(vInk.rgb * vInk.a * light * .7, 0.);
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
    antialias: false,
    premultipliedAlpha: true,
    powerPreference: "high-performance",
  });
  if (!gl) return null;

  let lens: Lens | undefined;
  let kit: {
    marks: Program;
    lights: Program;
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
      marks: compile(gl, MARK_VERT, MARK_FRAG),
      lights: compile(gl, LIGHT_VERT, LIGHT_FRAG),
      markSkin,
      markCopies,
      lightSkin,
      lightCopies,
      corners: order.length,
    };
    if (lens) lens.build();
    else lens = createLens(gl);
  };
  build();

  const marks = copies(MARK);
  const lights = copies(LIGHT);
  const lost = (event: Event) => event.preventDefault();
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", build);

  const use = ({ program, at }: Program, look: Look) => {
    gl.useProgram(program);
    gl.uniform2f(at.uSize, look.W, look.H);
    gl.uniform3f(at.uEye, look.eye.x, look.eye.y, look.eye.far);
    gl.uniform4f(
      at.uTurn,
      Math.cos(look.yaw),
      Math.sin(look.yaw),
      Math.cos(look.pitch),
      Math.sin(look.pitch),
    );
  };
  const fill = (buffer: WebGLBuffer, data: Float32Array) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
  };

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
      const long = Math.max(w, h);
      // An empty cell is a frame, so it needs less depth than a full one.
      const thick = full
        ? Math.min(64, 6 + long * 0.6)
        : Math.min(16, 3 + long * 0.22);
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
      if (lens && !gl.isContextLost()) {
        lens.resize(wide, high, look.ratio, look.fine);
        lens.open([0, 0, 0]);
        gl.disable(gl.DEPTH_TEST);
        if (lights.count()) {
          gl.enable(gl.BLEND);
          gl.blendFunc(gl.ONE, gl.ONE);
          use(kit.lights, look);
          gl.bindVertexArray(kit.lightSkin);
          fill(kit.lightCopies, lights.data());
          gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, lights.count());
        }
        gl.disable(gl.BLEND);
        gl.enable(gl.DEPTH_TEST);
        if (marks.count()) {
          const { at } = kit.marks;
          use(kit.marks, look);
          gl.uniform1f(at.uSweep, look.sweep);
          gl.uniform4f(at.uLamp, look.lamp.x, look.lamp.y, look.lamp.power, 0);
          gl.uniform3fv(
            at.uWaves,
            Array.from({ length: WAVES }, (_, i) => {
              const wave = look.waves[i];
              return wave ? [wave.x, wave.y, wave.age] : [0, 0, 0];
            }).flat(),
          );
          gl.bindVertexArray(kit.markSkin);
          fill(kit.markCopies, marks.data());
          gl.drawElementsInstanced(
            gl.TRIANGLES,
            kit.corners,
            gl.UNSIGNED_SHORT,
            0,
            marks.count(),
          );
        }
        gl.bindVertexArray(null);
        lens.close({ seconds: look.seconds, edge: 0, clear: 1 });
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

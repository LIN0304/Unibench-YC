/*
 * The film's marks as solid things, in Three.js: every cell is a hexagonal
 * prism with a cut alloy edge and a faceted glass face, under one lamp that
 * throws a hard shadow. Between two scenes the cells leave the board, turn
 * over in the air and land in their new places, and the whole board swings
 * with the camera. No bloom, no halo: only light, edge and shadow.
 *
 * It paints the same sheets as marks.ts and stands behind the same few
 * functions, so a scene does not know which of the two draws it. One unit is
 * one CSS pixel, and a face lies in the plane of the words: a chart at rest
 * is exact to the pixel. The picture loads this file (and three.js) only
 * where the graphics chip can carry it; see `carries` below.
 */
import {
  AmbientLight,
  BackSide,
  BoxGeometry,
  BufferAttribute,
  Color,
  DirectionalLight,
  Fog,
  Group,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  MeshBasicMaterial,
  MeshDepthMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  NoToneMapping,
  PCFShadowMap,
  PMREMGenerator,
  PerspectiveCamera,
  PlaneGeometry,
  RGBADepthPacking,
  SRGBColorSpace,
  Scene,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderer,
} from "three";
import type {
  IUniform,
  Material,
  WebGLProgramParametersWithUniforms,
} from "three";
import type { Look, Painter } from "./marks";
import { MARKS, SPREAD, STRIDE, distanceOf } from "./sheet";

/** How wide the cut edge of a cell is, as a part of its half width. */
const CUT = 0.14;
/** The ground under the cells, and how far below them it lies. */
const GROUND = "#0b0806";
const BELOW = 5;

/* ---- One cell ------------------------------------------------------------ */
/**
 * Four rings of six corners: the front face, its cut edge, the wall, and the
 * same again behind, for a cell that turns over. `layer` says which ring a
 * corner is on; the shader puts it at the right depth for a cell's own size.
 */
function cellGeometry() {
  const [spot, facing, layer, part] = [[], [], [], []] as number[][];
  const corner = (i: number, far: number) => {
    const turn = (i * Math.PI) / 3 + Math.PI / 6;
    const long = (far * 2) / Math.sqrt(3);
    return [Math.cos(turn) * long, Math.sin(turn) * long] as const;
  };
  const add = (
    corners: (readonly [x: number, y: number, layer: number])[],
    normal: readonly [number, number, number],
    kind: number,
  ) => {
    for (const [x, y, z] of corners) {
      spot.push(x, y, 0);
      facing.push(...normal);
      layer.push(z);
      part.push(kind);
    }
  };
  for (let i = 0; i < 6; i += 1) {
    const turn = ((i + 1) * Math.PI) / 3;
    const [nx, ny] = [Math.cos(turn), Math.sin(turn)];
    const [a, b] = [corner(i, 1 - CUT), corner(i + 1, 1 - CUT)];
    const [c, d] = [corner(i, 1), corner(i + 1, 1)];
    // The face is six facets that lean out a little, like a cut stone.
    const lean = 0.17;
    add(
      [
        [0, 0, 0],
        [...a, 0],
        [...b, 0],
      ],
      [nx * lean, ny * lean, 1],
      0,
    );
    add(
      [
        [0, 0, 3],
        [...b, 3],
        [...a, 3],
      ],
      [nx * lean, ny * lean, -1],
      0,
    );
    const quad = (
      [p, q, r, s]: (readonly [number, number, number])[],
      normal: readonly [number, number, number],
      kind: number,
    ) => add([p, q, r, r, q, s], normal, kind);
    const cut = Math.SQRT1_2;
    quad(
      [
        [...a, 0],
        [...c, 1],
        [...b, 0],
        [...d, 1],
      ],
      [nx * cut, ny * cut, cut],
      1,
    );
    quad(
      [
        [...c, 1],
        [...c, 2],
        [...d, 1],
        [...d, 2],
      ],
      [nx, ny, 0],
      2,
    );
    quad(
      [
        [...c, 2],
        [...a, 3],
        [...d, 2],
        [...b, 3],
      ],
      [nx * cut, ny * cut, -cut],
      1,
    );
  }
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute(
    "position",
    new BufferAttribute(new Float32Array(spot), 3),
  );
  geometry.setAttribute(
    "normal",
    new BufferAttribute(new Float32Array(facing), 3),
  );
  geometry.setAttribute(
    "kind",
    new BufferAttribute(
      new Float32Array(layer.flatMap((z, i) => [z, part[i]])),
      2,
    ),
  );
  geometry.instanceCount = MARKS;
  return geometry;
}

/* ---- Where it stands: the same sum as in marks.ts and sheet.ts ----------- */
const POSE = `
attribute vec2 kind;
attribute vec4 a0, a1, a2, aOn, aOff, b0, b1, b2, bOn, bOff;
uniform vec2 size;
uniform float t, phase, dive, rise, time, lean, glint, far, held, up;
uniform vec4 clock;
uniform vec3 ball;
uniform vec2 laid;
varying vec4 vTone, vBack;
varying vec4 vCell;
varying vec3 vAt;
varying float vDown;
float ease(float v) { return v * v * v * (v * (v * 6. - 15.) + 10.); }
float luck(float i) { return fract(sin(i * 127.1 + 11.7) * 43758.5453); }
float part(float v, float a, float b) { return clamp((v - a) / (b - a), 0., 1.); }
vec3 spot(vec4 p, vec4 q) {
  if (q.z < 0.) return p.xyz;
  float s = fract(q.z + phase);
  return vec3(mix(p.x, q.x, s), mix(p.y, q.y, ease(s)), p.z * part(s, 0., .05) * part(s, 1., .95));
}
float turned(float when, float now, float turn) {
  return when < 0. ? 1. : clamp((now - when) / turn, 0., 1.);
}
mat3 about(vec3 u, float a) {
  float s = sin(a), c = cos(a), d = 1. - c;
  return mat3(d*u.x*u.x + c, d*u.x*u.y + u.z*s, d*u.z*u.x - u.y*s,
    d*u.x*u.y - u.z*s, d*u.y*u.y + c, d*u.y*u.z + u.x*s,
    d*u.z*u.x + u.y*s, d*u.y*u.z - u.x*s, d*u.z*u.z + c);
}
vec3 middle;
float r, deep, top, square;
mat3 turn;
// Two corners go to the middle of a side, the others out to four corners.
vec2 cornered(vec2 p) {
  float f = max(abs(p.x), abs(p.y) * .8660254);
  return mix(p, abs(p.x) < f * .5 ? vec2(0., sign(p.y) * f) : sign(p) * f, square);
}
vec3 facing(vec3 n) {
  return abs(n.y) > abs(n.x) * 1.01 ? mix(n, vec3(0., sign(n.y) * length(n.xy), n.z), square) : n;
}
void pose() {
  float i = float(gl_InstanceID);
  float own = ease(dive > .5 ? t : clamp(t * ${(1 + SPREAD).toFixed(2)} - (b2.w * .72 + luck(i) * .28) * ${SPREAD.toFixed(2)}, 0., 1.));
  vec3 a = spot(a0, a1), b = spot(b0, b1);
  vec2 way = b.xy - a.xy;
  float arc = dive > .5 ? 0. : sin(3.14159265 * own);
  vec2 c = a.xy + way * own + vec2(-way.y, way.x) * arc * (luck(i + 7.) - .5) * .5;
  float gone = min(length(way) / 260., 1.);
  r = mix(a.z, b.z, own);
  float onA = turned(a2.x, clock.x, clock.y), onB = turned(b2.x, clock.z, clock.w);
  float level = mix(a2.z > 0. ? a2.y * ease(onA) : 1., b2.z > 0. ? b2.y * ease(onB) : 1., own);
  float on = mix(a2.z > 0. ? 1. : onA, b2.z > 0. ? 1. : onB, own);
  float cells = own < .5 ? a2.z : b2.z;
  square = mix(step(a2.z, -.5), step(b2.z, -.5), own);
  float alpha = mix(a1.w, b1.w, own);
  bool behind = kind.x > 1.5;
  vTone = mix(aOn, bOn, own);
  vBack = mix(aOff, bOff, own);
  if (cells < .5 && (kind.y > 1.5 ? on < .5 : behind)) vTone = vBack;
  float grown = ease(clamp(rise * 1.7 - (c.x / size.x * .3 + luck(i + 3.) * .4), 0., 1.));
  float high = mix(a0.w, b0.w, own) * lean * grown * (1. + .09 * sin(time + c.x * .012 - c.y * .009));
  deep = clamp(r * 1.1, 2.5, 26.);
  // The light that runs over the picture is a wave in it: a cell it reaches
  // rises, leans to it and lies down again.
  float band = dot(c / size, vec2(.42, .9)) - glint;
  float wave = 1. - smoothstep(0., .075, abs(band));
  // It turns over by its own middle, and hops so that it clears the ground.
  float flip = 3.14159265 * (1. - ease(on));
  // On a long way it rolls once, over the line it flies along.
  float roll = 6.2831853 * own * step(.3, gone) * (1. - step(.5, dive));
  vec2 over = length(way) > 1. ? normalize(vec2(way.y, way.x)) : vec2(1., 0.);
  turn = about(vec3(over, 0.), roll) * about(vec3(1., 0., 0.), flip + .5 * wave * sign(band) * step(4., r));
  float keep = float(gl_InstanceID == int(held)) * up;
  top = high + sin(flip) * r + arc * gone * (70. + 90. * luck(i + 5.)) + wave * min(r, 12.) * .8 + keep * (8. + r * .35);
  // On a ball it faces outwards, and stands as high as the ball does there.
  float lies = mix(laid.x, laid.y, own);
  if (lies > 0.) {
    vec2 out2 = (c - ball.xy) * vec2(1., -1.) / ball.z;
    float up2 = sqrt(max(1. - dot(out2, out2), .02));
    turn = about(vec3(normalize(vec2(-out2.y, out2.x) + 1e-5), 0.), acos(min(up2, 1.)) * lies) * turn;
    top += up2 * ball.z * lies;
  }
  // A raised face would look wider apart than it is: seen from the front it
  // stands over its own place.
  middle = vec3((c - size * .5) * vec2(1., -1.), 0.);
  middle.xy *= mix(1. - top / far, 1., lean);
  deep += high;
  vCell = vec4(r, level, cells, alpha);
  if (r * alpha < .02) r = 0.;
}
vec3 placed(vec3 p) {
  float cut = r * ${CUT.toFixed(2)};
  float z = kind.x < .5 ? 0. : kind.x < 1.5 ? -cut : kind.x < 2.5 ? cut - deep : -deep;
  p.xy = cornered(p.xy);
  vAt = vec3(p.xy * r, kind.y);
  vDown = -z;
  vec3 q = vec3(p.xy * r, z);
  float hub = -min(deep, r * 1.1) * .5;
  return r > 0. ? middle + turn * (q - vec3(0., 0., hub)) + vec3(0., 0., hub + top) : vec3(0., 0., -9999.);
}`;

const SURFACE = `
varying vec4 vTone, vBack;
varying vec4 vCell;
varying vec3 vAt;
varying float vDown;
uniform float dpr;
vec4 tone;
float seam, metal;
vec2 inside;
float hexed(vec2 p) { p = abs(p); return max(p.x, p.x * .5 + p.y * .8660254); }
float luck(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void look() {
  float r = vCell.x, cells = vCell.z;
  tone = vTone;
  seam = 0.;
  inside = vec2(0.);
  if (cells > 0. && vAt.z < .5) {
    // A large cell is itself a comb. It fills from below, cell by cell.
    float w = 2. * r / cells;
    vec2 g = vec2(w, w * 1.7320508), u = vAt.xy * vec2(1., -1.);
    vec2 m = mod(u, g) - g * .5, n = mod(u - g * .5, g) - g * .5;
    vec2 q = dot(m, m) < dot(n, n) ? m : n;
    vec2 id = u - q;
    float fill = .5 - id.y / (r * 2.31) + (luck(floor(id / g * 2. + .5)) - .5) * .09;
    tone = mix(vec4(vBack.rgb, 0.), vTone, step(fill, vCell.y));
    float edge = hexed(q) - w * .5;
    seam = smoothstep(-1.6 / dpr, 0., edge) * step(5., w * dpr);
    vec2 a = abs(q);
    vec2 side = a.x > a.x * .5 + a.y * .8660254 ? vec2(sign(q.x), 0.) : sign(q) * vec2(.5, .8660254);
    inside = side * vec2(1., -1.) * (edge > -w * .09 ? .7 : .17);
  }
  // An empty cell is its setting: an edge of dark metal and nothing in it.
  metal = vAt.z < .5 ? .28 : vAt.z < 1.5 ? .86 : .62;
}`;

const NAMES = ["a0", "a1", "a2", "aOn", "aOff"] as const;
const linear = (hex: string) => new Color(hex);

/** `edge`: the ground goes over into the page this far from the picture's rim. */
export function createSolid(canvas: HTMLCanvasElement, edge = 0): Painter {
  const renderer = new WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: "high-performance",
  });
  renderer.toneMapping = NoToneMapping;
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.setClearColor(linear(GROUND), 1);

  const scene = new Scene();
  scene.fog = new Fog(linear("#050403"), 1, 2);
  const camera = new PerspectiveCamera(40, 1, 10, 9000);
  const board = new Group();
  const swing = new Group();
  swing.add(board);
  scene.add(swing);

  /** What the alloy mirrors: three hard lamps in a dark room. */
  const makeRoom = () => {
    const room = new Scene();
    const box = new BoxGeometry();
    const panel = (
      color: string,
      power: number,
      at: [number, number, number],
      wide: [number, number, number],
    ) => {
      const light = new Mesh(
        box,
        new MeshBasicMaterial({ color: linear(color).multiplyScalar(power) }),
      );
      light.position.set(...at);
      light.scale.set(...wide);
      room.add(light);
    };
    const walls = new Mesh(
      box,
      new MeshBasicMaterial({ color: linear("#1c140e"), side: BackSide }),
    );
    walls.scale.setScalar(20);
    room.add(walls);
    panel("#fff1df", 9, [-6, 7, 4], [5, 1, 5]);
    panel("#ffb066", 5, [8, -2, 3], [0.6, 7, 4]);
    panel("#dfe9ff", 3, [0, 0, 9.4], [7, 1.4, 0.3]);
    panel("#ff8a3a", 3, [-8, -6, 0], [0.6, 2, 8]);
    const maker = new PMREMGenerator(renderer);
    const map = maker.fromScene(room, 0.015).texture;
    maker.dispose();
    room.traverse((one) => {
      if (one instanceof Mesh) (one.material as Material).dispose();
    });
    box.dispose();
    return map;
  };
  scene.environment = makeRoom();
  scene.environmentIntensity = 0.75;

  const lamp = new DirectionalLight(linear("#fff4e6"), 2.5);
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(2048, 2048);
  lamp.shadow.radius = 1.2;
  lamp.shadow.bias = -0.0006;
  lamp.shadow.normalBias = 0.6;
  swing.add(lamp, lamp.target);
  scene.add(new AmbientLight(linear("#ffe6cf"), 0.62));

  /* ---- The cells ---- */
  const uniforms = {
    size: { value: new Vector2(1, 1) },
    clock: { value: new Vector4() },
    ball: { value: new Vector3(0, 0, 1) },
    laid: { value: new Vector2() },
    ...Object.fromEntries(
      [
        ...["t", "phase", "dive", "rise", "time", "lean", "glint"],
        ...["far", "held", "up", "dpr"],
      ].map((name) => [name, { value: 0 }]),
    ),
  } as {
    size: IUniform<Vector2>;
    clock: IUniform<Vector4>;
    ball: IUniform<Vector3>;
    laid: IUniform<Vector2>;
  } & Record<string, IUniform>;
  const geometry = cellGeometry();
  const ends = [0, 1].map((side) => {
    const bytes = new ArrayBuffer(MARKS * STRIDE * 4);
    const numbers = new InstancedInterleavedBuffer(
      new Float32Array(bytes),
      STRIDE,
    );
    const colours = new InstancedInterleavedBuffer(
      new Uint8Array(bytes),
      STRIDE * 4,
    );
    NAMES.forEach((name, k) =>
      geometry.setAttribute(
        side ? name.replace("a", "b") : name,
        k < 3
          ? new InterleavedBufferAttribute(numbers, 4, k * 4)
          : new InterleavedBufferAttribute(colours, 4, 48 + (k - 3) * 4, true),
      ),
    );
    return { numbers, colours };
  });
  const own = (shader: WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("void main() {", `${POSE}\nvoid main() {\npose();`)
      .replace(
        "#include <beginnormal_vertex>",
        `vec3 n = facing(normal), objectNormal = normalize(turn * vec3(n.xy * (kind.y < .5 ? smoothstep(3., 9., r) : 1.), n.z));`,
      )
      .replace(
        "#include <begin_vertex>",
        "vec3 transformed = placed(position);",
      );
  };
  const alloy = new MeshStandardMaterial({ roughness: 0.3, metalness: 0.5 });
  alloy.onBeforeCompile = (shader) => {
    own(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace("void main() {", `${SURFACE}\nvoid main() {\nlook();`)
      .replace(
        "#include <color_fragment>",
        `// Colours are written as they are seen; the lamps want them linear.
        vec3 own = pow(tone.rgb, vec3(2.2));
        float full = tone.a;
        vec3 hollow = own * (vAt.z < .5 ? .1 : .55);
        diffuseColor.rgb = mix(hollow, own, full);
        if (vAt.z > .5 && vAt.z < 1.5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1., .87, .74), .3 * full);
        diffuseColor.rgb *= 1. - .85 * seam;
        // A wall goes dark towards the ground it stands on.
        if (vAt.z > 1.5) diffuseColor.rgb *= mix(1., .16, smoothstep(0., 1., vDown / max(vCell.x * 5., 30.)));`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        "float roughnessFactor = vAt.z < .5 ? .34 : .24;",
      )
      .replace(
        "#include <metalnessmap_fragment>",
        "float metalnessFactor = metal;",
      )
      .replace(
        "#include <normal_fragment_begin>",
        `#include <normal_fragment_begin>
        if (vCell.z > 0. && vAt.z < .5) normal = normalize(vec3(inside, 1.));`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `// Glass holds some of the light that enters it.
        if (vAt.z < .5) totalEmissiveRadiance += diffuseColor.rgb * .34 * full;`,
      )
      .replace(
        "#include <dithering_fragment>",
        `gl_FragColor.rgb = mix(vec3(.055, .038, .025), gl_FragColor.rgb, vCell.w);
        #include <dithering_fragment>`,
      );
  };
  const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
  depth.onBeforeCompile = own;
  const cells = new Mesh(geometry, alloy);
  cells.customDepthMaterial = depth;
  cells.castShadow = cells.receiveShadow = true;
  cells.frustumCulled = false;
  board.add(cells);

  const ground = new Mesh(
    new PlaneGeometry(1, 1),
    new MeshLambertMaterial({ color: linear("#0c0906") }),
  );
  ground.receiveShadow = true;
  if (edge)
    ground.material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, {
        size: uniforms.size,
        dpr: uniforms.dpr,
      });
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "void main() {",
          "uniform vec2 size;\nuniform float dpr;\nvoid main() {",
        )
        .replace(
          "#include <dithering_fragment>",
          `vec2 rim = min(gl_FragCoord.xy / dpr, size - gl_FragCoord.xy / dpr);
          gl_FragColor.rgb = mix(vec3(.0196, .0157, .0118), gl_FragColor.rgb, smoothstep(0., ${edge.toFixed(1)}, min(rim.x, rim.y)));
          // So few shades would show as steps.
          gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.;
          #include <dithering_fragment>`,
        );
    };
  board.add(ground);

  let size = { w: 1, h: 1, ratio: 1 };
  let last: Look | null = null;

  const draw = (look: Look) => {
    last = look;
    const { w, h } = size;
    const far = distanceOf(w, h);
    const u = uniforms;
    u.size.value.set(w, h);
    u.clock.value.set(look.clockA, look.turnA, look.clockB, look.turnB);
    u.t.value = look.t;
    u.phase.value = look.phase;
    u.dive.value = Number(look.dive);
    u.rise.value = look.rise;
    u.time.value = look.time;
    u.lean.value = look.lean;
    u.glint.value = look.glint;
    u.far.value = far;
    u.dpr.value = size.ratio;
    u.held.value = look.held ?? -1;
    u.up.value = look.up ?? 0;
    const { ball } = look;
    if (ball) u.ball.value.set(ball.x, ball.y, ball.r);
    u.laid.value.set(ball?.from ?? 0, ball?.to ?? 0);
    // Leaning back, the board turns about its own middle.
    const [px, py] = [look.pivot.x - w / 2, h / 2 - look.pivot.y];
    board.position.set(px, py, 0);
    board.rotation.set(-look.lean * 1.02, 0, -look.spin);
    for (const one of [cells, ground]) one.position.set(-px, -py, 0);
    ground.position.z = -26 * 1.1 - BELOW;
    const { x = 0, y = 0, z = 0 } = look.swing ?? {};
    swing.rotation.set(x, y, 0);
    swing.position.z = z;
    // The lamp stands to the upper left and walks a little with the scroll.
    const reach = Math.hypot(w, h) * 0.62;
    const high = 0.62 + look.lean * 0.1;
    lamp.position
      .set(Math.cos(look.light) * high, -Math.sin(look.light) * high, 0.78)
      .multiplyScalar(reach * 2);
    renderer.render(scene, camera);
  };
  const back = () => {
    scene.environment = makeRoom();
    if (last) draw(last);
  };
  canvas.addEventListener("webglcontextrestored", back);

  return {
    load(from, to) {
      [from, to].forEach((data, i) => {
        const { numbers, colours } = ends[i];
        // Bytes, never numbers: two of the floats are colours.
        (colours.array as Uint8Array).set(new Uint8Array(data.buffer));
        numbers.needsUpdate = colours.needsUpdate = true;
      });
    },
    resize(w, h, ratio) {
      size = { w, h, ratio };
      renderer.setPixelRatio(ratio);
      renderer.setSize(w, h, false);
      const far = distanceOf(w, h);
      camera.fov = (Math.atan(h / 2 / far) * 360) / Math.PI;
      camera.aspect = w / h;
      camera.near = far * 0.1;
      camera.far = far * 5;
      camera.position.z = far;
      camera.updateProjectionMatrix();
      const fog = scene.fog as Fog;
      [fog.near, fog.far] = [far * 1.35, far * 2.3];
      ground.scale.set(w * 4, h * 4, 1);
      const reach = Math.hypot(w, h) * 0.62;
      Object.assign(lamp.shadow.camera, {
        ...{ left: -reach, right: reach, top: reach, bottom: -reach },
        ...{ near: reach * 0.4, far: reach * 4 },
      });
      lamp.shadow.camera.updateProjectionMatrix();
    },
    draw,
    plain(on) {
      lamp.castShadow = !on;
    },
    destroy() {
      canvas.removeEventListener("webglcontextrestored", back);
      scene.environment?.dispose();
      for (const one of [cells, ground]) {
        one.geometry.dispose();
        one.material.dispose();
      }
      depth.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}

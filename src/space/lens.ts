/*
 * The lens every picture on the site is seen through. A picture is painted in
 * light, which may be far brighter than a screen can show; the lens lets the
 * bright parts glow into the dark, softens what is out of focus, and prints
 * the rest on film: black stays black and orange stays orange, and only the
 * very hottest light turns to cream. Used by gl.ts and src/story/solid.ts.
 *
 * Every shader that paints ends with `expose(light, blur)`. It stores the
 * light as a part of one, so an edge between hot and dark stays smooth.
 */
export const GLSL = `#version 300 es
precision highp float;`;
export const LIGHT_GLSL = `
vec3 linear(vec3 ink) { return pow(ink, vec3(2.2)); }
vec4 expose(vec3 light, float blur) {
  return vec4(light / (1. + max(light.r, max(light.g, light.b))), blur);
}`;
const UNDO = `
vec3 undo(vec3 c) { return c / max(1.03 - max(c.r, max(c.g, c.b)), .06); }`;

const SHEET = `${GLSL}
out vec2 uv;
void main() {
  uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(uv * 2. - 1., 0., 1.);
}`;
/** Half as large each time, thirteen reads to keep small lights steady. */
const DOWN = `${GLSL}
in vec2 uv;
uniform sampler2D from;
uniform vec3 step_; // one pixel of it, and whether it is still a part of one
out vec4 ink;
${UNDO}
vec4 at(float x, float y) {
  vec4 c = texture(from, uv + vec2(x, y) * step_.xy);
  return step_.z > 0. ? vec4(undo(c.rgb), c.a) : c;
}
void main() {
  ink = at(0., 0.) * .125
    + (at(-2., -2.) + at(2., -2.) + at(-2., 2.) + at(2., 2.)) * .03125
    + (at(0., -2.) + at(-2., 0.) + at(2., 0.) + at(0., 2.)) * .0625
    + (at(-1., -1.) + at(1., -1.) + at(-1., 1.) + at(1., 1.)) * .125;
}`;
const UP = `${GLSL}
in vec2 uv;
uniform sampler2D from;
uniform vec3 step_; // one pixel of it, and how much of it to add
out vec4 ink;
vec4 at(float x, float y) { return texture(from, uv + vec2(x, y) * step_.xy); }
void main() {
  ink = (at(0., 0.) * 4. + (at(1., 0.) + at(-1., 0.) + at(0., 1.) + at(0., -1.)) * 2.
    + at(-1., -1.) + at(1., -1.) + at(-1., 1.) + at(1., 1.)) / 16. * step_.z;
}`;
const PRINT = `${GLSL}
in vec2 uv;
uniform sampler2D sharp, soft, softer, glow;
uniform vec4 how; // glow, seconds, edge, blur
uniform float clear_; // how far black lets through what lies behind the canvas
out vec4 ink;
${UNDO}
vec3 film(vec3 light) {
  float most = max(max(light.r, light.g), max(light.b, 1e-5));
  vec3 hue = light / most;
  float shown = clamp(most * (2.51 * most + .03) / (most * (2.43 * most + .59) + .14), 0., 1.);
  hue = mix(hue, vec3(1., .5, .17), smoothstep(1.8, 6., most) * .7);
  hue = mix(hue, vec3(1., .9, .74), smoothstep(5., 14., most) * .92);
  return hue * shown;
}
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec4 a = texture(sharp, uv);
  vec4 b = texture(soft, uv), c = texture(softer, uv);
  float out_ = a.a * how.w;
  vec3 light = mix(undo(a.rgb), b.rgb, smoothstep(0., .4, out_));
  light = mix(light, c.rgb, smoothstep(.35, 1., out_));
  light += texture(glow, uv).rgb * how.x;
  vec2 off = uv - .5;
  light *= 1. - dot(off, off) * how.z;
  vec3 shown = pow(film(light), vec3(1. / 2.2));
  // The finest grain, so a slow fade into black never shows in steps.
  float seed = fract(how.y * 7.) * 61.;
  shown += (hash(gl_FragCoord.xy + seed) + hash(gl_FragCoord.yx + seed * 1.7) - 1.) * .011;
  shown = max(shown, 0.);
  ink = vec4(shown, mix(1., min(1., max(shown.r, max(shown.g, shown.b)) * 1.6), clear_));
}`;

export function compile(
  gl: WebGL2RenderingContext,
  vert: string,
  frag: string,
) {
  const program = gl.createProgram()!;
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vert],
    [gl.FRAGMENT_SHADER, frag],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost())
    throw new Error(gl.getProgramInfoLog(program) ?? "shader");
  const at: Record<string, WebGLUniformLocation | null> = {};
  const most = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) ?? 0;
  for (let i = 0; i < most; i += 1) {
    const name = gl.getActiveUniform(program, i)!.name.replace("[0]", "");
    at[name] = gl.getUniformLocation(program, name);
  }
  return { program, at };
}
export type Program = ReturnType<typeof compile>;

export interface Plate {
  tex: WebGLTexture;
  frame: WebGLFramebuffer;
  w: number;
  h: number;
}
export interface Exposure {
  /** How strongly light spreads: 1 as it is meant to be. */
  glow?: number;
  seconds?: number;
  /** How much darker the corners are. */
  edge?: number;
  /** How much of the blur asked for is shown. */
  blur?: number;
  /** 1 where the page is to be seen through the black. */
  clear?: number;
}
/** The glow of each step down, nearest first, for a picture of one px a px. */
const SPREAD = [0.16, 0.12, 0.1, 0.085, 0.07, 0.05, 0.035, 0.02];

export function createLens(gl: WebGL2RenderingContext) {
  let deep = false;
  let down: Program;
  let up: Program;
  let print: Program;
  let bare: WebGLVertexArrayObject;
  let [w, h, ratio, fine] = [0, 0, 1, true];
  let made: (WebGLTexture | WebGLFramebuffer | WebGLRenderbuffer)[] = [];
  let film: WebGLFramebuffer | null = null;
  let still: Plate;
  let steps: [Plate, Plate][] = [];

  const own = <T extends WebGLTexture | WebGLFramebuffer | WebGLRenderbuffer>(
    thing: T,
  ) => {
    made.push(thing);
    return thing;
  };
  /** A sheet to paint light on; `kept` for one that outlives a resize. */
  const plate = (w: number, h: number, kept = false): Plate => {
    const keep = kept ? <T>(thing: T) => thing : own;
    const tex = keep(gl.createTexture()!);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      deep ? gl.RGBA16F : gl.RGBA8,
      w,
      h,
      0,
      gl.RGBA,
      deep ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE,
      null,
    );
    for (const [name, value] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ])
      gl.texParameteri(gl.TEXTURE_2D, name, value);
    const frame = keep(gl.createFramebuffer()!);
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      tex,
      0,
    );
    return { tex, frame, w, h };
  };
  const depth = (w: number, h: number, samples: number, colour = false) => {
    const buffer = own(gl.createRenderbuffer()!);
    gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
    gl.renderbufferStorageMultisample(
      gl.RENDERBUFFER,
      samples,
      colour ? (deep ? gl.RGBA16F : gl.RGBA8) : gl.DEPTH_COMPONENT24,
      w,
      h,
    );
    gl.framebufferRenderbuffer(
      gl.FRAMEBUFFER,
      colour ? gl.COLOR_ATTACHMENT0 : gl.DEPTH_ATTACHMENT,
      gl.RENDERBUFFER,
      buffer,
    );
  };
  const build = () => {
    deep = Boolean(
      gl.getExtension("EXT_color_buffer_float") ??
        gl.getExtension("EXT_color_buffer_half_float"),
    );
    down = compile(gl, SHEET, DOWN);
    up = compile(gl, SHEET, UP);
    print = compile(gl, SHEET, PRINT);
    bare = gl.createVertexArray()!;
    made = [];
    [w, h] = [0, 0];
  };
  build();
  const clear = () => {
    for (const thing of made)
      if (thing instanceof WebGLTexture) gl.deleteTexture(thing);
      else if (thing instanceof WebGLFramebuffer) gl.deleteFramebuffer(thing);
      else gl.deleteRenderbuffer(thing);
    made = [];
  };
  const read = (slot: number, name: WebGLUniformLocation, from: Plate) => {
    gl.activeTexture(gl.TEXTURE0 + slot);
    gl.bindTexture(gl.TEXTURE_2D, from.tex);
    gl.uniform1i(name, slot);
  };
  const onto = (to: Plate | null) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, to?.frame ?? null);
    gl.viewport(0, 0, to?.w ?? w, to?.h ?? h);
  };
  const pass = (kit: Program, from: Plate, to: Plate, last: number) => {
    onto(to);
    gl.useProgram(kit.program);
    read(0, kit.at.from!, from);
    gl.uniform3f(kit.at.step_, 1 / from.w, 1 / from.h, last);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  return {
    build,
    plate,
    depth,
    read,
    onto,
    bare: () => bare,
    /** `fine` asks for smooth edges, which a slow machine goes without. */
    resize(wide: number, high: number, px: number, smooth = true) {
      if (wide === w && high === h && smooth === fine) return false;
      [w, h, ratio, fine] = [wide, high, px, smooth];
      clear();
      still = plate(w, h);
      if (fine) {
        film = own(gl.createFramebuffer()!);
        gl.bindFramebuffer(gl.FRAMEBUFFER, film);
        const most = Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
        depth(w, h, most, true);
        depth(w, h, most);
      } else {
        film = null;
        gl.bindFramebuffer(gl.FRAMEBUFFER, still.frame);
        depth(w, h, 0);
      }
      steps = [];
      let [x, y] = [w, h];
      // One at least: a page on its way out can leave a canvas of a few px.
      while (
        steps.length < SPREAD.length &&
        (!steps.length || Math.min(x, y) > 14)
      ) {
        [x, y] = [Math.max(1, x >> 1), Math.max(1, y >> 1)];
        steps.push([plate(x, y), plate(x, y)]);
      }
      return true;
    },
    /** Everything drawn from here on is light on the film. */
    open([r, g, b]: readonly number[], blur = 0) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, film ?? still.frame);
      gl.viewport(0, 0, w, h);
      gl.depthMask(true);
      gl.clearColor(r, g, b, blur);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    },
    /** Prints what was painted onto the canvas. */
    close({
      glow = 1,
      seconds = 0,
      edge = 0.9,
      blur = 1,
      clear = 0,
    }: Exposure) {
      if (film) {
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, film);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, still.frame);
        gl.blitFramebuffer(
          0,
          0,
          w,
          h,
          0,
          0,
          w,
          h,
          gl.COLOR_BUFFER_BIT,
          gl.NEAREST,
        );
        gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [
          gl.COLOR_ATTACHMENT0,
          gl.DEPTH_ATTACHMENT,
        ]);
      }
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.bindVertexArray(bare);
      steps.reduce((from, [to], i) => {
        pass(down, from, to, i ? 0 : 1);
        return to;
      }, still);
      // A sharper canvas has a step more on the way to the same width.
      const later = Math.log2(Math.max(1, ratio));
      const spread = (i: number) => {
        const at = Math.max(0, i - later);
        const low = Math.floor(at);
        const [a, b] = [SPREAD[low], SPREAD[low + 1] ?? 0];
        return (a + (b - a) * (at - low)) * (i < later ? 0.6 : 1);
      };
      gl.blendFunc(gl.ONE, gl.ONE);
      for (let i = steps.length - 1; i >= 0; i -= 1) {
        const [from, to] = steps[i];
        gl.disable(gl.BLEND);
        pass(up, from, to, spread(i));
        gl.enable(gl.BLEND);
        if (steps[i + 1]) pass(up, steps[i + 1][1], to, 1);
      }
      gl.disable(gl.BLEND);
      onto(null);
      gl.useProgram(print.program);
      const [near, far] = [
        steps[Math.min(steps.length - 1, Math.round(later))],
        steps[Math.min(steps.length - 1, Math.round(later) + 1)],
      ];
      read(0, print.at.sharp!, still);
      read(1, print.at.soft!, near[0]);
      read(2, print.at.softer!, far[0]);
      read(3, print.at.glow!, steps[0][1]);
      gl.uniform4f(print.at.how, glow, seconds, edge, blur);
      gl.uniform1f(print.at.clear_, clear);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.enable(gl.DEPTH_TEST);
    },
  };
}
export type Lens = ReturnType<typeof createLens>;

/*
 * The honeycomb wall behind every picture, as a piece of a fragment shader:
 * the simple pages' stage (src/story/solid.ts) and the 3D rooms (gl.ts) hang
 * the same one, so the whole site stands in front of a single wall.
 */
export interface Lamp {
  x: number;
  y: number;
  power: number;
}
export const WAVES = 3;
export const WALL_GLSL = `
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
// A place on the wall, and what to add to it to be in px of the screen;
// waves: where they began and their age in seconds. Gives light and crest.
vec2 comb(vec2 at, vec2 shift, vec4 lit, float seconds, vec3 waves[${WAVES}]) {
  const float a = 27.;
  vec2 s = vec2(3.4641016, 2.) * a;
  vec2 p = mod(at, s) - s * .5;
  vec2 q = mod(at - s * .5, s) - s * .5;
  vec2 g = dot(p, p) < dot(q, q) ? p : q;
  vec2 cell = at - g;
  float edge = a - max(abs(g.y), abs(g.x) * .8660254 + abs(g.y) * .5);
  float one = length(vec2(dFdx(at.y), dFdy(at.y)));
  float line = 1. - smoothstep(one * .2, one * 1.5, edge - 1.);
  vec2 centre = cell + shift;
  vec2 to = (centre - lit.xy) / 330.;
  float lamp = exp(-dot(to, to)) * lit.w;
  float own = hash(floor(cell / a + .5));
  float beat = pow(.5 + .5 * sin(seconds * .5 + own * 40.), 14.);
  float crest = 0.;
  for (int i = 0; i < ${WAVES}; i += 1) {
    if (waves[i].z <= 0.) continue;
    float far = (length(centre - waves[i].xy) - waves[i].z * 760.) / 70.;
    crest += exp(-far * far) * exp(-waves[i].z * 2.2);
  }
  return vec2(line * (.07 + .2 * lamp + .5 * crest)
    + smoothstep(0., 9., edge) * (.018 * own + (.035 + .1 * own) * lamp + .05 * beat + .22 * crest), crest);
}
// Dimmer towards the rim of the picture, and left of and above "quiet",
// where the words are.
float combRoom(vec2 px, vec2 size, vec2 quiet) {
  vec2 rim = min(px, size - px) / (size * vec2(.16, .2));
  return clamp(rim.x, 0., 1.) * clamp(rim.y, 0., 1.)
    * mix(.3, 1., smoothstep(quiet.y - 90., quiet.y + 40., px.y))
    * mix(.3, 1., smoothstep(quiet.x - 130., quiet.x, px.x + 1.));
}
vec4 combInk(vec2 light, float strength, vec2 px) {
  vec3 hot = mix(vec3(1., .4, .08), vec3(1., .66, .34), light.y);
  return vec4(hot * light.x * strength + (hash(px) - .5) / 340., 0.);
}`;

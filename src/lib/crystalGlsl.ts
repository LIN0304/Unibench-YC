/** The site's one hexagon for the WebGL scenes; see crystal.ts. */

/** How far a facet leans to the light, and how far into the dark. */
export const TO_LIGHT = 0.6;
export const TO_DARK = 0.62;

/**
 * `cut` is one side's tone, `glass` a face's: how far to the lamp the place
 * is and how far its sector, -1 to 1, and how far in from its edge, 0 to .5.
 */
export const CUT_GLSL = `
vec3 shine(vec3 tone) { return tone.r > tone.g && tone.g > tone.b ? vec3(1., .84, .58) : vec3(1., .949, .878); }
vec3 cut(vec3 tone, float lit) {
  vec3 k = vec3(1. + ${TO_DARK} * min(lit, 0.));
  return lit > 0. ? mix(tone, shine(tone), ${TO_LIGHT} * lit) : tone * (shine(tone).g < .9 ? pow(k, vec3(.8, 1.5, 1.9)) : k);
}
vec3 glass(vec3 tone, float at, float side, float deep) {
  float edge = .62 * smoothstep(-.2, .1, side) * (1. - smoothstep(.035, .055, deep));
  return mix(cut(tone, at * .6), shine(tone), max(edge, .2 * smoothstep(.35, .65, side)));
}`;

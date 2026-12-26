/*
 * What a dot looks like, for both painters (src/story/solid.ts and gl.ts):
 * a flat disc in its own colour that always faces the reader, with no gloss
 * and no outline. Depth comes from its size, its brightness and the light
 * round it. A hairline of ground at the edge keeps two dots apart where they
 * overlap; on a small dot it is thinner, so the dot keeps its body.
 */
export const DOT_GLSL = `
// r: from the middle (0) to the edge (1).
vec3 flatDot(float r, vec3 ink, vec3 ground) {
  float one = fwidth(r);
  float edge = 1. - min(one * 1.3, .16);
  return mix(ink, ground, .85 * smoothstep(edge - one * .5, edge + one * .5, r));
}`;

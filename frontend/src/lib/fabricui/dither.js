/*
 * dither.js — Fabric Kit's dither, in one place. Every dithered thing (cloth
 * fold shade, shimmer, weaves, chart fills) uses this 4×4 ordered (Bayer)
 * pattern, so dots line up and read as one texture across components.
 *
 *   Dither.B4          the 4×4 matrix, 0–15
 *   Dither.T4          its thresholds, centred: (v + 0.5) / 16
 *   Dither.at(x, y)    the threshold for cell (x, y)
 *   Dither.GLSL        the same pattern for shaders: bayer4(cell) → 0–1
 */
const B4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const T4 = B4.map(v => v / 16 + 1 / 32);

export const Dither = {
  B4,
  T4,
  at: (x, y) => T4[(y & 3) * 4 + (x & 3)],
  GLSL: `
      float bayer2(vec2 a) { a = floor(a); return fract(dot(a, vec2(0.5, a.y * 0.75))); }
      float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }`,
};

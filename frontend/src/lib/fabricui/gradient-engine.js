/*
 * gradient-engine.js — Gradient: an animated gradient that flows like liquid,
 * drawn in a WebGL shader and finished with the library's ordered dither.
 *
 *   const g = new GradientEngine(root, { variant: "glass" });
 *   g.set({ variant: "silk", speed: 0.6, dither: 0.8 });
 *   g.destroy();
 *
 * Two looks, the same flow under both (a sine field bent through itself a few
 * times, so it folds and curls without ever repeating):
 *   glass — thin liquid-glass ribbons over a dark, soft glow: a bright rim
 *           where each ribbon turns away, split into colour at its edge, and
 *           the glow behind bent through it.
 *   silk  — broad soft folds of satin: lit from above-left, with a sheen
 *           along the crests and black in the valleys.
 *   fluted — soft pools of colour seen through reeded glass: upright flutes,
 *           each squeezing and shearing the glow behind it, dark at its edges.
 *   weave — the gradient woven into cloth: round threads, each
 *           dyed along its length, in a twill's diagonal ribs; the weft deeper and a
 *           little out of step with the warp, so it shimmers two-tone.
 *   beam  — light pouring in from the left between two great black curves,
 *           pinched to a point; bands of colour stream in toward it, rays sway
 *           and the curved edges catch a tinted light. With `prism`, white light
 *           pumps along the line and splits through the point, as through a prism,
 *           into sky blue, pink, orange and cream blended across the beam.
 *           On white in the light theme: it fades in from white and deepens to the point.
 *   thermal — heat filling the frame: cold at the top, hot at the base,
 *           in a heat map from your deep and mid colours through lavender to
 *           orange and red; plumes rise through it, the bands waver,
 *           and the pointer warms where it moves.
 *   mesh  — five pools of colour (your three, and your mid turned toward violet
 *           and toward teal) drifting on their own loops and blending smoothly
 *           edge to edge across the frame.
 *
 * The pointer stirs it: the flow swirls round where the pointer moves and
 * settles when it stops. The colours are the theme's (blue on near-black, or
 * on white in light), or your own three, deep to light. Dither 0 is smooth
 * (just enough grain to keep the gradient from banding); 1 is the library's
 * coarse 1-bit-ish dots. It stops drawing off-screen and while the tab is
 * hidden, and with reduced motion it holds one still frame.
 */
import { Dither } from "./dither.js";

const VERT = `attribute vec2 a; void main() { gl_Position = vec4(a, 0.0, 1.0); }`;

const COMMON = `
  precision highp float;
  uniform vec2 uRes;
  uniform float uT;
  uniform vec3 uPtr;      // the pointer, in the shader's space; z: how hard it's stirring
  uniform vec3 uBg, uC1, uC2, uC3, uHi, uC4, uC5;   // (uC4, uC5: mesh's fourth and fifth)
  uniform float uLevels, uCell, uDark, uScale, uPrism;
  ${Dither.GLSL}
  mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
  // the flow: the plane bent through a few sines of itself
  vec2 flow(vec2 p, float t, float amp) {
    for (int i = 1; i < 6; i++) {
      float f = float(i);
      p.x += amp / f * sin(f * 1.25 * p.y + t * (0.50 + 0.07 * f) + f * 1.7);
      p.y += amp * 0.8 / f * cos(f * 1.05 * p.x - t * (0.42 + 0.05 * f) + f * 0.9);
    }
    return p;
  }
  // background, through the three colours, deep to light
  vec3 ramp(float v) {
    v = clamp(v, 0.0, 1.0);
    vec3 c = mix(uBg, uC1, smoothstep(0.0, 0.38, v));
    c = mix(c, uC2, smoothstep(0.3, 0.72, v));
    return mix(c, uC3, smoothstep(0.66, 1.0, v));
  }
  // where this pixel is: height-normalised, swirled round the pointer
  vec2 spaceAt(vec2 px) {
    vec2 uv = (px - 0.5 * uRes) / uRes.y;
    vec2 d = uv - uPtr.xy;
    float k = exp(-dot(d, d) * 7.0);
    return uPtr.xy + rot(uPtr.z * k * 1.6) * d;
  }
  vec2 space() { return spaceAt(gl_FragCoord.xy); }
  // the library's dither: each channel rounded to uLevels steps, the 4×4 pattern picking which way
  vec3 finish(vec3 c) {
    float th = bayer4(floor(gl_FragCoord.xy / uCell));
    vec3 q = floor(clamp(c, 0.0, 1.0) * uLevels + th) / uLevels;
    // all but the background: a pixel within a step of it is it, so no stray dots speckle the empty space
    return mix(q, uBg, step(length(c - uBg), min(0.9 / uLevels, 0.03)));
  }
`;

const SILK = `${COMMON}
  float field(vec2 uv, float t) {
    vec2 p = flow(rot(-0.5) * uv * 3.0, t, 0.7);
    return sin(p.x * 1.9 + 0.5 * sin(p.y * 0.7 + t * 0.25));
  }
  void main() {
    vec2 uv = space();
    float t = uT;
    float e = 1.0 / uRes.y;
    float h = field(uv, t);
    float hx = field(uv + vec2(e, 0.0), t), hy = field(uv + vec2(0.0, e), t);
    vec3 n = normalize(vec3((h - hx) / e * 0.11, (h - hy) / e * 0.11, 1.0));
    float body = smoothstep(-0.55, 1.0, h);
    body *= body;
    vec3 L = normalize(vec3(-0.45, 0.55, 0.7));
    float dif = clamp(dot(n, L), 0.0, 1.0);
    float spec = pow(clamp(dot(reflect(-L, n), vec3(0.0, 0.0, 1.0)), 0.0, 1.0), 14.0);
    float v = body * (0.25 + 0.85 * dif);
    vec3 c = ramp(v);
    c = mix(c, uHi, clamp(spec * body * 0.75, 0.0, 1.0));
    gl_FragColor = vec4(finish(c), 1.0);
  }
`;

const GLASS = `${COMMON}
  float field(vec2 uv, float t) {
    vec2 p = flow(rot(-0.3) * uv * 2.6 + 7.0, t, 0.85);
    return sin(p.x * 2.1 + 0.6 * sin(p.y * 0.9 - t * 0.3));
  }
  void main() {
    vec2 uv = space();
    float t = uT;
    float e = 1.0 / uRes.y;
    float h = field(uv, t);
    vec2 gr = vec2(field(uv + vec2(e, 0.0), t) - h, field(uv + vec2(0.0, e), t) - h) / e;
    float g = max(length(gr), 1e-3);
    // the ribbons are where the field rises past TH; px: how far inside the edge, in pixels
    const float TH = 0.5;
    float px = (h - TH) / g * uRes.y / uScale;
    // the body: soft light, brightest along the crest, a faint haze outside it
    float core = smoothstep(TH, 1.0, h);
    float haze = smoothstep(-0.2, TH, h) * 0.22;
    vec3 n = normalize(vec3(-gr * 0.06, 1.0));
    vec3 L = normalize(vec3(-0.5, 0.6, 0.62));
    float dif = clamp(dot(n, L), 0.0, 1.0);
    float inside = smoothstep(-0.6, 0.6, px);
    vec3 c = ramp(mix(haze, 0.16 + 0.9 * pow(core, 1.3) * (0.3 + 0.85 * dif), inside));
    // the edge: a dark line just outside (the glass's thickness), and inside it a thin
    // bright rim split into colour, each channel's line a pixel or so apart
    c *= 1.0 - (0.3 + 0.5 * uDark) * exp(-pow((px + 1.4) / 1.8, 2.0));
    vec3 rim = vec3(
      exp(-pow((px - 2.4) / 1.6, 2.0)),
      exp(-pow((px - 3.4) / 1.7, 2.0)),
      exp(-pow((px - 4.5) / 1.8, 2.0)));
    rim += 0.32 * exp(-pow((px - 11.0) / 1.6, 2.0));   // the glass's far face, a fainter line further in
    float side = 0.35 + 0.65 * clamp(dot(normalize(-gr), normalize(vec2(-0.6, 0.8))) * 0.5 + 0.5, 0.0, 1.0);
    rim *= side;
    float lum = (rim.r + rim.g + rim.b) / 3.0;
    c = mix(c, uHi, clamp(lum * 1.2, 0.0, 1.0));
    c += (rim - lum) * 0.55 * uDark;
    // a sheen along the crest
    float spec = pow(clamp(dot(reflect(-L, n), vec3(0.0, 0.0, 1.0)), 0.0, 1.0), 40.0);
    c = mix(c, uHi, spec * inside * 0.6);
    gl_FragColor = vec4(finish(c), 1.0);
  }
`;

const FLUTED = `${COMMON}
  // the glow behind the glass: soft pools of colour drifting in the flow
  float field(vec2 uv, float t) {
    vec2 q = flow(uv * 2.1 + vec2(0.0, t * 0.15), t * 0.8, 0.6);
    float a = 0.5 + 0.5 * sin(q.x * 1.5 + 0.7);
    float b = 0.5 + 0.5 * sin(q.y * 1.3 - 1.2);
    return smoothstep(0.02, 1.0, pow(a * (0.45 + 0.55 * b), 1.35) * 1.1);
  }
  void main() {
    // the reeded glass: upright flutes, each a narrow lens
    float W = 10.0 * uScale;                       // a flute's width (10 CSS px)
    float fx = gl_FragCoord.x / W;
    float i = floor(fx), u = fract(fx);            // which flute, and how far across it (0–1)
    // what each flute shows: the glow behind it squeezed in, and sheared down across its width
    vec2 px = vec2((i + 0.5 + (u - 0.5) * 0.3) * W, gl_FragCoord.y + (u - 0.5) * W * 6.0);
    float v = field(spaceAt(px), uT);
    // light falls off toward the flute's edges, where the glass turns away; a thin shine down one side
    float body = pow(sin(3.14159 * u), 0.55);
    vec3 c = ramp(v * (0.3 + 0.8 * body));
    float shine = exp(-pow((u - 0.28) / 0.07, 2.0));
    c = mix(c, uHi, clamp(shine * v * 0.45, 0.0, 1.0));
    gl_FragColor = vec4(finish(c), 1.0);
  }
`;

const WEAVE = `${COMMON}
  float field(vec2 uv, float t) {
    vec2 q = flow(rot(-0.4) * uv * 1.6, t, 0.6);
    return smoothstep(-0.25, 1.0, sin(q.x * 1.4 + 0.5 * sin(q.y * 0.8 + t * 0.2)));
  }
  void main() {
    // a 3/1 twill (like denim): each warp (upright) thread runs over three weft threads and
    // under one, a step further along on each next thread, so the floats line up in diagonal ribs
    float T = 6.0 * uScale;                        // the thread pitch (6 CSS px)
    vec2 g = gl_FragCoord.xy / T;
    vec2 cell = floor(g), f = fract(g);
    float k = mod(cell.y - cell.x, 4.0);           // where this crossing falls in the repeat
    bool warp = k < 3.0;                           // warp on top for three, weft for one
    float across = warp ? f.x : f.y;               // across the thread on top, 0–1
    float along = warp ? (k + f.y) / 3.0 : f.x;    // along its float, 0–1
    float round_ = sin(3.14159 * across);          // round in section: dark at its sides
    float bulge = 0.62 + 0.38 * sin(3.14159 * along);  // highest mid-float, dipping where it goes under
    // the thread's dye: the gradient along its own centre line. The weft is dyed deeper and a
    // little out of step with the warp, so the cloth shimmers two-tone as the colour moves
    vec2 mid = (cell + 0.5) * T;
    vec2 at = warp ? vec2(mid.x, gl_FragCoord.y) : vec2(gl_FragCoord.x, mid.y);
    float v = field(spaceAt(at), uT + (warp ? 0.0 : 1.1)) * (warp ? 1.0 : 0.6);
    vec3 c = ramp(v * (0.2 + 0.75 * pow(round_, 0.7) * bulge));
    // light: where the dye runs out the cloth is white, so each thread carries its own shade
    c *= mix(0.87 + 0.13 * pow(round_, 0.7) * bulge, 1.0, uDark);
    // the fibres' sheen along the thread's crown
    c = mix(c, uHi, clamp(pow(round_, 12.0) * bulge * v * 0.35, 0.0, 1.0));
    // the gap between threads
    vec3 gap = mix(uBg * 0.88, vec3(0.0), uDark);
    c = mix(gap, c, smoothstep(0.0, 0.18, round_));
    gl_FragColor = vec4(finish(c), 1.0);
  }
`;

// a colour turned round the hue wheel (about the grey axis), for tinted edges
const HUE = `
  vec3 hue(vec3 c, float a) {
    vec3 k = vec3(0.57735);
    float co = cos(a);
    return clamp(c * co + cross(k, c) * sin(a) + k * dot(k, c) * (1.0 - co), 0.0, 1.0);
  }
`;

const BEAM = `${COMMON}${HUE}
  void main() {
    vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
    vec2 sw = space();                                // the pointer's swirl, for the light inside
    float t = uT;
    float aspect = uRes.x / uRes.y;
    float px = 1.0 / uRes.y;
    // two great black curves, one above and one below, nearly touching: the light pours
    // between them from the left and pinches to a point
    float R = 0.52 + 0.012 * sin(t * 0.45);
    vec2 tip = vec2(0.04 + 0.015 * sin(t * 0.3), uPtr.y * 0.05 * uPtr.z);
    float gap = 0.6 * px;
    float dTop = length(uv - (tip + vec2(0.0, R + gap))) - R;
    float dBot = length(uv - (tip - vec2(0.0, R + gap))) - R;
    float dEdge = min(dTop, dBot);                    // > 0 between the curves
    float left = -0.5 * aspect;
    float s = clamp((uv.x - left) / (tip.x - left), 0.0, 1.0);   // 0 at the left, 1 at the tip
    vec2 q = sw - tip;
    float ang = atan(q.y, -q.x);
    float rho = length(q);
    // the colour never stops: bands of light stream in toward the tip, rays sway across them
    vec2 w = flow(vec2(rho * 2.4 - t * 0.55, ang * 2.2), t, 0.55);
    float stream = 0.5 + 0.5 * sin(w.x * 3.0 + w.y * 1.5);
    float rays = 0.5 + 0.5 * sin(ang * 9.0 + 1.6 * sin(ang * 3.0 - t * 0.7) + t * 0.45);
    rays = 0.6 * rays + 0.4 * (0.5 + 0.5 * sin(ang * 23.0 - t * 0.8 + 2.0 * sin(rho * 3.0 - t * 1.1)));
    float axis = exp(-pow(q.y / (0.32 * (1.0 - s) + 0.04), 2.0));   // brighter along the middle
    float v = 0.04 + 0.94 * pow(s, 0.95) + 0.2 * (rays - 0.5) * (0.3 + s) + 0.12 * axis * s
            + 0.26 * (stream - 0.5) * (0.3 + 0.7 * s);
    vec3 col = ramp(clamp(v, 0.0, 1.0));
    col = mix(col, uHi, smoothstep(0.72, 1.0, s) * (0.5 + 0.35 * axis));
    // a second hue drifts through it, and the curved edges catch it too
    vec3 tint = hue(mix(uC2, uC3, 0.4), 1.0);
    float drift = 0.5 + 0.5 * sin(rho * 4.0 - t * 0.9 + ang * 2.5 + w.y);
    col = mix(col, tint, 0.22 * drift * s * (1.0 - s) * 3.0);
    // the colours mix: two neighbouring hues swirl through the body on the flow
    vec2 m = flow(sw * 1.6 + vec2(t * 0.15, 0.0), t, 0.7);
    float mixA = 0.5 + 0.5 * sin(m.x * 1.8 + t * 0.4);
    float mixB = 0.5 + 0.5 * sin(m.y * 2.1 - t * 0.35);
    col = mix(col, hue(col, 0.9), 0.5 * mixA * mixA);
    col = mix(col, hue(col, -0.7), 0.4 * mixB * mixB);
    // prism: white light comes in along the line and splits through the point into a smooth
    // spectrum fanned across the beam, every hue blended into the next, white at the point
    float sx = 0.5 + ang * 0.6 + 0.07 * w.y + 0.06 * sin(t * 0.3) + 0.06 * (stream - 0.5);
    // (sky blue at the bottom through hot pink and orange to cream at the top, each weighted
    // softly into the next so there's no edge between them)
    float x = clamp(sx, 0.0, 1.0);
    float k0 = exp(-pow((x - 0.12) / 0.2, 2.0)), k1 = exp(-pow((x - 0.4) / 0.2, 2.0));
    float k2 = exp(-pow((x - 0.66) / 0.2, 2.0)), k3 = exp(-pow((x - 0.92) / 0.2, 2.0));
    vec3 spec = (vec3(0.42, 0.82, 0.96) * k0 + vec3(1.0, 0.33, 0.58) * k1 + vec3(1.0, 0.6, 0.22) * k2 + vec3(1.0, 0.9, 0.68) * k3) / (k0 + k1 + k2 + k3);
    float L = max(max(col.r, col.g), col.b);
    vec3 pcol = uDark > 0.5 ? spec * pow(L, 0.75) * 1.1 : mix(vec3(1.0), spec, 1.0 - min(min(col.r, col.g), col.b));
    pcol = mix(pcol, uDark > 0.5 ? vec3(L) : spec, smoothstep(0.6, 1.0, s) * (0.4 + 0.6 * axis));
    col = mix(col, clamp(pcol, 0.0, 1.0), uPrism);
    // and colour pumps back through it: pulses leave the point and swell out to the left,
    // each one a slightly different hue, fading as they spread
    float rw = rho + 0.035 * sin(ang * 5.0 + t * 0.8);
    float ph = (t * 0.32 - rw) * 13.0;
    float pulse = pow(0.5 + 0.5 * sin(ph), 6.0);
    vec3 pc = hue(mix(uC2, uC3, 0.6), 0.2 + 0.8 * sin(floor(ph / 6.2832 + 0.25) * 1.7));
    pc = mix(pc, spec, uPrism);
    float pk = pulse * (0.12 + 0.5 * s) * exp(-rho * 1.1);
    col = uDark > 0.5 ? col + pc * pk : mix(col, pc, clamp(pk * 1.4, 0.0, 1.0));
    float rim = exp(-max(dEdge, 0.0) * 16.0) * (0.35 + 0.5 * (1.0 - abs(2.0 * s - 1.0))) * (1.0 - smoothstep(0.6, 0.95, s));
    col = mix(col, mix(tint, spec, uPrism), rim * 0.55);
    float inside = smoothstep(-px, px, dEdge) * (1.0 - smoothstep(tip.x - px, tip.x + px, uv.x));
    vec3 o = uBg + (col - uBg) * inside;
    // from the point a thin line runs on to the right, white to tinted; the same pulses run
    // along it toward the point, carrying their colour into the beam
    float dy = abs(uv.y - tip.y);
    float run = clamp((uv.x - tip.x) / (0.5 * aspect - tip.x), 0.0, 1.0);
    float on = smoothstep(tip.x - px, tip.x + px, uv.x);
    float lph = (t * 0.32 + (uv.x - tip.x)) * 13.0;
    float lp = pow(0.5 + 0.5 * sin(lph), 6.0);
    vec3 lpc = hue(mix(uC2, uC3, 0.6), 0.2 + 0.8 * sin(floor(lph / 6.2832 + 0.25) * 1.7));
    vec3 white = mix(vec3(0.16), vec3(1.0), uDark);   // (on white, the light runs as ink)
    lpc = mix(lpc, white, uPrism);
    vec3 lc = mix(mix(uHi, white, uPrism), mix(hue(uC2, 1.0), white, uPrism), smoothstep(0.0, 0.9, run));
    lc = mix(lc, mix(lpc, uHi, 0.3), lp * 0.8);
    float la = exp(-dy / (px * 0.8)) * (0.7 - 0.3 * run + 0.6 * lp) * on;
    o = uDark > 0.5 ? o + lc * la : mix(o, lc, clamp(la, 0.0, 1.0));
    gl_FragColor = vec4(finish(o), 1.0);
  }
`;

const THERMAL = `${COMMON}${HUE}
  // a heat map: cold to hot, from your deep and mid colours, through a lavender and a peach,
  // to your mid turned round to orange and your deep to red
  vec3 heat(float T) {
    // (on white the cold end is a pale tint, not a dark smudge)
    vec3 s0 = mix(mix(uC3, vec3(1.0), 0.3), uC1 * 0.55, uDark), s1 = uC2 * 1.1, s2 = mix(hue(uC2, 0.9), uC3, 0.4);
    vec3 s4 = hue(uC2, 2.95) * 1.4, s5 = hue(uC1, 2.95) * 2.2;
    // every colour weighted by how near it sits on the scale, so the blend has no corners at
    // all: violet meeting orange passes through a soft pink
    float w0 = exp(-pow((T + 0.06) / 0.28, 2.0)), w1 = exp(-pow((T - 0.28) / 0.28, 2.0)), w2 = exp(-pow((T - 0.56) / 0.28, 2.0));
    float w4 = exp(-pow((T - 0.86) / 0.28, 2.0)), w5 = exp(-pow((T - 1.2) / 0.28, 2.0));
    vec3 c = (s0 * w0 + s1 * w1 + s2 * w2 + s4 * w4 + s5 * w5) / (w0 + w1 + w2 + w4 + w5);
    return clamp(c, 0.0, 1.0);
  }
  void main() {
    vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
    vec2 p = space();
    float t = uT;
    float aspect = uRes.x / uRes.y;
    // heat filling the whole frame: hot at the base, cold at the top; slow broad plumes rise
    // through it, so the bands drift and waver gently
    float v = uv.y + 0.5;
    // (all broad and slow-shaped, so it moves plainly but the blend stays smooth)
    vec2 f = flow(vec2(p.x * 0.7, p.y * 0.7 - t * 0.55), t * 1.4, 0.6);
    float T = 1.12 - 1.2 * v
            + 0.11 * sin(f.x * 1.5 + f.y)                         // plumes rising
            + 0.07 * sin(p.x * 1.3 - t * 1.1 + p.y * 0.8)         // swells rolling across
            + 0.09 * sin(t * 0.7) + 0.04 * sin(t * 1.9 + 1.0);    // the heat rising and falling
    // a little cooler toward the sides, so the warm bands turn violet there
    T -= 0.12 * pow(clamp(abs(uv.x) / (0.5 * aspect), 0.0, 1.0), 3.0) * (1.0 - 0.6 * v);
    // the pointer warms where it moves
    vec2 dp = uv - uPtr.xy;
    T += 0.3 * exp(-dot(dp, dp) * 9.0) * uPtr.z;
    vec3 o = heat(T);
    gl_FragColor = vec4(finish(o), 1.0);
  }
`;

const MESH = `${COMMON}${HUE}
  float pool(vec2 q, vec2 c) { vec2 d = q - c; return exp(-dot(d, d) * 6.0); }
  void main() {
    vec2 p = space();
    float t = uT;
    float aspect = uRes.x / uRes.y;
    // a gentle warp, so the pools are never quite round
    vec2 q = p + 0.08 * vec2(sin(p.y * 2.1 + t * 0.6), sin(p.x * 1.7 - t * 0.5));
    // five pools of colour, each drifting on its own slow loop round the frame
    vec2 R = vec2(0.42 * aspect, 0.32);
    float wa = pool(q, R * vec2(sin(t * 0.62), cos(t * 0.54)));
    float wb = pool(q, R * vec2(sin(t * 0.46 + 2.1), sin(t * 0.74 + 1.0)));
    float wc = pool(q, R * vec2(cos(t * 0.58 + 4.0), sin(t * 0.42 + 3.0)));
    float wd = pool(q, R * vec2(sin(t * 0.38 + 5.0), cos(t * 0.66 + 2.0)));
    float we = pool(q, R * vec2(cos(t * 0.7 + 1.3), cos(t * 0.5 + 4.4)));
    // your deep, mid and light colours, and the mid turned toward violet and toward teal
    vec3 col = (uC1 * 0.8 * wa + uC2 * 1.1 * wb + uC3 * wc + uC4 * wd + uC5 * we + uC1 * 0.002)
             / (wa + wb + wc + wd + we + 0.002);
    // on white, softer: a little toward white
    col = mix(mix(col, vec3(1.0), 0.08), col, uDark);
    gl_FragColor = vec4(finish(col), 1.0);
  }
`;

// the theme's colours: [background, deep, mid, light, highlight]
const PALETTE = {
  dark: { mesh: ["#05070d", "#0b2a5e", "#2f74d6", "#bfe0ff", "#f5faff"], thermal: ["#000000", "#0a1f8f", "#1d6fe0", "#c9d4ff", "#ffffff"], beam: ["#060608", "#06204a", "#1478d4", "#5fd0f5", "#f2fbff"], weave: ["#010205", "#0b2a5e", "#2f74d6", "#bfe0ff", "#f5faff"], fluted: ["#000103", "#03204f", "#0b62e6", "#36dcff", "#c8f7ff"], glass: ["#010205", "#0c2a5c", "#2f72cf", "#a6d0ff", "#f3f9ff"], silk: ["#010205", "#0b2a5e", "#2f74d6", "#bfe0ff", "#f5faff"] },
  light: { mesh: ["#ffffff", "#c9defb", "#5f9cec", "#1f5bb6", "#ffffff"], thermal: ["#ffffff", "#0a1f8f", "#1d6fe0", "#c9d4ff", "#ffffff"], beam: ["#ffffff", "#cfe2ff", "#3f7ee8", "#0b2f8a", "#123a9c"], weave: ["#ffffff", "#c9defb", "#5f9cec", "#1f5bb6", "#ffffff"], fluted: ["#ffffff", "#cfe6ff", "#3b8cf0", "#0a3fa8", "#ffffff"], glass: ["#ffffff", "#d3e5ff", "#6ea8f2", "#1d58b3", "#2d63bd"], silk: ["#ffffff", "#c9defb", "#5f9cec", "#1f5bb6", "#ffffff"] },
};

const hex = h => { const n = parseInt(h.replace("#", "").padEnd(6, "0").slice(0, 6), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };
// a colour turned round the hue wheel (about the grey axis), as the shaders' hue()
const hueTurn = (c, a) => {
  const k = 0.57735, co = Math.cos(a), si = Math.sin(a), d = k * (c[0] + c[1] + c[2]) * (1 - co);
  const x = [k * (c[2] - c[1]), k * (c[0] - c[2]), k * (c[1] - c[0])];   // k × c
  return c.map((v, i) => Math.max(0, Math.min(1, v * co + x[i] * si + k * d)));
};
const toRGB = c => {
  if (Array.isArray(c)) return c;
  if (/^#/.test(c)) return hex(c.length === 4 ? "#" + [...c.slice(1)].map(x => x + x).join("") : c);
  const m = String(c).match(/[\d.]+/g) || [0, 0, 0];
  return [m[0] / 255, m[1] / 255, m[2] / 255];
};

export class GradientEngine {
  /**
   * @param {HTMLElement} root  the element to fill (its canvas is made here)
   * @param {{ variant?: "glass" | "silk" | "fluted" | "weave" | "beam" | "thermal" | "mesh", prism?: boolean, speed?: number, dither?: number, interactive?: boolean, paused?: boolean, colors?: readonly string[] }} [o]
   */
  constructor(root, o = {}) {
    this.root = root;
    // its canvas: the one in the markup if there is one, or one of its own
    this.cv = root.querySelector(":scope > canvas.grad__canvas");
    if (!this.cv) {
      this.cv = document.createElement("canvas");
      this.cv.className = "grad__canvas";
      this.cv.setAttribute("aria-hidden", "true");
      root.prepend(this.cv);
      this.ownCanvas = true;
    }
    this.gl = this.cv.getContext("webgl", { antialias: false, alpha: false, premultipliedAlpha: false, preserveDrawingBuffer: false });
    this.reduce = matchMedia("(prefers-reduced-motion: reduce)");
    this.t = Math.random() * 40;           // each starts somewhere of its own in the flow
    this.last = 0;
    this.visible = true;
    this.ptr = { x: 0, y: 0, z: 0, tx: 0, ty: 0, stir: 0, inside: false };
    this.progs = {};
    this.opts = { variant: "glass", speed: 1, dither: 0.3, interactive: true, paused: false, colors: undefined };
    if (this.gl) {
      const gl = this.gl;
      this.buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    }
    this.set(o);
    this.ro = new ResizeObserver(() => this.#size());
    this.ro.observe(root);
    this.io = new IntersectionObserver(([e]) => { this.visible = e.isIntersecting; this.#wake(); });
    this.io.observe(root);
    this.themes = new MutationObserver(recs => { if (recs.some(r => r.target.contains(this.root))) { this.#colours(); this.#wake(true); } });
    this.themes.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"], subtree: true });
    this.onVis = () => this.#wake(true);
    document.addEventListener("visibilitychange", this.onVis);
    this.reduce.addEventListener?.("change", this.onVis);
    this.onMove = e => this.#move(e);
    this.onLeave = () => { this.ptr.inside = false; };
    root.addEventListener("pointermove", this.onMove);
    root.addEventListener("pointerleave", this.onLeave);
    this.#size();
  }

  set(o = {}) {
    for (const k of Object.keys(o)) if (o[k] !== undefined || k === "colors") this.opts[k] = o[k];
    this.#colours(!("variant" in o && o.variant !== undefined && this.lastVariant !== o.variant) && !!this.pal);
    this.lastVariant = this.opts.variant;
    this.#wake(true);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect(); this.io.disconnect(); this.themes.disconnect();
    document.removeEventListener("visibilitychange", this.onVis);
    this.reduce.removeEventListener?.("change", this.onVis);
    this.root.removeEventListener("pointermove", this.onMove);
    this.root.removeEventListener("pointerleave", this.onLeave);
    // free the GPU context only if the canvas was ours (one in the markup is reused, as when React mounts it twice)
    if (this.ownCanvas) { this.gl?.getExtension("WEBGL_lose_context")?.loseContext(); this.cv.remove(); }
    else if (this.gl) { for (const k in this.progs) this.gl.deleteProgram(this.progs[k].p); this.gl.deleteBuffer(this.buf); }
  }

  #program(variant) {
    if (this.progs[variant]) return this.progs[variant];
    const gl = this.gl;
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.warn("[fabric gradient]", gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, { silk: SILK, fluted: FLUTED, weave: WEAVE, beam: BEAM, thermal: THERMAL, mesh: MESH }[variant] || GLASS));
    gl.bindAttribLocation(p, 0, "a");
    gl.linkProgram(p);
    const loc = {};
    for (const u of ["uRes", "uT", "uPtr", "uBg", "uC1", "uC2", "uC3", "uHi", "uLevels", "uCell", "uDark", "uScale", "uPrism", "uC4", "uC5"]) loc[u] = gl.getUniformLocation(p, u);
    return (this.progs[variant] = { p, loc });
  }

  // blend: ease into the new colours (a change of colours); otherwise (theme switch, first draw) take them at once
  #colours(blend = false) {
    const v = this.#variant;
    const dark = (this.root.closest("[data-theme]")?.getAttribute("data-theme") || "dark") !== "light";
    const pal = PALETTE[dark ? "dark" : "light"][v].map(toRGB);
    const own = this.opts.colors;
    if (own?.length) {
      const cs = own.map(toRGB);
      // yours: deep, mid, light (a single colour gives its own three shades)
      const [a, b = a, c = b] = cs;
      if (dark || v === "thermal" || cs.length > 3) { pal[1] = a; pal[2] = b; pal[3] = c; }   // (thermal, and a full mesh palette, keep your order)
      else { pal[1] = c; pal[2] = b; pal[3] = a; if (v === "glass") pal[4] = a; }   // (light glass: its rim in your deep colour)
    }
    // mesh's fourth and fifth pools: yours, or your mid turned toward violet and toward teal
    const mul = (c, k) => c.map(x => Math.min(1, x * k));
    pal[5] = own?.[3] ? toRGB(own[3]) : mul(hueTurn(pal[2], 0.8), 1.15);
    pal[6] = own?.[4] ? toRGB(own[4]) : mul(hueTurn(pal[2].map((x, i) => x * 0.7 + pal[3][i] * 0.3), -0.7), 1.1);
    this.target = pal;
    if (!blend || !this.pal || !this.#running) this.pal = pal.map(c => c.slice());
    this.dark = dark;
  }

  #size() {
    const r = this.root.getBoundingClientRect();
    // full density for the rims and the dither's dots, but no more than ~2.6M pixels a frame
    let s = Math.min(2, Math.max(1, devicePixelRatio || 1));
    const px = r.width * r.height * s * s;
    if (px > 2.6e6) s *= Math.sqrt(2.6e6 / px);
    this.scale = s;
    const w = Math.max(1, Math.round(r.width * s)), h = Math.max(1, Math.round(r.height * s));
    if (this.cv.width !== w || this.cv.height !== h) { this.cv.width = w; this.cv.height = h; }
    this.css = { w: r.width, h: r.height };
    this.#wake(true);
  }

  #move(e) {
    if (!this.opts.interactive) return;
    const r = this.root.getBoundingClientRect();
    // the shader's space: centred, height 1, y up
    const x = (e.clientX - r.left - r.width / 2) / r.height, y = -(e.clientY - r.top - r.height / 2) / r.height;
    const p = this.ptr;
    if (!p.inside) { p.x = p.tx = x; p.y = p.ty = y; }
    p.stir = Math.min(1, p.stir + Math.hypot(x - p.tx, y - p.ty) * 3);
    p.tx = x; p.ty = y; p.inside = true;
    this.#wake();
  }

  get #variant() { return ["silk", "fluted", "weave", "beam", "thermal", "mesh"].includes(this.opts.variant) ? this.opts.variant : "glass"; }

  get #running() { return !this.opts.paused && this.visible && !document.hidden && !this.reduce.matches; }

  #wake(redraw = false) {
    if (!this.gl) return;
    if (this.#running) {
      if (!this.raf) { this.last = 0; this.raf = requestAnimationFrame(t => this.#frame(t)); }
    } else if (redraw) {
      cancelAnimationFrame(this.raf); this.raf = 0;
      this.#draw();
    }
  }

  #frame(now) {
    this.raf = 0;
    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 0;
    this.last = now;
    this.t += dt * 0.45 * (this.opts.speed ?? 1);
    const p = this.ptr;
    // the swirl follows the pointer, builds as it moves and eases out when it stops
    p.x += (p.tx - p.x) * Math.min(1, dt * 6);
    p.y += (p.ty - p.y) * Math.min(1, dt * 6);
    p.z += (p.stir * (p.inside ? 1 : 0) - p.z) * Math.min(1, dt * 2.4);
    p.stir *= Math.exp(-dt * 1.6);
    // new colours ease in over about half a second
    const k = Math.min(1, dt * 7);
    for (let i = 0; i < this.pal.length; i++) for (let j = 0; j < 3; j++) this.pal[i][j] += (this.target[i][j] - this.pal[i][j]) * k;
    this.#draw();
    if (this.#running) this.raf = requestAnimationFrame(t => this.#frame(t));
  }

  #draw() {
    const gl = this.gl;
    if (!gl || !this.pal) return;
    const { p, loc } = this.#program(this.#variant);
    gl.viewport(0, 0, this.cv.width, this.cv.height);
    gl.useProgram(p);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const d = Math.max(0, Math.min(1, this.opts.dither ?? 0.3));
    gl.uniform2f(loc.uRes, this.cv.width, this.cv.height);
    gl.uniform1f(loc.uT, this.t);
    gl.uniform3f(loc.uPtr, this.ptr.x, this.ptr.y, this.ptr.z);
    const [bg, c1, c2, c3, hi, c4, c5] = this.pal;
    gl.uniform3fv(loc.uC4, c4); gl.uniform3fv(loc.uC5, c5);
    gl.uniform3fv(loc.uBg, bg); gl.uniform3fv(loc.uC1, c1); gl.uniform3fv(loc.uC2, c2); gl.uniform3fv(loc.uC3, c3); gl.uniform3fv(loc.uHi, hi);
    // smooth (≈48 steps a channel, grain finer than you'd see) to the library's coarse dots (4 steps, 2px cells)
    // (on white, finer grain: a step down from white reads as a grey speck)
    const lv = 48 - 44 * Math.pow(d, 0.7);
    gl.uniform1f(loc.uLevels, Math.round(this.dark || d > 0.6 ? lv : lv * 2));
    gl.uniform1f(loc.uCell, Math.max(1, Math.round(this.scale * (d > 0.6 ? 2 : 1))));
    gl.uniform1f(loc.uDark, this.dark ? 1 : 0);
    gl.uniform1f(loc.uScale, this.scale);
    gl.uniform1f(loc.uPrism, this.opts.prism ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

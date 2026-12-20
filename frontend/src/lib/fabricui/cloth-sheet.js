/*
 * cloth-sheet.js — a small sheet of sheer cloth, simulated and drawn on a
 * canvas. Shared by Hold to delete (the list row's cloth) and the Hold
 * button (its red fabric fill).
 *
 *   const cloth = new ClothSheet(canvas, { tint, opacity });
 *   cloth.resize(W, H);                 // canvas size, css px
 *   const S = cloth.build(box, offX);   // a sheet laid over box {x,y,w,h}, shifted offX
 *   cloth.step(dt, pins);               // advance; pins: [[particle, x, y, z, weight], …]
 *   cloth.draw({ alpha, clip, round }); // clip: a rounded box {x,y,w,h,r} it stays inside, or null;
 *                                       // round: the sheet's own corner radius
 *   cloth.clear();
 *
 * The sheet is position-based cloth (stretch, shear and bend constraints)
 * lying on the surface under gravity, gripping it a little. It's drawn as
 * the library's sheer cloth: a fine knit you can see through (denser seen
 * edge-on, sheerer stretched), the dithered fold shade and a sheen; `hem`
 * adds a turned-over edge. `tint` is its colour (0–1 rgb); `opacity` the
 * knit's [solid, hole] cover.
 */
import { Dither } from "./dither";

export class ClothSheet {
  static SP = 7;            // particle spacing, px
  static ITERS = 8;
  static HZ = 120;
  static G = 1400;          // gravity into the surface, px/s²
  static F = 900;           // perspective, px

  /**
   * @param {HTMLCanvasElement} canvas
   * @param {{ tint?: number[], opacity?: number[], hem?: boolean }} [options]
   */
  constructor(canvas, { tint, opacity = [0.8, 0.42], hem = false } = {}) {
    this.canvas = canvas;
    this.hem = hem;
    // no tint given: the theme's cloth colour (--fabric-cloth, "r g b" 0–255), read when it's built
    this.ownTint = !tint;
    this.tint = tint || [0.27, 0.268, 0.264];
    this.fold = 0.6;
    this.opacity = opacity;
    this.gl = canvas.getContext("webgl2", { antialias: true, premultipliedAlpha: true, alpha: true, depth: true });
    this.acc = 0;
    if (this.gl) this.#initGL();
  }

  get ok() { return !!this.gl; }

  resize(W, H) {
    this.dpr = Math.min(2, devicePixelRatio || 1);
    const w = Math.round(W * this.dpr), h = Math.round(H * this.dpr);
    // (setting a canvas's size clears it, even to the size it has)
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
    // drawn 1:1, in whole device pixels: a canvas stretched by a fraction of a
    // pixel to fill its box (its box mid-resize) resamples the knit's 1–2px
    // dither into a smear
    this.W = w / this.dpr; this.H = h / this.dpr;
    this.canvas.style.width = this.W + "px";
    this.canvas.style.height = this.H + "px";
  }

  build(box, offX = 0) {
    // the theme, now (it can change between holds): the cloth's colour and how deep its folds go
    const cs = getComputedStyle(this.canvas);
    if (this.ownTint) {
      const t = cs.getPropertyValue("--fabric-cloth").trim().split(/\s+/).map(Number);
      if (t.length === 3 && t.every(Number.isFinite)) this.tint = t.map(v => v / 255);
    }
    const f = parseFloat(cs.getPropertyValue("--fabric-fold-shade"));
    this.fold = Number.isFinite(f) ? f : 0.6;
    const SP = ClothSheet.SP;
    const cw = box.w, ch = box.h;
    const nx = Math.max(2, Math.round(cw / SP) + 1), ny = Math.max(3, Math.round(ch / SP) + 1), n = nx * ny;
    const sx = cw / (nx - 1), sy = ch / (ny - 1);
    const S = {
      nx, ny, n, sx, sy, cw, ch, box,
      p: new Float32Array(3 * n), q: new Float32Array(3 * n), pp: new Float32Array(3 * n), rp: new Float32Array(3 * n),
      r: new Float32Array(2 * n),      // laid over the box
    };
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i, x = box.x + i * sx, y = box.y + j * sy;
      S.r[2 * k] = x; S.r[2 * k + 1] = y;
      S.p[3 * k] = x + offX; S.p[3 * k + 1] = y; S.p[3 * k + 2] = 0;
    }
    S.q.set(S.p); S.pp.set(S.p);
    const c = [];
    const L = (a, b) => Math.hypot(S.r[2 * b] - S.r[2 * a], S.r[2 * b + 1] - S.r[2 * a + 1]);
    const add = (a, b, k) => c.push(a, b, L(a, b), k);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      if (i + 1 < nx) add(k, k + 1, 1);
      if (j + 1 < ny) add(k, k + nx, 1);
      if (i + 1 < nx && j + 1 < ny) add(k, k + nx + 1, 0.5);
      if (i > 0 && j + 1 < ny) add(k, k + nx - 1, 0.5);
      if (i + 2 < nx) add(k, k + 2, 0.12);
      if (j + 2 < ny) add(k, k + 2 * nx, 0.12);
    }
    S.C = new Float32Array(c);
    S.ux = 2 * nx - 1; S.uy = 2 * ny - 1;
    S.U = new Float32Array(3 * S.ux * S.uy);
    S.T = new Float32Array(3 * S.ux * ny);
    S.V = new Float32Array(9 * S.ux * S.uy);
    const idx = new Uint16Array((S.ux - 1) * (S.uy - 1) * 6);
    let m = 0;
    for (let j = 0; j < S.uy - 1; j++) for (let i = 0; i < S.ux - 1; i++) {
      const a = j * S.ux + i, b = a + 1, cc = a + S.ux, d = cc + 1;
      idx[m++] = a; idx[m++] = b; idx[m++] = cc;
      idx[m++] = b; idx[m++] = d; idx[m++] = cc;
    }
    S.idx = idx; S.icount = m;
    this.S = S;
    this.acc = 0;
    return S;
  }

  // fixed steps (an even step keeps Verlet smooth); drawn between the last two
  step(dt, pins) {
    const h = 1 / ClothSheet.HZ;
    this.acc = Math.min(4 * h, this.acc + dt);
    const N = Math.floor(this.acc / h + 1e-6);
    this.acc -= N * h;
    for (let s = 0; s < N; s++) { this.S.pp.set(this.S.p); this.#sub(h, pins); }
  }

  #sub(h, pins) {
    const S = this.S, { p, q, n, C } = S;
    const g = ClothSheet.G * h * h;
    for (let i = 0; i < n; i++) {
      const a = 3 * i;
      const vx = (p[a] - q[a]) * 0.99, vy = (p[a + 1] - q[a + 1]) * 0.99, vz = (p[a + 2] - q[a + 2]) * 0.98;
      q[a] = p[a]; q[a + 1] = p[a + 1]; q[a + 2] = p[a + 2];
      p[a] += vx; p[a + 1] += vy; p[a + 2] += vz - g;
    }
    const m = C.length / 4;
    for (let it = 0; it < ClothSheet.ITERS; it++) {
      for (let c = 0; c < m; c++) {
        const a = 3 * C[4 * c], b = 3 * C[4 * c + 1];
        const dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d < 1e-6) continue;
        const f = ((d - C[4 * c + 2]) / d) * 0.5 * C[4 * c + 3];
        p[a] += dx * f; p[a + 1] += dy * f; p[a + 2] += dz * f;
        p[b] -= dx * f; p[b + 1] -= dy * f; p[b + 2] -= dz * f;
      }
      for (const [k, x, y, z, w] of pins) {
        const a = 3 * k;
        p[a] += (x - p[a]) * w; p[a + 1] += (y - p[a + 1]) * w; p[a + 2] += (z - p[a + 2]) * w;
      }
      for (let i = 0; i < n; i++) if (p[3 * i + 2] < 0) p[3 * i + 2] = 0;
    }
    // lying on the surface, it grips a little
    for (let i = 0; i < n; i++) {
      const a = 3 * i;
      if (p[a + 2] <= 0.05) { p[a] = q[a] + (p[a] - q[a]) * 0.86; p[a + 1] = q[a + 1] + (p[a + 1] - q[a + 1]) * 0.86; }
    }
  }

  // ------------------------------------------------------------ WebGL

  #initGL() {
    const gl = this.gl;
    const vs = `#version 300 es
      in vec3 aP; in vec3 aN; in vec2 aUV; in float aS;
      uniform vec2 uCanvas;
      out vec3 vN; out vec2 vUV; out float vS;
      void main() {
        gl_Position = vec4(aP.x / uCanvas.x * 2.0 - 1.0, 1.0 - aP.y / uCanvas.y * 2.0, clamp(-aP.z / 400.0, -1.0, 1.0), 1.0);
        vN = aN; vUV = aUV; vS = aS;
      }`;
    const fs = `#version 300 es
      precision highp float;
      in vec3 vN; in vec2 vUV; in float vS;
      uniform float uAlpha; uniform float uCell; uniform vec2 uSize; uniform vec3 uTint; uniform float uFold; uniform vec2 uCover; uniform float uHem; uniform float uRound;
      uniform vec4 uClip; uniform float uRad; uniform float uClipOn; uniform float uDpr; uniform float uCssH;
      out vec4 o;
      ${Dither.GLSL}
      void main() {
        // kept inside a rounded box when asked (a row, a button)
        float inside = 1.0;
        if (uClipOn > 0.5) {
          vec2 pc = vec2(gl_FragCoord.x / uDpr, uCssH - gl_FragCoord.y / uDpr);
          vec2 hs = uClip.zw * 0.5, q = abs(pc - (uClip.xy + hs)) - (hs - uRad);
          float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uRad;
          inside = clamp(0.5 - sd, 0.0, 1.0);
          if (inside <= 0.0) discard;
        }
        // the sheet's own corners can be rounded (so it stays rounded however it moves)
        if (uRound > 0.0) {
          vec2 hs = uSize * 0.5, q = abs(vUV - hs) - (hs - uRound);
          float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uRound;
          float w = fwidth(sd) + 0.001;
          inside *= clamp(0.5 - sd / w, 0.0, 1.0);
          if (inside <= 0.0) discard;
        }
        vec3 n = normalize(vN);
        if (!gl_FrontFacing) n = -n;
        // the knit: rows of little loops, each row offset by half a loop
        vec2 k = vUV / vec2(3.4, 3.0);
        k.x += 0.5 * mod(floor(k.y), 2.0);
        vec2 f = fract(k) - 0.5;
        float d = length(f * vec2(1.0, 1.3));
        float aa = fwidth(d) + 0.02;
        float hole = 1.0 - smoothstep(0.27 - aa, 0.27 + aa, d);
        hole *= clamp(2.2 - length(fwidth(k)) * 3.0, 0.0, 1.0);
        float a = mix(uCover.x, uCover.y, hole);
        float cz = max(abs(n.z), 0.22);
        a = 1.0 - pow(1.0 - a, 1.0 / cz);
        a *= 1.0 - 0.3 * clamp(vS * 6.0, 0.0, 1.0);
        // light: dithered fold shade, a satin sheen
        vec3 K = normalize(vec3(-0.45, -0.6, 1.0));
        float lit = dot(n, K) / K.z;
        float dark = clamp((1.0 - lit) * 2.0 - 0.03, 0.0, 1.0);
        float lite = clamp((lit - 1.0) * 2.2 - 0.02, 0.0, 1.0);
        float b = bayer4(gl_FragCoord.xy / uCell) + 1.0 / 32.0;
        float qd = (floor(dark * 4.0) + step(b, fract(dark * 4.0))) / 4.0;
        float ql = (floor(lite * 3.0) + step(b, fract(lite * 3.0))) / 3.0;
        vec3 H = normalize(K + vec3(0.0, 0.0, 1.0));
        float sheen = max(0.0, pow(max(dot(n, H), 0.0), 16.0) - pow(H.z, 16.0) * 0.85);
        // the hem: a turned-over edge, denser and a touch lighter
        vec2 e = min(vUV, uSize - vUV);
        float hem = (1.0 - smoothstep(2.0, 3.2, min(e.x, e.y))) * uHem;
        a = mix(a, 0.96, hem);
        vec3 rgb = uTint * (1.0 - qd * uFold) + vec3(ql * 0.1 + sheen * 0.3) + uTint * 0.13 * (1.0 - hole) + vec3(0.05) * hem;
        o = vec4(rgb * a, a) * uAlpha * inside;
      }`;
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, vs));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(prog);
    gl.useProgram(prog);
    this.prog = prog;
    this.u = {};
    for (const n of ["uCanvas", "uAlpha", "uCell", "uSize", "uTint", "uFold", "uCover", "uHem", "uRound", "uClip", "uRad", "uClipOn", "uDpr", "uCssH"]) this.u[n] = gl.getUniformLocation(prog, n);
    this.vbo = gl.createBuffer();
    this.ibo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    const at = (name, size, off) => {
      const l = gl.getAttribLocation(prog, name);
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, size, gl.FLOAT, false, 36, off * 4);
    };
    at("aP", 3, 0); at("aN", 3, 3); at("aUV", 2, 6); at("aS", 1, 8);
    gl.frontFace(gl.CW);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  clear() {
    const gl = this.gl;
    if (!gl) return;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }

  static #cr(a, b, c, d) { return (-a + 9 * b + 9 * c - d) / 16; }

  draw({ alpha = 1, clip = null, round = 0 } = {}) {
    const gl = this.gl, S = this.S;
    if (!gl || !S) return;
    const { nx, ny, ux, uy, U, T, V, rp } = S;
    const f = Math.min(1, this.acc * ClothSheet.HZ);
    for (let i = 0; i < rp.length; i++) rp[i] = S.pp[i] + (S.p[i] - S.pp[i]) * f;
    const p = rp, cr = ClothSheet.#cr;
    for (let j = 0; j < ny; j++) for (let i = 0; i < ux; i++) {
      const o = 3 * (j * ux + i);
      for (let c = 0; c < 3; c++) {
        if (i % 2 === 0) { T[o + c] = p[3 * (j * nx + i / 2) + c]; continue; }
        const i1 = (i - 1) / 2, i0 = Math.max(0, i1 - 1), i2 = i1 + 1, i3 = Math.min(nx - 1, i2 + 1);
        T[o + c] = cr(p[3 * (j * nx + i0) + c], p[3 * (j * nx + i1) + c], p[3 * (j * nx + i2) + c], p[3 * (j * nx + i3) + c]);
      }
    }
    for (let j = 0; j < uy; j++) for (let i = 0; i < ux; i++) {
      const o = 3 * (j * ux + i);
      for (let c = 0; c < 3; c++) {
        if (j % 2 === 0) { U[o + c] = T[3 * ((j / 2) * ux + i) + c]; continue; }
        const j1 = (j - 1) / 2, j0 = Math.max(0, j1 - 1), j2 = j1 + 1, j3 = Math.min(ny - 1, j2 + 1);
        U[o + c] = cr(T[3 * (j0 * ux + i) + c], T[3 * (j1 * ux + i) + c], T[3 * (j2 * ux + i) + c], T[3 * (j3 * ux + i) + c]);
      }
    }
    const F = ClothSheet.F, cx = S.box.x + S.box.w / 2, cy = S.box.y + S.box.h / 2;
    const hx = S.sx / 2, hy = S.sy / 2;
    for (let j = 0; j < uy; j++) for (let i = 0; i < ux; i++) {
      const v = j * ux + i, o = 3 * v, w = 9 * v;
      const l = 3 * (j * ux + Math.max(0, i - 1)), r = 3 * (j * ux + Math.min(ux - 1, i + 1));
      const u = 3 * (Math.max(0, j - 1) * ux + i), d = 3 * (Math.min(uy - 1, j + 1) * ux + i);
      const ax = U[r] - U[l], ay = U[r + 1] - U[l + 1], az = U[r + 2] - U[l + 2];
      const bx = U[d] - U[u], by = U[d + 1] - U[u + 1], bz = U[d + 2] - U[u + 2];
      const x = U[o], y = U[o + 1], z = U[o + 2], k = F / (F - z);
      V[w] = cx + (x - cx) * k; V[w + 1] = cy + (y - cy) * k; V[w + 2] = z;
      V[w + 3] = ay * bz - az * by; V[w + 4] = az * bx - ax * bz; V[w + 5] = ax * by - ay * bx;
      V[w + 6] = i * hx; V[w + 7] = j * hy;
      const sa = Math.hypot(ax, ay, az) / (((r - l) / 3) * hx), sb = Math.hypot(bx, by, bz) / (((d - u) / 3 / ux) * hy);
      V[w + 8] = Math.max(0, sa - 1) + Math.max(0, sb - 1);
    }
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    if (this.vS !== S) {
      gl.bufferData(gl.ARRAY_BUFFER, V.byteLength, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, S.idx, gl.STATIC_DRAW);
      this.vS = S;
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, V);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo);
    const u = this.u;
    gl.uniform2f(u.uCanvas, this.W, this.H);
    gl.uniform1f(u.uAlpha, alpha);
    gl.uniform1f(u.uCell, 2 * this.dpr);
    gl.uniform2f(u.uSize, S.cw, S.ch);
    gl.uniform3f(u.uTint, ...this.tint);
    gl.uniform1f(u.uFold, this.fold);
    gl.uniform2f(u.uCover, ...this.opacity);
    gl.uniform1f(u.uHem, this.hem ? 1 : 0);
    gl.uniform1f(u.uRound, round);
    gl.uniform1f(u.uClipOn, clip ? 1 : 0);
    if (clip) { gl.uniform4f(u.uClip, clip.x, clip.y, clip.w, clip.h); gl.uniform1f(u.uRad, clip.r || 0); }
    gl.uniform1f(u.uDpr, this.dpr);
    gl.uniform1f(u.uCssH, this.H);
    // only the top layer of cloth: depth first, then colour
    gl.depthFunc(gl.LESS); gl.depthMask(true); gl.colorMask(false, false, false, false);
    gl.drawElements(gl.TRIANGLES, S.icount, gl.UNSIGNED_SHORT, 0);
    gl.depthFunc(gl.LEQUAL); gl.depthMask(false); gl.colorMask(true, true, true, true);
    gl.drawElements(gl.TRIANGLES, S.icount, gl.UNSIGNED_SHORT, 0);
  }
}

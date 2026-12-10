// render3d/gl3d.js — small helpers for the opt-in smooth 3D view (`?view=3d`,
// render3d/match3d.js): column-major mat4 camera math, procedural meshes
// (unit capsule, static vertex buffers) and an MSAA colour+depth target.
//
// Render space (right-handed, GL style): X = world x (across), Y = −world y
// (world y runs DOWN the pixel screen, src/README.md), Z = up. Everything the
// 3D view draws is converted world → render once, on the CPU, when its
// instance / vertex data is written.
//
// Presentation only: never imported by the sim, so plain Math is fine.

/** out = perspective(fovy rad, aspect, near, far), column-major (GL clip z −1..1). */
export function perspective(out, fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
  out.fill(0);
  out[0] = f / aspect; out[5] = f;
  out[10] = (far + near) * nf; out[11] = -1;
  out[14] = 2 * far * near * nf;
  return out;
}

/** out = orthographic box, column-major. */
export function ortho(out, l, r, b, t, n, f) {
  out.fill(0);
  out[0] = 2 / (r - l); out[5] = 2 / (t - b); out[10] = -2 / (f - n);
  out[12] = -(r + l) / (r - l); out[13] = -(t + b) / (t - b); out[14] = -(f + n) / (f - n); out[15] = 1;
  return out;
}

/** out = view matrix looking from eye at target (up hint), column-major, right-handed. */
export function lookAt(out, eye, target, up) {
  let zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
  let l = Math.hypot(zx, zy, zz) || 1; zx /= l; zy /= l; zz /= l;
  let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
  l = Math.hypot(xx, xy, xz) || 1; xx /= l; xy /= l; xz /= l;
  const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
  out[0] = xx; out[1] = yx; out[2] = zx; out[3] = 0;
  out[4] = xy; out[5] = yy; out[6] = zy; out[7] = 0;
  out[8] = xz; out[9] = yz; out[10] = zz; out[11] = 0;
  out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
  out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
  out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
  out[15] = 1;
  return out;
}

/** out = a · b (column-major). out may alias neither. */
export function mul(out, a, b) {
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  }
  return out;
}

/**
 * Unit capsule: rings of a unit sphere split at the equator. Each vertex has
 * aOff (unit-sphere offset; z = along the capsule axis) and aEnd (0 = the A
 * hemisphere, 1 = the B hemisphere); the vertex shader places the two
 * hemispheres at the capsule ends, so the equator rings form the cylinder.
 * Returns { pos: Float32Array (x,y,z,end per vertex), idx: Uint16Array }.
 */
export function capsuleMesh(seg = 14, rings = 6) {
  const pos = [], idx = [];
  const rows = [];
  // bottom hemisphere: lat −90°..0 (end 0); top: 0..90° (end 1)
  for (let h = 0; h < 2; h++) {
    for (let k = 0; k <= rings; k++) {
      const lat = h === 0 ? -Math.PI / 2 + (k / rings) * (Math.PI / 2) : (k / rings) * (Math.PI / 2);
      rows.push({ lat, end: h });
    }
  }
  for (const { lat, end } of rows) {
    const cz = Math.sin(lat), cr = Math.cos(lat);
    for (let s = 0; s <= seg; s++) {
      const a = (s / seg) * Math.PI * 2;
      pos.push(cr * Math.cos(a), cr * Math.sin(a), cz, end);
    }
  }
  const W = seg + 1;
  for (let r = 0; r < rows.length - 1; r++) {
    for (let s = 0; s < seg; s++) {
      const a = r * W + s, b = a + 1, c = a + W, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  return { pos: new Float32Array(pos), idx: new Uint16Array(idx) };
}

/**
 * Growable static mesh builder: vertices (pos3, normal3, rgb3, mat1) = 10 floats.
 *   const mb = meshBuilder(); mb.quad(p0, p1, p2, p3, rgb, mat); mb.box(...); mb.data()
 */
export function meshBuilder() {
  const v = [];
  const nrm = (a, b, c) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const wx = c[0] - a[0], wy = c[1] - a[1], wz = c[2] - a[2];
    let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    const l = Math.hypot(nx, ny, nz) || 1;
    return [nx / l, ny / l, nz / l];
  };
  const vert = (p, n, rgb, mat) => v.push(p[0], p[1], p[2], n[0], n[1], n[2], rgb[0], rgb[1], rgb[2], mat);
  const mb = {
    /** Quad p0 p1 p2 p3 (counter-clockwise seen from the front). */
    quad(p0, p1, p2, p3, rgb, mat = 0) {
      const n = nrm(p0, p1, p2);
      vert(p0, n, rgb, mat); vert(p1, n, rgb, mat); vert(p2, n, rgb, mat);
      vert(p0, n, rgb, mat); vert(p2, n, rgb, mat); vert(p3, n, rgb, mat);
      return mb;
    },
    /** Axis-aligned box (render space) [x0,y0,z0]–[x1,y1,z1]; bottom face omitted. */
    box(x0, y0, z0, x1, y1, z1, rgb, mat = 0) {
      mb.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], rgb, mat);   // top
      mb.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], rgb, mat);   // −Y
      mb.quad([x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1], rgb, mat);   // +Y
      mb.quad([x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], rgb, mat);   // −X
      mb.quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], rgb, mat);   // +X
      return mb;
    },
    get count() { return v.length / 10; },
    data() { return new Float32Array(v); },
  };
  return mb;
}

/**
 * MSAA scene target (RGBA8 + depth24 renderbuffers, `samples` clamped to
 * MAX_SAMPLES) plus a single-sample resolve texture it is blitted into.
 * Raw GL objects; rebuilt on resize() (and by the owner after a context restore).
 */
export function createMsaaTarget(gl, samples = 4) {
  const t = { w: 0, h: 0, samples: Math.max(0, Math.min(samples, gl.getParameter(gl.MAX_SAMPLES) | 0)),
    fbo: null, color: null, depth: null, rfbo: null, tex: null };
  function free() {
    if (t.fbo) gl.deleteFramebuffer(t.fbo);
    if (t.color) gl.deleteRenderbuffer(t.color);
    if (t.depth) gl.deleteRenderbuffer(t.depth);
    if (t.rfbo) gl.deleteFramebuffer(t.rfbo);
    if (t.tex) gl.deleteTexture(t.tex);
    t.fbo = t.color = t.depth = t.rfbo = t.tex = null;
  }
  t.resize = (w, h) => {
    if (w === t.w && h === t.h && t.fbo) return;
    free();
    t.w = w; t.h = h;
    t.fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
    t.color = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, t.color);
    if (t.samples > 0) gl.renderbufferStorageMultisample(gl.RENDERBUFFER, t.samples, gl.RGBA8, w, h);
    else gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, t.color);
    t.depth = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, t.depth);
    if (t.samples > 0) gl.renderbufferStorageMultisample(gl.RENDERBUFFER, t.samples, gl.DEPTH_COMPONENT24, w, h);
    else gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, t.depth);
    t.tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t.tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    t.rfbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.rfbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindRenderbuffer(gl.RENDERBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
  };
  /** Resolve the MSAA colour into t.tex. */
  t.resolve = () => {
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, t.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, t.rfbo);
    gl.blitFramebuffer(0, 0, t.w, t.h, 0, 0, t.w, t.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
  };
  t.invalidate = () => { t.w = t.h = 0; t.fbo = t.color = t.depth = t.rfbo = t.tex = null; };
  t.dispose = free;
  return t;
}

/** Depth-only shadow map (DEPTH_COMPONENT24 texture with compare mode for sampler2DShadow). */
export function createShadowMap(gl, size = 2048) {
  const s = { size, tex: null, fbo: null };
  s.build = () => {
    s.tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, s.tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, size, size);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    s.fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, s.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, s.tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
  };
  s.dispose = () => { if (s.tex) gl.deleteTexture(s.tex); if (s.fbo) gl.deleteFramebuffer(s.fbo); s.tex = s.fbo = null; };
  s.build();
  return s;
}

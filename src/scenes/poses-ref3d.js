// poses-ref3d.js — the smooth "what the pose should look like" reference of the POSE INSPECTOR
// (src/scenes/poses.js). A tiny 2D-canvas renderer of the SAME posed skeleton the pixel pass
// draws (CharacterDraw joints + axes, world metres): capsules for the limbs, boxes for the
// torso and shorts (convex hull of the 8 projected corners), a shaded head sphere with the
// pass's hair rule, eyes / nose / mouth, boots, a ball and a facing arrow on the ground —
// anti-aliased, painter-sorted, at any scale. Dev tool only: no GL, nothing in the game uses it.
//
//   drawPoseRef(ctx2d, { joints, axes, cols, hairStyle, kind, view, yaw_deg, elev_deg, ... })
//
// Views:
//   'game'  the game's oblique projection (sx = x, sy = SY/SX·y − SZ/SX·z), TRUE depth
//   'pixel' the same with the pixel pass's depth squash (figureDepthScale, D-DF3): the
//           geometry the pixel figure is rasterised from
//   'orbit' orthographic camera, yaw_deg about the vertical, elev_deg above the horizon
// Model v2 (o.model 'v2' + o.def = engine/model/body-v2.js compiled definition): the body is
// the v2 primitive list (the same parts the v2 pixel pass rasterises: tapered limbs, shaped
// torso, flared shorts, boots, mitts, jaw, hair volumes), each painted as the convex hull of
// its two ellipsoid end caps, painter-sorted, flat-lit; the head keeps the hair rule + face.
// Presentation / QA only (Math.sin/cos are fine here).

import { createBodyBuilder, PF, MAXP, TARGET, MAT, PFLAG, HAIR_IDS } from '../engine/model/body-v2.js';

const D2R = Math.PI / 180;

/** Part sizes (rig px, 1 rp = 0.14 m; DESIGN.md §3 / render.json characters.shape). */
export const REF_SIZES = Object.freeze({
  head: 2.4, thigh: 0.95, shin: 0.9, upperArm: 0.62, foreArm: 0.5, hand: 0.55, boot: 0.6,
  torso: { hw: 3.0, hd: 1.6, bot: 5.6, top: 8.85, rest: 7.2 },
  shorts: { hw: 2.1, hd: 1.7, bot: 3.8, top: 6.2, rest: 5.0 },
  thighHemT: 0.3, sockT: 0.32,
});

const css = (c, k = 1) => (Array.isArray(c) ? `rgb(${Math.min(255, Math.round(c[0] * k))},${Math.min(255, Math.round(c[1] * k))},${Math.min(255, Math.round(c[2] * k))})` : c);

/**
 * Draw. o = {
 *   joints (18×3 m, root-relative, world axes x right / y down-screen / z up), axes (27),
 *   cols: { shirt, shirt2, shorts, socks, boots, skin, hair, glove } as [r,g,b],
 *   hairStyle, kind ('keeper' = long sleeves + gloves), pattern,
 *   view 'game'|'pixel'|'orbit', yaw_deg, elev_deg, depthScale (pixel view), SX, SY, SZ,
 *   rpM (m per rig px, × player scale), w, h, scale (canvas px per m; default: fit 2.4 m),
 *   ground: [gx, gy] canvas px of the root (default centre-bottom), ball { x, y, z, r }|null,
 *   face (rad, facing arrow), grid (bool), labels (bool: joint names) }
 */
export function drawPoseRef(g, o) {
  const W = o.w, H = o.h;
  const J = o.joints, A = o.axes, rp = o.rpM || 0.14;
  const SX = o.SX || 1, SY = o.SY || 0.75, SZ = o.SZ || 1;
  const view = o.view || 'game';
  let k = view === 'pixel' ? (o.depthScale ?? 0.5) : 1;
  if (view === 'pixel' && o.model === 'v2' && o.def) {   // v2 pixel pass: lying figures unfold (body-v2.json pixel.lyingDepthScale)
    const X = o.def.pixel, u = Math.max(0, Math.min(1, (J[11] - X.uprightLow_m) / (X.uprightHigh_m - X.uprightLow_m), (J[2] - X.pelvisLow_m) / (X.pelvisHigh_m - X.pelvisLow_m)));
    k = X.lyingDepthScale + (k - X.lyingDepthScale) * u;
  }
  const scale = o.scale || H * 0.62 / (2.3 * rp / 0.14);
  const gx = o.ground ? o.ground[0] : W / 2, gy = o.ground ? o.ground[1] : H * 0.74;
  const cy = Math.cos((o.yaw_deg || 0) * D2R), sy_ = Math.sin((o.yaw_deg || 0) * D2R);
  const el = (o.elev_deg ?? 40) * D2R, ce = Math.cos(el), se = Math.sin(el);
  // V: unit vector toward the viewer (world axes), R / U: screen right / up (orbit: orthographic)
  let V;
  if (view === 'orbit') V = [-sy_ * ce, cy * ce, se];
  else { const n = Math.hypot(SZ, SY); V = [0, SZ / n, SY / n]; }   // the oblique projection's direction
  const R = view === 'orbit' ? [cy, sy_, 0] : [1, 0, 0];
  const U = cross(R, V);
  // U59: o.center = the world point (m) drawn at `ground` (the editor's camera target; joints may be offset)
  const CX0 = o.center ? o.center[0] : 0, CY0 = o.center ? o.center[1] : 0;
  /** world m → [canvas x, canvas y, depth (larger = nearer)] */
  function P(x, y, z, out = [0, 0, 0]) {
    x -= CX0; y -= CY0;
    if (view === 'orbit') {
      out[0] = gx + scale * (R[0] * x + R[1] * y + R[2] * z);
      out[1] = gy - scale * (U[0] * x + U[1] * y + U[2] * z);
      out[2] = V[0] * x + V[1] * y + V[2] * z;
    } else {
      out[0] = gx + scale * x;
      out[1] = gy + scale * ((SY * k / SX) * y - (SZ / SX) * z);
      out[2] = (SZ * y + SY * z) / SX;
    }
    return out;
  }
  const j = (i) => [J[i * 3], J[i * 3 + 1], J[i * 3 + 2]];
  const axis = (a, c) => [A[a * 9 + c], A[a * 9 + 3 + c], A[a * 9 + 6 + c]];
  const lit = (n) => { const L = norm([-0.55, -0.21, 1]); return 0.8 + 0.2 * Math.max(0, dot(n, L)); };

  g.save();
  g.clearRect(0, 0, W, H);
  g.fillStyle = o.bg || '#4f7a1c'; g.fillRect(0, 0, W, H);
  // ground grid (1 m) + root cross
  if (o.grid !== false) {
    // U59: o.gridR (m, default 3) around the camera target, o.stripes = mown bands every 2 m
    const GR = o.gridR || 3, gx0 = Math.round(CX0), gy0 = Math.round(CY0);
    if (o.stripes) {
      for (let i = -GR; i < GR; i += 2) {
        const q = [P(gx0 + i, gy0 - GR, 0), P(gx0 + i + 1, gy0 - GR, 0), P(gx0 + i + 1, gy0 + GR, 0), P(gx0 + i, gy0 + GR, 0)];
        g.fillStyle = 'rgba(255,255,255,0.05)'; g.beginPath(); q.forEach((v, n) => (n ? g.lineTo(v[0], v[1]) : g.moveTo(v[0], v[1]))); g.closePath(); g.fill();
      }
    }
    g.lineWidth = 1; g.strokeStyle = 'rgba(255,255,255,0.18)';
    for (let i = -GR; i <= GR; i++) {
      line(g, P(gx0 + i, gy0 - GR, 0), P(gx0 + i, gy0 + GR, 0)); line(g, P(gx0 - GR, gy0 + i, 0), P(gx0 + GR, gy0 + i, 0));
    }
    g.strokeStyle = 'rgba(255,255,255,0.5)';
    line(g, P(-0.15, 0, 0), P(0.15, 0, 0)); line(g, P(0, -0.15, 0), P(0, 0.15, 0));
  }
  // U59: o.paths = [{ pts: [[x, y], …], col, w, dash }] on the ground (root / ball trajectory)
  for (const path of o.paths || []) {
    if (!path.pts || path.pts.length < 2) continue;
    g.strokeStyle = path.col || '#ffe040'; g.lineWidth = path.w || 2; g.setLineDash(path.dash || []);
    g.beginPath(); path.pts.forEach((q, n) => { const v = P(q[0], q[1], 0); if (n) g.lineTo(v[0], v[1]); else g.moveTo(v[0], v[1]); }); g.stroke();
    g.setLineDash([]);
  }
  // soft ground shadow + facing arrow (U59: from o.root = [x, y], the offset ground point)
  if (o.face !== undefined) {
    const f = o.face, L = 0.9 * rp / 0.14, r0x = o.root ? o.root[0] : 0, r0y = o.root ? o.root[1] : 0;
    const a0 = P(r0x, r0y, 0), a1 = P(r0x + Math.cos(f) * L, r0y + Math.sin(f) * L, 0);
    const hx = Math.cos(f + 2.6) * 0.18, hy = Math.sin(f + 2.6) * 0.18, hx2 = Math.cos(f - 2.6) * 0.18, hy2 = Math.sin(f - 2.6) * 0.18;
    const e = [r0x + Math.cos(f) * L, r0y + Math.sin(f) * L];
    g.strokeStyle = '#ffe040'; g.fillStyle = '#ffe040'; g.lineWidth = 2;
    line(g, a0, a1);
    const p1 = P(e[0] + hx, e[1] + hy, 0), p2 = P(e[0] + hx2, e[1] + hy2, 0);
    g.beginPath(); g.moveTo(a1[0], a1[1]); g.lineTo(p1[0], p1[1]); g.lineTo(p2[0], p2[1]); g.closePath(); g.fill();
  }

  // ---- primitives
  const prims = [];
  const c = o.cols, keeper = o.kind === 'keeper';
  const sleeveCol = o.pattern === 'sleeves' ? c.shirt2 : c.shirt;
  const cap = (a, b, r, col, extraDepth = 0) => {
    const pa = P(...a), pb = P(...b);
    const dir = norm(sub(b, a));
    // shading normal: the side of the limb facing the viewer, tilted toward its up
    const n = norm(sub(V, mulS(dir, dot(V, dir))));
    prims.push({ kind: 'cap', pa, pb, r: r * scale, col, shade: lit(n), d: (pa[2] + pb[2]) / 2 + extraDepth });
  };
  if (o.model === 'v2' && o.def && o.anat) {
    // U60: the anatomical body is ray-cast per pixel (z-buffer, smooth light, crease lines)
    rasterAnat(g, o, { W, H, gx, gy, scale, view, R, U, V, SX, SY, SZ, k, CX0, CY0, keeper, rp, A });
    if (o.labels) {
      g.font = '10px monospace'; g.fillStyle = '#fff';
      const names = ['pelvis', 'spine', 'neck', 'head', 'shL', 'elL', 'haL', 'shR', 'elR', 'haR', 'hipL', 'knL', 'anL', 'hipR', 'knR', 'anR', 'toeL', 'toeR'];
      names.forEach((n, i) => { const q = P(...j(i)); g.fillText(n, q[0] + 3, q[1] - 2); });
    }
    g.restore();
    return;
  }
  if (o.model === 'v2' && o.def) {
    paintV2(o, prims, P, V, scale, keeper, rp);
  } else {
  const S = REF_SIZES;
  const rr = (v) => v * rp;
  const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  // legs: thigh (shorts hem, then skin), shin (skin, then sock), boot
  for (const [hip, kn, an, toe] of [[10, 11, 12, 16], [13, 14, 15, 17]]) {
    const h = j(hip), kk = j(kn), a = j(an), t = j(toe);
    const hem = lerp3(h, kk, S.thighHemT), sock = lerp3(kk, a, S.sockT);
    cap(h, hem, rr(S.thigh * 1.08), c.shorts, 0.001);
    cap(hem, kk, rr(S.thigh), c.skin);
    cap(kk, sock, rr(S.shin), c.skin);
    cap(sock, a, rr(S.shin * 0.95), c.socks, 0.001);
    cap(a, t, rr(S.boot), c.boots, 0.002);
  }
  // arms
  for (const [sh, el, ha] of [[4, 5, 6], [7, 8, 9]]) {
    const s = j(sh), e = j(el), h = j(ha);
    cap(s, e, rr(S.upperArm), sleeveCol);
    cap(e, h, rr(S.foreArm), keeper ? c.shirt : c.skin);
    const ph = P(...h);
    prims.push({ kind: 'ball', p: ph, r: rr(S.hand) * scale, col: keeper ? (c.glove || c.skin) : c.skin, shade: 0.9, d: ph[2] + 0.003 });
  }
  // torso + shorts boxes
  const box = (jo, ax, B, col) => {
    const up = axis(ax, 2), rt = axis(ax, 0), fw = axis(ax, 1), p0 = j(jo);
    const zc = ((B.bot + B.top) / 2 - B.rest) * rp, hz = (B.top - B.bot) / 2 * rp;
    const ctr = add(p0, mulS(up, zc));
    const pts = [];
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
      const q = add(ctr, add(mulS(rt, sx * B.hw * rp), add(mulS(fw, sy * B.hd * rp), mulS(up, sz * hz))));
      pts.push(P(...q));
    }
    const pc = P(...ctr);
    prims.push({ kind: 'poly', pts: hull(pts), col, shade: 0.88 + 0.12 * Math.abs(dot(fw, V)), d: pc[2] });
  };
  box(1, 1, S.torso, c.shirt);
  box(0, 0, S.shorts, c.shorts);
  // head
  const hc = j(3), hp = P(...hc);
  prims.push({ kind: 'head', p: hp, c: hc, r: rr(S.head) * scale, d: hp[2] + 0.002 });
  }
  // ball
  if (o.ball) {
    const br = o.ball.r || 0.11, bp = P(o.ball.x, o.ball.y, o.ball.z + br);
    prims.push({ kind: 'ball', p: bp, r: br * scale, col: [240, 240, 240], shade: 1, d: bp[2], ring: true });
    const sp = P(o.ball.x + 0.55 * (o.ball.z + br), o.ball.y + 0.21 * (o.ball.z + br), 0);
    g.fillStyle = 'rgba(0,30,0,0.35)'; g.beginPath(); g.ellipse(sp[0], sp[1], br * scale, br * scale * 0.5, 0, 0, 2 * Math.PI); g.fill();
  }
  prims.sort((a, b) => a.d - b.d);

  for (const p of prims) {
    if (p.kind === 'cap') {
      g.lineCap = 'round';
      g.strokeStyle = 'rgba(0,0,0,0.85)'; g.lineWidth = 2 * p.r + 2;
      line(g, p.pa, p.pb);
      g.strokeStyle = css(p.col, p.shade); g.lineWidth = 2 * p.r;
      line(g, p.pa, p.pb);
    } else if (p.kind === 'poly') {
      g.beginPath(); p.pts.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]))); g.closePath();
      g.fillStyle = css(p.col, p.shade); g.fill();
      g.strokeStyle = 'rgba(0,0,0,0.85)'; g.lineWidth = 1.5; g.stroke();
    } else if (p.kind === 'ball') {
      g.beginPath(); g.arc(p.p[0], p.p[1], Math.max(1, p.r), 0, 2 * Math.PI);
      g.fillStyle = css(p.col, p.shade); g.fill();
      g.strokeStyle = 'rgba(0,0,0,0.85)'; g.lineWidth = 1.2; g.stroke();
    } else if (p.kind === 'hull') {
      g.beginPath(); p.pts.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]))); g.closePath();
      if (p.grad) {
        const gr = g.createLinearGradient(p.grad[0], p.grad[1], p.grad[2], p.grad[3]);
        gr.addColorStop(0, css(p.col, 0.58)); gr.addColorStop(0.45, css(p.col, 0.9)); gr.addColorStop(0.8, css(p.col, 1.04)); gr.addColorStop(1, css(p.col, 0.96));
        g.fillStyle = gr; g.fill();
        g.strokeStyle = `rgba(${Math.round(p.col[0] * 0.25)},${Math.round(p.col[1] * 0.25)},${Math.round(p.col[2] * 0.25)},${p.edge})`; g.lineWidth = 1.1; g.stroke();
      } else {
        g.fillStyle = css(p.col, p.shade); g.fill();
        g.strokeStyle = 'rgba(0,0,0,0.8)'; g.lineWidth = 1.2; g.stroke();
      }
    } else if (p.kind === 'head') drawHead(g, p, o, axis, V, R, U, view, scale, k, SX, SY, SZ, lit);
  }
  if (o.labels) {
    g.font = '10px monospace'; g.fillStyle = '#fff';
    const names = ['pelvis', 'spine', 'neck', 'head', 'shL', 'elL', 'haL', 'shR', 'elR', 'haR', 'hipL', 'knL', 'anL', 'hipR', 'knR', 'anR', 'toeL', 'toeR'];
    names.forEach((n, i) => { const q = P(...j(i)); g.fillText(n, q[0] + 3, q[1] - 2); });
  }
  g.restore();
}

/** Head sphere: skin shading, hair by the pass's rule (n·up > hairUp or n·fwd < −hairBack), face points. */
function drawHead(g, p, o, axis, V, R, U, view, scale, k, SX, SY, SZ, lit) {
  const c = o.cols, r = p.r;
  const hU = axis(2, 2), hF = axis(2, 1), hR = axis(2, 0);
  // screen basis → world normal: for the oblique views use the orthographic approximation
  const Rw = view === 'orbit' ? R : [1, 0, 0];
  const Uw = view === 'orbit' ? U : norm(cross([1, 0, 0], V));
  const style = o.hairStyle || 'short';
  let hairUp = style === 'bald' ? 2 : style === 'afro' ? -0.1 : 0.225, hairBack = style === 'long' || style === 'ponytail' ? 0.15 : style === 'bald' ? 2 : 0.6;
  if (p.rule) { hairUp = p.rule.up; hairBack = -p.rule.back; }   // v2: the pixel rule (hair where n·up > up or n·fwd < back)
  // rasterise the disc in small cells
  const n = Math.max(8, Math.round(r));
  const cell = (2 * r) / (2 * n);
  for (let iy = -n; iy < n; iy++) for (let ix = -n; ix < n; ix++) {
    const u = (ix + 0.5) / n, v = -(iy + 0.5) / n, q = u * u + v * v;
    if (q > 1) continue;
    const w = Math.sqrt(1 - q);
    const N = [Rw[0] * u + Uw[0] * v + V[0] * w, Rw[1] * u + Uw[1] * v + V[1] * w, Rw[2] * u + Uw[2] * v + V[2] * w];
    const hair = dot(N, hU) > hairUp || dot(N, hF) < -hairBack;
    const col = hair && style !== 'bald' ? c.hair : c.skin;
    g.fillStyle = css(col, lit(N));
    g.fillRect(p.p[0] + ix * cell, p.p[1] + iy * cell, cell + 0.6, cell + 0.6);
  }
  g.beginPath(); g.arc(p.p[0], p.p[1], r, 0, 2 * Math.PI); g.strokeStyle = 'rgba(0,0,0,0.85)'; g.lineWidth = 1.5; g.stroke();
  // face features on the sphere surface (visible half only)
  const feat = (yaw, elev) => {
    const cy = Math.cos(yaw * D2R), sy = Math.sin(yaw * D2R), ce = Math.cos(elev * D2R), se = Math.sin(elev * D2R);
    return norm(add(add(mulS(hF, ce * cy), mulS(hR, ce * sy)), mulS(hU, se)));
  };
  const put = (N, rad, col) => {
    if (dot(N, V) < 0.05) return;
    const x = p.p[0] + r * dot(N, Rw), y = p.p[1] - r * dot(N, Uw);
    g.beginPath(); g.arc(x, y, Math.max(1, rad * r), 0, 2 * Math.PI); g.fillStyle = col; g.fill();
  };
  put(feat(-35, 5), 0.2, '#fff'); put(feat(35, 5), 0.2, '#fff');
  put(feat(-35, 5), 0.1, '#000'); put(feat(35, 5), 0.1, '#000');
  put(feat(0, -15), 0.13, css(c.skin, 0.7));
  put(feat(0, -45), 0.12, '#300');
}

// ---- small vector helpers
function add(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function mulS(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function norm(a) { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
function line(g, a, b) { g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); }
/** Convex hull (monotone chain) of 2D points [x, y, …]. */
function hull(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

// ---- model v2 body (engine/model/body-v2.js)
const builders = new WeakMap();
const PRIMS = new Float32Array(96 * PF);   // U60: the anatomical body has ~60 parts
const MAT_SLOT = { [MAT.torso]: 'shirt', [MAT.shirt]: 'shirt', [MAT.shirt2]: 'shirt2', [MAT.shorts]: 'shorts', [MAT.socks]: 'socks',
  [MAT.skin]: 'skin', [MAT.boots]: 'boots', [MAT.glove]: 'glove', [MAT.hair]: 'hair', [MAT.head]: 'skin', [MAT.sole]: 'boots' };
function paintV2(o, prims, P, V, scale, keeper, rp) {
  let B = builders.get(o.def);
  if (!B) { B = createBodyBuilder(o.def, { maxp: 96 }); builders.set(o.def, B); }
  const hair = Math.max(0, HAIR_IDS.indexOf(o.hairStyle || 'short'));
  const n = B.build(o.joints, o.axes, rp, { keeper, sleeves: o.pattern === 'sleeves', hair }, o.anat ? TARGET.D3 : TARGET.PIXEL, PRIMS);
  const c = o.cols;
  const O = P(0, 0, 0);
  const lin = (x, y, z) => { const q = P(x, y, z); return [q[0] - O[0], q[1] - O[1]]; };
  const L = norm([-0.55, -0.21, 1]);
  let headD = Infinity;   // the jaw paints behind the head disc (the face stays visible)
  for (let i = 0; i < n; i++) {
    const b = i * PF, mat = PRIMS[b + 18];
    const A = [PRIMS[b], PRIMS[b + 1], PRIMS[b + 2]], Bp = [PRIMS[b + 3], PRIMS[b + 4], PRIMS[b + 5]];
    if (mat === MAT.head) {
      const hp = P(...A);
      const h = B.hairOf(hair);
      headD = hp[2] + 0.002;
      prims.push({ kind: 'head', p: hp, c: A, r: PRIMS[b + 6] * scale, d: headD, rule: h.bald ? { up: 9, back: -9 } : { up: h.up, back: h.back } });
      continue;
    }
    let w = sub(Bp, A); const len = Math.hypot(w[0], w[1], w[2]);
    w = len > 1e-6 ? mulS(w, 1 / len) : [0, 0, 1];
    let sa = [PRIMS[b + 12], PRIMS[b + 13], PRIMS[b + 14]];
    sa = sub(sa, mulS(w, dot(sa, w)));
    if (Math.hypot(...sa) < 1e-4) sa = sub([PRIMS[b + 15], PRIMS[b + 16], PRIMS[b + 17]], mulS(w, dot([PRIMS[b + 15], PRIMS[b + 16], PRIMS[b + 17]], w)));
    sa = norm(sa);
    const fa = cross(w, sa);
    const pts = [];
    for (let e = 0; e < 2; e++) {
      const C = e ? Bp : A, r = PRIMS[b + 6 + e], sx = PRIMS[b + 8], sy = PRIMS[b + 9], ee = PRIMS[b + 10 + e], sg = e ? 1 : -1;
      const pc = P(...C);
      for (let k = 0; k < 4; k++) {
        const ph = (k / 3) * Math.PI / 2, cp = Math.cos(ph), sp = Math.sin(ph);
        for (let t = 0; t < 16; t++) {
          const th = (t / 16) * 2 * Math.PI;
          const v = add(add(mulS(sa, Math.cos(th) * cp * r * sx), mulS(fa, Math.sin(th) * cp * r * sy)), mulS(w, sg * sp * r * ee));
          const q = lin(v[0], v[1], v[2]);
          pts.push([pc[0] + q[0], pc[1] + q[1]]);
          if (k === 3) break;
        }
      }
    }
    const pa = P(...A), pb = P(...Bp);
    const nrm = norm(sub(V, mulS(w, dot(V, w))));
    const slot = MAT_SLOT[mat] || 'skin';
    const col = slot === 'glove' ? (c.glove || c.skin) : slot === 'shirt2' ? (c.shirt2 || c.shirt) : c[slot];
    const shade = mat === MAT.skin || mat === MAT.hair ? 0.8 + 0.2 * Math.max(0, dot(nrm, L)) : 0.92 + 0.08 * Math.max(0, dot(nrm, L));
    let d = (pa[2] + pb[2]) / 2 + PRIMS[b + 19] * 1e-4;
    if ((PRIMS[b + 20] & PFLAG.HEAD) && mat === MAT.skin && d > headD - 0.001) d = headD - 0.001;   // jaw
    const hp = { kind: 'hull', pts: hull(pts), col: mat === MAT.sole ? [30, 30, 30] : col, shade, d };
    if (o.anat) {
      // U60 soft shading: a gradient across the part, lit side toward the light (screen projection of L)
      const pr = o.def.parts[PRIMS[b + 21]];
      hp.edge = pr && Number.isFinite(pr.edge) ? pr.edge : 0.7;
      const ls = lin(L[0], L[1], L[2]);
      let ax = pb[0] - pa[0], ay = pb[1] - pa[1]; const al = Math.hypot(ax, ay);
      let nx, ny;
      if (al > 1e-3) { ax /= al; ay /= al; nx = -ay; ny = ax; if (nx * ls[0] + ny * ls[1] < 0) { nx = -nx; ny = -ny; } }
      else { const l2 = Math.hypot(ls[0], ls[1]) || 1; nx = ls[0] / l2; ny = ls[1] / l2; }
      const rr = Math.max(PRIMS[b + 6], PRIMS[b + 7]) * scale * Math.max(PRIMS[b + 8], PRIMS[b + 9]);
      const cx = (pa[0] + pb[0]) / 2, cy = (pa[1] + pb[1]) / 2;
      hp.grad = [cx - nx * rr, cy - ny * rr, cx + nx * rr, cy + ny * rr];
      hp.shade = 0.97;
    }
    prims.push(hp);
  }
}

// ---- U60: anatomical body, ray-cast into a z-buffer -----------------------------------------
// Each tapered capsule becomes a chain of ellipsoids (spacing ≤ 0.3 r, so the union is smooth);
// every pixel of an ellipsoid's screen box solves the exact ray / ellipsoid quadratic of the view's
// linear projection (orbit = orthographic, game / pixel = the oblique map), keeps the nearest hit
// (true occlusion: muscles blend, limbs pass in front of / behind the torso) and its normal.
// Shading: half-Lambert sun + sky fill + a soft rim; lines: the silhouette and depth creases.
let RB = null;   // raster buffers, grown on demand
function rasterAnat(g, o, C) {
  const { W, H, gx, gy, scale, view, R, U, V, SX, SY, SZ, k, CX0, CY0, keeper, rp, A } = C;
  // projection rows: p (world m, relative to the camera target) → (X px, Y px, depth m)
  let M;
  if (view === 'orbit') M = [[scale * R[0], scale * R[1], scale * R[2]], [-scale * U[0], -scale * U[1], -scale * U[2]], [V[0], V[1], V[2]]];
  else M = [[scale, 0, 0], [0, scale * SY * k / SX, -scale * SZ / SX], [0, SZ / SX, SY / SX]];
  const Mi = inv3(M);   // columns m1, m2, m3: p = X·m1 + Y·m2 + D·m3
  const m1 = [Mi[0][0], Mi[1][0], Mi[2][0]], m2 = [Mi[0][1], Mi[1][1], Mi[2][1]], m3 = [Mi[0][2], Mi[1][2], Mi[2][2]];
  // body primitives (3D target: the smaller head)
  let B = builders.get(o.def);
  if (!B) { B = createBodyBuilder(o.def, { maxp: 96 }); builders.set(o.def, B); }
  const hair = Math.max(0, HAIR_IDS.indexOf(o.hairStyle || 'short'));
  const n = B.build(o.joints, o.axes, rp, { keeper, sleeves: o.pattern === 'sleeves', hair }, TARGET.D3, PRIMS);
  const c = o.cols, hairRule = B.hairOf(hair);
  const colOf = (mat) => {
    if (mat === MAT.sole) return [34, 30, 28];
    const slot = MAT_SLOT[mat] || 'skin';
    return slot === 'glove' ? (c.glove || c.skin) : slot === 'shirt2' ? (c.shirt2 || c.shirt) : c[slot];
  };
  const E = [];   // ellipsoids: { c, Ai (3×3, world → unit), col, mat, id }
  let head = null;
  const pushE = (cen, ax1, ax2, ax3, col, mat, id, part = null) => {
    const Am = [[ax1[0], ax2[0], ax3[0]], [ax1[1], ax2[1], ax3[1]], [ax1[2], ax2[2], ax3[2]]];
    const Ai = inv3(Am);
    if (!Ai) return;
    const pd = id < 999 ? o.def.parts[PRIMS[id * PF + 21]] : null;
    E.push({ c: [cen[0] - CX0, cen[1] - CY0, cen[2]], Ai, col, mat, id, part, edge: pd && Number.isFinite(pd.edge) ? pd.edge : 1, ext: Math.max(len(ax1), len(ax2), len(ax3)) });
  };
  for (let i = 0; i < n; i++) {
    const b = i * PF, mat = PRIMS[b + 18];
    const Pa = [PRIMS[b], PRIMS[b + 1], PRIMS[b + 2]], Pb = [PRIMS[b + 3], PRIMS[b + 4], PRIMS[b + 5]];
    const r0 = PRIMS[b + 6], r1 = PRIMS[b + 7], sx = PRIMS[b + 8], sy = PRIMS[b + 9], eA = PRIMS[b + 10], eB = PRIMS[b + 11];
    let w = sub(Pb, Pa); const L = len(w);
    w = L > 1e-6 ? mulS(w, 1 / L) : [0, 0, 1];
    let sa = [PRIMS[b + 12], PRIMS[b + 13], PRIMS[b + 14]];
    sa = sub(sa, mulS(w, dot(sa, w)));
    if (len(sa) < 1e-4) { const f = [PRIMS[b + 15], PRIMS[b + 16], PRIMS[b + 17]]; sa = sub(f, mulS(w, dot(f, w))); }
    if (len(sa) < 1e-4) sa = Math.abs(w[2]) < 0.9 ? cross(w, [0, 0, 1]) : cross(w, [1, 0, 0]);
    sa = norm(sa);
    const fa = cross(w, sa);
    const col = colOf(mat);
    // the swept surface (smooth normals between the chain's ellipsoids)
    const part = L > 1e-6 ? { a: [Pa[0] - CX0, Pa[1] - CY0, Pa[2]], w, L, sa, fa, sx, sy, dr: (r1 - r0) / L } : null;
    if (mat === MAT.head) {
      head = { c: [Pa[0] - CX0, Pa[1] - CY0, Pa[2]], r: r0 };
      pushE(Pa, [r0, 0, 0], [0, r0, 0], [0, 0, r0], col, mat, i);
      continue;
    }
    const rmax = Math.max(r0, r1) * Math.max(sx, sy, 0.2);
    const step = Math.max(0.3 * Math.min(r0, r1) * Math.min(1, Math.max(sx, sy)), 0.02 * rp);
    const ns = L < 1e-6 ? 0 : Math.min(60, Math.ceil(L / step));
    for (let q = 0; q <= ns; q++) {
      const s = ns ? q / ns : 0;
      const r = r0 + (r1 - r0) * s;
      const cen = add(Pa, mulS(w, s * L));
      // along the axis: the end caps' own length, never past an end (flat hems stay flat)
      let rw = Math.min(r, s * L + r * eA, (1 - s) * L + r * eB);
      rw = Math.max(rw, Math.min(r, step * 0.9));
      if (q === 0) rw = r * eA; else if (q === ns) rw = r * eB;
      pushE(cen, mulS(sa, r * sx), mulS(fa, r * sy), mulS(w, Math.max(rw, 1e-4)), col, mat, i, part);
    }
    void rmax;
  }
  if (o.ball) {
    const br = o.ball.r || 0.11;
    pushE([o.ball.x, o.ball.y, o.ball.z + br], [br, 0, 0], [0, br, 0], [0, 0, br], [240, 240, 240], -1, 999);
  }
  // buffers
  const NPX = W * H;
  if (!RB || RB.n < NPX) RB = { n: NPX, z: new Float32Array(NPX), nx: new Float32Array(NPX), ny: new Float32Array(NPX), nz: new Float32Array(NPX), e: new Int32Array(NPX), id: new Int16Array(NPX) };
  const Z = RB.z, NX = RB.nx, NY = RB.ny, NZ = RB.nz, EI = RB.e, ID = RB.id;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let ei = 0; ei < E.length; ei++) {
    const el = E[ei], Ai = el.Ai;
    // screen box of the ellipsoid (bounding sphere)
    const sc = [dot(M[0], el.c), dot(M[1], el.c)];
    const ext = el.ext * scale * 1.02 + 1;
    const bx0 = Math.max(0, Math.floor(gx + sc[0] - ext)), bx1 = Math.min(W - 1, Math.ceil(gx + sc[0] + ext));
    const by0 = Math.max(0, Math.floor(gy + sc[1] - ext)), by1 = Math.min(H - 1, Math.ceil(gy + sc[1] + ext));
    if (bx0 > bx1 || by0 > by1) continue;
    if (bx0 < x0) x0 = bx0; if (by0 < y0) y0 = by0; if (bx1 > x1) x1 = bx1; if (by1 > y1) y1 = by1;
    const u1 = mv(Ai, m1), u2 = mv(Ai, m2), qd = mv(Ai, m3), qc = mv(Ai, el.c);
    const a = dot(qd, qd);
    for (let py = by0; py <= by1; py++) {
      const Y = py + 0.5 - gy;
      const ry0 = Y * u2[0] - qc[0], ry1 = Y * u2[1] - qc[1], ry2 = Y * u2[2] - qc[2];
      let row = py * W;
      for (let px = bx0; px <= bx1; px++) {
        const X = px + 0.5 - gx;
        const q0 = X * u1[0] + ry0, q1 = X * u1[1] + ry1, q2 = X * u1[2] + ry2;
        const bq = 2 * (q0 * qd[0] + q1 * qd[1] + q2 * qd[2]);
        const cq = q0 * q0 + q1 * q1 + q2 * q2 - 1;
        const disc = bq * bq - 4 * a * cq;
        if (disc < 0) continue;
        const t = (-bq + Math.sqrt(disc)) / (2 * a);   // the nearer hit (depth grows toward the viewer)
        const pi = row + px;
        if (ID[pi] && t <= Z[pi]) continue;
        // unit-space hit → world normal (Ai^T q)
        const h0 = q0 + t * qd[0], h1 = q1 + t * qd[1], h2 = q2 + t * qd[2];
        const wx = Ai[0][0] * h0 + Ai[1][0] * h1 + Ai[2][0] * h2, wy = Ai[0][1] * h0 + Ai[1][1] * h1 + Ai[2][1] * h2, wz = Ai[0][2] * h0 + Ai[1][2] * h1 + Ai[2][2] * h2;
        const nl = Math.hypot(wx, wy, wz) || 1;
        Z[pi] = t; NX[pi] = wx / nl; NY[pi] = wy / nl; NZ[pi] = wz / nl; EI[pi] = ei; ID[pi] = el.id + 1;
      }
    }
  }
  if (x1 < 0) return;
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  const cv = mkCanvas(bw, bh), cg = cv.getContext('2d'), img = cg.createImageData(bw, bh), D = img.data;
  // a studio key light from the camera's upper left (the reference reads the same from any side)
  const Uv = view === 'orbit' ? U : norm(cross([1, 0, 0], V)), Rv = view === 'orbit' ? R : [1, 0, 0];
  const Lw = norm(add(add(mulS(V, 0.75), mulS(Uv, 0.8)), mulS(Rv, -0.45)));
  const hR = [A[18], A[21], A[24]], hF = [A[19], A[22], A[25]], hU = [A[20], A[23], A[26]];
  const zTol = 0.06 * rp / 0.14;   // depth jump that draws a crease line (m)
  for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
    const pi = py * W + px;
    if (!ID[pi]) continue;
    const el = E[EI[pi]];
    let nx = NX[pi], ny = NY[pi], nz = NZ[pi];
    const pt = el.part;
    if (pt) {
      // hit point (world, camera-target relative) → along-axis position; inside the span: the
      // normal of the tapered elliptic tube (∇ of ρ(a, b) − R(l)), else the end cap's own normal
      const X = px + 0.5 - gx, Y = py + 0.5 - gy, t = Z[pi];
      const hx = X * m1[0] + Y * m2[0] + t * m3[0] - pt.a[0], hy = X * m1[1] + Y * m2[1] + t * m3[1] - pt.a[1], hz = X * m1[2] + Y * m2[2] + t * m3[2] - pt.a[2];
      const l = hx * pt.w[0] + hy * pt.w[1] + hz * pt.w[2];
      if (l > 0 && l < pt.L) {
        const dx = hx - pt.w[0] * l, dy = hy - pt.w[1] * l, dz = hz - pt.w[2] * l;
        const a = dx * pt.sa[0] + dy * pt.sa[1] + dz * pt.sa[2], b = dx * pt.fa[0] + dy * pt.fa[1] + dz * pt.fa[2];
        const ga = a / (pt.sx * pt.sx), gb = b / (pt.sy * pt.sy), rho = Math.hypot(a / pt.sx, b / pt.sy) || 1;
        const vx = (pt.sa[0] * ga + pt.fa[0] * gb) / rho - pt.w[0] * pt.dr, vy = (pt.sa[1] * ga + pt.fa[1] * gb) / rho - pt.w[1] * pt.dr, vz = (pt.sa[2] * ga + pt.fa[2] * gb) / rho - pt.w[2] * pt.dr;
        const vl = Math.hypot(vx, vy, vz);
        if (vl > 1e-6) { nx = vx / vl; ny = vy / vl; nz = vz / vl; }
      }
    }
    let col = el.col;
    if (el.mat === MAT.head && head) {
      const isHair = !hairRule.bald && (nx * hU[0] + ny * hU[1] + nz * hU[2] > hairRule.up || nx * hF[0] + ny * hF[1] + nz * hF[2] < hairRule.back);
      if (isHair) col = c.hair;
    }
    const ndl = nx * Lw[0] + ny * Lw[1] + nz * Lw[2];
    const hl = 0.5 + 0.5 * ndl;
    const ndv = Math.max(0, nx * V[0] + ny * V[1] + nz * V[2]);
    const sky = 0.5 + 0.5 * nz;
    let sh = 0.34 + 0.6 * hl * hl + 0.1 * sky + 0.12 * Math.pow(1 - ndv, 3);
    if (el.mat === MAT.boots || el.mat === MAT.sole) sh += 0.25 * Math.pow(Math.max(0, ndl), 12);   // boot gloss
    // lines: silhouette (no neighbour) or a depth crease toward a farther neighbour
    let line = 0;
    const z = Z[pi];
    for (const [dx, dy] of NB) {
      const qx = px + dx, qy = py + dy;
      if (qx < 0 || qy < 0 || qx >= W || qy >= H) { line = 1; break; }
      const qi = qy * W + qx;
      if (!ID[qi]) { line = 1; break; }
      if (z - Z[qi] > zTol && el.edge >= 0.5) line = Math.max(line, 0.7);   // muscles: no crease line
    }
    const o4 = ((py - y0) * bw + (px - x0)) * 4;
    const kk = sh * (1 - 0.8 * line);
    D[o4] = Math.min(255, col[0] * kk); D[o4 + 1] = Math.min(255, col[1] * kk); D[o4 + 2] = Math.min(255, col[2] * kk); D[o4 + 3] = 255;
  }
  // clear the used part of the buffers for the next frame
  for (let py = y0; py <= y1; py++) ID.fill(0, py * W + x0, py * W + x1 + 1);
  cg.putImageData(img, 0, 0);
  g.drawImage(cv, x0, y0);
  // face: eyes, nose, mouth where the head surface is the visible one
  if (head) {
    const feat = (yaw, elev) => {
      const cy = Math.cos(yaw * D2R), sy = Math.sin(yaw * D2R), ce = Math.cos(elev * D2R), se = Math.sin(elev * D2R);
      return norm(add(add(mulS(hF, ce * cy), mulS(hR, ce * sy)), mulS(hU, se)));
    };
    const put = (N, rad, col) => {
      if (dot(N, V) < 0.12) return;
      const p = add(head.c, mulS(N, head.r));
      const X = gx + dot(M[0], p), Y = gy + dot(M[1], p);
      g.beginPath(); g.arc(X, Y, Math.max(1, rad * head.r * scale), 0, 2 * Math.PI); g.fillStyle = col; g.fill();
    };
    put(feat(-30, 4), 0.15, '#f4f4f4'); put(feat(30, 4), 0.15, '#f4f4f4');
    put(feat(-30, 4), 0.085, '#1a1010'); put(feat(30, 4), 0.085, '#1a1010');
    put(feat(0, -40), 0.09, '#4a1410');
  }
}
const NB = [[1, 0], [-1, 0], [0, 1], [0, -1]];
function len(a) { return Math.hypot(a[0], a[1], a[2]); }
function mv(m, v) { return [m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2], m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2], m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2]]; }
function inv3(m) {
  const [a, b, c] = m[0], [d, e, f] = m[1], [g, h, i] = m[2];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) return null;
  const k = 1 / det;
  return [[A * k, -(b * i - c * h) * k, (b * f - c * e) * k], [B * k, (a * i - c * g) * k, -(a * f - c * d) * k], [C * k, -(a * h - b * g) * k, (a * e - b * d) * k]];
}
function mkCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; return cv;
}

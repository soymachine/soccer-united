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
      g.fillStyle = css(p.col, p.shade); g.fill();
      g.strokeStyle = 'rgba(0,0,0,0.8)'; g.lineWidth = 1.2; g.stroke();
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
const PRIMS = new Float32Array(MAXP * PF);
const MAT_SLOT = { [MAT.torso]: 'shirt', [MAT.shirt]: 'shirt', [MAT.shirt2]: 'shirt2', [MAT.shorts]: 'shorts', [MAT.socks]: 'socks',
  [MAT.skin]: 'skin', [MAT.boots]: 'boots', [MAT.glove]: 'glove', [MAT.hair]: 'hair', [MAT.head]: 'skin', [MAT.sole]: 'boots' };
function paintV2(o, prims, P, V, scale, keeper, rp) {
  let B = builders.get(o.def);
  if (!B) { B = createBodyBuilder(o.def); builders.set(o.def, B); }
  const hair = Math.max(0, HAIR_IDS.indexOf(o.hairStyle || 'short'));
  const n = B.build(o.joints, o.axes, rp, { keeper, sleeves: o.pattern === 'sleeves', hair }, TARGET.PIXEL, PRIMS);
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
    prims.push({ kind: 'hull', pts: hull(pts), col: mat === MAT.sole ? [30, 30, 30] : col, shade, d });
  }
}

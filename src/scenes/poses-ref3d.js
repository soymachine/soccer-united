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
// Presentation / QA only (Math.sin/cos are fine here).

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
  const view = o.view || 'game', k = view === 'pixel' ? (o.depthScale ?? 0.5) : 1;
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
  /** world m → [canvas x, canvas y, depth (larger = nearer)] */
  function P(x, y, z, out = [0, 0, 0]) {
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
    g.lineWidth = 1; g.strokeStyle = 'rgba(255,255,255,0.18)';
    for (let i = -3; i <= 3; i++) {
      line(g, P(i, -3, 0), P(i, 3, 0)); line(g, P(-3, i, 0), P(3, i, 0));
    }
    g.strokeStyle = 'rgba(255,255,255,0.5)';
    line(g, P(-0.15, 0, 0), P(0.15, 0, 0)); line(g, P(0, -0.15, 0), P(0, 0.15, 0));
  }
  // soft ground shadow + facing arrow
  if (o.face !== undefined) {
    const f = o.face, L = 0.9 * rp / 0.14;
    const a0 = P(0, 0, 0), a1 = P(Math.cos(f) * L, Math.sin(f) * L, 0);
    const hx = Math.cos(f + 2.6) * 0.18, hy = Math.sin(f + 2.6) * 0.18, hx2 = Math.cos(f - 2.6) * 0.18, hy2 = Math.sin(f - 2.6) * 0.18;
    const e = [Math.cos(f) * L, Math.sin(f) * L];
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
  const hairUp = style === 'bald' ? 2 : style === 'afro' ? -0.1 : 0.225, hairBack = style === 'long' || style === 'ponytail' ? 0.15 : style === 'bald' ? 2 : 0.6;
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

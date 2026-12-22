// tac-board.js — U66 (D-U66-8): the TACTICAL BOARD page of the SQUAD / TACTIC screen (view/squad-ui.js): the user draws
// where each player stands IN ATTACK (with the ball) and IN DEFENCE (without it), and the zone he works in.
//
//   - drag a player = his preferred spot in that phase; the yellow frame = his action zone (drag its edges)
//   - SHAPE puts the ten on a ready-made shape of that phase (3-2-5 with the ball, 4-4-2 without it…)
//   - drag the BALL to see where all eleven would go, with the match's own code (shape-preview.js)
//   - ROLE, ZONE size, FREEDOM (hold / normal / roam) and EFFORT of the chosen player; MIRROR to the other flank, COPY to the
//     other phase, RESET; MY TACTICS keeps whole tactics on this device
//   - SET PLAYS (U67, view/set-board.js): who goes where at corners and free kicks
//   - WHAT IT MEANS says what the drawing costs (runs, gaps, who is left for a counter)
//
// A page of the v2 screen: it edits the squad screen's working copy (o.zones, sq.ops), so PLAY / APPLY / SAVE carry it.

import { UI } from '../ui/palette.js';
import { T, TR, TC, tw, fit, fillRect, strokeRect, plot, pane, miniPitch, tab as kTab, NS } from '../ui/kit.js';
import { button } from '../ui/widgets.js';
import { drawSmall, drawSmallC } from '../../engine/render/font3x5.js';
import { drawShirtK } from './board.js';
import { attrOf } from './tactics-api.js';
import { createSetBoard } from './set-board.js';   // U67
import { createShapePreview } from '../shape-preview.js';
import {
  ATT, DEF, SHAPES, SIZES, FREEDOM, EFFORT, SLOTS, getZone, setZone, zoneOrAuto, hasSpots, upgradeZones, validateZones, sizeRect, sizeOf,
  applyShape, shapeOf, mirrorSlot, mirrorZone, zoneAdvice,
} from '../zones.js';

const C = UI, W = 68, D = 110, STORE = 'su.board', NSLOT = 4;
const PH = ['IN ATTACK', 'IN DEFENCE'], SETP = 2, CENTRE = [34, 55];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** Page rects: board (portrait in full, landscape in compact), controls, advice, (full) my tactics under the advice. */
export function boardLayout(lay) {
  const { W: w, y0, yb, mode } = lay, y1 = yb - 2;
  if (mode === 'compact') {
    const pw = 202, bw0 = w - pw - 8, bh = Math.min(y1 - y0 - 44, Math.round((bw0 - 8) * W / D) + 8), bw = Math.min(bw0, Math.round((bh - 8) * D / W) + 8);
    return { board: { x0: 2, y0, x1: 2 + bw - 1, y1: y0 + bh - 1, landscape: true, k: 1 }, ctl: { x0: 2 + bw + 3, y0, x1: w - 3, y1 }, adv: { x0: 2, y0: y0 + bh + 2, x1: 2 + bw - 1, y1 }, mine: null };
  }
  const bh = y1 - y0 + 1, bw = Math.round((bh - 8) * W / D) + 8, x = 3 + bw + 4;
  return { board: { x0: 3, y0, x1: 3 + bw - 1, y1, landscape: false, k: 2 }, ctl: { x0: x, y0, x1: x + 203, y1 }, adv: { x0: x + 208, y0, x1: w - 4, y1: y1 - 84 }, mine: { x0: x + 208, y0: y1 - 80, x1: w - 4, y1 } };
}

/** h = the screen's helpers: { sq, api, st, ui(), layer(), lay(), kit(), name(p), stepperBox, pageKeys, wrapText, storage? }. */
export function createTacBoard(h) {
  const { sq, api, st } = h;
  const b = { ph: ATT, k: 9, ball: CENTRE.slice(), grab: null, press: null, sure: -1, pv: null, pvTeam: null, over: null };
  const o = () => sq.cfg, z = () => o().zones, slots = () => sq.ops.slots(), T0 = () => api.T;
  const auto = (k, ph = b.ph) => zoneOrAuto(T0(), slots(), z(), k, ph);
  const atCentre = () => b.ball[0] === CENTRE[0] && b.ball[1] === CENTRE[1];
  const store = () => h.storage || globalThis.localStorage;

  // ---------------------------------------------------------------- edits
  const cur = (k, ph = b.ph) => getZone(z(), k, ph) || { ...auto(k, ph), ...sizeRect(1, auto(k, ph).x, auto(k, ph).d) };
  function put(k, ph, v) { setZone(z(), k, ph, v); b.sure = -1; }
  function moveTo(k, x, d) {
    if (k < 1) return;
    const v = cur(k), i = sizeOf(v);
    x = clamp(Math.round(x), 2, W - 2); d = clamp(Math.round(d), 5, D - 7);
    put(k, b.ph, { ...v, x, d, ...(i >= 0 ? sizeRect(i, x, d) : { x0: v.x0 + x - v.x, x1: v.x1 + x - v.x, d0: v.d0 + d - v.d, d1: v.d1 + d - v.d }) });
  }
  function edge(side, x, d) {
    const v = cur(b.k);
    if (side === 'x0') v.x0 = Math.min(x, v.x); else if (side === 'x1') v.x1 = Math.max(x, v.x); else if (side === 'd0') v.d0 = Math.min(d, v.d); else v.d1 = Math.max(d, v.d);
    put(b.k, b.ph, v);
  }
  function stepSize(d) { const v = cur(b.k), i = sizeOf(v), j = i < 0 ? 1 : clamp(i + d, 0, SIZES.length - 1); put(b.k, b.ph, { ...v, ...sizeRect(j, v.x, v.d) }); }
  function stepOf(key, n, d) { const v = cur(b.k); v[key] = (v[key] + d + n) % n; put(b.k, b.ph, v); }
  function stepShape(d) {
    const n = SHAPES[b.ph].length, i = shapeOf(z(), b.ph), j = i < 0 ? (d > 0 ? 0 : n - 1) : i + d;
    if (j < 0 || j >= n) for (let k = 1; k < SLOTS; k++) setZone(z(), k, b.ph, null);   // past the end: back to the formation
    else applyShape(T0(), slots(), z(), b.ph, j);
    b.sure = -1;
  }
  function clearAll() { if (b.sure !== 'all') { b.sure = 'all'; return; } for (let k = 1; k < SLOTS; k++) for (const ph of [ATT, DEF]) setZone(z(), k, ph, null); b.sure = -1; }
  function mirror() {
    const m = mirrorSlot(slots(), b.k);
    if (m < 0) { h.ui().toast({ kind: 'bad', lines: ['NOBODY MIRRORS HIM ON THE OTHER SIDE'] }); return; }
    for (const ph of [ATT, DEF]) { const v = getZone(z(), b.k, ph); if (v) put(m, ph, mirrorZone(v)); }
    h.ui().toast({ kind: 'done', lines: [`${h.name(sq.xi[m])} DOES THE SAME ON HIS SIDE`] });
  }
  function copy() { const v = getZone(z(), b.k, b.ph); if (!v) return; put(b.k, 1 - b.ph, v); h.ui().toast({ kind: 'done', lines: [`SAME SPOT AND ZONE ${PH[1 - b.ph]}`] }); }

  // ---------------------------------------------------------------- my tactics (this device)
  function mine() { try { const l = JSON.parse(store()?.getItem(STORE) || '[]'); return Array.isArray(l) ? l.slice(0, NSLOT) : []; } catch { return []; } }
  const label = () => { const n = [ATT, DEF].map((ph) => { const i = shapeOf(z(), ph); if (i >= 0) return SHAPES[ph][i].name; for (let k = 1; k < SLOTS; k++) if (getZone(z(), k, ph)) return 'OWN'; return o().form; }); return `${o().form} ▶ ${n[0]} / ${n[1]}`; };
  function save(i) {
    const l = mine();
    if (l[i] && b.sure !== i) { b.sure = i; return; }
    while (l.length <= i) l.push(null);
    l[i] = { name: label(), form: o().form, rec: api.encodeTac(o().rec), duty: o().duty.slice(), inst: o().inst.slice(), zones: z().slice() };
    try { store()?.setItem(STORE, JSON.stringify(l)); h.ui().toast({ kind: 'done', lines: ['TACTIC SAVED ON THIS DEVICE'] }); } catch { h.ui().toast({ kind: 'bad', lines: ['CANNOT SAVE ON THIS DEVICE'] }); }
    b.sure = -1;
  }
  function load(i) {
    const t = mine()[i]; let ok = false;
    try { const zones = upgradeZones(t?.zones); ok = !!t && validateZones(zones) && sq.ops.loadTactic({ ...t, zones, rec: api.decodeTac(t.rec) }); } catch { ok = false; }
    h.ui().toast(ok ? { kind: 'done', lines: [t.name] } : { kind: 'bad', lines: ['THIS TACTIC CANNOT BE USED HERE'] });
    b.sure = -1;
  }

  // ---------------------------------------------------------------- the board
  const map = (B) => {
    const w = B.x1 - B.x0 - 8, hh = B.y1 - B.y0 - 8;
    return B.landscape
      ? { to: (x, d) => [Math.round(B.x0 + 4 + d / D * w), Math.round(B.y0 + 4 + x / W * hh)], from: (px, py) => [(py - B.y0 - 4) / hh * W, (px - B.x0 - 4) / w * D] }
      : { to: (x, d) => [Math.round(B.x0 + 4 + x / W * w), Math.round(B.y1 - 4 - d / D * hh)], from: (px, py) => [(px - B.x0 - 4) / w * W, (B.y1 - 4 - py) / hh * D] };
  };
  /** Where the eleven are drawn: the spots, or with the ball off the centre the match code's targets. */
  function places() {
    if (atCentre()) return Array.from({ length: SLOTS }, (_, k) => { const v = auto(k); return [v.x, k ? v.d : 8]; });
    if (!b.pv || b.pvTeam !== o().team) { b.pv = createShapePreview(T0(), o().team); b.pvTeam = o().team; }
    const a = b.pv.at({ form: o().form, rec: o().rec, duty: o().duty, inst: o().inst, zones: z(), ph: b.ph, x: b.ball[0], d: b.ball[1] });
    return Array.from({ length: SLOTS }, (_, k) => [a[k * 2], k ? a[k * 2 + 1] : 8]);
  }
  /** Arrows while a player / the ball is held with the keys or the pad: 2 m a press, in screen directions. */
  function arrows(B, ev, x, d, set) {
    const u = ev.type === 'up' ? [0, 1] : ev.type === 'down' ? [0, -1] : ev.type === 'left' ? [-1, 0] : ev.type === 'right' ? [1, 0] : null;
    if (!u) return false;
    const s = B.landscape ? [-u[1], u[0]] : u;
    set(x + s[0] * 2, d + s[1] * 2);
    return true;
  }
  function line(L, x0, y0, x1, y1, ink) {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let i = 0; i <= n; i += 1) if (i % 4 < 2) plot(L, Math.round(x0 + (x1 - x0) * i / n), Math.round(y0 + (y1 - y0) * i / n), ink);
  }
  function drawBoard(B) {
    const L = h.layer(), ui = h.ui(), M = map(B), S = slots(), ki = h.kit(), at = places(), k1 = B.k;
    miniPitch(L, B.x0, B.y0, B.x1, B.y1, { portrait: !B.landscape });
    strokeRect(L, B.x0 - 1, B.y0 - 1, B.x1 + 1, B.y1 + 1, C.K);
    const sel = getZone(z(), b.k, b.ph), oth = auto(b.k, 1 - b.ph);
    let rc = null;
    if (sel) {
      const [ax, ay] = M.to(sel.x0, sel.d0), [cx, cy] = M.to(sel.x1, sel.d1);
      rc = [Math.min(ax, cx), Math.min(ay, cy), Math.max(ax, cx), Math.max(ay, cy)];
      for (let y = rc[1] + 1; y < rc[3]; y++) for (let x = rc[0] + 1 + (y % 2) * 2; x < rc[2]; x += 4) plot(L, x, y, C.Y);
      strokeRect(L, rc[0], rc[1], rc[2], rc[3], C.Y);
    }
    // the other phase: everybody as a dot, the chosen player with the way he has to run
    for (let k = 1; k < SLOTS; k++) { const v = auto(k, 1 - b.ph), [x, y] = M.to(v.x, v.d); fillRect(L, x - 1, y - 1, x + 1, y + 1, k === b.k ? C.CY : C.HI); }
    { const [x0, y0] = M.to(...at[b.k]), [x1, y1] = M.to(oth.x, oth.d); if (b.k > 0) line(L, x0, y0, x1, y1, C.CY); }
    const pos = at.map(([x, d]) => M.to(x, d));
    const order = [...Array(SLOTS).keys()].filter((k) => k !== b.k); order.push(b.k);
    for (const k of order) {
      const p = sq.xi[k]; if (!p) continue;
      const [cx, cy] = pos[k], gk = k === 0, on = k === b.k, own = !!getZone(z(), k, b.ph), held = b.grab === k;
      const reg = ui.region(`tb:t:${k}`, cx - 6 * k1 - 1, cy - 4 * k1 - 1, cx + 6 * k1, cy + 4 * k1 + 6, {
        group: 'board', ring: 'box', cursor: gk ? 'arrow' : 'grab',
        help: gk ? 'THE KEEPER STAYS IN HIS GOAL' : held ? 'ARROWS MOVE HIM - ENTER: LEAVE HIM THERE' : `${h.name(p)}: DRAG HIM TO HIS SPOT ${PH[b.ph]}`,
        onPress: (x, y) => { b.k = k; st.slot = k; b.press = { x, y, on: false }; },
        onMove: (x, y) => {
          if (gk || !b.press) return;
          if (!b.press.on && Math.max(Math.abs(x - b.press.x), Math.abs(y - b.press.y)) < 3) return;
          b.press.on = true; b.ball = CENTRE.slice();
          moveTo(k, ...M.from(x, y));
        },
        onRelease: () => { b.press = null; },
        fire: () => { b.k = k; st.slot = k; if (!gk) { b.grab = held ? null : k; b.ball = CENTRE.slice(); } },
        key: (ev) => (held ? arrows(B, ev, auto(k).x, auto(k).d, (x, d) => moveTo(k, x, d)) : h.pageKeys(ev)),
      });
      if (reg.focus && !held && b.k !== k && b.grab == null && (ui.device === 'key' || ui.device === 'pad')) { b.k = k; st.slot = k; }
      if (on || reg.hover) strokeRect(L, cx - 6 * k1 - 1, cy - 4 * k1 - 2, cx + 6 * k1, cy + 4 * k1 + 1, held ? C.Y : on ? C.W : C.GR);
      drawShirtK(L, cx - (k1 === 2 ? 11 : 5), cy - 4 * k1, gk ? ki.gk : ki.shirt, k1);
      const n = String(p.num);
      if (k1 === 2) T(L, n, cx - (tw(n) >> 1), cy - 3, gk ? ki.gkNum : ki.num, NS); else drawSmallC(L, n, cx, cy - 2, gk ? ki.gkNum : ki.num, { shadow: -1 });
      const s = h.name(p).slice(0, k1 === 2 ? 9 : 6), w = s.length * 4 - 1, nx = cx - (w >> 1), ny = cy + 4 * k1 + 2;
      fillRect(L, nx - 1, ny - 1, nx + w, ny + 5, on ? C.HI : C.K);
      drawSmall(L, s, nx, ny, on ? C.Y : own ? C.W : C.GR, { shadow: -1 });
      if (gk) continue;
      const v = getZone(z(), k, b.ph);
      if (v && v.effort === 1) { fillRect(L, cx + 6 * k1 - 1, cy - 4 * k1 - 1, cx + 6 * k1 + 3, cy - 4 * k1 + 3, C.R); plot(L, cx + 6 * k1 + 1, cy - 4 * k1 + 1, C.W); }
    }
    // zone edges of the chosen player
    if (rc && atCentre()) {
      const mx = (rc[0] + rc[2]) >> 1, my = (rc[1] + rc[3]) >> 1;
      const E = B.landscape ? [['x0', mx, rc[1]], ['x1', mx, rc[3]], ['d0', rc[0], my], ['d1', rc[2], my]] : [['x0', rc[0], my], ['x1', rc[2], my], ['d0', mx, rc[3]], ['d1', mx, rc[1]]];
      for (const [id, x, y] of E) {
        const r = ui.region(`tb:z:${id}`, x - 5, y - 5, x + 5, y + 5, { focus: false, cursor: 'grab', help: 'DRAG THE EDGE OF HIS ZONE', onPress: () => {}, onMove: (px, py) => { const [xx, dd] = M.from(px, py); edge(id, xx, dd); } });
        fillRect(L, x - 2, y - 2, x + 2, y + 2, C.K); fillRect(L, x - 1, y - 1, x + 1, y + 1, r.hover ? C.W : C.Y);
      }
    }
    // the ball: drag it to see the shape move
    const [bx, by] = M.to(...b.ball), held = b.grab === 'ball';
    const setBall = (x, d) => { b.ball = [clamp(Math.round(x), 0, W), clamp(Math.round(d), 1, D - 1)]; if (Math.max(Math.abs(b.ball[0] - CENTRE[0]), Math.abs(b.ball[1] - CENTRE[1])) < 3 && !held) b.ball = CENTRE.slice(); };
    const rb = ui.region('tb:ball', bx - 6, by - 6, bx + 6, by + 6, {
      group: 'board', cursor: 'grab', help: held ? 'ARROWS MOVE THE BALL - ENTER: LEAVE IT' : 'DRAG THE BALL: WHERE EVERYBODY WOULD BE',
      onPress: () => { b.press = { on: false }; }, onMove: (x, y) => { b.press = { on: true }; setBall(...M.from(x, y)); },
      onRelease: () => { if (!b.press?.on) b.ball = CENTRE.slice(); b.press = null; },   // a click on it: back to the centre
      fire: () => { b.grab = held ? null : 'ball'; },
      key: (ev) => (held ? arrows(B, ev, b.ball[0], b.ball[1], setBall) : h.pageKeys(ev)),
    });
    fillRect(L, bx - 3, by - 2, bx + 3, by + 2, C.K); fillRect(L, bx - 2, by - 3, bx + 2, by + 3, C.K);
    fillRect(L, bx - 2, by - 1, bx + 2, by + 1, rb.hover || held ? C.Y : C.W); fillRect(L, bx - 1, by - 2, bx + 1, by + 2, rb.hover || held ? C.Y : C.W); plot(L, bx, by, C.K);
  }

  // ---------------------------------------------------------------- the controls
  /** IN ATTACK / IN DEFENCE / SET PLAYS (U67) → the y below them. */
  function tabs(R) {
    const L = h.layer(), ui = h.ui(), x0 = R.x0 + 5, w = (R.x1 - 5 - x0 + 1) / 3, small = w < 64;
    for (const ph of [ATT, DEF, SETP]) {
      const x = Math.round(x0 + ph * w), x1 = Math.round(x0 + (ph + 1) * w) - 2, on = b.ph === ph;
      const r = ui.region(`tb:ph:${ph}`, x, R.y0 + 4, x1, R.y0 + 17, { group: 'ctl', autofocus: ph === ATT, fire: () => { b.ph = ph; b.grab = null; b.sure = -1; }, help: ['WHERE THEY STAND WHEN YOU HAVE THE BALL', 'WHERE THEY STAND WHEN THE OTHER TEAM HAS THE BALL', 'CORNERS AND FREE KICKS, YOURS AND THEIRS'][ph], key: h.pageKeys });
      fillRect(L, x, R.y0 + 4, x1, R.y0 + 17, on ? [C.R, C.CY, C.Y][ph] : r.hover ? C.HI : C.LO);
      TC(L, (small ? ['ATTACK', 'DEFENCE', 'SET PLAYS'] : [...PH, 'SET PLAYS'])[ph], (x + x1) >> 1, R.y0 + 7, on ? (ph ? C.K : C.W) : C.GR, NS);
    }
    return R.y0 + (h.lay().mode === 'compact' ? 22 : 25);
  }
  function controls(R) {
    const L = h.layer(), ui = h.ui(), c = o(), compact = !R || h.lay().mode === 'compact', S = slots(), k = b.k, p = sq.xi[k];
    pane(L, R.x0, R.y0, R.x1, R.y1, {});
    const x0 = R.x0 + 5, xr = R.x1 - 5, rh = compact ? 16 : 19;
    let y = tabs(R);
    const row = (id, lab, val, change, help, ink = C.Y) => {
      const w = 78, sx = xr - w - 32;
      T(L, lab, x0, y + 2, C.GR);
      h.stepperBox(`tb:${id}`, sx, y - 1, val, change, { w, group: 'ctl', help, ink });
      y += rh;
    };
    const si = shapeOf(z(), b.ph); let drawn = 0;
    for (let q = 1; q < SLOTS; q++) if (getZone(z(), q, b.ph)) drawn++;
    row('shape', 'SHAPE', si >= 0 ? SHAPES[b.ph][si].name : drawn ? 'OWN' : `${c.form} (AUTO)`, stepShape, si >= 0 ? SHAPES[b.ph][si].note : 'A READY-MADE SHAPE FOR THIS PHASE', drawn ? C.Y : C.W);
    if (!compact) { T(L, fit(si >= 0 ? SHAPES[b.ph][si].note : drawn ? `${drawn} OF 10 DRAWN BY YOU` : 'THE FORMATION DECIDES', xr - x0), x0, y - 3, C.GR); y += 12; }
    fillRect(L, x0, y - 3, xr, y - 3, C.HI); y += 2;
    if (!p) return;
    const v = getZone(z(), k, b.ph), a = auto(k);
    T(L, fit(`${S[k].tag} ${p.num} ${h.name(p)}`, xr - x0 - 62), x0, y, C.W);
    TR(L, k ? (v ? 'DRAWN' : 'AUTO') : 'KEEPER', xr, y, v ? C.Y : C.GR); y += compact ? 13 : 15;
    row('role', 'ROLE', api.duty(c.duty[k])?.id || '-', (d) => sq.ops.stepDuty(k, d), String(api.duty(c.duty[k])?.label || '').toUpperCase());
    if (k) {
      const i = v ? sizeOf(v) : -1;
      row('size', 'ZONE', v ? (i < 0 ? 'BY HAND' : SIZES[i].id) : 'AUTO', stepSize, 'HOW FAR FROM HIS SPOT HE MAY GO', v ? C.Y : C.W);
      row('free', 'FREEDOM', v ? FREEDOM[v.freedom] : 'AUTO', (d) => stepOf('freedom', 3, d), ['FOLLOWS THE BALL INSIDE HIS ZONE', 'KEEPS HIS SPOT: NO RUNS, NO ROAMING', 'LEAVES HIS ZONE WHEN HE SEES SOMETHING'][v?.freedom ?? 0], v ? C.Y : C.W);
      row('eff', 'EFFORT', v ? EFFORT[v.effort] : 'AUTO', (d) => stepOf('effort', 3, d), ['RUNS TO HIS SPOT WHEN HE IS FAR FROM IT', 'SPRINTS TO HIS SPOT: COSTS STAMINA', 'WALKS AND JOGS: SAVES STAMINA'][v?.effort ?? 0], v ? C.Y : C.W);
      const bt = (id, lab, x, fire, help, off) => button(ui, `tb:${id}`, x, y, lab, { group: 'ctl', ring: 'box', fire, help, disabled: off }) + 4;
      let x = x0;
      x += bt('mirror', 'MIRROR', x, mirror, 'THE MAN ON THE OTHER FLANK DOES THE SAME', !getZone(z(), k, 0) && !getZone(z(), k, 1));
      x += bt('copy', compact ? (b.ph ? 'TO ATT' : 'TO DEF') : b.ph ? 'TO ATTACK' : 'TO DEFENCE', x, copy, 'THE SAME SPOT AND ZONE IN THE OTHER PHASE', !v);
      x += bt('reset', 'RESET', x, () => put(k, b.ph, null), 'BACK TO WHERE THE FORMATION PUTS HIM', !v);
      if (compact) bt('clear', b.sure === 'all' ? 'SURE?' : 'CLEAR', x, clearAll, 'EVERYBODY WHERE THE FORMATION PUTS HIM', !hasSpots(z()));
      y += compact ? 16 : 18;
      if (!compact) { T(L, `SPOT: ${Math.round(a.d * 1.5)} M FROM YOUR GOAL`, x0, y, C.GR); y += 12; }
    } else for (const l of h.wrapText('THE KEEPER HAS NO ZONE: HIS ROLE SAYS HOW FAR HE COMES OUT', xr - x0, 3)) { T(L, l, x0, y, C.GR); y += 10; }
    if (compact) { myTactics(L, { x0: x0 - 3, x1: xr + 2, y0: R.y1 - 4 * 14 - 3, y1: R.y1 }, true); return; }
    if (!atCentre()) button(ui, 'tb:centre', x0, R.y1 - 34, 'BALL TO THE CENTRE', { group: 'ctl', fire: () => { b.ball = CENTRE.slice(); }, help: 'BACK TO DRAWING' });
    button(ui, 'tb:clear', x0, R.y1 - 17, b.sure === 'all' ? 'SURE? CLEAR ALL' : 'CLEAR BOTH PHASES', { group: 'ctl', disabled: !hasSpots(z()), fire: clearAll, help: 'EVERYBODY WHERE THE FORMATION PUTS HIM' });
  }
  function myTactics(L, R, bare) {
    const ui = h.ui(), l = mine();
    if (!bare) pane(L, R.x0, R.y0, R.x1, R.y1, { title: 'MY TACTICS', right: 'THIS DEVICE' });
    let y = R.y0 + (bare ? 0 : 15);
    for (let i = 0; i < NSLOT; i++) {
      const t = l[i], bw = 38, x1 = R.x1 - 4;
      T(L, fit(t ? `${i + 1} ${t.name}` : `${i + 1} EMPTY`, x1 - R.x0 - 2 * bw - 14), R.x0 + 5, y + 3, t ? C.W : C.GR);
      button(ui, `tb:save:${i}`, x1 - bw + 1, y, b.sure === i ? 'SURE?' : 'SAVE', { w: bw, group: 'mine', ring: 'box', fire: () => save(i), help: t ? 'REPLACE IT WITH THE TACTIC ON THE BOARD' : 'KEEP THIS TACTIC ON THIS DEVICE' });
      if (t) button(ui, `tb:load:${i}`, x1 - 2 * bw - 2, y, 'LOAD', { w: bw, group: 'mine', ring: 'box', fire: () => load(i), help: 'FORMATION, SETTINGS, ROLES, ORDERS AND BOTH PHASES' });
      y += bare ? 14 : 16;
    }
  }
  function advice(R) {
    const L = h.layer(), compact = h.lay().mode === 'compact';
    pane(L, R.x0, R.y0, R.x1, R.y1, compact ? {} : { title: 'WHAT IT MEANS' });
    const any = hasSpots(z());
    const l = any ? zoneAdvice({ slots: slots(), get: (k, ph) => auto(k, ph), drawn: (k) => !!(getZone(z(), k, ATT) || getZone(z(), k, DEF)), endurance: (k) => (sq.xi[k] ? attrOf(sq.xi[k], 'endurance') : 6), speed: (k) => (sq.xi[k] ? attrOf(sq.xi[k], 'speed') : 6), name: (k) => h.name(sq.xi[k]) })
      : [{ lv: 1, s: 'DRAG A PLAYER TO THE SPOT YOU WANT, WITH THE BALL AND WITHOUT IT' }, { lv: 1, s: 'OR PICK A SHAPE FOR EACH PHASE' }, { lv: 1, s: 'THEN DRAG THE BALL TO SEE THE TEAM MOVE' }];
    if (any && !l.length) l.push({ lv: 0, s: 'A BALANCED PLAN: NOTHING LEFT OPEN' });
    lines(R, l, true);
  }
  function lines(R, l, inside = false) {
    const L = h.layer(), compact = h.lay().mode === 'compact', w = R.x1 - R.x0 - 16;
    if (!inside) pane(L, R.x0, R.y0, R.x1, R.y1, compact ? {} : { title: 'WHAT IT MEANS' });
    let y = R.y0 + (compact ? 4 : 16);
    for (const a of l) {
      const ls = h.wrapText(a.s, w, 3);
      if (y + ls.length * 9 > R.y1) break;
      fillRect(L, R.x0 + 4, y + 1, R.x0 + 7, y + 6, a.lv === 2 ? C.R : a.lv === 1 ? C.Y : C.GA);
      for (const s of ls) { T(L, s, R.x0 + 11, y, C.W); y += 9; }
      y += compact ? 1 : 4;
    }
  }

  const sets = createSetBoard({ ...h, b, tabs, lines });

  return {
    state: b,
    draw() {
      if (b.cfg !== o()) { b.cfg = o(); b.ball = CENTRE.slice(); b.grab = null; b.sure = -1; b.k = clamp(st.slot || 9, 1, 10); }
      if (b.ph === SETP) { sets.draw(); return; }
      const P = boardLayout(h.lay());
      drawBoard(P.board); controls(P.ctl); advice(P.adv);
      if (P.mine) myTactics(h.layer(), P.mine, false);
    },
    /** BACK while something is held with the keys: let go of it. */
    back() { if (b.grab == null) return false; b.grab = null; return true; },
    leave() { b.grab = null; b.sure = -1; },
  };
}

// set-board.js — U67 (D-U67-2): the SET PLAYS tab of the tactical board (view/tac-board.js): our corner, their corner, our
// free kick, their free kick. Half a pitch seen from the goal; drag a man to his spot (on top of another: they swap),
// say who takes it, who marks a man, who is in the wall; or take a ready-made plan (setplays.js), which picks the best
// man for each spot. Drawn for a ball on the right; the match mirrors it when it is on the left.

import { UI } from '../ui/palette.js';
import { T, TR, TC, tw, fit, fillRect, strokeRect, plot, pane, NS } from '../ui/kit.js';
import { button } from '../ui/widgets.js';
import { drawSmall, drawSmallC } from '../../engine/render/font3x5.js';
import { drawShirtK } from './board.js';
import { attrOf } from './tactics-api.js';
import { SLOTS, SW, getSet, setSet, hasSet } from '../zones.js';
import { SETPLAYS, SET_BALL, applySet, clearSet, setOf, setAdvice } from '../setplays.js';
import { PENALTY_BOX, GOAL_AREA, GOAL, PENALTY_SPOT_DIST } from '../pitch.js';

const C = UI, VIEW = 70;                                   // metres of depth shown
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const KINDS = ['OUR CORNER', 'THEIR CORNER', 'OUR FREE KICK', 'THEIR FREE KICK'];
const JOBS = [['GOES TO HIS SPOT', 'TAKES IT'], ['KEEPS HIS ZONE', 'MARKS A MAN'], ['GOES TO HIS SPOT', 'TAKES IT'], ['KEEPS HIS ZONE', 'MARKS A MAN', 'IN THE WALL']];

export function setLayout(lay) {
  const { W: w, y0, yb, mode } = lay, y1 = yb - 2, small = mode === 'compact';
  const pw = small ? 202 : 250, s = Math.min((w - pw - 18) / SW, ((y1 - y0 + 1) * (small ? 0.78 : 0.76) - 6) / VIEW);
  const bw = Math.round(SW * s) + 8, bh = Math.round(VIEW * s) + 6, x = 3 + bw + 4;
  return { board: { x0: 3, y0, x1: 3 + bw - 1, y1: y0 + bh - 1, s }, ctl: { x0: x, y0, x1: w - 4, y1 }, adv: { x0: 3, y0: y0 + bh + 3, x1: 3 + bw - 1, y1 } };
}

/** h = tac-board's helpers + { b (its state: k, press, grab, sure), tabs(R) → y below the phase tabs }. */
export function createSetBoard(h) {
  const { sq, st, b } = h;
  b.set = 0;
  const z = () => sq.cfg.zones, attr = (k, a) => (sq.xi[k] ? attrOf(sq.xi[k], a) : 5);
  /** Not drawn yet: he waits at the far edge of the picture. */
  const spot = (k) => getSet(z(), b.set, k) || { x: 6 + (k - 1) * 10, d: VIEW - 3, job: 0, free: true };
  const put = (k, v) => { setSet(z(), b.set, k, v); b.sure = -1; };
  const moveTo = (k, x, d) => { const v = getSet(z(), b.set, k); put(k, { x: clamp(Math.round(x), 1, SW - 1), d: clamp(Math.round(d), 1, VIEW - 6), job: v?.job ?? 0 }); };
  /** Let go of him: on top of another man the two swap places and jobs. */
  function drop(k, from) {
    const v = getSet(z(), b.set, k); if (!v || !from) return;
    for (let j = 1; j < SLOTS; j++) {
      const q = j === k ? null : getSet(z(), b.set, j);
      if (q && Math.max(Math.abs(q.x - v.x), Math.abs(q.d - v.d)) <= 1) { put(k, null); put(j, from.free ? null : from); put(k, q); return; }
    }
  }
  function stepPlan(d) {
    const L = SETPLAYS[b.set], i = setOf(z(), b.set), any = hasSet(z(), b.set), j = i < 0 ? (d > 0 ? 0 : L.length - 1) : i + d;
    if ((j < 0 || j >= L.length) && any) clearSet(z(), b.set); else applySet(z(), b.set, clamp(j, 0, L.length - 1), attr);
    b.sure = -1;
  }
  function stepJob(d) {
    const v = getSet(z(), b.set, b.k), n = JOBS[b.set].length;
    if (!v) { h.ui().toast({ kind: 'bad', lines: ['DRAG HIM TO A SPOT FIRST'] }); return; }
    put(b.k, { ...v, job: (v.job + d + n) % n });
  }
  const clear = () => { if (b.sure !== 'set') { b.sure = 'set'; return; } clearSet(z(), b.set); b.sure = -1; };

  // our goal is at the bottom, theirs at the top, as on the other two boards
  const map = (B) => {
    const top = !(b.set & 1), x0 = B.x0 + 4, gy = top ? B.y0 + 5 : B.y1 - 5;
    return { top, to: (x, d) => [Math.round(x0 + x * B.s), Math.round(top ? gy + d * B.s : gy - d * B.s)], from: (px, py) => [(px - x0) / B.s, (top ? py - gy : gy - py) / B.s] };
  };
  function pitch(L, B, M) {
    const box = (hw, d) => { const [ax, ay] = M.to(SW / 2 - hw, 0), [cx, cy] = M.to(SW / 2 + hw, d); strokeRect(L, ax, Math.min(ay, cy), cx, Math.max(ay, cy), C.W); };
    for (let y = B.y0; y <= B.y1; y++) fillRect(L, B.x0, y, B.x1, y, (((M.top ? y - B.y0 : B.y1 - y) / Math.round(8 * B.s)) | 0) % 2 ? C.GA : C.GB);
    const [lx, gy] = M.to(0, 0), [rx, fy] = M.to(SW, VIEW - 1);
    fillRect(L, lx, gy, rx, gy, C.W); fillRect(L, lx, Math.min(gy, fy), lx, Math.max(gy, fy), C.W); fillRect(L, rx, Math.min(gy, fy), rx, Math.max(gy, fy), C.W);
    box(PENALTY_BOX.width / 2, PENALTY_BOX.depth); box(GOAL_AREA.width / 2, GOAL_AREA.depth);
    const [px, py] = M.to(SW / 2, PENALTY_SPOT_DIST), g = Math.round(GOAL.halfWidth * B.s), q = M.top ? -3 : 1;
    fillRect(L, px, py, px + 1, py, C.W); fillRect(L, px - g, gy + q, px + g, gy + q + 2, C.W);
    strokeRect(L, B.x0 - 1, B.y0 - 1, B.x1 + 1, B.y1 + 1, C.K);
  }
  function arrows(ev, k) {
    const u = ev.type === 'up' ? [0, -1] : ev.type === 'down' ? [0, 1] : ev.type === 'left' ? [-1, 0] : ev.type === 'right' ? [1, 0] : null;
    if (!u) return false;
    const v = spot(k); moveTo(k, v.x + u[0], v.d + (b.set & 1 ? -u[1] : u[1]));
    return true;
  }
  function drawBoard(B) {
    const L = h.layer(), ui = h.ui(), M = map(B), ki = h.kit();
    pitch(L, B, M);
    // the others, as they usually come
    for (const [x, d, job] of SETPLAYS[b.set ^ 1][b.set === 3 ? 0 : b.set === 2 ? 1 : 0].pts) {
      if (d > VIEW - 4 || job === 1) continue;
      const [px, py] = M.to(x, d); fillRect(L, px - 1, py - 1, px + 1, py + 1, C.K); plot(L, px, py, C.R);
    }
    if (b.set & 1) { const [x, y] = M.to(SW / 2, 2); drawShirtK(L, x - 5, y - 4, ki.gk, 1); }
    const order = [...Array(SLOTS).keys()].filter((k) => k && k !== b.k); if (b.k > 0) order.push(b.k);
    for (const k of order) {
      const p = sq.xi[k]; if (!p) continue;
      const v = spot(k), [cx, cy] = M.to(v.x, v.d), on = k === b.k, held = b.grab === k;
      const reg = ui.region(`tb:t:${k}`, cx - 6, cy - 5, cx + 6, cy + 5, {
        group: 'board', ring: 'box', cursor: 'grab', help: held ? 'ARROWS MOVE HIM - ENTER: LEAVE HIM THERE' : `${h.name(p)}: DRAG HIM TO HIS SPOT (ON ANOTHER MAN: THEY SWAP)`,
        onPress: (x, y) => { b.k = k; st.slot = k; b.press = { x, y, on: false, from: spot(k) }; },
        onMove: (x, y) => {
          if (!b.press) return;
          if (!b.press.on && Math.max(Math.abs(x - b.press.x), Math.abs(y - b.press.y)) < 3) return;
          b.press.on = true; moveTo(k, ...M.from(x, y));
        },
        onRelease: () => { if (b.press?.on) drop(k, b.press.from); b.press = null; },
        fire: () => { b.k = k; st.slot = k; if (held) { drop(k, b.from); b.grab = null; } else { b.grab = k; b.from = spot(k); } },
        key: (ev) => (held ? arrows(ev, k) : h.pageKeys(ev)),
      });
      if (reg.focus && !held && b.k !== k && b.grab == null && (ui.device === 'key' || ui.device === 'pad')) { b.k = k; st.slot = k; }
      drawShirtK(L, cx - 5, cy - 4, ki.shirt, 1);
      drawSmallC(L, String(p.num), cx, cy - 2, ki.num, { shadow: -1 });
      if (v.job) { const ink = b.set & 1 ? (v.job === 2 ? C.CY : C.R) : C.Y; fillRect(L, cx + 4, cy - 6, cx + 8, cy - 2, C.K); fillRect(L, cx + 5, cy - 5, cx + 7, cy - 3, ink); }
      if (v.free) { for (let i = -6; i <= 6; i += 2) { plot(L, cx + i, cy - 6, C.GR); plot(L, cx + i, cy + 5, C.GR); } }
      if (on || reg.hover) {
        strokeRect(L, cx - 7, cy - 6, cx + 6, cy + 5, held ? C.Y : on ? C.W : C.GR);
        const s = h.name(p).slice(0, 9), w = s.length * 4 - 1, nx = clamp(cx - (w >> 1), B.x0 + 2, B.x1 - w - 2), ny = cy + 13 > B.y1 ? cy - 13 : cy + 8;
        fillRect(L, nx - 1, ny - 1, nx + w, ny + 5, C.HI); drawSmall(L, s, nx, ny, C.Y, { shadow: -1 });
      }
    }
    const [bx, by] = M.to(...SET_BALL[b.set]);
    fillRect(L, bx - 2, by - 1, bx + 2, by + 1, C.K); fillRect(L, bx - 1, by - 2, bx + 1, by + 2, C.K); fillRect(L, bx - 1, by - 1, bx + 1, by + 1, C.W);
  }

  function controls(R) {
    const L = h.layer(), ui = h.ui(), compact = h.lay().mode === 'compact', x0 = R.x0 + 5, xr = R.x1 - 5, k = b.k, p = sq.xi[k];
    pane(L, R.x0, R.y0, R.x1, R.y1, {});
    let y = h.tabs(R);
    const hw = (xr - x0 - 2) >> 1;
    KINDS.forEach((n, i) => {
      const x = x0 + (i >> 1) * (hw + 3), yy = y + (i & 1) * 15, r = ui.region(`tb:set:${i}`, x, yy, x + hw, yy + 12, { group: 'ctl', fire: () => { b.set = i; b.grab = null; b.sure = -1; }, help: 'DRAWN FOR THE RIGHT SIDE: MIRRORED ON THE LEFT', key: h.pageKeys });
      fillRect(L, x, yy, x + hw, yy + 12, b.set === i ? C.Y : r.hover ? C.HI : C.LO); TC(L, n, x + (hw >> 1), yy + 3, b.set === i ? C.K : hasSet(z(), i) ? C.W : C.GR, NS);
    });
    y += compact ? 35 : 38;
    const i = setOf(z(), b.set), any = hasSet(z(), b.set), P = SETPLAYS[b.set], w = xr - x0 - 32 - (compact ? 0 : 34);
    if (!compact) T(L, 'PLAN', x0, y + 2, C.GR);
    h.stepperBox('tb:plan', xr - w - 32, y - 1, i >= 0 ? P[i].name : any ? 'YOUR OWN' : 'AUTO', stepPlan, { w, group: 'ctl', help: i >= 0 ? P[i].note : 'A READY-MADE PLAN: THE BEST MAN FOR EACH SPOT', ink: any ? C.Y : C.W });
    y += 17;
    T(L, fit(i >= 0 ? P[i].note : any ? 'DRAWN BY YOU' : 'NOTHING DRAWN: AS ALWAYS', xr - x0), x0, y, C.GR); y += compact ? 11 : 14;
    fillRect(L, x0, y, xr, y, C.HI); y += 5;
    if (p && k) {
      const v = getSet(z(), b.set, k);
      T(L, fit(`${p.num} ${h.name(p)}`, xr - x0 - 62), x0, y, C.W); TR(L, v ? 'DRAWN' : 'AUTO', xr, y, v ? C.Y : C.GR); y += compact ? 13 : 16;
      h.stepperBox('tb:job', xr - w - 32, y - 1, v ? JOBS[b.set][v.job] : 'KEEPS HIS POSITION', stepJob, { w, group: 'ctl', help: ['WHERE THE KICK FINDS HIM', b.set & 1 ? 'STAYS GOAL-SIDE OF THE NEAREST FREE RIVAL IN THE BOX' : 'HE TAKES IT WHEN HE IS ON THE PITCH', 'ONLY WHEN THE KICK IS NEAR ENOUGH FOR A WALL'][v?.job ?? 0], ink: v ? C.Y : C.W });
      if (!compact) T(L, 'JOB', x0, y + 2, C.GR);
      y += compact ? 17 : 21;
      const A = [['HEAD', 'heading'], ['SHOT', 'shooting'], ['PASS', 'passing'], ['TACK', 'tackling'], ['PACE', 'speed']], step = (xr - x0 + 1) / A.length;
      A.forEach(([n, a], j) => { const x = Math.round(x0 + (j + 0.5) * step), val = Math.round(attr(k, a) * 10); drawSmallC(L, n, x, y, C.GR, { shadow: -1 }); TC(L, String(val), x, y + 7, val >= 80 ? C.GA : val >= 65 ? C.W : C.OR, NS); });
      y += compact ? 19 : 24;
    } else if (!k) { T(L, 'THE KEEPER STAYS IN HIS GOAL', x0, y, C.GR); y += 14; }
    // who does what: the names of the men with a job, the best headers
    const list = (lab, ks, ink) => { if (y + 9 > R.y1 - 20 || !ks.length) return; T(L, lab, x0, y, C.GR); TR(L, fit(ks.map((q) => h.name(sq.xi[q])).join(', '), xr - x0 - tw(lab) - 6), xr, y, ink); y += compact ? 10 : 12; };
    const by = (f) => [...Array(SLOTS).keys()].filter((q) => q && sq.xi[q] && f(getSet(z(), b.set, q)));
    if (b.set & 1) { list('MARK A MAN', by((v) => v?.job === 1), C.W); if (b.set === 3) list('WALL', by((v) => v?.job === 2), C.CY); }
    else list('TAKES IT', by((v) => v?.job === 1), C.Y);
    list('BEST IN THE AIR', [...Array(SLOTS).keys()].filter((q) => q && sq.xi[q]).sort((a, c) => attr(c, 'heading') - attr(a, 'heading')).slice(0, 3), C.W);
    let bx = x0;
    bx += button(ui, 'tb:sreset', bx, R.y1 - 17, 'RESET HIM', { group: 'ctl', ring: 'box', disabled: !k || !getSet(z(), b.set, k), fire: () => put(k, null), help: 'BACK TO HIS NORMAL POSITION' }) + 4;
    button(ui, 'tb:sclear', bx, R.y1 - 17, b.sure === 'set' ? 'SURE?' : 'CLEAR', { group: 'ctl', ring: 'box', disabled: !any, fire: clear, help: 'NOTHING DRAWN FOR THIS KICK' });
  }
  return {
    draw() { const P = setLayout(h.lay()); drawBoard(P.board); controls(P.ctl); h.lines(P.adv, setAdvice(z(), b.set, attr, (k) => h.name(sq.xi[k]))); },
  };
}

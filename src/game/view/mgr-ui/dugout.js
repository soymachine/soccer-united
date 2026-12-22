// mgr-ui/dugout.js — U76: the match from the bench (manager/dugout.js): score, clock, a small pitch, the commentary,
// the orders (style, pressing, changes, the talk) and the way onto the pitch for the last minutes.

import { sin } from '../../../engine/math/dmath.js';
import { UI } from '../../ui/palette.js';
import { T, TR, TC, tw, fit, pane, fillRect, strokeRect, meter, POS_INK } from '../../ui/kit.js';
import { button, stepper } from '../../ui/widgets.js';
import { bareFrame } from './common.js';
import { clubInks } from './model.js';
import { playerOvr } from '../../manager/squad.js';
import { clubName } from '../../manager/season.js';
import { TACTIC_NAMES, TACTICS } from '../../manager/quicksim.js';
import { playMinute, setStyle, setPress, subOf, subsLeft, benchOf, talkOptions, canTalk, sayTalk, liveRows, JOIN, PRESS_NAMES } from '../../manager/dugout.js';
import { r100 } from '../../r100.js';
import { rateInk } from './ratings.js';

const C = UI;
const SPEEDS = [40, 20, 9];                 // ticks a minute
const SHOW = 96;                             // a chance is shown this long (0..60 the run and the shot, then the verdict)
const HOT = new Set(['goal', 'save', 'wide', 'post']);
const K_INK = { goal: C.Y, save: C.W, wide: C.GR, post: C.OR, yellow: C.Y, injury: C.R, sub: C.CY, ht: C.GA, ft: C.GA, kick: C.GA, order: C.CY, talk: C.CY };
/** Depth of each line on the small pitch (0 own goal … 1), the ball at half way. */
const LINE_X = { GK: 0.03, DF: 0.24, MF: 0.45, FW: 0.66 };

export function createDugout(ms, api) {
  const st = { L: null, run: false, speed: 1, last: 0, acc: 0, hot: null, hotT: 0, bx: 0.5, by: 0.5, tx: 0.5, ty: 0.5, panel: 'text', out: null, msg: null };
  function open(L) { Object.assign(st, { L, run: false, acc: 0, hot: null, bx: 0.5, by: 0.5, tx: 0.5, ty: 0.5, panel: canTalk(api.c()) ? 'talk' : 'text', out: null, msg: null, pre: L.min === 0 }); }

  function minute() {
    const L = st.L, ev = playMinute(L), hot = ev.filter((e) => HOT.has(e.k));
    const side = L.has ? -1 : 1, h = Math.abs(sin(L.min * 12.9898 + L.has * 4.1));   // view only: where the ball wanders
    st.tx = 0.5 + side * (0.05 + 0.27 * h); st.ty = 0.15 + 0.7 * Math.abs(sin(L.min * 7.31));
    if (hot.length) { st.hot = hot; st.hotT = 0; }
    if (L.need != null) { st.run = false; st.panel = 'men'; st.out = L.need; st.msg = 'INJURED: BRING SOMEBODY ON'; }
    if (ev.some((e) => e.k === 'ht')) { st.run = false; st.panel = 'talk'; st.msg = null; }
    if (L.done) st.run = false;
  }
  /** Called with the scene's ticks: the clock of the match. */
  function advance(tick) {
    const d = Math.max(0, Math.min(12, tick - st.last)); st.last = tick;
    const L = st.L;
    if (!L) return;
    if (st.hot) {
      st.hotT += d * (st.speed === 2 ? 2 : 1);
      if (st.hotT >= SHOW) { st.hot = st.hot.length > 1 ? st.hot.slice(1) : null; st.hotT = 0; }
      return;
    }
    if (!st.run || L.done) return;
    st.acc += d;
    if (st.acc >= SPEEDS[st.speed]) { st.acc = 0; minute(); }
    const k = Math.min(1, d / 14); st.bx += (st.tx - st.bx) * k; st.by += (st.ty - st.by) * k;
  }
  function toEnd() {
    const L = st.L; st.hot = null;
    const stop = L.min < 45 ? 45 : 90;
    while (!L.done && L.min < stop && L.need == null) minute();
    st.hot = null;
    if (L.done) st.run = false;
  }

  function scoreStrip(L, w, M, x0, y0, x1) {
    const cx = (x0 + x1) >> 1, f = M.f, [h0] = clubInks(w, f.home), [a0] = clubInks(w, f.away);
    fillRect(L, x0, y0, x1, y0 + 30, C.LO); strokeRect(L, x0, y0, x1, y0 + 30, C.HI);
    fillRect(L, x0 + 2, y0 + 2, x0 + 5, y0 + 28, h0); fillRect(L, x1 - 5, y0 + 2, x1 - 2, y0 + 28, a0);
    // while a chance is being shown the score is still the one before it
    const hide = st.hot && st.hotT < 60 ? st.hot : st.hot ? st.hot.slice(1) : [], s = M.s.slice(); for (const e of hide) if (e.k === 'goal') s[e.side]--;
    TR(L, fit(clubName(w, f.home), cx - x0 - 60), cx - 40, y0 + 7, M.U === 0 ? C.Y : C.W); T(L, fit(clubName(w, f.away), cx - x0 - 60), cx + 41, y0 + 7, M.U === 1 ? C.Y : C.W);
    TC(L, `${s[0]}-${s[1]}`, cx, y0 + 4, C.W, { scale: 2 });
    TC(L, M.done ? 'FULL TIME' : M.min === 45 && M.half === 1 ? 'HALF-TIME' : `${M.min}'`, cx, y0 + 20, C.CY);
    meter(L, x0 + 10, y0 + 31, x1 - x0 - 19, M.min / 90, C.GA, 4);
  }

  function pitch(L, M, x0, y0, x1, y1, w) {
    fillRect(L, x0, y0, x1, y1, C.HI); for (let x = x0; x < x1; x += 24) fillRect(L, x, y0, Math.min(x1, x + 11), y1, C.P);
    strokeRect(L, x0, y0, x1, y1, C.W);
    const W = x1 - x0, H = y1 - y0, cx = (x0 + x1) >> 1, cy = (y0 + y1) >> 1, bw = Math.round(W * 0.14), bh = Math.round(H * 0.3);
    fillRect(L, cx, y0, cx, y1, C.W);
    strokeRect(L, x0, cy - bh, x0 + bw, cy + bh, C.W); strokeRect(L, x1 - bw, cy - bh, x1, cy + bh, C.W);
    fillRect(L, x0 - 3, cy - 8, x0 - 1, cy + 8, C.GR); fillRect(L, x1 + 1, cy - 8, x1 + 3, cy + 8, C.GR);
    // the ball: wandering with whoever has it, or the shown chance
    let bx = st.bx, by = st.by, e = st.hot?.[0], who = null;
    if (e) {
      const d = e.side ? -1 : 1, t = Math.min(1, st.hotT / 38), u = Math.max(0, Math.min(1, (st.hotT - 38) / 14)), sx = 0.5 + d * 0.34, sy = 0.5 + e.lane * 0.24;
      const gx = 0.5 + d * (e.k === 'save' ? 0.47 : e.k === 'goal' ? 0.51 : 0.5), gy = 0.5 + (e.k === 'wide' ? (e.lane < 0 ? -0.17 : 0.17) : e.k === 'post' ? (e.lane < 0 ? -0.09 : 0.09) : e.lane * 0.05);
      bx = u ? sx + (gx - sx) * u : 0.5 + (sx - 0.5) * t; by = u ? sy + (gy - sy) * u : 0.5 + (sy - 0.5) * t;
      if (e.k === 'post' && st.hotT > 52) { const q = Math.min(1, (st.hotT - 52) / 20); bx -= d * 0.1 * q; by += (e.lane < 0 ? -0.1 : 0.1) * q; }
      st.bx = bx; st.by = by; who = u ? [sx, sy] : [bx - d * 0.012, by];
    }
    for (const s of M.sides) {
      const [ink, ink2] = clubInks(w, s.t ? M.f.away : M.f.home), by0 = { GK: [], DF: [], MF: [], FW: [] };
      const cool = clubInks(w, s.t ? M.f.home : M.f.away)[0] === ink && s.t === 1 ? ink2 : ink;
      for (const n of s.xi) by0[s.by.get(n).pos]?.push(n);
      for (const pos of Object.keys(by0)) by0[pos].forEach((n, i) => {
        if (e && who && e.side === s.t && e.num === n) return;
        const push = pos === 'GK' ? 0 : 0.42 * ((s.t ? 1 - bx : bx) - 0.5), d = LINE_X[pos] + push, k = by0[pos].length;
        const px = x0 + Math.round(W * (s.t ? 1 - d : d)), py = y0 + Math.round(H * ((i + 1) / (k + 1) + (pos === 'GK' ? 0 : 0.16 * (by - 0.5))));
        fillRect(L, px - 3, py - 3, px + 3, py + 3, C.K); fillRect(L, px - 2, py - 2, px + 2, py + 2, M.inj.includes(n) && s.t === M.U ? C.R : cool);
      });
      if (e && who && e.side === s.t) { const px = x0 + Math.round(W * who[0]), py = y0 + Math.round(H * who[1]); fillRect(L, px - 4, py - 4, px + 4, py + 4, C.Y); fillRect(L, px - 2, py - 2, px + 2, py + 2, cool); }
    }
    const px = x0 + Math.round(W * bx), py = y0 + Math.round(H * by); fillRect(L, px - 1, py - 1, px + 2, py + 2, C.K); fillRect(L, px - 1, py - 1, px + 1, py + 1, C.W);
    if (e) {
      const goal = e.k === 'goal' && st.hotT >= 56, s = st.hotT < 56 ? 'CHANCE!' : goal ? 'GOAL!' : { save: 'SAVED', wide: 'WIDE', post: 'THE POST!' }[e.k], big = goal || st.hotT < 56, q = tw(s) * (big ? 2 : 1);
      fillRect(L, cx - (q >> 1) - 5, y0 + 5, cx + (q >> 1) + 5, y0 + (big ? 24 : 16), C.K); TC(L, s, cx, y0 + 8, goal ? C.Y : C.W, big ? { scale: 2 } : undefined);
    }
  }

  function talkPanel(ui, x0, y0, x1, y1, M) {
    const L = ui.layer, pre = M.min === 0, opts = talkOptions(pre ? null : M);
    pane(L, x0, y0, x1, y1, { title: pre ? 'TEAM TALK' : 'HALF-TIME TALK' });
    let y = y0 + 18;
    for (const s of pre ? ['ONE THING BEFORE THEY GO OUT.', 'THE RIGHT WORD LIFTS A FEW MEN.', 'THE WRONG ONE SINKS THEM.'] : ['THEY ARE LISTENING.', 'IT COUNTS FOR THE SECOND HALF', 'AND FOR THEIR MORALE.']) { T(L, fit(s, x1 - x0 - 14), x0 + 7, y, C.GR); y += 11; }
    y += 5;
    opts.forEach((o) => {
      button(ui, `dg:t:${o.k}`, x0 + 7, y, o.label, { w: 92, group: 'talk', fire: () => { const r = sayTalk(api.c(), api.world(), o.k, pre ? null : M); if (pre && r) { api.reDug(); } st.msg = r?.s || null; st.panel = 'text'; api.save(); }, help: o.help });
      T(L, fit(o.help, x1 - x0 - 114), x0 + 107, y + 3, C.W); y += 18;
    });
    button(ui, 'dg:t:none', x0 + 7, y + 2, 'SAY NOTHING', { w: 92, group: 'talk', fire: () => { st.panel = 'text'; if (!pre) M.said = true; } });
  }
  function menPanel(ui, x0, y0, x1, y1, M) {
    const L = ui.layer, s = M.sides[M.U], rows = new Map(liveRows(M).filter((r) => r.team === M.U).map((r) => [r.num, r])), mid = (x0 + x1) >> 1, left = subsLeft(M);
    pane(L, x0, y0, x1, y1, { title: `CHANGES - ${left} LEFT`, right: 'LEGS  RATE' });
    const h = Math.max(9, Math.min(13, ((y1 - y0 - 34) / 11) | 0));
    T(L, 'OFF', x0 + 6, y0 + 14, C.CY); T(L, 'ON', mid + 6, y0 + 14, C.CY);
    const row = (id, x, y, w, p, on, fire, extra) => {
      const r = ui.region(id, x, y - 1, x + w, y + h - 3, { group: 'men', ring: 'box', fire, cursor: 'hand' });
      if (on || r.hover) fillRect(L, x, y - 1, x + w, y + h - 3, on ? C.OR : C.HI);
      T(L, p.pos, x + 3, y, on ? C.K : POS_INK[p.pos]); T(L, fit(api.pShort(p), w - (extra ? 70 : 44)), x + 20, y, on ? C.K : C.W); extra?.(x + w, y, on);
    };
    s.xi.forEach((n, i) => {
      const p = s.by.get(n), m = s.men.get(n), q = rows.get(n);
      row(`dg:o:${n}`, x0 + 3, y0 + 25 + i * h, mid - x0 - 6, p, st.out === n, () => { st.out = st.out === n ? null : n; st.msg = null; }, (xe, y, on) => {
        meter(L, xe - 44, y + 1, 20, m.sta, M.inj.includes(n) ? C.R : m.sta > 0.6 ? C.GA : m.sta > 0.4 ? C.Y : C.OR); TR(L, q.r.toFixed(1), xe - 2, y, on ? C.K : rateInk(q.r));
      });
    });
    const need = st.out != null && s.by.get(st.out)?.pos === 'GK', bench = benchOf(M).sort((a, b) => (st.out == null ? 0 : (b.pos === s.by.get(st.out)?.pos) - (a.pos === s.by.get(st.out)?.pos)));
    bench.slice(0, 11).forEach((p, i) => row(`dg:i:${p.num}`, mid + 3, y0 + 25 + i * h, x1 - mid - 6, p, false, () => {
      if (st.out == null) { st.msg = 'FIRST PICK WHO GOES OFF'; return; }
      const r = subOf(M, st.out, p.num); st.msg = r.ok ? null : r.why; if (r.ok) { st.out = null; st.panel = subsLeft(M) ? 'men' : 'text'; }
    }, (xe, y) => TR(L, r100(playerOvr(p)), xe - 2, y, (p.pos === 'GK') === need || st.out == null ? C.Y : C.GR)));
  }
  function textPanel(L, x0, y0, x1, y1, M) {
    pane(L, x0, y0, x1, y1, { title: 'THE MATCH', right: `${M.shots[0]} SHOTS ${M.shots[1]}` });
    // a chance being shown is not told yet
    const hidden = st.hot && st.hotT < 56 ? M.ev.indexOf(st.hot[0]) : -1, ev = hidden >= 0 ? M.ev.slice(0, hidden) : M.ev;
    let y = y0 + 16;
    for (let i = ev.length - 1; i >= 0 && y + 8 < y1; i--) {
      const e = ev[i], max = Math.max(8, ((x1 - x0 - 34) / 6) | 0), words = e.s.split(' '), lines = [''];
      for (const q of words) { const l = lines[lines.length - 1]; if (l && l.length + 1 + q.length > max) lines.push(q); else lines[lines.length - 1] = l ? `${l} ${q}` : q; }
      if (y + lines.length * 10 > y1) break;
      TR(L, `${e.min}'`, x0 + 22, y, C.GR); if (e.side >= 0) fillRect(L, x0 + 25, y, x0 + 26, y + 6, e.side === M.U ? C.Y : C.GR);
      lines.forEach((s, k) => T(L, s, x0 + 30, y + k * 10, i === ev.length - 1 || e.k === 'goal' ? K_INK[e.k] ?? C.W : e.k === 'wide' ? C.GR : C.W)); y += lines.length * 10 + 2;
    }
  }

  function draw(ui, uctx) {
    ms.v2rt = ui;
    const M = ms.dug, c = api.c(), w = api.world();
    if (!M) { const r = bareFrame(ui, uctx, 'NO MATCH'); button(ui, 'dg:back', r.x0 + 10, r.y0 + 10, 'BACK', { fire: () => api.hub() }); return; }
    if (st.L !== M) { const keep = st.pre && st.L && st.L.id === M.id && M.min === 0, msg = st.msg; open(M); st.last = uctx.tick; if (keep) { st.panel = 'text'; st.msg = msg; } }
    advance(uctx.tick);
    const rect = bareFrame(ui, uctx, M.f.title ? M.f.title : `MATCHDAY ${M.f.round + 1}`, { right: 'FROM THE BENCH', colours: clubInks(w, c.user.club) }), L = ui.layer;
    const wide = Math.min(rect.x1 - rect.x0 - 8, 760), X0 = ((rect.x0 + rect.x1 - wide) >> 1), X1 = X0 + wide, Y0 = rect.y0 + 4, Y1 = Math.min(rect.y1 - 4, Y0 + 430);
    fillRect(L, X0 - 6, Y0 - 3, X1 + 6, Y1, C.P);
    scoreStrip(L, w, M, X0, Y0, X1);
    const mid = X0 + Math.round(wide * 0.5), top = Y0 + 41, by = Y1 - 34;
    // left: the pitch, then the figures
    const ph = Math.max(60, Math.min(Math.round((mid - X0 - 10) * 0.62), by - top - 36));
    pitch(L, M, X0 + 4, top, mid - 8, top + ph, w);
    let y = top + ph + 7;
    const pos = Math.round(100 * (M.ball[0] + 1) / (M.ball[0] + M.ball[1] + 2)), line = (a, k, b) => { if (y + 9 < by) { TR(L, String(a), X0 + 40, y, C.W); TC(L, k, (X0 + mid - 4) >> 1, y, C.GR); T(L, String(b), mid - 44, y, C.W); y += 10; } };
    line(M.shots[0], 'SHOTS', M.shots[1]); line(M.on[0], 'ON TARGET', M.on[1]); line(`${pos}%`, 'BALL', `${100 - pos}%`);
    for (const [t, id, min, num] of M.g) if (y + 9 < by && !(st.hot && st.hotT < 56 && st.hot.some((e) => e.k === 'goal' && e.min === min && e.num === num))) { const p = w.playerById.get(id); if (t) TR(L, `${p ? api.pShort(p) : '?'} ${min}'`, mid - 8, y, C.Y); else T(L, `${p ? api.pShort(p) : '?'} ${min}'`, X0 + 4, y, C.Y); y += 9; }
    // right: talk, changes or the commentary
    const canT = M.min === 0 ? canTalk(c) : canTalk(c, M), panel = st.panel === 'talk' && !canT ? 'text' : st.panel;
    if (panel === 'talk') talkPanel(ui, mid, top, X1, by - 6, M); else if (panel === 'men') menPanel(ui, mid, top, X1, by - 6, M); else textPanel(L, mid, top, X1, by - 6, M);
    // orders
    let bx = X0;
    const go = () => { st.run = !st.run; if (st.run) { st.panel = 'text'; st.msg = null; if (M.min === 45) M.said = true; } };
    if (M.done) button(ui, 'dg:end', bx, by, 'CONTINUE', { w: 84, kind: 'primary', group: 'acts', fire: () => { if (st.hot) { st.hot = null; return; } api.endDug(); }, help: 'THE RESULT GOES TO THE TABLE' });
    else {
      const lab = st.run ? 'PAUSE' : M.min === 0 ? 'KICK OFF' : M.min === 45 && M.half === 1 ? '2ND HALF' : 'PLAY ON';
      bx += button(ui, 'dg:go', bx, by, lab, { w: 58, kind: 'primary', group: 'acts', fire: go, help: 'RUN OR STOP THE CLOCK' }) + 5;
      bx += button(ui, 'dg:sp', bx, by, `SPEED ${st.speed + 1}`, { w: 52, group: 'acts', fire: () => { st.speed = (st.speed + 1) % 3; }, help: 'HOW FAST THE MINUTES GO' }) + 5;
      bx += button(ui, 'dg:men', bx, by, st.panel === 'men' ? 'COMMENTARY' : `CHANGES ${subsLeft(M)}`, { w: 68, group: 'acts', fire: () => { st.panel = st.panel === 'men' ? 'text' : 'men'; st.msg = null; if (st.panel === 'men') st.run = false; }, help: 'BRING SOMEBODY ON' }) + 5;
      if (canT && panel !== 'talk') bx += button(ui, 'dg:talk', bx, by, 'TALK', { group: 'acts', fire: () => { st.panel = 'talk'; }, help: 'A WORD TO THE TEAM' }) + 5;
      const can = M.min >= JOIN.at;
      button(ui, 'dg:in', X1 - 118, by, can ? 'PLAY IT YOURSELF' : `PLAY FROM ${JOIN.at}'`, { w: 118, kind: can ? 'primary' : 'normal', disabled: !can, group: 'acts', fire: () => api.joinDug(), help: 'GO ON THE PITCH AND PLAY THE LAST MINUTES' });
      button(ui, 'dg:fwd', X1 - 118, by + 17, M.min < 45 ? 'TO HALF-TIME' : 'TO THE END', { w: 118, group: 'acts', fire: () => { st.panel = 'text'; if (M.min === 45) M.said = true; toEnd(); }, help: 'SKIP THE REST: YOUR ORDERS STAY' });
      const i = TACTICS.indexOf(M.style), turn = (d) => setStyle(M, ['DEF', 'BAL', 'ATT'][Math.max(0, Math.min(2, ['DEF', 'BAL', 'ATT'].indexOf(TACTICS[i]) + d))]);
      T(L, 'STYLE', X0, by + 20, C.GR); let sx = X0 + 34;
      sx += stepper(ui, 'dg:style', sx, by + 17, TACTIC_NAMES[M.style], { w: 58, group: 'orders', onDec: () => turn(-1), onInc: () => turn(1), tip: ['STYLE', { s: 'ATTACKING: MORE GOALS AT BOTH ENDS', ink: C.BR }] }) + 8;
      T(L, 'PRESSING', sx, by + 20, C.GR); sx += 52;
      stepper(ui, 'dg:press', sx, by + 17, PRESS_NAMES[M.press], { w: 40, group: 'orders', onDec: () => setPress(M, M.press - 1), onInc: () => setPress(M, M.press + 1), tip: ['PRESSING', { s: 'HIGH: MORE CHANCES, TIRED LEGS LATE ON', ink: C.BR }] });
    }
    const msg = st.msg || (!M.done && M.min >= JOIN.at && M.min < JOIN.at + 3 ? 'YOU CAN PLAY THE END YOURSELF' : null);
    if (msg) { const mw = Math.min(tw(msg) + 12, wide), m0 = ((X0 + X1) >> 1) - (mw >> 1); fillRect(L, m0, by - 16, m0 + mw, by - 4, C.K); strokeRect(L, m0, by - 16, m0 + mw, by - 4, C.OR); TC(L, fit(msg, mw - 8), m0 + (mw >> 1), by - 13, C.Y); }
    if (!/^dg:/.test(ui.focusId || '')) ui.focus(M.done ? 'dg:end' : 'dg:go');
    if (st.run || st.hot) ui.dirty = true;
  }
  function event(ev) {
    if (ev.type !== 'back') return false;
    const M = ms.dug, ui = ms.v2rt;
    if (!M || M.min === 0) { ms.dug = null; api.hub(); return true; }
    if (M.done) { api.endDug(); return true; }
    if (st.panel !== 'text') { st.panel = 'text'; return true; }
    st.run = false;
    ui.modal({ title: 'LEAVE THE BENCH?', lines: ['YOUR ASSISTANT TAKES THE TEAM TO THE END', 'WITH THE ORDERS YOU GAVE.'], def: 1,
      buttons: [{ label: 'LEAVE', run: () => { M.said = true; while (!M.done) { M.need = null; playMinute(M); } api.endDug(); } }, { label: 'STAY', kind: 'primary', cancel: true }] });
    return true;
  }
  return { id: 'dugout', draw, event, state: st };
}

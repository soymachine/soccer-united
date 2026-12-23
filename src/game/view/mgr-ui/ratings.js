// mgr-ui/ratings.js — U65: MATCH RATINGS of the user's last match (both teams, the man of the match) and the
// PLAYER screen: his career curve, the seasons behind him and this one (docs/design/RATINGS-CURVES.md).

import { traitTag } from '../../traits.js';   // U83
import { r100, potOf } from '../../r100.js';
import { rateClass } from '../../ratings.js';
import { UI } from '../../ui/palette.js';
import { T, TR, TC, tw, fit, pane, fillRect, POS_INK } from '../../ui/kit.js';
import { button } from '../../ui/widgets.js';
import { planLines } from './hub.js';   // U67
import { clubName, seasonPerf } from '../../manager/season.js';
import { seenCurve, TYPE_TEXT } from '../../manager/curve.js';
import { knowOf, seenOf, watchPlayer, watched } from '../../manager/scouts.js';
import { ageOn } from '../../manager/squad.js';
import { moraleOf, moraleWord } from '../../manager/staff.js';

const C = UI;
export const rateInk = (r) => ({ 2: C.Y, 1: C.GA, 0: C.W, '-1': C.R })[rateClass(r)];
/** The season's average of a player of the user → '6.8' | '-'. */
export const avgText = (x) => (x?.[0] ? (Math.round(x[1] / x[0]) / 10).toFixed(1) : '-');

/** RATINGS button: opens the modal with the last match. */
export function ratingsButton(ui, api, x, y, { group = 'acts', w = 66 } = {}) {
  if (!api.c().last) return 0;
  return button(ui, 'rt:open', x, y, 'RATINGS', { w, group, fire: () => { api.openRatings(); }, help: 'HOW EVERYBODY PLAYED IN YOUR LAST MATCH' });
}

export function createRatingsScreen(ms, api, shell) {
  function draw(ui, uctx) {
    ms.v2rt = ui;
    const rect = shell.frame(ui, uctx, 'results'), L = ui.layer, c = api.c(), w = api.world(), M = c.last;
    const X0 = rect.x0 + 3, X1 = rect.x1 - 4, Y0 = rect.y0 + 3, Y1 = rect.y1 - 3, mid = (X0 + X1) >> 1;
    if (!M) { TC(L, 'NO MATCH YET', mid, Y0 + 40, C.GR); return; }
    T(L, fit(M.t, 200), X0, Y0 + 2, C.CY);
    const score = `${clubName(w, M.h)} ${M.s[0]}-${M.s[1]} ${clubName(w, M.a)}${M.p ? ` (${M.p[0]}-${M.p[1]} PENS)` : ''}`;
    TC(L, fit(score, X1 - X0), mid, Y0 + 13, C.W);
    const best = M.r.find((x) => x[5]), bp = best && w.playerById.get(best[1]);
    [M.h, M.a].forEach((club, side) => {
      const x0 = side ? mid + 3 : X0, x1 = side ? X1 : mid - 3, rows = M.r.filter((x) => x[0] === side), y0 = Y0 + 25, y1 = Y1 - 33;
      const avg = rows.reduce((t, x) => t + x[2], 0) / Math.max(1, rows.length) / 10;
      pane(L, x0, y0, x1, y1, { title: fit(clubName(w, club), x1 - x0 - 50), right: avg.toFixed(1), rightInk: rateInk(avg) });
      const h = Math.min(12, ((y1 - y0 - 18) / Math.max(1, rows.length)) | 0);
      rows.forEach((x, i) => {
        const p = w.playerById.get(x[1]), y = y0 + 16 + i * h, r = x[2] / 10, mine = club === c.user.club;
        if (y + 8 > y1) return;
        T(L, p?.pos || '', x0 + 6, y, POS_INK[p?.pos] ?? C.GR);
        T(L, fit(p ? api.pShort(p) : '?', x1 - x0 - 92), x0 + 24, y, x === best ? C.Y : mine ? C.W : C.GR);
        TR(L, `${x[3] ? `${x[3] > 1 ? x[3] : ''}G` : ''}${x[4] ? ` ${x[4] > 1 ? x[4] : ''}A` : ''}`, x1 - 30, y, C.CY);
        TR(L, r.toFixed(1), x1 - 6, y, rateInk(r));
      });
    });
    if (bp) TC(L, `MAN OF THE MATCH: ${api.pShort(bp)} (${clubName(w, best[0] ? M.a : M.h)}) ${(best[2] / 10).toFixed(1)}`, mid, Y1 - 27, C.Y);
    button(ui, 'rt:back', X1 - 80, Y1 - 15, 'CONTINUE', { w: 80, kind: 'primary', group: 'acts', fire: () => api.back(), help: 'BACK' });
    if (M.plan) {   // U67: simulated with the saved tactic
      const [pl, w1] = planLines({ f: M.plan[0], a: M.plan[1], why: M.plan.slice(2).map(([v, s]) => ({ v, s })) });
      T(L, fit(w1 ? `${pl.s}. ${w1.s}` : pl.s, X1 - X0 - 92), X0, Y1 - 11, C.CY);
    } else T(L, fit('6 IS A NORMAL MATCH. YOUR PLAYERS: SEE THE AVERAGE IN SQUAD STATUS', X1 - X0 - 92), X0, Y1 - 11, C.GR);
    if (!/^(rt|nav):/.test(ui.focusId || '')) ui.focus('rt:back');
  }
  return { id: 'ratings', draw, event: (ev) => { if (ev.type === 'back') { api.back(); return true; } return true; } };
}

// ---------------------------------------------------------------- the career curve
/** The graph: ages across, level up; the curve (or a band), the real seasons, today. */
export function drawCurve(L, x0, y0, x1, y1, v) {
  const [a0, a1] = v.ages, gx0 = x0 + 20, gx1 = x1 - 4, gy0 = y0 + 3, gy1 = y1 - 11;
  const vals = [...v.real.map((r) => r[1]), ...(v.none ? [] : [v.at0 ?? v.mid(a0), v.mid(a1), v.hi(v.pk)])], lo = Math.max(0, Math.min(5, Math.floor(Math.min(...vals)))), hi = 10;
  const X = (a) => gx0 + Math.round((gx1 - gx0) * (a - a0) / (a1 - a0)), Y = (q) => gy1 - Math.round((gy1 - gy0) * (Math.max(lo, q) - lo) / (hi - lo));
  fillRect(L, gx0, gy0, gx1, gy1, C.LO);
  for (let q = lo; q <= hi; q++) { const y = Y(q); fillRect(L, gx0, y, gx1, y, q === lo ? C.GR : C.HI); if (q % 2 === 0 || hi - lo < 5) TR(L, r100(Math.max(0.1, q)), gx0 - 3, y - 3, C.GR); }
  for (let a = a0; a <= a1; a += 4) { fillRect(L, X(a), gy1, X(a), gy1 + 2, C.GR); TC(L, String(a), X(a), gy1 + 4, C.GR); }
  fillRect(L, X(v.now), gy0, X(v.now), gy1, C.HI);
  if (v.none) return { X, Y, gx0, gx1, gy0, gy1 };
  for (let x = gx0; x <= gx1; x++) {
    const a = a0 + (a1 - a0) * (x - gx0) / (gx1 - gx0);
    if (v.exact) { const y = Y(v.mid(a)); fillRect(L, x, y - 1, x, y, a < v.now ? C.CY : C.Y); } else {
      const p = Y(v.hi(a)), q = Y(v.lo(a));
      if (a <= v.now) fillRect(L, x, p, x, p, C.CY); else if ((x & 1) === 0) { fillRect(L, x, p, x, p, C.Y); fillRect(L, x, q, x, q, C.Y); for (let y = p + 2; y < q - 1; y += 4) fillRect(L, x, y, x, y, C.OR); }
    }
  }
  return { X, Y, gx0, gx1, gy0, gy1 };
}
/** The real points, joined. */
function drawReal(L, g, v) {
  let last = null;
  for (const [a, q] of v.real) {
    if (a < v.ages[0] || a > v.ages[1]) continue;
    const x = g.X(a), y = g.Y(q);
    if (last) { const n = Math.max(1, x - last[0]); for (let i = 0; i <= n; i++) { const yy = Math.round(last[1] + (y - last[1]) * i / n); fillRect(L, last[0] + i, yy, last[0] + i, yy, C.W); } }
    fillRect(L, x - 1, y - 1, x + 1, y + 1, C.W);
    last = [x, y];
  }
}
const PERF = (p) => (p > 0.45 ? ['A GREAT SEASON', C.Y] : p > 0.12 ? ['A GOOD SEASON', C.GA] : p > -0.12 ? ['A NORMAL SEASON', C.W] : p > -0.45 ? ['A POOR SEASON', C.OR] : ['A BAD SEASON', C.R]);

export function createCareerScreen(ms, api, shell) {
  function draw(ui, uctx) {
    ms.v2rt = ui;
    const c = api.c(), w = api.world(), p = w.playerById.get(ms.cvId), own = p && (p.club === c.user.club || p.loan?.from === c.user.club);
    const rect = shell.frame(ui, uctx, own ? 'squad' : 'market'), L = ui.layer;
    const X0 = rect.x0 + 3, X1 = rect.x1 - 4, Y0 = rect.y0 + 3, Y1 = rect.y1 - 3, by = Y1 - 15;
    if (!p) { TC(L, 'NO PLAYER', (X0 + X1) >> 1, Y0 + 40, C.GR); button(ui, 'cv:back', X1 - 60, by, 'BACK', { w: 60, group: 'acts', fire: () => api.back() }); return; }
    const know = knowOf(c, w, p), v = seenCurve(c, w, p, know), s = seenOf(c, w, p), age = ageOn(p.birth, c.year) ?? 25;
    const rw = Math.min(168, ((X1 - X0) * 0.36) | 0), mid = X1 - rw - 6;
    pane(L, X0, Y0, mid, by - 5, { title: `${api.pShort(p)}${traitTag(p) || ' - CAREER CURVE'}`, right: v?.none || !v ? 'NOT KNOWN' : TYPE_TEXT[v.type], rightInk: v?.none || !v ? C.GR : C.Y });
    if (v) {
      const g = drawCurve(L, X0 + 5, Y0 + 15, mid - 4, by - 18, v); drawReal(L, g, v);
      let x = X0 + 25; const y = by - 14, key = (ink, t) => { fillRect(L, x, y + 2, x + 6, y + 4, ink); T(L, t, x + 9, y, C.GR); x += tw(t) + 18; };
      if (!v.none) key(C.Y, v.exact ? 'WHAT HE CAN BE' : 'ABOUT HERE');
      key(C.W, 'WHAT HE IS');
      if (v.none) { TC(L, 'NOBODY HAS WATCHED HIM ENOUGH', (g.gx0 + g.gx1) >> 1, (g.gy0 + g.gy1) / 2 - 10 | 0, C.W); TC(L, 'SEND A SCOUT TO DRAW HIS CURVE', (g.gx0 + g.gx1) >> 1, (g.gy0 + g.gy1) / 2 + 2 | 0, C.CY); }
    }
    // the facts
    const fx = mid + 6, half = Y0 + 82;
    pane(L, fx, Y0, X1, half, { title: 'WHAT WE KNOW', right: ['A ROUGH IDEA', 'A LITTLE', 'WELL', 'EVERYTHING'][know], rightInk: know >= 3 ? C.GA : know >= 2 ? C.Y : C.OR });
    const kv = (i, k, t, ink = C.W) => { const y = Y0 + 16 + i * 10; T(L, k, fx + 6, y, C.GR); TR(L, fit(String(t), rw - 70), X1 - 6, y, ink); };
    kv(0, 'POS / AGE', `${p.pos} / ${age}`); kv(1, 'NOW', s.text, C.Y);
    kv(2, 'POTENTIAL', v && !v.none && v.exact ? r100(potOf(p)) : s.potText, C.Y);
    kv(3, 'BEST YEARS', !v || v.none ? '?' : v.exact ? `${v.pk} TO ${v.hold}` : `ABOUT ${v.pk}`);
    const next = v && !v.none && v.exact ? v.mid(age + 1) - v.mid(age) : null;
    kv(4, 'NEXT YEAR', next == null ? '?' : `${next >= 0 ? '+' : ''}${Math.round(10 * next)}`, next == null ? C.GR : next > 0.04 ? C.GA : next < -0.04 ? C.R : C.W);
    const gap = v && !v.none && v.exact ? p.ovr - v.mid(age) : null;
    kv(5, 'V THE CURVE', gap == null ? '?' : Math.abs(gap) < 0.05 ? 'ON IT' : `${gap > 0 ? '+' : ''}${Math.round(10 * gap)}`, gap == null ? C.GR : gap > 0.05 ? C.Y : gap < -0.05 ? C.OR : C.W);
    // the season
    pane(L, fx, half + 4, X1, by - 5, { title: own ? 'HIS SEASONS' : 'HOW IT WORKS', right: own ? 'GP   G  AVG' : null });
    let y = half + 20; const room = () => y + 8 < by - 6;
    if (own) {
      const x = c.rat?.[p.id], row = (lab, n, g, avg, ink) => { if (!room()) return; T(L, lab, fx + 6, y, C.GR); TR(L, String(n), X1 - 54, y, C.W); TR(L, String(g), X1 - 32, y, C.W); TR(L, avg, X1 - 6, y, ink); y += 10; };
      row(c.season, x?.[0] || 0, x?.[2] || 0, avgText(x), x?.[0] ? rateInk(x[1] / x[0] / 10) : C.GR);
      for (const l of (c.log?.[p.id] || []).slice().reverse().slice(0, 4)) row(`${l[0]}-${String((l[0] + 1) % 100).padStart(2, '0')}  ${r100(l[1] / 10)}`, l[3], l[4], l[2] ? (l[2] / 10).toFixed(1) : '-', l[2] ? rateInk(l[2] / 10) : C.GR);
      y += 3;
      const [t, ink] = PERF(seasonPerf(c, p.id)), out = c.outs?.[p.id] | 0;
      const line = (k, val, i2) => { if (room()) { T(L, k, fx + 6, y, C.GR); TR(L, fit(val, rw - 60), X1 - 6, y, i2); y += 10; } };
      line('SO FAR', x?.[0] >= 5 ? t : 'TOO EARLY', x?.[0] >= 5 ? ink : C.GR); if (c.club) line('MORALE', moraleWord(moraleOf(c, p.id)), C.W); if (out) line('INJURED', `${out} MATCHES`, C.R);
    } else for (const t of ['A GUIDE, NOT A PROMISE:', 'GAMES, GOALS AND TITLES', 'CAN TAKE HIM OVER IT.', 'INJURIES, THE BENCH AND', 'LOW MORALE KEEP HIM UNDER.']) { if (room()) T(L, fit(t, rw - 12), fx + 6, y, C.GR); y += 10; }
    button(ui, 'cv:back', X1 - 60, by, 'BACK', { w: 60, kind: 'primary', group: 'acts', fire: () => api.back(), help: 'BACK' });
    if (c.scout && know < 3) { const eye = watched(c, p.id); button(ui, 'cv:scout', X1 - 156, by, eye ? `REPORT IN ${eye.left} MD` : 'SEND A SCOUT', { w: 92, group: 'acts', disabled: !!eye, fire: () => { const r = watchPlayer(c, p.id); if (r.ok) api.save(); ui.toast({ kind: r.ok ? 'done' : 'bad', lines: [r.ok ? `${r.scout.name} GOES TO WATCH HIM` : r.reason === 'none' ? 'YOU HAVE NO SCOUTS' : 'ALL SCOUTS ARE BUSY'] }); }, help: 'HE COMES BACK WITH THE EXACT CURVE' }); }
    T(L, fit(own ? 'GOOD GAMES LIFT HIM, INJURIES AND THE BENCH DO NOT' : 'THE SCOUTS DRAW IT BETTER THE MORE THEY SEE HIM', X1 - X0 - 170), X0, by + 4, C.GR);
    if (!/^(cv|nav):/.test(ui.focusId || '')) ui.focus('cv:back');
  }
  return { id: 'career', draw, event: (ev) => { if (ev.type === 'back') api.back(); return true; } };
}

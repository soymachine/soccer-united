// mgr-ui/rival.js — U86 (D-U86-1): RIVAL REPORT, the page about the next rival (manager/report.js rivalDossier): how they
// play on a small pitch, who hurts, line by line against yours, the duels and what would work. Opened from the hub and
// SCOUTS. Without scouts only what anybody can see is shown.

import { r100 } from '../../r100.js';
import { UI } from '../../ui/palette.js';
import { T, TR, TC, tw, fit, pane, fillRect, disc, badge, meter, miniPitch, POS_INK } from '../../ui/kit.js';
import { button } from '../../ui/widgets.js';
import { playerOvr } from '../../manager/squad.js';
import { ordinal, nextUserFixture } from '../../manager/season.js';
import { derbyOf } from '../../manager/rivals.js';
import { condLabel } from '../../conditions.js';
import { DEF, zoneOrAuto } from '../../zones.js';
import { clubInks } from './model.js';

const C = UI, pc = (x) => { const v = Math.round(100 * (x - 1)); return `${v > 0 ? '+' : ''}${v}%`; };
const RES = { W: C.GA, L: C.R, D: C.GR };

export function createRival(ms, api, shell) {
  function how(ui, d, a, x0, y0, x1, y1) {
    const L = ui.layer, w = x1 - x0;
    pane(L, x0, y0, x1, y1, { title: 'HOW THEY PLAY', right: d.team.formation, rightInk: C.CY });
    if (!d.style) { T(L, fit('NO SCOUTS: HIRE ONE TO KNOW IT', w - 12), x0 + 6, y0 + 17, C.R); return; }
    T(L, a.presetName(d.style.preset), x0 + 6, y0 + 15, C.Y);
    T(L, fit(d.style.text, w - 12), x0 + 6, y0 + 26, C.W);
    const px0 = x0 + 5, px1 = x1 - 5, py0 = y0 + 38, py1 = y1 - 5;
    if (py1 - py0 < 50) return;
    miniPitch(L, px0, py0, px1, py1, { portrait: false });
    const F = a.T.formations[d.style.form] || a.T.formations['4-4-2'], [shirt, trim] = clubInks(api.world(), d.id), star = new Set(d.stars.map((s) => s.p.num)), xi = d.xi || [];
    F.slots.forEach((s, k) => {                                     // goal on the left; the shape they defend with
      const z = k ? zoneOrAuto(a.T, F.slots, null, k, DEF) : { x: 34, d: 3 }, x = px0 + 6 + Math.round((px1 - px0 - 12) * z.d / 105), y = py0 + 6 + Math.round((py1 - py0 - 12) * z.x / 68);
      const p = xi[k];
      disc(L, x + 1, y + 1, 3, C.K); disc(L, x, y, 3, p && star.has(p.num) ? C.Y : shirt === C.P ? C.W : shirt); fillRect(L, x - 1, y, x + 1, y, trim);
      if (p && star.has(p.num) && py1 - py0 > 90) TC(L, api.pShort(p), x, y + 6, C.Y);
    });
  }
  function who(ui, d, x0, y0, x1, y1) {
    const L = ui.layer, rows = [];
    pane(L, x0, y0, x1, y1, { title: 'WHO TO WATCH', right: d.stars.length ? `${d.stars.length} STAR${d.stars.length > 1 ? 'S' : ''}` : 'NO STARS', rightInk: d.stars.length ? C.Y : C.GR });
    for (const { p, trait } of d.stars.slice(0, 4)) rows.push([p.pos, api.pShort(p), trait.name, C.Y]);
    if (d.scorer) rows.push(['', d.scorer.name, `${d.scorer.goals} GOAL${d.scorer.goals > 1 ? 'S' : ''}, THEIR BEST`, C.OR]);
    const seen = new Set(d.stars.map((s) => s.p.num));
    for (const p of d.team.players.slice().sort((a, b) => playerOvr(b) - playerOvr(a) || a.num - b.num)) if (!seen.has(p.num)) rows.push([p.pos, api.pShort(p), d.full ? `RATED ${r100(playerOvr(p))}` : 'ONE OF THEIR BEST', C.GR]);
    rows.slice(0, Math.min(9, ((y1 - y0 - 15) / 10) | 0)).forEach(([pos, n, t, ink], i) => {
      const y = y0 + 15 + i * 10, tx = x1 - 6 - tw(t);
      T(L, pos, x0 + 6, y, POS_INK[pos] ?? C.GR); T(L, fit(n, tx - x0 - 30), x0 + 24, y, C.W); TR(L, t, x1 - 6, y, ink);
    });
  }
  function lines(ui, d, x0, y0, x1, y1) {
    const L = ui.layer, c = api.c(), mid = (x0 + x1) >> 1;
    pane(L, x0, y0, x1, y1, { title: 'LINE BY LINE', right: `${c.codes[d.id] || 'THEM'} - ${c.codes[c.user.club] || 'YOU'}`, rightInk: C.GR });
    const step = Math.min(13, ((y1 - y0 - 16) / 4) | 0), mw = mid - x0 - 66;
    d.lines.forEach(({ k, his, ours }, i) => {
      const y = y0 + 15 + i * step, e = his - ours, f = (v) => Math.max(0, (v - 3) / 7);
      T(L, k, x0 + 6, y, C.GR);
      meter(L, x0 + 60, y + 1, mw, f(his), C.OR); T(L, String(r100(his)), mid - 1, y, e > 0.3 ? C.OR : C.W);
      meter(L, mid + 22, y + 1, x1 - mid - 44, f(ours), C.CY); TR(L, String(r100(ours)), x1 - 6, y, e < -0.3 ? C.CY : C.W);
    });
  }
  function duels(ui, d, x0, y0, x1, y1) {
    const L = ui.layer;
    pane(L, x0, y0, x1, y1, { title: 'THE DUELS' });
    if (!d.duels.length) T(L, 'VERY EVEN EVERYWHERE', x0 + 6, y0 + 15, C.GR);
    d.duels.slice(0, ((y1 - y0 - 14) / 10) | 0).forEach((q, i) => { const y = y0 + 15 + i * 10; T(L, q.v > 0 ? '+' : '-', x0 + 6, y, q.v > 0 ? C.Y : C.R); T(L, fit(q.s, x1 - x0 - 22), x0 + 15, y, q.v > 0 ? C.W : C.OR); });
  }
  function works(ui, d, a, x0, y0, x1, y1) {
    const L = ui.layer, w = x1 - x0 - 12, b = d.best, max = ((y1 - y0 - 14) / 10) | 0, out = [];
    pane(L, x0, y0, x1, y1, { title: 'WHAT WOULD WORK', right: 'YOUR SCOUT SAYS', rightInk: C.GR });
    if (b) { out.push([`PLAY ${a.presetName(b.preset)} WITH ${b.form}`, C.Y], [`GOALS ${pc(b.f)}, CONCEDED ${pc(b.a)}`, C.W]); for (const y of b.why.filter((q) => q.v > 0).slice(0, 2)) out.push([y.s, C.GR]); }
    if (d.now) out.splice(2, 0, [`YOUR TACTIC NOW: GOALS ${pc(d.now.f)}, CONCEDED ${pc(d.now.a)}`, C.CY]); else out.splice(2, 0, ['YOU HAVE NO TACTIC SAVED', C.CY]);
    out.slice(0, max).forEach(([s, ink], i) => T(L, fit(s, w), x0 + 6, y0 + 15 + i * 10, ink));
    const ty = y0 + 15 + out.length * 10 + 8, n = Math.min(d.all.length, ((y1 - ty - 14) / 10) | 0);   // every style side by side, when there is room
    if (n < 4) return;
    T(L, 'EVERY STYLE', x0 + 6, ty, C.GR); TR(L, 'GOALS', x1 - 66, ty, C.GR); TR(L, 'CONCEDED', x1 - 6, ty, C.GR);
    d.all.slice(0, n).forEach((q, i) => { const y = ty + 11 + i * 10; T(L, a.presetName(q.preset), x0 + 6, y, i ? C.W : C.Y); TR(L, pc(q.f), x1 - 66, y, q.f > 1 ? C.Y : C.W); TR(L, pc(q.a), x1 - 6, y, q.a > 1 ? C.OR : C.W); });
  }
  function draw(ui, uctx) {
    ms.v2rt = ui;
    const rect = shell.frame(ui, uctx, 'hub'), L = ui.layer, c = api.c(), w = api.world(), compact = uctx.mode === 'compact', f = nextUserFixture(c), d = f && api.dossier(), a = api.tacticsApi();
    const X0 = rect.x0 + 3, X1 = rect.x1 - 4, Y0 = rect.y0 + 3, Y1 = rect.y1 - 3, mid = (X0 + X1) >> 1;
    if (!d) { TC(L, 'NO MATCH AHEAD', mid, Y0 + 40, C.GR); button(ui, 'rv:back', X1 - 60, Y1 - 15, 'BACK', { w: 60, group: 'acts', fire: () => api.hub() }); return; }
    const [i0, i1] = clubInks(w, d.id), hh = 44;
    pane(L, X0, Y0, X1, Y0 + hh, { title: `RIVAL REPORT - ${f.cup ? f.title : `MATCHDAY ${f.round + 1}`}`, right: d.home ? 'AWAY' : 'HOME', rightInk: C.CY });
    badge(L, X0 + 8, Y0 + 16, c.codes[d.id], i0, i1, 1);
    const half = compact ? 210 : 250, at = `${d.home ? 'AT THEIRS' : 'AT YOURS'}: ${d.ground}, ${d.seats} SEATS${condLabel(f.cond) ? `, ${condLabel(f.cond)}` : ''}`;
    T(L, fit(d.name, half - 40), X0 + 36, Y0 + 15, C.Y);
    T(L, fit(d.pos ? `${ordinal(d.pos)} IN THEIR LEAGUE` : 'NOT PLAYED YET', half - 40), X0 + 36, Y0 + 25, C.GR);
    T(L, fit(at, X1 - X0 - 44), X0 + 36, Y0 + 35, C.GR);
    let x = X0 + half;
    T(L, 'LAST', x, Y0 + 15, C.GR); x += 28;
    for (const r of d.last) { fillRect(L, x, Y0 + 14, x + 8, Y0 + 22, RES[r.res]); T(L, r.res, x + 2, Y0 + 15, C.K, { shadow: -1 }); const s = `${r.gf}-${r.ga}`; T(L, s, x + 11, Y0 + 15, C.W); x += 14 + tw(s) + 4; if (x > X1 - 40) break; }
    if (!d.last.length) T(L, 'NO MATCHES YET', x, Y0 + 15, C.GR);
    const met = d.met[0], db = derbyOf(f.home, f.away);
    T(L, fit(met ? `YOU MET THEM: ${met.gf}-${met.ga} ${met.home ? 'AT HOME' : 'AWAY'}` : db || 'FIRST MEETING THIS SEASON', X1 - X0 - half - 8), X0 + half, Y0 + 25, met ? C.W : db ? C.OR : C.GR);

    const y0 = Y0 + hh + 4, yb = Y1 - 18, lx1 = mid - 2, rx0 = mid + 2, hl = Math.round((yb - y0) * (compact ? 0.56 : 0.6));
    if (d.style && !d.xi) d.xi = a.defaultLineup ? a.defaultLineup(d.team, d.style.form).map((n) => d.team.players.find((p) => p.num === n)) : [];
    how(ui, d, a, X0, y0, lx1, y0 + hl); who(ui, d, X0, y0 + hl + 4, lx1, yb);
    if (d.full) {
      const h1 = compact ? 60 : 72, rest = yb - y0 - h1 - 8, h2 = compact ? Math.min(58, (rest * 0.47) | 0) : Math.min(66, (rest * 0.4) | 0);
      lines(ui, d, rx0, y0, X1, y0 + h1); duels(ui, d, rx0, y0 + h1 + 4, X1, y0 + h1 + 4 + h2); works(ui, d, a, rx0, y0 + h1 + h2 + 8, X1, yb);
    } else {
      pane(L, rx0, y0, X1, yb, { title: 'THE REST' });
      ['WITHOUT SCOUTS YOU ONLY KNOW WHAT', 'EVERYBODY SEES. ONE SCOUT IS ENOUGH TO', 'READ THEIR STYLE, THE DUELS AND', 'WHAT WOULD WORK AGAINST THEM.'].forEach((s, i) => T(L, fit(s, X1 - rx0 - 12), rx0 + 6, y0 + 17 + 10 * i, C.GR));
      if (c.scout) button(ui, 'rv:scouts', rx0 + 6, y0 + 64, 'SCOUTS', { group: 'acts', fire: () => api.openScouts(), help: 'HIRE A SCOUT' });
    }
    let bx = X0 + 1;
    const by = Y1 - 14;
    if (api.hasTactics()) bx += button(ui, 'rv:tactic', bx, by, 'SET MY TACTIC', { kind: 'primary', group: 'acts', fire: () => api.tactics(), help: 'LINE-UP AND FORMATION FOR THIS MATCH' }) + 6;
    bx += button(ui, 'rv:play', bx, by, 'PLAY MATCH', { group: 'acts', fire: () => api.play(), help: 'PLAY THE MATCH YOURSELF' }) + 6;
    button(ui, 'rv:back', X1 - 60, by, 'BACK', { w: 60, group: 'acts', fire: () => api.hub(), help: 'BACK TO THE HUB' });
    if (!/^(rv|nav):/.test(ui.focusId || '')) ui.focus(api.hasTactics() ? 'rv:tactic' : 'rv:play');
  }
  return { id: 'rival', draw, event: (ev) => { if (ev.type === 'back') { api.hub(); return true; } return true; } };
}

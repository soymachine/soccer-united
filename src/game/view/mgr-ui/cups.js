// mgr-ui/cups.js — U64: CUPS (the national cup and Europe, round by round; your road; honours) and JOB OFFERS.

import { UI } from '../../ui/palette.js';
import { T, TR, TC, tw, fit, pane, fillRect } from '../../ui/kit.js';
import { button, tabs, stepper, table } from '../../ui/widgets.js';
import { bareFrame } from './common.js';
import { clubName, isSacked, goalText } from '../../manager/season.js';
import { boardGoalFor } from '../../manager/board.js';
import { roundName, nextTie, cupWinner, stageOf, decides, aggOf, howOf, prizeOf, groupTable, groupOut, aliveIn } from '../../manager/cups.js';
import { ratingsButton } from './ratings.js';   // U65
import { jobOffers, managerRep, repAfter } from '../../manager/jobs.js';
import { fmtMoney } from '../../manager/finance.js';
import { clubInks } from './model.js';

const C = UI;
const COUNTRY = { ENG: 'ENGLAND', ESP: 'SPAIN', ITA: 'ITALY', GER: 'W GERMANY', FRA: 'FRANCE' };

/** U65: the tables of the group stage, two by two. */
function groups(L, cup, x0, y0, x1, y1, nm, U) {
  const n = cup.groups.length, cols = 2, w = ((x1 - x0 - 4) / cols) | 0, h = Math.min(60, ((y1 - y0 - (n > 2 ? 3 : 0)) / Math.ceil(n / cols)) | 0), rowH = Math.min(10, ((h - 15) / 4) | 0);
  cup.groups.forEach((_, i) => {
    const gx = x0 + (i % cols) * (w + 4), gy = y0 + ((i / cols) | 0) * (h + 3), T4 = groupTable(cup, i), R = gx + w - 5;
    pane(L, gx, gy, gx + w, gy + h, { title: `GROUP ${'ABCD'[i]}`, right: 'P  GD PTS' });
    T4.forEach((t, k) => {
      const y = gy + 14 + k * rowH, ink = t.id === U ? C.Y : k < groupOut(cup) ? C.W : C.GR, gd = t.gf - t.ga;
      T(L, fit(nm(t.id), w - 68), gx + 5, y, ink); TR(L, String(t.p), R - 42, y, C.GR); TR(L, gd > 0 ? `+${gd}` : String(gd), R - 20, y, C.GR); TR(L, String(t.pts), R, y, ink);
    });
  });
}

export function createCups(ms, api, shell) {
  const st = { tab: 0, r: null, key: '' };
  function draw(ui, uctx) {
    ms.v2rt = ui;
    const rect = shell.frame(ui, uctx, 'cups'), c = api.c(), w = api.world(), L = ui.layer;
    const X0 = rect.x0 + 3, X1 = rect.x1 - 4, Y0 = rect.y0 + 3, Y1 = rect.y1 - 3, U = c.user.club;
    if (!c.cups) { TC(L, 'THE CUPS START NEXT SEASON', (X0 + X1) >> 1, Y0 + 40, C.GR); return; }
    if (ms.cupTab != null) { st.tab = Math.max(0, c.cups.list.findIndex((x) => x.k === ms.cupTab)); st.r = null; ms.cupTab = null; }
    if (st.tab >= c.cups.list.length) st.tab = 0;
    const cup = c.cups.list[st.tab], last = cup.rounds.length - 1, key = `${c.year}:${cup.k}:${last}:${c.md}`;
    if (st.key !== key) { st.key = key; st.r = null; }
    tabs(ui, 'cu:tab', X0, Y0, c.cups.list.map((x) => x.name), st.tab, (i) => { st.tab = i; st.r = null; }, { group: 'cutabs' });
    // the round shown: the one just played by the user, else the current one
    const played = last > 0 && !cup.rounds[last].some((t) => t.r) ? last - 1 : last, r = st.r ?? played;
    const y = Y0 + 17, mid = X0 + Math.round((X1 - X0) * 0.6);
    stepper(ui, 'cu:r', X0, y, roundName(cup, r), { w: 142, group: 'cur', onDec: () => { st.r = Math.max(0, r - 1); }, onInc: () => { st.r = Math.min(last, r + 1); } });
    T(L, `AFTER MD ${cup.at[r]}`, X0 + 178, y + 3, C.GR);
    const nm = (id) => clubName(w, id), rows = cup.rounds[r].map((t, i) => ({ i, t, me: t.h === U || t.a === U, win: t.r && decides(cup, r) ? cupWinner(t) : null }));
    const stage = stageOf(cup, r), agg = !!rows[0]?.t.f, grouped = !!stage?.md, bot = grouped ? y + 16 + 15 + 10 * rows.length + 4 : Y1;   // U65: legs and groups
    const cw = ((mid - X0 - 16 - 60 - (agg ? 42 : grouped ? 18 : 0)) / 2) | 0;
    table(ui, 'cu:ties', [X0, y + 16, mid - 3, bot], {
      columns: [...(grouped ? [{ key: 'g', label: 'GR', w: 18, fmt: (x) => 'ABCD'[x.t.g], ink: C.GR }] : []),
        { key: 'h', label: 'HOME', w: cw, fmt: (x) => nm(x.t.h), ink: (x) => (x.t.h === U ? C.Y : x.win && x.win !== x.t.h ? C.GR : C.W) },
        { key: 's', label: '', w: 60, align: 'r', fmt: (x) => (x.t.r ? `${x.t.r.s[0]}-${x.t.r.s[1]}${x.t.r.p ? ` P${x.t.r.p[0]}-${x.t.r.p[1]}` : ''} ` : 'V '), ink: C.CY },
        { key: 'a', label: 'AWAY', w: cw, fmt: (x) => nm(x.t.a), ink: (x) => (x.t.a === U ? C.Y : x.win && x.win !== x.t.a ? C.GR : C.W) },
        ...(agg ? [{ key: 'agg', label: 'AGG', w: 42, align: 'r', fmt: (x) => (x.t.r ? aggOf(x.t).join('-') + (howOf(x.t) === 'AWAY GOALS' ? '*' : '') : x.t.f.join('-')), ink: (x) => (x.t.r ? C.CY : C.GR), headTip: ['BOTH LEGS TOGETHER', { s: '* DECIDED ON AWAY GOALS', ink: C.BR }] }] : [])],
      rowH: grouped ? 10 : undefined, rows, rowKey: (x) => x.i, selected: rows.findIndex((x) => x.me), selectOnFocus: false, onSelect: () => {}, onFire: () => {},
      rowHelp: (x) => (x.win ? `${nm(x.win)} GO THROUGH${howOf(x.t) ? ` ON ${howOf(x.t)}` : ''}` : `${nm(x.t.h)} V ${nm(x.t.a)}`),
    });
    if (grouped) groups(L, cup, X0, bot + 4, mid - 3, Y1, nm, U);
    // your road
    const n = nextTie(c, cup), in0 = cup.rounds[0].some((t) => t.h === U || t.a === U), hh = Math.min(26 + 10 * (cup.at.length + 2), ((Y1 - y) * (cup.fmt ? 0.74 : 0.62)) | 0);
    pane(L, mid + 3, y, X1, y + hh, { title: 'YOUR ROAD', right: cup.win === U ? 'WINNERS' : n || aliveIn(c, cup) ? 'STILL IN' : in0 ? 'OUT' : 'NOT IN IT', rightInk: cup.win === U || n || aliveIn(c, cup) ? C.Y : C.GR });
    let yy = y + 16;
    if (!in0) { T(L, fit(cup.k === 'nat' ? '' : 'FINISH IN THE FIRST SIX TO PLAY IN EUROPE', X1 - mid - 14), mid + 9, yy, C.GR); yy += 10; }
    cup.rounds.forEach((ts, i) => {
      const t = ts.find((x) => x.h === U || x.a === U); if (!t || yy + 9 > y + hh) return;
      const side = t.h === U ? 0 : 1, opp = side ? t.h : t.a, dec = decides(cup, i), won = t.r && (dec ? cupWinner(t) === U : t.r.s[side] >= t.r.s[1 - side]), s = t.r ? `${t.r.s[side]}-${t.r.s[1 - side]}${t.r.p ? ' P' : dec && t.f ? ` (${aggOf(t)[side]}-${aggOf(t)[1 - side]})` : ''}` : n.in ? `MD ${cup.at[i] + 1}` : 'NOW';
      T(L, fit(`${side ? 'AT' : 'V'} ${nm(opp)}`, X1 - mid - 60), mid + 9, yy, t.r ? (won ? C.W : C.GR) : C.CY); TR(L, s, X1 - 6, yy, t.r ? (won ? C.GA : C.R) : C.Y); yy += 10;
    });
    if (n && yy + 9 <= y + hh) { T(L, 'PRIZE FOR GOING THROUGH', mid + 9, yy, C.GR); TR(L, fmtMoney(prizeOf(cup, n.r)), X1 - 6, yy, C.GA); yy += 10; }
    if (cup.win && cup.win !== U && yy + 9 <= y + hh) T(L, fit(`WINNERS: ${nm(cup.win)}`, X1 - mid - 14), mid + 9, yy, C.Y);
    const H = c.cups.honours || [], hy = y + hh + 4;
    pane(L, mid + 3, hy, X1, Y1 - 19, { title: 'HONOURS', right: String(H.length), rightInk: C.Y });
    if (!H.length) T(L, 'NO TROPHIES YET', mid + 9, hy + 16, C.GR);
    H.forEach((h, i) => { const q = hy + 16 + i * 10; if (q + 9 < Y1 - 19) { T(L, fit(h.t, X1 - mid - 60), mid + 9, q, C.W); TR(L, `${h.y + 1}`, X1 - 6, q, C.GR); } });
    ratingsButton(ui, api, X1 - 130, Y1 - 15, { group: 'acts' });   // U65
    button(ui, 'cu:hist', X1 - 200, Y1 - 15, 'HISTORY', { w: 62, group: 'acts', fire: () => api.openHistory(0), help: 'RECORDS, LEGENDS, RIVALS AND NATIONAL TEAMS' });   // U77
    button(ui, 'cu:hub', X1 - 60, Y1 - 15, 'HUB', { w: 60, kind: 'primary', group: 'acts', fire: () => api.hub(), help: 'BACK TO THE HUB' });
    if (ms.cupFocus) { ms.cupFocus = false; ui.focus('cu:hub'); }
    void tw; void fillRect;
  }
  return { id: 'cups', draw, state: st, event: (ev) => ev.type !== 'back' };
}

export function createJobs(ms, api, shell) {
  const st = { sel: 0 };
  function draw(ui, uctx) {
    ms.v2rt = ui;
    const c = api.c(), w = api.world(), sacked = isSacked(c), L = ui.layer;
    const rect = sacked ? bareFrame(ui, uctx, 'JOB OFFERS', { colours: clubInks(w, c.user.club) }) : shell.frame(ui, uctx, 'hub');
    const X0 = rect.x0 + 6, X1 = rect.x1 - 6, Y0 = rect.y0 + 4, Y1 = rect.y1 - 4, off = jobOffers(c, w), cx = (X0 + X1) >> 1;
    if (st.sel >= off.length) st.sel = 0;
    const a = managerRep(c, w), b = repAfter(c, w), h = Math.min(Y1 - Y0, 190);
    pane(L, X0, Y0, X1, Y0 + h, { title: 'JOB OFFERS', right: `YOUR NAME ${b.toFixed(1)}/10${b > a ? ' ▲' : b < a ? ' ▼' : ''}`, rightInk: b >= a ? C.GA : C.OR });
    TC(L, fit(off.length ? (sacked ? 'THESE CLUBS GIVE YOU ANOTHER CHANCE' : 'THESE CLUBS WANT YOU NEXT SEASON - YOU MAY ALSO STAY') : 'NOBODY HAS CALLED THIS SUMMER', X1 - X0 - 12), cx, Y0 + 17, C.W);
    const W = X1 - X0 - 30, cols = [{ key: 'club', label: 'CLUB', w: Math.round(W * 0.3), fmt: (o) => clubName(w, o.club) }, { key: 'lg', label: 'LEAGUE', w: Math.round(W * 0.24), ink: C.GR, fmt: (o) => { const l = w.leagueById.get(o.league); return `${COUNTRY[l.country] || l.country} ${l.tier}`; } },
      { key: 'rep', label: 'SIZE', w: Math.round(W * 0.12), align: 'r', fmt: (o) => o.rep.toFixed(1), ink: C.Y }, { key: 'goal', label: '  THEY WANT', w: Math.round(W * 0.32), fmt: (o) => `  ${goal(c, w, o)}`, ink: C.CY }];
    table(ui, 'jb:list', [X0 + 6, Y0 + 30, X1 - 6, Y0 + h - 24], { columns: cols, rows: off, rowKey: (o) => o.club, rowH: 12, selected: off.length ? st.sel : -1, onSelect: (o, i) => { st.sel = i; }, onFire: (o) => take(ui, o), empty: 'NO OFFERS', rowHelp: (o) => `${clubName(w, o.club)}: AGAIN TO TAKE THE JOB` });
    const y = Y0 + h - 18, o = off[st.sel];
    if (o) button(ui, 'jb:take', X0 + 6, y, 'TAKE THE JOB', { kind: 'primary', group: 'acts', fire: () => take(ui, o), help: `MOVE TO ${clubName(w, o.club)}` });
    button(ui, 'jb:back', X1 - 70, y, 'BACK', { w: 64, group: 'acts', fire: () => (sacked ? api.hub() : api.openSummary()) });
    if (!/^(jb|nav):/.test(ui.focusId || '')) ui.focus(o ? 'jb:take' : 'jb:back');
  }
  const goal = (c, w, o) => { try { const ld = w.leagueById.get(o.league); return goalText(boardGoalFor({ ...c, user: { ...c.user, club: o.club, league: o.league } }, w), ld); } catch { return ''; } };
  function take(ui, o) {
    const w = api.world();
    ui.modal({ title: 'TAKE THE JOB?', lines: [`YOU LEAVE ${clubName(w, api.c().user.club)}`, `AND TAKE OVER AT ${clubName(w, o.club)}`, { s: 'YOUR SCOUTS GO WITH YOU', ink: C.GR }], def: 0,
      buttons: [{ label: 'SIGN', kind: 'primary', run: () => api.takeJob(o.club) }, { label: 'CANCEL', cancel: true }] });
  }
  return { id: 'jobs', draw, state: st, event: (ev) => ev.type !== 'back' };
}

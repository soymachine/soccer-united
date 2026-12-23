// mgr-ui/league.js — U21 C: the v2 LEAGUE group: TABLE (tabs per league / division of the career,
// the user's row highlighted and scrolled into view, promotion / title / relegation zones with a
// legend), RESULTS (the user's league by matchday: ◀ MATCHDAY ▶ stepper, the user's match goals,
// CONTINUE = the legacy flow: season summary at the end, the sacking, the hub) and SCORERS (tabs
// per league). A sub-tab row (TABLE / RESULTS / SCORERS) links the three.

import { UI } from '../../ui/palette.js';
import { T, TR, TC, fit, pane, fillRect } from '../../ui/kit.js';
import { table, tabs, stepper, button } from '../../ui/widgets.js';
import { leagueTable, leagueOf, roundOf, topScorers, playedRounds, clubName, trainingLine } from '../../manager/season.js';
import { asciiName } from '../../cup.js';
import { ratingsButton } from './ratings.js';   // U65
import { leagueTabs, bareFrame } from './common.js';
import { leagueTabLabel, zoneOf, zoneLegend, clubInks } from './model.js';

const C = UI;
const ZONE_INK = { champ: C.Y, up: C.Y, down: C.R };

/** The career leagues as tabs; returns the active index. */
function leagueTabRow(ui, api, id, x, y, active, onPick) {
  const cr = api.c(), w = api.world();
  const labels = cr.leagues.map((l) => leagueTabLabel(w, l.id));
  const tips = cr.leagues.map((l) => { const ld = w.leagueById.get(l.id); return [`${asciiName(ld?.name || l.id)}`, { s: `${l.clubs.length} CLUBS${l.id === cr.user.league ? ' - YOUR LEAGUE' : ''}`, ink: C.BR }]; });
  return tabs(ui, id, x, y, labels, active, onPick, { group: 'leagues', tips });
}

// ---------------------------------------------------------------- TABLE
export function createTable(ms, api, shell) {
  let scrolledFor = null;
  function draw(ui, uctx) {
    ms.v2rt = ui;
    const rect = shell.frame(ui, uctx, 'league');
    const L = ui.layer, cr = api.c(), w = api.world(), compact = uctx.mode === 'compact';
    const X0 = rect.x0 + 3, X1 = rect.x1 - 4, Y0 = rect.y0 + 3, Y1 = rect.y1 - 3;
    ms.tLeague = Math.max(0, Math.min(cr.leagues.length - 1, ms.tLeague | 0));
    const l = cr.leagues[ms.tLeague], ld = w.leagueById.get(l.id);
    leagueTabs(ui, api, X0, Y0, 'table');
    T(L, fit(`${asciiName(ld.name)} - ${cr.season}`, X1 - X0 - 200), X0 + 160, Y0 + 3, C.CY);
    leagueTabRow(ui, api, 'tb:lg', X0, Y0 + 15, ms.tLeague, (i) => { ms.tLeague = i; ms.tPage = 0; scrolledFor = null; });
    const t = leagueTable(cr, w, l.id), n = t.length;
    const rows = t.map((r, i) => ({ ...r, n: i + 1, zone: zoneOf(i, n, ld) }));
    const wide = X1 - X0 > 420;
    const num = (k, lab, wd = 24) => ({ key: k, label: lab, w: wd, align: 'r', ink: (r) => (r.club === cr.user.club ? C.Y : C.W) });
    const nameW = Math.max(100, X1 - X0 - 10 - 22 - 10 - (wide ? 7 * 26 + 30 : 4 * 26 + 30) - 12);
    const cols = [
      { key: 'n', label: '#', w: 22, align: 'r', ink: (r) => (r.club === cr.user.club ? C.Y : C.GR) },
      { key: 'sw', label: '', w: 10 },
      { key: 'name', label: 'CLUB', w: nameW, ink: (r) => (r.club === cr.user.club ? C.Y : C.W) },
      num('p', 'P', 26), num('w', 'W', 26), num('d', 'D', 26), num('l', 'L', 26),
      ...(wide ? [num('gf', 'GF', 26), num('ga', 'GA', 26), { key: 'gd', label: 'GD', w: 26, align: 'r', fmt: (r) => (r.gd > 0 ? `+${r.gd}` : String(r.gd)), ink: C.GR }] : []),
      { key: 'pts', label: 'PTS', w: 30, align: 'r', ink: (r) => (r.club === cr.user.club ? C.Y : C.W) },
    ];
    const me = t.findIndex((r) => r.club === cr.user.club);
    const ty0 = Y0 + 30, ty1 = Y1 - 12;
    const rowH = n * 12 <= ty1 - ty0 - 16 ? 12 : n * 10 <= ty1 - ty0 - 16 ? 10 : 9;
    const res = table(ui, 'tb:list', [X0, ty0, X1, ty1], {
      columns: cols, rows, selected: me, rowH, rowKey: (r) => r.club, selectOnFocus: false, onSelect: () => {}, onFire: () => {},
      rowTip: (r) => (r.zone ? [r.name, { s: r.zone === 'champ' ? 'TITLE PLACE' : r.zone === 'up' ? 'PROMOTION PLACE' : 'RELEGATION PLACE', ink: C.BR }] : null),
      rowHelp: (r) => `${r.n}. ${r.name} - ${r.pts} PTS (${r.w}-${r.d}-${r.l}, GD ${r.gd > 0 ? '+' : ''}${r.gd})`,
    });
    // zone marks on the left edge + a club colour swatch
    for (let k = 0; k < res.count; k++) {
      const i = res.first + k, r = rows[i], y = ty0 + 15 + k * rowH;
      if (r.zone) fillRect(L, X0 + 2, y, X0 + 3, y + 6, ZONE_INK[r.zone]);
      const [a, b] = clubInks(w, r.club);
      const sx = X0 + 6 + 22 + 1;
      fillRect(L, sx, y, sx + 2, y + 6, a); fillRect(L, sx + 3, y, sx + 5, y + 6, b);
    }
    // the user's row in view (once per league / matchday / size)
    const key = `${l.id}|${cr.md}|${ty1 - ty0}`;
    if (scrolledFor !== key) {
      scrolledFor = key;
      const s = ui.scrollState('tb:list:scroll');
      if (s && me >= 0) { const vis = Math.max(1, res.count); s.top = Math.min(s.max, Math.max(0, me - ((vis - 1) >> 1)) * rowH); ui.dirty = true; }
    }
    fillRect(L, X0, Y1 - 8, X0 + 1, Y1 - 2, C.Y); T(L, fit(zoneLegend(ld), X1 - X0 - 120), X0 + 6, Y1 - 8, C.GR);
    if (ld.relegate) { fillRect(L, X1 - 66, Y1 - 8, X1 - 65, Y1 - 2, C.R); T(L, 'RELEGATION', X1 - 60, Y1 - 8, C.GR); }
    void compact;
  }
  return { id: 'table', draw, event: (ev) => ev.type !== 'back' };
}

// ---------------------------------------------------------------- RESULTS
export function createResults(ms, api, shell) {
  function goals(ui, x0, y0, x1, y1, uf) {
    const L = ui.layer, cr = api.c(), w = api.world();
    pane(L, x0, y0, x1, y1, { title: `YOUR MATCH - ${cr.codes[uf.home]} ${uf.res.s[0]}-${uf.res.s[1]} ${cr.codes[uf.away]}`, right: uf.home === cr.user.club ? 'HOME' : 'AWAY', rightInk: C.CY });
    const g = uf.res.g || [];
    if (!g.length) { TC(L, 'NO GOALS', (x0 + x1) >> 1, y0 + 18, C.GR); return; }
    const per = Math.max(1, ((y1 - y0 - 16) / 9) | 0);
    const ncol = Math.max(2, Math.min(3, Math.ceil(g.length / per)));
    const colW = ((x1 - x0 - 12) / ncol) | 0;
    g.slice(0, per * ncol).forEach((e, i) => {
      const p = e[1] ? w.playerById.get(e[1]) : null, club = e[0] ? uf.away : uf.home;
      const nm = e[3] ? 'OWN GOAL' : asciiName(p?.shortAscii || p?.short || '?');
      const x = x0 + 6 + colW * ((i / per) | 0), y = y0 + 15 + 9 * (i % per);
      T(L, fit(`${e[2]}' ${cr.codes[club]} ${nm}`, colW - 6), x, y, club === cr.user.club ? C.W : C.GR);
    });
  }
  function draw(ui, uctx) {
    ms.v2rt = ui;
    const sacked = api.isSacked();
    const rect = sacked ? bareFrame(ui, uctx, 'RESULTS', { right: api.c().season }) : shell.frame(ui, uctx, 'results');
    const L = ui.layer, cr = api.c(), w = api.world(), compact = uctx.mode === 'compact';
    const X0 = rect.x0 + 3, X1 = rect.x1 - 4, Y0 = rect.y0 + 3, Y1 = rect.y1 - 3;
    const lid = cr.user.league, l = leagueOf(cr, lid), last = Math.max(0, playedRounds(cr) - 1);
    ms.rRound = Math.max(0, Math.min(last, ms.rRound | 0));
    if (!sacked) leagueTabs(ui, api, X0, Y0, 'results');
    const sx = sacked ? X0 : X0 + 160;
    stepper(ui, 'rs:md', sx, Y0 - 1, `MATCHDAY ${ms.rRound + 1}/${l.rounds.length}`, {
      w: 100, group: 'md', onDec: () => { ms.rRound = Math.max(0, ms.rRound - 1); }, onInc: () => { ms.rRound = Math.min(last, ms.rRound + 1); },
      tip: ['MATCHDAY', { s: `PLAYED: ${last + 1} OF ${l.rounds.length}`, ink: C.BR }],
    });
    const ld = w.leagueById.get(lid);
    if (!compact) TR(L, fit(`${ld.country} DIV ${ld.tier} - ${asciiName(ld.name)}`, X1 - sx - 160), X1, Y0 + 3, C.CY);
    const list = roundOf(cr, lid, ms.rRound).map((f, k) => ({ ...f, k, mine: f.home === cr.user.club || f.away === cr.user.club }));
    const uf = list.find((f) => f.mine);
    const gh = uf?.res ? Math.min(compact ? 52 : 60, 16 + 9 * Math.ceil((uf.res.g?.length || 1) / (compact ? 3 : 2))) : 0;
    const ty0 = Y0 + 16, ty1 = Y1 - 20 - (gh ? gh + 5 : 0);
    const half = Math.max(80, ((X1 - X0 - 12 - 46) / 2) | 0);
    table(ui, 'rs:list', [X0, ty0, X1, ty1], {
      columns: [
        { key: 'home', label: 'HOME', w: half, align: 'r', fmt: (f) => clubName(w, f.home), ink: (f) => (f.home === cr.user.club ? C.Y : f.mine ? C.W : C.W) },
        { key: 'score', label: '', w: 46, fmt: (f) => (f.res ? ` ${f.res.s[0]} - ${f.res.s[1]}` : '   V'), ink: (f) => (f.mine ? C.Y : C.W) },
        { key: 'away', label: 'AWAY', w: half, fmt: (f) => clubName(w, f.away), ink: (f) => (f.away === cr.user.club ? C.Y : C.W) },
      ],
      rows: list, rowKey: (f) => f.id, selectOnFocus: false, selected: list.findIndex((f) => f.mine), onSelect: () => {}, onFire: () => {},
      rowH: list.length * 13 <= ty1 - ty0 - 16 ? 13 : 9,
      rowOff: (f) => !f.res,
      rowHelp: (f) => (f.res ? `${clubName(w, f.home)} ${f.res.s[0]}-${f.res.s[1]} ${clubName(w, f.away)}` : 'NOT PLAYED YET'),
      empty: 'NO MATCHES',
    });
    if (uf?.res) goals(ui, X0, ty1 + 5, X1, ty1 + 5 + gh, uf);
    if (!sacked) ratingsButton(ui, api, X1 - 150, Y1 - 15);   // U65
    button(ui, 'rs:continue', X1 - 80, Y1 - 15, 'CONTINUE', { w: 80, kind: 'primary', group: 'acts', fire: () => api.resultsContinue(), help: 'CONTINUE' });
    const learnt = !sacked && ms.rRound === last && !cr.finished ? trainingLine(cr, w, compact ? 1 : 2) : '';   // U82
    T(L, fit(learnt || '◀ ▶ ON THE STEPPER: OTHER MATCHDAYS', X1 - X0 - 170), X0, Y1 - 12, learnt ? C.GA : C.GR);
    if (!/^(rs|rt|nav|lgtab):/.test(ui.focusId || '')) ui.focus('rs:continue');
  }
  return {
    id: 'results', draw,
    event(ev) {
      if (ev.type === 'pageUp' || ev.type === 'pageDown') { const last = Math.max(0, playedRounds(api.c()) - 1); ms.rRound = Math.max(0, Math.min(last, (ms.rRound | 0) + (ev.type === 'pageUp' ? -1 : 1))); return true; }
      return ev.type !== 'back';
    },
  };
}

// ---------------------------------------------------------------- SCORERS
export function createScorers(ms, api, shell) {
  function draw(ui, uctx) {
    ms.v2rt = ui;
    const sacked = api.isSacked();
    const rect = sacked ? bareFrame(ui, uctx, 'TOP SCORERS', { right: api.c().season }) : shell.frame(ui, uctx, 'league');
    const L = ui.layer, cr = api.c(), w = api.world();
    const X0 = rect.x0 + 3, X1 = rect.x1 - 4, Y0 = rect.y0 + 3, Y1 = rect.y1 - 3;
    ms.sLeague = Math.max(0, Math.min(cr.leagues.length - 1, ms.sLeague | 0));
    const l = cr.leagues[ms.sLeague], ld = w.leagueById.get(l.id);
    if (!sacked) leagueTabs(ui, api, X0, Y0, 'scorers');
    T(L, fit(`${asciiName(ld.name)} - ${cr.season}`, X1 - X0 - 170), X0 + 160, Y0 + 3, C.CY);
    leagueTabRow(ui, api, 'sc:lg', X0, Y0 + 15, ms.sLeague, (i) => { ms.sLeague = i; });
    const list = topScorers(cr, w, l.id, 40).map((s, i) => ({ ...s, n: i + 1 }));
    const nameW = Math.max(100, ((X1 - X0 - 30 - 50 - 20) * 0.5) | 0);
    table(ui, 'sc:list', [X0, Y0 + 30, X1, Y1], {
      columns: [
        { key: 'n', label: '#', w: 24, align: 'r', ink: C.GR },
        { key: 'name', label: 'PLAYER', w: nameW, ink: (r) => (r.club === cr.user.club ? C.Y : C.W) },
        { key: 'club', label: 'CLUB', w: Math.max(80, X1 - X0 - 24 - nameW - 60 - 12), fmt: (r) => clubName(w, r.club), ink: (r) => (r.club === cr.user.club ? C.Y : C.GR) },
        { key: 'goals', label: 'GOALS', w: 50, align: 'r', ink: (r) => (r.club === cr.user.club ? C.Y : C.W) },
      ],
      rows: list, rowKey: (r) => `${r.id ?? r.name}:${r.club}`, selectOnFocus: false,
      rowHelp: (r) => `${r.name} (${clubName(w, r.club)}): ${r.goals} GOAL${r.goals === 1 ? '' : 'S'}`,
      empty: 'NO GOALS YET',
    });
  }
  return { id: 'scorers', draw, event: (ev) => ev.type !== 'back' };
}

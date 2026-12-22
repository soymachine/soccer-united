// mgr-ui/info.js — U21 C: the v2 SQUAD STATUS (form / fitness / injuries, foreign class per player
// and the squad's foreign / assimilated counts from transfer.js foreignState + foreignLimits), NEWS
// (scrollable feed), PRE-SEASON REPORT (the season's new rules from c.report.rules, leavers, youth,
// risers, fallers), SEASON SUMMARY (mgrend) and SACKED (bare frame: the career is over).

import { r100, potOf } from '../../r100.js';   // U65: ratings shown 1-100
import { jobOffers } from '../../manager/jobs.js';   // U64
import { UI } from '../../ui/palette.js';
import { T, TR, TC, fit, pane, fillRect, meter, POS_INK } from '../../ui/kit.js';
import { table, button, tabs } from '../../ui/widgets.js';
import { clubName, goalText, ordinal, seasonRules, leagueTable, topScorers } from '../../manager/season.js';
import { foreignState, foreignLimits, foreignClass, MAX_SQUAD } from '../../manager/transfer.js';
import { canPromote, canSendDown, squadOver, reserveText, squadRoles, ROLE_ORDER } from '../../manager/reserves.js';
import { RESERVES } from '../../manager/people.js';
import { VERDICT_TEXT } from '../../manager/board.js';
import { fmtMoney } from '../../manager/finance.js';
import { ageOn } from '../../manager/squad.js';
import { asciiName, outText } from '../../cup.js';
import { ICON } from '../../ui/icons.js';
import { avgText, rateInk } from './ratings.js';   // U65
import { bareFrame, section, signedMoney } from './common.js';
import { foreignLine, newsRows, careerRows, clubInks, zoneOf } from './model.js';

const C = UI;
const FORM_ARW = { '-2': '▼▼', '-1': '▼', 0: '-', 1: '▲', 2: '▲▲' };
const COUNTRY = { ENG: 'ENGLAND', ESP: 'SPAIN', ITA: 'ITALY', GER: 'W GERMANY', FRA: 'FRANCE' };

// ---------------------------------------------------------------- SQUAD STATUS
// U61: two tabs — FIRST TEAM (n / 26, sorted by line and level: ROLE starter / sub / youth, this season's
// games and, in the data season, the real league games of 1990–91) and RESERVES (promote; the first team's
// players of 21 and under can be sent down). The selected player's action is the button under the list.
const ROLE_INK = { STARTER: C.W, SUB: C.GR, YOUTH: C.CY };
export function createSquadStatus(ms, api, shell) {
  let memo = null, resMemo = null;
  const st = ms.v2sq || (ms.v2sq = { sort: null, tab: 0, sel: null });
  const LINE = { GK: 0, DF: 1, MF: 2, FW: 3 };
  const byLine = (a, b) => LINE[a.pos] - LINE[b.pos] || b.ovr - a.ovr || (a.id < b.id ? -1 : 1);
  function rows() {
    const cr = api.c(), w = api.world();
    const key = `${cr.year}|${cr.md}|${cr.week}|${w.squadOf(cr.user.club).length}|${w.reservesOf(cr.user.club).length}|${cr.mkt?.tx?.length}|${st.ver | 0}`;
    if (memo && memo.key === key && memo.w === w) return memo.rows;
    const team = api.userTeam(), roles = squadRoles(cr, w);
    const country = w.clubById.get(cr.user.club)?.country, dy = w.data?.leagues?.year ?? 1990;
    const rows = team.players.map((tp) => {
      const p = w.playerById.get(tp.id);
      const fc = p ? foreignClass(p, country, cr.year, dy, w) : null;
      const fit = Math.round(100 * (1 - (tp.cupFat || 0)));
      return { id: tp.id, num: tp.num, name: asciiName(tp.shortAscii || tp.short || tp.name), pos: tp.pos, age: tp.age ?? (p ? ageOn(p.birth, cr.year) : null),
        ovr: p ? p.ovr : 0, form: tp.cupForm | 0, fit, inj: tp.cupInj | 0, sus: !!tp.cupSus, xi: !!tp.starter, fc, nat: p?.nat || tp.nat || '',
        role: roles.get(tp.id) || 'SUB', gp: Math.ceil(cr.min?.[tp.id] || 0), rat: cr.rat?.[tp.id] || null, real: p?.apps ?? null, loan: !!p?.loan };
    }).sort(byLine);
    memo = { key, w, rows };
    return rows;
  }
  function resRows() {
    const cr = api.c(), w = api.world(), list = w.reservesOf(cr.user.club);
    const key = `${cr.year}|${list.map((p) => p.id).join()}`;
    if (resMemo && resMemo.key === key && resMemo.w === w) return resMemo.rows;
    const rows = list.map((p) => ({ id: p.id, name: api.pShort(p), pos: p.pos, age: ageOn(p.birth, cr.year) ?? 18, ovr: p.ovr, pot: potOf(p), nat: p.nat || '', foot: p.foot })).sort(byLine);
    resMemo = { key, w, rows };
    return rows;
  }
  const refresh = () => { memo = null; resMemo = null; st.ver = (st.ver | 0) + 1; };
  function promote(ui, id) {
    const cr = api.c(), w = api.world(), p = w.playerById.get(id), ok = canPromote(cr, w, id), name = api.pShort(p);
    if (!ok.ok) { ui.toast({ kind: 'bad', lines: [reserveText(ok), ...(ok.reason === 'full' ? [{ s: 'SELL, LOAN OR SEND SOMEONE DOWN FIRST', ink: C.GR }] : [])] }); return; }
    ui.modal({
      title: `PROMOTE ${name}?`,
      lines: ['HE JOINS THE FIRST TEAM', { s: 'ON A THREE-YEAR CONTRACT', ink: C.GR }, { s: `FIRST TEAM ${w.squadOf(cr.user.club).length + 1} OF ${MAX_SQUAD}`, ink: C.GR }],
      buttons: [{ label: 'PROMOTE', kind: 'primary', run: () => { const r = api.promote(id); refresh(); st.sel = null; ui.toast({ kind: r.ok ? 'done' : 'bad', lines: [r.ok ? `${name} JOINS THE FIRST TEAM` : reserveText(r)] }); } }, { label: 'CANCEL', cancel: true }], def: 0,
    });
  }
  function down(ui, id) {
    const cr = api.c(), w = api.world(), p = w.playerById.get(id), ok = canSendDown(cr, w, id), name = api.pShort(p);
    if (!ok.ok) { ui.toast({ kind: 'bad', lines: [reserveText(ok)] }); return; }
    ui.modal({
      title: `SEND ${name} DOWN?`, lines: ['HE PLAYS FOR THE RESERVES', { s: 'YOU CAN PROMOTE HIM AT ANY TIME', ink: C.GR }],
      buttons: [{ label: 'SEND DOWN', kind: 'primary', run: () => { const r = api.demote(id); refresh(); st.sel = null; ui.toast({ kind: r.ok ? 'done' : 'bad', lines: [r.ok ? `${name} MOVES TO THE RESERVES` : reserveText(r)] }); } }, { label: 'CANCEL', cancel: true }], def: 0,
    });
  }
  function draw(ui, uctx) {
    ms.v2rt = ui;
    const rect = shell.frame(ui, uctx, 'squad');
    const L = ui.layer, cr = api.c(), w = api.world(), compact = uctx.mode === 'compact';
    const X0 = rect.x0 + 3, X1 = rect.x1 - 4, Y0 = rect.y0 + 3, Y1 = rect.y1 - 3;
    const list = rows(), res = resRows(), over = squadOver(cr, w), resTab = st.tab === 1;
    const inj = list.filter((r) => r.inj > 0).length;
    const tw1 = tabs(ui, 'sq:tab', X0, Y0 - 1, [`FIRST TEAM ${list.length}/${MAX_SQUAD}`, `RESERVES ${res.length}`], resTab ? 1 : 0, (i) => { st.tab = i; st.sel = null; st.sort = null; }, { group: 'tabs',
      tips: [['THE FIRST TEAM', { s: `AT MOST ${MAX_SQUAD} PLAYERS`, ink: C.BR }], ['THE RESERVES', { s: `YOUNG PLAYERS UP TO ${RESERVES.age}: PROMOTE THEM ANY TIME`, ink: C.BR }]] });
    let tx = X0 + tw1 + 8;
    if (over) { T(L, `${over} OVER THE LIMIT`, tx, Y0 + 2, C.R); tx += 6 * 17 + 8; }
    else { T(L, `${inj} OUT`, tx, Y0 + 2, inj ? C.R : C.GR); tx += 74; }
    if (!compact) {
      const fs = foreignState(w, cr.user.club, cr.year), fl = foreignLimits(cr, w, cr.user.club), fline = foreignLine(fs, fl);
      const room = X1 - 108 - tx;
      ui.region('sq:foreign', tx - 2, Y0, Math.min(X1 - 108, tx + 6 * fline.text.length + 2), Y0 + 10, { focus: false,
        tip: [fl.rule === 'bosman' ? 'NON-EU PLAYERS (BOSMAN)' : fl.rule === '3+2' ? 'UEFA 3+2' : 'FOREIGN PLAYERS',
          { s: fl.rule === '3+2' ? `${fl.foreign} FOREIGNERS + ${fl.total - fl.foreign} ASSIMILATED (5 SEASONS HERE)` : fl.rule === 'bosman' ? `UP TO ${fl.foreign} FROM OUTSIDE THE EU` : `UP TO ${fl.total} A SQUAD`, ink: C.BR }] });
      T(L, fit(fline.text, room), tx, Y0 + 2, fline.over ? C.R : C.CY);
      if (api.hasTactics()) button(ui, 'sq:tactic', X1 - 104, Y0 - 1, 'SQUAD + TACTIC', { w: 104, group: 'acts', fire: () => api.tactics(), help: 'LINE-UP AND FORMATION' });
    }
    if (resTab) drawReserves(ui, res, X0, Y0, X1, Y1, inj); else drawFirst(ui, list, X0, Y0, X1, Y1, compact, over);
  }
  function drawFirst(ui, list, X0, Y0, X1, Y1, compact, over) {
    const L = ui.layer, cr = api.c(), w = api.world();
    const fl = foreignLimits(cr, w, cr.user.club), real = cr.year === (w.data?.leagues?.year ?? 1990) && list.some((r) => r.real != null);
    const tail = [
      { key: 'num', label: 'NO', w: 22, align: 'r', sort: 'asc', ink: C.GR },
      { key: 'pos', label: 'POS', w: 28, sort: 'asc', value: (r) => LINE[r.pos] * 100 - r.ovr, ink: (r) => POS_INK[r.pos] ?? C.GR },
      { key: 'age', label: 'AGE', w: 26, align: 'r', sort: 'asc', ink: C.GR, fmt: (r) => (r.age != null ? String(r.age) : '-') },
      { key: 'ovr', label: 'OVR', w: 30, align: 'r', sort: 'desc', fmt: (r) => r100(r.ovr), ink: (r) => (r.ovr >= 8 ? C.Y : C.W) },
      { key: 'role', label: ' ROLE', w: 54, sort: 'asc', fmt: (r) => ` ${r.role}`, value: (r) => ROLE_ORDER.indexOf(r.role), ink: (r) => ROLE_INK[r.role],
        tip: (r) => (r.role === 'STARTER' ? ['REGULAR STARTER'] : r.role === 'YOUTH' ? ['YOUNG PLAYER', { s: r.age <= RESERVES.age ? 'HE CAN GO TO THE RESERVES' : '', ink: C.BR }] : ['SUBSTITUTE']) },
      { key: 'gp', label: 'GP', w: 24, align: 'r', sort: 'desc', ink: (r) => (r.gp ? C.W : C.HI), headTip: ['GAMES PLAYED THIS SEASON'] },
      { key: 'rat', label: 'AVG', w: 30, align: 'r', sort: 'desc', value: (r) => (r.rat?.[0] ? r.rat[1] / r.rat[0] : 0), fmt: (r) => avgText(r.rat), ink: (r) => (r.rat?.[0] ? rateInk(r.rat[1] / r.rat[0] / 10) : C.HI), headTip: ['AVERAGE MATCH RATING THIS SEASON', { s: '1 TO 10 - 6 IS A NORMAL MATCH', ink: C.BR }] },   // U65
      ...(real && !compact ? [{ key: 'real', label: 'REAL', w: 32, align: 'r', sort: 'desc', value: (r) => r.real ?? -1, fmt: (r) => (r.real == null ? '-' : String(r.real)), ink: C.CY,
        headTip: ['REAL LEAGUE GAMES IN 1990-91', { s: '- : NO RECORD', ink: C.BR }] }] : []),
      { key: 'form', label: 'FORM', w: 34, align: 'r', sort: 'desc', fmt: (r) => FORM_ARW[r.form] ?? '-', ink: (r) => (r.form > 0 ? C.GA : r.form < 0 ? C.R : C.GR),
        tip: () => ['FORM', { s: 'FROM HIS LAST MATCHES', ink: C.BR }] },
      { key: 'fit', label: 'FIT', w: compact ? 34 : 66, align: 'r', sort: 'desc', fmt: (r) => `${r.fit}%`, ink: (r) => (r.fit < 70 ? C.R : r.fit < 85 ? C.OR : C.W) },
      { key: 'inj', label: ' STATUS', w: compact ? 42 : 52, sort: 'desc', fmt: (r) => (r.inj ? ` ${outText(r.inj, r.sus)}` : r.loan ? ' LOAN' : r.xi ? ' XI' : ''), ink: (r) => (r.inj ? C.R : r.loan ? C.CY : C.GA),
        tip: (r) => (r.inj ? [r.sus ? 'BANNED (RED CARD)' : 'INJURED', { s: `OUT FOR ${r.inj} MATCH${r.inj > 1 ? 'ES' : ''}`, ink: C.BR }] : r.loan ? ['ON LOAN HERE'] : r.xi ? ['IN THE STARTING XI'] : null) },
      ...(compact ? [] : [{ key: 'fc', label: 'NAT', w: 44, sort: 'asc', fmt: (r) => (r.fc === 'assim' ? 'ASSIM' : r.fc ? (fl.rule === 'bosman' ? 'NON-EU' : 'FRGN') : r.nat), value: (r) => (r.fc ? (r.fc === 'assim' ? 1 : 0) : 2),
        ink: (r) => (r.fc && r.fc !== 'assim' ? C.OR : C.GR), tip: (r) => (r.fc ? [r.fc === 'assim' ? 'ASSIMILATED FOREIGNER' : 'FOREIGN PLAYER', { s: `${r.nat}${r.fc === 'assim' ? ' - 5+ SEASONS IN THE COUNTRY' : ''}`, ink: C.BR }] : null) }]),
    ];
    const rest = tail.reduce((a, c) => a + c.w, 0);
    const name = { key: 'name', label: 'NAME', w: Math.max(70, Math.min(150, X1 - X0 - 16 - rest)), sort: 'asc', ink: (r) => (r.inj ? C.GR : ROLE_INK[r.role]) };
    const COLS = [tail[0], name, ...tail.slice(1)];
    const shown = st.sort ? sortRowsBy(list, COLS, st.sort) : list;
    const iFit = COLS.findIndex((c) => c.key === 'fit'), fitX = X0 + 6 + COLS.slice(0, iFit).reduce((a, c) => a + c.w, 0);
    const rowH = shown.length * 10 <= Y1 - Y0 - 46 ? 10 : 9;
    const sel = shown.findIndex((r) => r.id === st.sel);
    const res = table(ui, 'sq:list', [X0, Y0 + 13, X1, Y1 - 17], {
      columns: COLS, rows: shown, rowH, sort: st.sort, onSort: (k, d) => { st.sort = { key: k, dir: d }; },
      rowKey: (r) => r.id, selected: sel, onSelect: (r) => { st.sel = r.id; }, onFire: (r) => api.openPlayerPanel(r.id),
      rowCtx: (r) => [{ label: 'CAREER CURVE...', run: () => api.openCareer(r.id) }, { label: 'CONTRACT...', run: () => api.openPlayerPanel(r.id) }, { label: 'SEND TO THE RESERVES...', disabled: !canSendDown(api.c(), api.world(), r.id).ok, run: () => down(ui, r.id) }],
      rowHelp: (r) => `${r.num}. ${r.name} - ${r.pos} - ${r.role}${r.real != null && real ? ` - ${r.real} REAL GAMES` : ''}${r.inj ? ` - ${r.sus ? 'BANNED' : 'INJURED'} ${r.inj}` : ''}`,
    });
    // fitness bars beside the % (inside the FIT column; the full layout only)
    if (!compact) for (let k = 0; k < res.count; k++) {
      const r = shown[res.first + k], y = Y0 + 13 + 15 + k * rowH;
      meter(L, fitX + 4, y + 1, 26, r.fit / 100, r.fit < 70 ? C.R : r.fit < 85 ? C.OR : C.GA, 4);
    }
    const s = shown[sel];
    let bx = X1;
    if (s) {
      const ok = canSendDown(cr, w, s.id);
      if (s.age <= RESERVES.age) { bx -= 90; button(ui, 'sq:down', bx, Y1 - 14, 'TO RESERVES', { w: 90, group: 'acts', disabled: !ok.ok, fire: () => down(ui, s.id), tip: ok.ok ? ['SEND HIM TO THE RESERVES'] : [reserveText(ok)] }); bx -= 4; }
      bx -= 66; button(ui, 'sq:con', bx, Y1 - 14, 'CONTRACT', { w: 66, group: 'acts', fire: () => api.openPlayerPanel(s.id), help: `${s.name}: RENEW, LIST, LOAN OR RELEASE` });
      bx -= 54; button(ui, 'sq:cv', bx, Y1 - 14, 'CAREER', { w: 50, group: 'acts', fire: () => api.openCareer(s.id), help: `${s.name}: HIS CAREER CURVE AND HIS SEASONS` });   // U65
    }
    const txt = over ? `${over} PLAYER${over > 1 ? 'S' : ''} TOO MANY: SELL, LOAN, RELEASE OR SEND DOWN` : list.length >= MAX_SQUAD ? 'THE FIRST TEAM IS FULL: MAKE ROOM BEFORE YOU SIGN' : `ROOM FOR ${MAX_SQUAD - list.length} MORE - WHITE: STARTERS, BLUE: YOUTH`;
    T(L, fit(txt, bx - X0 - 6), X0, Y1 - 10, over ? C.R : list.length >= MAX_SQUAD ? C.OR : C.GR);
  }
  function drawReserves(ui, list, X0, Y0, X1, Y1, inj) {
    const L = ui.layer, cr = api.c(), w = api.world();
    const cols = [
      { key: 'name', label: 'NAME', w: Math.max(100, Math.min(170, X1 - X0 - 16 - 196)), sort: 'asc' },
      { key: 'pos', label: 'POS', w: 30, sort: 'asc', value: (r) => LINE[r.pos] * 100 - r.ovr, ink: (r) => POS_INK[r.pos] ?? C.GR },
      { key: 'age', label: 'AGE', w: 32, align: 'r', sort: 'asc', ink: C.GR },
      { key: 'ovr', label: 'OVR', w: 36, align: 'r', sort: 'desc', fmt: (r) => r100(r.ovr) },
      { key: 'pot', label: 'POT', w: 32, align: 'r', sort: 'desc', ink: (r) => (r.pot >= 8 ? C.Y : C.W), headTip: ['HOW GOOD HE CAN BECOME'] },
      { key: 'nat', label: ' NAT', w: 36, fmt: (r) => ` ${r.nat}`, ink: C.GR },
    ];
    const shown = st.sort && cols.some((c) => c.key === st.sort.key) ? sortRowsBy(list, cols, st.sort) : list;
    let sel = shown.findIndex((r) => r.id === st.sel);
    if (sel < 0 && shown.length) { sel = 0; st.sel = shown[0].id; }
    table(ui, 'sq:res', [X0, Y0 + 13, X1, Y1 - 17], {
      columns: cols, rows: shown, rowH: 10, sort: st.sort, onSort: (k, d) => { st.sort = { key: k, dir: d }; }, empty: 'NOBODY IN THE RESERVES',
      rowKey: (r) => r.id, selected: sel, onSelect: (r) => { st.sel = r.id; }, onFire: (r) => promote(ui, r.id),
      rowCtx: (r) => [{ label: 'CAREER CURVE...', run: () => api.openCareer(r.id) }, { label: 'PROMOTE...', run: () => promote(ui, r.id) }],
      rowHelp: (r) => `${r.name} - ${r.pos} - AGE ${r.age} - AGAIN: PROMOTE HIM`,
    });
    const s = shown[sel];
    if (s) { const ok = canPromote(cr, w, s.id); button(ui, 'sq:cv', X1 - 128, Y1 - 14, 'CAREER', { w: 54, group: 'acts', fire: () => api.openCareer(s.id), help: `${s.name}: HIS CAREER CURVE` }); button(ui, 'sq:up', X1 - 70, Y1 - 14, 'PROMOTE', { w: 70, kind: 'primary', group: 'acts', disabled: !ok.ok, fire: () => promote(ui, s.id), tip: ok.ok ? [`${s.name} INTO THE FIRST TEAM`] : [reserveText(ok)] }); }
    T(L, fit(inj ? `${inj} INJURED IN THE FIRST TEAM - PROMOTE COVER IF YOU NEED IT` : `UP TO ${RESERVES.age} YEARS - THEY COST NO WAGES UNTIL PROMOTED`, X1 - X0 - 136), X0, Y1 - 10, inj ? C.OR : C.GR);
  }
  return { id: 'squad', draw, state: st, rows, resRows, promote, down, event: (ev) => ev.type !== 'back' };
}
function sortRowsBy(rows, cols, sort) {
  const col = cols.find((c) => c.key === sort.key), val = col?.value || ((r) => r[sort.key]);
  return rows.map((r, i) => [r, i]).sort((A, B) => { const a = val(A[0]), b = val(B[0]); const d = typeof a === 'number' && typeof b === 'number' ? a - b : String(a ?? '').localeCompare(String(b ?? '')); return d ? d * (sort.dir < 0 ? -1 : 1) : A[1] - B[1]; }).map((p) => p[0]);
}

// ---------------------------------------------------------------- NEWS
export function createNews(ms, api, shell) {
  function draw(ui, uctx) {
    ms.v2rt = ui;
    const sacked = api.isSacked();
    const rect = sacked ? bareFrame(ui, uctx, 'NEWS', { right: api.c().season }) : shell.frame(ui, uctx, 'news');
    const L = ui.layer, cr = api.c(), w = api.world();
    const X0 = rect.x0 + 3, X1 = rect.x1 - 4, Y0 = rect.y0 + 3, Y1 = rect.y1 - 3;
    const rows = newsRows(cr).map((r) => ({ ...r, rule: /^(NEW RULE|BOSMAN)|: (3 |KEEP)/.test(r.t) }));
    T(L, fit(`${clubName(w, cr.user.club)} - ${cr.season}`, X1 - X0 - 80), X0, Y0 + 2, C.CY);
    TR(L, `${rows.length} ITEMS`, X1, Y0 + 2, C.GR);
    const tw0 = X1 - X0 - 12 - 40;
    table(ui, 'nw:list', [X0, Y0 + 13, X1, Y1], {
      columns: [
        { key: 'md', label: 'MD', w: 40, fmt: (r) => (r.md ? `MD${r.md}` : 'PRE'), ink: C.GR },
        { key: 't', label: 'NEWS', w: tw0, ink: (r) => (r.rule ? C.Y : r.i < 3 ? C.W : C.GR) },
      ],
      rows, rowKey: (r) => r.i, selectOnFocus: false, empty: 'NO NEWS YET',
      rowTip: (r) => (r.t.length * 6 > tw0 - 6 ? [r.t] : null), rowHelp: (r) => r.t,
    });
  }
  return { id: 'news', draw, event: (ev) => ev.type !== 'back' };
}

// ---------------------------------------------------------------- PRE-SEASON REPORT
export function createReport(ms, api, shell) {
  function list(ui, id, x0, y0, x1, y1, title, rows, cols, empty) {
    pane(ui.layer, x0, y0, x1, y0 + 11, { title, drop: false });
    table(ui, id, [x0, y0 + 11, x1, y1], { columns: cols, rows, rowKey: (r) => r.id, selectOnFocus: false, empty, zebra: true });
  }
  function draw(ui, uctx) {
    ms.v2rt = ui;
    const rect = shell.frame(ui, uctx, 'hub');
    const L = ui.layer, cr = api.c(), w = api.world(), r = cr.report, compact = uctx.mode === 'compact';
    const X0 = rect.x0 + 3, X1 = rect.x1 - 4, Y0 = rect.y0 + 3, Y1 = rect.y1 - 3;
    if (!r) { TC(L, 'NO REPORT', (X0 + X1) >> 1, Y0 + 30, C.GR); button(ui, 'rp:continue', X1 - 80, Y1 - 15, 'CONTINUE', { w: 80, kind: 'primary', fire: () => api.hub() }); return; }
    const P = (id) => w.playerById.get(id);
    T(L, `PRE-SEASON REPORT - ${cr.season}`, X0, Y0 + 2, C.W);
    TR(L, fit(`RENEWED ${r.renewed.length} - SQUAD NOW ${w.squadOf(cr.user.club).length}/${MAX_SQUAD}`, X1 - X0 - 200), X1, Y0 + 2, squadOver(cr, w) ? C.R : C.GR);
    let y = Y0 + 13;
    // new rules (U21: c.report.rules) and this season's rules
    const rules = r.rules || [];
    const sr = seasonRules(cr, w);
    const rh = 15 + Math.max(1, rules.length) * 9 + 10;
    pane(L, X0, y, X1, y + rh, { title: rules.length ? `NEW RULES THIS SEASON (${rules.length})` : 'RULES THIS SEASON', band: rules.length ? C.Y : C.HI, titleInk: rules.length ? C.K : C.W });
    let yy = y + 15;
    if (!rules.length) { T(L, 'NO NEW RULES THIS SEASON', X0 + 6, yy, C.GR); yy += 9; }
    for (const t of rules) { T(L, fit(t, X1 - X0 - 12), X0 + 6, yy, C.Y); yy += 9; }
    T(L, fit(`${sr.winPoints} PTS A WIN - ${sr.maxSubs} SUBSTITUTES - ${sr.foreignRule === '3+2' ? 'UEFA 3+2' : sr.foreignRule === 'bosman' ? 'BOSMAN: EU PLAYERS FREE' : 'FOREIGN LIMIT'}${sr.backPass ? ' - NO BACK PASS TO THE KEEPER' : ''}`, X1 - X0 - 12), X0 + 6, yy + 1, C.GR);
    y += rh + 5;
    const leftWord = (id) => { const p = P(id); return p?.club ? `TO ${cr.codes[p.club] || '?'}` : p?.retained ? 'RETAINED' : 'FREE'; };
    const leaving = [...r.retired.map((id) => ({ id, name: api.pShort(P(id)), how: 'RETIRED' })), ...[...r.left, ...(r.resLeft || [])].map((id) => ({ id, name: api.pShort(P(id)), how: leftWord(id) }))];
    const youth = [...(r.promoted || []), ...r.youth, ...(r.intake || [])].map((id) => { const p = P(id); return { id, name: api.pShort(p), pos: p?.pos || '', age: ageOn(p?.birth, cr.year) ?? '-', ovr: p?.ovr ?? 0, to: p?.res ? 'RES' : 'TEAM' }; });
    const dl = (arr) => arr.map((e) => ({ id: e.id, name: api.pShort(P(e.id)), d: e.d }));
    const midY = y + (((Y1 - 18 - y) / 2) | 0), midX = (X0 + X1) >> 1;
    const by1 = Y1 - 18;
    const nmW = (x0, x1, rest) => Math.max(60, x1 - x0 - 22 - rest);
    list(ui, 'rp:leave', X0, y, midX - 3, midY - 3, `LEAVING (${leaving.length})`, leaving, [
      { key: 'name', label: 'PLAYER', w: nmW(X0, midX, 70) }, { key: 'how', label: '', w: 66, align: 'r', ink: (e) => (e.how === 'FREE' ? C.R : e.how === 'RETIRED' ? C.GR : C.Y) }], 'NOBODY');
    list(ui, 'rp:youth', midX + 3, y, X1, midY - 3, `YOUTH ARRIVALS (${youth.length})`, youth, [
      { key: 'name', label: 'PLAYER', w: nmW(midX, X1, 126) }, { key: 'pos', label: 'POS', w: 28, ink: (e) => POS_INK[e.pos] ?? C.GR }, { key: 'age', label: 'AGE', w: 30, align: 'r', ink: C.GR },
      { key: 'ovr', label: 'OVR', w: 34, align: 'r', fmt: (e) => r100(e.ovr), ink: C.Y }, { key: 'to', label: ' TO', w: 32, fmt: (e) => ` ${e.to}`, ink: (e) => (e.to === 'RES' ? C.CY : C.W) }], 'NONE NEEDED');
    const dcols = (x0, x1, ink) => [{ key: 'name', label: 'PLAYER', w: nmW(x0, x1, 46) }, { key: 'd', label: '', w: 44, align: 'r', fmt: (e) => `${e.d > 0 ? '+' : ''}${r100(e.d)}`, ink }];
    list(ui, 'rp:up', X0, midY + 2, midX - 3, by1 - 3, 'BIGGEST RISERS', dl(r.risers), dcols(X0, midX, C.GA), 'NONE');
    list(ui, 'rp:down', midX + 3, midY + 2, X1, by1 - 3, 'BIGGEST FALLERS', dl(r.fallers), dcols(midX, X1, C.R), 'NONE');
    button(ui, 'rp:continue', X1 - 80, Y1 - 15, 'CONTINUE', { w: 80, kind: 'primary', group: 'acts', fire: () => api.hub(), help: 'TO THE HUB' });
    if (!compact) T(L, 'SEASON BUDGETS AND THE BOARD TARGET ARE IN THE INBOX', X0, Y1 - 12, C.GR);
    if (!/^(rp|nav):/.test(ui.focusId || '')) ui.focus('rp:continue');
    void fillRect;
  }
  return { id: 'report', draw, event: (ev) => ev.type !== 'back' };
}

// ---------------------------------------------------------------- SEASON SUMMARY (mgrend)
export function createEnd(ms, api, shell) {
  const st = {};
  function draw(ui, uctx) {
    ms.v2rt = ui;
    const sacked = api.isSacked();
    const cr = api.c(), w = api.world(), s = cr.summary;
    const rect = sacked ? bareFrame(ui, uctx, `SEASON ${cr.season} OVER`, { colours: clubInks(w, cr.user.club) }) : shell.frame(ui, uctx, 'hub');
    const L = ui.layer, compact = uctx.mode === 'compact';
    const X0 = rect.x0 + 3, X1 = rect.x1 - 4, Y0 = rect.y0 + 3, Y1 = rect.y1 - 3;
    if (!s) { TC(L, 'THE SEASON IS NOT OVER', (X0 + X1) >> 1, Y0 + 30, C.GR); button(ui, 'en:hub', X1 - 60, Y1 - 15, 'HUB', { w: 60, fire: () => api.hub() }); return; }
    const me = s.user, ld = w.leagueById.get(cr.user.league);
    const verdict = me.champion ? 'CHAMPIONS!' : me.promoted ? 'PROMOTED!' : me.relegated ? 'RELEGATED' : '';
    const ph = compact ? 66 : 78;
    pane(L, X0, Y0, X1, Y0 + ph, { title: `SEASON ${cr.season} - ${clubName(w, cr.user.club)}`, right: verdict || null, rightInk: me.relegated ? C.R : C.Y });
    const cx = (X0 + X1) >> 1;
    let y = Y0 + 16;
    TC(L, `${ordinal(me.pos)} - ${me.pts} PTS (${me.row.w}-${me.row.d}-${me.row.l})`, cx, y, C.Y, compact ? undefined : { scale: 2 }); y += compact ? 11 : 18;
    TC(L, fit(`TARGET: ${goalText(me.goal, ld)} - ${me.goalMet ? 'MET' : 'MISSED'}`, X1 - X0 - 12), cx, y, me.goalMet ? C.W : C.R); y += 10;
    if (me.verdict) { const bad = me.verdict === 'sacked' || me.verdict === 'disappointed'; TC(L, fit(`${VERDICT_TEXT[me.verdict]} - CONFIDENCE ${Math.round(me.conf ?? cr.board?.conf ?? 0)}%`, X1 - X0 - 12), cx, y, bad ? C.R : C.Y); y += 10; }
    const money = s.fin ? `NET ${signedMoney(s.fin.net)} - BALANCE ${fmtMoney(s.fin.bal)}` : '';
    const top = me.top ? `TOP SCORER ${me.top.name} ${me.top.goals}` : '';
    TC(L, fit([money, top].filter(Boolean).join(' - '), X1 - X0 - 12), cx, y, s.fin && s.fin.net < 0 ? C.R : C.GR);
    // the five nations
    const names = (ids) => ids.map((id) => cr.codes[id]).join(' ');
    const rows = [];
    for (const cc of ['ENG', 'ESP', 'ITA', 'GER', 'FRA']) {
      const l1 = s.leagues.find((x) => x.country === cc && x.tier === 1), l2 = s.leagues.find((x) => x.country === cc && x.tier === 2);
      if (!l1) continue;
      rows.push({ id: cc, cc, country: COUNTRY[cc] || cc, champ: clubName(w, l1.champion), down: names(l1.down), up: names(l2?.up || []), top: l1.top ? `${l1.top.name} ${l1.top.goals}` : '-', mine: cc === ld.country });
    }
    const avail = X1 - X0 - 12 - 70;
    const rh = compact ? 9 : 12, ty0 = Y0 + ph + 5, ty1 = Math.min(Y1 - 20, ty0 + 17 + rows.length * rh);
    table(ui, 'en:list', [X0, ty0, X1, ty1], {
      columns: [
        { key: 'country', label: 'COUNTRY', w: 70, ink: (r) => (r.mine ? C.Y : C.W) },
        { key: 'champ', label: 'CHAMPIONS', w: Math.round(avail * 0.24), ink: C.Y },
        { key: 'down', label: 'DOWN', w: Math.round(avail * 0.25), ink: C.R },
        { key: 'up', label: 'UP', w: Math.round(avail * 0.25), ink: C.GA },
        { key: 'top', label: 'TOP SCORER', w: avail - Math.round(avail * 0.24) - 2 * Math.round(avail * 0.25), ink: C.GR },
      ],
      rows, rowKey: (r) => r.id, selectOnFocus: false, rowH: rh,
      rowHelp: (r) => `${r.country}: CHAMPIONS ${r.champ} - DOWN ${r.down || '-'} - UP ${r.up || '-'}`,
      rowTip: (r) => [r.country, { s: `CHAMPIONS ${r.champ}`, ink: C.BR }, { s: `RELEGATED ${r.down || '-'}`, ink: C.BR }, { s: `PROMOTED ${r.up || '-'}`, ink: C.BR }, { s: `TOP SCORER ${r.top}`, ink: C.BR }],
    });
    // your league's final table + your scorers
    if (ty1 + 60 < Y1 - 20) {
      const fy0 = ty1 + 5, fy1 = Y1 - 20, mid = X0 + Math.round((X1 - X0) * 0.6);
      const t = leagueTable(cr, w, cr.user.league);
      const lrows = t.map((r, i) => ({ ...r, n: i + 1, zone: zoneOf(i, t.length, ld) }));
      const me2 = t.findIndex((r) => r.club === cr.user.club);
      const res = table(ui, 'en:table', [X0, fy0, mid - 3, fy1], {
        columns: [
          { key: 'n', label: '#', w: 22, align: 'r', ink: (r) => (r.zone === 'down' ? C.R : r.zone ? C.Y : C.GR) },
          { key: 'name', label: `FINAL TABLE - ${ld.country} DIV ${ld.tier}`, w: Math.max(80, mid - X0 - 12 - 22 - 3 * 30 - 10), ink: (r) => (r.club === cr.user.club ? C.Y : C.W) },
          { key: 'w', label: 'W', w: 30, align: 'r', ink: C.GR }, { key: 'gd', label: 'GD', w: 30, align: 'r', fmt: (r) => (r.gd > 0 ? `+${r.gd}` : String(r.gd)), ink: C.GR },
          { key: 'pts', label: 'PTS', w: 30, align: 'r', ink: (r) => (r.club === cr.user.club ? C.Y : C.W) },
        ],
        rows: lrows, rowKey: (r) => r.club, selected: me2, selectOnFocus: false, onSelect: () => {}, onFire: () => {},
      });
      if (st.endFor !== cr.season) { st.endFor = cr.season; const sc = ui.scrollState('en:table:scroll'); if (sc && me2 >= 0) { sc.top = Math.min(sc.max, Math.max(0, me2 - ((Math.max(1, res.count) - 1) >> 1)) * 9); ui.dirty = true; } }
      const mine = topScorers(cr, w, cr.user.league, 200).filter((x) => x.club === cr.user.club).map((x, i) => ({ ...x, n: i + 1 }));
      table(ui, 'en:sc', [mid + 3, fy0, X1, fy1], {
        columns: [{ key: 'name', label: 'YOUR SCORERS', w: Math.max(60, X1 - mid - 12 - 40 - 10) }, { key: 'goals', label: 'GOALS', w: 40, align: 'r', ink: C.Y }],
        rows: mine, rowKey: (r) => r.n, selectOnFocus: false, empty: 'NO GOALS',
      });
    }
    let bx = X1;
    if (sacked) button(ui, 'en:continue', bx - 80, Y1 - 15, 'CONTINUE', { w: 80, kind: 'primary', group: 'acts', fire: () => api.hub() });
    else {
      bx -= 60; button(ui, 'en:hub', bx, Y1 - 15, 'HUB', { w: 60, group: 'acts', fire: () => api.hub(), help: 'BACK TO THE HUB' });
      if (cr.awards?.y === cr.year) { bx -= 66; button(ui, 'en:aw', bx + 2, Y1 - 15, 'AWARDS', { w: 60, group: 'acts', fire: () => api.openHistory(4), help: 'THE BEST OF THE SEASON' }); }   // U80
      const nj = jobOffers(cr, w).length;
      if (nj) { bx -= 96; button(ui, 'en:jobs', bx + 2, Y1 - 15, `JOB OFFERS ${nj}`, { w: 90, group: 'acts', fire: () => api.openJobs(), help: 'OTHER CLUBS WANT YOU' }); }   // U64
      bx -= 106; button(ui, 'en:next', bx, Y1 - 15, 'NEXT SEASON', { w: 100, kind: 'primary', group: 'acts', fire: () => api.nextSeason(), help: 'PROMOTIONS, NEW CONTRACTS, A NEW BUDGET' });
    }
    if (!/^(en|nav):/.test(ui.focusId || '')) ui.focus(sacked ? 'en:continue' : 'en:next');
  }
  return { id: 'end', draw, event: (ev) => ev.type !== 'back' };
}

// ---------------------------------------------------------------- SACKED
export function createSacked(ms, api) {
  function draw(ui, uctx) {
    ms.v2rt = ui;
    const cr = api.c(), w = api.world(), b = cr.board, sk = b?.sacked;
    const rect = bareFrame(ui, uctx, 'MANAGER', { right: 'YOU LOST YOUR JOB', rightInk: C.R, ic: ICON.warn });
    const L = ui.layer, compact = uctx.mode === 'compact';
    const X0 = rect.x0 + 6, X1 = rect.x1 - 6, Y0 = rect.y0 + 4, Y1 = rect.y1 - 4;
    const cx = (X0 + X1) >> 1;
    if (!sk) return;
    const pw = Math.min(X1 - X0, 420), px0 = cx - (pw >> 1);
    pane(L, px0 - 10, Y0 - 2, px0 + pw + 10, Y1 + 2, {});   // a backdrop: the demo match runs behind
    let y = Y0 + 2;
    TC(L, 'SACKED', cx, y, C.R, { scale: compact ? 2 : 3 }); y += compact ? 18 : 26;
    TC(L, fit(`${clubName(w, cr.user.club)} - ${sk.season}`, X1 - X0), cx, y, C.Y); y += 11;
    TC(L, fit(sk.reason === 'money' ? 'THE CLUB IS BANKRUPT' : sk.reason === 'results' ? `AFTER MATCHDAY ${sk.md} THE BOARD HAS LOST PATIENCE` : 'THE SEASON FELL FAR SHORT OF THE TARGET', X1 - X0), cx, y, C.W); y += 10;
    TC(L, fit(`TARGET: ${goalText(b.goal, w.leagueById.get(cr.user.league))} - CONFIDENCE ${Math.round(b.conf)}%`, X1 - X0), cx, y, C.GR); y += 13;
    const rows = careerRows(cr).map((h, i) => ({ i, ...h, lg: asciiName(w.leagueById.get(h.league)?.name || h.league) }));
    table(ui, 'sk:list', [px0, y, px0 + pw, Y1 - 32], {
      columns: [
        { key: 'season', label: 'SEASON', w: 56, ink: (r) => (r.verdict === 'sacked' ? C.R : C.W) },
        { key: 'lg', label: 'LEAGUE', w: pw - 56 - 40 - 34 - 90 - 12, ink: C.GR },
        { key: 'pos', label: 'POS', w: 40, align: 'r', fmt: (r) => (r.pos ? ordinal(r.pos) : '-') },
        { key: 'pts', label: 'PTS', w: 34, align: 'r', ink: C.GR, fmt: (r) => (r.pts != null ? String(r.pts) : '-') },
        { key: 'verdict', label: 'VERDICT', w: 90, fmt: (r) => String(r.verdict || '').toUpperCase(), ink: (r) => (r.verdict === 'sacked' || r.verdict === 'disappointed' ? C.R : C.GR) },
      ],
      rows, rowKey: (r) => r.i, selectOnFocus: false, empty: 'NO SEASONS',
    });
    TC(L, fit(`MATCHES IN CHARGE ${b.games | 0} - BALANCE LEFT ${fmtMoney(cr.fin?.bal ?? 0)}`, X1 - X0), cx, Y1 - 29, C.W);
    const bw = 104, nj = jobOffers(cr, w).length;
    if (nj) button(ui, 'sk:jobs', cx - bw - 4 - bw - 8, Y1 - 15, `JOB OFFERS ${nj}`, { w: bw, kind: 'primary', group: 'acts', fire: () => api.openJobs(), help: 'OTHER CLUBS GIVE YOU A CHANCE' });   // U64
    button(ui, 'sk:new', cx - bw - 4, Y1 - 15, 'NEW CAREER', { w: bw, kind: nj ? 'normal' : 'primary', group: 'acts', fire: () => api.newCareer(), help: 'START AGAIN AT ANOTHER CLUB' });
    button(ui, 'sk:menu', cx + 4, Y1 - 15, 'MAIN MENU', { w: bw, group: 'acts', fire: () => api.mainMenu(), help: 'BACK TO THE TITLE SCREEN' });
    if (!/^sk:/.test(ui.focusId || '')) ui.focus(nj ? 'sk:jobs' : 'sk:new');
    void section; void fillRect;
  }
  return { id: 'sacked', draw, event: (ev) => ev.type !== 'back' };
}

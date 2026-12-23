// mgr-ui/history.js — U77: HISTORY. Tabs: RECORDS (of the club, the rivals, your balance), ALL-TIME (scorers and
// appearances), MATCHES (the ones to remember), NATIONS (your national team, the summer tournament, past ones).

import { UI } from '../../ui/palette.js';
import { T, TR, TC, tw, fit, pane, fillRect, badge } from '../../ui/kit.js';
import { button, tabs, table } from '../../ui/widgets.js';
import { kv } from './common.js';
import { clubInks } from './model.js';
import { r100 } from '../../r100.js';
import { clubName, ordinal } from '../../manager/season.js';
import { fmtMoney } from '../../manager/finance.js';
import { allTime } from '../../manager/history.js';
import { rivalsOf, derbyOf } from '../../manager/rivals.js';
import { NATIONS, GOALS, cupTitle, natRound, natTable, natWinner, natPool, natSquad, natCall, answerOffer, howFar, calledUp } from '../../manager/nations.js';
import { condLabel } from '../../conditions.js';

const C = UI, TABS = ['RECORDS', 'ALL-TIME', 'MATCHES', 'NATIONS', 'AWARDS'], FAR = ['GROUP STAGE', 'QUARTER-FINALS', 'SEMI-FINALS', 'FINAL', 'CHAMPIONS'];
const nat = (k) => NATIONS[k][0].toUpperCase();
const season = (y) => `${y}-${String((y + 1) % 100).padStart(2, '0')}`;

/** U77: the national team's offer (hub and NATIONS). */
export function offerModal(ui, api) {
  const c = api.c(), o = c.nat?.offer; if (!o) return;
  ui.modal({ title: 'A NATIONAL TEAM CALLS', lines: [`${nat(o.code)} WANT YOU AS THEIR COACH`, `FOR THE ${cupTitle((c.year + 1) % 4 === 2 ? 'world' : 'euro')} IN THE SUMMER`, { s: 'YOU KEEP YOUR CLUB. NO ANSWER = NO', ink: C.GR }], def: 0,
    buttons: [{ label: 'ACCEPT', kind: 'primary', run: () => { answerOffer(c, true); api.save(); } }, { label: 'NO THANKS', cancel: true, run: () => { answerOffer(c, false); api.save(); } }] });
}

export function createHistory(ms, api, shell) {
  const st = { tab: 0, squad: false, pick: 0 };

  function records(L, c, w, X0, Y0, X1, Y1) {
    const h = c.hist, R = h.rec, nm = (id) => fit(clubName(w, id), 92), mid = X0 + Math.round((X1 - X0) * 0.56);
    pane(L, X0, Y0, mid - 3, Y1, { title: `${clubName(w, c.user.club)}: RECORDS` });
    const m = (x) => (x ? `${x[0]}-${x[1]} ${x[4] ? 'V' : 'AT'} ${nm(x[2])}, ${season(x[3])}` : '-');
    const rows = [['BIGGEST WIN', m(R.win)], ['WORST DEFEAT', m(R.loss)], ['CROWD', R.at ? `${R.at[0].toLocaleString('en-US')} V ${nm(R.at[1])}, ${season(R.at[2])}` : '-'],
      ['UNBEATEN', `${R.run?.[0] ?? 0} MATCHES (NOW ${R.run?.[1] ?? 0})`], ['WINS IN A ROW', `${R.w?.[0] ?? 0} (NOW ${R.w?.[1] ?? 0})`], ['GOALS, SEASON', R.season ? `${R.season[1]} ${R.season[0]}, ${season(R.season[2])}` : '-'],
      ['BEST PLACE', R.pos ? `${ordinal(R.pos[0])}, ${season(R.pos[1])}` : '-'], ['SIGNING', R.in ? `${R.in[0]} ${fmtMoney(R.in[1])}, ${season(R.in[2])}` : '-'], ['SALE', R.out ? `${R.out[0]} ${fmtMoney(R.out[1])}, ${season(R.out[2])}` : '-']];
    const step = Math.min(13, ((Y1 - Y0 - 18) / rows.length) | 0);
    rows.forEach(([k, v], i) => kv(L, X0 + 6, Y0 + 17 + i * step, k, v, { kw: 86, w: mid - X0 - 14, ink: v === '-' ? C.GR : C.W }));
    const hh = Math.max(56, Math.min(74, ((Y1 - Y0) * 0.36) | 0)), y2 = Y1 - hh;
    pane(L, mid + 3, Y0, X1, y2 - 5, { title: 'THE RIVALS', right: 'W  D  L' });
    const list = [...new Set([...rivalsOf(c.user.club), ...Object.keys(h.d)])];
    if (!list.length) T(L, 'NO NEIGHBOURS, NO DERBIES', mid + 9, Y0 + 17, C.GR);
    list.forEach((id, i) => {
      const y = Y0 + 17 + i * 21; if (y + 18 > y2 - 5) return;
      const d = h.d[id] || [0, 0, 0];
      T(L, fit(clubName(w, id), X1 - mid - 74), mid + 9, y, C.W); T(L, fit(derbyOf(c.user.club, id) || '', X1 - mid - 74), mid + 9, y + 9, C.GR);
      TR(L, String(d[0]), X1 - 42, y, C.GA); TR(L, String(d[1]), X1 - 24, y, C.GR); TR(L, String(d[2]), X1 - 6, y, C.R);
    });
    pane(L, mid + 3, y2, X1, Y1, { title: 'YOU AS A MANAGER' });
    const [p, a, b, d] = h.mg, tw0 = X1 - mid - 14;
    kv(L, mid + 9, y2 + 16, 'MATCHES', p, { kw: 60, w: tw0 }); kv(L, mid + 9, y2 + 26, 'BALANCE', `${a} W  ${b} D  ${d} L`, { kw: 60, w: tw0 });
    kv(L, mid + 9, y2 + 36, 'WINS', p ? `${Math.round(100 * a / p)}%` : '-', { kw: 60, w: tw0, ink: C.Y }); kv(L, mid + 9, y2 + 46, 'TROPHIES', (c.cups?.honours || []).length, { kw: 60, w: tw0, ink: C.Y });
  }

  function lists(ui, c, X0, Y0, X1, Y1) {
    const mid = (X0 + X1) >> 1, W = mid - X0 - 3;
    const one = (id, x0, by, label) => table(ui, id, [x0, Y0, x0 + W, Y1], {
      columns: [{ key: 'n', label: '#', w: 18, align: 'r', ink: C.GR }, { key: 'name', label, w: W - 18 - 34 - 62 - 22, ink: (r) => (r.id ? C.Y : C.W) }, { key: by, label: by === 'goals' ? 'GOALS' : 'GAMES', w: 38, align: 'r', ink: C.CY },
        { key: 'y', label: 'YEARS', w: 60, align: 'r', fmt: (r) => `${r.y0}-${r.y1 ?? ''}`, ink: C.GR }],
      rows: allTime(c, by, 30).map((r, i) => ({ ...r, n: i + 1 })), rowKey: (r) => r.n, selectOnFocus: false,
      rowHelp: (r) => `${r.name}: ${r.games} MATCHES, ${r.goals} GOALS${r.id ? ', STILL HERE' : ''}`,
    });
    one('hi:g', X0, 'goals', 'ALL-TIME SCORERS'); one('hi:m', X1 - W, 'games', 'MOST MATCHES');
  }

  function matches(ui, c, X0, Y0, X1, Y1) {
    table(ui, 'hi:mem', [X0, Y0, X1, Y1], {
      columns: [{ key: 'y', label: 'SEASON', w: 56, fmt: (r) => season(r.y), ink: C.CY }, { key: 'md', label: 'MD', w: 28, align: 'r', fmt: (r) => r.md || 'PRE', ink: C.GR }, { key: 't', label: '  TO REMEMBER', w: X1 - X0 - 110, fmt: (r) => `  ${r.t}` }],
      rows: c.hist.mem.map(([y, md, t], i) => ({ y, md, t, i })), rowKey: (r) => r.i, selectOnFocus: false, empty: 'NOTHING TO REMEMBER YET: GO AND MAKE HISTORY',
    });
  }

  // ---- national teams
  function group(L, cup, i, x0, y0, x1, y1, me) {
    pane(L, x0, y0, x1, y1, { title: `GROUP ${'ABCD'[i]}`, right: 'P  GD PTS' });
    natTable(cup, i).forEach((t, k) => { const y = y0 + 14 + k * 10, ink = t.id === me ? C.Y : k < 2 ? C.W : C.GR, gd = t.gf - t.ga; if (y + 8 > y1) return; T(L, fit(nat(t.id), x1 - x0 - 66), x0 + 5, y, ink); TR(L, String(t.p), x1 - 46, y, C.GR); TR(L, gd > 0 ? `+${gd}` : String(gd), x1 - 25, y, C.GR); TR(L, String(t.pts), x1 - 5, y, ink); });
  }
  const line = (t) => (t.r ? `${t.r.s[0]}-${t.r.s[1]}${t.r.p ? ` P${t.r.p[0]}-${t.r.p[1]}` : ''}` : '-');
  function tournament(ui, c, w, X0, Y0, X1, Y1) {
    const L = ui.layer, n = c.nat, cup = n.cup, f = api.natFixture(), me = cup.goal != null ? (n.team || n.log[0]?.me) : null, mid = X0 + Math.round((X1 - X0) * 0.58), gn = cup.groups.length, gw = ((mid - X0 - 7) / 2) | 0;
    const gh = 56; cup.groups.forEach((_, i) => { const x = X0 + (i % 2) * (gw + 4), y = Y0 + ((i / 2) | 0) * (gh + 3); group(L, cup, i, x, y, x + gw, y + gh, me); });
    let y = Y0 + (gn / 2) * (gh + 3) + 1;
    // the knock-out, or the group matches of the user
    const ko = cup.rounds.slice(3), rows = [];
    if (ko.length) ko.forEach((ts, i) => ts.forEach((t) => rows.push([natRound(cup, 3 + i), t]))); else cup.rounds.forEach((ts, i) => ts.forEach((t) => { if (!me || t.h === me || t.a === me) rows.push([`MATCH ${i + 1}`, t]); }));
    pane(L, X0, y, mid - 3, Y1, { title: ko.length ? 'KNOCK-OUT' : 'GROUP MATCHES' });
    const room = Math.max(1, ((Y1 - y - 16) / 10) | 0);
    rows.slice(-room).forEach(([k, t], i) => {
      const yy = y + 15 + i * 10, win = natWinner(t), ink = (x) => (x === me ? C.Y : win && win !== x ? C.GR : C.W), cx = X0 + Math.round((mid - X0) * 0.46);
      T(L, k.replace('-FINALS', ''), X0 + 5, yy, C.CY); TR(L, fit(nat(t.h), 82), cx + 16, yy, ink(t.h)); TC(L, line(t), cx + 46, yy, C.W); T(L, fit(nat(t.a), mid - cx - 80), cx + 74, yy, ink(t.a));
    });
    // right: your next match
    const h = 104;
    if (f) {
      pane(L, mid + 3, Y0, X1, Y0 + h, { title: natRound(cup, f.cr), right: cup.name.replace(/ \d+$/, '').replace('EUROPEAN ', 'EURO '), rightInk: C.CY });
      const q = (X1 - mid) >> 2, ink = (id) => clubInks(w, id);
      const [a0, a1] = ink(f.home), [b0, b1] = ink(f.away);
      badge(L, mid + 3 + q - 21, Y0 + 16, f.homeCode, a0, a1, 2); badge(L, X1 - q - 21, Y0 + 16, f.awayCode, b0, b1, 2); TC(L, 'VS', (mid + 3 + X1) >> 1, Y0 + 25, C.R, { scale: 2 });
      TC(L, fit(nat(f.homeCode), 86), mid + 3 + q, Y0 + 52, f.homeCode === me ? C.Y : C.W); TC(L, fit(nat(f.awayCode), 86), X1 - q, Y0 + 52, f.awayCode === me ? C.Y : C.W);
      TC(L, condLabel(f.cond) || '', (mid + 3 + X1) >> 1, Y0 + 62, C.GR);
      let bx = mid + 9; const by = Y0 + 72;
      bx += button(ui, 'na:play', bx, by, 'PLAY MATCH', { kind: 'primary', group: 'acts', fire: () => api.play(), help: 'PLAY THE MATCH YOURSELF' }) + 5;
      bx += button(ui, 'na:watch', bx, by, 'WATCH', { group: 'acts', fire: () => api.play(true), help: 'WATCH THE WHOLE MATCH: YOU ONLY GIVE THE ORDERS' }) + 5;   // U88
      button(ui, 'na:dug', bx, by, api.dugOpen() ? 'BACK TO BENCH' : 'BENCH', { group: 'acts', fire: () => api.openDug(), help: 'DIRECT IT FROM THE BENCH, MINUTE BY MINUTE' });
      bx = mid + 9; bx += button(ui, 'na:sim', bx, by + 16, 'SIMULATE', { group: 'acts', fire: () => api.simulate(), help: 'PLAY IT INSTANTLY' }) + 5;
      if (api.hasTactics()) bx += button(ui, 'na:tac', bx, by + 16, 'TACTIC', { group: 'acts', fire: () => api.tactics(), help: 'LINE-UP AND FORMATION OF YOUR COUNTRY' }) + 5;
      button(ui, 'na:sq', bx, by + 16, 'SQUAD', { group: 'acts', fire: () => { st.squad = true; }, help: 'WHO TRAVELS' });
    } else {
      pane(L, mid + 3, Y0, X1, Y0 + h, { title: cup.name });
      if (cup.win) { const [a0, a1] = clubInks(w, `nt:${cup.win}`); badge(L, ((mid + X1) >> 1) - 21, Y0 + 20, cup.win, a0, a1, 2); TC(L, 'CHAMPIONS', (mid + 3 + X1) >> 1, Y0 + 57, C.GR); TC(L, nat(cup.win), (mid + 3 + X1) >> 1, Y0 + 67, C.Y); if (me) TC(L, `YOU: ${FAR[howFar(cup, me)]}`, (mid + 3 + X1) >> 1, Y0 + 82, C.W); }
    }
    past(ui, c, mid + 3, Y0 + h + 5, X1, Y1, cup.goal != null && !cup.win ? `THEY EXPECT: ${GOALS[cup.goal]}` : null);
  }
  function past(ui, c, x0, y0, x1, y1, head = null) {
    table(ui, 'na:log', [x0, y0, x1, y1], { columns: [{ key: 'y', label: 'YEAR', w: 34, ink: C.CY }, { key: 'k', label: head || 'PAST TOURNAMENTS', w: x1 - x0 - 50, fmt: (r) => `${r.k === 'world' ? 'WORLD' : 'EUROPE'}: ${nat(r.win)}${r.me ? ` - YOU: ${FAR[r.far]}` : ''}`, ink: (r) => (r.me && r.far === 4 ? C.Y : C.W) }],
      rows: c.nat.log.map((r, i) => ({ ...r, i })), rowKey: (r) => r.i, selectOnFocus: false, empty: 'NONE YET', rowHelp: (r) => `${cupTitle(r.k)} ${r.y}: ${nat(r.win)}${r.me ? `, YOU TOOK ${nat(r.me)} TO: ${FAR[r.far]}` : ''}` });
  }
  function squadPick(ui, c, w, X0, Y0, X1, Y1) {
    const code = c.nat.team, sq = new Set(natSquad(c, w, code).map((p) => p.id)), rows = natPool(c, w, code);
    const W = X1 - X0;
    table(ui, 'na:pick', [X0, Y0, X1, Y1 - 19], { columns: [{ key: 'in', label: '', w: 22, fmt: (p) => (sq.has(p.id) ? 'IN' : ''), ink: C.GA }, { key: 'name', label: `${nat(code)}: WHO TRAVELS`, w: Math.round(W * 0.38), fmt: (p) => (p.shortAscii || p.short || p.name).toUpperCase(), ink: (p) => (sq.has(p.id) ? (p.club === c.user.club ? C.Y : C.W) : C.GR) },
      { key: 'pos', label: 'POS', w: 30, ink: C.CY }, { key: 'ovr', label: 'OVR', w: 32, align: 'r', fmt: (p) => r100(p.ovr), ink: C.Y }, { key: 'club', label: '  CLUB', w: Math.round(W * 0.3), fmt: (p) => `  ${p.club ? clubName(w, p.club) : 'AT HOME'}`, ink: C.GR }],
      rows, rowKey: (p) => p.id, selected: st.pick, onSelect: (p, i) => { st.pick = i; }, onFire: (p) => call(ui, c, w, p), rowHelp: (p) => (sq.has(p.id) ? 'HE TRAVELS' : 'PRESS AGAIN TO CALL HIM: THE WEAKEST OF HIS LINE STAYS AT HOME') });
    const p = rows[st.pick];
    if (p && !sq.has(p.id)) button(ui, 'na:call', X0, Y1 - 15, 'CALL HIM UP', { kind: 'primary', group: 'acts', fire: () => call(ui, c, w, p) });
    button(ui, 'na:done', X1 - 60, Y1 - 15, 'DONE', { w: 60, group: 'acts', fire: () => { st.squad = false; } });
  }
  function call(ui, c, w, p) { const team0 = api.natUser(), out = natCall(c, w, p.id); if (out) { api.natChanged(team0); ui.toast({ kind: 'done', lines: [`${(p.shortAscii || p.short).toUpperCase()} IS CALLED UP`, { s: `${(out.shortAscii || out.short).toUpperCase()} STAYS AT HOME`, ink: C.GR }] }); } }
  function nations(ui, c, w, X0, Y0, X1, Y1) {
    const n = c.nat, L = ui.layer;
    if (n.team && st.squad) { squadPick(ui, c, w, X0, Y0, X1, Y1); return; }
    if (n.cup) { tournament(ui, c, w, X0, Y0, X1, Y1); return; }
    const mid = X0 + Math.round((X1 - X0) * 0.5), next = [0, 1, 2, 3].map((i) => c.year + i).find((y) => (y + 1) % 2 === 0) + 1, h = 92;
    pane(L, X0, Y0, mid - 3, Y0 + h, { title: 'YOUR NATIONAL TEAM' });
    if (n.team) {
      const [a, b] = clubInks(w, `nt:${n.team}`); badge(L, X0 + 10, Y0 + 18, n.team, a, b, 2);
      T(L, fit(nat(n.team), mid - X0 - 70), X0 + 60, Y0 + 22, C.Y); T(L, `COACH SINCE ${n.since + 1}`, X0 + 60, Y0 + 33, C.GR);
      T(L, fit(`NEXT: ${next % 4 === 2 ? 'WORLD CUP' : 'EUROPEAN CUP'} ${next}`, mid - X0 - 14), X0 + 6, Y0 + 58, C.W);
      button(ui, 'na:sq', X0 + 6, Y0 + h - 19, 'SQUAD', { group: 'acts', fire: () => { st.squad = true; }, help: 'WHO TRAVELS' });
    } else if (n.offer) {
      T(L, fit(`${nat(n.offer.code)} WANT YOU`, mid - X0 - 14), X0 + 6, Y0 + 20, C.Y); button(ui, 'na:ans', X0 + 6, Y0 + h - 19, 'ANSWER', { kind: 'primary', group: 'acts', fire: () => offerModal(ui, api) });
    } else { T(L, 'NONE. A GOOD NAME BRINGS OFFERS', X0 + 6, Y0 + 20, C.GR); T(L, 'IN THE SEASON BEFORE A TOURNAMENT', X0 + 6, Y0 + 30, C.GR); T(L, `NEXT: ${next % 4 === 2 ? 'WORLD CUP' : 'EUROPEAN CUP'} ${next}`, X0 + 6, Y0 + 48, C.W); }
    past(ui, c, X0, Y0 + h + 5, mid - 3, Y1);
    table(ui, 'na:men', [mid + 3, Y0, X1, Y1], { columns: [{ key: 'n', label: 'YOUR INTERNATIONALS', w: X1 - mid - 104, fmt: (r) => (r.p.shortAscii || r.p.short).toUpperCase() }, { key: 'code', label: 'FOR', w: 34, ink: C.CY }, { key: 'caps', label: 'CAPS', w: 36, align: 'r', fmt: (r) => n.caps[r.p.id] || 0, ink: C.Y }],
      rows: calledUp(c, w), rowKey: (r) => r.p.id, selectOnFocus: false, empty: 'NOBODY IS CALLED UP' });
  }

  /** U80: the awards of the last season and the ones before. */
  function awards(ui, c, w, X0, Y0, X1, Y1) {
    const L = ui.layer, A = c.awards, me = c.user.club, ink = (x) => (x?.club === me ? C.Y : C.W), nm = (id) => clubName(w, id);
    const old = (c.hist.aw || []).map(([y, boot, best, young, mgr, n], i) => ({ y, boot, best, young, mgr, n, i })), W = X1 - X0;
    const cw = Math.floor((W - 46 - 14) / 4), list = (y0) => table(ui, 'hi:aw', [X0, y0, X1, Y1], {
      columns: [{ key: 'y', label: 'SEASON', w: 46, fmt: (r) => season(r.y), ink: C.CY }, ...[['boot', 'GOLDEN BOOT'], ['best', 'BEST PLAYER'], ['young', 'BEST YOUNG'], ['mgr', 'MANAGER']].map(([key, label]) => ({ key, label, w: cw, ink: (r) => (r[key] === 'YOU' ? C.Y : C.W) }))],
      rows: old, rowKey: (r) => r.i, selectOnFocus: false, empty: 'THE AWARDS ARE GIVEN WHEN THE SEASON ENDS', rowHelp: (r) => `${season(r.y)}: ${r.n} PRIZE${r.n === 1 ? '' : 'S'} FOR YOUR CLUB`,
    });
    if (!A) { list(Y0); return; }
    const h = Math.min(170, Math.round((Y1 - Y0) * 0.7)), mid = X0 + Math.round(W * 0.46);
    pane(L, X0, Y0, mid - 3, Y0 + h, { title: `THE AWARDS ${season(A.y)}`, right: 'YELLOW: YOURS', rightInk: C.Y });
    const rows = [['GOLDEN BOOT', A.boot, A.boot && `${A.boot.goals} GOALS`], ['PLAYER OF THE SEASON', A.best, A.best && `MARK ${A.best.mark.toFixed(1)}`], ['BEST YOUNG PLAYER', A.young, A.young && `AGE ${A.young.age}`],
      ['MANAGER', A.mgr && { club: A.mgr.club, name: A.mgr.club === me ? 'YOU' : nm(A.mgr.club) }, A.mgr && `${ordinal(A.mgr.pos)}, SQUAD WAS ${ordinal(A.mgr.exp)}`]];
    const st1 = Math.min(34, ((h - 18) / 4) | 0);
    rows.forEach(([k, x, extra], i) => {
      const y = Y0 + 17 + i * st1;
      T(L, k, X0 + 6, y, C.GR); if (extra) TR(L, extra, mid - 9, y, C.GR);
      T(L, x ? fit(`${x.name}${k === 'MANAGER' ? '' : `, ${nm(x.club)}`}`, mid - X0 - 14) : '-', X0 + 6, y + 10, x ? ink(x) : C.GR);
    });
    pane(L, mid + 3, Y0, X1, Y0 + h, { title: 'TEAM OF THE SEASON' });
    fillRect(L, mid + 7, Y0 + 14, X1 - 4, Y0 + h - 4, C.LO);
    const lines = ['FW', 'MF', 'DF', 'GK'], lh = ((h - 18) / 4) | 0;
    lines.forEach((pos, i) => {
      const men = A.xi.filter((q) => q.pos === pos), bw = (X1 - mid - 14) / Math.max(1, men.length);
      men.forEach((q, k) => {
        const cx = Math.round(mid + 9 + bw * (k + 0.5)), y = Y0 + 17 + i * lh, [a, b] = clubInks(w, q.club);
        fillRect(L, cx - 4, y, cx + 3, y + 5, a); fillRect(L, cx - 3, y + 6, cx + 2, y + 8, b);
        TC(L, fit(q.name, bw - 3), cx, y + 11, ink(q)); if (lh >= 30) TC(L, q.mark.toFixed(1), cx, y + 20, C.GR);
      });
    });
    if (Y1 - Y0 - h > 34) list(Y0 + h + 5);
  }

  function draw(ui, uctx) {
    ms.v2rt = ui;
    const rect = shell.frame(ui, uctx, 'cups'), c = api.c(), w = api.world(), L = ui.layer, X0 = rect.x0 + 3, X1 = rect.x1 - 4, Y0 = rect.y0 + 3, Y1 = rect.y1 - 3;
    if (ms.histTab != null) { st.tab = ms.histTab; ms.histTab = null; st.squad = false; }
    if (!c.hist || !c.nat) { TC(L, 'NOTHING HERE YET', (X0 + X1) >> 1, Y0 + 40, C.GR); return; }
    tabs(ui, 'hi:tab', X0, Y0, TABS.map((t, i) => (i === 3 && (c.nat.offer || api.natFixture()) ? `${t} !` : t)), st.tab, (i) => { st.tab = i; }, { group: 'hitabs' });
    button(ui, 'hi:back', X1 - 60, Y0 - 1, c.finished ? 'HUB' : 'CUPS', { w: 60, group: 'hitabs', fire: () => (c.finished ? api.hub() : api.openCups()) });
    const y = Y0 + 17;
    [() => records(L, c, w, X0, y, X1, Y1), () => lists(ui, c, X0, y, X1, Y1), () => matches(ui, c, X0, y, X1, Y1), () => nations(ui, c, w, X0, y, X1, Y1), () => awards(ui, c, w, X0, y, X1, Y1)][st.tab]();
    if (ms.histFocus) { ms.histFocus = false; if (ui.rect('na:play')) ui.focus('na:play'); }
    void tw; void fillRect;
  }
  return { id: 'history', draw, state: st, event: (ev) => ev.type !== 'back' };
}

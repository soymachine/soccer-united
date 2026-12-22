// cup-ui/views.js — U21 G2: the v2 cup views: GROUPS (8 tables + their matches; compact: 4 per
// page), BRACKET (drawn with kit primitives: boxes with kit chips, connector lines, the user's path
// in yellow; click a box = that round's results), RESULTS (round tabs, fixtures table, the selected
// match's scorers), TOP SCORERS (sortable) and SQUAD STATUS (form / fitness / injuries, sortable).

import { pane, meter, badge } from '../../ui/kit.js';
import { button, table, tabs, sortRows } from '../../ui/widgets.js';
import {
  groupTable, bracket, topScorers, groupOf, winnerOf, applyCupCondition, outText, setCupSquad, asciiName,
  GROUP_LETTERS, ROUND_TITLES, ROUND_SHORT,
} from '../../cup.js';
import { C, T, TR, TC, tw, fit, fillRect, strokeRect, cupFrame, nationInks, badgeInks, kitChip, scoreText, noteText, section } from './common.js';

// ---------------------------------------------------------------- GROUPS
export function createCupGroups(cs) {
  const v = cs.v2;
  function groupBox(ui, g, x0, y0, x1, y1, withFixtures) {
    const L = ui.layer, cup = cs.cup, teams = v.teams();
    const mine = groupOf(cup, cup.user) === g;
    pane(L, x0, y0, x1, y1, { title: `GROUP ${GROUP_LETTERS[g]}`, band: mine ? C.Y : C.HI, titleInk: mine ? C.K : C.W, border: mine ? C.Y : C.W });
    const t = groupTable(cup, g);
    const w = x1 - x0;
    const cols = [['P', x1 - 68], ['GD', x1 - 32], ['PTS', x1 - 5]];
    if (w > 150) cols.unshift(['W', x1 - 96], ['D', x1 - 82], ['L', x1 - 68]), cols.splice(3, 1, ['P', x1 - 110]);
    for (const [h, xr] of cols) TR(L, h, xr, y0 + 14, C.GR);
    t.forEach((r, k) => {
      const y = y0 + 25 + 10 * k, [a, b] = nationInks(teams, r.code);
      const st = ui.region(`grp:${g}:${r.code}`, x0 + 2, y - 1, x1 - 2, y + 8, { group: 'groups', ring: 'row',
        tip: [v.tname(r.code), { s: `P ${r.p}  W ${r.w}  D ${r.d}  L ${r.l}  GOALS ${r.gf}-${r.ga}`, ink: C.BR }, { s: k < 2 ? 'TOP TWO GO THROUGH' : 'NOT IN THE TOP TWO', ink: C.BR }] });
      if (st.hover) fillRect(L, x0 + 2, y - 1, x1 - 2, y + 8, C.HI);
      fillRect(L, x0 + 2, y, x0 + 3, y + 6, k < 2 ? C.Y : C.HI);
      kitChip(L, x0 + 7, y, a, b);
      const ink = v.isUser(r.code) ? C.Y : k < 2 ? C.W : C.GR;
      const nameW = cols[0][1] - (x0 + 18) - 18;
      T(L, w > 150 ? fit(v.tname(r.code), nameW) : r.code, x0 + 18, y, ink);
      const vals = { P: r.p, W: r.w, D: r.d, L: r.l, GD: r.gd > 0 ? `+${r.gd}` : String(r.gd), PTS: r.pts };
      for (const [h, xr] of cols) TR(L, String(vals[h]), xr, y, h === 'PTS' ? ink : C.GR);
    });
    if (!withFixtures) return;
    let y = y0 + 25 + 42;
    fillRect(L, x0 + 4, y - 2, x1 - 4, y - 2, C.HI);
    for (const r of cup.rounds) {
      if (r.ko) continue;
      for (const f of r.fixtures) {
        if (f.group !== g) continue;
        if (y + 8 > y1 - 2) return;
        const me = f.home === cup.user || f.away === cup.user;
        T(L, ROUND_SHORT[r.key], x0 + 5, y, C.HI);
        T(L, f.home, x0 + 30, y, me ? C.Y : C.W);
        TC(L, f.res ? scoreText(f) : 'V', x0 + 30 + 18 + 15, y, f.res ? C.W : C.GR);
        T(L, f.away, x0 + 30 + 18 + 30, y, me ? C.Y : C.W);
        y += 9;
      }
    }
  }
  function draw(ui, uctx) {
    const rect = cupFrame(ui, uctx, cs, 'cupgroups');
    if (!cs.cup) return;
    const L = ui.layer, compact = uctx.mode === 'compact';
    const X0 = rect.x0 + 3, X1 = rect.x1 - 4, Y0 = rect.y0 + 3, Y1 = rect.y1 - 3;
    if (compact) {
      tabs(ui, 'grp:page', X0, Y0, ['GROUPS A-D', 'GROUPS E-H'], cs.page, (i) => { cs.page = i; }, { group: 'page', h: 12 });
      TR(L, 'TOP TWO GO THROUGH', X1, Y0 + 3, C.GR);
      const y0 = Y0 + 17, w = ((X1 - X0 - 9) / 4) | 0;
      for (let i = 0; i < 4; i++) groupBox(ui, cs.page * 4 + i, X0 + i * (w + 3), y0, X0 + i * (w + 3) + w - 1, Y1, true);
      return;
    }
    section(L, 'GROUP STAGE - TOP TWO OF EACH GROUP GO TO THE ROUND OF 16', X0, Y0 + 1, X1);
    const y0 = Y0 + 14, w = ((X1 - X0 - 9) / 4) | 0, h = ((Y1 - y0 - 5) / 2) | 0;
    for (let i = 0; i < 8; i++) {
      const gx = X0 + (i % 4) * (w + 3), gy = y0 + (i >> 2) * (h + 5);
      groupBox(ui, i, gx, gy, gx + w - 1, gy + h, true);
    }
  }
  function event(ev) {
    if ((ev.type === 'left' || ev.type === 'right') && cs.cup) { cs.page = 1 - cs.page; return true; }
    return false;
  }
  return { id: 'cupgroups', draw, event };
}

// ---------------------------------------------------------------- BRACKET
export function createCupBracket(cs) {
  const v = cs.v2;
  function draw(ui, uctx) {
    const rect = cupFrame(ui, uctx, cs, 'cupbracket');
    const cup = cs.cup;
    if (!cup) return;
    const L = ui.layer, compact = uctx.mode === 'compact', teams = v.teams();
    const X0 = rect.x0 + 3, X1 = rect.x1 - 4, Y0 = rect.y0 + 3, Y1 = rect.y1 - 3;
    pane(L, X0, Y0, X1, Y1, { title: 'KNOCKOUT STAGE', right: 'P = ON PENALTIES', rightInk: C.GR });
    const b = bracket(cup);
    // 7 columns: R16 QF SF F SF QF R16
    const BW = compact ? 56 : 66, BH = 21;
    const inner0 = X0 + 6, inner1 = X1 - 6;
    const gap = Math.max(4, ((inner1 - inner0 + 1 - 7 * BW) / 6) | 0);
    const colX = (i) => inner0 + i * (BW + gap);
    const top = Y0 + 26, bot = Y1 - (cup.champion ? 22 : 8);
    const r16Gap = (bot - top - 4 * BH) / 3;
    const cy16 = [0, 1, 2, 3].map((i) => Math.round(top + i * (BH + r16Gap) + (BH >> 1)));
    const cyQF = [((cy16[0] + cy16[1]) >> 1), ((cy16[2] + cy16[3]) >> 1)];
    const cySF = (cyQF[0] + cyQF[1]) >> 1;
    const heads = ['R16', 'QF', 'SF', 'F', 'SF', 'QF', 'R16'];
    heads.forEach((k, i) => TC(L, ROUND_SHORT[k], colX(i) + (BW >> 1), Y0 + 14, k === 'F' ? C.Y : C.GR));
    const user = cup.user;
    const onPath = (f) => f && (f.home === user || f.away === user);
    const line = (x0, y0, x1, y1, ink) => fillRect(L, Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1), ink);
    const lineInk = (f) => (f && f.winner && f.winner === user ? C.Y : C.GR);
    const roundIdx = (key) => cup.rounds.findIndex((r) => r.key === key);
    function box(f, key, x, cy) {
      const y = cy - (BH >> 1);
      const id = `br:${f.id}`;
      const ri = roundIdx(key);
      const st = ui.region(id, x, y, x + BW - 1, y + BH - 1, {
        group: 'bracket', ring: 'box',
        fire: f.res && ri >= 0 ? () => { v.showResults('cupbracket'); cs.round = ri; } : null,
        focus: true,
        tip: f.home ? [`${v.tname(f.home)} - ${v.tname(f.away)}`, { s: f.res ? `${scoreText(f)} ${noteText(f)}` : `${ROUND_TITLES[key]}: NOT PLAYED YET`, ink: C.BR },
          ...(f.res ? f.res.scorers.slice(0, 6).map((s) => ({ s: `${s.minute}' ${s.team ? f.away : f.home} ${s.name}${s.own ? ' OG' : ''}`, ink: C.BR })) : [])] : [`${ROUND_TITLES[key]}`, { s: 'TEAMS NOT KNOWN YET', ink: C.BR }],
        help: f.res ? 'OPEN THE RESULTS OF THIS ROUND' : null,
      });
      const mine = onPath(f);
      fillRect(L, x, y, x + BW - 1, y + BH - 1, st.hover ? C.HI : C.LO);
      strokeRect(L, x, y, x + BW - 1, y + BH - 1, mine ? C.Y : C.HI);
      [[f.home, 0], [f.away, 1]].forEach(([code, side], k) => {
        const yy = y + 2 + 10 * k;
        const lose = f.winner && code !== f.winner;
        const ink = !code ? C.HI : v.isUser(code) ? C.Y : lose ? C.GR : C.W;
        if (code) { const [a, bb] = nationInks(teams, code); kitChip(L, x + 3, yy, a, bb); }
        T(L, code || '---', x + 13, yy, ink);
        let s = f.res ? String(f.res.score[side]) : '';
        if (f.res?.pens && f.winner === code) s += 'P';
        if (s) TR(L, s, x + BW - 3, yy, ink);
      });
      return st;
    }
    for (let side = 0; side < 2; side++) {
      const c16 = side ? 6 : 0, cqf = side ? 5 : 1, csf = side ? 4 : 2;
      const outX = (c) => (side ? colX(c) - 1 : colX(c) + BW);
      const inX = (c) => (side ? colX(c) + BW : colX(c) - 1);
      for (let j = 0; j < 2; j++) {
        const fq = b[1].fixtures[side * 2 + j];
        const a = cy16[2 * j], c = cy16[2 * j + 1];
        const f1 = b[0].fixtures[side * 4 + 2 * j], f2 = b[0].fixtures[side * 4 + 2 * j + 1];
        const xo = outX(c16), xi = inX(cqf), xm = (xo + xi) >> 1;
        line(xo, a, xm, a, lineInk(f1)); line(xo, c, xm, c, lineInk(f2));
        line(xm, a, xm, c, C.GR); line(xm, cyQF[j], xi, cyQF[j], fq.home ? C.W : C.GR);
      }
      {
        const fs = b[2].fixtures[side];
        const xo = outX(cqf), xi = inX(csf), xm = (xo + xi) >> 1;
        line(xo, cyQF[0], xm, cyQF[0], lineInk(b[1].fixtures[side * 2])); line(xo, cyQF[1], xm, cyQF[1], lineInk(b[1].fixtures[side * 2 + 1]));
        line(xm, cyQF[0], xm, cyQF[1], C.GR); line(xm, cySF, xi, cySF, fs.home ? C.W : C.GR);
      }
      line(outX(csf), cySF, inX(3), cySF, lineInk(b[2].fixtures[side]));
      for (let i = 0; i < 4; i++) box(b[0].fixtures[side * 4 + i], 'R16', colX(c16), cy16[i]);
      for (let j = 0; j < 2; j++) box(b[1].fixtures[side * 2 + j], 'QF', colX(cqf), cyQF[j]);
      box(b[2].fixtures[side], 'SF', colX(csf), cySF);
    }
    // the final: centre column, with a trophy above
    const ff = b[3].fixtures[0], fx = colX(3);
    trophy(L, fx + (BW >> 1), cySF - 34, ff.winner ? C.Y : C.GR);
    box(ff, 'F', fx, cySF);
    TC(L, 'FINAL', fx + (BW >> 1), cySF + 14, C.R);
    if (cup.champion) {
      const s = `CHAMPIONS: ${v.tname(cup.champion)}`;
      TC(L, s, (X0 + X1) >> 1, Y1 - 14, v.isUser(cup.champion) ? C.Y : C.W);
    }
    if (!b[0].fixtures[0].home) TC(L, 'THE ROUND OF 16 IS DRAWN AFTER THE GROUP STAGE', (X0 + X1) >> 1, Y1 - 12, C.GR);
  }
  return { id: 'cupbracket', draw };
}
/** A small pixel trophy centred on cx (top at y). */
export function trophy(L, cx, y, ink, k = 1) {
  const R = (x0, y0, x1, y1, c) => fillRect(L, cx + x0 * k, y + y0 * k, cx + x1 * k + k - 1, y + y1 * k + k - 1, c);
  R(-7, 0, 6, 1, ink); R(-6, 2, 5, 7, ink); R(-4, 8, 3, 9, ink); R(-1, 10, 0, 13, ink); R(-5, 14, 4, 15, ink); R(-6, 16, 5, 17, C.W);
  R(-10, 2, -9, 5, ink); R(9, 2, 8, 5, ink); R(-9, 6, -8, 6, ink); R(7, 6, 8, 6, ink);
  R(-4, 3, -4, 6, C.W);
}

// ---------------------------------------------------------------- RESULTS
export function createCupResults(cs) {
  const v = cs.v2;
  const st = { sel: -1, round: -1 };
  const lastRound = () => (cs.cup.finished ? cs.cup.rounds.length - 1 : cs.cup.cur - 1);
  function draw(ui, uctx) {
    const rect = cupFrame(ui, uctx, cs, 'cupresults');
    const cup = cs.cup;
    if (!cup) return;
    const L = ui.layer, compact = uctx.mode === 'compact', teams = v.teams();
    const X0 = rect.x0 + 3, X1 = rect.x1 - 4, Y0 = rect.y0 + 3, Y1 = rect.y1 - 3;
    const last = lastRound();
    cs.round = Math.max(0, Math.min(last, cs.round));
    const rd = cup.rounds[cs.round];
    if (st.round !== cs.round) { st.round = cs.round; st.sel = rd ? Math.max(0, rd.fixtures.findIndex((f) => f.home === cup.user || f.away === cup.user)) : -1; }
    // round tabs
    const labels = [];
    for (let i = 0; i <= last; i++) labels.push(ROUND_SHORT[cup.rounds[i].key]);
    const tw0 = tabs(ui, 'res:round', X0, Y0, labels, cs.round, (i) => { cs.round = i; }, { group: 'rounds', tips: labels.map((_, i) => [ROUND_TITLES[cup.rounds[i].key]]) });
    const next = cs.resultsNext;
    const cont = next === 'cupchamp' ? 'CHAMPIONS!' : next === 'cuphub' ? 'CONTINUE' : 'BACK';
    const bw = tw(cont) + 10;
    button(ui, 'res:continue', X1 - bw, Y0 - 1, cont, { kind: 'primary', group: 'rounds', fire: () => v.to(next), help: next === 'cupchamp' ? 'THE CHAMPIONS' : 'BACK TO THE CUP' });
    if (!rd) return;
    if (!compact && X0 + tw0 + 10 < X1 - bw - 10) T(L, fit(ROUND_TITLES[rd.key], X1 - bw - 16 - (X0 + tw0 + 10)), X0 + tw0 + 10, Y0 + 3, C.Y);
    const y0 = Y0 + 17;
    const lw = compact ? Math.round((X1 - X0) * 0.52) : Math.round((X1 - X0) * 0.55);
    const rows = rd.fixtures;
    table(ui, 'res:list', [X0, y0, X0 + lw, Y1], {
      rows, rowKey: (f) => f.id, selected: st.sel, onSelect: (f, i) => { st.sel = i; }, onFire: (f, i) => { st.sel = i; }, group: 'list',
      columns: [
        ...(rd.ko ? [] : [{ key: 'group', label: 'GRP', w: 26, fmt: (f) => GROUP_LETTERS[f.group], ink: C.GR }]),
        { key: 'home', label: 'HOME', w: compact ? 34 : Math.max(40, ((lw - (rd.ko ? 110 : 136)) >> 1)), fmt: (f) => (compact ? f.home : v.tname(f.home)), ink: (f) => ink(f, f.home) },
        { key: 's', label: '', w: 28, align: 'r', fmt: (f) => scoreText(f), ink: C.W },
        { key: 'sp', label: '', w: 6 },
        { key: 'away', label: 'AWAY', w: compact ? 36 : Math.max(40, ((lw - (rd.ko ? 110 : 136)) >> 1)), fmt: (f) => (compact ? f.away : v.tname(f.away)), ink: (f) => ink(f, f.away) },
        { key: 'n', label: '', w: 40, fmt: (f) => noteText(f), ink: C.GR },
      ],
      rowHelp: () => 'THE SCORERS OF THE MATCH ARE ON THE RIGHT',
    });
    // the selected match: scorers
    const f = rows[st.sel] || rows[0];
    const px0 = X0 + lw + 6;
    pane(L, px0, y0, X1, Y1, { title: f ? `${f.home} ${scoreText(f)} ${f.away} ${noteText(f)}`.trim() : 'MATCH', band: f && (f.home === cup.user || f.away === cup.user) ? C.Y : C.HI, titleInk: f && (f.home === cup.user || f.away === cup.user) ? C.K : C.W });
    if (!f) return;
    const cx = (px0 + X1) >> 1, k = compact ? 1 : 2;
    const [h0, h1] = badgeInks(teams, f.home), [a0, a1] = badgeInks(teams, f.away);
    const bx0 = px0 + ((X1 - px0) >> 2) - ((21 * k) >> 1), bx1 = X1 - ((X1 - px0) >> 2) - ((21 * k) >> 1);
    badge(L, bx0, y0 + 15, f.home, h0, h1, k);
    badge(L, bx1, y0 + 15, f.away, a0, a1, k);
    TC(L, f.res ? scoreText(f) : 'V', cx, y0 + 15 + (k === 2 ? 9 : 4), C.W, k === 2 ? { scale: 2 } : undefined);
    let y = y0 + 19 + 16 * k;
    TC(L, fit(`${v.tname(f.home)} - ${v.tname(f.away)}`, X1 - px0 - 8), cx, y, C.GR); y += 10;
    if (noteText(f)) { TC(L, f.res.pens ? `PENALTIES ${f.res.pens[0]}-${f.res.pens[1]}` : 'AFTER EXTRA TIME', cx, y, C.OR); y += 10; }
    y += 2;
    const sc = f.res ? f.res.scorers : [];
    if (!sc.length) TC(L, f.res ? 'NO GOALS' : 'NOT PLAYED', cx, y, C.GR);
    const colW = (X1 - px0 - 8) >> 1;
    sc.forEach((s, i) => {
      const side = s.team ? 1 : 0, row = sc.slice(0, i).filter((q) => (q.team ? 1 : 0) === side).length;
      const yy = y + 9 * row;
      if (yy + 8 > Y1 - 2) return;
      const x = px0 + 5 + side * colW;
      T(L, `${s.minute}'`, x, yy, C.GR);
      T(L, fit(`${s.name}${s.own ? ' OG' : ''}`, colW - 22), x + 18, yy, v.isUser(side ? f.away : f.home) ? C.Y : C.W);
    });
  }
  function ink(f, code) {
    if (v.isUser(code)) return C.Y;
    const w = winnerOf(f);
    return w && w !== code ? C.GR : C.W;
  }
  function event(ev) {
    if ((ev.type === 'left' || ev.type === 'right') && cs.cup) {
      cs.round = Math.max(0, Math.min(lastRound(), cs.round + (ev.type === 'left' ? -1 : 1)));
      return true;
    }
    return false;
  }
  return { id: 'cupresults', draw, event, state: st };
}

// ---------------------------------------------------------------- TOP SCORERS
export function createCupScorers(cs) {
  const v = cs.v2;
  const st = { sort: { key: 'goals', dir: -1 } };
  function draw(ui, uctx) {
    const rect = cupFrame(ui, uctx, cs, 'cupscorers');
    const cup = cs.cup;
    if (!cup) return;
    const L = ui.layer, teams = v.teams(), compact = uctx.mode === 'compact';
    const X0 = rect.x0 + 3, X1 = rect.x1 - 4, Y0 = rect.y0 + 3, Y1 = rect.y1 - 3;
    const all = topScorers(cup, 200).map((s, i) => ({ ...s, rank: i + 1, nation: v.tname(s.code) }));
    const cols = [
      { key: 'rank', label: '#', w: 22, align: 'r', sort: 'asc', ink: C.GR },
      { key: 'kit', label: '', w: 12 },
      { key: 'name', label: 'PLAYER', w: compact ? 150 : 200, sort: 'asc', ink: (r) => (v.isUser(r.code) ? C.Y : C.W) },
      { key: 'nation', label: 'NATION', w: compact ? 130 : 180, sort: 'asc', ink: (r) => (v.isUser(r.code) ? C.Y : C.GR) },
      { key: 'goals', label: 'GOALS', w: 46, align: 'r', sort: 'desc', ink: C.Y },
    ];
    const rows = sortRows(all, cols, st.sort);
    const tw0 = X1 - X0;
    const res = table(ui, 'sc:list', [X0, Y0, X0 + Math.min(tw0, cols.reduce((s, c) => s + c.w, 0) + 22), Y1], {
      columns: cols, rows, rowKey: (r) => `${r.code}|${r.num}|${r.name}`, sort: st.sort, onSort: (k, d) => { st.sort = { key: k, dir: d }; }, empty: 'NO GOALS YET',
      rowTip: (r) => [r.name, { s: `${r.nation} - ${r.goals} GOAL${r.goals > 1 ? 'S' : ''}`, ink: C.BR }], selectOnFocus: false,
    });
    // kit chips in the KIT column
    for (let k = 0; k < res.count; k++) {
      const r = rows[res.first + k], y = Y0 + 13 + 2 + k * 9;
      const [a, b] = nationInks(teams, r.code);
      kitChip(L, X0 + 6 + 22, y, a, b);
    }
    if (!compact) {
      const px0 = X0 + Math.min(tw0, cols.reduce((s, c) => s + c.w, 0) + 22) + 6;
      if (X1 - px0 > 60) {
        pane(L, px0, Y0, X1, Y0 + 60, { title: 'GOLDEN BOOT' });
        const top = all[0];
        if (top) {
          trophy(L, (px0 + X1) >> 1, Y0 + 16, C.Y, 1);
          TC(L, fit(top.name, X1 - px0 - 8), (px0 + X1) >> 1, Y0 + 38, C.Y);
          TC(L, `${top.code} - ${top.goals} GOAL${top.goals > 1 ? 'S' : ''}`, (px0 + X1) >> 1, Y0 + 48, C.GR);
        } else TC(L, 'NO GOALS YET', (px0 + X1) >> 1, Y0 + 30, C.GR);
      }
    }
  }
  return { id: 'cupscorers', draw, state: st };
}

// ---------------------------------------------------------------- SQUAD STATUS
const ARW = { '-2': '▼▼', '-1': '▼', 0: '-', 1: '▲', 2: '▲▲' };
export function createCupSquad(cs) {
  const v = cs.v2;
  const st = { sort: { key: 'num', dir: 1 }, sel: 0 };
  function draw(ui, uctx) {
    const rect = cupFrame(ui, uctx, cs, 'cupsquad');
    const cup = cs.cup;
    if (!cup) return;
    const L = ui.layer, compact = uctx.mode === 'compact';
    const X0 = rect.x0 + 3, X1 = rect.x1 - 4, Y0 = rect.y0 + 3, Y1 = rect.y1 - 3;
    const team = v.teams().find((t) => t.code === cup.user);
    if (!team) { TC(L, 'NO SQUAD', (X0 + X1) >> 1, Y0 + 30, C.GR); return; }
    setCupSquad(cup, team);
    const ps = applyCupCondition(cup, team).players.map((p) => ({
      ...p, nm: asciiName(p.shortAscii || p.short || p.name), fitp: Math.round(100 * (1 - (p.cupFat || 0))), form: p.cupForm | 0, inj: p.cupInj | 0, sus: !!p.cupSus, xi: p.starter ? 1 : 0,
    }));
    const lw = compact ? X1 - X0 : Math.round((X1 - X0) * 0.66);
    const cols = [
      { key: 'num', label: 'NO', w: 22, align: 'r', sort: 'asc', ink: (p) => (p.xi ? C.W : C.GR) },
      { key: 'nm', label: 'NAME', w: Math.max(80, lw - 230), sort: 'asc', ink: (p) => (p.inj ? C.GR : p.xi ? C.W : C.GR) },
      { key: 'pos', label: 'POS', w: 30, sort: 'asc', ink: C.GR, value: (p) => 'GKDFMFFW'.indexOf(p.pos) },
      { key: 'xi', label: 'XI', w: 22, sort: 'desc', fmt: (p) => (p.xi ? 'XI' : ''), ink: C.Y },
      { key: 'form', label: 'FORM', w: 36, sort: 'desc', fmt: (p) => ARW[p.form], ink: (p) => (p.form > 0 ? C.Y : p.form < 0 ? C.R : C.GR),
        tip: (p) => ['FORM', { s: p.form > 0 ? 'GOOD FORM: PLAYS A LITTLE BETTER' : p.form < 0 ? 'POOR FORM: PLAYS A LITTLE WORSE' : 'NORMAL FORM', ink: C.BR }] },
      { key: 'fitp', label: 'FIT', w: 68, sort: 'desc', fmt: () => '', tip: (p) => ['FITNESS', { s: `${p.fitp}% FRESH (TIRED PLAYERS RECOVER BETWEEN MATCHES)`, ink: C.BR }] },
      { key: 'inj', label: 'STATUS', w: 56, sort: 'desc', fmt: (p) => outText(p.inj, p.sus) || 'OK', ink: (p) => (p.inj ? C.R : C.GA),
        tip: (p) => (p.inj ? [p.sus ? 'BANNED (RED CARD)' : 'INJURED', { s: `OUT FOR ${p.inj} MORE MATCH${p.inj > 1 ? 'ES' : ''}`, ink: C.BR }] : null) },
    ];
    const rows = sortRows(ps, cols, st.sort);
    const res = table(ui, 'sq:list', [X0, Y0, X0 + lw, Y1], {
      columns: cols, rows, rowKey: (p) => p.num, sort: st.sort, onSort: (k, d) => { st.sort = { key: k, dir: d }; },
      selected: st.sel, onSelect: (p, i) => { st.sel = i; }, onFire: (p, i) => { st.sel = i; },
      rowHelp: () => 'FORM ▲ GOOD ▼ POOR - FIT = FRESHNESS - INJURED AND BANNED PLAYERS CANNOT PLAY',
    });
    // fitness meters in the FIT column
    let fx = X0 + 6; for (const c of cols) { if (c.key === 'fitp') break; fx += c.w; }
    for (let k = 0; k < res.count; k++) {
      const p = rows[res.first + k], y = Y0 + 13 + 2 + k * 9;
      meter(L, fx, y + 1, 32, p.fitp / 100, p.fitp < 70 ? C.R : p.fitp < 85 ? C.Y : C.GA, 4);
      TR(L, `${p.fitp}`, fx + 56, y, p.fitp < 70 ? C.R : C.W);
    }
    if (compact) return;
    // side: the selected player + legend
    const px0 = X0 + lw + 6, p = rows[st.sel] || rows[0];
    pane(L, px0, Y0, X1, Y0 + 96, { title: p ? fit(p.nm, X1 - px0 - 10) : 'PLAYER' });
    if (p) {
      let y = Y0 + 15;
      const kv = (k, val, ink = C.W) => { T(L, k, px0 + 5, y, C.GR); T(L, fit(String(val), X1 - px0 - 66), px0 + 60, y, ink); y += 10; };
      kv('NUMBER', p.num); kv('POSITION', p.pos); kv('ROLE', p.xi ? 'STARTER' : 'SUBSTITUTE', p.xi ? C.Y : C.W);
      kv('FORM', p.form > 0 ? 'GOOD' : p.form < 0 ? 'POOR' : 'NORMAL', p.form > 0 ? C.Y : p.form < 0 ? C.R : C.W);
      kv('FITNESS', `${p.fitp}%`, p.fitp < 70 ? C.R : C.W);
      kv('STATUS', p.inj ? `${p.sus ? 'BANNED' : 'INJURED'} (${p.inj})` : 'FIT', p.inj ? C.R : C.GA);
    }
    const ly = Y0 + 104;
    pane(L, px0, ly, X1, Y1, { title: 'BEFORE A MATCH' });
    const lines = ['PICK THE LINE-UP ON THE', 'SQUAD + TACTIC SCREEN WHEN', 'YOU PRESS PLAY MATCH.', '', 'TIRED PLAYERS RECOVER', 'BETWEEN MATCHES; THE', 'INJURED MISS MATCHES. A RED', 'CARD COSTS THE NEXT ONE.'];
    lines.forEach((s, i) => { if (ly + 15 + 9 * i < Y1 - 6) T(L, s, px0 + 5, ly + 15 + 9 * i, C.GR); });
  }
  return { id: 'cupsquad', draw, state: st };
}

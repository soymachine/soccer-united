// cup-ui/hub.js — U21 G2: the v2 CUP HUB. Next match (badges in kit colours, conditions, news,
// PLAY MATCH / SIMULATE / PLAYERS 1-2 / ONLINE CO-OP; eliminated: SIMULATE TO END / NEW CUP),
// the user's group table (group stage) or the knockout round, YOUR CUP (the user's fixtures),
// top scorers and squad condition. Online guest: read-only (the host plays). Every action is the
// legacy item's own fire (cs.v2.fire / item), so both UIs do the same thing.

import { r100 } from '../../r100.js';   // U65: ratings shown 1-100
import { badge, meter, pane } from '../../ui/kit.js';
import { button, stepper, table, link } from '../../ui/widgets.js';
import { condLabel } from '../../conditions.js';
import {
  cupStatus, cupStage, nextUserMatch, groupOf, groupTable, topScorers, cupPlayers, userFixtures, winnerOf,
  applyCupCondition, setCupSquad, GROUP_LETTERS, ROUND_SHORT, ROUND_TITLES,
} from '../../cup.js';
import { C, T, TR, TC, tw, fit, fillRect, cupFrame, nationInks, badgeInks, kitChip, scoreText, noteText, answerLine, newCupModal } from './common.js';

const formatCode = (c) => (c.length > 3 ? `${c.slice(0, 3)}-${c.slice(3)}` : c);

export function createCupHub(cs, m) {
  const v = cs.v2;

  function matchPane(ui, x0, y0, x1, y1, compact) {
    const L = ui.layer, cup = cs.cup, teams = v.teams();
    const status = cupStatus(cup), st = cupStage(cup), mt = nextUserMatch(cup);
    const cx = (x0 + x1) >> 1;
    const g = v.guest();
    if (status !== 'playing' || !mt) {
      pane(L, x0, y0, x1, y1, { title: status === 'champion' ? 'CHAMPIONS' : 'ELIMINATED', band: status === 'champion' ? C.Y : C.R, titleInk: status === 'champion' ? C.K : C.W });
      const [a, b] = badgeInks(teams, cup.user);
      const k = compact ? 1 : 2;
      badge(L, cx - ((21 * k) >> 1), y0 + 15, cup.user, a, b, k);
      let y = y0 + 19 + 16 * k;
      const where = cup.out === 'G3' ? 'OUT IN THE GROUP STAGE' : `OUT IN THE ${ROUND_TITLES[cup.out] || ''}`;
      TC(L, status === 'champion' ? 'INTERNATIONAL CUP WINNERS' : where, cx, y, C.GR); y += 11;
      TC(L, cup.finished ? `CHAMPIONS: ${v.tname(cup.champion)}` : 'THE CUP GOES ON WITHOUT YOU', cx, y, cup.finished ? C.Y : C.GR);
      const by = y1 - 18;
      let bx = x0 + 8;
      if (!g) {
        const sim = v.item('cuphub', 'SIMULATE TO END');
        if (sim) bx += button(ui, 'cup:simend', bx, by, 'SIMULATE TO END', { kind: 'primary', group: 'match', fire: () => sim.fire(), help: 'PLAY OUT THE REST OF THE CUP: RESULTS, BRACKET, CHAMPION' }) + 6;
        bx += button(ui, 'cup:newcup', bx, by, 'NEW CUP', { group: 'match', fire: () => newCupModal(ui, cs), help: 'START A NEW CUP (REPLACES THIS ONE)' }) + 6;
        button(ui, 'cup:menu', bx, by, 'MAIN MENU', { group: 'match', fire: () => v.fire('cuphub', 'MAIN MENU'), help: 'BACK TO THE MAIN MENU (THE CUP IS SAVED)' });
      }
      return;
    }
    const away = mt.userSide === 1;
    const title = mt.knockout ? `${ROUND_TITLES[mt.round]}` : `GROUP ${GROUP_LETTERS[mt.group]} - MATCHDAY ${st.matchday}/3`;
    pane(L, x0, y0, x1, y1, { title: `NEXT MATCH - ${title}`, right: away ? 'AWAY' : 'HOME', rightInk: C.CY });
    const k = compact ? 1 : 2, bw = 21 * k;
    const hx = x0 + ((x1 - x0) >> 2) - (bw >> 1), ax = x1 - ((x1 - x0) >> 2) - (bw >> 1), by = y0 + (compact ? 14 : 15);
    const [h0, h1] = badgeInks(teams, mt.home), [a0, a1] = badgeInks(teams, mt.away);
    badge(L, hx, by, mt.home, h0, h1, k);
    badge(L, ax, by, mt.away, a0, a1, k);
    ui.region('cup:home', hx, by, hx + bw - 1, by + 16 * k - 1, { focus: false, tip: tipNation(mt.home) });
    ui.region('cup:away', ax, by, ax + bw - 1, by + 16 * k - 1, { focus: false, tip: tipNation(mt.away) });
    TC(L, 'VS', cx, by + (k === 2 ? 9 : 4), C.R, k === 2 ? { scale: 2 } : undefined);
    const ny = by + 16 * k + 3;
    TC(L, fit(v.tname(mt.home), compact ? 96 : 130), hx + (bw >> 1), ny, v.isUser(mt.home) ? C.Y : C.W);
    TC(L, fit(v.tname(mt.away), compact ? 96 : 130), ax + (bw >> 1), ny, v.isUser(mt.away) ? C.Y : C.W);
    const cl = mt.cond ? condLabel(mt.cond) : '';
    const base = mt.knockout ? 'KNOCKOUT: EXTRA TIME + PENALTIES' : `GROUP ${GROUP_LETTERS[mt.group]}`;
    TC(L, fit(cl ? `${base} - ${cl}` : base, x1 - x0 - 10), cx, ny + 10, C.GR);
    // news of the last match (injuries, form) / notes (save failed, friend left)
    const note = cs.note && m.t - cs.noteT < 180 ? cs.note : null;
    const news = cup.news || [];
    let ly = ny + 21;
    if (note) { answerLine(L, x0 + 6, ly, x1 - 6, note, C.R); ly += 11; }
    if (news.length && !compact) {
      const tip = news.map((s) => ({ s, ink: C.BR }));
      ui.region('cup:news', x0 + 6, ly - 2, x1 - 6, ly + 8, { focus: false, tip: ['NEWS OF THE LAST MATCH', ...tip], help: news[0] });
      answerLine(L, x0 + 6, ly, x1 - 6, news.length > 1 ? `${news[0]}  (+${news.length - 1})` : news[0], C.OR);
    }
    // online status
    if (cs.net) {
      const n = cs.net;
      const line = n.role === 'guest' ? 'ONLINE CO-OP: THE HOST STARTS THE MATCH'
        : n.connected ? `ONLINE CO-OP ${n.room.code ? `${formatCode(n.room.code)} ` : ''}- CONNECTED` : 'ONLINE CO-OP: WAITING FOR FRIEND';
      TC(L, fit(line, x1 - x0 - 10), cx, y1 - (compact ? 28 : 31), C.CY);
    }
    if (g) return;
    // buttons: PLAY / SIMULATE on the bottom row; PLAYERS + ONLINE CO-OP above (full) or beside (compact)
    const by2 = y1 - 17;
    let bx = x0 + 8;
    const play = v.item('cuphub', 'PLAY MATCH');
    bx += button(ui, 'cup:play', bx, by2, 'PLAY MATCH', { kind: 'primary', group: 'match', disabled: !play || play.disabled, fire: () => v.fire('cuphub', 'PLAY MATCH'),
      tip: ['PLAY MATCH', { s: 'SQUAD + TACTIC FIRST, THEN THE MATCH', ink: C.BR }], help: play?.disabled ? 'WAITING FOR YOUR FRIEND TO JOIN' : 'PLAY THE MATCH YOURSELF' }) + 6;
    bx += button(ui, 'cup:sim', bx, by2, 'SIMULATE', { group: 'match', fire: () => v.fire('cuphub', 'SIMULATE MATCH'),
      tip: ['SIMULATE', { s: 'INSTANT RESULT, NO MATCH', ink: C.BR }], help: 'SIMULATE: THE WHOLE MATCHDAY AT ONCE, SEE THE RESULTS' }) + 10;
    if (cs.net) return;
    const row2 = !compact;
    let rx = row2 ? x0 + 8 : bx;
    const ry = row2 ? by2 - 18 : by2;
    const pl = v.item('cuphub', 'PLAYERS*');
    if (pl) {
      const two = cupPlayers(cup) === 2;
      T(L, 'PLAYERS', rx, ry + 3, C.GR);
      const sx = rx + tw('PLAYERS') + 5;
      const flip = () => { if (!pl.disabled) pl.fire(); else ui.toast({ kind: 'bad', lines: ['2 PLAYERS NEEDS 2 PADS OR A KEYBOARD'] }); };
      const w = stepper(ui, 'cup:players', sx, ry, two ? '2 CO-OP' : '1', { w: 44, group: row2 ? 'mode' : 'match', onDec: flip, onInc: flip,
        tip: ['PLAYERS', { s: '2: P1 + P2 BOTH PLAY YOUR NATION VS THE CPU', ink: C.BR }, { s: 'P2: SECOND PAD OR WASD + F', ink: C.BR }] });
      rx = sx + w + 10;
    }
    if (rx + 84 < x1) button(ui, 'cup:online', rx, ry, 'ONLINE CO-OP', { group: row2 ? 'mode' : 'match', fire: () => v.fire('cuphub', 'ONLINE CO-OP'),
      tip: ['ONLINE CO-OP', { s: 'A FRIEND JOINS WITH THE ROOM CODE', ink: C.BR }, { s: 'FRIEND: PLAY > ONLINE: JOIN ROOM', ink: C.BR }] });
    else link(ui, 'cup:online', x1 - 6 - tw('ONLINE CO-OP'), y0 + 14, 'ONLINE CO-OP', { group: 'match', fire: () => v.fire('cuphub', 'ONLINE CO-OP'), help: 'ONLINE CO-OP: A FRIEND JOINS WITH THE ROOM CODE' });
  }

  function tipNation(code) {
    const t = cs.cup?.teams?.[code];
    if (!t) return [code];
    const r = t.rating || {};
    return [t.name, { s: `RATING ${r100(r.ovr ?? 0)}  ATT ${r100(r.att ?? 0)} DEF ${r100(r.def ?? 0)}`, ink: C.BR }];
  }

  function groupPane(ui, x0, y0, x1, y1) {
    const L = ui.layer, cup = cs.cup;
    const g = groupOf(cup, cup.user), st = cupStage(cup);
    const ko = !st || st.ko || cup.finished;
    if (ko) return koPane(ui, x0, y0, x1, y1);
    pane(L, x0, y0, x1, y1, { title: `GROUP ${GROUP_LETTERS[g]}`, right: null });
    link(ui, 'cup:allgroups', x1 - 4 - tw('ALL GROUPS'), y0 + 2, 'ALL GROUPS', { group: 'side', fire: () => { cs.page = g >> 2; v.to('cupgroups'); }, help: 'THE 8 GROUP TABLES' });
    const rows = groupTable(cup, g).map((r, i) => ({ ...r, n: i + 1 }));
    const wide = x1 - x0 > 190;
    table(ui, 'cup:grp', [x0, y0 + 11, x1, y1], {
      frame: false, zebra: true, rows, rowKey: (r) => r.code, selectOnFocus: false, group: 'side',
      selected: rows.findIndex((r) => r.code === cup.user),
      columns: [
        { key: 'n', label: '#', w: 14, align: 'r', ink: (r) => (r.n <= 2 ? C.W : C.GR) },
        { key: 'code', label: 'NATION', w: Math.max(40, x1 - x0 - (wide ? 150 : 110)), fmt: (r) => (wide ? fit(v.tname(r.code), x1 - x0 - 160) : r.code), ink: (r) => (v.isUser(r.code) ? C.Y : C.W) },
        { key: 'p', label: 'P', w: 16, align: 'r', ink: C.GR },
        ...(wide ? [{ key: 'w', label: 'W', w: 16, align: 'r', ink: C.GR }, { key: 'd', label: 'D', w: 16, align: 'r', ink: C.GR }, { key: 'l', label: 'L', w: 16, align: 'r', ink: C.GR }] : []),
        { key: 'gd', label: 'GD', w: 24, align: 'r', fmt: (r) => (r.gd > 0 ? `+${r.gd}` : String(r.gd)), ink: C.GR },
        { key: 'pts', label: 'PTS', w: 26, align: 'r', ink: (r) => (v.isUser(r.code) ? C.Y : C.W) },
      ],
      rowTip: (r) => [v.tname(r.code), { s: r.n <= 2 ? 'TOP TWO GO TO THE ROUND OF 16' : 'OUT IF THE GROUP ENDED NOW', ink: C.BR }],
      onFire: () => { cs.page = g >> 2; v.to('cupgroups'); }, rowHelp: () => 'TOP TWO OF EACH GROUP GO THROUGH',
    });
    // qualification marks
    for (let i = 0; i < 4; i++) { const y = y0 + 11 + 15 + i * 9; fillRect(L, x0 + 2, y, x0 + 3, y + 6, i < 2 ? C.Y : C.HI); }

  }

  function koPane(ui, x0, y0, x1, y1) {
    const L = ui.layer, cup = cs.cup;
    const r = cup.finished ? cup.rounds[cup.rounds.length - 1] : cup.rounds[cup.cur];
    pane(L, x0, y0, x1, y1, { title: r ? ROUND_TITLES[r.key] : 'KNOCKOUT', right: null });
    link(ui, 'cup:allko', x1 - 4 - tw('BRACKET'), y0 + 2, 'BRACKET', { group: 'side', fire: () => v.to('cupbracket'), help: 'THE KNOCKOUT BRACKET' });
    if (!r) return;
    const rows = r.fixtures;
    table(ui, 'cup:ko', [x0, y0 + 11, x1, y1], {
      frame: false, zebra: true, rows, rowKey: (f) => f.id, selectOnFocus: false, group: 'side',
      columns: [
        { key: 'home', label: 'HOME', w: 34, ink: (f) => inkFor(f, f.home) },
        { key: 's', label: '', w: 30, align: 'r', fmt: (f) => scoreText(f), ink: C.W },
        { key: 'away', label: 'AWAY', w: 36, fmt: (f) => f.away, ink: (f) => inkFor(f, f.away) },
        { key: 'n', label: '', w: 40, fmt: (f) => noteText(f), ink: C.GR },
      ],
      rowTip: (f) => [`${v.tname(f.home)} - ${v.tname(f.away)}`, ...(f.res ? [{ s: `${scoreText(f)} ${noteText(f)}`, ink: C.BR }] : [])],
      onFire: () => v.to('cupbracket'),
    });
  }
  function inkFor(f, code) {
    if (v.isUser(code)) return C.Y;
    const w = winnerOf(f);
    return w && w !== code ? C.GR : C.W;
  }

  function yourCup(ui, x0, y0, x1, y1) {
    const L = ui.layer, cup = cs.cup;
    pane(L, x0, y0, x1, y1, { title: 'YOUR CUP', right: null });
    const rows = userFixtures(cup).map((x, i) => ({ ...x, i }));
    table(ui, 'cup:mine', [x0, y0 + 11, x1, y1], {
      frame: false, zebra: true, rows, rowKey: (r) => r.f.id, selectOnFocus: false, group: 'mine', empty: 'NO MATCHES YET',
      columns: [
        { key: 'key', label: 'ROUND', w: 40, fmt: (r) => ROUND_SHORT[r.key], ink: C.GR },
        { key: 'opp', label: 'OPPONENT', w: Math.max(60, x1 - x0 - 120), fmt: (r) => { const o = r.f.home === cup.user ? r.f.away : r.f.home; return `${r.f.home === cup.user ? 'V' : '@'} ${v.tname(o)}`; } },
        { key: 'res', label: 'RES', w: 30, align: 'r', fmt: (r) => (r.f.res ? (r.f.home === cup.user ? `${r.f.res.score[0]}-${r.f.res.score[1]}` : `${r.f.res.score[1]}-${r.f.res.score[0]}`) : '-'), ink: C.W },
        { key: 'wdl', label: '', w: 36, fmt: (r) => wdl(r.f), ink: (r) => { const s = wdl(r.f); return s[0] === 'W' ? C.GA : s[0] === 'L' ? C.R : C.GR; } },
      ],
      rowTip: (r) => (r.f.res ? [`${v.tname(r.f.home)} ${scoreText(r.f)} ${v.tname(r.f.away)} ${noteText(r.f)}`, ...r.f.res.scorers.slice(0, 6).map((s) => ({ s: `${s.minute}' ${s.team ? r.f.away : r.f.home} ${s.name}${s.own ? ' OG' : ''}`, ink: C.BR }))] : ['NOT PLAYED YET']),
      onFire: (r) => { if (r.f.res) { const ri = cup.rounds.findIndex((x) => x.key === r.key); v.showResults('cuphub'); cs.round = Math.max(0, ri); } },
      rowHelp: (r) => (r.f.res ? 'OPEN THE RESULTS OF THAT ROUND' : 'THE NEXT MATCH'),
    });
  }
  function wdl(f) {
    if (!f.res) return '';
    const me = f.home === cs.cup.user ? 0 : 1, a = f.res.score[me], b = f.res.score[1 - me];
    let s = a > b ? 'W' : a < b ? 'L' : 'D';
    if (f.res.pens) s = winnerOf(f) === cs.cup.user ? 'W P' : 'L P';
    else if (f.res.et) s += ' AET';
    return s;
  }

  /** All the fixtures of the round in play (or the last one): results so far. */
  function roundPane(ui, x0, y0, x1, y1) {
    const L = ui.layer, cup = cs.cup;
    const ri = cup.finished ? cup.rounds.length - 1 : cup.cur;
    const r = cup.rounds[ri];
    pane(L, x0, y0, x1, y1, { title: r ? `THIS ROUND - ${ROUND_TITLES[r.key]}` : 'THIS ROUND' });
    if (!r) return;
    if (ri > 0 || cup.finished) link(ui, 'cup:lastres', x1 - 4 - tw('LAST RESULTS'), y0 + 2, 'LAST RESULTS', { group: 'round', fire: () => v.showResults('cuphub'), help: 'THE RESULTS OF THE LAST ROUND' });
    const fx = r.fixtures, colW = ((x1 - x0 - 10) / 2) | 0, per = Math.max(1, ((y1 - y0 - 16) / 9) | 0);
    fx.forEach((f, i) => {
      const col = (i / per) | 0, row = i % per;
      if (col > 1) return;
      const x = x0 + 6 + col * colW, y = y0 + 15 + row * 9;
      const me = f.home === cup.user || f.away === cup.user;
      if (!r.ko) T(L, GROUP_LETTERS[f.group], x, y, C.HI);
      const ink = (c) => (v.isUser(c) ? C.Y : winnerOf(f) && winnerOf(f) !== c ? C.GR : me ? C.Y : C.W);
      T(L, f.home, x + 10, y, ink(f.home));
      TC(L, f.res ? scoreText(f) : 'V', x + 10 + 18 + 14, y, f.res ? C.W : C.GR);
      T(L, f.away, x + 10 + 18 + 28, y, ink(f.away));
      if (noteText(f)) T(L, noteText(f), x + 10 + 18 + 50, y, C.GR);
    });
  }

  function scorersPane(ui, x0, y0, x1, y1) {
    const L = ui.layer, cup = cs.cup, teams = v.teams();
    const r = ui.region('cup:scorers', x0, y0, x1, y1, { group: 'side', fire: () => v.to('cupscorers'), help: 'THE TOP SCORERS OF THE CUP', ring: 'box' });
    pane(L, x0, y0, x1, y1, { title: 'TOP SCORERS', band: r.hover ? C.GA : C.HI });
    const n = Math.max(1, ((y1 - y0 - 14) / 9) | 0);
    const list = topScorers(cup, n);
    if (!list.length) TC(L, 'NO GOALS YET', (x0 + x1) >> 1, y0 + 18, C.GR);
    list.forEach((s, i) => {
      const y = y0 + 14 + 9 * i, [a, b] = nationInks(teams, s.code);
      kitChip(L, x0 + 5, y, a, b);
      T(L, fit(s.name, x1 - x0 - 50), x0 + 16, y, v.isUser(s.code) ? C.Y : C.W);
      TR(L, String(s.goals), x1 - 5, y, C.Y);
    });
  }

  function squadPane(ui, x0, y0, x1, y1) {
    const L = ui.layer, cup = cs.cup;
    const team = v.teams().find((t) => t.code === cup.user);
    const r = ui.region('cup:squad', x0, y0, x1, y1, { group: 'side', fire: () => v.to('cupsquad'), help: 'SQUAD STATUS: FORM, FITNESS AND INJURIES', ring: 'box' });
    pane(L, x0, y0, x1, y1, { title: 'SQUAD CONDITION', band: r.hover ? C.GA : C.HI });
    if (!team) return;
    setCupSquad(cup, team);
    const ps = applyCupCondition(cup, team).players;
    const xi = ps.filter((p) => p.starter);
    const fit0 = xi.length ? Math.round(100 * xi.reduce((s, p) => s + (1 - (p.cupFat || 0)), 0) / xi.length) : 100;
    const inj = ps.filter((p) => p.cupInj > 0);
    const form = xi.reduce((s, p) => s + (p.cupForm | 0), 0);
    T(L, 'XI FITNESS', x0 + 5, y0 + 15, C.GR);
    meter(L, x0 + 70, y0 + 16, x1 - x0 - 108, fit0 / 100, fit0 < 70 ? C.R : fit0 < 85 ? C.Y : C.GA);
    TR(L, `${fit0}%`, x1 - 5, y0 + 15, C.W);
    T(L, 'INJURED', x0 + 5, y0 + 26, C.GR);
    T(L, inj.length ? fit(inj.map((p) => p.short || p.name).join(', '), x1 - x0 - 75) : 'NONE', x0 + 70, y0 + 26, inj.length ? C.R : C.W);
    if (y1 - y0 > 44) { T(L, 'XI FORM', x0 + 5, y0 + 37, C.GR); T(L, form > 1 ? 'GOOD' : form < -1 ? 'POOR' : 'NORMAL', x0 + 70, y0 + 37, form > 1 ? C.Y : form < -1 ? C.R : C.W); }
  }

  function draw(ui, uctx) {
    const cup = cs.cup;
    if (!cup) { cupFrame(ui, uctx, cs, 'cuphub'); return; }
    const rect = cupFrame(ui, uctx, cs, 'cuphub');
    const compact = uctx.mode === 'compact';
    const X0 = rect.x0 + 3, X1 = rect.x1 - 4, Y0 = rect.y0 + 3, Y1 = rect.y1 - 3;
    if (compact) {
      const nmH = Math.min(96, Math.max(80, ((Y1 - Y0) * 0.5) | 0));
      matchPane(ui, X0, Y0, X1, Y0 + nmH, true);
      const y0 = Y0 + nmH + 5, mid = (X0 + X1) >> 1;
      groupPane(ui, X0, y0, mid - 3, Y1);
      yourCup(ui, mid + 3, y0, X1, Y1);
      return;
    }
    const lw = Math.round((X1 - X0) * 0.56), LX1 = X0 + lw, RX0 = LX1 + 6;
    const nmH = 124;
    matchPane(ui, X0, Y0, LX1, Y0 + nmH, false);
    const ycH = 11 + 13 + 7 * 9 + 4;
    yourCup(ui, X0, Y0 + nmH + 5, LX1, Y0 + nmH + 5 + ycH);
    roundPane(ui, X0, Y0 + nmH + 10 + ycH, LX1, Y1);
    const gH = 72;
    groupPane(ui, RX0, Y0, X1, Y0 + gH);
    const playing = cupStatus(cup) === 'playing' && !v.guest();
    const sqH = playing ? 48 : 0;
    scorersPane(ui, RX0, Y0 + gH + 5, X1, Y1 - (playing ? sqH + 5 : 0));
    if (playing) squadPane(ui, RX0, Y1 - sqH, X1, Y1);

  }

  return { id: 'cuphub', draw };
}

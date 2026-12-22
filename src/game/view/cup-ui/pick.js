// cup-ui/pick.js — U21 G2: CHOOSE YOUR NATION (v2). Region tabs (ALL / EUROPE / SOUTH AMERICA /
// N+C AMERICA / AFRICA / ASIA + OCEANIA), a sortable table of the nations (kit chip, code, name,
// region, stars, ATT MID DEF GK, rating) with RANDOM as the first row, and a detail pane (badge in
// kit colours, home / away kit figures drawn by the UI, rating bars, PICK). The selection is the
// legacy cs.pick (0 = RANDOM, k = list()[k - 1]); PICK = cs.newCup(code) as the legacy screen.

import { r100 } from '../../r100.js';   // U65: ratings shown 1-100
import { pane, badge, figure, meter } from '../../ui/kit.js';
import { button, table, tabs, sortRows } from '../../ui/widgets.js';
import { teamRating, asciiName } from '../../cup.js';
import { C, T, TR, TC, tw, fit, fillRect, plainFrame, kitInks, kitFigure, kitChip, tierStars } from './common.js';

const REGIONS = [
  { id: null, label: 'ALL' }, { id: 'EUR', label: 'EUROPE' }, { id: 'SAM', label: 'S. AMERICA' },
  { id: 'NCA', label: 'N+C AMERICA' }, { id: 'AFR', label: 'AFRICA' }, { id: 'ASI', label: 'ASIA+OCEANIA' },
];
const REGION_SHORT = { EUR: 'EUR', SAM: 'SAM', NCA: 'NCA', AFR: 'AFR', ASI: 'ASI' };

const OVR_KEYS = { GK: ['keeping', 'positioning', 'speed'], DF: ['tackling', 'positioning', 'heading', 'speed'], MF: ['passing', 'vision', 'dribbling', 'endurance'], FW: ['shooting', 'speed', 'dribbling', 'heading'] };
/** Player rating 10..100 from the position's stats (the team editor's OVR). */
export function playerOvr(p) {
  const ks = OVR_KEYS[p.pos] || OVR_KEYS.MF;
  return Math.round(10 * ks.reduce((a, k) => a + (p[k] ?? 5), 0) / ks.length);
}
/** The 5 best starters. */
function keyPlayers(t) {
  return (t.players || []).filter((p) => p.starter).map((p) => ({ ...p, ovr: playerOvr(p) })).sort((a, b) => b.ovr - a.ovr || a.num - b.num).slice(0, 5);
}

export function createCupPick(cs) {
  const v = cs.v2;
  const st = { region: 0, sort: { key: 'ovr', dir: -1 }, memo: null, memoSrc: null, gen: -1, scrolled: false };

  /** Rows of every nation (memo by the team list): ratings are computed once. */
  function allRows() {
    const teams = v.teams();
    if (st.memoSrc === teams && st.memo) return st.memo;
    const rows = teams.map((t, i) => {
      const r = teamRating(t);
      const [a, b] = kitInks(t.kits?.home);
      return { k: i + 1, code: t.code, name: asciiName(t.name), region: t.region || 'EUR', tier: t.tier || 3, stars: tierStars(t.tier), att: r.att, mid: r.mid, def: r.def, gk: r.gk, ovr: r.ovr, a, b, team: t };
    });
    st.memo = rows; st.memoSrc = teams;
    return rows;
  }
  const RANDOM_ROW = Object.freeze({ k: 0, code: 'RND', name: 'RANDOM NATION', region: '', stars: 0, ovr: -1, random: true });

  function rows() {
    const reg = REGIONS[st.region].id;
    const list = allRows().filter((r) => !reg || r.region === reg);
    return [RANDOM_ROW, ...sortRows(list, COLS_SORT, st.sort)];
  }
  const COLS_SORT = [
    { key: 'code' }, { key: 'name' }, { key: 'region' }, { key: 'stars' }, { key: 'att' }, { key: 'mid' }, { key: 'def' }, { key: 'gk' }, { key: 'ovr' },
  ];

  function pick(k) { cs.pick = k; }
  const pickNow = () => v.newCup(v.pickCode(cs.pick));

  function detail(ui, x0, y0, x1, y1, compact) {
    const L = ui.layer;
    const k = cs.pick, t = k > 0 ? v.teams()[k - 1] : null;
    const cx = (x0 + x1) >> 1;
    pane(L, x0, y0, x1, y1, { title: t ? 'NATION' : 'RANDOM', right: cs.newMode === 2 ? '2 PLAYERS CO-OP' : cs.newMode === 'online' ? 'ONLINE CO-OP' : '1 PLAYER', rightInk: C.CY });
    const by = y1 - 18;
    if (!t) {
      TC(L, '?', cx, y0 + 26, C.Y, { scale: 3 });
      TC(L, 'A NATION PICKED FOR YOU', cx, y0 + 56, C.GR);
      TC(L, 'BY THE LUCK OF THE DRAW', cx, y0 + 66, C.GR);
    } else {
      const r = allRows()[k - 1];
      const bk = compact ? 1 : 2;
      badge(L, x0 + 6, y0 + 15, t.code, r.b, r.a, bk);
      const tx = x0 + 12 + 21 * bk;
      T(L, fit(r.name, x1 - tx - 4), tx, y0 + 16, C.W, compact ? undefined : { scale: 1 });
      T(L, fit(v.REGION_NAMES[t.region] || '', x1 - tx - 4), tx, y0 + 26, C.GR);
      for (let s = 0; s < 5; s++) fillRect(L, tx + 7 * s, y0 + 37, tx + 4 + 7 * s, y0 + 41, s < r.stars ? C.Y : C.HI);
      let y = y0 + 19 + 16 * bk;
      // kit figures (home / away) in UI inks
      const figs = [['HOME', t.kits?.home], ['AWAY', t.kits?.away]].filter((f) => f[1]);
      const fk = compact ? 2 : 3, fw = 7 * fk;
      const gap = compact ? 30 : 46;
      let fx = cx - ((figs.length * fw + (figs.length - 1) * gap) >> 1);
      for (const [lab, kit] of figs) {
        fillRect(L, fx - 4, y - 2, fx + fw + 3, y + 12 * fk + 2, C.LO);
        figure(L, fx, y, fk, kitFigure(kit));
        TC(L, lab, fx + (fw >> 1), y + 12 * fk + 5, C.GR);
        fx += fw + gap;
      }
      y += 12 * fk + 16;
      // ratings
      const bars = [['ATTACK', r.att], ['MIDFIELD', r.mid], ['DEFENCE', r.def], ['KEEPER', r.gk]];
      const bw = x1 - x0 - 90;
      for (const [lab, val] of bars) {
        if (y + 8 > by - 4) break;
        T(L, lab, x0 + 6, y, C.GR);
        meter(L, x0 + 62, y + 1, bw, val / 10, val >= 7 ? C.Y : C.W, 5);
        TR(L, r100(val), x1 - 5, y, C.W);
        y += compact ? 9 : 11;
      }
      // key players: the best starters by their position's stats
      if (y + 30 < by - 4) {
        y += 4;
        T(L, 'KEY PLAYERS', x0 + 6, y, C.CY); y += 11;
        for (const p of keyPlayers(t)) {
          if (y + 8 > by - 6) break;
          T(L, p.pos, x0 + 6, y, C.GR);
          T(L, fit(asciiName(p.shortAscii || p.short || p.name), x1 - x0 - 60), x0 + 26, y, C.W);
          TR(L, String(p.ovr), x1 - 5, y, p.ovr >= 75 ? C.Y : C.W);
          y += 9;
        }
      }
    }
    const pw = x1 - x0 - 12;
    button(ui, 'pick:go', x0 + 6, by, t ? `PICK ${t.code}` : 'PICK RANDOM', { w: pw, kind: 'primary', group: 'pick', fire: pickNow, help: 'MAKE THE DRAW WITH THIS NATION', ring: 'box' });
  }

  function draw(ui, uctx) {
    if (st.gen !== cs.pickGen) { st.gen = cs.pickGen; st.scrolled = false; v.clearFigures(); }   // entered: the legacy 3D kit figures off (the UI draws its own)
    const sub = cs.newMode === 2 ? '2 PLAYERS CO-OP' : cs.newMode === 'online' ? 'ONLINE CO-OP' : '1 PLAYER';
    const r = plainFrame(ui, uctx, { title: 'CHOOSE YOUR NATION', sub: `NEW CUP - ${sub}` });
    const L = ui.layer, compact = uctx.mode === 'compact';
    const X0 = r.x0 + 4, X1 = r.x1 - 4, Y0 = r.y0 + 4, Y1 = r.y1 - 3;
    const dw = compact ? 156 : 200;
    const TX1 = X1 - dw - 6;
    const labels = compact ? REGIONS.map((x) => (x.id ? REGION_SHORT[x.id] : 'ALL')) : REGIONS.map((x) => x.label);
    tabs(ui, 'pick:region', X0, Y0, labels, st.region, (i) => { st.region = i; }, { group: 'region', tips: REGIONS.map((x) => [x.id ? v.REGION_NAMES[x.id] : 'ALL NATIONS']) });
    const rs = rows();
    TR(L, `${rs.length - 1} NATIONS`, TX1, Y0 + 3, C.GR);
    const sel = rs.findIndex((x) => x.k === cs.pick);
    const wide = !compact;
    const cols = [
      { key: 'kit', label: '', w: 12 },
      { key: 'code', label: 'CODE', w: 30, sort: 'asc', ink: (x) => (x.random ? C.CY : C.W) },
      { key: 'name', label: 'NATION', w: Math.max(70, (TX1 - X0) - (wide ? 308 : 168)), sort: 'asc', ink: (x) => (x.random ? C.CY : C.W) },
      ...(wide ? [{ key: 'region', label: 'REG', w: 30, sort: 'asc', ink: C.GR }] : []),
      { key: 'stars', label: 'TIER', w: 34, sort: 'desc', fmt: () => '', headTip: ['TIER', { s: 'STARS: HOW STRONG THE NATION IS', ink: C.BR }] },
      ...(wide ? ['att', 'mid', 'def', 'gk'].map((k) => ({ key: k, label: k.toUpperCase(), w: 32, align: 'r', sort: 'desc', fmt: (x) => (x.random ? '' : r100(x[k])), ink: (x) => (x[k] >= 7 ? C.Y : C.GR) })) : []),
      { key: 'ovr', label: 'RATING', w: 56, align: 'r', sort: 'desc', fmt: (x) => (x.random ? '?' : r100(x.ovr)), ink: (x) => (x.random ? C.CY : x.ovr >= 7 ? C.Y : C.W),
        headTip: ['RATING', { s: 'THE STARTING XI: ATTACK, MIDFIELD, DEFENCE, KEEPER', ink: C.BR }] },
    ];
    const res = table(ui, 'pick:list', [X0, Y0 + 15, TX1, Y1], {
      columns: cols, rows: rs, rowKey: (x) => x.code, sort: st.sort, onSort: (key, dir) => { st.sort = { key, dir }; },
      selected: sel, onSelect: (x) => pick(x.k), onFire: (x) => { pick(x.k); pickNow(); },
      rowTip: (x) => (x.random ? ['RANDOM', { s: 'A NATION PICKED BY THE DRAW', ink: C.BR }] : [x.name, { s: `${v.REGION_NAMES[x.region] || ''} - RATING ${r100(x.ovr)}`, ink: C.BR }]),
      rowHelp: () => 'CLICK: SELECT - AGAIN OR ENTER: PICK AND MAKE THE DRAW',
      rowCtx: (x) => [{ label: x.random ? 'PICK RANDOM' : `PICK ${x.code}`, run: () => { pick(x.k); pickNow(); } }, { label: 'SHOW DETAILS', run: () => pick(x.k) }],
    });
    // kit chips + tier stars in their columns
    let sx = X0 + 6; const starX = (() => { let x = X0 + 6; for (const c of cols) { if (c.key === 'stars') return x; x += c.w; } return x; })();
    for (let k = 0; k < res.count; k++) {
      const x = rs[res.first + k], y = Y0 + 15 + 13 + 2 + k * 9;
      if (x.random) { T(L, '?', sx + 1, y, C.CY); continue; }
      kitChip(L, sx, y, x.a, x.b);
      for (let s = 0; s < x.stars; s++) fillRect(L, starX + 5 * s, y + 2, starX + 3 + 5 * s, y + 5, C.Y);
    }
    // keep the selection in view the first time
    if (!st.scrolled && sel >= 0) { st.scrolled = true; ui.scrollTo('pick:list:scroll', sel * 9, sel * 9 + 8); ui.focus(`pick:list:r:${rs[sel].code}`); }
    detail(ui, X1 - dw, Y0, X1, Y1, compact);
    void sx;
  }
  function event(ev) {
    if (ev.type === 'pause') { pickNow(); return true; }
    return false;
  }
  return { id: 'cupteam', draw, event, state: st, rows };
}

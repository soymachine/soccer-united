// menus-ui/teams.js — U21 G1: the v2 team select (VS CPU, PLAYER MODE, LOCAL 2 PLAYERS, ONLINE).
// Two side panels: the real kit figure (the 3D renderer through a HOLE + a hud-pass zoom window
// placed by the scene: uctx.figWin; a kit-colour UI figure without it), badge, name, strength,
// HOME / AWAY kit, ◀ ▶ neighbours, a scrolling list of every team (click = pick), READY / CHANGE.
// Keys and pads keep the legacy model exactly (no focusable regions: every key event falls through
// to menus.js teamsInput: ◀▶ team, ▲▼ kit, FIRE ready, START quick start, local 2P by device;
// online each side drives its own panel); the pointer acts through the same functions.

import { C, chrome, centreX, hexRGB, arrowBtn, ptrButton, T, TR, TC, fit, fillRect, strokeRect, NS } from './common.js';
import { pane, badge, figure, tab as kTab } from '../../ui/kit.js';
import { vscroll } from '../../ui/widgets.js';
import { nearestUI } from '../../ui/palette.js';
import { HOLE } from '../../../engine/render/font.js';

const kitInks = (k) => (k ? { shirt: nearestUI(hexRGB(k.shirt)), shorts: nearestUI(hexRGB(k.shorts)), socks: nearestUI(hexRGB(k.socks || k.shirt)) } : { shirt: C.W, shorts: C.W, socks: C.W });

export function createTeams(m, api) {
  const ts = api.ts;
  const mod = { id: 'teams', draw, event: () => false, ui: null };
  /** Redraw when the selection changes outside an event (CPU walk, the online peer, blinking labels). */
  mod.sig = () => `${ts.idx[0]},${ts.idx[1]},${ts.kit[0]},${ts.kit[1]},${+ts.locked[0]}${+ts.locked[1]}${ts.focus},${ts.cpuAnim > 0},${(m.t >> 4) & 1},${m.t - ts.clashT < 60}`;

  function titleOf() {
    return ts.online?.solo ? (ts.online.coop ? 'CO-OP PLAYER MODE' : 'ONLINE PLAYER MODE') : ts.online?.coop ? 'CO-OP: CHOOSE TEAMS' : ts.solo ? 'PLAYER MODE' : ts.mode === 'local2' ? 'LOCAL 2 PLAYERS' : ts.online ? 'ONLINE: CHOOSE TEAMS' : 'CHOOSE TEAMS';
  }
  function hintsFor(d) {
    const meLocked = ts.online && ts.locked[api.mySide()];
    if (meLocked) return d === 'pad' ? [['B', 'CHANGE', 'pad']] : [['ESC', 'CHANGE']];
    if (d === 'pad') return [['◀▶', 'TEAM', 'pad'], ['▲▼', 'KIT', 'pad'], ['A', 'READY', 'pad'], ['START', 'QUICK', 'pad'], ['B', 'BACK', 'pad']];
    if (d === 'key') return ts.mode === 'local2' ? (api.defaultKeys() ? [['ARROWS SPACE', 'P1'], ['WASD F', 'P2'], ['P', 'QUICK START']] : [['KEYS', 'SEE CONTROLS']]) : [['◀▶', 'TEAM'], ['▲▼', 'KIT'], ['ENTER', 'READY'], ['P', 'QUICK START'], ['ESC', 'BACK']];
    if (d === 'touch') return [['TAP', 'PICK', 'touch']];
    return [['CLICK', 'PICK', 'mouse'], ['WHEEL', 'SCROLL', 'mouse']];
  }

  function draw(ui, uctx) {
    mod.ui = ui;
    const L = ui.layer, compact = uctx.mode === 'compact';
    const rect = chrome(ui, uctx, {
      crumbs: ['PLAY', titleOf()], back: () => m.handle({ type: 'back' }), hints: hintsFor,
      right: ts.online ? { s: ts.online.role === 'host' ? 'ONLINE: HOST' : 'ONLINE: GUEST', ink: C.CY } : null,
    });
    const [x0, x1] = centreX(rect, compact ? 620 : 620, compact ? 2 : 6);
    const top = rect.y0 + (compact ? 3 : 6), bot = rect.y1 - (compact ? 14 : 20);
    const vsW = compact ? 18 : 28;
    const pw = ((x1 - x0 + 1 - vsW) / 2) | 0;
    for (let side = 0; side < 2; side++) {
      const px0 = side ? x1 - pw + 1 : x0;
      drawSide(ui, uctx, side, px0, top, px0 + pw - 1, bot, compact);
    }
    TC(L, 'VS', (x0 + x1) >> 1, ((top + bot) >> 1) - 8, C.R, { scale: 2, outline: C.K, shadow: -1 });
    // bottom line: the pitch of the coming match, online state
    const by = bot + (compact ? 3 : 6);
    T(L, fit(api.pitchLine(), (x1 - x0) >> 1), x0 + 2, by, C.GR);
    if (ts.online) {
      const me = api.mySide(), meL = ts.locked[me], otL = ts.locked[1 - me];
      const s = meL ? (otL ? 'STARTING...' : `WAITING FOR ${ts.online.coop ? 'YOUR FRIEND' : 'THE OPPONENT'}`) : ts.online.coop && me ? 'YOU PICK THE CPU TEAM' : 'PICK YOUR TEAM, THEN READY';
      TR(L, s, x1 - 2, by, meL ? C.Y : C.W);
    } else if (ts.mode === 'cpu' && ts.locked[0] && !ts.locked[1]) TR(L, ts.cpuAnim > 0 ? 'THE CPU IS CHOOSING...' : 'CPU TEAM: KEEP IT OR CHANGE IT', x1 - 2, by, C.W);
  }

  function sideLabel(side) {
    const coop = !!ts.online?.coop;
    const cpu = (ts.mode === 'cpu' || coop) && side === 1;
    return { lab: coop ? (side ? 'CPU' : 'P1+P2') : cpu ? 'CPU' : side ? 'P2' : 'P1', cpu };
  }

  function drawSide(ui, uctx, side, x0, y0, x1, y1, compact) {
    const L = ui.layer, list = api.list(), team = list[ts.idx[side]];
    const U = api.U(), ink = U[side] ?? C.W;
    const locked = ts.locked[side], can = api.teamsCanEdit(side);
    const { lab, cpu } = sideLabel(side);
    const focused = ts.mode !== 'local2' && ts.focus === side && !locked;
    const you = ts.online && ts.online.role === (side ? 'guest' : 'host');
    pane(L, x0, y0, x1, y1, {
      title: lab + (you ? '  (YOU)' : ''), titleInk: cpu ? C.GR : ink,
      right: locked ? 'READY' : focused && !ts.online ? 'CHOOSING' : '', rightInk: locked ? ink : C.W,
      border: locked ? ink : focused ? C.W : C.HI,
    });
    if (!team) return;
    const kit = team.kits?.[ts.kit[side]] || team.kits?.home;
    const inks = kitInks(kit);
    // ---- the kit figure box
    const fw = compact ? 62 : 100, fh = compact ? 74 : 104;
    const fx0 = x0 + 6, fy0 = y0 + 15, fx1 = fx0 + fw - 1, fy1 = fy0 + fh - 1;
    fillRect(L, fx0, fy0, fx1, fy1, C.LO); strokeRect(L, fx0 - 1, fy0 - 1, fx1 + 1, fy1 + 1, C.K);
    const hole = uctx.figWin ? uctx.figWin(side, fx0, fy0, fx1, fy1) : null;
    if (hole) fillRect(L, hole[0], hole[1], hole[2], hole[3], HOLE);
    else { const k = compact ? 4 : 6; figure(L, ((fx0 + fx1) >> 1) - ((7 * k) >> 1), fy0 + ((fh - 12 * k) >> 1), k, inks); }
    const figSt = ui.region(`tm:fig:${side}`, fx0, fy0, fx1, fy1, { focus: false, fire: can ? () => api.teamsEv(side, 'fire') : null, tip: can ? ['READY WITH THIS TEAM'] : null });
    if (figSt.hover && can) strokeRect(L, fx0 - 1, fy0 - 1, fx1 + 1, fy1 + 1, C.Y);
    // ---- info column
    const ix = fx1 + 8, iw = x1 - 6 - ix;
    let y = fy0;
    const bk = compact ? 1 : 2;
    badge(L, ix, y, '', inks.shorts === inks.shirt ? C.K : inks.shorts, inks.shirt, bk);
    T(L, team.code, ix + 21 * bk + 6, y + (compact ? 4 : 6), C.W, { scale: compact ? 1 : 2 });
    {   // ◀ ▶ the neighbours in the list (= the legacy ◀▶ keys)
      const n = list.length, i = ts.idx[side], pr = list[(i - 1 + n) % n], nx = list[(i + 1) % n];
      const ay = y + (compact ? 1 : 6);
      arrowBtn(ui, `tm:prev:${side}`, x1 - 36, ay, -1, () => api.teamsEv(side, 'left'), { off: !can, tip: [`◀ ${pr?.name?.toUpperCase() || ''}`] });
      arrowBtn(ui, `tm:next:${side}`, x1 - 19, ay, 1, () => api.teamsEv(side, 'right'), { off: !can, tip: [`${nx?.name?.toUpperCase() || ''} ▶`] });
    }
    y += compact ? 18 : 34;
    T(L, fit(team.name.toUpperCase(), iw), ix, y, C.W); y += 11;
    const pips = Math.max(1, 6 - (team.tier || 3));
    T(L, 'STRENGTH', ix, y, C.GR);
    for (let k = 0; k < 5; k++) { const sx = ix + (compact ? 52 : 56) + 8 * k; fillRect(L, sx, y + 1, sx + 5, y + 6, k < pips ? C.Y : C.HI); }
    y += compact ? 12 : 15;
    // kit tabs
    if (!compact) { T(L, 'KIT', ix, y + 2, C.GR); }
    let tx = ix + (compact ? 0 : 26);
    for (const kk of ['home', 'away']) {
      const has = !!team.kits?.[kk];
      const on = ts.kit[side] === kk;
      const w = 40;
      const st = ui.region(`tm:kit:${side}:${kk}`, tx, y, tx + w, y + 11, {
        focus: false, fire: can && has && !on ? () => api.teamsEv(side, 'down') : null,
        tip: has ? [`${kk.toUpperCase()} KIT`, { s: '▲▼ CHANGES IT', ink: C.GR }] : ['NO AWAY KIT'], cursor: can && has && !on ? 'hand' : 'arrow',
      });
      kTab(L, tx, y, has ? kk.toUpperCase() : '-', { on, hover: st.hover && !on && can, h: 11 });
      tx += w + 4;
    }
    y += compact ? 15 : 17;
    if (side === 1 && m.t - ts.clashT < 60) T(L, fit('KIT CHANGED: COLOURS CLASH', iw), ix, y, U[0] ?? C.Y);
    // ---- READY / CHANGE
    const rby = fy1 - 13;
    if (locked) {
      const canBack = ts.online ? side === api.mySide() : ts.mode === 'local2' || side === ts.focus || (ts.mode === 'cpu' && side === 0 && ts.focus === 1);
      ptrButton(ui, `tm:chg:${side}`, x1 - 70, rby, 'CHANGE', { w: 64, disabled: !canBack, fire: () => api.teamsEv(side, 'back'), tip: ['CHOOSE AGAIN'] });
    } else ptrButton(ui, `tm:ready:${side}`, x1 - 70, rby, 'READY', { w: 64, kind: 'primary', disabled: !can, fire: () => api.teamsEv(side, 'fire'), tip: can ? ['LOCK THIS TEAM'] : ['NOT YOUR SIDE'] });
    if (locked) TC(L, 'READY', (fx0 + fx1) >> 1, fy1 - 10, ink, { outline: C.K, shadow: -1 });
    // ---- the team list
    const ly0 = fy1 + 6, ly1 = y1 - 4, lx0 = x0 + 4, lx1 = x1 - 4;
    const rowH = compact ? 9 : 10;
    const sid = `tm:list:${side}`;
    const s = ui.scroll(sid, [lx0, ly0, lx1 - 8, ly1], list.length * rowH, rowH);
    fillRect(L, lx0, ly0, lx1, ly1, C.LO);
    // keep the chosen team in view when it changes by keys / CPU walk
    const sel = ts.idx[side];
    if (mod[`last${side}`] !== sel) { mod[`last${side}`] = sel; ui.scrollTo(sid, sel * rowH, sel * rowH + rowH - 1); }
    const first = (s.top / rowH) | 0, vis = Math.floor((ly1 - ly0 + 1) / rowH);
    const other = ts.idx[1 - side];
    for (let r = 0; r < vis; r++) {
      const i = first + r; if (i >= list.length) break;
      const t = list[i], ry = ly0 + r * rowH;
      const off = i === other || !!t.remote;
      const st = ui.region(`tm:row:${side}:${i}`, lx0, ry, lx1 - 9, ry + rowH - 1, {
        focus: false, scroll: sid, fire: can && !off ? () => api.pickTeam(side, i) : null,
        tip: off ? [t.name.toUpperCase(), { s: i === other ? 'THE OTHER SIDE HAS IT' : 'NOT AVAILABLE', ink: C.GR }] : null,
        help: `${t.name.toUpperCase()} - STRENGTH ${Math.max(1, 6 - (t.tier || 3))}/5`, cursor: can && !off ? 'hand' : 'arrow',
      });
      const on = i === sel;
      if (on) fillRect(L, lx0, ry, lx1 - 9, ry + rowH - 1, locked ? C.HI : C.P);
      else if (st.hover && can && !off) fillRect(L, lx0, ry, lx1 - 9, ry + rowH - 1, C.HI);
      else if (i & 1) fillRect(L, lx0, ry, lx1 - 9, ry + rowH - 1, C.K);
      const ty = ry + ((rowH - 7) >> 1);
      if (on) fillRect(L, lx0, ry, lx0 + 1, ry + rowH - 1, ink);
      T(L, t.code, lx0 + 5, ty, off ? C.HI : on ? ink : C.W, NS);
      T(L, fit(t.name.toUpperCase(), lx1 - lx0 - 80), lx0 + 30, ty, off ? C.HI : on ? C.W : C.GR, NS);
      const p = Math.max(1, 6 - (t.tier || 3));
      for (let k = 0; k < 5; k++) { const sx = lx1 - 44 + 6 * k; fillRect(L, sx, ty + 2, sx + 3, ty + 5, k < p ? (off ? C.HI : C.Y) : C.HI); }
    }
    if (s.max > 0) vscroll(ui, sid, lx1 - 7, ly0, ly1);
  }
  return mod;
}

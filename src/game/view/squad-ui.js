// squad-ui.js — U21 S: the v2 SQUAD / TACTIC screen on the 640×360 UI layer (UI-U21.md §6.1 row S;
// proposal A's list + pitch board + player card, with proposal C's bench card strip). It is the
// same screen everywhere view/squad.js opens: before a match (friendly, cup, manager), the manager
// hub's TACTIC edit and the in-match pause (substitutions at stoppages, online included).
//
// A VIEW over the legacy screen's state (D-U21-S-1): it reads `sq.cfg` / `sq.xi` / `sq.bench` and
// edits only through sq.move / sq.ops (squad.js), so result(), onDone and onBack are exactly the
// legacy ones (tests/u21-squad-ui.test.mjs drives both on the same inputs and compares result()).
//
// Pages (tabs): SQUAD (list + board + card + bench strip; drag between list / board / bench to swap
// or substitute), TACTIC (preset, formation, the 8 team settings, AUTO ADJ; board with back line
// and press zone; team fit / profile / help), ROLES (each slot's role, every role's fit for the
// player), ORDERS (role + personal orders of one player). Context menu on any player (right click,
// long press, pad X / M): SWAP WITH…, SUB ON / OFF…, SET ROLE…, ORDERS…, VIEW CARD. Keys / pad:
// arrows move, FIRE selects then picks up (carry: arrows choose a target, FIRE drops, ESC cancels),
// ◀▶ on a starter = role, TAB / LB RB = panel, PG UP / PG DN (pad LT / RT) = page, Y = AUTO,
// P / START = PLAY (APPLY in the pause), ESC / B = back (the pause applies pending changes, as in
// the legacy screen). Full (640×360+): portrait board between the list and the card; compact
// (480×270+): landscape board, the card / list as a sub-view of the right pane.
//
//   const v2 = createSquadUi({ sq, api, env });   // sq = squad.js createSquad(), opened
//   v2.draw(ui, uctx);  v2.event(ev, res) → consumed   (scenes/game.js bridge, menus.registerV2)

import { traitOf } from '../traits.js';   // U83
import { outText } from '../cup.js';   // U73
import { r100 } from '../r100.js';   // U65: ratings shown 1-100
import { UI, nearestUI } from '../ui/palette.js';
import {
  T, TR, TC, tw, fit, fillRect, strokeRect, plot, pane, figure, attrBar, meter, miniPitch, card as kCard, CARD_SIZE, th,
  tab as kTab, dashed, hints as drawHints, hintsW, miniBadge, icon, NS, button as kButton, triangleH, ghostRect,
} from '../ui/kit.js';
import { button, hscroll, vscroll } from '../ui/widgets.js';
import { ICON } from '../ui/icons.js';
import { drawSmall, drawSmallC, foldAscii } from '../../engine/render/font3x5.js';
import { hexToRgb } from '../../engine/math/oklab.js';
import { ATTRS, AI_ONLY, CONTROLS, PERSONAL, attrOf } from './tactics-api.js';
import { slotPosIn, drawShirtK } from './board.js';
import { ATTR_WORD, AI_ONLY_USE } from './squad.js';
import { createTacBoard, boardLayout } from './tac-board.js';

const C = UI;
export const PAGES = Object.freeze([
  { id: 'squad', label: 'SQUAD', help: 'LINE-UP: DRAG PLAYERS TO SWAP OR SUBSTITUTE' },
  { id: 'tactic', label: 'TACTIC', help: 'PRESET, FORMATION AND THE TEAM SETTINGS' },
  { id: 'board', label: 'BOARD', help: 'DRAW WHERE EACH PLAYER STANDS IN ATTACK AND IN DEFENCE' },   // U66: view/tac-board.js
  { id: 'roles', label: 'ROLES', help: 'THE ROLE OF EACH POSITION AND HOW WELL HE FITS IT' },
  { id: 'orders', label: 'ORDERS', help: 'PERSONAL ORDERS OF EACH PLAYER' },
]);
const PAGE_IDS = PAGES.map((p) => p.id);
const BENCH_ORD = { GK: 0, DF: 1, MF: 2, FW: 3 };
const FORM_TXT = { '-2': '--', '-1': '-', 0: '=', 1: '+', 2: '++' };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lockText = { OFF: 'SUBBED OFF', RED: 'SENT OFF', INJ: 'INJURED', BAN: 'BANNED: RED CARD IN THE LAST MATCH' };
/** Word-wrap s into lines of at most w px (max lines; the last one cut with …). */
export function wrapText(s, w, max = 3) {
  const out = [];
  let line = '';
  for (const wd of String(s || '').split(/\s+/).filter(Boolean)) {
    const t = line ? `${line} ${wd}` : wd;
    if (tw(t) <= w) line = t; else { if (line) out.push(line); line = fit(wd, w); }
  }
  if (line) out.push(line);
  if (out.length > max) { out.length = max; out[max - 1] = fit(`${out[max - 1]} …`, w); }
  return out;
}

/** Layout rects for a layer W×H in mode 'full' | 'compact' and a page (pure; tests use it too). */
export function squadLayout(W, H, mode, page) {
  if (mode === 'compact') {
    const top = 13, tabsY = 15, y0 = 31, yb = H - 13;            // help line H-12..H-1
    const out = { mode, W, H, top, tabsY, y0, yb, help: H - 12 };
    if (page === 'squad') {
      const sy1 = yb - 1, sy0 = sy1 - 56;
      const y1 = sy0 - 3, bh = y1 - y0 + 1, bw = Math.min(Math.round(bh * 1.5), W - 210);
      out.board = { x0: 2, y0, x1: 2 + bw - 1, y1, landscape: true };
      out.pane = { x0: 2 + bw + 3, y0, x1: W - 3, y1 };
      out.strip = { x0: 2, y0: sy0, x1: W - 3, y1: sy1 };
    } else if (page === 'tactic') {
      const lw = Math.max(226, Math.min(260, W >> 1));
      out.list = { x0: 2, y0, x1: 2 + lw - 1, y1: yb - 2 };
      const px0 = 2 + lw + 3, bw = W - 3 - px0, bh = Math.min(Math.round(bw / 1.5), (yb - 2 - y0) - 64);
      out.board = { x0: px0, y0, x1: W - 3, y1: y0 + bh, landscape: true };
      out.pane = { x0: px0, y0: y0 + bh + 3, x1: W - 3, y1: yb - 2 };
    } else {
      const lw = Math.max(200, Math.min(240, (W * 0.45) | 0));
      out.list = { x0: 2, y0, x1: 2 + lw - 1, y1: yb - 2 };
      out.pane = { x0: 2 + lw + 3, y0, x1: W - 3, y1: yb - 2 };
    }
    return out;
  }
  const top = 17, tabsY = 20, y0 = 36, yb = H - 15;               // bottom bar H-14..H-1
  const out = { mode, W, H, top, tabsY, y0, yb, help: H - 14 };
  let y1 = yb - 2;
  if (page === 'squad') { out.strip = { x0: 3, y0: yb - 58, x1: W - 4, y1: yb - 2 }; out.stripLabel = yb - 69; y1 = yb - 72; }
  const lw = 232, bw = Math.min(200, Math.max(150, Math.round((y1 - y0) * 0.8)));
  out.list = { x0: 3, y0, x1: 3 + lw - 1, y1 };
  out.board = { x0: 3 + lw + 4, y0, x1: 3 + lw + 4 + bw - 1, y1, landscape: false };
  out.pane = { x0: out.board.x1 + 5, y0, x1: W - 4, y1 };
  return out;
}

export function createSquadUi({ sq, api, env = {} }) {
  const st = {
    cfg: null, page: 'squad', selNum: -1, slot: 0, sort: { key: null, dir: 1 }, sub: 'card', msgN: 0,
    watch: null, dragNum: -1, armed: -1, carryChecked: false, tkey: 'preset', irow: 0, lastPage: null, focusWant: null,
  };
  let ui = null, L = null, lay = null;
  const o = () => sq.cfg;
  const ops = () => sq.ops;
  const pause = () => ops().pause();
  const name = (p) => ops().upName(p);

  const board = createTacBoard({ sq, api, st, ui: () => ui, layer: () => L, lay: () => lay, kit, name, stepperBox, pageKeys, wrapText, storage: env.storage });
  // ---------------------------------------------------------------- state helpers
  function rowOf(num) {
    const c = o(); if (!c) return -1;
    const k = c.lineup.indexOf(num);
    if (k >= 0 && k < 11) return k;
    const j = sq.bench.findIndex((p) => p.num === num);
    return j >= 0 ? 11 + j : -1;
  }
  const playerOf = (num) => (o()?.team?.players || []).find((p) => p.num === num) || null;
  const selRow = () => rowOf(st.selNum);
  function sync() {
    const c = o();
    if (c === st.cfg) return;
    st.cfg = c;
    st.page = sq.tab === 'tactic' ? 'tactic' : 'squad';
    st.selNum = sq.xi[0]?.num ?? -1; st.slot = 0; st.sort = { key: null, dir: 1 }; st.sub = 'card';
    st.msgN = sq.msgN | 0; st.watch = null; st.dragNum = -1; st.armed = -1; st.tkey = 'preset'; st.irow = 0;
    st.focusWant = defaultFocusId();
    if (ui) ui.closeOverlays();
  }
  function defaultFocusId() {
    if (st.page === 'squad') return `sq:r:${sq.xi[0]?.num ?? -1}`;
    if (st.page === 'tactic') return 'sq:tc:preset';
    if (st.page === 'board') return 'tb:ph:0';
    return `sq:sl:${st.slot}`;
  }
  function setPage(p) {
    if (!PAGE_IDS.includes(p) || p === st.page) return;
    st.page = p; st.armed = -1; board.leave();
    ops().setTab(p === 'squad' ? 'squad' : 'tactic');
    if ((p === 'roles' || p === 'orders' || p === 'board') && selRow() >= 0 && selRow() < 11) st.slot = selRow();
    st.focusWant = defaultFocusId();
    if (ui) ui.closeOverlays();
  }
  const pageStep = (d) => setPage(PAGE_IDS[(PAGE_IDS.indexOf(st.page) + d + PAGE_IDS.length) % PAGE_IDS.length]);
  function select(num) { if (num != null && num >= 0) st.selNum = num; }

  // ---------------------------------------------------------------- inks
  const inkMemo = new Map();
  function inkHex(hex, fb) {
    if (!hex || typeof hex !== 'string') return fb;
    let i = inkMemo.get(hex);
    if (i != null) return i;
    const q = hexToRgb(hex).map((v) => clamp(Math.round(v / 16) * 16, 0, 240));
    try { i = env.ink?.(q); } catch { i = -1; }
    if (!(i >= 0)) i = nearestUI(q);
    inkMemo.set(hex, i);
    return i;
  }
  const lum = (hex) => { if (!hex) return 1; const c = hexToRgb(hex); return (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255; };
  function kit() {
    const c = o(), k = c.kit || c.team?.kits?.home || {}, gk = c.team?.gk || {};
    const sh = k.q12?.shirt || k.shirt || '#F0F0F0', gs = gk.q12 || gk.shirt || '#404040';
    return {
      shirt: inkHex(sh, C.W), shorts: inkHex(k.q12?.shorts || k.shorts, C.W), socks: inkHex(k.q12?.socks || k.socks, C.K),
      gk: inkHex(gs, C.GR), gkShorts: inkHex(gk.shorts, C.K), num: lum(sh) > 0.5 ? C.K : C.W, gkNum: lum(gs) > 0.5 ? C.K : C.W,
    };
  }

  // ---------------------------------------------------------------- moves (drag & drop, carry)
  function accept(srcNum, dstNum) {
    const a = rowOf(srcNum), b = rowOf(dstNum);
    if (a < 0 || b < 0 || a === b) return { ok: false, label: null };
    const why = sq.moveWhy(a, b);
    if (why) return { ok: false, label: why };
    return { ok: true, label: moveLabel(a, b) };
  }
  function moveLabel(a, b) {
    const pa = ops().playerAtRow(a), pb = ops().playerAtRow(b), f = sq.moveFits(a, b);
    if (a < 11 && b < 11) {
      const fa = f.find((q) => q.k === b), fb = f.find((q) => q.k === a);
      return `SWAP: ${name(pa)} ${fa ? fa.now | 0 : ''}% - ${name(pb)} ${fb ? fb.now | 0 : ''}%`;
    }
    const out = a < 11 ? pa : pb, inn = a < 11 ? pb : pa, q = f[0];
    return `SUB: ${name(inn)} ON FOR ${name(out)}${q ? `  FIT ${q.old | 0}>${q.now | 0}` : ''}`;
  }
  function doMove(srcNum, dstNum) {
    const a = rowOf(srcNum), b = rowOf(dstNum);
    if (a < 0 || b < 0) return;
    const label = sq.move(a, b) ? moveLabel0(a, b, srcNum, dstNum) : null;
    if (label && ui) ui.toast({ kind: 'done', lines: [label] });
    st.watch = null;
  }
  function moveLabel0(a, b, srcNum, dstNum) {
    const src = playerOf(srcNum), dst = playerOf(dstNum);
    if (a < 11 && b < 11) { select(srcNum); return `SWAPPED ${name(src)} AND ${name(dst)}`; }
    const inn = a < 11 ? dst : src, out = a < 11 ? src : dst;
    select(inn.num);
    return `${name(inn)} ON, ${name(out)} OFF`;
  }
  const dropFor = (num) => ({ accept: (p) => (p && p.num != null ? accept(p.num, num) : false), onDrop: (p) => doMove(p.num, num) });
  /** Drop target of a player (none for the player being dragged: his other row / token / card). */
  const dropOf = (num) => (st.dragNum === num && (ui.dragMode === 'mouse' || ui.dragMode === 'carry') ? null : dropFor(num));
  const dragFor = (num) => () => { st.dragNum = num; st.armed = -1; st.carryChecked = false; return { num }; };
  /** Fit previews while a drag / carry hovers an accepting target: slot k → { old, now }. */
  function preview() {
    if (!ui || (ui.dragMode !== 'mouse' && ui.dragMode !== 'carry') || ui.dragOver == null || st.dragNum < 0) return null;
    const m = /^sq:[rtb]:(\d+)$/.exec(String(ui.dragOver));
    if (!m) return null;
    const a = rowOf(st.dragNum), b = rowOf(+m[1]);
    if (a < 0 || b < 0 || sq.moveWhy(a, b)) return null;
    const out = new Map();
    for (const f of sq.moveFits(a, b)) out.set(f.k, f);
    return out;
  }
  function subsBlocked() { return pause() && o().subs && ops().subsLeft() <= 0; }

  // ---------------------------------------------------------------- context menu
  function ctxFor(num) {
    return (r) => {
      const row = rowOf(num), p = playerOf(num); if (!p || row < 0) return null;
      select(num);
      const starter = row < 11, items = [{ label: 'VIEW CARD', run: () => { select(num); if (lay?.mode === 'compact' && st.page === 'squad') st.sub = 'card'; } }];
      const noSubs = subsBlocked();
      const lk = ops().lockOf(p);
      if (starter) {
        items.push({ label: 'SWAP WITH…', disabled: !!(pause() && lk), run: () => ui.pickUp(r.id) });
        items.push({ label: noSubs ? 'SUB OFF (NO SUBS LEFT)' : 'SUB OFF…', disabled: noSubs || !!lk, run: () => ui.pickUp(r.id) });
        items.push('-');
        items.push({ label: `SET ROLE (${api.duty(o().duty[row])?.id || '-'})…`, run: () => rolePopup(row, r.x0 + 8, r.y1 + 2) });
        items.push({ label: 'ORDERS…', run: () => { st.slot = row; setPage('orders'); } });
      } else {
        items.push({ label: noSubs ? 'SUB ON (NO SUBS LEFT)' : 'SUB ON FOR…', disabled: noSubs || !!lk, run: () => ui.pickUp(r.id) });
      }
      return items;
    };
  }
  function rolePopup(k, x, y) {
    const allowed = api.dutiesForRole(ops().slots()[k]?.role || 'MF'), p = sq.xi[k];
    if (!allowed.length || !p) return;
    const items = allowed.map((i) => ({ label: `${api.duty(i)?.id || '?'}  ${api.roleSuitability(p, i) | 0}%`, key: o().duty[k] === i ? '◀' : '', run: () => ops().setDuty(k, i) }));
    ui.popup(items, x, y);
  }

  // ---------------------------------------------------------------- shared drawing
  function topBar(W) {
    const c = o(), compact = lay.mode === 'compact', h = compact ? 12 : 14;
    fillRect(L, 0, 0, W - 1, h, C.LO);
    if (!compact) fillRect(L, 0, 15, W - 1, 15, C.HI);
    fillRect(L, 0, h + 1 + (compact ? 0 : 1), W - 1, h + 1 + (compact ? 0 : 1), C.K);
    const ki = kit();
    miniBadge(L, compact ? 2 : 4, compact ? 1 : 2, ki.shirt, ki.shorts);
    const ty = compact ? 3 : 4;
    let x = (compact ? 16 : 19);
    x += T(L, foldAscii(c.team?.name || c.team?.code || '').toUpperCase().slice(0, 18), x, ty, C.W) + 8;
    x += T(L, c.label || (c.side ? 'P2' : 'P1'), x, ty, C.Y) + 8;
    const ctxLab = pause() ? 'PAUSE' : c.ctxLabel || 'BEFORE THE MATCH';
    // right: subs pill (pause), formation + preset
    let xr = W - 4;
    if (pause() && c.subs) {
      const left = Math.max(0, ops().subsLeft()), s = `SUBS LEFT ${left}/${c.subs.max}`, pw = tw(s) + 8;
      fillRect(L, xr - pw + 1, ty - 1, xr, ty + 8, left > 0 ? C.Y : C.R);
      T(L, s, xr - pw + 5, ty, left > 0 ? C.K : C.W, NS);
      ui.region('sq:subs', xr - pw + 1, ty - 1, xr, ty + 8, { focus: false, tip: [s, { s: `${c.subs.max} SUBSTITUTIONS IN THIS MATCH`, ink: C.GR }, { s: 'CHANGES APPLY AT THE NEXT STOPPAGE', ink: C.GR }] });
      xr -= pw + 8;
    }
    const pr = c.rec.preset === PERSONAL ? 'PERSONAL' : api.presetName(c.rec.preset);
    xr = TR(L, pr, xr, ty, c.rec.preset === PERSONAL ? C.GR : C.CY) - 6;
    xr = TR(L, c.form, xr, ty, C.W) - 10;
    if (x + tw(ctxLab) < xr) T(L, ctxLab, x, ty, C.GR);
  }
  function pageTabs(W) {
    const y = lay.tabsY, compact = lay.mode === 'compact';
    let x = compact ? 2 : 3;
    for (const p of PAGES) {
      const w = tw(p.label) + 10;
      const s = ui.region(`sq:pg:${p.id}`, x, y, x + w, y + 12, { group: 'top', fire: () => setPage(p.id), help: p.help, ring: 'box' });
      x += kTab(L, x, y, p.label, { on: st.page === p.id, hover: s.hover && st.page !== p.id, h: 12 }) + 1;
    }
    // right: BACK, AUTO (before the match, SQUAD page), PLAY / APPLY
    const by = y, P = pause();
    const done = P ? 'APPLY' : o().doneLabel || 'PLAY';
    let xr = W - (compact ? 3 : 4);
    const dw = tw(done) + 18;
    button(ui, 'sq:play', xr - dw + 1, by, done, { w: dw, kind: 'primary', group: 'top', fire: () => ops().done(),
      tip: P ? ['APPLY AND RESUME', { s: 'SUBSTITUTIONS AT THE NEXT STOPPAGE', ink: C.BR }] : [done === 'PLAY' ? 'START THE MATCH' : 'SAVE THE LINE-UP AND TACTIC'],
      help: P ? 'APPLY THE CHANGES AND RESUME THE MATCH' : done === 'PLAY' ? 'START THE MATCH WITH THIS LINE-UP' : 'SAVE AND GO BACK' });
    xr -= dw + 6;
    if (!P && st.page === 'squad') {
      const aw = tw('AUTO') + 10;
      button(ui, 'sq:auto', xr - aw + 1, by, 'AUTO', { w: aw, group: 'top', fire: () => ops().autoLineup(), help: 'AUTO: THE BEST PLAYER FOR EACH ROLE' });
      xr -= aw + 6;
    }
    const bw = tw('BACK') + 10;
    button(ui, 'sq:back', xr - bw + 1, by, 'BACK', { w: bw, group: 'top', fire: () => ops().leave(),
      help: P ? 'BACK TO THE PAUSE MENU (CHANGES ARE KEPT)' : 'BACK WITHOUT PLAYING' });
  }
  function bottomBar(W, H) {
    const compact = lay.mode === 'compact', d = ui.device || 'mouse';
    const y0 = lay.help;
    fillRect(L, 0, y0, W - 1, y0, C.HI); fillRect(L, 0, y0 + 1, W - 1, H - 1, C.LO);
    const items = hintsFor(d);
    const hi = compact && d === 'touch' ? [] : items, hw = hintsW(hi);
    if (hi.length) drawHints(L, hi, 0, y0 + (compact ? 1 : 3), { xr: W - 4 });
    const help = st.armed >= 0 && st.page === 'squad' ? `${name(playerOf(st.armed))}: CLICK ANOTHER PLAYER TO SWAP / SUB - AGAIN: CANCEL` : ui.help;
    if (help) {
      if (!compact) icon(L, ICON.ok, 4, y0 + 4, C.CY);
      T(L, fit(help, W - 8 - hw - (compact ? 8 : 22)), compact ? 4 : 14, y0 + (compact ? 2 : 5), C.W);
    }
  }
  function hintsFor(d) {
    const P = pause(), pg = st.page;
    const carry = ui.dragMode === 'carry';
    if (d === 'key') {
      if (carry) return [['◀▶▲▼', 'TARGET'], ['ENTER', 'DROP'], ['ESC', 'CANCEL']];
      const h = [['ENTER', pg === 'squad' ? 'PICK' : 'OK']];
      if (pg === 'squad' || pg === 'roles') h.push(['◀▶', 'ROLE']); else h.push(['◀▶', 'CHANGE']);
      h.push(['TAB', 'PANEL'], ['PG', 'PAGE']);
      if (!P && pg === 'squad') h.push(['Y', 'AUTO']);
      h.push(['P', P ? 'APPLY' : 'PLAY']);
      return h;
    }
    if (d === 'pad') {
      if (carry) return [['A', 'DROP', 'pad'], ['B', 'CANCEL', 'pad']];
      return [['A', pg === 'squad' ? 'PICK' : 'OK', 'pad'], ['X', 'MENU', 'pad'], ['RB', 'PANEL', 'pad'], ['RT', 'PAGE', 'pad'], ['START', P ? 'APPLY' : 'PLAY', 'pad']];
    }
    if (pg === 'board') return [['DRAG', 'PLAYER, ZONE, BALL', d]];
    if (d === 'touch') return [['DRAG', 'SWAP', 'touch'], ['HOLD', 'MENU', 'touch']];
    return pg === 'squad' ? [['DRAG', 'SWAP/SUB', 'mouse'], ['R-CLICK', 'MENU', 'mouse'], ['WHEEL', 'SCROLL', 'mouse']]
      : [['CLICK', 'SELECT', 'mouse'], ['R-CLICK', 'MENU', 'mouse']];
  }

  // ---------------------------------------------------------------- the board
  /**
   * Name chars per token so neighbours do not overlap (cw = px per char), and a stagger row (0 / 1):
   * in a band whose neighbours are too close for 6 letters, every other token drops its name plate
   * one row lower, so each name gets about twice the room.
   */
  function nameRoom(pos, landscape, cw) {
    const n = pos.length, room = new Array(n).fill(9), row = new Array(n).fill(0);
    const across = (k) => (landscape ? pos[k][1] : pos[k][0]), along = (k) => (landscape ? pos[k][0] : pos[k][1]);
    const bandTol = landscape ? 18 : 14;
    const seen = new Set();
    for (let k = 0; k < n; k++) {
      if (seen.has(k)) continue;
      const band = [];
      for (let j = 0; j < n; j++) if (!seen.has(j) && Math.abs(along(j) - along(k)) < bandTol) { band.push(j); seen.add(j); }
      band.sort((a, b) => across(a) - across(b));
      const gaps = band.map((j, i) => Math.min(i > 0 ? across(j) - across(band[i - 1]) : 999, i < band.length - 1 ? across(band[i + 1]) - across(j) : 999));
      const tight = landscape ? false : gaps.some((g) => Math.floor((g - 4) / cw) < 6);
      band.forEach((j, i) => {
        if (landscape) { room[j] = 9; return; }
        if (!tight) { room[j] = Math.max(3, Math.min(9, Math.floor((gaps[i] - 4) / cw))); return; }
        row[j] = i & 1;
        const l = i > 1 ? across(j) - across(band[i - 2]) : 999, r = i < band.length - 2 ? across(band[i + 2]) - across(j) : 999;
        room[j] = Math.max(3, Math.min(9, Math.floor((Math.min(l, r) - 4) / cw)));
      });
    }
    // landscape: room from the nearest token in the next / previous column that sits at a similar height
    if (landscape) for (let k = 0; k < n; k++) {
      let gap = 999;
      for (let j = 0; j < n; j++) if (j !== k && Math.abs(pos[j][1] - pos[k][1]) < 12) gap = Math.min(gap, Math.abs(pos[j][0] - pos[k][0]));
      room[k] = Math.max(3, Math.min(9, Math.floor((gap - 4) / cw)));
    }
    return { room, row };
  }
  function boardPos(B) {
    const k = B.k;
    const ins = B.landscape ? { x: 10 + 2 * k, top: 22, bot: 16 } : { x: 16 + 3 * k, top: k === 2 ? 38 : 24, bot: 10 + 6 * k };
    return slotPosIn(ops().slots(), B, { landscape: B.landscape, ins });
  }
  /**
   * The pitch + the 11 tokens. opts: { drag: true (SQUAD: drag / drop), pick(k) (fire on a token),
   * ring(k) → ink | -1, under(B, pos), over(B, k, cx, cy) }.
   */
  function drawBoard(B, opts = {}) {
    miniPitch(L, B.x0, B.y0, B.x1, B.y1, { portrait: !B.landscape });
    strokeRect(L, B.x0 - 1, B.y0 - 1, B.x1 + 1, B.y1 + 1, C.K);
    const pos = boardPos(B);
    opts.under?.(B, pos);
    const S = ops().slots(), ki = kit(), k = B.k, cw = 6;
    const { room, row: nrow } = nameRoom(pos, B.landscape, cw), pv = opts.drag ? preview() : null;
    for (let s = 0; s < 11; s++) {
      const p = sq.xi[s]; if (!p || !pos[s]) continue;
      const [cx, cy] = pos[s], gk = S[s]?.role === 'GK';
      const id = `sq:t:${p.num}`;
      const lk = ops().lockOf(p);
      // the hit box: shirt + name plate (+ the role over the shirt in portrait; landscape: role at its left)
      const reg = ui.region(id, cx - 6 * k - 1, cy - 4 * k - (B.landscape ? 2 : 8), cx + 6 * k + 1, cy + 4 * k + (B.landscape ? 9 : 11) + nrow[s] * 9, {
        group: 'board', ring: 'box',
        fire: opts.pick ? () => opts.pick(s) : () => playerFire(p.num, id),
        ctx: ctxFor(p.num), tip: tokenTip(s), help: opts.help ? opts.help(s) : `${name(p)}: DRAG ONTO A PLAYER TO SWAP, ONTO A BENCH CARD TO SUB`,
        ...(opts.drag ? { drag: dragFor(p.num), dragLabel: `${p.num} ${name(p)}`, drop: dropOf(p.num), ghost: ghostFor(p.num) } : {}),
        key: pageKeys,
      });
      const sel = opts.selected ? opts.selected(s) : p.num === st.selNum;
      if (reg.dragging) {
        dashed(L, cx - 6 * k, cy - 4 * k, cx + 6 * k - 1, cy + 4 * k - 1, C.GR, 2);
        continue;
      }
      if (sel || reg.hover) strokeRect(L, cx - 6 * k - 2, cy - 4 * k - 2, cx + 6 * k + 1, cy + 4 * k + 1, p.num === st.armed ? C.Y : sel ? C.W : C.Y);
      if (p.num === st.armed) strokeRect(L, cx - 6 * k - 3, cy - 4 * k - 3, cx + 6 * k + 2, cy + 4 * k + 2, C.K);
      drawShirtK(L, cx - (k === 2 ? 11 : 5), cy - 4 * k, lk ? C.GR : gk ? ki.gk : ki.shirt, k);
      const ns = String(p.num);
      if (k === 2) T(L, ns, cx - (tw(ns) >> 1), cy - 3, gk ? ki.gkNum : ki.num, NS);
      else drawSmallC(L, ns, cx, cy - 2, gk ? ki.gkNum : ki.num, { shadow: -1 });
      // role over the shirt (3×5, black on the grass), name on a plate under it
      const role = api.duty(o().duty[s])?.id || S[s]?.tag || '';
      if (role && B.landscape) { const rw = role.length * 4 - 1; fillRect(L, cx - 7 - rw - 2, cy - 4, cx - 7, cy + 2, C.K); drawSmall(L, role, cx - 7 - rw - 1, cy - 3, sel ? C.Y : C.W, { shadow: -1 }); }
      else if (role) drawSmallC(L, role, cx, cy - 4 * k - 7, sel ? C.W : C.K, { shadow: -1 });
      const nm = fit(name(p), room[s] * cw);
      const w = tw(nm), nx = cx - (w >> 1), ny = cy + 4 * k + 2 + nrow[s] * 9;
      fillRect(L, nx - 2, ny - 1, nx + w + 1, ny + 7, sel ? C.HI : C.K);
      T(L, nm, nx, ny, lk ? C.GR : sel ? C.Y : C.W, NS);
      const f = pv?.get(s);
      if (f) {
        const tag = `${Math.min(99, f.now | 0)}`, ink = f.now > f.old ? C.GA : f.now < f.old ? C.R : C.W;
        const tx = cx + 6 * k + 3;
        fillRect(L, tx - 1, cy - 4 * k, tx + tw(tag), cy - 4 * k + 8, C.K);
        T(L, tag, tx, cy - 4 * k + 1, ink, NS);
      }
      opts.over?.(B, s, cx, cy);
    }
  }
  function tokenTip(s) {
    return () => {
      const p = sq.xi[s]; if (!p) return null;
      const du = api.duty(o().duty[s]), lk = ops().lockOf(p);
      const out = [`${p.num} ${name(p)}`, { s: `${du?.id || ''} ${String(du?.label || '').toUpperCase()} - FIT ${ops().suit()[s] | 0}%`, ink: C.BR }];
      if (lk) out.push({ s: lockText[lk] || lk, ink: C.R });
      return out;
    };
  }
  /**
   * FIRE / click / tap on a player (list row, token, bench card). Keys / pad: select, again = PICK UP
   * (carry). Mouse / touch: select, again = ARM; then a click on another player = the move (the
   * legacy "tap two players"); drag & drop works without arming.
   */
  function playerFire(num, id) {
    const pointer = ui.device === 'mouse' || ui.device === 'touch';
    if (st.page === 'squad' && st.armed >= 0 && st.armed !== num && pointer) {
      const a = accept(st.armed, num);
      if (a.ok) doMove(st.armed, num); else ui.toast({ kind: 'bad', lines: [a.label || 'CANNOT MOVE HIM THERE'] });
      st.armed = -1;
      return;
    }
    if (st.selNum === num && st.page === 'squad') {
      if (pointer) st.armed = st.armed === num ? -1 : num; else ui.pickUp(id);
      return;
    }
    st.armed = -1;
    select(num);
    if (lay.mode === 'compact' && st.sub !== 'list') st.sub = 'card';
  }
  /** List rows are drop targets only under the pointer of a mouse / touch drag (the runtime outlines
   *  every drop target: 23 dashed rows hid the names); key / pad carry walks tokens and bench cards. */
  function rowDrop(num, x0, y0, x1, y1) {
    const m = ui.dragMode;
    if (!m) { st.ptr = null; return undefined; }
    if (m !== 'mouse') return undefined;
    const q = st.ptr;
    return q && q[0] >= x0 && q[0] <= x1 && q[1] >= y0 - 1 && q[1] <= y1 + 1 ? dropOf(num) : undefined;
  }
  function ghostFor(num) {
    return (G, x, y) => {
      st.ptr = ui.dragMode === 'mouse' ? [x - 8, y - 4] : null;   // the runtime draws the ghost at pointer + (8, 4)
      const p = playerOf(num); if (!p) return;
      const ki = kit(), gk = p.pos === 'GK', s = `${p.num} ${name(p)}`, w = tw(s);
      x = Math.max(2, Math.min(x, G.w - w - 30)); y = Math.max(2, Math.min(y, G.h - 20));
      ghostRect(G, x, y, x + w + 27, y + 15, C.P);
      strokeRect(G, x, y, x + w + 27, y + 15, C.Y);
      drawShirtK(G, x + 3, y + 4, gk ? ki.gk : ki.shirt, 1);
      T(G, s, x + 19, y + 4, C.W);
    };
  }
  // tactic overlays: press zone (sparse dots on the grass) and the back line (dashed red)
  function tacticUnder(B, pos) {
    const r = o().rec, S = ops().slots(), Lw = L.w;
    const along0 = B.landscape ? B.x0 + 4 : B.y1 - 4, along1 = B.landscape ? B.x1 - 4 : B.y0 + 4;   // own goal → their goal
    const span = Math.abs(along1 - along0);
    const eng = [0.35, 0.55, 0.75, 1.0][clamp(r.pressZone, 0, 3)];
    const zEnd = Math.round(span * eng);
    const grass = (x, y) => { const v = L.px[(y + (L.oy | 0)) * Lw + x + (L.ox | 0)]; return v === C.GA + 1 || v === C.GB + 1; };
    for (let a = 1; a < zEnd; a += 3) {
      for (let b = 6 + ((a / 3) & 1) * 2; ; b += 5) {
        const x = B.landscape ? B.x0 + 4 + a : B.x0 + b, y = B.landscape ? B.y0 + b : B.y1 - 4 - a;
        if (B.landscape ? y > B.y1 - 6 : x > B.x1 - 6) break;
        if (grass(x, y)) plot(L, x, y, C.P);
      }
    }
    const dfs = S.map((s, k) => [s, k]).filter(([s]) => s.role === 'DF');
    if (!dfs.length) return;
    const ax = B.landscape ? 0 : 1;
    const mean = dfs.reduce((acc, [, k]) => acc + pos[k][ax], 0) / dfs.length;
    const shift = ([-14, -7, 0, 7, 14][clamp(r.block, 0, 4)] + [-8, -4, 0, 4, 8][clamp(r.line ?? 2, 0, 4)]) * (span / 105);
    if (B.landscape) {
      const lx = clamp(Math.round(mean + shift), B.x0 + 6, B.x1 - 6);
      for (let y = B.y0 + 4; y < B.y1 - 3; y += 4) fillRect(L, lx, y, lx, Math.min(B.y1 - 4, y + 1), C.R);
    } else {
      const ly = clamp(Math.round(mean - shift), B.y0 + 6, B.y1 - 6);
      for (let x = B.x0 + 4; x < B.x1 - 3; x += 4) fillRect(L, x, ly, Math.min(B.x1 - 4, x + 1), ly, C.R);
    }
  }
  /** Small arrows beside a token for his non-default orders. */
  function orderMarks(B, s, cx, cy) {
    const gs = ops().groupsOf(s), k = B.k;
    let n = 0;
    for (const g of gs) {
      const v = api.instGet(o().inst[s], g.key);
      if (!v) continue;
      let dir = ops().optDir(g.opts[v]?.id);
      if (B.landscape) dir = dir === 'up' ? 'right' : dir === 'down' ? 'left' : dir === 'in' || dir === 'out' ? 'vert' : dir;
      const x = cx - 6 * k - 6, y = cy - 4 * k + 4 * n, c = C.Y;
      fillRect(L, x - 1, y - 1, x + 3, y + 3, C.K);
      if (dir === 'up') { fillRect(L, x + 1, y, x + 1, y + 2, c); plot(L, x, y + 1, c); plot(L, x + 2, y + 1, c); }
      else if (dir === 'down') { fillRect(L, x + 1, y, x + 1, y + 2, c); plot(L, x, y + 1, c); plot(L, x + 2, y + 1, c); plot(L, x + 1, y + 2, c); fillRect(L, x, y + 1, x + 2, y + 1, c); }
      else if (dir === 'right' || dir === 'left' || dir === 'in' || dir === 'out') fillRect(L, x, y + 1, x + 2, y + 1, c);
      else if (dir === 'vert') fillRect(L, x + 1, y, x + 1, y + 2, c);
      else fillRect(L, x + 1, y + 1, x + 1, y + 1, c);
      if (++n >= 3) break;
    }
  }

  // ---------------------------------------------------------------- SQUAD list
  function listCols(w) {
    const P = pause(), c = o();
    const hasCond = !P && (c.team?.players || []).some((p) => typeof p.cupFat === 'number');
    const cols = [
      { key: 'num', label: '#', w: 17, r: true },
      { key: 'name', label: 'NAME', w: 64 },
      { key: 'pos', label: 'POS', w: 20 },
      { key: 'role', label: 'ROLE', w: 25 },
      { key: 'ovr', label: 'OVR', w: 22, r: true, tip: ['OVR: HIS BEST ROLE (0-99)'] },
      { key: 'fit', label: 'FIT', w: 24, r: true, tip: ['FIT: HOW WELL HE FITS THE ROLE HE PLAYS'] },
    ];
    if (P && c.energy) cols.push({ key: 'nrg', label: 'NRG', w: 28, tip: ['ENERGY LEFT IN THIS MATCH'] });
    if (hasCond) cols.push({ key: 'cond', label: 'CND', w: 26, r: true, tip: ['CONDITION: 100% = FULLY RESTED'] }, { key: 'form', label: 'FRM', w: 22, tip: ['FORM: ++ HOT, -- COLD'] });
    let sum = 6; for (const q of cols) sum += q.w;
    const free = w - sum;
    cols[1].w += Math.max(-14, Math.min(48, free));
    return cols;
  }
  function sortVal(key, p, row) {
    const c = o();
    switch (key) {
      case 'num': return p.num;
      case 'name': return name(p);
      case 'pos': return BENCH_ORD[p.pos] ?? 4;
      case 'role': return row < 11 ? api.duty(c.duty[row])?.id || '' : '~';
      case 'ovr': return ops().ovrOf(p);
      case 'fit': return row < 11 ? ops().suit()[row] | 0 : -1;
      case 'nrg': return row < 11 ? (c.energy?.(row) ?? 1) : 2;
      case 'cond': return 1 - (p.cupFat || 0);
      case 'form': return p.cupForm || 0;
      default: return 0;
    }
  }
  /** Display rows: { kind: 'p', num, row } | { kind: 'sep' } (XI, separator, bench; sorted within each). */
  function listRows() {
    const xi = sq.xi.map((p, k) => (p ? { kind: 'p', num: p.num, row: k } : null)).filter(Boolean);
    const bench = sq.bench.map((p, j) => ({ kind: 'p', num: p.num, row: 11 + j }));
    const s = st.sort;
    if (s.key) {
      const cmp = (a, b) => {
        const va = sortVal(s.key, playerOf(a.num), a.row), vb = sortVal(s.key, playerOf(b.num), b.row);
        const d = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb));
        return d * s.dir || a.row - b.row;
      };
      xi.sort(cmp); bench.sort(cmp);
    }
    return xi.concat([{ kind: 'sep' }], bench);
  }
  function drawList(R, { cols: colsIn = null } = {}) {
    const P = pause(), c = o();
    pane(L, R.x0, R.y0, R.x1, R.y1, {});
    fillRect(L, R.x0 + 1, R.y0 + 1, R.x1 - 1, R.y0 + 11, C.HI);
    const rows = listRows(), rowH = 9;
    const by0 = R.y0 + 13, by1 = R.y1 - 2, vis = Math.max(1, ((by1 - by0 - 1) / rowH) | 0);
    const need = rows.length > vis, rx1 = need ? R.x1 - 9 : R.x1 - 1;
    const cols = colsIn || listCols(rx1 - R.x0);
    const sid = 'sq:list:scroll';
    const s = ui.scroll(sid, [R.x0 + 1, by0 + 1, rx1, by0 + vis * rowH], rows.length * rowH, rowH);
    const first = (s.top / rowH) | 0;
    const cx = []; let xx = R.x0 + 4;
    for (const q of cols) { cx.push(xx); xx += q.w; }
    const pv = preview();
    const listed = rows.filter((r) => r.kind === 'p');
    const keyOf = (num) => (ev) => {
      const t = ev.type, i = listed.findIndex((r) => r.num === num);
      if (t === 'up' || t === 'down') {
        const j = i + (t === 'down' ? 1 : -1);
        if (j < 0 || j >= listed.length) return false;
        const n = listed[j].num, di = rows.indexOf(listed[j]);
        select(n); ui.focus(`sq:r:${n}`); ui.scrollTo(sid, di * rowH, di * rowH + rowH - 1);
        return true;
      }
      if ((t === 'left' || t === 'right') && rowOf(num) < 11 && !colsIn) { ops().stepDuty(rowOf(num), t === 'left' ? -1 : 1); return true; }
      return pageKeys(ev);
    };
    for (let k = 0; k < vis; k++) {
      const i = first + k; if (i >= rows.length) break;
      const it = rows[i], y = by0 + 2 + k * rowH;
      if (it.kind === 'sep') {
        const left = ops().subsLeft();
        const lab = P && c.subs ? `BENCH - SUBS LEFT ${Math.max(0, left)}/${c.subs.max}` : `BENCH ${sq.bench.length}`;
        fillRect(L, R.x0 + 1, y - 1, rx1, y + rowH - 2, C.K);
        T(L, lab, R.x0 + 6, y, P && left <= 0 ? C.R : C.CY);
        continue;
      }
      const p = playerOf(it.num), row = it.row, starter = row < 11;
      const id = `sq:r:${p.num}`, lk = ops().lockOf(p);
      const reg = ui.region(id, R.x0 + 1, y - 1, rx1, y + rowH - 2, {
        group: 'list', ring: 'row', scroll: sid, key: keyOf(p.num),
        fire: () => playerFire(p.num, id), ctx: ctxFor(p.num),
        help: lk ? `${name(p)}: ${lockText[lk] || lk}` : starter ? `${name(p)} - ${api.duty(c.duty[row])?.id || ''} FIT ${ops().suit()[row] | 0}%: DRAG TO SWAP, ◀▶ ROLE` : `${name(p)} (${p.pos}): DRAG ONTO A STARTER TO BRING HIM ON`,
        drag: dragFor(p.num), dragLabel: `${p.num} ${name(p)}`, drop: rowDrop(p.num, R.x0 + 1, y - 1, rx1, y + rowH - 2), ghost: ghostFor(p.num),
      });
      if (reg.dragging) {
        fillRect(L, R.x0 + 1, y - 1, rx1, y + rowH - 2, C.LO); dashed(L, R.x0 + 2, y - 1, rx1 - 1, y + rowH - 2, C.Y, 2);
        T(L, fit(`${p.num} ${name(p)}`, rx1 - R.x0 - 10), R.x0 + 6, y, C.HI, NS);
        continue;
      }
      if (reg.hover) fillRect(L, R.x0 + 1, y - 1, rx1, y + rowH - 2, C.HI);
      else if (i % 2) fillRect(L, R.x0 + 1, y - 1, rx1, y + rowH - 2, C.LO);
      const base = lk ? C.GR : starter ? C.W : C.GR;
      const f = starter ? pv?.get(row) : null;
      for (let q = 0; q < cols.length; q++) {
        const col = cols[q], x = cx[q], xr = x + col.w - 5;
        switch (col.key) {
          case 'num': TR(L, String(p.num), xr, y, base); break;
          case 'name': T(L, fit(name(p), col.w - 4), x, y, base); break;
          case 'pos': T(L, p.pos || '', x, y, C.GR); break;
          case 'role': if (starter) T(L, api.duty(c.duty[row])?.id || '', x, y, lk === 'RED' ? C.R : C.W); else T(L, lk || (p.cupInj > 0 ? (p.cupSus ? 'BAN' : 'INJ') : '-'), x, y, lk || p.cupInj > 0 ? C.R : C.HI); break;
          case 'ovr': { const v = ops().ovrOf(p); TR(L, String(v), xr, y, v >= 75 ? C.Y : v < 55 ? C.GR : C.W); break; }
          case 'fit': {
            if (!starter) break;
            if (f) { const v = Math.min(99, f.now | 0); TR(L, String(v), xr, y, f.now > f.old ? C.GA : f.now < f.old ? C.R : C.W); break; }
            const v = Math.min(99, ops().suit()[row] | 0); TR(L, String(v), xr, y, v >= 70 ? C.Y : v < 50 ? C.R : C.W); break;
          }
          case 'nrg': {
            if (!starter) break;
            const e = clamp(c.energy?.(row) ?? 1, 0, 1), n = Math.round(e * 5);
            for (let j = 0; j < 5; j++) fillRect(L, x + 4 * j, y + 1, x + 2 + 4 * j, y + 5, j < n ? (n <= 1 ? C.R : n <= 2 ? C.OR : C.Y) : C.K);
            break;
          }
          case 'cond': { const v = Math.round(100 * (1 - (p.cupFat || 0))); TR(L, `${v}`, xr, y, v >= 90 ? C.W : v >= 70 ? C.OR : C.R); break; }
          case 'form': { const v = p.cupForm | 0; T(L, FORM_TXT[v] ?? '=', x + 2, y, v > 0 ? C.GA : v < 0 ? C.R : C.GR); break; }
          default: break;
        }
      }
      if (p.num === st.selNum) strokeRect(L, R.x0 + 1, y - 2, rx1, y + rowH - 1, p.num === st.armed ? C.Y : C.W);
    }
    // header (after the rows: rows are the default focus)
    for (let q = 0; q < cols.length; q++) {
      const col = cols[q], x = cx[q];
      const sorted = st.sort.key === col.key ? st.sort.dir : 0;
      const hs = ui.region(`sq:h:${col.key}`, x - 2, R.y0 + 1, x + col.w - 3, R.y0 + 11, {
        group: 'list', ring: 'box', fire: () => sortBy(col.key, col.r || col.key === 'nrg' || col.key === 'cond' || col.key === 'form'),
        tip: col.tip || [`SORT BY ${col.label}`], help: 'CLICK: SORT (XI AND BENCH APART) - AGAIN: REVERSE, THEN OFF',
      });
      if (col.r) th(L, col.label, x + col.w - 5, R.y0 + 3, { right: true, sorted, hover: hs.hover });
      else th(L, col.label, x, R.y0 + 3, { sorted, hover: hs.hover });
    }
    if (need) vscroll(ui, sid, R.x1 - 8, by0, R.y1 - 2);
  }
  function sortBy(key, descFirst) {
    const s = st.sort, d0 = descFirst ? -1 : 1;
    if (s.key !== key) st.sort = { key, dir: d0 };
    else if (s.dir === d0) st.sort = { key, dir: -d0 };
    else st.sort = { key: null, dir: 1 };
  }
  /** pageUp / pageDown on any region: previous / next page (PG UP / PG DN, pad LT / RT). */
  function pageKeys(ev) {
    if (ev.type === 'pageUp' || ev.type === 'pageDown') { pageStep(ev.type === 'pageDown' ? 1 : -1); return true; }
    return false;
  }

  // ---------------------------------------------------------------- bench strip (C-style cards)
  function drawStrip(R) {
    const P = pause(), c = o(), compact = lay.mode === 'compact';
    const [cw, ch] = CARD_SIZE.small, gap = 5, pad = 4;
    if (!compact && lay.stripLabel != null) {
      const y = lay.stripLabel;
      fillRect(L, R.x0, y - 2, R.x1, y + 7, C.P);   // solid: the dimmed pitch under the frame broke the red text
      let x = R.x0 + 2;
      x += T(L, 'BENCH', x, y, C.W) + 6;
      x += T(L, String(sq.bench.length), x, y, C.Y) + 12;
      if (P && c.subs) {
        const left = Math.max(0, ops().subsLeft());
        x += T(L, left > 0 ? `SUBS LEFT ${left} OF ${c.subs.max}` : 'NO SUBSTITUTIONS LEFT', x, y, left > 0 ? C.Y : C.R) + 12;
      }
      T(L, fit(P ? 'DRAG A CARD ONTO A STARTER: SUB (AT THE NEXT STOPPAGE)' : 'DRAG A CARD ONTO A STARTER TO PICK HIM', R.x1 - x - 2), x, y, C.GR);
    }
    const sid = 'sq:bench:scroll';
    const contentW = sq.bench.length * (cw + gap) - gap + pad * 2;
    const s = ui.scroll(sid, [R.x0 + 1, R.y0 + 1, R.x1 - 1, R.y1 - 1], contentW, cw + gap, { horizontal: true });
    ui.region('sq:bench', R.x0, R.y0, R.x1, R.y1, { focus: false, scroll: sid });
    fillRect(L, R.x0, R.y0, R.x1, R.y1, C.LO);
    strokeRect(L, R.x0, R.y0, R.x1, R.y1, C.HI);
    const firstI = (s.top / (cw + gap)) | 0, ki = kit(), y = R.y0 + 3;
    const blocked = subsBlocked();
    for (let i = firstI; i < sq.bench.length; i++) {
      const x = R.x0 + pad + (i - firstI) * (cw + gap);
      if (x + cw > R.x1 - 2) break;
      const p = sq.bench[i], id = `sq:b:${p.num}`, lk = ops().lockOf(p);
      const reg = ui.region(id, x, y, x + cw - 1, y + ch - 1, {
        group: 'bench', ring: 'box', scroll: sid, fire: () => playerFire(p.num, id), ctx: ctxFor(p.num),
        // bench → bench is never a move: no (red) outline on every card while a bench player is dragged
        drag: dragFor(p.num), dragLabel: `${p.num} ${name(p)}`, drop: ui.dragMode && rowOf(st.dragNum) >= 11 ? undefined : dropOf(p.num), ghost: ghostFor(p.num),
        tip: benchTip(p), help: blocked ? 'NO SUBSTITUTIONS LEFT IN THIS MATCH' : `${name(p)}: DRAG ONTO A STARTER TO BRING HIM ON`, key: benchKey(i),
      });
      const best = bestRole(p);
      const cd = {
        pos: p.pos, ovr: String(ops().ovrOf(p)), age: p.num, name: name(p),
        price: lk ? lk : p.cupInj > 0 ? outText(p.cupInj, p.cupSus) : typeof p.cupFat === 'number' ? `${Math.round(100 * (1 - p.cupFat))}%` : best ? `${best[0]} ${best[1]}` : '',
        priceInk: lk || p.cupInj > 0 ? C.R : C.W,
        shirt: p.pos === 'GK' ? ki.gk : ki.shirt, shorts: p.pos === 'GK' ? ki.gkShorts : ki.shorts, socks: ki.socks,
      };
      kCard(L, x, y, cd, { size: 'small', state: reg.dragging ? 'hole' : reg.hover ? 'lifted' : p.num === st.selNum ? 'selected' : 'normal' });
      if (p.num === st.armed) strokeRect(L, x - 2, y - 2, x + cw + 1, y + ch + 1, C.Y);
      if (blocked && !reg.dragging && !lk) { fillRect(L, x + cw - 15, y + 1, x + cw - 2, y + 9, C.R); T(L, '×', x + cw - 11, y + 2, C.W, NS); }
    }
    if (!sq.bench.length) TC(L, 'NO PLAYERS ON THE BENCH', (R.x0 + R.x1) >> 1, ((R.y0 + R.y1) >> 1) - 3, C.GR, NS);
    if (s.max > 0) hscroll(ui, sid, R.x0 + 3, R.x1 - 3, R.y1 - 6);
  }
  function benchKey(i) {
    return (ev) => {
      if (ev.type === 'left' || ev.type === 'right') {
        const j = i + (ev.type === 'right' ? 1 : -1);
        if (j < 0 || j >= sq.bench.length) return false;
        const n = sq.bench[j].num; select(n); ui.focus(`sq:b:${n}`);
        const [cw] = CARD_SIZE.small; ui.scrollTo('sq:bench:scroll', j * (cw + 5), j * (cw + 5) + cw + 8);
        return true;
      }
      return pageKeys(ev);
    };
  }
  function bestRole(p) {
    const grp = p.pos === 'GK' ? 'GK' : p.pos;
    let best = null;
    for (const i of api.dutiesForRole(grp)) { const v = api.roleSuitability(p, i) | 0; if (!best || v > best[1]) best = [api.duty(i)?.id || '?', v]; }
    return best;
  }
  function benchTip(p) {
    return () => {
      const lk = ops().lockOf(p), b = bestRole(p);
      const out = [`${p.num} ${name(p)} (${p.pos})`, { s: `BEST ROLE ${b ? `${b[0]} ${b[1]}%` : '-'}`, ink: C.BR }];
      if (lk) out.push({ s: lockText[lk] || lk, ink: C.R });
      else if (p.cupInj > 0) out.push({ s: `${p.cupSus ? 'BANNED' : 'INJURED'}: OUT ${p.cupInj} MATCH${p.cupInj > 1 ? 'ES' : ''}`, ink: C.R });
      return out;
    };
  }

  // ---------------------------------------------------------------- player card (right pane)
  function drawCard(R, { title = true } = {}) {
    const c = o(), p = playerOf(st.selNum) || sq.xi[0];
    if (!p) return;
    const row = rowOf(p.num), starter = row >= 0 && row < 11, lk = ops().lockOf(p), ki = kit();
    if (title) pane(L, R.x0, R.y0, R.x1, R.y1, { title: `${p.num} ${name(p)}`, right: p.pos, rightInk: C.CY });
    const x0 = R.x0 + 5, w = R.x1 - R.x0;
    let y = R.y0 + (title ? 15 : 4);
    fillRect(L, x0, y, x0 + 26, y + 39, C.LO);
    figure(L, x0 + 3, y + 2, 3, { shirt: p.pos === 'GK' ? ki.gk : ki.shirt, shorts: p.pos === 'GK' ? ki.gkShorts : ki.shorts, socks: ki.socks });
    const fx = x0 + 32, vx = R.x1 - 5;
    const kv = (k, v, ink = C.W) => { T(L, k, fx, y, C.GR); TR(L, String(v), vx, y, ink); y += 9; };
    const du = starter ? api.duty(c.duty[row]) : null, suit = starter ? ops().suit()[row] | 0 : 0;
    if (starter) kv('ROLE', `${du?.id || '-'} ${fit(String(du?.label || '').toUpperCase(), Math.max(0, vx - fx - 70))}`, C.Y);
    else kv('STATUS', lk ? lockText[lk] || lk : 'BENCH', lk ? C.R : C.GR);
    if (starter) kv('FIT', `${suit}%`, suit >= 70 ? C.Y : suit < 50 ? C.R : C.W);
    kv('OVR', ops().ovrOf(p), C.W);
    const tr = traitOf(p); if (tr) kv('STAR', tr.name, C.Y);   // U83
    const b = bestRole(p); if (b) kv('BEST', `${b[0]} ${b[1]}%`, C.CY);
    if (pause() && starter && c.energy) { const e = Math.round(100 * clamp(c.energy(row) ?? 1, 0, 1)); kv('ENERGY', `${e}%`, e < 40 ? C.R : e < 70 ? C.OR : C.W); }
    else if (typeof p.cupFat === 'number') kv('COND', `${Math.round(100 * (1 - p.cupFat))}% ${FORM_TXT[p.cupForm | 0] ?? ''}`, p.cupFat > 0.3 ? C.OR : C.W);
    if (typeof p.positioning === 'number' && typeof p.vision === 'number') { const iq = (p.positioning + p.vision) / 2; kv('IQ', r100(iq), iq >= 8 ? C.Y : iq <= 4 ? C.GR : C.W); }   // U73 (common.js iqOf): he stays onside
    if (starter && lk) kv('', lockText[lk] || lk, C.R);
    if (p.cupInj > 0) kv(p.cupSus ? 'BANNED' : 'INJURED', `${p.cupInj} MATCH${p.cupInj > 1 ? 'ES' : ''}`, C.R);
    y = Math.max(y, R.y0 + (title ? 15 : 4) + 42) + 2;
    // 10 attributes (one column; two when the pane is wide)
    const twoCol = w >= 300, colW = twoCol ? (w - 10) >> 1 : w - 10;
    ATTRS.forEach((a, i) => {
      const col = twoCol ? (i < 5 ? 0 : 1) : 0, rr = twoCol ? i % 5 : i, xx = x0 + col * colW, yy = y + rr * 9;
      if (yy + 8 > R.y1 - (starter ? 16 : 2)) return;
      const v = attrOf(p, a), ai = AI_ONLY.has(a);
      T(L, (ATTR_WORD[a] || a).slice(0, 9), xx, yy, ai ? C.GR : C.W);
      attrBar(L, xx + 58, yy + 1, v);
      TR(L, r100(v), xx + 114, yy, v >= 8 ? C.Y : v <= 4 ? C.GR : C.W);
      if (colW >= 170) {
        let un = ai ? AI_ONLY_USE[a] || 'AI ONLY' : api.attrUnits(a, v) || '';
        if (un) drawSmall(L, un.slice(0, Math.max(0, ((colW - 122) / 4) | 0)), xx + 119, yy + 1, C.GR, { shadow: -1 });
      }
    });
    // starter: role stepper + ORDERS
    if (starter && R.y1 - R.y0 > 140) {
      const by = R.y1 - 16;
      let bx = x0;
      stepperBox(`sq:card:role`, bx, by, du?.id || '-', (d) => ops().stepDuty(row, d), { w: 30, help: 'CHANGE HIS ROLE', group: 'card' });
      bx += 30 + 34;
      button(ui, 'sq:card:orders', bx, by, 'ORDERS', { group: 'card', fire: () => { st.slot = row; setPage('orders'); }, help: 'HIS PERSONAL ORDERS' });
    }
  }
  /**
   * ◀ value ▶ with two 13-px buttons (mouse / touch) around a black well; focusable as ONE region
   * (◀▶ change, FIRE = next) unless opts.focus === false. Returns the region state.
   */
  function stepperBox(id, x, y, text, change, { w = 54, help = null, tip = null, group = 'main', ink = C.Y, row = null } = {}) {
    const reg = row ? null : ui.region(id, x - 1, y - 1, x + w + 32, y + 13, {
      group, ring: 'box', help, tip, fire: () => change(1),
      key: (ev) => { if (ev.type === 'left' || ev.type === 'right') { change(ev.type === 'left' ? -1 : 1); return true; } return pageKeys(ev); },
    });
    const a = ui.region(`${id}:dec`, x - 1, y - 1, x + 13, y + 13, { focus: false, fire: () => change(-1), help, cursor: 'hand' });
    kButton(L, x, y, '', a.pressed ? 'pressed' : a.hover ? 'hover' : 'normal', { w: 13 }); triangleH(L, x + 6, y + 6, -1, C.W);
    fillRect(L, x + 16, y, x + 16 + w, y + 12, C.K);
    TC(L, fit(text, w - 2), x + 16 + ((w + 1) >> 1), y + 3, ink);
    const bx = x + 19 + w;
    const b = ui.region(`${id}:inc`, bx - 1, y - 1, bx + 13, y + 13, { focus: false, fire: () => change(1), help, cursor: 'hand' });
    kButton(L, bx, y, '', b.pressed ? 'pressed' : b.hover ? 'hover' : 'normal', { w: 13 }); triangleH(L, bx + 6, y + 6, 1, C.W);
    return reg;
  }

  // ---------------------------------------------------------------- pages
  function pageSquad() {
    const compact = lay.mode === 'compact';
    if (compact) {
      const B = { ...lay.board, k: 1 };
      drawBoard(B, { drag: true });
      const R = lay.pane;
      pane(L, R.x0, R.y0, R.x1, R.y1, {});
      // sub-view tabs: CARD | LIST
      let tx = R.x0 + 2;
      for (const [id, lab] of [['card', 'CARD'], ['list', 'LIST']]) {
        const s = ui.region(`sq:sub:${id}`, tx, R.y0 + 2, tx + tw(lab) + 10, R.y0 + 14, { group: 'card', ring: 'box', fire: () => { st.sub = id; }, help: id === 'list' ? 'THE WHOLE SQUAD AS A LIST' : 'THE SELECTED PLAYER' });
        tx += kTab(L, tx, R.y0 + 2, lab, { on: st.sub === id, hover: s.hover, h: 12 }) + 1;
      }
      const p = playerOf(st.selNum);
      if (p) TR(L, fit(`${p.num} ${name(p)}`, R.x1 - tx - 8), R.x1 - 4, R.y0 + 5, C.W);
      const inner = { x0: R.x0 + 1, y0: R.y0 + 16, x1: R.x1 - 1, y1: R.y1 - 1 };
      if (st.sub === 'list') {
        const wide = inner.x1 - inner.x0 >= 300;
        drawList(inner, { cols: compactCols(inner.x1 - inner.x0 - 9, wide) });
      } else drawCard(inner, { title: false });
      drawStrip(lay.strip);
      return;
    }
    drawList(lay.list);
    drawBoard({ ...lay.board, k: 2 }, { drag: true });
    drawCard(lay.pane);
    drawStrip(lay.strip);
  }
  function compactCols(w, wide) {
    const P = pause(), c = o();
    const cols = [{ key: 'num', label: '#', w: 17, r: true }, { key: 'name', label: 'NAME', w: 60 }];
    if (wide) cols.push({ key: 'pos', label: 'POS', w: 20 });
    cols.push({ key: 'role', label: 'ROLE', w: 25 }, { key: 'ovr', label: 'OVR', w: 22, r: true }, { key: 'fit', label: 'FIT', w: 24, r: true });
    if (P && c.energy) cols.push({ key: 'nrg', label: 'NRG', w: 28 });
    else if (wide && (c.team?.players || []).some((p) => typeof p.cupFat === 'number')) cols.push({ key: 'cond', label: 'CND', w: 26, r: true }, { key: 'form', label: 'FRM', w: 22 });
    let sum = 6; for (const q of cols) sum += q.w;
    cols[1].w += Math.max(-10, Math.min(48, w - sum));
    return cols;
  }

  // TACTIC: the team settings as stepper rows + the board (back line, press zone) + info
  const TKEYS = ['preset', 'formation', ...CONTROLS, 'auto'];
  function tacticRows(R) {
    const c = o(), compact = lay.mode === 'compact';
    pane(L, R.x0, R.y0, R.x1, R.y1, { title: 'TEAM TACTIC', right: c.rec.preset === PERSONAL ? 'PERSONAL' : 'PRESET', rightInk: C.GR });
    const rowH = compact ? 15 : 17;
    let y = R.y0 + 15;
    const lx = R.x0 + 6, sw = compact ? 66 : 74, sx = R.x1 - (sw + 38) - 6;
    const TR0 = ops().TROWS;
    for (const key of TKEYS) {
      const rowIdx = TR0.indexOf(key);
      const focus = st.tkey === key;
      const id = `sq:tc:${key}`;
      const change = (d) => { st.tkey = key; ops().tacticChange(rowIdx, d); };
      const reg = ui.region(id, R.x0 + 2, y - 2, R.x1 - 2, y + rowH - 4, {
        group: 'tactic', ring: 'row', fire: () => { st.tkey = key; change(1); },
        help: (ops().HELP[key] || [''])[0] || ops().CTRL_LABEL[key],
        key: (ev) => {
          if (ev.type === 'left' || ev.type === 'right') { change(ev.type === 'left' ? -1 : 1); return true; }
          if (ev.type === 'up' || ev.type === 'down') {
            const j = TKEYS.indexOf(key) + (ev.type === 'down' ? 1 : -1);
            if (j < 0 || j >= TKEYS.length) return false;
            st.tkey = TKEYS[j]; ui.focus(`sq:tc:${TKEYS[j]}`); return true;
          }
          return pageKeys(ev);
        },
      });
      if (reg.focus || reg.hover) st.tkey = key;
      if (reg.hover || focus) fillRect(L, R.x0 + 2, y - 2, R.x1 - 2, y + rowH - 4, focus ? C.HI : C.LO);
      T(L, ops().CTRL_LABEL[key], lx, y + 2, focus ? C.W : C.GR);
      const val = ops().valueText(key);
      stepperBox(id, sx, y - 1, val, change, { w: sw, row: true, ink: key === 'preset' && c.rec.preset === PERSONAL ? C.GR : C.Y });
      if (CONTROLS.includes(key)) {
        const n = key === 'buildUp' ? 3 : api.nLevels(key), v = key === 'buildUp' ? api.buildOf(c.rec) : c.rec[key];
        const trapOff = key === 'lineMode' && !c.offside;
        for (let k = 0; k < n; k++) {
          const px = sx - 6 - (n - k) * 5;
          if (trapOff && k === 2) { strokeRect(L, px, y + 3, px + 3, y + 6, C.GR); continue; }
          if (k <= v) fillRect(L, px, y + 3, px + 3, y + 6, C.Y); else strokeRect(L, px, y + 3, px + 3, y + 6, C.HI);
        }
      }
      y += rowH;
    }
  }
  function tacticInfo(R) {
    const c = o(), compact = lay.mode === 'compact';
    pane(L, R.x0, R.y0, R.x1, R.y1, { title: compact ? null : 'TEAM FIT' });
    const x0 = R.x0 + 6, w = R.x1 - R.x0 - 12;
    let y = R.y0 + (compact ? 4 : 15);
    const fit0 = ops().fit(), f = fit0?.fit ?? 0;
    T(L, 'FIT', x0, y, C.W);
    meter(L, x0 + 24, y + 1, Math.min(120, w - 60), f / 100, f >= 60 ? C.Y : f < 40 ? C.R : C.W, 6);
    TR(L, `${f}%`, R.x1 - 6, y, C.W); y += 11;
    const lim = fit0?.limit;
    if (lim) { const ai = ATTRS.indexOf(lim.attr); T(L, fit(`LIMIT #${lim.num} ${foldAscii(String(lim.short)).toUpperCase()} ${(ATTR_WORD[lim.attr] || ATTRS[ai] || lim.attr)} ${r100(lim.v)}`, w), x0, y, C.GR); y += 10; }
    const h = st.tkey === 'preset' ? [ops().presetDesc(), ...ops().HELP.preset] : ops().HELP[st.tkey] || ['', ''];
    if (!compact) y += 3;
    T(L, ops().CTRL_LABEL[st.tkey] || '', x0, y, C.CY); y += 10;
    for (const line of wrapText(h.filter(Boolean).join('. ').replace(/\.\./g, '.'), w, compact ? 3 : 5)) { T(L, line, x0, y, C.W); y += 9; }
    const need = ops().needLine(st.tkey);
    if (need) for (const line of wrapText(need, w, 2)) { T(L, line, x0, y, C.Y); y += 9; }
    const prof = ops().prof();
    if (prof && !compact) {
      y += 4;
      T(L, 'TEAM PROFILE', x0, y, C.CY); y += 10;
      const lab = ops().IDX_LAB, keys = Object.keys(lab), colW = Math.max(60, (w >> 1));
      keys.forEach((ix, i) => {
        const v = prof[ix], xx = x0 + (i % 2) * colW, yy = y + ((i / 2) | 0) * 9;
        T(L, lab[ix], xx, yy, C.GR);
        TR(L, typeof v === 'number' ? r100(v) : '-', xx + colW - 8, yy, v >= 7 ? C.Y : v < 5 ? C.R : C.W);
      });
      y += Math.ceil(keys.length / 2) * 9 + 4;
      T(L, fit('CNT = COUNTER  AIR = AERIAL', w), x0, y, C.HI); y += 10;
    }
    const cpu = c && (sq.cfg?.cpuInfo);
    if (cpu && y + 8 < R.y1) { T(L, fit(`CPU ${cpu.code}: ${String(cpu.name || '')}`, w), x0, y, C.GR); y += 9; }
    else if (!c.offside && y + 8 < R.y1) { T(L, 'OFFSIDE OFF: NO TRAP', x0, y, C.GR); y += 9; }
    if (!compact && y + 8 < R.y1) {
      const ly = R.y1 - 11;
      for (let x = x0; x < x0 + 14; x += 4) fillRect(L, x, ly + 3, x + 1, ly + 3, C.R);
      T(L, 'BACK LINE', x0 + 18, ly, C.GR);
      for (let x = x0 + 86; x < x0 + 100; x += 3) plot(L, x, ly + 3, C.W);
      T(L, 'PRESS ZONE', x0 + 104, ly, C.GR);
    }
  }
  function pageTactic() {
    tacticRows(lay.list);
    const k = lay.mode === 'compact' ? 1 : 2;
    drawBoard({ ...lay.board, k }, {
      under: tacticUnder, over: orderMarks, pick: (s) => { st.slot = s; setPage('orders'); },
      help: () => 'CLICK A PLAYER: HIS ORDERS', selected: () => false,
    });
    tacticInfo(lay.pane);
  }

  // ROLES / ORDERS: the XI by slot (left), the board (full), the detail of one slot (right)
  function slotList(R, kind) {
    const c = o(), S = ops().slots();
    pane(L, R.x0, R.y0, R.x1, R.y1, { title: kind === 'roles' ? 'ROLE OF EACH POSITION' : 'PLAYER ORDERS', right: c.form, rightInk: C.GR });
    const rowH = lay.mode === 'compact' ? 16 : 18;
    let y = R.y0 + 14;
    for (let s = 0; s < 11; s++) {
      const p = sq.xi[s]; if (!p) continue;
      const id = `sq:sl:${s}`, on = st.slot === s;
      const reg = ui.region(id, R.x0 + 2, y - 1, R.x1 - 2, y + rowH - 3, {
        group: 'slots', ring: 'row', fire: () => { st.slot = s; select(p.num); }, ctx: ctxFor(p.num),
        help: kind === 'roles' ? `${name(p)}: ◀▶ CHANGE HIS ROLE` : `${name(p)}: HIS ORDERS ON THE RIGHT`,
        key: (ev) => {
          if (ev.type === 'up' || ev.type === 'down') {
            const j = s + (ev.type === 'down' ? 1 : -1); if (j < 0 || j > 10) return false;
            st.slot = j; select(sq.xi[j]?.num); ui.focus(`sq:sl:${j}`); return true;
          }
          if (kind === 'roles' && (ev.type === 'left' || ev.type === 'right')) { ops().stepDuty(s, ev.type === 'left' ? -1 : 1); return true; }
          if (kind === 'orders' && ev.type === 'right') { ui.focus(`sq:in:0`); return true; }
          return pageKeys(ev);
        },
      });
      if (reg.focus && st.slot !== s) { st.slot = s; select(p.num); }
      if (on) fillRect(L, R.x0 + 2, y - 1, R.x1 - 2, y + rowH - 3, C.HI);
      else if (reg.hover) fillRect(L, R.x0 + 2, y - 1, R.x1 - 2, y + rowH - 3, C.LO);
      const du = api.duty(c.duty[s]), suit = ops().suit()[s] | 0;
      T(L, S[s]?.tag || '', R.x0 + 6, y + 3, C.CY);
      TR(L, String(p.num), R.x0 + 44, y + 3, C.W);
      T(L, fit(name(p), kind === 'roles' ? R.x1 - R.x0 - 150 : R.x1 - R.x0 - 122), R.x0 + 50, y + 3, on ? C.Y : C.W);
      if (kind === 'roles') {
        stepperBox(`sq:rs:${s}`, R.x1 - 104, y, du?.id || '-', (d) => { st.slot = s; ops().stepDuty(s, d); }, { w: 28, row: true });
        TR(L, `${suit}%`, R.x1 - 6, y + 3, suit >= 70 ? C.Y : suit < 50 ? C.R : C.W);
      } else {
        const gs = ops().groupsOf(s);
        const n = gs.filter((g) => api.instGet(c.inst[s], g.key)).length;
        T(L, du?.id || '-', R.x1 - 66, y + 3, C.W);
        TR(L, n ? `${n} SET` : '-', R.x1 - 6, y + 3, n ? C.Y : C.HI);
      }
      y += rowH;
    }
  }
  function rolesDetail(R) {
    const c = o(), s = st.slot, p = sq.xi[s]; if (!p) return;
    const S = ops().slots(), du = api.duty(c.duty[s]);
    pane(L, R.x0, R.y0, R.x1, R.y1, { title: `${S[s]?.tag || ''}  ${p.num} ${name(p)}`, right: p.pos, rightInk: C.CY });
    const x0 = R.x0 + 6, w = R.x1 - R.x0 - 12;
    let y = R.y0 + 15;
    T(L, fit(`ROLE ${du?.id || '-'}: ${String(du?.label || '').toUpperCase()}`, w), x0, y, C.Y); y += 12;
    T(L, 'EVERY ROLE OF THIS POSITION', x0, y, C.GR); y += 10;
    const allowed = api.dutiesForRole(S[s]?.role || 'MF');
    const rows = allowed.map((i) => [i, api.roleSuitability(p, i) | 0]).sort((a, b) => b[1] - a[1]);
    for (const [i, v] of rows) {
      if (y + 10 > R.y1 - 2) break;
      const d = api.duty(i), on = c.duty[s] === i, id = `sq:rd:${i}`;
      const reg = ui.region(id, x0 - 2, y - 2, R.x1 - 4, y + 9, { group: 'detail', ring: 'row', fire: () => ops().setDuty(s, i), help: `PLAY HIM AS ${d?.id || ''}`, tip: [String(d?.label || d?.id || '').toUpperCase(), { s: `${p.num} ${name(p)} FITS IT ${v}%`, ink: C.BR }], key: pageKeys });
      if (on) fillRect(L, x0 - 2, y - 2, R.x1 - 4, y + 9, C.HI); else if (reg.hover) fillRect(L, x0 - 2, y - 2, R.x1 - 4, y + 9, C.LO);
      T(L, d?.id || '?', x0, y, on ? C.Y : C.W);
      T(L, fit(String(d?.label || '').toUpperCase(), Math.max(0, w - 100)), x0 + 30, y, C.GR);
      meter(L, R.x1 - 70, y + 1, 40, v / 100, v >= 70 ? C.Y : v < 50 ? C.R : C.W, 5);
      TR(L, `${v}`, R.x1 - 8, y, on ? C.Y : C.W);
      y += 11;
    }
  }
  function ordersDetail(R) {
    const c = o(), s = st.slot, p = sq.xi[s]; if (!p) return;
    const S = ops().slots(), du = api.duty(c.duty[s]), gs = ops().groupsOf(s);
    pane(L, R.x0, R.y0, R.x1, R.y1, { title: `${S[s]?.tag || ''}  ${p.num} ${name(p)}`, right: `FIT ${ops().suit()[s] | 0}%`, rightInk: C.CY });
    const x0 = R.x0 + 6, w = R.x1 - R.x0 - 12, compact = lay.mode === 'compact';
    let y = R.y0 + 15;
    const rows = [{ label: 'ROLE', val: du?.id || '-', desc: String(du?.label || '').toUpperCase(), changed: false }]
      .concat(gs.map((g) => { const v = api.instGet(c.inst[s], g.key); return { label: String(g.label || g.key).toUpperCase(), val: g.opts[v]?.label || '-', desc: String(g.opts[v]?.desc || '').toUpperCase(), changed: v !== 0 }; }));
    const sw = compact ? 70 : 80, sx = R.x1 - sw - 38 - 6;
    rows.forEach((r, i) => {
      const rh = compact ? 22 : 24;
      if (y + rh > R.y1 + 2) return;
      const id = `sq:in:${i}`;
      const change = (d) => { st.irow = i; ops().instrChange(s, i, d); };
      const reg = ui.region(id, R.x0 + 2, y - 2, R.x1 - 2, y + rh - 4, {
        group: 'detail', ring: 'row', fire: () => change(1), help: r.desc || r.label,
        key: (ev) => {
          if (ev.type === 'left' || ev.type === 'right') { change(ev.type === 'left' ? -1 : 1); return true; }
          if (ev.type === 'up' || ev.type === 'down') { const j = i + (ev.type === 'down' ? 1 : -1); if (j < 0 || j >= rows.length) return false; ui.focus(`sq:in:${j}`); return true; }
          return pageKeys(ev);
        },
      });
      if (reg.hover || reg.focus) fillRect(L, R.x0 + 2, y - 2, R.x1 - 2, y + rh - 4, reg.focus ? C.HI : C.LO);
      T(L, fit(r.label, sx - x0 - 4), x0, y + 1, reg.focus ? C.W : C.GR);
      stepperBox(id, sx, y - 1, r.val, change, { w: sw, row: true, ink: r.changed ? C.Y : C.W });
      if (r.desc) drawSmall(L, r.desc.slice(0, ((w - 2) / 4) | 0), x0, y + 14, C.GR, { shadow: -1 });
      y += rh;
    });
    if (!gs.length && y + 9 < R.y1) T(L, 'NO ORDERS FOR THIS ROLE YET', x0, y + 4, C.GR);
  }
  function pageSlots(kind) {
    if (lay.mode === 'compact') {
      slotList(lay.list, kind);
      if (kind === 'roles') rolesDetail(lay.pane); else ordersDetail(lay.pane);
      return;
    }
    slotList(lay.list, kind);
    drawBoard({ ...lay.board, k: 2 }, {
      pick: (s) => { st.slot = s; select(sq.xi[s]?.num); }, selected: (s) => s === st.slot,
      over: kind === 'orders' ? orderMarks : null, help: () => 'CLICK A PLAYER TO SELECT HIM',
    });
    if (kind === 'roles') rolesDetail(lay.pane); else ordersDetail(lay.pane);
  }

  // ---------------------------------------------------------------- frame / events
  function watchers() {
    // flash() messages of the legacy state (refusals, AUTO, TRAP…) → toasts
    const n = sq.msgN | 0;
    if (n !== st.msgN) {
      st.msgN = n;
      const m = String(sq.msg || '');
      if (m && !/^SUB: /.test(m)) ui.toast({ kind: /^AUTO: BEST/.test(m) ? 'done' : 'bad', lines: [m] });
    }
    // a mouse / touch drop on a refused target → a red toast with the reason
    const dm = ui.dragMode;
    if (dm === 'mouse') {
      const r = ui.dragOver != null ? ui.rect(ui.dragOver) : null;
      st.watch = r && r.drop && !r.dropOk && r.dropLabel ? r.dropLabel : null;
    } else if (dm == null && st.watch) { ui.toast({ kind: 'bad', lines: [st.watch] }); st.watch = null; }
    else if (dm !== 'mouse') st.watch = null;
    // keyboard carry with no accepting target: say why and stop
    if (dm === 'carry' && !st.carryChecked) {
      st.carryChecked = true;
      if (ui.dragOver == null) {
        const p = playerOf(st.dragNum), a = rowOf(st.dragNum);
        let why = 'NO PLACE TO MOVE HIM';
        if (p && a >= 0) for (let b = 0; b < ops().squadRows(); b++) { const w = b !== a ? sq.moveWhy(a, b) : ''; if (w && w !== 'DROP ON A STARTER') { why = w; break; } }
        ui.closeOverlays();
        ui.toast({ kind: 'bad', lines: [why] });
      }
    }
    if (dm == null) st.carryChecked = false;
  }
  /**
   * ui.content decides where the runtime stacks the toasts (top-right of it) and how far the modal
   * backdrop reaches (y1): over the top of the board (kept free of tokens), else over a quiet strip
   * (compact: the bench strip's top edge / the bottom of the detail pane) — never over PLAY / BACK.
   */
  function toastArea(W) {
    const y1 = lay.yb;
    if (st.page === 'board') { const R = boardLayout(lay).ctl; return { x0: R.x0, y0: R.y1 - 60, x1: R.x1, y1 }; }   // U66
    if (lay.mode === 'compact') {
      if (st.page === 'squad') return { x0: lay.pane.x0, y0: lay.pane.y0 + 13, x1: lay.pane.x1 - 1, y1 };   // over the card, not the drop targets
      if (st.page === 'tactic') return { x0: lay.board.x0, y0: lay.board.y0 - 2, x1: lay.board.x1, y1 };
      return { x0: lay.pane.x0, y0: lay.pane.y1 - 36, x1: lay.pane.x1, y1 };
    }
    return { x0: lay.board.x0, y0: lay.board.y0, x1: lay.board.x1 - 1, y1 };
  }
  function draw(uiIn, uctx) {
    ui = uiIn; L = ui.layer;
    if (!o() || !sq.ops) return;
    sync();
    const W = L.w, H = L.h;
    const mode = (uctx && uctx.mode) || ui.mode || 'full';
    lay = squadLayout(W, H, mode === 'compact' ? 'compact' : 'full', st.page);
    ui.content = toastArea(W);
    if (st.lastPage !== st.page) { st.lastPage = st.page; }
    if (st.focusWant) { ui.focus(st.focusWant); st.focusWant = null; }
    topBar(W);
    pageTabs(W);
    if (st.page === 'squad') pageSquad();
    else if (st.page === 'tactic') pageTactic();
    else if (st.page === 'board') board.draw();
    else pageSlots(st.page);
    bottomBar(W, H);
    watchers();
  }
  /** Events the runtime did not use. Everything is consumed (the legacy screen must not see them). */
  function event(ev) {
    if (!o()) return false;
    const t = ev.type;
    if (t === 'back') { if (board.back()) return true; if (st.armed >= 0) st.armed = -1; else ops().leave(); return true; }
    if (t === 'pause') { ops().done(); return true; }
    if (t === 'auto') { if (st.page === 'squad') ops().autoLineup(); return true; }
    if (t === 'pageUp' || t === 'pageDown') { pageStep(t === 'pageDown' ? 1 : -1); return true; }
    if (t === 'tabNext' || t === 'tabPrev') { pageStep(t === 'tabNext' ? 1 : -1); return true; }
    return true;
  }
  return {
    draw, event,
    get page() { return st.page; }, setPage, get selNum() { return st.selNum; }, select, get state() { return st; }, board,
    rowOf, accept, doMove,
  };
}

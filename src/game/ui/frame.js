// frame.js — U21 fixed chrome of the manager UI (UI-U21.md §4, proposal A + C compact).
//
//   const rect = drawFrame(ui, model, { active: 'market', mode: ui.mode, nav, onNav, hints });
//   // rect = { x0, y0, x1, y1 }: the content area (inclusive); also stored in ui.content
//
// full (640×360 and larger layers):
//   top bar rows 0–16 (0–14 panel LO, 15 HI, 16 black): club badge + name, season / MD / position /
//   points | BAL, TRF, WAGES, window pill (yellow open / grey shut);
//   nav rail x 0–88 (0–87 LO, 88 black): items 19 px apart from y 21, active = PANEL fill + yellow
//   bar, badges (red count / yellow "!"); bottom bar 14 px (help line | hints for the last device).
//   content = x 89 .. w−1, y 17 .. h−15 (551×329 at 640×360; grows with the layer).
// compact (480×270): top bar 0–13 (13 black); bottom tabs 22 px (HUB SQUAD MARKET CLUB LEAGUE, w/5
//   each); a 1-row help line above the tabs (hints on it except on touch).
//   content = x 0 .. w−1, y 14 .. h−36.
//
// model (plain data, preformatted strings; see FRAME_SAMPLE):
//   { club, colours: [a, b] (palette idx), season, md, pos, pts, bal, trf, wages,
//     window: { open, text, tip? }, badges: { [navId]: n | '!' }, badgeDrop?: { accept, onDrop },
//     tips?: { bal, trf, wages } }
// Regions: rail items / tabs = focus group 'nav' (TAB reaches it), `nav:<id>` ids, fire → onNav(item);
// the club badge `frame:badge` is a drop target when model.badgeDrop is given (drop a player = bid).

import { UI } from './palette.js';
import { ICON } from './icons.js';
import { T, TR, tw, fillRect, icon, miniBadge, hints as drawHints, hintsW, fit, NS } from './kit.js';

const C = UI;

/** Nav rail items (full layout). badge: count or '!' from model.badges[id]. */
export const NAV_ITEMS = Object.freeze([
  { id: 'hub', icon: ICON.home, label: 'HUB', help: 'NEXT MATCH, TABLE, INBOX AND THE BOARD' },
  { id: 'squad', icon: ICON.shirt, label: 'SQUAD', help: 'YOUR PLAYERS AND THE LINE-UP' },
  { id: 'staff', icon: ICON.whistle, label: 'STAFF', help: 'COACHES, TRAINING AND THE MORALE' },   // U63
  { id: 'tactics', icon: ICON.tactic, label: 'TACTICS', help: 'FORMATION, ROLES AND SET PIECES' },
  { id: 'market', icon: ICON.swap, label: 'MARKET', help: 'SEARCH PLAYERS, BID, LOAN, SHORTLIST' },
  { id: 'offers', icon: ICON.mail, label: 'OFFERS', help: 'BIDS FOR YOUR PLAYERS' },
  { id: 'contracts', icon: ICON.scroll, label: 'CONTRACTS', help: 'RENEW OR RELEASE YOUR PLAYERS' },
  { id: 'finances', icon: ICON.money, label: 'FINANCES', help: 'BALANCE, WAGES AND BUDGETS' },
  { id: 'business', icon: ICON.deal, label: 'BUSINESS', help: 'SPONSORS, TV, TICKETS, STADIUM AND BANK' },
  { id: 'board', icon: ICON.star, label: 'BOARD', help: 'WHAT THE BOARD EXPECTS' },
  { id: 'league', icon: ICON.list, label: 'LEAGUE', help: 'TABLE AND FIXTURES' },
  { id: 'results', icon: ICON.ball, label: 'RESULTS', help: 'RESULTS AND SCORERS' },
  { id: 'cups', icon: ICON.cup, label: 'CUPS', help: 'THE NATIONAL CUP, EUROPE AND YOUR TROPHIES' },   // U64
  { id: 'news', icon: ICON.news, label: 'NEWS', help: 'THE INBOX' },
  { id: 'save', icon: ICON.disk, label: 'SAVE', help: 'SAVE THE CAREER' },
]);

/** Compact bottom tabs; `ids` = the nav ids each tab stands for (active + badge sum). */
export const COMPACT_TABS = Object.freeze([
  { id: 'hub', icon: ICON.home, label: 'HUB', ids: ['hub'], help: 'NEXT MATCH, TABLE AND INBOX' },
  { id: 'squad', icon: ICON.shirt, label: 'SQUAD', ids: ['squad', 'tactics', 'staff'], help: 'PLAYERS, LINE-UP AND TACTICS' },
  { id: 'market', icon: ICON.swap, label: 'MARKET', ids: ['market', 'offers', 'transfers', 'scouts'], help: 'MARKET, OFFERS AND TRANSFERS' },
  { id: 'club', icon: ICON.money, label: 'CLUB', ids: ['club', 'contracts', 'finances', 'business', 'board', 'save'], help: 'CONTRACTS, FINANCES, BOARD, SAVE' },
  { id: 'league', icon: ICON.list, label: 'LEAGUE', ids: ['league', 'results', 'cups', 'news'], help: 'TABLE, RESULTS AND NEWS' },
]);

/** Bottom-bar hints per device: [cap, text, kind]. */
export const HINTS = Object.freeze({
  key: [['ENTER', 'OK'], ['ESC', 'BACK'], ['TAB', 'PANEL'], ['◀▶', 'MOVE']],
  pad: [['A', 'OK', 'pad'], ['B', 'BACK', 'pad'], ['X', 'MENU', 'pad'], ['LB', '', 'pad'], ['RB', 'PANEL', 'pad']],
  mouse: [['CLICK', 'SELECT', 'mouse'], ['R-CLICK', 'MENU', 'mouse'], ['WHEEL', 'SCROLL', 'mouse']],
  touch: [['TAP', 'SELECT', 'touch'], ['HOLD', 'MENU', 'touch']],
});

/** Sample model (kit shots, tests). */
export const FRAME_SAMPLE = Object.freeze({
  club: 'LEEDS', colours: [C.Y, C.W], season: '1990-91', md: 'MD 12/38', pos: '7TH', pts: '17 PTS',
  bal: '2.44M', trf: '980K', wages: '330K/610K', window: { open: true, text: 'SUMMER WINDOW 4 WK' },
  badges: { offers: 2, contracts: '!', news: 3 },
});

function hintItems(ui, opts) {
  const h = opts.hints || ui.hints;
  const d = ui.device || 'mouse';
  if (!h) return HINTS[d] || HINTS.mouse;
  if (typeof h === 'function') return h(d) || [];
  if (Array.isArray(h)) return h;
  return h[d] || HINTS[d] || [];
}
const badgeOf = (model, id) => (model.badges ? model.badges[id] : null);

function navBadge(L, b, xr, y) {
  const s = String(b), bw = tw(s) + 4;
  fillRect(L, xr - bw, y, xr, y + 8, b === '!' ? C.Y : C.R);
  T(L, s, xr - bw + 2, y + 1, b === '!' ? C.K : C.W, NS);
}

function windowPill(L, model, xr, y) {
  const w = model.window || { open: false, text: 'WINDOW SHUT' };
  const s = w.text || (w.open ? 'WINDOW OPEN' : 'WINDOW SHUT');
  const pw = tw(s) + 8;
  fillRect(L, xr - pw + 1, y, xr, y + 9, w.open ? C.Y : C.HI);
  T(L, s, xr - pw + 5, y + 1, w.open ? C.K : C.GR, NS);
  return xr - pw + 1;
}

/** Draw the chrome and declare its regions; returns the content rect. */
export function drawFrame(ui, model, opts = {}) {
  const mode = opts.mode || ui.mode || 'full';
  return mode === 'compact' ? compact(ui, model, opts) : full(ui, model, opts);
}

function full(ui, model, opts) {
  const L = ui.layer, W = L.w, H = L.h;
  const nav = opts.nav || NAV_ITEMS, active = opts.active;
  // ---- top bar
  fillRect(L, 0, 0, W - 1, 14, C.LO); fillRect(L, 0, 15, W - 1, 15, C.HI); fillRect(L, 0, 16, W - 1, 16, C.K);
  const col = model.colours || [C.W, C.W];
  miniBadge(L, 4, 2, col[0], col[1]);
  ui.region('frame:badge', 2, 0, 17, 15, {
    focus: false, tip: model.badgeTip || [model.club || ''], drop: model.badgeDrop || null,
    help: model.badgeDrop ? 'DROP A PLAYER ON YOUR BADGE TO BID' : null,
  });
  // right side first (it decides how much room the left text has)
  let x = W - 4;
  x = windowPill(L, model, x, 3);
  const wtip = model.window && model.window.tip;
  if (wtip) ui.region('frame:window', x, 2, W - 4, 13, { focus: false, tip: wtip });
  x -= 10;
  const seg = (id, lab, val, ink) => {
    if (val == null) return;
    const x1 = x;
    x = TR(L, val, x, 4, ink) - 4; x = TR(L, lab, x, 4, C.GR) - 12;
    const tip = model.tips && model.tips[id];
    if (tip) ui.region('frame:' + id, x + 12, 2, x1, 13, { focus: false, tip });
  };
  seg('wages', 'WAGES', model.wages, C.W); seg('trf', 'TRF', model.trf, C.Y); seg('bal', 'BAL', model.bal, C.W);
  const name = model.club || '';
  T(L, name, 19, 4, C.W);
  const info = [model.season, model.md, model.pos, model.pts].filter(Boolean).join('  ');
  const ix = 19 + tw(name) + 12;
  if (info) T(L, fit(info, x - ix), ix, 4, C.GR);
  // ---- nav rail
  const y1 = H - 15;
  fillRect(L, 0, 17, 87, y1, C.LO); fillRect(L, 88, 17, 88, y1, C.K);
  const step = Math.max(14, Math.min(19, ((y1 - 21 - 16) / Math.max(1, nav.length)) | 0));
  for (let i = 0; i < nav.length; i++) {
    const it = nav[i], y = 21 + i * step, id = 'nav:' + it.id;
    const on = it.id === active;
    const st = ui.region(id, 2, y - 2, 86, y + 13, {
      group: 'nav', fire: () => (opts.onNav ? opts.onNav(it) : it.fire ? it.fire() : undefined),
      help: it.help || null, tip: it.tip || null, ring: 'box',
    });
    if (on) { fillRect(L, 2, y - 2, 86, y + 13, C.P); fillRect(L, 2, y - 2, 3, y + 13, C.Y); }
    else if (st.hover) fillRect(L, 2, y - 2, 86, y + 13, C.HI);
    icon(L, it.icon, 8, y + 2, on ? C.Y : C.W);
    T(L, it.label, 19, y + 2, on ? C.Y : st.hover ? C.W : C.GR);
    const b = it.badge ?? badgeOf(model, it.id);
    if (b) navBadge(L, b, 83, y + 1);
  }
  const d = ui.device;
  if (d === 'key' || d === 'pad') T(L, d === 'pad' ? 'LB RB: NAV' : 'TAB: NAV', 8, H - 30, C.HI, NS);
  // ---- bottom bar
  fillRect(L, 0, H - 14, W - 1, H - 14, C.HI); fillRect(L, 0, H - 13, W - 1, H - 1, C.LO);
  const hi = hintItems(ui, opts), hw = hintsW(hi);
  if (hi.length) drawHints(L, hi, 0, H - 11, { xr: W - 4 });
  const help = ui.help;
  if (help) { icon(L, ICON.ok, 4, H - 10, C.CY); T(L, fit(help, W - 4 - hw - 16 - 14), 14, H - 9, C.W); }
  const rect = { x0: 89, y0: 17, x1: W - 1, y1: H - 15 };
  ui.content = rect;
  return rect;
}

function compact(ui, model, opts) {
  const L = ui.layer, W = L.w, H = L.h;
  const active = opts.active;
  const tabs = opts.tabs || COMPACT_TABS;
  // ---- top bar
  fillRect(L, 0, 0, W - 1, 12, C.LO); fillRect(L, 0, 13, W - 1, 13, C.K);
  const col = model.colours || [C.W, C.W];
  miniBadge(L, 2, 1, col[0], col[1]);
  ui.region('frame:badge', 0, 0, 14, 12, { focus: false, tip: model.badgeTip || [model.club || ''], drop: model.badgeDrop || null });
  let x = windowPill(L, model, W - 4, 2) - 8;
  if (model.trf != null) { x = TR(L, model.trf, x, 3, C.Y) - 4; x = TR(L, 'TRF', x, 3, C.GR) - 10; }
  if (model.bal != null) x = TR(L, model.bal, x, 3, C.W) - 10;
  const left = [model.club, model.pos, model.md].filter(Boolean).join('  ');
  T(L, fit(left, x - 16), 16, 3, C.W);
  // ---- tabs (touch targets w/5 × 22)
  const ty = H - 22, n = tabs.length, tw0 = (W / n) | 0;
  fillRect(L, 0, ty - 1, W - 1, ty - 1, C.K); fillRect(L, 0, ty, W - 1, H - 1, C.LO);
  for (let i = 0; i < n; i++) {
    const t = tabs[i], x0 = i * tw0, x1 = i === n - 1 ? W - 1 : x0 + tw0 - 1;
    const on = t.id === active || (t.ids && t.ids.includes(active));
    const st = ui.region('nav:' + t.id, x0, ty, x1, H - 1, {
      group: 'nav', fire: () => (opts.onNav ? opts.onNav(t) : t.fire ? t.fire() : undefined), help: t.help || null, ring: 'box',
    });
    if (on) { fillRect(L, x0 + 1, ty, x1 - 1, H - 1, C.P); fillRect(L, x0 + 1, ty, x1 - 1, ty + 1, C.Y); }
    else if (st.hover) fillRect(L, x0 + 1, ty, x1 - 1, H - 1, C.HI);
    const w = 14 + 3 + tw(t.label), lx = x0 + ((x1 - x0 + 1 - w) >> 1);
    icon(L, t.icon, lx, ty + 4, on ? C.Y : C.GR, 2);
    T(L, t.label, lx + 17, ty + 8, on ? C.Y : st.hover ? C.W : C.GR);
    let b = null;
    for (const id of t.ids || [t.id]) { const v = badgeOf(model, id); if (v === '!') b = b || '!'; else if (v) b = (typeof b === 'number' ? b : 0) + v; }
    if (b) { const s = String(b), bw = tw(s) + 4; fillRect(L, lx - 6, ty + 1, lx - 6 + bw, ty + 9, b === '!' ? C.Y : C.R); T(L, s, lx - 4, ty + 2, b === '!' ? C.K : C.W, NS); }
    if (i) fillRect(L, x0, ty + 3, x0, H - 4, C.HI);
  }
  // ---- help line above the tabs (hints on it except on touch)
  const hy = ty - 12;
  fillRect(L, 0, hy, W - 1, hy, C.HI); fillRect(L, 0, hy + 1, W - 1, ty - 2, C.LO);
  const hi = ui.device === 'touch' ? [] : hintItems(ui, opts), hw = hintsW(hi);
  if (hi.length) drawHints(L, hi, 0, hy + 1, { xr: W - 4 });
  const help = ui.help;
  if (help) T(L, fit(help, W - 8 - hw - 8), 4, hy + 2, C.W);
  const rect = { x0: 0, y0: 14, x1: W - 1, y1: hy - 1 };
  ui.content = rect;
  return rect;
}

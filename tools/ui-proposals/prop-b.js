// prop-b.js — Proposal B "ESCRITORIO 16 BITS": a 640×360 desktop in the style of early-90s home-computer
// management games: menu bar with pull-down menus, overlapping draggable windows with gadgets (close,
// zoom, depth, resize), a dock with the open windows, right-click context menus, requesters.
import {
  C, T, TR, TC, NS, tw, rect, box, plot, pane, button, focusRing, tooltip, vscroll, chip, hints, toast, meter,
  attrBar, sprite, ICON, CURSOR, HAND, GRAB, FIG, badge, miniPitch, token, th, dashed, ghost, pitchBg, menu, checker,
} from './kit.js';
import { MARKET, SQUAD, TABLE, NEWS } from './data.js';

export const W = 640, H = 360;
export const FRAMES = [
  ['propB_hub', 'B', 'hub', 'B · ESCRITORIO 16 BITS — escritorio con ventanas y menú desplegable'],
  ['propB_market', 'B', 'market', 'B · ESCRITORIO 16 BITS — mercado con menú contextual (clic derecho) y ficha en otra ventana'],
  ['propB_squad', 'B', 'squad', 'B · ESCRITORIO 16 BITS — arrastrar de la ventana PLANTILLA a la ventana TÁCTICA'],
];

const MENUS = ['SOCCER', 'CLUB', 'TEAM', 'MARKET', 'LEAGUE', 'WINDOWS'];
function menubar(L, open = -1) {
  rect(L, 0, 0, W - 1, 10, C.W); rect(L, 0, 11, W - 1, 11, C.K);
  let x = 4; const xs = [];
  MENUS.forEach((m, i) => {
    const w = tw(m) + 10; xs.push(x);
    if (i === open) rect(L, x, 0, x + w - 1, 10, C.K);
    T(L, m, x + 5, 2, i === open ? C.W : C.K, NS); x += w;
  });
  const xr = TR(L, 'BAL 2.44M  TRF 980K  SAT 17 NOV 1990', W - 6, 2, C.K, NS) - 10;
  rect(L, xr - tw('SUMMER WINDOW') - 7, 1, xr, 9, C.Y); T(L, 'SUMMER WINDOW', xr - tw('SUMMER WINDOW') - 3, 2, C.K, NS);
  return xs;
}
const DOCK = [['home', 'HUB'], ['shirt', 'SQUAD', 1], ['tactic', 'TACTIC', 1], ['swap', 'MARKET', 1], ['mail', 'OFFERS', 0, 2], ['scroll', 'CONTRACTS'],
  ['money', 'FINANCE'], ['star', 'BOARD'], ['list', 'TABLE', 1], ['news', 'NEWS', 1, 3], ['disk', 'SAVE']];
function dock(L, hover = -1) {
  const n = DOCK.length, bw = 22, x0 = (W - n * (bw + 3)) >> 1, y0 = H - 25;
  rect(L, x0 - 6, y0 - 3, x0 + n * (bw + 3) + 3, H - 1, C.LO); box(L, x0 - 6, y0 - 3, x0 + n * (bw + 3) + 3, H + 2, C.W);
  DOCK.forEach(([ic, lab, open, badgeN], i) => {
    const x = x0 + i * (bw + 3), y = y0 + (i === hover ? -3 : 0);
    rect(L, x, y, x + bw - 1, y + 17, i === hover ? C.HI : C.P); box(L, x, y, x + bw - 1, y + 17, C.K);
    rect(L, x, y, x + bw - 2, y, C.GR);
    sprite(L, ICON[ic], x + 4, y + 2, 2, { '#': i === hover ? C.Y : C.W });
    if (open) rect(L, x + 9, y0 + 20, x + 12, y0 + 21, C.Y);
    if (badgeN) { rect(L, x + bw - 7, y - 2, x + bw, y + 6, C.R); T(L, String(badgeN), x + bw - 5, y - 1, C.W, NS); }
    if (i === hover) tooltip(L, x - 6, y - 18, [DOCK[i][1] + ' (F' + (i + 1) + ')'], { tail: 'down', tx: x + 10 });
  });
}

/** A window: title bar with stripes when active, close / zoom / depth gadgets, resize corner. */
function win(L, x0, y0, x1, y1, title, { active = false, status = null } = {}) {
  rect(L, x0 + 3, y0 + 3, x1 + 3, y1 + 3, C.K);
  rect(L, x0, y0, x1, y1, C.P);
  box(L, x0, y0, x1, y1, C.K); box(L, x0 + 1, y0 + 1, x1 - 1, y1 - 1, active ? C.W : C.GR);
  // title bar
  const ty0 = y0 + 2, ty1 = y0 + 12;
  if (active) for (let y = ty0; y <= ty1; y++) rect(L, x0 + 2, y, x1 - 2, y, (y - ty0) % 2 ? C.GA : C.HI);
  else rect(L, x0 + 2, ty0, x1 - 2, ty1, C.LO);
  rect(L, x0 + 2, ty1 + 1, x1 - 2, ty1 + 1, C.K);
  // close gadget
  const g = (gx, draw) => { rect(L, gx, ty0, gx + 10, ty1, active ? C.W : C.GR); box(L, gx, ty0, gx + 10, ty1, C.K); draw(gx); };
  g(x0 + 2, (gx) => rect(L, gx + 4, ty0 + 4, gx + 6, ty0 + 6, C.K));
  const tl = title, tx = x0 + 18;
  rect(L, tx - 2, ty0, tx + tw(tl) + 2, ty1, active ? C.P : C.LO);
  T(L, tl, tx, ty0 + 2, active ? C.W : C.GR);
  // zoom + depth gadgets
  g(x1 - 24, (gx) => { box(L, gx + 2, ty0 + 2, gx + 8, ty0 + 8, C.K); rect(L, gx + 3, ty0 + 3, gx + 5, ty0 + 5, C.K); });
  g(x1 - 12, (gx) => { box(L, gx + 2, ty0 + 2, gx + 6, ty0 + 6, C.K); rect(L, gx + 4, ty0 + 4, gx + 8, ty0 + 8, C.GR); box(L, gx + 4, ty0 + 4, gx + 8, ty0 + 8, C.K); });
  // status line + resize corner
  if (status) { rect(L, x0 + 2, y1 - 11, x1 - 2, y1 - 11, C.K); rect(L, x0 + 2, y1 - 10, x1 - 2, y1 - 2, C.LO); T(L, status, x0 + 5, y1 - 9, C.GR); }
  for (let i = 0; i < 4; i++) for (let j = 0; j <= i; j++) plot(L, x1 - 3 - j * 2, y1 - 9 + i * 2, active ? C.W : C.GR);
  return { cx0: x0 + 3, cy0: ty1 + 3, cx1: x1 - 3, cy1: y1 - (status ? 13 : 3) };
}

export function hub(L) {
  pitchBg(L);
  // desktop icons (dragging a file onto the dock-like world)
  // windows back to front
  const t = win(L, 336, 46, 630, 218, 'LEAGUE TABLE - FIRST DIVISION', { status: 'PAGE 1/2' });
  T(L, 'POS CLUB            P  GD  PTS', t.cx0 + 4, t.cy0 + 2, C.GR);
  TABLE.forEach(([pos, club, p, gd, pts], i) => {
    const y = t.cy0 + 13 + i * 9, me = club === 'LEEDS';
    if (me) rect(L, t.cx0, y - 1, t.cx1 - 9, y + 7, C.HI);
    TR(L, String(pos), t.cx0 + 16, y, C.GR); T(L, club, t.cx0 + 28, y, me ? C.Y : C.W); TR(L, String(p), t.cx0 + 124, y, C.GR); TR(L, (gd > 0 ? '+' : '') + gd, t.cx0 + 148, y, C.GR); TR(L, String(pts), t.cx0 + 172, y, me ? C.Y : C.W);
  });
  vscroll(L, t.cx1 - 7, t.cy0, t.cy1, 0, 0.5);
  const ib = win(L, 12, 234, 398, 332, 'INBOX (3 NEW)', { status: '10 MESSAGES' });
  NEWS.slice(0, 11).forEach(([ic, txt, wk, unread], i) => {
    const y = ib.cy0 + 3 + i * 11; if (y > ib.cy1 - 9) return;
    if (unread) rect(L, ib.cx0 + 3, y + 2, ib.cx0 + 5, y + 4, C.Y);
    sprite(L, ICON[ic], ib.cx0 + 9, y, 1, ic === 'warn' ? null : { '#': unread ? C.W : C.GR });
    T(L, txt, ib.cx0 + 20, y, unread ? C.W : C.GR); TR(L, wk, ib.cx1 - 12, y, C.GR);
  });
  vscroll(L, ib.cx1 - 7, ib.cy0, ib.cy1, 0, 0.8);
  const fin = win(L, 420, 230, 630, 330, 'FINANCES', {});
  T(L, 'BALANCE', fin.cx0 + 4, fin.cy0 + 3, C.GR); TR(L, '2.44M', fin.cx1 - 4, fin.cy0 + 3, C.W);
  T(L, 'TRANSFER BUDGET', fin.cx0 + 4, fin.cy0 + 13, C.GR); TR(L, '980K', fin.cx1 - 4, fin.cy0 + 13, C.Y);
  T(L, 'WAGES', fin.cx0 + 4, fin.cy0 + 23, C.GR); TR(L, '330K / 610K', fin.cx1 - 4, fin.cy0 + 23, C.W);
  meter(L, fin.cx0 + 4, fin.cy0 + 35, fin.cx1 - fin.cx0 - 8, 330 / 610, C.GA, 6);
  T(L, 'BOARD 64%', fin.cx0 + 4, fin.cy0 + 47, C.GR); meter(L, fin.cx0 + 64, fin.cy0 + 48, fin.cx1 - fin.cx0 - 70, 0.64, C.Y, 6);
  // active: NEXT MATCH
  const nm = win(L, 40, 98, 360, 224, 'NEXT MATCH - MATCHDAY 12', { active: true, status: 'AWAY - WINDY - GALE NW' });
  badge(L, nm.cx0 + 30, nm.cy0 + 8, 'WHI', C.W, C.CY, 2);
  badge(L, nm.cx1 - 72, nm.cy0 + 8, 'LEE', C.Y, C.W, 2);
  TC(L, 'VS', (nm.cx0 + nm.cx1) >> 1, nm.cy0 + 20, C.R, { scale: 2, outline: -1 });
  TC(L, 'WHITE CITY 19TH', nm.cx0 + 51, nm.cy0 + 46, C.GR); TC(L, 'LEEDS 7TH', nm.cx1 - 51, nm.cy0 + 46, C.GR);
  button(L, nm.cx0 + 14, nm.cy0 + 64, 'PLAY', 'primary', { w: 60 }); focusRing(L, nm.cx0 + 14, nm.cy0 + 64, nm.cx0 + 73, nm.cy0 + 76, { arrow: false });
  button(L, nm.cx0 + 86, nm.cy0 + 64, 'SIMULATE', 'normal', { w: 70 });
  button(L, nm.cx0 + 168, nm.cy0 + 64, 'TACTIC...', 'normal', { w: 70 });
  // menu bar + open CLUB menu
  const xs = menubar(L, 1);
  menu(L, xs[1], 11, [['CONTRACTS...', 'C'], ['FINANCES...', 'F7'], ['THE BOARD...', 'F8'], ['STADIUM...', '', 'off'], '-', ['SAVE CAREER', 'F5'], ['QUIT TO TITLE', 'ESC']], { hover: 0 });
  sprite(L, CURSOR, xs[1] + 60, 20);
  tooltip(L, 182, 30, ['4 CONTRACTS END IN JUNE'], { tail: 'up', tx: 188 });
  toast(L, 420, 16, 214, ['NEW BID: TOTTENHAM 1.2M', 'FOR SPEEDE - SEE OFFERS'], { edge: C.Y, icon: ICON.mail });
  dock(L, -1);
}

export function market(L) {
  pitchBg(L);
  // card window (behind, right)
  const cw = win(L, 388, 22, 632, 318, 'CARD - HUGHTEN', { status: 'PHASE 1 OF 2: FEE' });
  sprite(L, FIG, cw.cx1 - 34, cw.cy0 + 6, 3, { S: C.R, P: C.W, k: C.R, s: C.OR });
  [['CLUB', 'LIVERPOOL'], ['POS', 'DF  AGE 28'], ['OVR', '8.2 / POT 8'], ['VALUE', '479K'], ['ASKING', '600K'], ['CONTRACT', '1993 21.2K/M']].forEach(([k, v], i) => { T(L, k, cw.cx0 + 4, cw.cy0 + 4 + i * 9, C.GR); T(L, v, cw.cx0 + 64, cw.cy0 + 4 + i * 9, C.W); });
  // menu bar
  menubar(L, 3);
  // market window (front, active)
  const m = win(L, 8, 18, 430, 334, 'TRANSFER MARKET - 312 PLAYERS', { active: true, status: 'RIGHT-CLICK A PLAYER FOR ACTIONS' });
  let x = m.cx0 + 3; const fy = m.cy0 + 2;
  x += chip(L, x, fy, 'AGE 21-29') + 4; x += chip(L, x, fy, 'OVR 8+') + 4; x += chip(L, x, fy, 'FREE AGENTS', 'off') + 4; x += chip(L, x, fy, '+', 'off') + 4;
  const hy = fy + 15; rect(L, m.cx0, hy - 2, m.cx1, hy + 8, C.HI);
  // column headers as buttons (click to sort)
  const cols = [['NAME', 6, 0], ['POS', 90, 0], ['AGE', 120, 0], ['OVR', 148, -1], ['CLUB', 176, 0], ['PRICE', 210, 0], ['VALUE', 262, 0], ['', 314, 0]];
  cols.forEach(([s, cx, so], i) => { if (i) rect(L, m.cx0 + cx - 3, hy - 2, m.cx0 + cx - 3, hy + 8, C.K); th(L, s, m.cx0 + cx, hy, { sorted: so }); });
  MARKET.slice(0, 26).forEach(([n, pos, age, ovr, club, price, value, flag], i) => {
    const y = hy + 12 + i * 10; if (y > m.cy1 - 9) return;
    if (i === 8) rect(L, m.cx0, y - 2, m.cx1 - 9, y + 8, C.Y);
    const sel = i === 8, ink = sel ? C.K : C.W, o = sel ? NS : undefined;
    T(L, n, m.cx0 + 6, y, ink, o); T(L, pos, m.cx0 + 90, y, sel ? C.K : C.GR, o); T(L, String(age), m.cx0 + 120, y, sel ? C.K : C.GR, o);
    T(L, ovr.toFixed(1), m.cx0 + 148, y, sel ? C.K : ovr >= 9 ? C.Y : C.W, o); T(L, club, m.cx0 + 176, y, sel ? C.K : C.GR, o);
    T(L, price, m.cx0 + 210, y, ink, o); T(L, value, m.cx0 + 262, y, sel ? C.K : C.GR, o);
    if (flag) T(L, flag, m.cx0 + 314, y, sel ? C.R : { BUDG: C.R, NFS: C.R, FRGN: C.OR, FREE: C.CY, LIST: C.Y, LOAN: C.CY }[flag], o);
  });
  vscroll(L, m.cx1 - 7, hy + 10, m.cy1, 0.05, 0.12);
  // context menu
  const ry = hy + 12 + 8 * 10;
  menu(L, m.cx0 + 70, ry + 6, [['VIEW CARD', 'ENTER'], ['MAKE A BID...', 'B'], ['ASK FOR A LOAN', 'L', 'off'], '-', ['ADD TO SHORTLIST', 'S'], ['COMPARE WITH...', 'C'], ['SCOUT REPORT', 'R'], '-', ['WATCH: NEXT MATCH', '']], { hover: 1 });
  sprite(L, CURSOR, m.cx0 + 130, ry + 24);
  tooltip(L, m.cx0 + 186, ry + 32, ['HAGY: 1.5M ASKED', { s: 'YOUR BUDGET 980K', ink: C.R }], { tail: 'up', tx: m.cx0 + 196 });
  dock(L, -1);
}

export function squad(L) {
  pitchBg(L);
  menubar(L, -1);
  // squad window (left, inactive while dragging out of it)
  const s = win(L, 8, 18, 250, 332, 'SQUAD - 18 PLAYERS', { status: 'DRAG A NAME ONTO THE PITCH' });
  rect(L, s.cx0, s.cy0, s.cx1, s.cy0 + 10, C.LO); T(L, '#  NAME        ROL OVR FIT', s.cx0 + 2, s.cy0 + 2, C.GR);
  SQUAD.forEach(([n, name, pos, role, ovr, fit], i) => {
    const y = s.cy0 + 14 + i * 13 + (i >= 11 ? 6 : 0); if (y > s.cy1 - 9) return;
    if (i === 11) rect(L, s.cx0 + 2, y - 5, s.cx1 - 10, y - 5, C.GR);
    if (name === 'KAMMARA') { dashed(L, s.cx0 + 1, y - 2, s.cx1 - 10, y + 8, C.Y, 2); return; }
    TR(L, String(n), s.cx0 + 12, y, C.GR); T(L, name, s.cx0 + 20, y, i >= 11 ? C.GR : C.W);
    T(L, i < 11 ? role : pos, s.cx0 + 92, y, C.GR); TR(L, ovr.toFixed(1), s.cx0 + 134, y, ovr >= 8 ? C.Y : C.W);
    TR(L, fit + '%', s.cx0 + 164, y, fit < 85 ? C.R : C.GR);
  });
  vscroll(L, s.cx1 - 7, s.cy0, s.cy1, 0, 0.9);
  // player info window (small)
  const pi = win(L, 262, 232, 446, 332, 'KAMMARA', {});
  sprite(L, FIG, pi.cx0 + 6, pi.cy0 + 6, 3, { S: C.W, P: C.W, k: C.W, s: C.BR });
  [['CM 7.1', C.Y], ['AGE 32', C.W], ['FIT 98%', C.W], ['ENDS 1991', C.R]].forEach(([v, ink], i) => T(L, v, pi.cx0 + 38, pi.cy0 + 6 + i * 10, ink));
  [['TCK', 7], ['PAS', 8], ['END', 6]].forEach(([k, v], i) => { T(L, k, pi.cx0 + 100, pi.cy0 + 6 + i * 10, C.GR); attrBar(L, pi.cx0 + 122, pi.cy0 + 7 + i * 10, v); });
  // tactics window (active drop target)
  const t = win(L, 262, 18, 632, 222, 'TACTIC - 4-4-2 BALANCED', { active: true, status: 'DROP ON A SHIRT TO SWAP' });
  miniPitch(L, t.cx0 + 1, t.cy0 + 1, t.cx1 - 1, t.cy1 - 1, { portrait: false });
  const X0 = t.cx0 + 6, X1 = t.cx1 - 6, Y0 = t.cy0 + 6, Y1 = t.cy1 - 6, cy = (Y0 + Y1) >> 1, wx = (f) => Math.round(X0 + (X1 - X0) * f), hy = (f) => Math.round(Y0 + (Y1 - Y0) * f);
  const XI = [[0.05, 0.5, 1, 'LUKICH'], [0.2, 0.12, 2, 'STERLANT'], [0.17, 0.38, 5, 'FAIRCLOW'], [0.17, 0.62, 6, 'WHITTE'], [0.2, 0.88, 3, 'SNODDIN'],
    [0.42, 0.12, 7, 'STRACHEN'], [0.38, 0.38, 4, 'BATTEY'], [0.38, 0.62, 10, 'MCALISTAIR'], [0.42, 0.88, 11, 'SPEEDE'], [0.62, 0.36, 9, 'CHAPMANN'], [0.62, 0.64, 8, 'SHUT']];
  XI.forEach(([fx, fy, n, name]) => token(L, wx(fx), hy(fy), n, name, { shirt: C.W, trim: C.CY, state: name === 'BATTEY' ? 'target' : 'normal' }));
  // opponent shadow (where the next opponent plays): hollow markers
  [[0.8, 0.3], [0.8, 0.7], [0.7, 0.5]].forEach(([fx, fy]) => { const x = wx(fx), y = hy(fy); for (let a = 0; a < 360; a += 30) plot(L, Math.round(x + 4 * Math.cos(a * Math.PI / 180)), Math.round(y + 4 * Math.sin(a * Math.PI / 180)), C.R); });
  T(L, 'NEXT: WHITE CITY', t.cx1 - 104, t.cy0 + 4, C.R);
  // drag ghost: dithered body + solid text, grab cursor on the target shirt
  const tx = wx(0.38), ty = hy(0.38);
  const lab = '15 KAMMARA CM 7.1', gw = tw(lab) + 8, gx1 = tx - 6, gx0 = gx1 - gw, gy = ty - 4;
  ghost(L, (G) => rect(G, gx0, gy - 6, gx1, gy + 6, C.P));
  box(L, gx0, gy - 6, gx1, gy + 6, C.Y); T(L, lab, gx0 + 4, gy - 3, C.W);
  sprite(L, GRAB, tx - 4, ty - 3);
  tooltip(L, tx + 10, ty + 12, ['SWAP: KAMMARA IN, BATTEY OUT', { s: 'CM 92% - TEAM OVR -0.1', ink: C.BR }], { tx: tx + 14 });
  dock(L, -1);
}

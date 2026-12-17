// prop-a.js — Proposal A "PANTALLA ANCHA": a 640×360 UI layer (the pitch keeps its own frame),
// fixed chrome (top bar, left nav rail, bottom help/hint bar), multi-pane screens (list + detail).
import {
  C, T, TR, TC, NS, tw, rect, box, plot, pane, button, focusRing, tooltip, vscroll, chip, hints, toast, meter,
  attrBar, sprite, ICON, CURSOR, HAND, GRAB, FIG, badge, miniPitch, token, th, dashed, ghost, pitchBg,
} from './kit.js';
import { MARKET, SQUAD, TABLE, NEWS, FLAGTXT } from './data.js';

export const W = 640, H = 360;
const NAV = [
  ['home', 'HUB'], ['shirt', 'SQUAD'], ['tactic', 'TACTICS'], ['swap', 'MARKET'], ['mail', 'OFFERS', 2], ['scroll', 'CONTRACTS', '!'],
  ['money', 'FINANCES'], ['star', 'BOARD'], ['list', 'LEAGUE'], ['ball', 'RESULTS'], ['news', 'NEWS', 3], ['disk', 'SAVE'],
];

function chrome(L, active, help, hintItems, hoverNav = -1) {
  pitchBg(L);
  // top bar
  rect(L, 0, 0, W - 1, 14, C.LO); rect(L, 0, 15, W - 1, 15, C.HI); rect(L, 0, 16, W - 1, 16, C.K);
  rect(L, 3, 0, 23, 15, C.LO); sprite(L, ICON.shirt, 6, 4, 1, { '#': C.W }); rect(L, 9, 6, 11, 8, C.Y);
  T(L, 'LEEDS', 18, 4, C.W);
  T(L, '1990-91  MD 12/38  7TH  17 PTS', 56, 4, C.GR);
  let x = W - 4;
  const seg = (lab, val, ink = C.W) => { x = TR(L, val, x, 4, ink) - 4; x = TR(L, lab, x, 4, C.GR) - 12; };
  // window pill
  const pill = 'SUMMER WINDOW 4 WK';
  const pw = tw(pill) + 8; rect(L, x - pw + 1, 3, x, 12, C.Y); T(L, pill, x - pw + 5, 4, C.K, NS); x -= pw + 10;
  seg('WAGES', '330K/610K'); seg('TRF', '980K', C.Y); seg('BAL', '2.44M');
  // nav rail
  rect(L, 0, 17, 87, H - 15, C.LO); rect(L, 88, 17, 88, H - 15, C.K);
  NAV.forEach(([ic, lab, badgeN], i) => {
    const y = 21 + i * 19;
    if (i === active) { rect(L, 2, y - 2, 86, y + 13, C.P); rect(L, 2, y - 2, 3, y + 13, C.Y); }
    else if (i === hoverNav) rect(L, 2, y - 2, 86, y + 13, C.HI);
    sprite(L, ICON[ic], 8, y + 2, 1, { '#': i === active ? C.Y : C.W });
    T(L, lab, 19, y + 2, i === active ? C.Y : i === hoverNav ? C.W : C.GR);
    if (badgeN) { const s = String(badgeN), bw = tw(s) + 4; rect(L, 84 - bw, y + 1, 83, y + 9, badgeN === '!' ? C.Y : C.R); T(L, s, 86 - bw, y + 2, badgeN === '!' ? C.K : C.W, NS); }
  });
  T(L, 'TAB: NAV', 8, H - 30, C.HI, NS);
  // bottom bar
  rect(L, 0, H - 14, W - 1, H - 14, C.HI); rect(L, 0, H - 13, W - 1, H - 1, C.LO);
  sprite(L, ICON.ok, 4, H - 10, 1, { '#': C.CY }); T(L, help, 14, H - 9, C.W);
  hints(L, hintItems, 0, H - 11, { xr: W - 4 });
}

export function hub(L) {
  chrome(L, 0, 'SIMULATE: PLAY THE MATCH INSTANTLY, SEE ONLY THE RESULT', [['ENTER', 'OK'], ['ESC', 'BACK'], ['TAB', 'NEXT PANEL'], ['F5', 'SAVE']]);
  // NEXT MATCH
  pane(L, 94, 21, 384, 140, { title: 'NEXT MATCH - MATCHDAY 12', right: 'SAT 17 NOV' });
  badge(L, 122, 40, 'WHI', C.W, C.CY, 2);
  badge(L, 316, 40, 'LEE', C.Y, C.W, 2);
  TC(L, 'VS', 239, 52, C.R, { scale: 2, outline: -1 });
  TC(L, 'WHITE CITY (19TH)', 152, 78, C.GR); TC(L, 'LEEDS (7TH)', 330, 78, C.GR);
  TC(L, 'AWAY - WINDY - NORMAL PITCH - GALE NW', 239, 92, C.GR);
  const by = 112;
  button(L, 108, by, 'PLAY MATCH', 'primary', { w: 82 }); focusRing(L, 108, by, 189, by + 12);
  button(L, 200, by, 'SIMULATE', 'hover', { w: 74 });
  button(L, 284, by, 'TACTIC 4-4-2', 'normal', { w: 88 });
  // LEAGUE TABLE
  pane(L, 392, 21, 634, 140, { title: 'FIRST DIVISION', right: 'P  GD PTS' });
  TABLE.slice(1, 12).forEach(([pos, club, p, gd, pts], i) => {
    const y = 34 + i * 9, me = club === 'LEEDS';
    if (me) rect(L, 393, y - 1, 625, y + 7, C.HI);
    else if (i % 2) rect(L, 393, y - 1, 625, y + 7, C.LO);
    const ink = me ? C.Y : C.W;
    TR(L, String(pos), 408, y, C.GR); T(L, club, 414, y, ink); TR(L, String(p), 556, y, C.GR);
    TR(L, (gd > 0 ? '+' : '') + gd, 586, y, C.GR); TR(L, String(pts), 618, y, ink);
  });
  vscroll(L, 627, 33, 137, 0.05, 0.55);
  // INBOX
  pane(L, 94, 147, 384, 288, { title: 'INBOX', right: '3 NEW' });
  NEWS.forEach(([ic, txt, wk, unread], i) => {
    const y = 160 + i * 12;
    if (i === 1) rect(L, 95, y - 2, 376, y + 9, C.HI);
    if (unread) rect(L, 99, y + 2, 101, y + 4, C.Y);
    sprite(L, ICON[ic], 105, y, 1, ic === 'warn' ? null : { '#': unread ? C.W : C.GR });
    T(L, txt, 116, y, unread ? C.W : C.GR); TR(L, wk, 370, y, C.HI === 0 ? C.GR : C.GR);
  });
  vscroll(L, 377, 159, 285, 0.0, 0.7);
  // BOARD + FINANCE
  pane(L, 392, 147, 634, 210, { title: 'THE BOARD', right: 'CONFIDENCE' });
  T(L, 'EXPECTS', 398, 162, C.GR); T(L, 'A TOP-HALF FINISH', 446, 162, C.Y);
  meter(L, 398, 175, 180, 0.64, C.Y, 7); T(L, '64%', 584, 175, C.W);
  T(L, 'UP 4% AFTER THE WIN v WIMBLEDON', 398, 191, C.GR);
  pane(L, 392, 217, 634, 288, { title: 'BALANCE - LAST 12 WEEKS', right: '2.44M' });
  const bars = [30, 34, 33, 38, 26, 29, 35, 40, 39, 44, 41, 47];
  bars.forEach((v, i) => { const x = 404 + i * 18; rect(L, x, 280 - v, x + 11, 280, i === 11 ? C.Y : C.GA); rect(L, x, 280 - v, x + 11, 280 - v, C.W); });
  rect(L, 398, 281, 628, 281, C.GR);
  // CONTRACTS ENDING
  pane(L, 94, 295, 634, 343, { title: 'CONTRACTS ENDING IN JUNE 1991 (4)', titleInk: C.K, band: C.Y, right: 'RENEW OR LOSE THEM', rightInk: C.K });
  [['WHITTE', 'CB 29 7.6'], ['SNODDIN', 'FB 29 7.0'], ['SHUT', 'ST 26 7.3'], ['KAMMARA', 'CM 32 7.1']].forEach(([n, d], i) => {
    const x = 100 + i * 134;
    T(L, n, x, 310, C.W); T(L, d, x, 320, C.GR); button(L, x + 70, 312, 'RENEW', 'normal', { w: 50 });
  });
  // toast + tooltip + cursor
  toast(L, 404, 24, 226, ['BID RECEIVED: TOTTENHAM 1.2M', 'FOR SPEEDE - ANSWER IN OFFERS'], { edge: C.CY, icon: ICON.mail });
  tooltip(L, 206, 131, ['SIMULATE (S)', { s: 'INSTANT RESULT, NO MATCH', ink: C.HI }], { tx: 238 });
  sprite(L, CURSOR, 236, 117);
}

export function market(L) {
  chrome(L, 3, 'BUDG = ASKING PRICE OVER YOUR 980K BUDGET', [['CLICK', 'SORT', 'mouse'], ['WHEEL', 'SCROLL', 'mouse'], ['ENTER', 'CARD'], ['F', 'FILTER']]);
  // filter bar
  rect(L, 92, 20, 636, 36, C.LO); box(L, 92, 20, 636, 36, C.K);
  T(L, 'FILTER', 97, 25, C.GR);
  let x = 138;
  x += chip(L, x, 23, 'AGE 21-29') + 4; x += chip(L, x, 23, 'OVR 8+') + 4; x += chip(L, x, 23, 'NOT GK') + 4; x += chip(L, x, 23, '+ ADD', 'off') + 10;
  // search box
  rect(L, 452, 23, 600, 33, C.K); box(L, 451, 22, 601, 34, C.GR); T(L, 'NAME: LA', 455, 25, C.W, NS); rect(L, 503, 25, 507, 31, C.Y);
  T(L, '312', 606, 25, C.CY);
  // list
  const lx0 = 92, lx1 = 414, ly0 = 40, ly1 = 343;
  pane(L, lx0, ly0, lx1, ly1, { drop: true });
  rect(L, lx0 + 1, ly0 + 1, lx1 - 1, ly0 + 11, C.HI);
  th(L, 'NAME', 98, 43); th(L, 'POS', 182, 43); th(L, 'AGE', 224, 43, { right: true }); th(L, 'OVR', 254, 43, { right: true, sorted: -1 });
  th(L, 'CLUB', 260, 43, { hover: true }); th(L, 'PRICE', 350, 43, { right: true }); th(L, '', 360, 43);
  const rows = MARKET.slice(0, 32);
  rows.forEach((r, i) => {
    const [n, pos, age, ovr, club, price, , flag] = r;
    const y = 55 + i * 9; if (y > ly1 - 9) return;
    if (i === 6) rect(L, lx0 + 1, y - 1, lx1 - 9, y + 7, C.HI);
    else if (i % 2) rect(L, lx0 + 1, y - 1, lx1 - 9, y + 7, C.LO);
    if (i === 3) box(L, lx0 + 1, y - 2, lx1 - 9, y + 8, C.W);
    const ink = flag === 'NFS' ? C.GR : C.W;
    T(L, n, 98, y, ink); T(L, pos, 182, y, C.GR); TR(L, String(age), 224, y, C.GR);
    TR(L, ovr.toFixed(1), 254, y, ovr >= 9 ? C.Y : C.W); T(L, club, 260, y, club === 'FREE' ? C.CY : C.GR); TR(L, price, 350, y, C.W);
    if (flag) { const fi = { BUDG: C.R, NFS: C.R, FRGN: C.OR, FREE: C.CY, LIST: C.Y, LOAN: C.CY }[flag]; T(L, flag, 360, y, fi); }
  });
  vscroll(L, lx1 - 8, ly0 + 13, ly1 - 2, 0.0, 0.1, { hover: false });
  // detail pane
  const dx0 = 420, dx1 = 636;
  pane(L, dx0, ly0, dx1, ly1, { title: 'GULLITT', right: 'MIL - NED', rightInk: C.CY });
  rect(L, dx0 + 6, 56, dx0 + 40, 100, C.LO); box(L, dx0 + 6, 56, dx0 + 40, 100, C.HI);
  sprite(L, FIG, dx0 + 13, 63, 3, { S: C.R, P: C.W, k: C.K, H: C.K, s: C.BR });
  const kv = [['POS', 'FW  (ST, WM)'], ['AGE', '27'], ['OVR / POT', '9.8 / 9.8'], ['VALUE', '940K'], ['CONTRACT', '1993  38K/M']];
  kv.forEach(([k, v], i) => { T(L, k, dx0 + 48, 57 + i * 9, C.GR); T(L, v, dx0 + 112, 57 + i * 9, i === 2 ? C.Y : C.W); });
  const at = [['SPEED', 8], ['SHOOTING', 9], ['PASSING', 8], ['TACKLING', 5], ['ENDURANCE', 8], ['HEADING', 9], ['DRIBBLING', 9], ['VISION', 8]];
  rect(L, dx0 + 4, 106, dx1 - 4, 106, C.HI);
  at.forEach(([k, v], i) => { const y = 111 + i * 10; T(L, k, dx0 + 6, y, C.GR); attrBar(L, dx0 + 70, y + 1, v); TR(L, String(v), dx0 + 126, y, v >= 8 ? C.Y : C.W); });
  // phase 1 box
  rect(L, dx0 + 4, 196, dx1 - 4, 196, C.HI);
  T(L, 'PHASE 1  FEE WITH MILAN', dx0 + 6, 201, C.CY);
  T(L, 'ASKING', dx0 + 6, 213, C.GR); T(L, '1.5M', dx0 + 60, 213, C.W);
  T(L, 'YOUR BID', dx0 + 6, 226, C.GR);
  button(L, dx0 + 60, 224, '◀', 'normal', { w: 13 }); rect(L, dx0 + 76, 224, dx0 + 130, 236, C.K); TR(L, '1.25M', dx0 + 127, 227, C.Y);
  button(L, dx0 + 133, 224, '▶', 'normal', { w: 13 });
  // slider: 0.5M..2M; red = refused, orange = counter, green = accepted
  { const sx0 = dx0 + 8, sx1 = dx1 - 8, f = (v) => Math.round(sx0 + (sx1 - sx0) * (v - 0.5) / 1.5);
    rect(L, sx0 - 1, 243, sx1 + 1, 249, C.K);
    rect(L, sx0, 244, f(1.275), 248, C.R); rect(L, f(1.275) + 1, 244, f(1.5), 248, C.OR); rect(L, f(1.5) + 1, 244, sx1, 248, C.GA);
    const k = f(1.25); rect(L, k - 3, 240, k + 3, 252, C.W); box(L, k - 3, 240, k + 3, 252, C.K); rect(L, k, 243, k, 249, C.GR);
    T(L, 'NO', sx0, 255, C.R); TC(L, 'COUNTER', (f(1.275) + f(1.5)) >> 1, 255, C.OR); TR(L, 'YES', sx1, 255, C.GA); }
  T(L, 'BUDGET 980K - BID IS 270K OVER', dx0 + 6, 268, C.R);
  T(L, '3 BIDS LEFT THIS WINDOW', dx0 + 6, 278, C.GR);
  button(L, dx0 + 6, 294, 'MAKE BID', 'disabled', { w: 66 });
  button(L, dx0 + 80, 294, 'LOAN', 'disabled', { w: 40 });
  button(L, dx0 + 128, 294, '* SHORTLIST', 'normal', { w: 80 });
  T(L, 'COMPARE WITH VAN VASTEN  ▶', dx0 + 6, 318, C.CY); rect(L, dx0 + 6, 326, dx0 + 6 + tw('COMPARE WITH VAN VASTEN') - 1, 326, C.CY);
  // tooltip over a flag
  tooltip(L, 238, 93, ['OVER BUDGET', { s: 'ASKING 1.5M > BUDGET 980K', ink: C.BR }, { s: 'RAISE IT: SELL OR ASK BOARD', ink: C.BR }], { tx: 372 });
  sprite(L, CURSOR, 368, 82);
}

export function squad(L) {
  chrome(L, 1, 'DROP ON A SHIRT TO SWAP - ESC CANCELS', [['DRAG', 'SWAP', 'mouse'], ['ENTER', 'PICK'], ['◀▶', 'ROLE'], ['A', 'AUTO'], ['Q/E', 'TABS']], 1);
  // tabs
  const tabs = ['SQUAD', 'TACTIC', 'ROLES', 'SET PIECES'];
  let tx = 94;
  tabs.forEach((t, i) => { const w = tw(t) + 14; rect(L, tx, 20, tx + w, 32, i === 0 ? C.P : C.LO); box(L, tx, 20, tx + w, 32, i === 0 ? C.W : C.HI); if (i === 0) rect(L, tx + 1, 32, tx + w - 1, 32, C.P); T(L, t, tx + 7, 23, i === 0 ? C.Y : C.GR); tx += w + 3; });
  TR(L, '4-4-2  BALANCED', 634, 23, C.CY);
  // squad list
  const x0 = 92, x1 = 352, y0 = 32, y1 = 343;
  pane(L, x0, y0, x1, y1, {});
  rect(L, x0 + 1, y0 + 1, x1 - 1, y0 + 11, C.HI);
  th(L, '#', 97, 35); th(L, 'NAME', 113, 35); th(L, 'ROL', 194, 35); th(L, 'OVR', 238, 35, { right: true, sorted: -1 }); th(L, 'FIT', 268, 35, { right: true }); th(L, 'AGE', 294, 35, { right: true }); th(L, 'END', 324, 35, { right: true });
  SQUAD.forEach(([n, name, pos, role, ovr, fit, age, until], i) => {
    const y = 48 + i * 11 + (i >= 11 ? 12 : 0);
    if (i === 11) { rect(L, x0 + 4, y - 9, x1 - 4, y - 9, C.HI); TC(L, 'BENCH', (x0 + x1) >> 1, y - 13, C.GR); }
    const drag = name === 'BATTEY';
    if (i % 2) rect(L, x0 + 1, y - 2, x1 - 1, y + 8, C.LO);
    if (drag) { dashed(L, x0 + 2, y - 2, x1 - 2, y + 8, C.Y, 2); T(L, '4 BATTEY - DRAGGING', 113, y, C.HI, NS); return; }
    const ink = i >= 11 ? C.GR : C.W;
    TR(L, String(n), 108, y, C.GR); T(L, name, 113, y, ink); T(L, i < 11 ? role : pos, 194, y, C.GR);
    TR(L, ovr.toFixed(1), 238, y, ovr >= 8 ? C.Y : ink);
    rect(L, 248, y + 1, 268, y + 5, C.K); rect(L, 249, y + 2, 249 + Math.round(18 * fit / 100), y + 4, fit < 85 ? C.R : fit < 92 ? C.OR : C.GA);
    TR(L, String(age), 294, y, C.GR); TR(L, String(until), 324, y, until === 1991 ? C.R : C.GR);
    if (name === 'SNODDIN') { T(L, '+', 330, y, C.R); }
  });
  // board
  const bx0 = 360, bx1 = 548, by0 = 36, by1 = 343;
  rect(L, bx0 - 1, by0 - 1, bx1 + 1, by1 + 1, C.K);
  miniPitch(L, bx0, by0, bx1, by1, { portrait: true });
  const cx = (bx0 + bx1) >> 1;
  const XI = [
    [cx, by1 - 22, 1, 'LUKICH'],
    [bx0 + 30, by1 - 78, 2, 'STERLANT'], [cx - 34, by1 - 60, 5, 'FAIRCLOW'], [cx + 34, by1 - 60, 6, 'WHITTE'], [bx1 - 30, by1 - 78, 3, 'SNODDIN'],
    [bx0 + 30, by1 - 178, 7, 'STRACHEN'], [cx - 34, by1 - 140, 4, null], [cx + 34, by1 - 140, 10, 'MCALISTAIR'], [bx1 - 30, by1 - 178, 11, 'SPEEDE'],
    [cx - 32, by0 + 58, 9, 'CHAPMANN'], [cx + 32, by0 + 58, 8, 'SHUT'],
  ];
  XI.forEach(([x, y, n, name]) => {
    if (!name) { token(L, x, y, '', null, { state: 'empty' }); return; }
    token(L, x, y, n, name, { shirt: C.W, trim: C.CY, state: name === 'MCALISTAIR' ? 'target' : 'normal' });
  });
  // swap preview: dotted arrow from the target back to the empty slot (MCALISTAIR would move there)
  for (let xx = cx - 26; xx <= cx + 22; xx += 3) plot(L, xx, by1 - 128, C.Y);
  T(L, '◀', cx - 30, by1 - 131, C.Y);
  // detail
  pane(L, 556, 36, 636, 343, { title: 'BATTEY' });
  sprite(L, FIG, 584, 52, 3, { S: C.W, P: C.W, k: C.W, s: C.BR });
  [['CM', 'ROLE'], ['7.8', 'OVR'], ['97%', 'FIT'], ['21', 'AGE'], ['1994', 'UNTIL'], ['8K', 'WAGE']].forEach(([v, k], i) => { T(L, k, 562, 96 + i * 10, C.GR); TR(L, v, 630, 96 + i * 10, i === 1 ? C.Y : C.W); });
  [['SPD', 6], ['PAS', 8], ['TCK', 9], ['END', 9], ['VIS', 6]].forEach(([k, v], i) => { const y = 164 + i * 10; T(L, k, 562, y, C.GR); attrBar(L, 584, y + 1, v); });
  T(L, 'IN THE CM', 562, 220, C.CY); T(L, 'ROLE: 95%', 562, 230, C.W);
  T(L, 'AS WM: 71%', 562, 240, C.GR);
  // drag ghost (dithered body, solid border + text) over the target, grab cursor, tooltip
  const gx = cx + 34, gy = by1 - 152;
  const gw = tw('4 BATTEY CM 7.8') + 8, gx0 = gx - (gw >> 1);
  ghost(L, (G) => rect(G, gx0, gy - 6, gx0 + gw, gy + 6, C.P));
  box(L, gx0, gy - 6, gx0 + gw, gy + 6, C.Y); T(L, '4 BATTEY CM 7.8', gx0 + 4, gy - 3, C.W);
  sprite(L, GRAB, gx + 2, gy + 2);
  tooltip(L, 372, gy + 38, ['SWAP WITH MCALISTAIR', { s: 'BATTEY AS CM: 95% - FIT 97%', ink: C.BR }, { s: 'MCALISTAIR MOVES TO CM-L', ink: C.BR }], { tx: gx + 6 });
}

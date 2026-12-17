// prop-c.js — Proposal C "TABLERO Y CROMOS": a 480×270 UI layer built for touch first (big targets,
// a bottom tab bar), with tiles on the hub, player CARDS (cromos) in the market that you drag onto
// drop zones (your club badge = bid, shortlist, compare), and a pitch board with a bench strip.
import {
  C, T, TR, TC, NS, tw, rect, box, plot, pane, button, focusRing, tooltip, vscroll, hscroll, chip, hints, toast, meter,
  attrBar, sprite, ICON, CURSOR, HAND, GRAB, FIG, badge, miniPitch, token, dashed, ghost, pitchBg, modal, checker,
} from './kit.js';
import { MARKET, SQUAD, TABLE, NEWS } from './data.js';

export const W = 480, H = 270;
export const FRAMES = [
  ['propC_hub', 'C', 'hub', 'C · TABLERO Y CROMOS — hub en mosaicos, con un aviso modal (contratos que vencen)'],
  ['propC_market', 'C', 'market', 'C · TABLERO Y CROMOS — mercado en cromos: arrastrar un cromo al escudo para pujar'],
  ['propC_squad', 'C', 'squad', 'C · TABLERO Y CROMOS — pizarra y banquillo: arrastrar del banquillo al campo'],
];
const POSC = { GK: C.OR, DF: C.CY, MF: C.GA, FW: C.R };
const TABS = [['home', 'HUB'], ['shirt', 'SQUAD'], ['swap', 'MARKET', 2], ['money', 'CLUB', '!'], ['list', 'LEAGUE']];

function chrome(L, active) {
  pitchBg(L);
  rect(L, 0, 0, W - 1, 12, C.LO); rect(L, 0, 13, W - 1, 13, C.K);
  rect(L, 3, 2, 11, 10, C.Y); rect(L, 3, 7, 11, 10, C.W); box(L, 3, 2, 11, 10, C.K);
  T(L, 'LEEDS  7TH  MD 12/38', 15, 3, C.W);
  const pill = 'WINDOW 4 WK'; const px1 = W - 4, px0 = px1 - tw(pill) - 7;
  rect(L, px0, 2, px1, 11, C.Y); T(L, pill, px0 + 4, 3, C.K, NS);
  TR(L, '2.44M  TRF 980K', px0 - 8, 3, C.W);
  // bottom tab bar (touch: 96 × 22 targets)
  const y0 = H - 22; rect(L, 0, y0 - 1, W - 1, y0 - 1, C.K); rect(L, 0, y0, W - 1, H - 1, C.LO);
  TABS.forEach(([ic, lab, b], i) => {
    const x0 = i * 96, on = i === active;
    if (on) { rect(L, x0 + 1, y0, x0 + 94, H - 1, C.P); rect(L, x0 + 1, y0, x0 + 94, y0 + 1, C.Y); }
    const w = 14 + 3 + tw(lab), x = x0 + ((96 - w) >> 1);
    sprite(L, ICON[ic], x, y0 + 4, 2, { '#': on ? C.Y : C.GR });
    T(L, lab, x + 17, y0 + 8, on ? C.Y : C.GR);
    if (b) { const s = String(b), bw = tw(s) + 4; rect(L, x - 6, y0 + 1, x - 6 + bw, y0 + 9, b === '!' ? C.Y : C.R); T(L, s, x - 4, y0 + 2, b === '!' ? C.K : C.W, NS); }
    if (i) rect(L, x0, y0 + 3, x0, H - 4, C.HI);
  });
}
/** Tile: raised panel with a header; lifted = hover (moves up-left 1 px, deeper shadow, white rim). */
function tile(L, x0, y0, x1, y1, title, { lifted = false, band = C.HI, ink = C.W, right = null } = {}) {
  if (lifted) { x0 -= 1; y0 -= 2; x1 -= 1; y1 -= 2; rect(L, x0 + 3, y1 + 1, x1 + 3, y1 + 3, C.K); rect(L, x1 + 1, y0 + 3, x1 + 3, y1 + 3, C.K); }
  pane(L, x0, y0, x1, y1, { border: lifted ? C.W : C.HI, title, band, titleInk: ink, right, rightInk: band === C.Y ? C.K : C.GR });
  return [x0, y0, x1, y1];
}

export function hub(L) {
  chrome(L, 0);
  // NEXT MATCH
  tile(L, 6, 18, 300, 106, 'NEXT MATCH', { right: 'SAT 17 NOV' });
  badge(L, 22, 34, 'WHI', C.W, C.CY, 2); badge(L, 236, 34, 'LEE', C.Y, C.W, 2);
  TC(L, 'VS', 153, 44, C.R, { scale: 2, outline: -1 });
  TC(L, 'AWAY - WINDY', 153, 62, C.GR);
  button(L, 72, 84, 'PLAY', 'primary', { w: 74 }); button(L, 158, 84, 'SIMULATE', 'normal', { w: 74 });
  // TABLE
  tile(L, 306, 18, 474, 106, 'TABLE', { right: 'PTS' });
  TABLE.slice(4, 11).forEach(([pos, club, , , pts], i) => {
    const y = 32 + i * 10, me = club === 'LEEDS'; if (me) rect(L, 307, y - 2, 473, y + 8, C.HI);
    TR(L, String(pos), 320, y, C.GR); T(L, club, 326, y, me ? C.Y : C.W); TR(L, String(pts), 468, y, me ? C.Y : C.W);
  });
  // INBOX
  tile(L, 6, 112, 200, 244, 'INBOX', { right: '3 NEW' });
  NEWS.slice(0, 6).forEach(([ic, txt, , unread], i) => {
    const y = 126 + i * 19; rect(L, 9, y, 197, y + 16, i % 2 ? C.P : C.LO);
    sprite(L, ICON[ic], 12, y + 5, 1, ic === 'warn' ? null : { '#': unread ? C.Y : C.GR });
    const s = txt.length > 29 ? txt.slice(0, 28) + '…' : txt; T(L, s, 22, y + 5, unread ? C.W : C.GR);
  });
  // BOARD / FINANCE / CONTRACTS
  tile(L, 206, 112, 336, 174, 'BOARD');
  TC(L, '64%', 271, 128, C.Y, { scale: 2, outline: -1 }); meter(L, 214, 152, 114, 0.64, C.Y, 6); TC(L, 'TOP HALF', 271, 162, C.GR);
  tile(L, 342, 112, 474, 174, 'MONEY', { lifted: true });
  [30, 34, 26, 38, 41, 47].forEach((v, i) => { const x = 350 + i * 20; rect(L, x, 168 - Math.round(v * 0.8), x + 13, 168, i === 5 ? C.Y : C.GA); });
  tile(L, 206, 180, 474, 244, 'CONTRACTS', { band: C.Y, ink: C.K, right: '4 END IN JUNE' });
  ['WHITTE', 'SNODDIN', 'SHUT', 'KAMMARA'].forEach((n, i) => { const x = 212 + i * 66; rect(L, x, 196, x + 60, 238, C.LO); box(L, x, 196, x + 60, 238, C.HI); sprite(L, FIG, x + 4, 202, 2, { S: C.W, P: C.W, k: C.W }); T(L, n.slice(0, 7), x + 4 - 0, 228, C.W); TR(L, '91', x + 57, 202, C.R); });
  // modal on top
  modal(L, { w: 300, title: 'CONTRACTS ENDING', lines: ['4 PLAYERS LEAVE ON 30 JUNE 1991:', { s: 'WHITTE  SNODDIN  SHUT  KAMMARA', ink: C.Y }, { s: 'RENEW NOW OR LOSE THEM FOR FREE', ink: C.GR }], buttons: [['RENEW...', 'primary'], ['LET THEM GO', 'danger'], ['LATER', 'normal']], danger: false, focus: 0 });
  sprite(L, HAND, 268, 166);
}

function card(L, x, y, r, { w = 70, h = 104, lifted = false } = {}) {
  const [n, pos, age, ovr, club, price, , flag] = r;
  if (lifted) { x -= 1; y -= 3; rect(L, x + 3, y + h, x + w + 2, y + h + 3, C.K); rect(L, x + w, y + 3, x + w + 3, y + h + 3, C.K); }
  else { rect(L, x + 1, y + h, x + w, y + h, C.K); rect(L, x + w, y + 1, x + w, y + h, C.K); }
  rect(L, x, y, x + w - 1, y + h - 1, C.P); box(L, x, y, x + w - 1, y + h - 1, lifted ? C.W : C.GR);
  rect(L, x + 1, y + 1, x + w - 2, y + 18, POSC[pos]);
  T(L, pos, x + 4, y + 2, C.K, NS);
  TR(L, ovr.toFixed(1), x + w - 4, y + 4, C.W, { scale: 2, outline: C.K, shadow: -1 });
  T(L, String(age), x + 4, y + 10, C.K, NS);
  rect(L, x + 4, y + 21, x + w - 5, y + 53, C.LO);
  sprite(L, FIG, x + (w >> 1) - 7, y + 24, 2, { S: club === 'FREE' ? C.GR : [C.R, C.W, C.CY, C.Y][n.length % 4], P: C.W, k: C.K });
  const nm = n.length > 11 ? n.slice(0, 10) + '.' : n; T(L, nm, x + ((w - tw(nm)) >> 1), y + 57, C.W);
  T(L, club, x + ((w - tw(club)) >> 1), y + 67, club === 'FREE' ? C.CY : C.GR);
  rect(L, x + 1, y + h - 16, x + w - 2, y + h - 2, C.K);
  TC(L, price === '0' ? 'FREE' : price, x + (w >> 1), y + h - 13, flag === 'BUDG' ? C.R : C.Y, NS);
  if (flag && flag !== 'BUDG' && flag !== 'FREE') { const fi = { NFS: C.R, FRGN: C.OR, LIST: C.Y, LOAN: C.CY }[flag]; rect(L, x + 2, y + 77, x + 4 + tw(flag), y + 85, fi); T(L, flag, x + 3, y + 78, C.K, NS); }
}

export function market(L) {
  chrome(L, 2);
  // chips (touch height 11, gap 4)
  let x = 6; const cy = 17;
  x += chip(L, x, cy, 'MF') + 4; x += chip(L, x, cy, 'AGE 21-29') + 4; x += chip(L, x, cy, 'OVR 7+') + 4; x += chip(L, x, cy, '+ FILTER', 'off') + 4;
  const sortS = 'SORT: OVR ▼'; const sx = 380 - tw(sortS) - 8; rect(L, sx, cy, 380, cy + 10, C.HI); box(L, sx, cy, 380, cy + 10, C.GR); T(L, sortS, sx + 4, cy + 2, C.W);
  // grid 5 × 2
  const mf = MARKET.filter((r) => r[1] === 'MF' || r[1] === 'FW').slice(0, 10);
  mf.forEach((r, i) => {
    const cx = 6 + (i % 5) * 75, cyy = 33 + ((i / 5) | 0) * 108;
    if (i === 3) { rect(L, cx, cyy, cx + 69, cyy + 103, C.LO); dashed(L, cx, cyy, cx + 69, cyy + 103, C.GR, 3); TC(L, 'DRAGGING', cx + 35, cyy + 48, C.HI, NS); return; }
    if (i === 7) { card(L, cx, cyy, r); focusRing(L, cx, cyy, cx + 69, cyy + 103, { arrow: false }); return; }
    card(L, cx, cyy, r, { lifted: i === 7 });
  });
  TR(L, '1/31', sx - 6, cy + 2, C.GR);
  // drop zones
  const zx0 = 386, zx1 = 474;
  rect(L, zx0 - 3, 15, zx0 - 3, H - 24, C.K);
  rect(L, zx0 - 2, 15, W - 1, H - 24, C.LO);
  T(L, 'DROP HERE', zx0 + 2, 18, C.GR);
  // bid zone (active: double dashed yellow rim)
  rect(L, zx0, 29, zx1, 118, C.HI); dashed(L, zx0, 29, zx1, 118, C.Y, 3); dashed(L, zx0 + 2, 31, zx1 - 2, 116, C.Y, 3);
  badge(L, zx0 + 23, 34, 'LEE', C.Y, C.W, 2);
  TC(L, 'BID', (zx0 + zx1) >> 1, 70, C.Y, { scale: 2, outline: C.K });
  // shortlist
  rect(L, zx0, 124, zx1, 170, C.P); box(L, zx0, 124, zx1, 170, C.GR);
  T(L, 'SHORTLIST', zx0 + 4, 128, C.W); T(L, '4', zx1 - 9, 128, C.Y);
  for (let i = 0; i < 4; i++) { const xx = zx0 + 5 + i * 21; rect(L, xx, 140, xx + 17, 164, C.LO); box(L, xx, 140, xx + 17, 164, C.HI); rect(L, xx + 1, 141, xx + 16, 145, [C.GA, C.R, C.CY, C.GA][i]); sprite(L, FIG, xx + 5, 148, 1, { S: [C.R, C.W, C.Y, C.CY][i] }); }
  // compare
  rect(L, zx0, 176, zx1, 214, C.P); box(L, zx0, 176, zx1, 214, C.GR);
  T(L, 'COMPARE', zx0 + 4, 180, C.W); T(L, 'DROP 2 CARDS', zx0 + 4, 192, C.GR); T(L, 'SIDE BY SIDE', zx0 + 4, 201, C.GR);
  // offers
  rect(L, zx0, 220, zx1, 244, C.P); box(L, zx0, 220, zx1, 244, C.R);
  T(L, 'OFFERS', zx0 + 4, 223, C.W); rect(L, zx1 - 12, 222, zx1 - 3, 230, C.R); T(L, '2', zx1 - 10, 223, C.W, NS); T(L, 'FOR YOUR MEN', zx0 + 4, 233, C.GR);
  // ghost: a picked-up card shrinks to a compact chip (pos, ovr, name), solid, with a deep drop
  const gx0 = zx0 + 4, gy0 = 90, gw = 80;
  rect(L, gx0 + 3, gy0 + 3, gx0 + gw + 3, gy0 + 23, C.K);
  rect(L, gx0, gy0, gx0 + gw, gy0 + 20, C.P); box(L, gx0, gy0, gx0 + gw, gy0 + 20, C.Y);
  rect(L, gx0 + 1, gy0 + 1, gx0 + 17, gy0 + 19, POSC[mf[3][1]]); T(L, mf[3][1], gx0 + 3, gy0 + 3, C.K, NS); T(L, '9.7', gx0 + 21, gy0 + 3, C.Y); T(L, mf[3][0], gx0 + 21, gy0 + 11, C.W);
  sprite(L, GRAB, gx0 + 60, gy0 + 8);
  tooltip(L, 340, 126, ['BID FOR BIALLI?', { s: 'ASKING 1.25M', ink: C.K }, { s: 'BUDGET 980K: TOO LOW', ink: C.R }], { tail: 'up', tx: gx0 + 64 });
  // snackbar-style toast above the tab bar
  toast(L, 6, 226, 372, ['TOTTENHAM BID 1.2M FOR SPEEDE - SEE OFFERS'], { edge: C.Y, icon: ICON.mail, timer: 0.3 });
}

export function squad(L) {
  chrome(L, 1);
  // segmented control (touch tabs)
  const seg = ['XI', 'ROLES', 'SET PIECES', 'INSTR.'];
  let x = 6; seg.forEach((s, i) => { const w = tw(s) + 14; rect(L, x, 16, x + w, 28, i === 0 ? C.Y : C.LO); box(L, x, 16, x + w, 28, C.K); T(L, s, x + 7, 19, i === 0 ? C.K : C.GR, i === 0 ? NS : undefined); x += w + 1; });
  const f = '4-4-2 ▼'; rect(L, 262, 16, 330, 28, C.HI); box(L, 262, 16, 330, 28, C.GR); TC(L, f, 296, 19, C.W);
  // pitch board
  rect(L, 5, 31, 331, 177, C.K);
  miniPitch(L, 6, 32, 330, 176, { portrait: false });
  const X0 = 12, X1 = 324, Y0 = 38, Y1 = 170, wx = (fx) => Math.round(X0 + (X1 - X0) * fx), hy = (fy) => Math.round(Y0 + (Y1 - Y0) * fy);
  const XI = [[0.05, 0.47, 1, 'LUKICH'], [0.22, 0.1, 2, 'STERLANT'], [0.18, 0.36, 5, 'FAIRCLOW'], [0.18, 0.62, 6, 'WHITTE'], [0.22, 0.86, 3, 'SNODDIN'],
    [0.47, 0.1, 7, 'STRACHEN'], [0.43, 0.36, 4, 'BATTEY'], [0.43, 0.62, 10, 'MCALISTAIR'], [0.47, 0.86, 11, 'SPEEDE'], [0.72, 0.3, 9, 'CHAPMANN'], [0.72, 0.66, 8, 'SHUT']];
  XI.forEach(([fx, fy, n, name]) => token(L, wx(fx), hy(fy), n, name, { shirt: C.W, trim: C.CY, state: name === 'BATTEY' ? 'target' : 'normal' }));
  // detail card
  pane(L, 336, 16, 474, 177, { title: 'BATTEY', right: 'CM' });
  sprite(L, FIG, 342, 32, 3, { S: C.W, P: C.W, k: C.W, s: C.BR });
  [['OVR', '7.8', C.Y], ['FIT', '97%', C.W], ['AGE', '21', C.W], ['ENDS', '1994', C.W]].forEach(([k, v, ink], i) => { T(L, k, 370, 32 + i * 10, C.GR); TR(L, v, 468, 32 + i * 10, ink); });
  [['SPD', 6], ['PAS', 8], ['TCK', 9], ['END', 9], ['HEA', 5], ['VIS', 6]].forEach(([k, v], i) => { const y = 78 + i * 11; T(L, k, 342, y, C.GR); attrBar(L, 366, y + 1, v); TR(L, String(v), 468, y, v >= 8 ? C.Y : C.W); });
  button(L, 342, 150, 'CARD', 'normal', { w: 40 }); button(L, 388, 150, 'SELL', 'normal', { w: 38 }); button(L, 432, 150, 'MORE', 'normal', { w: 36 });
  // bench strip
  rect(L, 5, 182, 474, 245, C.LO); box(L, 5, 182, 474, 245, C.HI);
  T(L, 'BENCH', 10, 185, C.GR); T(L, 'RESERVES  ▶', 395, 185, C.GR);
  SQUAD.slice(11).forEach(([n, name, pos, , ovr, fit], i) => {
    const bx = 10 + i * 66, by = 195;
    if (name === 'KAMMARA') { dashed(L, bx, by, bx + 61, by + 44, C.GR, 3); TC(L, 'KAMMARA', bx + 31, by + 18, C.HI, NS); return; }
    rect(L, bx, by, bx + 61, by + 44, C.P); box(L, bx, by, bx + 61, by + 44, C.GR); rect(L, bx + 1, by + 1, bx + 60, by + 9, POSC[pos]);
    T(L, pos, bx + 3, by + 2, C.K, NS); TR(L, ovr.toFixed(1), bx + 58, by + 2, C.K, NS);
    sprite(L, FIG, bx + 4, by + 13, 2, { S: C.W, P: C.W, k: C.W });
    T(L, String(n), bx + 22, by + 14, C.GR); T(L, fit + '%', bx + 22, by + 24, fit < 90 ? C.R : C.W);
    const nm = name.length > 9 ? name.slice(0, 9) : name; T(L, nm, bx + 3, by + 35, C.W);
  });
  hscroll(L, 10, 469, 241, 0, 0.7);
  // drag ghost from the bench to BATTEY: the card follows the finger, solid with a deep drop
  const tx = wx(0.43), ty = hy(0.36);
  const gx0 = tx - 52, gy0 = ty - 10;
  rect(L, gx0 + 3, gy0 + 3, gx0 + 47, gy0 + 41, C.K);
  rect(L, gx0, gy0, gx0 + 44, gy0 + 38, C.P); box(L, gx0, gy0, gx0 + 44, gy0 + 38, C.Y); rect(L, gx0 + 1, gy0 + 1, gx0 + 43, gy0 + 9, C.GA);
  T(L, 'MF 7.1', gx0 + 3, gy0 + 2, C.K, NS);
  sprite(L, FIG, gx0 + 4, gy0 + 13, 2, { S: C.W, P: C.W, k: C.W }); T(L, '15', gx0 + 22, gy0 + 14, C.W); T(L, '98%', gx0 + 22, gy0 + 24, C.W);
  sprite(L, GRAB, tx - 4, ty - 4);
  tooltip(L, tx + 12, ty + 12, ['KAMMARA FOR BATTEY', { s: 'CM 92% - FIT 98%', ink: C.BR }], { tx: tx + 16 });
  toast(L, 120, 16, 210, ['STRACHEN: FIT 78%, REST HIM?'], { edge: C.R, icon: ICON.warn, timer: 0.8 });
}

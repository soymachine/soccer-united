// widgets.js — the common modern elements in pixel style (shared by A / B / C), one sheet.
import {
  C, T, TR, TC, NS, tw, rect, box, plot, pane, button, focusRing, tooltip, vscroll, hscroll, chip, keycap, toast, meter,
  attrBar, sprite, ICON, CURSOR, HAND, GRAB, FIG, th, dashed, ghost, menu, pitchBg,
} from './kit.js';

export const W = 480, H = 270;
export const FRAMES = [['widgets', 'X', 'sheet', 'Elementos comunes en estilo píxel (A, B y C los comparten)']];

const label = (L, s, x, y) => { T(L, s, x, y, C.CY); rect(L, x, y + 8, x + tw(s) - 1, y + 8, C.CY); };

export function sheet(L) {
  pitchBg(L);
  rect(L, 2, 2, W - 3, H - 3, C.P); box(L, 2, 2, W - 3, H - 3, C.W);
  // 1 buttons
  label(L, 'BUTTONS', 8, 7);
  let x = 8;
  for (const [s, st] of [['NORMAL', 'normal'], ['HOVER', 'hover'], ['PRESSED', 'pressed'], ['PRIMARY', 'primary'], ['DANGER', 'danger'], ['OFF', 'disabled']]) { x += button(L, x, 20, s, st) + 6; }
  label(L, 'FOCUS (PAD/KEYS)', 330, 7); button(L, 346, 20, 'PLAY', 'normal', { w: 50 }); focusRing(L, 346, 20, 395, 32);
  // 2 rows
  label(L, 'LIST ROWS', 8, 40);
  const rows = [['NORMAL ROW', C.P, null], ['ZEBRA ROW', C.LO, null], ['HOVER (MOUSE)', C.HI, null], ['SELECTED', C.P, 'sel'], ['DISABLED / NFS', C.LO, 'off']];
  rows.forEach(([s, f, k], i) => { const y = 52 + i * 10; rect(L, 8, y - 1, 150, y + 8, f); if (k === 'sel') box(L, 8, y - 2, 150, y + 9, C.W); T(L, s, 12, y, k === 'off' ? C.HI : C.W, k === 'off' ? NS : undefined); TR(L, '9.6', 146, y, C.Y); });
  vscroll(L, 154, 50, 101, 0.2, 0.5, { hover: true });
  // 3 sortable header + chips
  label(L, 'SORT HEADER', 172, 40);
  rect(L, 172, 51, 320, 61, C.HI); th(L, 'NAME', 175, 53, { hover: true }); th(L, 'OVR', 232, 53, { sorted: -1 }); th(L, 'AGE', 270, 53); th(L, 'VAL', 296, 53);
  sprite(L, HAND, 186, 57);
  label(L, 'FILTER CHIPS', 172, 72);
  let cx = 172; cx += chip(L, cx, 84, 'MF') + 3; cx += chip(L, cx, 84, 'AGE -23', 'hover') + 3; chip(L, cx, 84, '+ ADD', 'off');
  // 4 keycaps
  label(L, 'HINTS: KEYS / PAD / MOUSE', 330, 40);
  let kx = 330; for (const k of ['ENTER', 'ESC', 'F5', '◀▶']) kx += keycap(L, kx, 52, k) + 3;
  kx = 330; for (const k of ['A', 'B', 'X', 'Y', 'LB', 'RB']) kx += keycap(L, kx, 66, k, 'pad') + 3;
  kx = 330; for (const k of ['CLICK', 'R-CLICK', 'WHEEL']) kx += keycap(L, kx, 80, k) + 3;
  T(L, 'BAR FOLLOWS LAST DEVICE', 330, 94, C.GR);
  // 5 tooltip, toast
  label(L, 'TOOLTIP', 8, 110);
  tooltip(L, 8, 126, ['FRGN: 3 FOREIGN PLAYERS', { s: 'LIMIT 3 IN ENGLAND (1990)', ink: C.BR }], { tx: 20 });
  T(L, 'MOUSE: 0.4 S HOVER  PAD: SELECT+Y  TOUCH: HOLD', 8, 152, C.GR);
  label(L, 'TOAST', 200, 110);
  toast(L, 200, 122, 160, ['DEAL DONE: PLATTE', '760K - UNTIL 1994'], { edge: C.GA, icon: ICON.ok, timer: 0.4 });
  // 6 context menu
  label(L, 'CONTEXT MENU', 364, 110);
  menu(L, 364, 122, [['VIEW CARD', 'ENTER'], ['BID...', 'B'], ['LOAN', 'L', 'off'], '-', ['SHORTLIST', 'S']], { hover: 1 });
  // 7 drag & drop
  label(L, 'DRAG AND DROP', 8, 164);
  // source slot
  rect(L, 8, 178, 70, 190, C.LO); dashed(L, 8, 178, 70, 190, C.Y, 2); T(L, 'SOURCE', 14, 181, C.HI, NS);
  // ghost
  ghost(L, (G) => rect(G, 84, 176, 150, 190, C.P)); box(L, 84, 176, 150, 190, C.Y); T(L, '4 BATTEY', 90, 180, C.W); sprite(L, GRAB, 140, 182);
  // valid / invalid target
  rect(L, 168, 176, 228, 192, C.HI); dashed(L, 168, 176, 228, 192, C.Y, 2); dashed(L, 170, 178, 226, 190, C.Y, 2); T(L, 'DROP OK', 177, 181, C.Y);
  rect(L, 240, 176, 300, 192, C.LO); dashed(L, 240, 176, 300, 192, C.R, 2); T(L, '× FULL', 250, 181, C.R);
  T(L, 'PAD/KEYS: FIRE PICKS UP, ARROWS MOVE, FIRE DROPS', 8, 198, C.GR);
  // 8 cursors
  label(L, 'CURSORS', 314, 164);
  sprite(L, CURSOR, 316, 178); sprite(L, HAND, 336, 178); sprite(L, GRAB, 356, 180);
  // 9 meters / slider / tabs
  label(L, 'METER / SLIDER / TABS', 8, 212);
  meter(L, 8, 226, 90, 0.64, C.Y, 6); attrBar(L, 104, 226, 8);
  rect(L, 154, 227, 260, 229, C.K); rect(L, 154, 228, 200, 228, C.R); rect(L, 201, 228, 224, 228, C.OR); rect(L, 225, 228, 260, 228, C.GA);
  rect(L, 194, 223, 200, 233, C.W); box(L, 194, 223, 200, 233, C.K);
  let tx = 270; ['SQUAD', 'TACTIC', 'ROLES'].forEach((s, i) => { const w = tw(s) + 10; rect(L, tx, 222, tx + w, 234, i ? C.LO : C.P); box(L, tx, 222, tx + w, 234, i ? C.HI : C.W); T(L, s, tx + 5, 225, i ? C.GR : C.Y); tx += w + 2; });
  hscroll(L, 8, 260, 244, 0.1, 0.4);
  T(L, 'HSCROLL (CARD STRIPS)', 8, 252, C.GR);
  // 10 modal mini
  label(L, 'MODAL', 406, 212);
  pane(L, 404, 222, 472, 262, { title: 'RELEASE?', border: C.R, band: C.DK });
  button(L, 409, 244, 'YES', 'danger', { w: 26 }); button(L, 441, 244, 'NO', 'normal', { w: 26 }); focusRing(L, 441, 244, 466, 256, { arrow: false });
}

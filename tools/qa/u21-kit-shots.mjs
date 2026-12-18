// u21-kit-shots.mjs — U21 B-KIT: node-only PNG shots of the production UI kit (src/game/ui/*),
// drawn with the real runtime and real synthetic events (no browser). Writes ×2 PNGs to
// docs/tracking/rounds/U21/kit/:
//   widgets.png           widget sheet (like docs/design/ui-proposals/widgets.png), 480×270
//   frame_full.png        the empty chrome at 640×360 (sample model, mouse hints)
//   frame_full_keys.png   the same with key hints, focus on the rail
//   frame_compact.png     the compact chrome at 480×270 (touch)
//   frame_demo.png        640×360 frame + a market-like demo (table, card pane, slider, chips, strip)
//   state_1..8.png        runtime states (×2): hover, focus, tooltip, context menu, modal, drag ok / refused, carry + toast
//   states.png            the 8 states tiled 2 × 4 at ×1 (overview)
// The UI layer's transparent pixels show a dimmed pitch (what the game shows behind the UI).
//
//   node tools/qa/u21-kit-shots.mjs [--out dir] [--scale 2]

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePNG, upscale } from './lib/png.mjs';
import { createLayer, HOLE } from '../../src/engine/render/font.js';
import { UI as C, PAL_NODE } from '../../src/game/ui/palette.js';
import { ICON, CURSORS } from '../../src/game/ui/icons.js';
import * as K from '../../src/game/ui/kit.js';
import * as W from '../../src/game/ui/widgets.js';
import { createUI } from '../../src/game/ui/runtime.js';
import { drawFrame, FRAME_SAMPLE } from '../../src/game/ui/frame.js';
import { MARKET } from '../ui-proposals/data.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const OUT = path.resolve(ROOT, arg('--out', 'docs/tracking/rounds/U21/kit'));
const S = Number(arg('--scale', 2)) | 0 || 2;

// ---- compose: layer over a dimmed pitch (dim remap floor(c/2/16)·16 of grass A/B and lines)
function bgRGB(x, y, w, h) {
  const cx = w >> 1, cy = h >> 1, dx = x - cx, dy = y - cy, d2 = dx * dx + dy * dy;
  if (x === cx || Math.abs(d2 - 1600) < 40) return [112, 112, 112];
  return ((x / 24) | 0) % 2 ? [48, 64, 0] : [64, 64, 0];
}
function toRGBA(L) {
  const out = new Uint8Array(L.w * L.h * 4);
  for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
    const i = y * L.w + x, v = L.px[i];
    const c = v === 0 || v === HOLE ? bgRGB(x, y, L.w, L.h) : PAL_NODE[v - 1] || [255, 0, 255];
    out[i * 4] = c[0]; out[i * 4 + 1] = c[1]; out[i * 4 + 2] = c[2]; out[i * 4 + 3] = 255;
  }
  return out;
}
function save(name, rgba, w, h, sc = S) {
  fs.mkdirSync(OUT, { recursive: true });
  const f = path.join(OUT, name);
  fs.writeFileSync(f, encodePNG(upscale(rgba, w, h, sc), w * sc, h * sc));
  console.log('wrote', path.relative(ROOT, f), `${w * sc}x${h * sc}`);
}
/** Tile several layers (same size) into one image, `cols` per row, 4-px black gutters. */
function tile(layers, cols) {
  const w = layers[0].w, h = layers[0].h, g = 4, rows = Math.ceil(layers.length / cols);
  const TW = cols * w + (cols - 1) * g, TH = rows * h + (rows - 1) * g;
  const out = new Uint8Array(TW * TH * 4);
  for (let i = 3; i < out.length; i += 4) out[i] = 255;
  layers.forEach((L, k) => {
    const src = toRGBA(L), ox = (k % cols) * (w + g), oy = ((k / cols) | 0) * (h + g);
    for (let y = 0; y < h; y++) out.set(src.subarray(y * w * 4, (y + 1) * w * 4), ((oy + y) * TW + ox) * 4);
  });
  return [out, TW, TH];
}
const run = (ui, L, tick, opts, draw) => { L.clear(); L.dim = true; ui.frame(L, tick, opts); draw(); ui.end(); };

// ---------------------------------------------------------------- widget sheet (480×270)
function widgetSheet() {
  const L = createLayer(480, 270);
  const ui = createUI();
  const draw = () => {
    K.pane(L, 2, 2, 477, 267, { drop: false });
    K.caption(L, 'BUTTONS', 8, 7);
    let x = 8;
    for (const [s, st] of [['NORMAL', 'normal'], ['HOVER', 'hover'], ['PRESSED', 'pressed'], ['PRIMARY', 'primary'], ['DANGER', 'danger'], ['OFF', 'disabled']]) x += K.button(L, x, 20, s, st) + 6;
    K.caption(L, 'FOCUS (PAD/KEYS)', 330, 7);
    K.button(L, 346, 20, 'PLAY', 'normal', { w: 50 }); K.focusRing(L, 346, 20, 395, 32, { arrow: true });
    K.caption(L, 'LIST ROWS', 8, 40);
    const rows = [['NORMAL ROW', C.P, null], ['ZEBRA ROW', C.LO, null], ['HOVER (MOUSE)', C.HI, null], ['SELECTED', C.P, 'sel'], ['DISABLED / NFS', C.LO, 'off']];
    rows.forEach(([s, f, k], i) => { const y = 52 + i * 10; K.fillRect(L, 8, y - 1, 150, y + 8, f); if (k === 'sel') K.strokeRect(L, 8, y - 2, 150, y + 9, C.W); K.T(L, s, 12, y, k === 'off' ? C.HI : C.W, k === 'off' ? K.NS : undefined); K.TR(L, '9.6', 146, y, C.Y); });
    K.vscrollBar(L, 154, 50, 101, 0.2, 0.5, { hover: true });
    K.caption(L, 'SORT HEADER', 172, 40);
    K.fillRect(L, 172, 51, 320, 61, C.HI); K.th(L, 'NAME', 175, 53, { hover: true }); K.th(L, 'OVR', 232, 53, { sorted: -1 }); K.th(L, 'AGE', 270, 53); K.th(L, 'VAL', 296, 53);
    K.cursorShape(L, CURSORS.hand, 190, 57);
    K.caption(L, 'FILTER CHIPS', 172, 72);
    let cx = 172; cx += K.chip(L, cx, 84, 'MF') + 3; cx += K.chip(L, cx, 84, 'AGE -23', 'hover') + 3; K.chip(L, cx, 84, '+ ADD', 'add');
    K.caption(L, 'HINTS: KEYS / PAD / MOUSE', 330, 40);
    let kx = 330; for (const k of ['ENTER', 'ESC', 'F5', '◀▶']) kx += K.keycap(L, kx, 52, k) + 3;
    kx = 330; for (const k of ['A', 'B', 'X', 'Y', 'LB', 'RB']) kx += K.keycap(L, kx, 66, k, 'pad') + 3;
    kx = 330; for (const k of ['CLICK', 'R-CLICK', 'WHEEL']) kx += K.keycap(L, kx, 80, k, 'mouse') + 3;
    kx = 330; for (const k of ['TAP', 'HOLD']) kx += K.keycap(L, kx, 94, k, 'touch') + 3;
    K.caption(L, 'TOOLTIP', 8, 110);
    K.tooltip(L, 8, 126, ['FRGN: 3 FOREIGN PLAYERS', { s: 'LIMIT 3 IN ENGLAND (1990)', ink: C.BR }], { tx: 20 });
    K.T(L, 'MOUSE: 0.4 S HOVER  PAD: SELECT  TOUCH: HOLD', 8, 152, C.GR);
    K.caption(L, 'TOAST', 200, 110);
    K.toast(L, 200, 122, 160, ['DEAL DONE: PLATTE', '760K - UNTIL 1994'], { edge: C.GA, icon: ICON.ok, timer: 0.4 });
    K.caption(L, 'CONTEXT MENU', 370, 110);
    K.menu(L, 370, 122, [{ label: 'VIEW CARD', key: 'ENTER' }, { label: 'BID...', key: 'B' }, { label: 'LOAN', key: 'L', disabled: true }, '-', { label: 'SHORTLIST', key: 'S' }], { hover: 1 });
    K.caption(L, 'DRAG AND DROP', 8, 164);
    K.fillRect(L, 8, 178, 70, 190, C.LO); K.dashed(L, 8, 178, 70, 190, C.Y, 2); K.T(L, 'SOURCE', 14, 181, C.HI, K.NS);
    K.ghostRect(L, 84, 176, 150, 190, C.P); K.strokeRect(L, 84, 176, 150, 190, C.Y); K.T(L, '4 BATTEY', 90, 180, C.W); K.cursorShape(L, CURSORS.grab, 145, 186);
    K.fillRect(L, 168, 176, 228, 192, C.HI); K.dashed(L, 168, 176, 228, 192, C.Y, 2); K.dashed(L, 170, 178, 226, 190, C.Y, 2); K.T(L, 'DROP OK', 177, 181, C.Y);
    K.fillRect(L, 240, 176, 300, 192, C.LO); K.dashed(L, 240, 176, 300, 192, C.R, 2); K.T(L, '× FULL', 250, 181, C.R);
    K.T(L, 'PAD/KEYS: X: PICK UP, ARROWS MOVE, FIRE DROPS', 8, 198, C.GR);
    K.caption(L, 'CURSORS', 314, 164);
    K.cursorShape(L, CURSORS.arrow, 318, 178); K.cursorShape(L, CURSORS.hand, 342, 178); K.cursorShape(L, CURSORS.grab, 366, 182);
    K.caption(L, 'METER / SLIDER / TABS', 8, 212);
    K.meter(L, 8, 226, 90, 0.64, C.Y, 6); K.attrBar(L, 104, 226, 8);
    K.bidBar(L, 154, 260, 224, [{ to: 200, ink: C.R }, { to: 224, ink: C.OR }, { to: 260, ink: C.GA }], 197);
    let tx = 270; ['SQUAD', 'TACTIC', 'ROLES'].forEach((s, i) => { tx += K.tab(L, tx, 222, s, { on: i === 0, hover: i === 2 }) + 1; });
    K.hscrollBar(L, 8, 260, 244, 0.1, 0.4);
    K.T(L, 'HSCROLL (CARD STRIPS)', 8, 252, C.GR);
    K.caption(L, 'MODAL', 412, 212);
    K.modalPanel(L, 404, 222, 472, 262, { title: 'RELEASE?', danger: true });
    K.button(L, 409, 244, 'YES', 'danger', { w: 26 }); K.button(L, 441, 244, 'NO', 'normal', { w: 26 }); K.focusRing(L, 441, 244, 466, 256);
  };
  run(ui, L, 0, { device: 'mouse' }, draw);
  return L;
}

// ---------------------------------------------------------------- demo market (frame + widgets)
const ROWS = MARKET.map(([name, pos, age, ovr, club, price, , flag, nat]) => ({ name, pos, age, ovr, club, price, flag, nat }));
const FLAG_INK = { BUDG: C.R, NFS: C.R, FRGN: C.OR, FREE: C.CY, LIST: C.Y, LOAN: C.CY };
const COLS = [
  { key: 'name', label: 'NAME', w: 84, sort: 'asc', ink: (r) => (r.flag === 'NFS' ? C.GR : C.W) },
  { key: 'pos', label: 'POS', w: 26, sort: 'asc', ink: C.GR },
  { key: 'age', label: 'AGE', w: 28, align: 'r', sort: 'asc', ink: C.GR },
  { key: 'ovr', label: 'OVR', w: 32, align: 'r', sort: 'desc', fmt: (r) => r.ovr.toFixed(1), ink: (r) => (r.ovr >= 9 ? C.Y : C.W) },
  { key: 'club', label: 'CLUB', w: 34, sort: 'asc', ink: (r) => (r.club === 'FREE' ? C.CY : C.GR) },
  { key: 'price', label: 'PRICE', w: 58, align: 'r', sort: 'desc' },
  { key: 'flag', label: '', w: 36, ink: (r) => FLAG_INK[r.flag] ?? C.W, tip: (r) => (r.flag === 'BUDG' ? ['OVER BUDGET', { s: 'ASKING ' + r.price + ' > BUDGET 980K', ink: C.BR }, { s: 'RAISE IT: SELL OR ASK BOARD', ink: C.BR }] : r.flag === 'FRGN' ? ['FRGN: 3 FOREIGN PLAYERS', { s: 'LIMIT 3 IN ENGLAND (1990)', ink: C.BR }] : null) },
];
function demoState() {
  return { sort: { key: 'ovr', dir: -1 }, sel: 3, chips: [{ label: 'AGE 21-29' }, { label: 'OVR 8+' }, { label: 'NOT GK' }], name: 'LA', bid: 1.25, short: ROWS.slice(5, 9) };
}
function demoMarket(ui, st, { badgeDrop = null, frame = 'full' } = {}) {
  const L = ui.layer;
  const model = { ...FRAME_SAMPLE, badgeDrop };
  const r = drawFrame(ui, model, { active: 'market', mode: frame });
  const x0 = r.x0 + 3, x1 = r.x1 - 4, y0 = r.y0 + 3;
  // filter bar
  K.fillRect(L, x0, y0, x1, y0 + 16, C.LO); K.strokeRect(L, x0, y0, x1, y0 + 16, C.K);
  K.T(L, 'FILTER', x0 + 5, y0 + 5, C.GR);
  W.chips(ui, 'chips', x0 + 46, y0 + 3, st.chips, { onRemove: (c, i) => st.chips.splice(i, 1), onAdd: (x, y) => ui.popup([{ label: 'POSITION...' }, { label: 'NATIONALITY...' }, { label: 'FREE AGENTS' }], x, y), group: 'filters' });
  W.textBox(ui, 'name', [x1 - 184, y0 + 3, x1 - 36, y0 + 13], st.name, { label: 'NAME:', group: 'filters', onChar: (c) => { st.name += c; }, onBack: () => { st.name = st.name.slice(0, -1); } });
  K.T(L, String(ROWS.length * 11), x1 - 30, y0 + 5, C.CY);
  // list + card
  const ly0 = y0 + 20, ly1 = r.y1 - 74, lx1 = x0 + 322;
  const rows = W.sortRows(ROWS, COLS, st.sort);
  W.table(ui, 'list', [x0, ly0, lx1, ly1], {
    columns: COLS, rows, sort: st.sort, onSort: (k, d) => { st.sort = { key: k, dir: d }; }, selected: st.sel, onSelect: (row, i) => { st.sel = i; },
    rowKey: (row) => row.name, rowCtx: (row) => [{ label: 'VIEW CARD', key: 'ENTER' }, { label: 'BID...', key: 'B' }, { label: 'LOAN', key: 'L', disabled: row.club === 'FREE' }, '-', { label: 'SHORTLIST', key: 'S', run: () => st.short.push(row) }],
    rowDrag: (row) => ({ player: row }), rowDragLabel: (row) => row.pos + ' ' + row.ovr.toFixed(1) + ' ' + row.name, rowHelp: (row) => row.name + ' - ' + row.club + ' - ASKING ' + row.price,
  });
  const p = rows[st.sel] || rows[0];
  const dx0 = lx1 + 6, dx1 = x1;
  K.pane(L, dx0, ly0, dx1, ly1, { title: p.name, right: p.club + ' - ' + p.nat, rightInk: C.CY });
  K.fillRect(L, dx0 + 6, ly0 + 16, dx0 + 40, ly0 + 60, C.LO); K.strokeRect(L, dx0 + 6, ly0 + 16, dx0 + 40, ly0 + 60, C.HI);
  K.figure(L, dx0 + 13, ly0 + 21, 3, { shirt: C.R, shorts: C.W, socks: C.K, skin: C.BR });
  [['POS', p.pos], ['AGE', String(p.age)], ['OVR', p.ovr.toFixed(1)], ['PRICE', p.price]].forEach(([k, v], i) => { K.T(L, k, dx0 + 48, ly0 + 17 + i * 9, C.GR); K.T(L, v, dx0 + 100, ly0 + 17 + i * 9, i === 2 ? C.Y : C.W); });
  [['SPEED', 8], ['SHOOTING', 9], ['PASSING', 8], ['TACKLING', 5], ['VISION', 8]].forEach(([k, v], i) => { const y = ly0 + 68 + i * 10; K.T(L, k, dx0 + 6, y, C.GR); K.attrBar(L, dx0 + 70, y + 1, v); K.TR(L, String(v), dx0 + 126, y, v >= 8 ? C.Y : C.W); });
  const sy = ly0 + 122;
  K.T(L, 'PHASE 1  FEE', dx0 + 6, sy, C.CY);
  W.stepper(ui, 'bidstep', dx0 + 60, sy + 11, st.bid.toFixed(2) + 'M', { onDec: () => { st.bid -= 0.05; }, onInc: () => { st.bid += 0.05; }, group: 'card' });
  K.T(L, 'YOUR BID', dx0 + 6, sy + 14, C.GR);
  W.slider(ui, 'bid', [dx0 + 8, sy + 30, dx1 - 8], { value: st.bid, min: 0.5, max: 2, step: 0.05, zones: [{ to: 1.275, ink: C.R, label: 'NO' }, { to: 1.5, ink: C.OR, label: 'COUNTER' }, { to: 2, ink: C.GA, label: 'YES' }], onChange: (v) => { st.bid = v; }, group: 'card' });
  W.button(ui, 'makebid', dx0 + 6, ly1 - 18, 'MAKE BID', { kind: 'primary', group: 'card', fire: () => ui.modal({ title: 'MAKE BID?', lines: ['BID ' + st.bid.toFixed(2) + 'M FOR ' + p.name], buttons: [{ label: 'BID', kind: 'primary' }, { label: 'CANCEL', cancel: true }] }) });
  W.button(ui, 'loan', dx0 + 74, ly1 - 18, 'LOAN', { disabled: true, tip: ['NO LOANS FOR TOP PLAYERS'] });
  W.button(ui, 'short', dx0 + 116, ly1 - 18, '* SHORTLIST', { group: 'card', fire: () => st.short.push(p) });
  // shortlist strip
  K.T(L, 'SHORTLIST', x0 + 2, ly1 + 5, C.W); K.T(L, String(st.short.length), x0 + 62, ly1 + 5, C.Y);
  W.cardStrip(ui, 'shortlist', [x0, ly1 + 14, x1, r.y1 - 3], st.short.map((q) => ({ key: q.name, pos: q.pos, ovr: q.ovr.toFixed(1), name: q.name, price: q.price, age: q.age, shirt: [C.R, C.W, C.CY, C.Y][q.name.length % 4] })), {
    onRemove: (c, i) => st.short.splice(i, 1),
    drop: { accept: (pl) => (st.short.length >= 8 ? { ok: false, label: 'FULL (8)' } : st.short.some((q) => q.name === pl.player.name) ? { ok: false, label: 'ALREADY ON IT' } : { ok: true, label: 'ADD TO SHORTLIST' }), onDrop: (pl) => { st.short.push(pl.player); } },
  });
  return r;
}

// ---------------------------------------------------------------- frames
function frames() {
  const out = [];
  {
    const L = createLayer(640, 360), ui = createUI({ mode: 'full' });
    run(ui, L, 0, { device: 'mouse' }, () => drawFrame(ui, FRAME_SAMPLE, { active: 'hub' }));
    ui.event({ type: 'hover', x: 40, y: 98, kind: 'mouse' });                     // hover OFFERS
    run(ui, L, 1, { device: 'mouse' }, () => drawFrame(ui, FRAME_SAMPLE, { active: 'hub' }));
    K.cursorShape(L, CURSORS.hand, 40, 98);
    out.push(['frame_full.png', L]);
  }
  {
    const L = createLayer(640, 360), ui = createUI({ mode: 'full' });
    const m = { ...FRAME_SAMPLE, window: { open: false, text: 'WINDOW SHUT' } };
    run(ui, L, 0, { device: 'key' }, () => drawFrame(ui, m, { active: 'market' }));
    ui.focus('nav:finances');
    run(ui, L, 1, { device: 'key' }, () => drawFrame(ui, m, { active: 'market' }));
    out.push(['frame_full_keys.png', L]);
  }
  {
    const L = createLayer(480, 270), ui = createUI({ mode: 'compact' });
    run(ui, L, 0, { device: 'touch' }, () => drawFrame(ui, FRAME_SAMPLE, { active: 'offers', mode: 'compact' }));
    out.push(['frame_compact.png', L]);
  }
  {
    const L = createLayer(480, 270), ui = createUI({ mode: 'compact' });
    const st = demoState();
    run(ui, L, 0, { device: 'mouse' }, () => drawFrame(ui, FRAME_SAMPLE, { active: 'market', mode: 'compact' }));
    ui.event({ type: 'hover', x: 300, y: 255, kind: 'mouse' });
    run(ui, L, 1, { device: 'mouse' }, () => drawFrame(ui, FRAME_SAMPLE, { active: 'market', mode: 'compact' }));
    out.push(['frame_compact_mouse.png', L]);
    void st;
  }
  {
    const L = createLayer(640, 360), ui = createUI({ mode: 'full' });
    const st = demoState();
    run(ui, L, 0, { device: 'mouse' }, () => demoMarket(ui, st));
    ui.event({ type: 'hover', x: 372, y: 72, kind: 'mouse' });                    // flag cell of row 2 → tooltip
    run(ui, L, 30, { device: 'mouse' }, () => demoMarket(ui, st));
    K.cursorShape(L, CURSORS.arrow, 372, 72);
    out.push(['frame_demo.png', L]);
  }
  return out;
}

// ---------------------------------------------------------------- runtime states (tiles)
function states() {
  const tiles = [];
  const mk = (label, device, steps, { cursor = null, after = null } = {}) => {
    const L = createLayer(640, 360), ui = createUI({ mode: 'full' });
    const st = demoState();
    const badgeDrop = { accept: (pl) => (pl.player.flag === 'NFS' ? { ok: false, label: 'NOT FOR SALE' } : { ok: true, label: 'BID FOR ' + pl.player.name + '?' }), onDrop: () => {} };
    let t = 0;
    const frame = () => run(ui, L, t, { device }, () => demoMarket(ui, st, { badgeDrop }));
    frame();
    for (const s of steps) { if (typeof s === 'function') s(ui, st); else { if (s.tick) t += s.tick; else ui.event(s); } frame(); }
    if (after) after(ui, L);
    if (cursor) K.cursorShape(L, CURSORS[cursor[0]], cursor[1], cursor[2]);
    // caption band
    K.fillRect(L, 2, 300, 87, 312, C.K); K.T(L, label, 4, 303, C.Y, K.NS);
    tiles.push(L);
    return ui;
  };
  const M = 'mouse';
  // 1 hover row + header hover
  mk('1 HOVER', M, [{ type: 'hover', x: 150, y: 100, kind: M }], { cursor: ['arrow', 150, 100] });
  // 2 focus (keys) on a row + rail
  mk('2 FOCUS KEYS', 'key', [(ui) => ui.focus('list:r:KOEMEN'), { type: 'down' }, { type: 'down' }], {});
  // 3 tooltip after 24 ticks
  mk('3 TOOLTIP', M, [{ type: 'hover', x: 372, y: 64, kind: M }, { tick: 24 }], { cursor: ['arrow', 372, 64] });
  // 4 context menu (right click on a row)
  mk('4 CTX MENU', M, [{ type: 'hover', x: 140, y: 117, kind: M }, { type: 'ctx', x: 140, y: 117, kind: M }, { type: 'hover', x: 160, y: 133, kind: M }], { cursor: ['arrow', 160, 133] });
  // 5 modal (MAKE BID)
  mk('5 MODAL', 'key', [(ui) => ui.focus('makebid'), { type: 'fire' }]);
  // 6 drag over the shortlist (accept)
  mk('6 DROP OK', M, [{ type: 'pdown', x: 140, y: 81, kind: M, button: 0 }, { type: 'pmove', x: 150, y: 120, kind: M }, { type: 'pmove', x: 300, y: 318, kind: M }], { cursor: ['grab', 300, 318] });
  // 7 drag a NFS row onto the club badge (refused)
  mk('7 DROP REFUSED', M, [(ui, st) => { st.sort = { key: 'flag', dir: -1 }; }, { type: 'pdown', x: 140, y: 57, kind: M, button: 0 }, { type: 'pmove', x: 100, y: 40, kind: M }, { type: 'pmove', x: 10, y: 8, kind: M }], { cursor: ['grab', 10, 8] });
  // 8 carry mode by keys + a toast
  mk('8 CARRY+TOAST', 'key', [(ui) => ui.focus('list:r:BIALLI'), { type: 'ctx', kind: 'key' }, { type: 'up' }, { type: 'fire' }, (ui) => ui.toast({ kind: 'offer', lines: ['BID RECEIVED: TOTTENHAM 1.2M', 'FOR SPEEDE - ANSWER IN OFFERS'] }), { tick: 60 }]);
  return tiles;
}

const sheet = widgetSheet();
save('widgets.png', toRGBA(sheet), sheet.w, sheet.h);
for (const [name, L] of frames()) save(name, toRGBA(L), L.w, L.h);
const st = states();
st.forEach((L, i) => save(`state_${i + 1}.png`, toRGBA(L), L.w, L.h));
const [img, tw, th] = tile(st, 2);
save('states.png', img, tw, th, 1);

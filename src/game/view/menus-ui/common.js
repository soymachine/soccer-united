// menus-ui/common.js — U21 G1: what the v2 general menus share (UI-U21.md §6.1 G1): the chrome
// (top bar with BACK + "SOCCER UNITED / <crumbs>", bottom help bar with the keys of the device in
// use; compact: 13-px top bar, 12-px help line), list rows, option steppers, captions, the
// per-screen focus memory, and small helpers. Kit primitives only (src/game/ui/*).
//
//   const rect = chrome(ui, uctx, { crumbs: ['PLAY', 'OPTIONS'], hints, back })
//   rect = { x0, y0, x1, y1 } (inclusive content area; also ui.content for the toasts)

import { UI } from '../../ui/palette.js';
import { ICON } from '../../ui/icons.js';
import { HINTS } from '../../ui/frame.js';
import {
  T, TR, TC, tw, fit, fillRect, strokeRect, icon, hints as drawHints, hintsW, NS,
  button as kButton, buttonW as kButtonW, triangleH,
} from '../../ui/kit.js';
import { GAME_VERSION } from '../../../version.js';

export const C = UI;
export const ROW = { full: 18, compact: 15 };

/** Hints per device for the general menus: [cap, text, kind?]. `extra` = screen-specific first items. */
export function menuHints(extra = {}) {
  return (d) => {
    const e = extra[d] || [];
    if (d === 'pad') return [...e, ['A', 'OK', 'pad'], ['B', 'BACK', 'pad'], ['SELECT', 'INFO', 'pad']];
    const ok = e.some((h) => h[0] === 'ENTER') ? [] : [['ENTER', 'OK']];
    if (d === 'key') return [...e, ...ok, ['ESC', 'BACK'], ['F1', 'INFO']];
    if (d === 'touch') return [...e, ['TAP', 'SELECT', 'touch'], ['HOLD', 'INFO', 'touch']];
    return [...e, ...HINTS.mouse.slice(0, 1), ['ESC', 'BACK', 'mouse']];
  };
}

/** The general-menu chrome: draws the bars, declares BACK; returns the content rect. */
export function chrome(ui, uctx, { crumbs = [], hints = null, back = null, right = null } = {}) {
  const L = ui.layer, W = L.w, H = L.h;
  const compact = (uctx?.mode || ui.mode) === 'compact';
  const bh = compact ? 13 : 17;
  // ---- top bar
  fillRect(L, 0, 0, W - 1, bh - 3, C.LO); fillRect(L, 0, bh - 2, W - 1, bh - 2, C.HI); fillRect(L, 0, bh - 1, W - 1, bh - 1, C.K);
  let x = 2;
  if (back) {
    const by = compact ? 0 : 1, bw = compact ? 15 : 17, bhh = compact ? 10 : 12;
    const st = ui.region('mu:back', x, by, x + bw - 1, by + bhh, { focus: false, fire: back, tip: ['BACK', { s: 'ESC / B', ink: C.GR }], help: 'BACK TO THE PREVIOUS SCREEN', cursor: 'hand' });
    fillRect(L, x, by, x + bw - 1, by + bhh, st.pressed ? C.K : st.hover ? C.GA : C.HI);
    strokeRect(L, x, by, x + bw - 1, by + bhh, st.hover ? C.W : C.GR);
    icon(L, ICON.back, x + ((bw - 7) >> 1), by + ((bhh - 6) >> 1), C.W);
    x += bw + 5;
  }
  const ty = compact ? 3 : 4;
  T(L, 'SOCCER UNITED', x, ty, C.W);
  x += tw('SOCCER UNITED') + 6;
  for (let i = 0; i < crumbs.length; i++) {
    T(L, '/', x, ty, C.HI); x += 10;
    const last = i === crumbs.length - 1;
    T(L, crumbs[i], x, ty, last ? C.Y : C.GR); x += tw(crumbs[i]) + 6;
  }
  let xr = W - 4;
  if (right) { const s = right.s || right; xr = TR(L, s, xr, ty, right.ink ?? C.CY) - 10; }
  if (!compact) TR(L, `V${GAME_VERSION}`, xr, ty, C.HI);
  // ---- bottom help line / bar
  const d = ui.device || 'mouse';
  const hi = d === 'touch' && compact ? [] : (typeof hints === 'function' ? hints(d) : hints?.[d]) || menuHints()(d);
  let y0, y1;
  if (compact) {
    const hy = H - 12;
    fillRect(L, 0, hy, W - 1, hy, C.HI); fillRect(L, 0, hy + 1, W - 1, H - 1, C.LO);
    const hw = hintsW(hi);
    if (hi.length) drawHints(L, hi, 0, hy + 1, { xr: W - 4 });
    const help = ui.help;
    if (help) T(L, fit(help, W - 8 - hw - 8), 4, hy + 3, C.W);
    y0 = bh + 1; y1 = hy - 1;
  } else {
    fillRect(L, 0, H - 14, W - 1, H - 14, C.HI); fillRect(L, 0, H - 13, W - 1, H - 1, C.LO);
    const hw = hintsW(hi);
    if (hi.length) drawHints(L, hi, 0, H - 11, { xr: W - 4 });
    const help = ui.help;
    if (help) { icon(L, ICON.info, 4, H - 10, C.CY); T(L, fit(help, W - 4 - hw - 16 - 14), 14, H - 9, C.W); }
    y0 = bh; y1 = H - 15;
  }
  const rect = { x0: 0, y0, x1: W - 1, y1 };
  ui.content = rect;
  return rect;
}

/** Centre a box of width ≤ maxW in the content rect: [x0, x1]. */
export function centreX(rect, maxW, pad = 8) {
  const w = Math.min(maxW, rect.x1 - rect.x0 + 1 - 2 * pad);
  const x0 = rect.x0 + ((rect.x1 - rect.x0 + 1 - w) >> 1);
  return [x0, x0 + w - 1];
}

/** Section caption: cyan text + a HI rule to x1. Returns the next y. */
export function caption(L, s, x, y, x1, ink = C.CY) {
  T(L, s, x, y, ink);
  fillRect(L, x + tw(s) + 4, y + 4, x1, y + 4, C.HI);
  return y + 12;
}

/** A small bevelled ◀ / ▶ button (13×13, mouse / touch only: focus false). */
export function arrowBtn(ui, id, x, y, dir, fire, { off = false, tip = null } = {}) {
  const st = ui.region(id, x - 1, y - 1, x + 13, y + 13, { focus: false, fire: off ? null : fire, tip, cursor: off ? 'arrow' : 'hand' });
  kButton(ui.layer, x, y, '', off ? 'disabled' : st.pressed ? 'pressed' : st.hover ? 'hover' : 'normal', { w: 13 });
  triangleH(ui.layer, x + 6, y + 6, dir, off ? C.HI : C.W);
  return st;
}

/**
 * ◀ VALUE ▶ stepper drawn inside a row (buttons are pointer targets; keys go through the row's
 * key hook). Returns the left x of the stepper.
 */
export function valueStepper(ui, id, xr, y, text, { onDec, onInc, w = 74, off = false, ink = C.Y, tip = null } = {}) {
  const L = ui.layer;
  const x = xr - (13 + 3 + w + 3 + 13) + 1;
  arrowBtn(ui, id + ':dec', x, y, -1, onDec, { off, tip });
  fillRect(L, x + 16, y, x + 16 + w, y + 12, C.K);
  TC(L, fit(text, w - 4), x + 16 + (w >> 1) + 1, y + 3, off ? C.GR : ink, NS);
  arrowBtn(ui, id + ':inc', x + 19 + w, y, 1, onInc, { off, tip });
  return x;
}

/** A clickable list row (focusable, ring 'row'): fill on hover / selection, icon + label. */
export function listRow(ui, id, x0, y0, x1, y1, { label, icon: ic = null, sel = false, off = false, sub = null, fire, key, tip, help, group, ref, index } = {}) {
  const L = ui.layer;
  const st = ui.region(id, x0, y0, x1, y1, { fire: off ? null : fire, focus: true, key, tip, help, group, ring: 'row', ref, index, cursor: off ? 'arrow' : 'hand' });
  if (sel && !off) { fillRect(L, x0, y0, x1, y1, C.HI); fillRect(L, x0, y0, x0 + 1, y1, C.Y); }
  else if (st.hover && !off) fillRect(L, x0, y0, x1, y1, C.HI);
  const ty = sub ? y0 + 2 : y0 + ((y1 - y0 - 6) >> 1);
  let tx = x0 + 6;
  if (ic) { icon(L, ic, tx, ty, off ? C.HI : sel ? C.Y : C.W); tx += 12; }
  T(L, label, tx, ty, off ? C.GR : sel ? C.Y : C.W, off ? NS : undefined);
  if (sub) T(L, fit(sub, x1 - tx - 4), tx, ty + 9, C.GR, NS);
  return st;
}

/**
 * Per-screen focus memory: when the keyboard focus is not on one of this screen's regions (id
 * prefix) — the screen was just entered, or the focus was lost — focus the remembered (or the
 * default) id; while it is, remember it.
 */
export function createFocusMemory() {
  const mem = new Map();
  return {
    sync(ui, name, prefix, defId) {
      const f = ui.focusId;
      if (f && f.startsWith(prefix)) { mem.set(name, f); return false; }
      ui.focus(mem.get(name) || defId);
      return true;
    },
    set(name, id) { mem.set(name, id); },
    get(name) { return mem.get(name); },
  };
}

/** '#RRGGBB' → [r, g, b]. */
export function hexRGB(h) {
  const s = String(h || '#ffffff').replace('#', '');
  const n = parseInt(s.length === 3 ? s.replace(/./g, (c) => c + c) : s, 16) | 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Lines → wrapped to maxW px (words). */
export function wrap(text, maxW) {
  const out = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const w of para.split(' ')) {
      const t = line ? line + ' ' + w : w;
      if (tw(t) > maxW && line) { out.push(line); line = w; } else line = t;
    }
    out.push(line);
  }
  return out;
}

export { T, TR, TC, tw, fit, fillRect, strokeRect, icon, NS, ICON };

/** A button for the mouse / touch only (no keyboard focus): screens that keep the legacy key model (team select). */
export function ptrButton(ui, id, x, y, label, o = {}) {
  const w = o.w || kButtonW(label, false), off = !!o.disabled;
  const st = ui.region(id, x - 1, y - 1, x + w, y + 13, { focus: false, fire: off ? null : o.fire || null, tip: o.tip || null, help: o.help || null, cursor: off ? 'arrow' : 'hand' });
  const kind = o.kind || 'normal';
  const state = off ? 'disabled' : st.pressed ? 'pressed' : st.hover ? (kind === 'primary' ? 'primaryHover' : 'hover') : kind;
  kButton(ui.layer, x, y, label, state, { w });
  return w;
}

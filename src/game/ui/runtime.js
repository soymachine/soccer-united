// runtime.js — U21 immediate-mode UI runtime (UI-U21.md §3).
//
// Every frame the screen draws itself and DECLARES REGIONS; events are resolved against the
// regions of the last drawn frame:
//
//   const ui = createUI({ pal: UI, mode: 'full' });
//   // per frame (scene)
//   ui.frame(layer, tick, { device, hints });   // start: new region list, toasts expire
//   screen.draw(ui, ctx);                       // draws + ui.region(...) / widgets
//   ui.end();                                   // overlays + commit the regions
//   // per event (scene), in UI px (x, y)
//   const r = ui.event(ev);                     // → { used, action? }
//
// Overlays drawn by end(), bottom to top: drop-target borders (while dragging), focus ring
// (key / pad only), toasts, tooltip, context menu, drag ghost, modal (+ its backdrop).
// Deterministic and DOM-free: time is the `tick` given to frame() (60 per second); no Date,
// no Math.random; testable in node with font.js createLayer and synthetic events.
//
// Region opts (all optional):
//   focus     true/false — keyboard / pad focusable (default: has fire, drag, text, key or onPress)
//   group     focus group name (TAB order = first declaration order); default 'main'
//   ring      focus ring style: 'box' (2 px outside, default) | 'arrow' (+ red ▶) | 'row' (1 px) | 'none'
//   tip       [lines] or (reg, px, py) => lines|null — tooltip (line: string | { s, ink })
//   help      bottom-bar line or (reg) => line (default: the first tip line)
//   fire      (reg) => action? — click / tap / FIRE
//   ctx       [items] or (reg) => items — context menu: { label, key?, disabled?, danger?, run() } | '-'
//   drag      payload or (reg) => payload — draggable (mouse: 4 px, touch: 8 px; keys: ctx → PICK UP)
//   dragLabel ghost text or (reg) => text (default: first tip line)
//   ghost     (L, x, y, payload) custom ghost drawing
//   drop      { accept(payload) → { ok, label } | boolean, onDrop(payload) → action? }
//   cursor    'hand' | 'arrow' | 'grab' (default: hand when clickable / draggable)
//   scroll    scroll container id this region lives in (PG UP / PG DN, touch pan)
//   key       (ev, reg) => truthy when the region consumed an arrow / page / home / end event
//   text      { onChar(ch), onPaste(s), onBack() } — text box (char / paste / Backspace)
//   onPress / onMove / onRelease  (x, y, reg) — pointer capture (sliders)
//   thumb     scroll id — this region is that container's scroll-bar thumb (drag to scroll)
//   ref, index  free data handed back in reg (shared callbacks for table rows)
//   autofocus true — the default focus when nothing is focused yet (else the first focusable
//             region outside the 'nav' group)

import {
  focusRing, tooltip, tooltipSize, toast, toastH, TOAST_EDGE, menu, menuSize, modalPanel, button, buttonW,
  checker, ghostRect, dashed, T, tw, lineS, fit, strokeRect,
} from './kit.js';
import { UI } from './palette.js';
import { ICON } from './icons.js';

const C = UI;
export const TIP_DELAY = 24;          // ticks of mouse stillness (0.4 s at 60/s)
export const TOAST_LIFE = 240;        // 4 s
export const TOAST_MAX = 3;
export const DRAG_PX = { mouse: 4, touch: 8 };
export const WHEEL_PX_PER_STEP = 32;  // ~3 rows per Chrome notch (100 px), 1–2 per Firefox line ×3
const TOAST_ICON = { info: ICON.info, offer: ICON.mail, done: ICON.ok, bad: ICON.warn };
const KBD = (d) => d === 'key' || d === 'pad';
const NAV_DIRS = { up: 1, down: 1, left: 1, right: 1 };

function normAccept(r) {
  if (r == null || r === false) return { ok: false, label: null };
  if (r === true) return { ok: true, label: null };
  return { ok: !!r.ok, label: r.label ?? null };
}
const inside = (r, x, y) => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1;

export function createUI({ pal = UI, mode = 'full' } = {}) {
  let L = null, tick = 0, frameNo = 0, devFrame = null, devEv = null, hintsOpt = null;
  // region lists: cur = being declared this frame, prev = committed (events resolve against it)
  let cur = [], prev = [], nCur = 0, nPrev = 0;
  const byId = new Map();
  const groups = [];
  const statePool = []; let nState = 0;
  let scrCur = [], scrPrev = [], nScrCur = 0, nScrPrev = 0;
  const scrolls = new Map();
  const lastInGroup = new Map();
  let hoverId = null, focusId = null, pendingFocus = null, pressId = null;
  const ptr = { x: -1, y: -1, in: false, down: false, x0: 0, y0: 0, kind: 'mouse' };
  let stillSince = 0, tipInfo = null, tipTouch = null, tipShown = null;
  let menuSt = null;
  const toasts = [];
  const modals = [];
  let drag = null;
  let suppressTap = false;
  let dirty = true;

  const device = () => devFrame || devEv || 'mouse';
  const kbd = () => KBD(device());

  // ---------------------------------------------------------------- regions
  function getState() {
    let s = statePool[nState];
    if (!s) s = statePool[nState] = { hover: false, focus: false, pressed: false, dragging: false, drop: null, dropHover: false, dropLabel: null };
    nState++;
    return s;
  }
  const NO_OPTS = {};
  function region(id, x0, y0, x1, y1, opts = NO_OPTS) {
    let r = cur[nCur];
    if (!r) r = cur[nCur] = {};
    nCur++;
    r.id = id; r.x0 = x0; r.y0 = y0; r.x1 = x1; r.y1 = y1;
    r.group = opts.group || 'main'; r.tip = opts.tip || null; r.help = opts.help || null;
    r.fire = opts.fire || null; r.ctx = opts.ctx || null; r.drag = opts.drag ?? null; r.drop = opts.drop || null;
    r.dragLabel = opts.dragLabel || null; r.ghost = opts.ghost || null; r.cursor = opts.cursor || null;
    r.scroll = opts.scroll ?? null; r.key = opts.key || null; r.text = opts.text || null; r.ring = opts.ring || 'box';
    r.onPress = opts.onPress || null; r.onMove = opts.onMove || null; r.onRelease = opts.onRelease || null;
    r.thumb = opts.thumb ?? null; r.ref = opts.ref; r.index = opts.index; r.autofocus = !!opts.autofocus;
    r.focus = opts.focus ?? !!(r.fire || r.text || r.key || r.onPress || r.drag != null);
    r.dropOk = false; r.dropLabel = null;
    const s = getState();
    const d = device();
    const blocked = modals.length > 0;
    s.hover = !blocked && hoverId === id && (d === 'mouse' || (!!drag && drag.mode === 'mouse'));
    s.focus = focusId === id;
    s.pressed = pressId === id && ptr.down;
    s.dragging = !!drag && (drag.mode === 'mouse' || drag.mode === 'carry') && drag.srcId === id;
    s.drop = null; s.dropHover = false; s.dropLabel = null;
    if (r.drop && drag && (drag.mode === 'mouse' || drag.mode === 'carry') && drag.srcId !== id) {
      const a = normAccept(r.drop.accept ? r.drop.accept(drag.payload) : true);
      r.dropOk = a.ok; r.dropLabel = a.label;
      s.drop = a.ok ? 'ok' : 'no'; s.dropLabel = a.label; s.dropHover = drag.overId === id;
    }
    return s;
  }

  function hit(x, y, list = prev, n = nPrev) {
    for (let i = n - 1; i >= 0; i--) { const r = list[i]; if (inside(r, x, y)) return r; }
    return null;
  }
  function hitDrop(x, y) {
    for (let i = nPrev - 1; i >= 0; i--) { const r = prev[i]; if (r.drop && r.id !== drag?.srcId && inside(r, x, y)) return r; }
    return null;
  }
  const reg = (id) => (id == null ? null : byId.get(id) || null);

  // ---------------------------------------------------------------- scroll containers
  function scroll(id, rect, contentH, rowH = 1, { horizontal = false } = {}) {
    let s = scrolls.get(id);
    if (!s) { s = { id, top: 0, acc: 0, max: 0, view: 0, content: 0, rowH: 1, horizontal: false, x0: 0, y0: 0, x1: 0, y1: 0, frac0: 0, frac1: 1, track0: 0, track1: 0, thumbLen: 0 }; scrolls.set(id, s); }
    if (Array.isArray(rect)) { s.x0 = rect[0]; s.y0 = rect[1]; s.x1 = rect[2]; s.y1 = rect[3]; } else { s.x0 = rect.x0; s.y0 = rect.y0; s.x1 = rect.x1; s.y1 = rect.y1; }
    s.horizontal = horizontal; s.rowH = Math.max(1, rowH | 0); s.content = Math.max(0, contentH | 0);
    s.view = horizontal ? s.x1 - s.x0 + 1 : s.y1 - s.y0 + 1;
    const over = s.content - s.view;
    s.max = over > 0 ? Math.ceil(over / s.rowH) * s.rowH : 0;
    clampScroll(s);
    scrCur[nScrCur++] = s;
    return s;
  }
  function clampScroll(s) {
    if (s.top > s.max) s.top = s.max;
    if (s.top < 0) s.top = 0;
    s.top = Math.round(s.top / s.rowH) * s.rowH;
    if (s.top > s.max) s.top -= s.rowH;
    if (s.top < 0) s.top = 0;
    s.frac0 = s.content ? s.top / s.content : 0;
    s.frac1 = s.content ? Math.min(1, (s.top + s.view) / s.content) : 1;
  }
  function scrollBy(id, px) {
    const s = typeof id === 'object' ? id : scrolls.get(id); if (!s) return false;
    const t = s.top; s.top += px; clampScroll(s);
    if (s.top !== t) dirty = true;
    return s.top !== t;
  }
  /** Bring content span a..b (px from the content top) into view. */
  function scrollTo(id, a, b = a) {
    const s = scrolls.get(id); if (!s) return false;
    const t = s.top;
    if (a < s.top) s.top = a;
    else if (b > s.top + s.view - 1) s.top = b - s.view + 1;
    if (s.top !== t) { s.top = Math.ceil(s.top / s.rowH) * s.rowH; clampScroll(s); dirty = true; }
    return s.top !== t;
  }
  function scrollAt(x, y) {
    for (let i = nScrPrev - 1; i >= 0; i--) { const s = scrPrev[i]; if (x >= s.x0 && x <= s.x1 && y >= s.y0 && y <= s.y1) return s; }
    return null;
  }
  const pageOf = (s) => Math.max(s.rowH, Math.floor((s.view - s.rowH) / s.rowH) * s.rowH);

  // ---------------------------------------------------------------- focus
  function setFocus(id) {
    if (focusId !== id) dirty = true;
    focusId = id; pendingFocus = null;
    const r = reg(id); if (r) lastInGroup.set(r.group, id);
  }
  function focusables(group) {
    const out = [];
    for (let i = 0; i < nPrev; i++) { const r = prev[i]; if (r.focus && (group == null || r.group === group)) out.push(r); }
    return out;
  }
  function defaultFocus() {
    let first = null;
    for (let i = 0; i < nPrev; i++) if (prev[i].focus && prev[i].autofocus) return prev[i];
    for (let i = 0; i < nPrev; i++) { const r = prev[i]; if (!r.focus) continue; if (!first) first = r; if (r.group !== 'nav') return r; }
    return first;
  }
  function spatial(from, dir, cands) {
    const fx = (from.x0 + from.x1) / 2, fy = (from.y0 + from.y1) / 2;
    let best = null, bs = Infinity;
    for (const r of cands) {
      if (r === from || r.id === from.id) continue;
      const cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2;
      let primary, perp;
      if (dir === 'down' || dir === 'up') {
        primary = dir === 'down' ? cy - fy : fy - cy;
        if (dir === 'down' ? r.y0 <= from.y0 : r.y1 >= from.y1) continue;
        perp = Math.max(0, r.x0 - from.x1, from.x0 - r.x1);
      } else {
        primary = dir === 'right' ? cx - fx : fx - cx;
        if (dir === 'right' ? r.x0 <= from.x0 : r.x1 >= from.x1) continue;
        perp = Math.max(0, r.y0 - from.y1, from.y0 - r.y1);
      }
      if (primary <= 0) continue;
      const sc = primary + perp * 3;
      if (sc < bs) { bs = sc; best = r; }
    }
    return best;
  }
  function navMove(dir) {
    const f = reg(focusId);
    if (!f) { const d = defaultFocus(); if (d) { setFocus(d.id); return true; } return false; }
    const t = spatial(f, dir, focusables(f.group)) || spatial(f, dir, focusables(null));
    if (!t) return false;
    setFocus(t.id);
    return true;
  }
  function groupList() {
    groups.length = 0;
    for (let i = 0; i < nPrev; i++) { const r = prev[i]; if (r.focus && !groups.includes(r.group)) groups.push(r.group); }
    return groups;
  }
  function tabMove(d) {
    const g = groupList(); if (!g.length) return false;
    const f = reg(focusId);
    let gi = f ? g.indexOf(f.group) : -1;
    gi = gi < 0 ? (d > 0 ? 0 : g.length - 1) : (gi + d + g.length) % g.length;
    const want = lastInGroup.get(g[gi]);
    const r = want && reg(want) && reg(want).focus && reg(want).group === g[gi] ? reg(want) : focusables(g[gi])[0];
    if (!r) return false;
    setFocus(r.id);
    return true;
  }

  // ---------------------------------------------------------------- overlays: menu, modal, toast
  function openMenu(items, x, y, srcId = null, byKeys = false) {
    if (!items || !items.length) return false;
    const [w, h] = menuSize(items);
    const W = L ? L.w : 640, H = L ? L.h : 360;
    const mx = Math.max(1, Math.min(x, W - w - 4)), my = Math.max(1, Math.min(y, H - h - 4));
    menuSt = { items, x: mx, y: my, w, h, hover: byKeys ? nextItem(items, -1, 1) : -1, srcId };
    tipInfo = tipTouch = null;
    dirty = true;
    return true;
  }
  function nextItem(items, from, d) {
    const n = items.length;
    for (let k = 1; k <= n; k++) { const i = (from + d * k + n * 2) % n; const it = items[i]; if (it !== '-' && !it.disabled) return i; }
    return -1;
  }
  function menuItemAt(x, y) {
    const m = menuSt; if (!m || x < m.x || x > m.x + m.w - 1 || y < m.y || y > m.y + m.h - 1) return -2;
    let yy = m.y + 2;
    for (let i = 0; i < m.items.length; i++) {
      const it = m.items[i];
      if (it === '-') { yy += 5; continue; }
      if (y >= yy && y <= yy + 10) return it.disabled ? -1 : i;
      yy += 11;
    }
    return -1;
  }
  function runItem(i) {
    const it = menuSt.items[i];
    menuSt = null; dirty = true;
    return it && it.run ? it.run() : undefined;
  }
  function ctxItems(r) {
    let items = typeof r.ctx === 'function' ? r.ctx(r) : r.ctx;
    if (r.drag != null && kbd()) {
      items = items && items.length ? items.concat(['-', { label: 'PICK UP', key: device() === 'pad' ? 'A' : 'ENTER', run: () => { startCarry(r); } }])
        : [{ label: 'PICK UP', key: device() === 'pad' ? 'A' : 'ENTER', run: () => { startCarry(r); } }];
    }
    return items;
  }

  function modal(spec) {
    const m = {
      title: spec.title ?? null, lines: spec.lines || [], danger: !!spec.danger, w: spec.w || 0,
      buttons: spec.buttons && spec.buttons.length ? spec.buttons : [{ label: 'OK', kind: 'primary' }],
      focus: 0, hover: -1, rects: [], help: spec.help || null,
    };
    m.focus = Math.max(0, Math.min(m.buttons.length - 1, spec.def ?? m.buttons.findIndex((b) => b.kind === 'primary')));
    if (m.focus < 0) m.focus = 0;
    menuSt = null; tipInfo = tipTouch = null; if (drag && drag.mode !== 'thumb') drag = null;
    modals.push(m); dirty = true;
    return { close: () => { const i = modals.indexOf(m); if (i >= 0) { modals.splice(i, 1); dirty = true; } }, get open() { return modals.includes(m); } };
  }
  function modalRun(m, i) {
    const b = m.buttons[i];
    const k = modals.indexOf(m); if (k >= 0) modals.splice(k, 1);
    dirty = true;
    return b && b.run ? b.run() : undefined;
  }
  function modalLayout(m) {
    const W = L.w, H = L.h;
    let w = m.w;
    if (!w) {
      let lw = m.title ? tw(m.title) + 14 : 0;
      for (const l of m.lines) lw = Math.max(lw, tw(lineS(l)) + 20);
      let bw = 0; for (const b of m.buttons) bw += buttonW(b.label) + 12;
      w = Math.max(180, lw, bw + 12);
    }
    w = Math.min(w, W - 8);
    const h = 30 + m.lines.length * 9 + 20;
    const x0 = (W - w) >> 1, y0 = (H - h) >> 1;
    m.x0 = x0; m.y0 = y0; m.x1 = x0 + w - 1; m.y1 = y0 + h - 1;
    let tot = -12; for (const b of m.buttons) tot += buttonW(b.label) + 12;
    let bx = ((m.x0 + m.x1) >> 1) - (tot >> 1);
    const by = m.y1 - 19;
    m.rects.length = 0;
    for (const b of m.buttons) { const bw = buttonW(b.label); m.rects.push([bx, by, bx + bw - 1, by + 12]); bx += bw + 12; }
  }
  function modalButtonAt(m, x, y) {
    for (let i = 0; i < m.rects.length; i++) { const q = m.rects[i]; if (x >= q[0] - 1 && x <= q[2] + 1 && y >= q[1] - 1 && y <= q[3] + 1) return i; }
    return -1;
  }

  function toastFn(spec) {
    const t = { kind: spec.kind || 'info', lines: spec.lines || [], go: spec.go || null, born: tick, life: spec.life || TOAST_LIFE, x0: 0, y0: 0, x1: -1, y1: -1 };
    toasts.unshift(t);
    if (toasts.length > TOAST_MAX) toasts.length = TOAST_MAX;
    dirty = true;
    return t;
  }
  function toastAt(x, y) {
    for (const t of toasts) if (x >= t.x0 && x <= t.x1 && y >= t.y0 && y <= t.y1) return t;
    return null;
  }
  function dropToast(t) { const i = toasts.indexOf(t); if (i >= 0) toasts.splice(i, 1); dirty = true; }

  // ---------------------------------------------------------------- drag & drop
  function startCarry(r) {
    const payload = typeof r.drag === 'function' ? r.drag(r) : r.drag;
    if (payload == null) return;
    drag = { mode: 'carry', srcId: r.id, payload, label: dragLabelOf(r), ghost: r.ghost, overId: null, x0: r.x0, y0: r.y0, scrollId: null, reg: null };
    // first target: the nearest accepting drop region (evaluated now against the committed regions)
    let best = null, bd = Infinity;
    for (let i = 0; i < nPrev; i++) {
      const q = prev[i]; if (!q.drop || q.id === r.id) continue;
      if (!normAccept(q.drop.accept ? q.drop.accept(payload) : true).ok) continue;
      const d = Math.abs((q.x0 + q.x1) / 2 - (r.x0 + r.x1) / 2) + Math.abs((q.y0 + q.y1) / 2 - (r.y0 + r.y1) / 2);
      if (d < bd) { bd = d; best = q; }
    }
    drag.overId = best ? best.id : null;
    dirty = true;
  }
  function dragLabelOf(r) {
    if (r.dragLabel) return typeof r.dragLabel === 'function' ? r.dragLabel(r) : r.dragLabel;
    const t = typeof r.tip === 'function' ? r.tip(r, ptr.x, ptr.y) : r.tip;
    return t && t.length ? lineS(t[0]) : 'MOVE';
  }
  function carryTargets() {
    const out = [];
    for (let i = 0; i < nPrev; i++) { const q = prev[i]; if (q.drop && q.id !== drag.srcId && q.dropOk) out.push(q); }
    return out;
  }
  function doDrop(target) {
    const d = drag; drag = null; dirty = true;
    if (!target || !target.drop) return undefined;
    const a = normAccept(target.drop.accept ? target.drop.accept(d.payload) : true);
    if (!a.ok) return undefined;
    return target.drop.onDrop ? target.drop.onDrop(d.payload) : undefined;
  }

  // ---------------------------------------------------------------- events
  const R = (used, action) => (action === undefined ? { used } : { used, action });

  function event(ev) {
    const t = ev.type;
    // the device of this event (until the next frame() brings the scene's lastDevice again):
    // pointer events by `kind`, pad events carry `pad` (input/index.js), the rest are keys
    const d0 = devEv;
    if (t === 'hover' || t === 'pdown' || t === 'pmove' || t === 'pup' || t === 'tap' || t === 'wheel' || (t === 'ctx' && ev.x != null && ev.kind !== 'key' && ev.kind !== 'pad')) {
      if (t !== 'wheel' && t !== 'ctx') devEv = ev.kind === 'touch' ? 'touch' : 'mouse';
      else if (t === 'ctx' && ev.kind) devEv = ev.kind === 'touch' ? 'touch' : 'mouse';
    } else if (t !== 'pcancel') {
      devEv = ev.pad != null || ev.kind === 'pad' || ev.src === 'pad' || ev.device === 'pad' ? 'pad' : 'key';
    }
    if (devEv !== d0 || (devFrame && devEv !== devFrame)) devFrame = null;
    if (ev.x != null && t !== 'ctx') { ptr.x = ev.x; ptr.y = ev.y; ptr.in = true; }
    const res = dispatch(ev, t);
    if (res.used) dirty = true;
    return res;
  }

  function dispatch(ev, t) {
    // ---- modal: blocks everything below
    if (modals.length) {
      const m = modals[modals.length - 1];
      if (t === 'left' || t === 'up' || t === 'tabPrev') { m.focus = (m.focus + m.buttons.length - 1) % m.buttons.length; return R(true); }
      if (t === 'right' || t === 'down' || t === 'tabNext') { m.focus = (m.focus + 1) % m.buttons.length; return R(true); }
      if (t === 'fire') return R(true, modalRun(m, m.focus));
      if (t === 'back') {
        const ci = m.buttons.findIndex((b) => b.cancel);
        if (ci >= 0) return R(true, modalRun(m, ci));
        const k = modals.indexOf(m); modals.splice(k, 1);
        return R(true, m.onCancel ? m.onCancel() : undefined);
      }
      if (t === 'hover' || t === 'pmove' || t === 'pdown') { m.hover = modalButtonAt(m, ev.x, ev.y); if (t === 'pdown') ptr.down = true; return R(true); }
      if (t === 'pup' || t === 'pcancel') { ptr.down = false; return R(true); }
      if (t === 'tap') { const i = modalButtonAt(m, ev.x, ev.y); return i >= 0 ? R(true, modalRun(m, i)) : R(true); }
      return R(true);
    }
    // ---- context menu
    if (menuSt) {
      const m = menuSt;
      if (t === 'up' || t === 'down') { m.hover = nextItem(m.items, m.hover, t === 'down' ? 1 : -1); return R(true); }
      if (t === 'fire') return m.hover >= 0 ? R(true, runItem(m.hover)) : R(true);
      if (t === 'back' || t === 'left' || t === 'tabNext' || t === 'tabPrev' || t === 'wheel') { menuSt = null; return R(true); }
      if (t === 'hover' || t === 'pmove') { const i = menuItemAt(ev.x, ev.y); m.hover = i >= 0 ? i : (i === -2 ? -1 : m.hover); return R(true); }
      if (t === 'pdown') { suppressTap = false; if (menuItemAt(ev.x, ev.y) === -2) { menuSt = null; suppressTap = true; } return R(true); }
      if (t === 'pup' || t === 'pcancel') return R(true);
      if (t === 'tap') {
        if (suppressTap) { suppressTap = false; return R(true); }
        const i = menuItemAt(ev.x, ev.y);
        if (i >= 0) return R(true, runItem(i));
        if (i === -2) menuSt = null;
        return R(true);
      }
      if (t === 'ctx') { menuSt = null; return dispatch(ev, t); }
      if (t === 'right') return R(true);
      return R(true);
    }
    // ---- keyboard / pad carry mode
    if (drag && drag.mode === 'carry') {
      if (NAV_DIRS[t]) {
        const cands = carryTargets();
        const from = reg(drag.overId) || reg(drag.srcId);
        const n = from ? spatial(from, t, cands) : cands[0];
        if (n) drag.overId = n.id;
        return R(true);
      }
      if (t === 'fire') return R(true, doDrop(reg(drag.overId)));
      if (t === 'back') { drag = null; return R(true); }
      if (t === 'pdown' || t === 'tap') drag = null;   // pointer use ends the carry, then acts normally
      else return R(true);
    }
    switch (t) {
      case 'hover': {
        if (ptr.down && drag) return onMove(ev);
        stillSince = tick; tipInfo = null; tipTouch = null;
        const r = hit(ev.x, ev.y); hoverId = r ? r.id : null;
        for (const q of toasts) q.hover = ev.x >= q.x0 && ev.x <= q.x1 && ev.y >= q.y0 && ev.y <= q.y1;
        return R(!!r || !!toastAt(ev.x, ev.y));
      }
      case 'pdown': {
        if ((ev.button ?? 0) !== 0) return R(false);
        suppressTap = false; tipInfo = null; tipTouch = null;
        ptr.down = true; ptr.x0 = ev.x; ptr.y0 = ev.y; ptr.kind = ev.kind === 'touch' ? 'touch' : 'mouse';
        if (toastAt(ev.x, ev.y)) return R(true);
        const r = hit(ev.x, ev.y);
        hoverId = r ? r.id : null; pressId = r ? r.id : null;
        if (r && r.focus) setFocus(r.id);
        if (r && r.thumb != null) {
          const s = scrolls.get(r.thumb);
          if (s) { drag = { mode: 'thumb', scrollId: s.id, top0: s.top, x0: ev.x, y0: ev.y }; return R(true); }
        }
        if (r && r.onPress) { drag = { mode: 'capture', srcId: r.id, reg: r, x0: ev.x, y0: ev.y }; return R(true, r.onPress(ev.x, ev.y, r)); }
        const s = scrollAt(ev.x, ev.y);
        if (r && r.drag != null) drag = { mode: 'pending', srcId: r.id, reg: r, x0: ev.x, y0: ev.y, scrollId: ptr.kind === 'touch' && s ? s.id : null };
        else if (ptr.kind === 'touch' && s) drag = { mode: 'pendingPan', scrollId: s.id, x0: ev.x, y0: ev.y };
        return R(!!r);
      }
      case 'pmove': return onMove(ev);
      case 'pup': {
        ptr.down = false;
        const d = drag; let action;
        if (d) {
          if (d.mode === 'mouse') { const target = hitDrop(ev.x, ev.y); drag = d; action = doDrop(target); suppressTap = true; }
          else if (d.mode === 'pan' || d.mode === 'thumb') { drag = null; suppressTap = true; }
          else if (d.mode === 'capture') { drag = null; const r = reg(d.srcId) || d.reg; if (r.onRelease) action = r.onRelease(ev.x, ev.y, r); suppressTap = true; }
          else drag = null;
        }
        pressId = null;
        const r = hit(ev.x, ev.y); hoverId = r ? r.id : null;
        return R(!!d || !!r, action);
      }
      case 'pcancel': ptr.down = false; pressId = null; drag = null; return R(true);
      case 'tap': {
        if (suppressTap) { suppressTap = false; return R(true); }
        const tt = toastAt(ev.x, ev.y);
        if (tt) {
          const onX = ev.x >= tt.x1 - 10 && ev.y <= tt.y0 + 10;
          dropToast(tt);
          return R(true, !onX && tt.go ? tt.go() : undefined);
        }
        const r = hit(ev.x, ev.y);
        if (!r) return R(false);
        if (r.focus) setFocus(r.id);
        if (r.fire) return R(true, r.fire(r));
        return R(!!(r.focus || r.tip || r.drag != null));
      }
      case 'wheel': {
        const x = ev.x ?? ptr.x, y = ev.y ?? ptr.y;
        const s = scrollAt(x, y); if (!s) return R(false);
        s.acc += ev.dy || 0;
        const steps = (s.acc / WHEEL_PX_PER_STEP) | 0;
        if (steps) { s.acc -= steps * WHEEL_PX_PER_STEP; scrollBy(s, steps * (s.rowH >= 8 ? s.rowH : 16)); }
        tipInfo = null; stillSince = tick;
        return R(true);
      }
      case 'ctx': {
        const byPtr = ev.x != null && ev.kind !== 'key' && ev.kind !== 'pad';
        const r = byPtr ? hit(ev.x, ev.y) : reg(focusId);
        if (!r) return R(false);
        if (byPtr && r.focus) setFocus(r.id);
        const items = r.ctx || r.drag != null ? ctxItems(r) : null;
        if (items && items.length) return R(openMenu(items, byPtr ? ev.x + 2 : r.x0 + 8, byPtr ? ev.y + 2 : r.y1 + 2, r.id, !byPtr));
        if (r.tip && (ev.kind === 'touch' || !byPtr)) { if (byPtr) tipTouch = r.id; else tipInfo = r.id; return R(true); }
        return R(false);
      }
      case 'up': case 'down': case 'left': case 'right': {
        tipInfo = null;
        const f = reg(focusId);
        if (f && f.key && f.key(ev, f)) return R(true);
        return R(navMove(t));
      }
      case 'pageUp': case 'pageDown': case 'home': case 'end': {
        const f = reg(focusId);
        if (f && f.key && f.key(ev, f)) return R(true);
        const s = (f && f.scroll != null && scrolls.get(f.scroll)) || scrollAt(ptr.x, ptr.y);
        if (!s) return R(false);
        if (t === 'home') s.top = 0; else if (t === 'end') s.top = s.max; else s.top += (t === 'pageDown' ? 1 : -1) * pageOf(s);
        clampScroll(s); return R(true);
      }
      case 'fire': {
        const f = reg(focusId);
        if (!f) { const d = defaultFocus(); if (d && kbd()) { setFocus(d.id); return R(true); } return R(false); }
        if (f.fire) return R(true, f.fire(f));
        if (f.drag != null) { startCarry(f); return R(true); }
        return R(false);
      }
      case 'back': {
        if (tipInfo || tipTouch) { tipInfo = tipTouch = null; return R(true); }
        const f = reg(focusId);
        if (f && f.text && ev.code === 'Backspace' && f.text.onBack) { f.text.onBack(); return R(true); }
        return R(false);
      }
      case 'tabNext': case 'tabPrev': tipInfo = null; return R(tabMove(t === 'tabNext' ? 1 : -1));
      case 'info': {
        if (tipInfo) { tipInfo = null; return R(true); }
        const r = device() === 'mouse' ? reg(hoverId) || reg(focusId) : reg(focusId);
        if (r && r.tip) { tipInfo = r.id; return R(true); }
        return R(false);
      }
      case 'char': case 'paste': {
        const f = reg(focusId);
        if (!f || !f.text) return R(false);
        if (t === 'char' && f.text.onChar) f.text.onChar(ev.ch);
        if (t === 'paste') { if (f.text.onPaste) f.text.onPaste(ev.text || ''); else if (f.text.onChar) for (const ch of ev.text || '') f.text.onChar(ch); }
        return R(true);
      }
      default: return R(false);
    }
  }

  function onMove(ev) {
    const d = drag;
    if (!d) { const r = hit(ev.x, ev.y); hoverId = r ? r.id : null; stillSince = tick; return R(!!r); }
    const dx = ev.x - d.x0, dy = ev.y - d.y0, dist = Math.max(Math.abs(dx), Math.abs(dy));
    if (d.mode === 'pending' || d.mode === 'pendingPan') {
      const thr = ptr.kind === 'touch' ? DRAG_PX.touch : DRAG_PX.mouse;
      if (dist <= thr) return R(true);
      if (d.scrollId != null && (d.mode === 'pendingPan' || Math.abs(dy) > Math.abs(dx))) {
        const s = scrolls.get(d.scrollId);
        drag = { mode: 'pan', scrollId: d.scrollId, top0: s ? s.top : 0, x0: d.x0, y0: d.y0 };
        pressId = null;
        return onMove(ev);
      }
      if (d.mode === 'pendingPan') { drag = null; return R(true); }
      const r = d.reg;
      const payload = typeof r.drag === 'function' ? r.drag(r) : r.drag;
      if (payload == null) { drag = null; return R(true); }
      drag = { mode: 'mouse', srcId: r.id, payload, label: dragLabelOf(r), ghost: r.ghost, overId: null, x0: d.x0, y0: d.y0 };
      pressId = null; tipInfo = tipTouch = null;
    }
    const dd = drag;
    if (dd.mode === 'mouse') { const tg = hitDrop(ev.x, ev.y); dd.overId = tg ? tg.id : null; hoverId = dd.overId; return R(true); }
    if (dd.mode === 'pan') { const s = scrolls.get(dd.scrollId); if (s) { s.top = dd.top0 - (s.horizontal ? dx : dy); clampScroll(s); } return R(true); }
    if (dd.mode === 'thumb') {
      const s = scrolls.get(dd.scrollId);
      if (s) { const span = Math.max(1, s.track1 - s.track0 - s.thumbLen); s.top = dd.top0 + (s.horizontal ? dx : dy) * s.max / span; clampScroll(s); }
      return R(true);
    }
    // U66: the region as drawn last (records are pooled: a screen that draws in another order after the press moved the wrong one)
    if (dd.mode === 'capture') { const r = reg(dd.srcId) || dd.reg; return R(true, r.onMove ? r.onMove(ev.x, ev.y, r) : undefined); }
    return R(true);
  }

  // ---------------------------------------------------------------- frame / end
  function frame(layer, t, opts = NO_OPTS) {
    L = layer; tick = t | 0; frameNo++;
    if (opts.device !== undefined) devFrame = opts.device;
    hintsOpt = opts.hints || null;
    if (opts.mode) api.mode = opts.mode;
    nCur = 0; nState = 0; nScrCur = 0;
    for (let i = toasts.length - 1; i >= 0; i--) if (tick - toasts[i].born >= toasts[i].life) toasts.splice(i, 1);
    api.content = null;
    dirty = false;
  }

  function end() {
    const d = device();
    // ---- drop targets while dragging
    if (drag && (drag.mode === 'mouse' || drag.mode === 'carry')) {
      for (let i = 0; i < nCur; i++) {
        const r = cur[i]; if (!r.drop || r.id === drag.srcId) continue;
        const over = drag.overId === r.id;
        if (r.dropOk) { dashed(L, r.x0, r.y0, r.x1, r.y1, C.Y, 2); if (over) dashed(L, r.x0 + 2, r.y0 + 2, r.x1 - 2, r.y1 - 2, C.Y, 2); }
        else dashed(L, r.x0, r.y0, r.x1, r.y1, C.R, 2);
      }
    }
    // ---- focus ring (key / pad only)
    if (KBD(d) && !menuSt && !modals.length && focusId != null && !(drag && drag.mode === 'carry')) {
      const f = lastIn(cur, nCur, focusId);
      if (f && f.ring !== 'none') focusRing(L, f.x0, f.y0, f.x1, f.y1, { arrow: f.ring === 'arrow', out: f.ring === 'row' ? 1 : 2, phase: tick >> 3 });
    }
    // ---- toasts (top right, under the top bar; newest on top)
    const ct = api.content;
    let ty = (ct ? ct.y0 : 0) + 3;
    const tx1 = (ct ? ct.x1 : L.w - 1) - 3;
    for (const q of toasts) {
      let w = 0; for (const l of q.lines) w = Math.max(w, tw(lineS(l)));
      w = Math.max(150, Math.min(w + 36, L.w - 8));
      const h = toastH(q.lines.length);
      q.x0 = tx1 - w + 1; q.y0 = ty; q.x1 = tx1; q.y1 = ty + h - 1;
      const left = 1 - (tick - q.born) / q.life;
      toast(L, q.x0, q.y0, w, q.lines, { edge: TOAST_EDGE[q.kind] ?? C.CY, icon: TOAST_ICON[q.kind], timer: left, hover: !!q.hover && d === 'mouse', closeHover: false });
      ty += h + 4;
    }
    // ---- tooltip
    tipShown = null;
    let tipLines = null, tipReg = null, atPtr = false;
    if (drag && (drag.mode === 'mouse' || drag.mode === 'carry')) {
      const o = lastIn(cur, nCur, drag.overId);
      if (o && o.dropLabel) { tipReg = o; tipLines = [o.dropOk ? o.dropLabel : { s: o.dropLabel, ink: C.R }]; atPtr = drag.mode === 'mouse'; }
    } else if (!menuSt && !modals.length) {
      const id = tipInfo ?? tipTouch ?? (d === 'mouse' && !ptr.down && hoverId != null && tick - stillSince >= TIP_DELAY ? hoverId : null);
      const r = id != null ? lastIn(cur, nCur, id) : null;
      if (r && r.tip) {
        const lines = typeof r.tip === 'function' ? r.tip(r, ptr.x, ptr.y) : r.tip;
        if (lines && lines.length) { tipReg = r; tipLines = lines; atPtr = id === hoverId && !tipInfo && !tipTouch ? true : tipTouch != null; }
      }
    }
    if (tipLines) {
      const [w, h] = tooltipSize(tipLines);
      let ax, top, bot;
      if (atPtr) { ax = ptr.x; top = ptr.y - 2; bot = ptr.y + 15; }
      else { ax = (tipReg.x0 + tipReg.x1) >> 1; top = tipReg.y0; bot = tipReg.y1; }
      let x = ax - 8, y = bot + 6, tail = 'up';
      if (y + h + 2 > L.h) { y = top - h - 6; tail = 'down'; }
      x = Math.max(2, Math.min(x, L.w - w - 3));
      tooltip(L, x, y, tipLines, { tail, tx: ax });
      tipShown = tipReg.id;
    }
    // ---- context menu
    if (menuSt) menu(L, menuSt.x, menuSt.y, menuSt.items, { hover: menuSt.hover });
    // ---- drag ghost
    if (drag && (drag.mode === 'mouse' || drag.mode === 'carry')) {
      let gx, gy;
      if (drag.mode === 'mouse') { gx = ptr.x + 8; gy = ptr.y + 4; }
      else { const o = lastIn(cur, nCur, drag.overId) || lastIn(cur, nCur, drag.srcId); gx = o ? o.x1 + 4 : 8; gy = o ? o.y0 : 8; }   // carry: beside the target
      if (drag.ghost) drag.ghost(L, gx, gy, drag.payload);
      else {
        const s = fit(drag.label || 'MOVE', 200), w = tw(s) + 8;
        gx = Math.max(0, Math.min(gx, L.w - w - 2)); gy = Math.max(0, Math.min(gy, L.h - 14));
        ghostRect(L, gx, gy, gx + w, gy + 12, C.P);
        strokeRect(L, gx, gy, gx + w, gy + 12, C.Y);
        T(L, s, gx + 4, gy + 3, C.W);
      }
    }
    // ---- modal (dithered backdrop over everything)
    if (modals.length) {
      const m = modals[modals.length - 1];
      // the full layout's bottom bar stays readable (it shows the modal's keys)
      checker(L, 0, 0, L.w - 1, api.content && api.mode !== 'compact' ? api.content.y1 + 1 : L.h - 1, C.K);
      modalLayout(m);
      modalPanel(L, m.x0, m.y0, m.x1, m.y1, { title: m.title, lines: m.lines, danger: m.danger });
      for (let i = 0; i < m.buttons.length; i++) {
        const b = m.buttons[i], q = m.rects[i];
        const hov = i === m.hover && d === 'mouse';
        const st = b.kind === 'primary' ? (hov ? 'primaryHover' : 'primary') : b.kind === 'danger' ? (hov ? 'dangerHover' : 'danger') : hov ? 'hover' : 'normal';
        button(L, q[0], q[1], b.label, st);
        if (i === m.focus && KBD(d)) focusRing(L, q[0], q[1], q[2], q[3], { phase: tick >> 3 });
      }
    }
    // ---- commit
    const tmp = prev; prev = cur; cur = tmp; nPrev = nCur; nCur = 0;
    const ts = scrPrev; scrPrev = scrCur; scrCur = ts; nScrPrev = nScrCur; nScrCur = 0;
    byId.clear();
    for (let i = 0; i < nPrev; i++) byId.set(prev[i].id, prev[i]);
    if (pendingFocus != null && byId.has(pendingFocus)) setFocus(pendingFocus);
    if (focusId != null && byId.has(focusId)) lastInGroup.set(byId.get(focusId).group, focusId);
    if (ptr.in && device() === 'mouse' && !(drag && drag.mode === 'mouse')) { const r = hit(ptr.x, ptr.y); const nid = r ? r.id : null; if (nid !== hoverId) { hoverId = nid; stillSince = tick; } }
    L.used = true;
  }
  function lastIn(list, n, id) {
    if (id == null) return null;
    for (let i = n - 1; i >= 0; i--) if (list[i].id === id) return list[i];
    return null;
  }

  // ---------------------------------------------------------------- derived
  function helpLine() {
    if (modals.length) return modals[modals.length - 1].help || (device() === 'pad' ? 'A: CONFIRM - B: CANCEL' : 'ENTER: CONFIRM - ESC: CANCEL');
    if (menuSt) return 'CHOOSE AN ACTION - ESC CLOSES';
    if (drag && drag.mode === 'carry') return 'ARROWS: CHOOSE A TARGET - FIRE: DROP - ESC: CANCEL';
    if (drag && drag.mode === 'mouse') { const o = reg(drag.overId); return o && o.dropLabel ? o.dropLabel : 'DROP ON A HIGHLIGHTED TARGET'; }
    const r = (device() === 'mouse' && reg(hoverId)) || reg(focusId);
    if (!r) return '';
    if (r.help) return typeof r.help === 'function' ? r.help(r) || '' : r.help;
    const lines = typeof r.tip === 'function' ? r.tip(r, ptr.x, ptr.y) : r.tip;
    return lines && lines.length ? lineS(lines[0]) : '';
  }
  function cursorKind() {
    if (drag && (drag.mode === 'mouse' || drag.mode === 'thumb' || drag.mode === 'pan' || drag.mode === 'capture')) return 'grab';
    if (modals.length) { const m = modals[modals.length - 1]; return m.hover >= 0 ? 'hand' : 'arrow'; }
    if (menuSt) return menuItemAt(ptr.x, ptr.y) >= 0 ? 'hand' : 'arrow';
    if (ptr.in && toastAt(ptr.x, ptr.y)) return 'hand';
    const r = reg(hoverId);
    if (!r) return 'arrow';
    if (r.cursor) return r.cursor;
    return r.fire || r.drag != null || r.thumb != null || r.onPress || r.text ? 'hand' : 'arrow';
  }

  const api = {
    pal, mode, content: null,
    frame, end, region, event, scroll, scrollBy, scrollTo,
    toast: toastFn,
    modal,
    /** Open a menu (dropdown) programmatically at x, y: items as for ctx. */
    popup(items, x, y, { byKeys = KBD(device()) } = {}) { return openMenu(items, x, y, null, byKeys); },
    /** Move the keyboard focus (also to a region declared next frame). */
    focus(id) { if (byId.has(id)) setFocus(id); else { focusId = id; pendingFocus = id; dirty = true; } },
    /** Close menu, tooltip and drag (not the modal). */
    closeOverlays() { menuSt = null; tipInfo = tipTouch = null; if (drag) drag = null; dirty = true; },
    /** Start keyboard carry of a draggable region (same as its PICK UP menu item). */
    pickUp(id) { const r = reg(id); if (r && r.drag != null) startCarry(r); },
    hit(x, y) { const r = hit(x, y); return r ? r.id : null; },
    /** The scroll state of a container declared with ui.scroll (this frame or the last). */
    scrollState(id) { return scrolls.get(id) || null; },
    rect(id) { return reg(id); },
    get layer() { return L; },
    get tick() { return tick; },
    get device() { return device(); },
    get hints() { return hintsOpt; },
    get focusId() { return focusId; },
    get hoverId() { return hoverId; },
    get focusVisible() { return KBD(device()); },
    get help() { return helpLine(); },
    get cursor() { return cursorKind(); },
    get dirty() { return dirty; },
    set dirty(v) { dirty = !!v; },
    /** True while something time-based is on screen (toast timers, pending tooltip, focus ants, carry, caret). */
    get anim() {
      if (toasts.length || (drag && drag.mode === 'carry')) return true;
      if (KBD(device()) && focusId != null) return true;
      const r = reg(hoverId);
      return !!(r && r.tip && device() === 'mouse' && tipShown == null);
    },
    get textFocus() { const r = reg(focusId); return !!(r && r.text); },
    get tipShown() { return tipShown; },
    get menuOpen() { return !!menuSt; },
    get menuHover() { return menuSt ? menuSt.hover : -1; },
    get modalOpen() { return modals.length > 0; },
    get toasts() { return toasts; },
    get dragMode() { return drag ? drag.mode : null; },
    get dragOver() { return drag ? drag.overId ?? null : null; },
  };
  return api;
}

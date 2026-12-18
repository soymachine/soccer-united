// widgets.js — U21 widgets built on the runtime (regions, focus, drag) + kit (pixels). UI-U21.md §4.
//
// Every widget draws itself and declares its regions on `ui` (runtime.js). Callbacks run on
// events (click / tap / FIRE / drop), never while drawing. Ids are strings; sub-regions get
// `<id>:<part>` ids (table rows `<id>:r:<rowKey>`, header cells `<id>:h:<colKey>`, chips
// `<id>:<i>` / `<id>:add`, card strip cards `<id>:c:<key>` and their × `<id>:x:<key>`, scroll
// parts `<scrollId>:up|down|track|thumb`).

import { UI } from './palette.js';
import {
  T, TR, TC, tw, fit, fillRect, strokeRect, pane, button as kButton, buttonW, chip, chipW, th, tab as kTab,
  vscrollBar, hscrollBar, bidBar, card as kCard, CARD_SIZE, dashed, NS, triangleH,
} from './kit.js';

const C = UI;
const rectOf = (r) => (Array.isArray(r) ? r : [r.x0, r.y0, r.x1, r.y1]);

// ---------------------------------------------------------------- button
/**
 * button(ui, id, x, y, label, { w, kind: 'normal'|'primary'|'danger', disabled, icon, tip, help,
 *   fire, ctx, ring = 'arrow', group }) → width. h 13.
 */
export function button(ui, id, x, y, label, o = {}) {
  const w = o.w || buttonW(label, !!o.icon);
  const off = !!o.disabled;
  const st = ui.region(id, x - 1, y - 1, x + w, y + 13, {
    fire: off ? null : o.fire || null, focus: off ? false : undefined, tip: o.tip || null, help: o.help || null,
    ctx: o.ctx || null, ring: o.ring || 'arrow', group: o.group,
  });
  const kind = o.kind || 'normal';
  let state = kind;
  if (off) state = 'disabled';
  else if (st.pressed) state = 'pressed';
  else if (st.hover) state = kind === 'primary' ? 'primaryHover' : kind === 'danger' ? 'dangerHover' : 'hover';
  kButton(ui.layer, x, y, label, state, { w, icon: o.icon || null });
  return w;
}

/** Underlined cyan text link (e.g. "COMPARE WITH ... ▶"). Returns the width. */
export function link(ui, id, x, y, label, o = {}) {
  const w = tw(label);
  const st = ui.region(id, x - 1, y - 1, x + w, y + 9, { fire: o.fire || null, tip: o.tip || null, help: o.help || null, ring: 'box', group: o.group });
  const ink = st.hover ? C.W : o.ink ?? C.CY;
  T(ui.layer, label, x, y, ink);
  fillRect(ui.layer, x, y + 8, x + w - 1, y + 8, ink);
  return w;
}

// ---------------------------------------------------------------- chips
/**
 * chips(ui, id, x, y, chips: [{ label, tip? }], { onRemove(chip, i), onAdd(x, y), addLabel = '+ ADD', gap = 4, group })
 * Active chips (cyan, ×: click removes), then the dashed add chip. Returns the total width.
 */
export function chips(ui, id, x, y, list, o = {}) {
  const L = ui.layer, gap = o.gap ?? 4;
  let cx = x;
  for (let i = 0; i < list.length; i++) {
    const c = list[i], w = chipW(c.label, 'on');
    const st = ui.region(id + ':' + i, cx, y, cx + w - 1, y + 11, {
      fire: o.onRemove ? () => o.onRemove(c, i) : null, tip: c.tip || ['REMOVE FILTER ' + c.label], group: o.group, ring: 'box',
    });
    chip(L, cx, y, c.label, st.hover ? 'hover' : 'on');
    cx += w + gap;
  }
  if (o.onAdd) {
    const lab = o.addLabel || '+ ADD', w = chipW(lab, 'add'), ax = cx;
    const st = ui.region(id + ':add', cx, y, cx + w - 1, y + 10, { fire: () => o.onAdd(ax, y + 13), tip: o.addTip || ['ADD A FILTER'], group: o.group, ring: 'box' });
    chip(L, cx, y, lab, st.hover ? 'addHover' : 'add');
    cx += w + gap;
  }
  return cx - x - gap;
}

// ---------------------------------------------------------------- tabs
/** tabs(ui, id, x, y, labels, active, onPick(i), { h = 12, group, tips }) → total width. */
export function tabs(ui, id, x, y, labels, active, onPick, o = {}) {
  const h = o.h || 12;
  let tx = x;
  for (let i = 0; i < labels.length; i++) {
    const lab = typeof labels[i] === 'string' ? labels[i] : labels[i].label;
    const w = tw(lab) + 10;
    const st = ui.region(id + ':' + i, tx, y, tx + w, y + h, { fire: onPick ? () => onPick(i) : null, group: o.group, tip: o.tips ? o.tips[i] : null, ring: 'box' });
    tx += kTab(ui.layer, tx, y, lab, { on: i === active, hover: st.hover && i !== active, h }) + 1;
  }
  return tx - x;
}

// ---------------------------------------------------------------- scroll bars
/** Vertical scroll bar (w 7) for scroll container sid (declared with ui.scroll first). */
export function vscroll(ui, sid, x, y0, y1) {
  const s = ui.scrollState(sid); if (!s) return;
  const thumbId = sid + ':thumb';
  const hov = ui.hoverId === thumbId || ui.dragMode === 'thumb';
  const [a, b] = vscrollBar(ui.layer, x, y0, y1, s.frac0, s.frac1, { hover: hov && ui.device === 'mouse' });
  s.track0 = y0 + 8; s.track1 = y1 - 8; s.thumbLen = b - a + 1;
  const step = s.rowH >= 8 ? s.rowH : 16;
  const NF = false;
  ui.region(sid + ':up', x, y0, x + 6, y0 + 6, { focus: NF, fire: () => { ui.scrollBy(sid, -step); } });
  ui.region(sid + ':down', x, y1 - 6, x + 6, y1, { focus: NF, fire: () => { ui.scrollBy(sid, step); } });
  ui.region(sid + ':track', x, y0 + 7, x + 6, y1 - 7, { focus: NF, onPress: (px, py) => { ui.scrollBy(sid, (py < a ? -1 : 1) * Math.max(s.rowH, s.view - s.rowH)); } });
  ui.region(thumbId, x, a, x + 6, b, { focus: NF, thumb: sid, cursor: 'hand' });
}
/** Horizontal scroll strip (h 5) for a horizontal scroll container. */
export function hscroll(ui, sid, x0, x1, y) {
  const s = ui.scrollState(sid); if (!s) return;
  const thumbId = sid + ':thumb';
  const [a, b] = hscrollBar(ui.layer, x0, x1, y, s.frac0, s.frac1, { hover: ui.hoverId === thumbId && ui.device === 'mouse' });
  s.track0 = x0 + 1; s.track1 = x1 - 1; s.thumbLen = b - a + 1;
  ui.region(sid + ':track', x0, y, x1, y + 4, { focus: false, onPress: (px) => { ui.scrollBy(sid, (px < a ? -1 : 1) * Math.max(s.rowH, s.view - s.rowH)); } });
  ui.region(thumbId, a, y, b, y + 4, { focus: false, thumb: sid, cursor: 'hand' });
}

// ---------------------------------------------------------------- table
/** Stable sort helper for table rows (the table itself never reorders). Returns a new array. */
export function sortRows(rows, columns, sort) {
  if (!sort || !sort.key) return rows.slice();
  const col = columns.find((c) => c.key === sort.key);
  const val = col && col.value ? col.value : (r) => r[sort.key];
  const dir = sort.dir < 0 ? -1 : 1;
  return rows.map((r, i) => [r, i]).sort((A, B) => {
    const a = val(A[0]), b = val(B[0]);
    const c = typeof a === 'number' && typeof b === 'number' ? a - b : String(a ?? '').localeCompare(String(b ?? ''));
    return c ? c * dir : A[1] - B[1];
  }).map((p) => p[0]);
}

/**
 * table(ui, id, rect, spec) — framed list with a sortable header, zebra rows, hover, selection,
 * focus (red-free ants ring on the row), scroll bar, wheel, PG UP/DN, row context menu, drag, tips.
 * spec = {
 *   columns: [{ key, label, w, align: 'l'|'r', sort?: true|'asc'|'desc', fmt?(row, i) → string,
 *               ink?: idx | (row, i) → idx, tip?(row, i) → lines|null, headTip? }],
 *   rows, sort: { key, dir: 1|-1 }, onSort(key, dir), selected (row index), onSelect(row, i), onFire(row, i),
 *   rowKey(row, i), rowCtx(row, i) → items, rowDrag(row, i) → payload, rowDragLabel(row, i),
 *   rowTip(row, i) → lines, rowHelp(row, i) → line, rowOff(row, i) (grey row), zebra = true, rowH = 9,
 *   empty = 'NO RESULTS', group = id, frame = true, selectOnFocus = true }
 * Click a row = select (again = onFire); FIRE = onFire on the focused row; header click = sort
 * (again = reverse). Returns { scroll, first, count, x1 } (x1 = the rows' right edge).
 */
export function table(ui, id, rect, spec) {
  const L = ui.layer;
  const [x0, y0, x1, y1] = rectOf(rect);
  const rows = spec.rows || [], cols = spec.columns, rowH = spec.rowH || 9, group = spec.group || id;
  const sort = spec.sort || null;
  if (spec.frame !== false) pane(L, x0, y0, x1, y1, {});
  fillRect(L, x0 + 1, y0 + 1, x1 - 1, y0 + 11, C.HI);
  const by0 = y0 + 13, by1 = y1 - 2;
  const vis = Math.max(1, ((by1 - by0 - 1) / rowH) | 0);
  const sid = id + ':scroll';
  const need = rows.length > vis;
  const rx1 = need ? x1 - 9 : x1 - 1;
  const s = ui.scroll(sid, [x0 + 1, by0 + 1, rx1, by0 + vis * rowH], rows.length * rowH, rowH);
  const first = (s.top / rowH) | 0;
  const keyOf = (r, i) => (spec.rowKey ? spec.rowKey(r, i) : i);
  const rid = (i) => id + ':r:' + keyOf(rows[i], i);
  // column x positions
  const cx = [];
  let xx = x0 + 6;
  for (const c of cols) { cx.push(xx); xx += c.w; }
  // ---- shared row callbacks (one set per table per frame)
  const fire = (r) => {
    const i = r.index;
    if (spec.selected !== i && spec.onSelect) return spec.onSelect(r.ref, i);
    return spec.onFire ? spec.onFire(r.ref, i) : undefined;
  };
  const moveTo = (ni) => {
    ni = Math.max(0, Math.min(rows.length - 1, ni));
    ui.focus(rid(ni));
    ui.scrollTo(sid, ni * rowH, ni * rowH + rowH - 1);
    if (spec.selectOnFocus !== false && spec.onSelect && spec.selected !== ni) spec.onSelect(rows[ni], ni);
    return true;
  };
  const key = (ev, r) => {
    const i = r.index, t = ev.type;
    if (t === 'up') return i > 0 ? moveTo(i - 1) : false;
    if (t === 'down') return i < rows.length - 1 ? moveTo(i + 1) : false;
    if (t === 'pageUp') return moveTo(i - (vis - 1));
    if (t === 'pageDown') return moveTo(i + (vis - 1));
    if (t === 'home') return moveTo(0);
    if (t === 'end') return moveTo(rows.length - 1);
    return false;
  };
  const tip = (r, px) => {
    for (let k = 0; k < cols.length; k++) {
      const c = cols[k];
      if (c.tip && px >= cx[k] && px < cx[k] + c.w) { const t = c.tip(r.ref, r.index); if (t) return t; }
    }
    return spec.rowTip ? spec.rowTip(r.ref, r.index) : null;
  };
  const hasTip = !!spec.rowTip || cols.some((c) => c.tip);
  const ctx = spec.rowCtx ? (r) => spec.rowCtx(r.ref, r.index) : null;
  const drag = spec.rowDrag ? (r) => spec.rowDrag(r.ref, r.index) : undefined;
  const dragLabel = spec.rowDragLabel ? (r) => spec.rowDragLabel(r.ref, r.index) : null;
  const help = spec.rowHelp ? (r) => spec.rowHelp(r.ref, r.index) : null;
  // ---- rows
  for (let k = 0; k < vis; k++) {
    const i = first + k; if (i >= rows.length) break;
    const row = rows[i], y = by0 + 2 + k * rowH;
    const st = ui.region(rid(i), x0 + 1, y - 1, rx1, y + rowH - 2, {
      group, ring: 'row', scroll: sid, fire, key, tip: hasTip ? tip : null, ctx, drag, dragLabel, help, ref: row, index: i,
    });
    if (st.dragging) {
      fillRect(L, x0 + 1, y - 1, rx1, y + rowH - 2, C.LO); dashed(L, x0 + 2, y - 1, rx1 - 1, y + rowH - 2, C.Y, 2);
      T(L, fit(String(cols[0].fmt ? cols[0].fmt(row, i) : row[cols[0].key] ?? ''), rx1 - x0 - 10), x0 + 6, y, C.HI, NS);
      continue;
    }
    if (st.hover) fillRect(L, x0 + 1, y - 1, rx1, y + rowH - 2, C.HI);
    else if (spec.zebra !== false && i % 2) fillRect(L, x0 + 1, y - 1, rx1, y + rowH - 2, C.LO);
    const off = spec.rowOff ? spec.rowOff(row, i) : false;
    for (let c = 0; c < cols.length; c++) {
      const col = cols[c];
      const v = col.fmt ? col.fmt(row, i) : row[col.key];
      if (v == null || v === '') continue;
      const str = fit(String(v), col.w - 5);
      let ink = typeof col.ink === 'function' ? col.ink(row, i) : col.ink ?? C.W;
      if (off) ink = C.GR;
      if (col.align === 'r') TR(L, str, cx[c] + col.w - 5, y, ink); else T(L, str, cx[c], y, ink);
    }
    if (spec.selected === i) strokeRect(L, x0 + 1, y - 2, rx1, y + rowH - 1, C.W);
  }
  if (!rows.length) TC(L, spec.empty || 'NO RESULTS', (x0 + x1) >> 1, by0 + 12, C.GR);
  // ---- header (declared after the rows: rows are the default focus)
  for (let c = 0; c < cols.length; c++) {
    const col = cols[c];
    const sorted = sort && sort.key === col.key ? (sort.dir < 0 ? -1 : 1) : 0;
    let st = null;
    if (col.sort && spec.onSort) {
      const first = col.sort === 'desc' || (col.sort === true && col.align === 'r') ? -1 : 1;
      const dir = sorted ? -sorted : first;
      st = ui.region(id + ':h:' + col.key, cx[c] - 2, y0 + 1, cx[c] + col.w - 3, y0 + 11, {
        group, ring: 'box', fire: () => spec.onSort(col.key, dir),
        tip: col.headTip || ['SORT BY ' + (col.label || col.key)], help: 'CLICK: SORT - AGAIN: REVERSE',
      });
    }
    if (!col.label) continue;
    if (col.align === 'r') th(L, col.label, cx[c] + col.w - 5, y0 + 3, { right: true, sorted, hover: !!(st && st.hover) });
    else th(L, col.label, cx[c], y0 + 3, { sorted, hover: !!(st && st.hover) });
  }
  if (need) vscroll(ui, sid, x1 - 8, by0, y1 - 2);
  return { scroll: s, first, count: Math.min(vis, rows.length - first), x1: rx1 };
}

// ---------------------------------------------------------------- slider (bid bar)
/**
 * slider(ui, id, rect, { value, min, max, step, zones: [{ to, ink, label }], onChange(v), labels = true, tip, help })
 * The tricolour bid bar of the market card: track (h 7) + knob (7×13), zone labels under it.
 * Mouse: press / drag on the bar sets the value; keys: ◀ ▶ = ± step. rect = [x0, y0, x1] or {x0, y0, x1}.
 */
export function slider(ui, id, rect, o) {
  const L = ui.layer;
  const x0 = Array.isArray(rect) ? rect[0] : rect.x0, y0 = Array.isArray(rect) ? rect[1] : rect.y0, x1 = Array.isArray(rect) ? rect[2] : rect.x1;
  const { min, max } = o, step = o.step || (max - min) / 20;
  const px = (v) => Math.round(x0 + (x1 - x0) * (Math.max(min, Math.min(max, v)) - min) / ((max - min) || 1));
  const val = (x) => { const v = min + (Math.max(x0, Math.min(x1, x)) - x0) * (max - min) / ((x1 - x0) || 1); return Math.max(min, Math.min(max, Math.round((v - min) / step) * step + min)); };
  const set = (v) => (o.onChange && v !== o.value ? o.onChange(v) : undefined);
  const st = ui.region(id, x0 - 4, y0, x1 + 4, y0 + 12, {
    onPress: (x) => set(val(x)), onMove: (x) => set(val(x)), tip: o.tip || null, help: o.help || '◀ ▶ OR DRAG: CHANGE THE VALUE', ring: 'box', group: o.group,
    key: (ev) => {
      if (ev.type === 'left') { set(Math.max(min, o.value - step)); return true; }
      if (ev.type === 'right') { set(Math.min(max, o.value + step)); return true; }
      return false;
    },
  });
  const zones = (o.zones || [{ to: max, ink: C.GA }]).map((z) => ({ to: px(z.to), ink: z.ink, label: z.label }));
  bidBar(L, x0, x1, y0 + 3, zones, px(o.value), { hover: st.hover || st.pressed });
  if (o.labels !== false) {
    let a = x0;
    for (let i = 0; i < zones.length; i++) {
      const z = zones[i]; if (!z.label) { a = z.to + 1; continue; }
      if (i === 0) T(L, z.label, x0, y0 + 15, z.ink);
      else if (i === zones.length - 1) TR(L, z.label, x1, y0 + 15, z.ink);
      else TC(L, z.label, (a + z.to) >> 1, y0 + 15, z.ink);
      a = z.to + 1;
    }
  }
  return st;
}

/** Stepper: ◀ value ▶ (13-px buttons around a black value well). Returns the width. */
export function stepper(ui, id, x, y, text, { onDec, onInc, w = 54, tip, group } = {}) {
  const L = ui.layer;
  const a = ui.region(id + ':dec', x - 1, y - 1, x + 13, y + 13, { fire: onDec || null, tip: tip || null, ring: 'box', group, cursor: 'hand' });
  kButton(L, x, y, '', a.pressed ? 'pressed' : a.hover ? 'hover' : 'normal', { w: 13 }); triangleH(L, x + 6, y + 6, -1, C.W);
  fillRect(L, x + 16, y, x + 16 + w, y + 12, C.K);
  TR(L, text, x + 16 + w - 3, y + 3, C.Y);
  const bx = x + 19 + w;
  const b = ui.region(id + ':inc', bx - 1, y - 1, bx + 13, y + 13, { fire: onInc || null, tip: tip || null, ring: 'box', group, cursor: 'hand' });
  kButton(L, bx, y, '', b.pressed ? 'pressed' : b.hover ? 'hover' : 'normal', { w: 13 }); triangleH(L, bx + 6, y + 6, 1, C.W);
  return bx + 13 - x;
}

// ---------------------------------------------------------------- text box
/**
 * textBox(ui, id, rect, value, { label = '', placeholder, onChar(ch), onBack(), onPaste(s), max, tip, help, group })
 * Black well, grey rim (white when focused), yellow blinking caret block while focused.
 * The scene turns the OS text input on while ui.textFocus is true.
 */
export function textBox(ui, id, rect, value, o = {}) {
  const L = ui.layer;
  const [x0, y0, x1, y1] = rectOf(rect);
  const max = o.max || 16;
  const st = ui.region(id, x0 - 1, y0 - 1, x1 + 1, y1 + 1, {
    text: {
      onChar: (ch) => { if (o.onChar && (value || '').length < max) o.onChar(ch); },
      onBack: () => { if (o.onBack) o.onBack(); },
      onPaste: o.onPaste || ((s) => { if (o.onChar) for (const ch of s) o.onChar(ch); }),
    },
    tip: o.tip || null, help: o.help || 'TYPE TO SEARCH - BACKSPACE DELETES', cursor: 'hand', group: o.group, ring: 'box',
    fire: () => { ui.focus(id); },
  });
  fillRect(L, x0, y0, x1, y1, C.K);
  strokeRect(L, x0 - 1, y0 - 1, x1 + 1, y1 + 1, st.focus || st.hover ? C.W : C.GR);
  const lab = o.label ? o.label + ' ' : '';
  const ty = y0 + ((y1 - y0 - 5) >> 1);
  let tx = x0 + 4;
  if (lab) { T(L, lab, tx, ty, C.W, NS); tx += tw(lab) + 1; }
  const v = (value || '').toUpperCase();
  if (v) T(L, fit(v, x1 - tx - 8), tx, ty, C.W, NS);
  else if (o.placeholder && !st.focus) T(L, fit(o.placeholder, x1 - tx - 2), tx, ty, C.HI, NS);
  if (st.focus && ((ui.tick >> 4) & 1) === 0) { const cxp = tx + (v ? tw(fit(v, x1 - tx - 8)) + 1 : 0); fillRect(L, cxp, ty, cxp + 4, ty + 6, C.Y); }
  return st;
}

// ---------------------------------------------------------------- cards
/**
 * cardStrip(ui, id, rect, cards, { size = 'small', onFire(card, i), onRemove(card, i), ctx(card, i),
 *   drag(card, i) → payload, drop: { accept, onDrop }, empty, selected, tip(card, i), group })
 * A horizontal strip of C-style cards (shortlist, bench) that scrolls sideways (wheel / thumb /
 * finger). The strip itself is a drop target when `drop` is given. card = kit.card data + { key }.
 */
export function cardStrip(ui, id, rect, cards, o = {}) {
  const L = ui.layer;
  const [x0, y0, x1, y1] = rectOf(rect);
  const size = o.size || 'small';
  const [cw, ch] = CARD_SIZE[size];
  const gap = 6, pad = 5;
  const sid = id + ':scroll';
  const contentW = cards.length * (cw + gap) - gap + pad * 2;
  const s = ui.scroll(sid, [x0 + 1, y0 + 1, x1 - 1, y1 - 1], contentW, cw + gap, { horizontal: true });
  const zone = ui.region(id, x0, y0, x1, y1, {
    focus: false, drop: o.drop || null, scroll: sid, tip: o.zoneTip || null,
  });
  fillRect(L, x0, y0, x1, y1, zone.drop === 'ok' ? C.HI : C.LO);
  strokeRect(L, x0, y0, x1, y1, C.HI);
  const group = o.group || id;
  const firstI = (s.top / (cw + gap)) | 0;
  const cy = y0 + 4;
  const fire = o.onFire ? (r) => o.onFire(r.ref, r.index) : null;
  const ctx = o.ctx ? (r) => o.ctx(r.ref, r.index) : null;
  const drag = o.drag ? (r) => o.drag(r.ref, r.index) : undefined;
  const tip = o.tip ? (r) => o.tip(r.ref, r.index) : (r) => [r.ref.name || ''];
  for (let i = firstI; i < cards.length; i++) {
    const cx = x0 + pad + (i - firstI) * (cw + gap);
    if (cx + cw > x1 - 2) break;
    const c = cards[i], key = c.key ?? i;
    const st = ui.region(id + ':c:' + key, cx, cy, cx + cw - 1, cy + ch - 1, { group, fire, ctx, drag, tip, ref: c, index: i, scroll: sid, ring: 'box', dragLabel: c.name || null });
    kCard(L, cx, cy, c, { size, state: st.dragging ? 'hole' : st.hover ? 'lifted' : o.selected === i ? 'selected' : 'normal' });
    if (o.onRemove && !st.dragging) {
      const lx = st.hover ? cx - 1 : cx, ly = st.hover ? cy - 2 : cy;
      const xr = ui.region(id + ':x:' + key, lx + cw - 9, ly + 1, lx + cw - 2, ly + 9, { focus: false, fire: () => o.onRemove(c, i), tip: ['REMOVE ' + (c.name || '')] });
      fillRect(L, lx + cw - 9, ly + 1, lx + cw - 2, ly + 9, xr.hover ? C.R : C.K);
      T(L, '×', lx + cw - 8, ly + 2, C.W, NS);
    }
  }
  if (!cards.length) TC(L, o.empty || 'DROP PLAYERS HERE', (x0 + x1) >> 1, ((y0 + y1) >> 1) - 3, zone.drop === 'ok' ? C.Y : C.GR, NS);
  if (s.max > 0) hscroll(ui, sid, x0 + 3, x1 - 3, y1 - 6);
  return zone;
}

/**
 * dropZone(ui, id, rect, label, accept, onDrop, { sub, tip, help }) — a C-style target box. The
 * runtime draws the yellow (ok, double when hovered) / red (refused) dashes while dragging; the
 * widget fills HI / LO and keeps its labels. Returns the region state.
 */
export function dropZone(ui, id, rect, label, accept, onDrop, o = {}) {
  const L = ui.layer;
  const [x0, y0, x1, y1] = rectOf(rect);
  const st = ui.region(id, x0, y0, x1, y1, { focus: false, drop: { accept, onDrop }, tip: o.tip || null, help: o.help || null });
  fillRect(L, x0, y0, x1, y1, st.drop === 'ok' ? C.HI : st.drop === 'no' ? C.LO : C.P);
  if (!st.drop) strokeRect(L, x0, y0, x1, y1, o.border ?? C.GR);
  T(L, label, x0 + 4, y0 + 4, st.drop === 'ok' ? C.Y : C.W);
  if (o.sub) { const subs = Array.isArray(o.sub) ? o.sub : [o.sub]; subs.forEach((s, i) => T(L, fit(s, x1 - x0 - 8), x0 + 4, y0 + 14 + i * 9, C.GR)); }
  if (st.drop === 'no' && st.dropLabel) T(L, fit('× ' + st.dropLabel, x1 - x0 - 8), x0 + 4, y1 - 11, C.R);
  return st;
}

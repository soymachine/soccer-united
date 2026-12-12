// debug-menu.js — DEBUG SETTINGS screen (owner request: `?debug=true` / `?debug=1`). Built only
// with the flag (scenes/game.js imports this module lazily), so without it nothing changes: no
// menu item, no overrides, a saved 'su.debugTune' is ignored.
//
// Pages of sliders over the real tuning paths (game/debug-tune.js DEBUG_PAGES): PLAYERS,
// SHOOTING / PASSING, TACKLES, KEEPERS, CPU / AI, BALL PHYSICS (+ the OPTIONS ball multipliers
// screen), MATCH. Each row shows the value with its unit, the shipped default (tick on the bar
// and the help lines), '*' when changed; Y / R resets a row. RESET PAGE, RESET ALL, EXPORT
// (clipboard + .json download + a text box overlay for copying by hand on mobile), IMPORT
// (paste JSON in the overlay, or Ctrl+V on the screen), BACK.
//
// Changes write T in place at once; the scene calls dbg.tick(match, demo, online) every tick so
// the running sim contexts refresh their cached params (offline: live, next tick / next kick).
// Online the overrides are suspended (T = shipped values on both peers; determinism) and the
// screen is locked with a note.
//
//   const dbg = createDebugMenu({ T, env });     // env: the scene's menu env (copy, download, ui, lastDevice, actions)
//   dbg.open({ back, go, menus });  dbg.handle(ev);  dbg.draw(L);  dbg.tick(match, demo, online)
//   dbg.tune → the model (debug-tune.js);  dbg.exportText() → the JSON text EXPORT produces
// POSES (button) opens the POSE INSPECTOR (?scene=poses, scenes/poses.js) in a new tab; the pause
// menu's CAPTURE POSES (scenes/pose-capture.js) sends the paused frame's figures to it.

import { drawText, drawTextC, drawTextR, textWidth, fillRect, strokeRect, panel } from '../../engine/render/font.js';
import { drawSmall, smallWidth } from '../../engine/render/font3x5.js';
import { DEBUG_PAGES, createDebugTune, retuneSim, rowPath, fmtValue } from '../debug-tune.js';
import { ballPreview, saveBallOpts } from './ball-physics.js';
import { normalizeBallOpts, isDefaultBall } from '../tuning.js';

const W = 4, G = 8, R = 9, BLACK = 3;
const ROW0 = 40, ROWH = 11, LAB = 16, BAR0 = 132, BAR1 = 198, VAL = 266, RST = 274;
const HELP_Y = 192, BTN_Y = 228, TAB_Y = 29, HINT_Y = 241;
const BUTTONS = [
  { id: 'poses', label: 'POSES' },   // the POSE INSPECTOR (?scene=poses) in a new tab
  { id: 'resetPage', label: 'RESET PAGE' }, { id: 'resetAll', label: 'RESET ALL' },
  { id: 'export', label: 'EXPORT' }, { id: 'import', label: 'IMPORT' }, { id: 'back', label: 'BACK' },
];
const TAB_NAMES = { players: 'PLAYERS', shoot: 'SHOOT/PASS', tackles: 'TACKLES', keepers: 'KEEPERS', keeperbox: 'BOX', cpu: 'CPU', ball: 'BALL', controls: 'BARS', sprint: 'SPRINT', match: 'MATCH', surfaces: 'WX', dives: 'DIVE' };   // U9: controls page; U10: sprint page; U11: pitch + weather page, keeper box page (BOX); U13: dive header + roll page (DIVE)
const TAB_GAP = 6;   // U13: 9 -> 6 px so the 12th tab (DIVE) still fits the 320 px bar
// buttons laid out once: x positions with 14 px gaps, centred
(() => {
  const gap = 10, w = BUTTONS.reduce((s, b) => s + textWidth(b.label), 0) + gap * (BUTTONS.length - 1);
  let x = 160 - Math.floor(w / 2);
  for (const b of BUTTONS) { b.x = x; b.w = textWidth(b.label); x += b.w + gap; }
})();
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export function createDebugMenu({ T, env = {}, storage = globalThis.localStorage }) {
  const tune = createDebugTune(T, { storage, now: () => new Date() });
  const dm = { tune, page: 0, sel: 1, drag: -1, t: 0, msg: '', msgT: -1e9, ctx: null, overlay: null };
  const seen = new WeakMap();             // sim context → tune version it was retuned for
  const halfOrig = new WeakMap();         // match → its own aux.halfLen (HALF LENGTH override)
  let pvKey = '', pv = null;

  const U = () => env.ui?.()?.[0] ?? W;
  const pg = () => DEBUG_PAGES[dm.page];
  const locked = () => tune.suspended;
  /** Rows of the current page: 'page', [link], sliders…, buttons…  */
  function rows() {
    const p = pg(), out = [{ kind: 'page' }];
    if (p.link) out.push({ kind: 'link', ...p.link });
    for (const d of p.rows) out.push({ kind: 'slider', d });
    for (const b of BUTTONS) out.push({ kind: 'button', b });
    return out;
  }
  const rowY = (i) => ROW0 + ROWH * (i - 1);          // i ≥ 1 (row 0 is the page title)
  function note(s) { dm.msg = s; dm.msgT = dm.t; }
  function setPage(i) { dm.page = (i + DEBUG_PAGES.length) % DEBUG_PAGES.length; dm.sel = Math.min(dm.sel, rows().length - 1); if (dm.sel < 1) dm.sel = 0; dm.drag = -1; }

  function open(ctx) { dm.ctx = ctx; dm.sel = 0; dm.drag = -1; closeOverlay(); }
  function back() { closeOverlay(); dm.ctx?.back?.(); }

  // ---- slider changes ----
  function change(d, v) { if (locked()) { note('ONLINE: LOCKED'); return; } tune.set(d, v); }
  function step(d, dir) { change(d, tune.value(d) + dir * d.step); }
  const barX = (d, v) => Math.round(BAR0 + (BAR1 - BAR0) * clamp((v - d.min) / (d.max - d.min), 0, 1));
  const valAt = (d, x) => d.min + (d.max - d.min) * clamp((x - BAR0) / (BAR1 - BAR0), 0, 1);

  function activate(r) {
    if (!r) return;
    if (r.kind === 'link') { dm.ctx?.go?.(r.to); return; }
    if (r.kind === 'slider') { step(r.d, 1); return; }
    if (r.kind !== 'button') return;
    switch (r.b.id) {
      case 'resetPage': if (locked()) note('ONLINE: LOCKED'); else { tune.resetPage(pg()); note(`${pg().title}: DEFAULTS`); } break;
      case 'resetAll': tune.resetAll(); note('ALL DEBUG VALUES RESET'); break;
      case 'export': doExport(); break;
      case 'import': showOverlay('import'); break;
      case 'back': back(); break;
      case 'poses': openPoses(); break;
      default: break;
    }
  }

  /** POSE INSPECTOR: a new tab (or this tab if pop-ups are blocked). */
  function openPoses() {
    const q = new URLSearchParams(globalThis.location?.search || '');
    const url = `${globalThis.location?.pathname || 'index.html'}?scene=poses${q.get('profile') ? `&profile=${q.get('profile')}` : ''}`;
    dm.lastPosesUrl = url;
    let w = null;
    try { w = globalThis.open?.(url, '_blank'); } catch { w = null; }
    if (w) note('POSE INSPECTOR OPENED IN A NEW TAB');
    else if (env.openSameTab !== false && globalThis.location) globalThis.location.assign(url);
  }

  // ---- export / import ----
  const ballOpts = () => dm.ctx?.menus?.ballOpts || null;
  function exportText() { return JSON.stringify(tune.buildPatch(ballOpts()), null, 2); }
  function fileName() { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `su-tune-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.json`; }
  function doExport() {
    const text = exportText(), n = tune.count + (ballOpts() && !isDefaultBall(ballOpts()) ? 1 : 0);
    dm.lastExport = text;
    try { console.info('[debug] export\n' + text); } catch { /* no console */ }
    let copied = 'COPIED';
    try {
      const p = globalThis.navigator?.clipboard?.writeText?.(text);
      if (p?.then) p.then(() => note(`EXPORTED ${n} CHANGE${n === 1 ? '' : 'S'}: COPIED + FILE`), () => note('CLIPBOARD REFUSED: COPY FROM THE BOX'));
      else copied = 'SEE BOX';
    } catch { copied = 'SEE BOX'; }
    try { env.download?.(fileName(), text); } catch { /* no download */ }
    note(`EXPORTED ${n} CHANGE${n === 1 ? '' : 'S'}: ${copied} + FILE`);
    showOverlay('export', text);
  }
  function doImport(text) {
    let obj;
    try { obj = JSON.parse(text); } catch { note('IMPORT: NOT VALID JSON'); return false; }
    if (locked()) { note('ONLINE: LOCKED'); return false; }
    let r;
    try { r = tune.importPatch(obj); } catch (e) { note('IMPORT FAILED'); console.warn('debug import', e); return false; }
    if (r.ballOpts && dm.ctx?.menus) {
      const o = normalizeBallOpts(r.ballOpts);
      dm.ctx.menus.ballOpts = o; saveBallOpts(o); env.actions?.('ballOpts', o);
    }
    note(`IMPORTED ${r.applied.length}${r.skipped.length ? ` / SKIPPED ${r.skipped.length}` : ''}`);
    if (r.skipped.length) console.warn('[debug] import skipped (unknown / non-numeric paths):', r.skipped);
    return true;
  }

  /** DOM overlay: a text box (export: the JSON to copy by hand; import: paste here). */
  function showOverlay(mode, text = '') {
    closeOverlay();
    if (typeof document === 'undefined') { dm.overlay = { mode, text }; return; }
    const box = document.createElement('div');
    box.id = 'su-debug-overlay';
    Object.assign(box.style, {
      position: 'fixed', inset: '0', zIndex: '50', background: 'rgba(0,0,0,0.88)', display: 'flex', flexDirection: 'column',
      gap: '8px', padding: '12px', boxSizing: 'border-box', font: '13px/1.35 monospace', color: '#f0f0f0',
    });
    const head = document.createElement('div');
    head.textContent = mode === 'export'
      ? 'DEBUG EXPORT: send this JSON to the developer (node tools/data/apply-tune.mjs file.json)'
      : 'DEBUG IMPORT: paste an exported JSON and press APPLY';
    const ta = document.createElement('textarea');
    ta.value = text; ta.spellcheck = false;
    if (mode === 'import') ta.placeholder = '{ "format": "soccer-united-tune", ... }';
    Object.assign(ta.style, { flex: '1', width: '100%', boxSizing: 'border-box', background: '#101010', color: '#f0f0f0', border: '1px solid #909090', font: '12px/1.3 monospace', padding: '6px' });
    const bar = document.createElement('div');
    Object.assign(bar.style, { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' });
    const status = document.createElement('span');
    const btn = (label, fn) => {
      const b = document.createElement('button'); b.textContent = label; b.dataset.act = label.toLowerCase();
      Object.assign(b.style, { font: 'bold 14px monospace', padding: '8px 14px', background: '#f00000', color: '#fff', border: '2px solid #fff', cursor: 'pointer' });
      b.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
      bar.append(b); return b;
    };
    if (mode === 'export') {
      btn('COPY', () => {
        ta.focus(); ta.select();
        const done = () => { status.textContent = 'copied'; };
        const fail = () => { try { document.execCommand('copy'); status.textContent = 'copied'; } catch { status.textContent = 'select the text and copy it by hand'; } };
        try { navigator.clipboard.writeText(ta.value).then(done, fail); } catch { fail(); }
      });
      btn('DOWNLOAD', () => { env.download?.(fileName(), ta.value); status.textContent = 'downloaded'; });
    } else {
      btn('APPLY', () => { if (doImport(ta.value)) closeOverlay(); else status.textContent = dm.msg.toLowerCase(); });
    }
    btn('CLOSE', () => closeOverlay());
    bar.append(status);
    // the game listens on window (touch / pointer / keys): keep the overlay's own events
    for (const t of ['pointerdown', 'pointerup', 'pointermove', 'pointercancel', 'touchstart', 'touchend', 'wheel', 'contextmenu', 'paste']) box.addEventListener(t, (e) => e.stopPropagation());
    box.append(head, ta, bar);
    document.body.appendChild(box);
    if (mode === 'export') { ta.scrollTop = 0; } else ta.focus();
    dm.overlay = { mode, el: box, ta };
  }
  function closeOverlay() { if (dm.overlay?.el) dm.overlay.el.remove(); dm.overlay = null; }

  // ---- input ----
  const rowAt = (y) => { const i = Math.floor((y - ROW0 + 2) / ROWH) + 1; return i >= 1 && i < rows().length - BUTTONS.length ? i : -1; };
  function tabAt(x) {
    let tx = tabX0();
    for (let i = 0; i < DEBUG_PAGES.length; i++) { const w = smallWidth(TAB_NAMES[DEBUG_PAGES[i].id]); if (x >= tx - 3 && x <= tx + w + 3) return i; tx += w + TAB_GAP; }
    return -1;
  }
  function tabX0() { const w = DEBUG_PAGES.reduce((s, p) => s + smallWidth(TAB_NAMES[p.id]), 0) + TAB_GAP * (DEBUG_PAGES.length - 1); return 160 - Math.floor(w / 2); }

  function handle(ev) {
    const t = ev.type, rs = rows(), n = rs.length, r = rs[dm.sel];
    if (dm.overlay) { if (t === 'back' || t === 'pause') closeOverlay(); return true; }
    if (t === 'paste') { doImport(ev.text || ''); return true; }
    if (t === 'tabPrev' || t === 'tabNext') { setPage(dm.page + (t === 'tabPrev' ? -1 : 1)); return true; }
    if (t === 'up') dm.sel = (dm.sel - 1 + n) % n;
    else if (t === 'down') dm.sel = (dm.sel + 1) % n;
    else if (t === 'left' || t === 'right') {
      const dir = t === 'left' ? -1 : 1;
      if (r.kind === 'page') setPage(dm.page + dir);
      else if (r.kind === 'slider') step(r.d, dir);
      else if (r.kind === 'button') dm.sel = clamp(dm.sel + dir, n - BUTTONS.length, n - 1);
    } else if (t === 'fire') {
      if (r.kind === 'page') setPage(dm.page + 1); else activate(r);
    } else if (t === 'back' || t === 'pause') back();
    else if (t === 'auto') { if (r.kind === 'slider') tune.reset(r.d); }
    else if (t === 'pdown' || t === 'pmove') {
      if (t === 'pdown') {
        const i = rowAt(ev.y);
        dm.drag = i >= 1 && rs[i].kind === 'slider' && ev.x >= BAR0 - 6 && ev.x <= BAR1 + 6 ? i : -1;
        if (i >= 1) dm.sel = i;
      }
      if (dm.drag >= 0 && rs[dm.drag]?.kind === 'slider') { const d = rs[dm.drag].d; change(d, valAt(d, ev.x)); }
    } else if (t === 'pup' || t === 'pcancel') dm.drag = -1;
    else if (t === 'tap') tap(ev, rs);
    return true;
  }
  function tap(ev, rs) {
    const { x, y } = ev;
    if (y >= 6 && y < 26) { if (x < 70) setPage(dm.page - 1); else if (x > 250) setPage(dm.page + 1); dm.sel = 0; return; }
    if (y >= TAB_Y - 3 && y < TAB_Y + 8) { const i = tabAt(x); if (i >= 0) setPage(i); return; }
    if (y >= BTN_Y - 3 && y < BTN_Y + 10) {
      for (let k = 0; k < BUTTONS.length; k++) { const b = BUTTONS[k]; if (x >= b.x - 5 && x <= b.x + b.w + 5) { dm.sel = rs.length - BUTTONS.length + k; activate(rs[dm.sel]); return; } }
      return;
    }
    const i = rowAt(y);
    if (i < 1) return;
    const r = rs[i];
    if (r.kind === 'slider' && x >= RST - 3 && x <= RST + 12) { dm.sel = i; tune.reset(r.d); return; }
    if (r.kind === 'link' && dm.sel === i) { activate(r); return; }
    dm.sel = i;
  }

  // ---- per tick (scene): online suspension, live sim refresh, HALF LENGTH override ----
  function tick(match, demo, online) {
    tune.suspend(online);
    // the ?debug fps overlay (main.js #debug) would cover the page title: hidden on this screen
    const onScr = dm.ctx?.menus?.screen === 'debug';
    if (!onScr && dm.overlay) closeOverlay();
    if (onScr !== dm.onScr && typeof document !== 'undefined') { dm.onScr = onScr; const el = document.getElementById('debug'); if (el) el.style.visibility = onScr ? 'hidden' : ''; }
    for (const pr of [match, demo]) {
      const c = pr?.sim;
      if (c && seen.get(c) !== tune.version) { retuneSim(c); seen.set(c, tune.version); }
    }
    const st = match && !match.online ? match.state : null;
    if (st?.aux) {
      const p = 'gameplay.match.halfLength_s';
      if (tune.over.has(p) && !tune.suspended) {
        if (!halfOrig.has(match)) halfOrig.set(match, st.aux.halfLen);
        st.aux.halfLen = tune.over.get(p);
      } else if (halfOrig.has(match)) { st.aux.halfLen = halfOrig.get(match); halfOrig.delete(match); }
    }
  }

  // ---- drawing ----
  function draw(L) {
    dm.t++;
    L.dim = true;
    const u = U(), lk = locked(), rs = rows(), p = pg();
    panel(L, 4, 4, 315, 251, { border: u });
    // page title with arrows (row 0)
    const selPage = dm.sel === 0;
    if (selPage) fillRect(L, 6, 6, 313, 25, BLACK);
    drawTextC(L, p.title, 8, W, { scale: 2 });
    drawText(L, '◀', 14, 12, selPage ? R : G); drawText(L, '▶', 300, 12, selPage ? R : G);
    drawTextR(L, `${dm.page + 1}/${DEBUG_PAGES.length}`, 294, 12, G);
    drawSmall(L, 'DEBUG', 10, TAB_Y, R, { shadow: -1 });
    // tabs
    let tx = tabX0();
    DEBUG_PAGES.forEach((q, i) => {
      const s = TAB_NAMES[q.id], w = smallWidth(s);
      if (i === dm.page) fillRect(L, tx - 2, TAB_Y - 2, tx + w + 1, TAB_Y + 6, BLACK);
      drawSmall(L, s, tx, TAB_Y, i === dm.page ? u : G, { shadow: -1 });
      tx += w + TAB_GAP;
    });
    // rows
    for (let i = 1; i < rs.length - BUTTONS.length; i++) {
      const r = rs[i], y = rowY(i), sel = i === dm.sel;
      if (sel) fillRect(L, 6, y - 2, 313, y + 8, BLACK);
      if (sel && (dm.t % 30) < 20) drawText(L, '▶', LAB - 9, y, R);
      if (r.kind === 'link') {
        drawText(L, r.label, LAB, y, sel ? W : G);
        const o = ballOpts();
        drawTextR(L, o && !isDefaultBall(o) ? 'CHANGED' : 'X1.00', VAL, y, o && !isDefaultBall(o) ? u : W);
        drawText(L, '▶', RST + 2, y, sel ? R : G);
        continue;
      }
      const d = r.d, v = tune.value(d), def = tune.def(d), ch = tune.changed(d);
      drawText(L, d.label, LAB, y, sel ? W : G);
      fillRect(L, BAR0, y + 3, BAR1, y + 4, sel ? G : BLACK);
      const x1 = barX(d, def), xv = barX(d, v);
      fillRect(L, Math.min(x1, xv), y + 3, Math.max(x1, xv), y + 4, lk ? G : u);
      fillRect(L, x1, y, x1, y + 6, G);
      fillRect(L, xv - 2, y, xv + 2, y + 6, lk ? G : sel ? W : u); strokeRect(L, xv - 2, y, xv + 2, y + 6, BLACK);
      drawTextR(L, fmtValue(d, v), VAL, y, ch ? u : W);
      if (ch) { strokeRect(L, RST - 1, y - 1, RST + 7, y + 7, sel ? W : G); drawText(L, 'R', RST + 1, y, sel ? W : G, { shadow: -1 }); }
    }
    // help for the selected row
    const r = rs[dm.sel];
    if (r?.kind === 'slider') {
      const d = r.d;
      drawText(L, d.help || d.label, 12, HELP_Y, W);
      drawText(L, `DEFAULT ${fmtValue(d, tune.def(d))}${tune.changed(d) ? `   NOW ${fmtValue(d, tune.value(d))}` : ''}`, 12, HELP_Y + 9, G);
      drawText(L, d.path ? rowPath(d, T) : d.id === 'slideDist' ? 'SETS GAMEPLAY.TACKLE.SLIDEBOOST_MPS' : 'SETS GAMEPLAY.TACKLE.REFEREEMUL', 12, HELP_Y + 18, G, { shadow: -1 });
    } else if (r?.kind === 'link') {
      drawText(L, r.help, 12, HELP_Y, W);
      drawText(L, 'MULTIPLIERS ON TOP OF THE VALUES BELOW', 12, HELP_Y + 9, G);
    } else if (r?.kind === 'page') {
      drawText(L, '◀▶ / Q E / LB RB: CHANGE PAGE', 12, HELP_Y, W);
      drawText(L, `${tune.count} VALUE${tune.count === 1 ? '' : 'S'} CHANGED IN TOTAL`, 12, HELP_Y + 9, G);
    } else if (r?.kind === 'button') {
      const h = { resetPage: 'EVERY ROW OF THIS PAGE BACK TO DEFAULT', resetAll: 'EVERY DEBUG VALUE BACK TO DEFAULT',
        export: 'JSON OF THE CHANGES: CLIPBOARD, FILE, TEXT BOX', poses: 'POSE INSPECTOR: CLIP X FACING SHEET, DEFECT REPORTS', import: 'PASTE AN EXPORTED JSON (OR CTRL+V HERE)', back: '' }[r.b.id];
      drawText(L, h, 12, HELP_Y, W);
      drawText(L, `${tune.count} VALUE${tune.count === 1 ? '' : 'S'} CHANGED IN TOTAL`, 12, HELP_Y + 9, G);
    }
    // info / status line
    const info = lk ? 'ONLINE: DEBUG VALUES OFF (BOTH PLAYERS USE THE SHIPPED TUNING)'
      : dm.t - dm.msgT < 240 ? dm.msg : p.id === 'ball' ? ballInfo() : p.info ? p.info(T) : '';
    if (info) drawSmall(L, info, 12, HELP_Y + 28, lk ? R : dm.t - dm.msgT < 240 ? W : u, { shadow: -1 });
    // buttons
    BUTTONS.forEach((b, k) => {
      const sel = dm.sel === rs.length - BUTTONS.length + k;
      if (sel) fillRect(L, b.x - 3, BTN_Y - 2, b.x + b.w + 2, BTN_Y + 8, BLACK);
      drawText(L, b.label, b.x, BTN_Y, sel ? u : W);
    });
    const dev = env.lastDevice?.();
    const k = dev === 'key' ? ['ESC', 'Y', 'Q/E'] : dev === 'touch' ? ['BACK', 'R', 'TABS'] : ['B', 'Y', 'LB/RB'];
    drawTextC(L, dev === 'touch' ? 'DRAG A BAR  TAP R TO RESET  TAP A TAB' : `◀▶ CHANGE  ${k[2]} PAGE  ${k[1]}:RESET  ${k[0]}:BACK`, HINT_Y, G);
  }
  function ballInfo() {
    const o = ballOpts() || normalizeBallOpts({});
    const key = `${tune.version}|${JSON.stringify(o)}`;
    if (key !== pvKey) { pvKey = key; try { pv = ballPreview(T, o); } catch { pv = null; } }
    if (!pv) return '';
    return `PASS 20 M IN ${pv.pass20_s.toFixed(2)} S  ROLLS ${Math.round(pv.roll_m)} M  LOB HANG ${pv.lobHang_s.toFixed(2)} S  CARRY ${Math.round(pv.lobCarry_m)} M`;
  }

  Object.assign(dm, { open, handle, draw, tick, rows, exportText, doExport, doImport, setPage, closeOverlay });
  if (globalThis.window?.__SU) globalThis.window.__SU.debugTune = dm;   // QA hook
  return dm;
}

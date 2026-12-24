// input/index.js — one input hub for menus and play (S7): keyboard +
// gamepads + touch/pointer → menu nav events and per-player stick/buttons.
//
//   const inp = createInput({ getFrameRect, bindings });
//   inp.poll()                          // once per sim tick: gamepads, touch auto-release
//   inp.drainNav(fn)                    // fn({ type, ch?, x?, y?, text?, pad? }) since the last drain
//        types: up down left right fire back pause char paste tap zoomIn zoomOut (U2: +/− keys, wheel, pinch)
//               tabPrev tabNext auto (U5: Q/E/Tab, Y; pad LB/RB, Y)
//               pdown pmove pup pcancel { x, y, kind } (U6: menu pointer drag, frame px; a pup is followed by the tap)
//   inp.textEntry(on, { full })        // U6: full = any printable char, case kept (team editor names / URLs)
//   inp.player(slot, out, alone)               // out = { dx, dy, fire, fire2, shoot, thru, sprint, keeper, look, skReq } for human slot 0 / 1
//                                       // (U56: skReq = pad right-stick dribble request, rstick.js; inp.rstick / setRstick(on))
//   inp.setMode('menu' | 'play' | 'watch')   // touch overlay only in play; watch (U88) = play without it
//   inp.textEntry(on)                   // hidden <input> to raise the OS keyboard (room code, touch)
//   inp.secondDevice()                  // a 2nd pad is connected (local 2P hint)
//   inp.touchOnly                       // touch was used and no key/pad yet (local 2P disabled)
//
// Default bindings (KeyboardEvent.code): P1 arrows + Space = FIRE, X = SHOOT, Z = B;
// P2 WASD + F = FIRE, H = SHOOT, G = B (U7: SHOOT is a dedicated shot key; pad X/□ = SHOOT).
// U9 (D-U9-1): THRU (through pass) = C (P1) / T (P2), pad Y; B = lofted pass with the ball; pad LB/RB =
// FIRE2 + THRU together = switch only (never a pass). Menus: arrows/WASD move, Enter/Space/X/F = FIRE,
// Esc/Backspace/Z/G = back, Esc/P = pause in play, P = pause/resume in menus.
// U10: SPRINT (hold) = Left Shift (P1) / J (P2), pad RT (button 7), touch S button.
// U11: KEEPER (press: select the goalkeeper / back to the outfield) = V (P1) / K (P2), pad LT + RT together, touch GK.
// U17 J2: LOOK (hold: the single-player camera looks at the play) = B (P1) / U (P2), pad L3 (left stick press, button 10).
//   Presentation only: never part of the InputFrame (scenes/play.js hands it to the camera).
// U92 (D-U92-7): GUARD (hold: contain without the ball, shield with it) = E (P1) / L (P2), pad LT, touch D held;
//   ASK for a run = R / O, pad LB, touch D swiped up; ASK for support (without the ball: a second man) = Q / I,
//   pad RB, touch D swiped down. They travel in skReq (56 + bits; a dribble gesture on the right stick wins its tick).
//   inp.lastDevice(withMouse = true)    // 'key' | 'pad' | 'touch' | 'mouse' | null: the device used last (hints);
//                                       // withMouse = false: the pre-U21 answer (mouse use ignored; legacy screens)
//   inp.bindings / inp.setBindings(b)   // U8: keyboard bindings (remappable; loadBindings / saveBindings / rebind)
//   inp.captureKey(on)                  // U8: next presses come as { type: 'keycap', code } (CONTROLS remap)
//   inp.padMap / setPadMap(m) / capturePad(on)   // U24: pad button remap ({ type: 'padcap', pad, btn })
// Pad 0 → P1, pad 1 → P2.
//
// U21 (docs/design/UI-U21.md §2) — new nav events, all additive (legacy screens never see them:
// the scene filters them out, game.js NEW_EV):
//   hover { cx, cy, kind }          mouse / pen move without buttons (menu mode), coalesced (the last queued
//                                   hover is updated while it is the newest event)
//   pdown / pmove / pup / pcancel   + cx, cy (client CSS px), button
//   tap                             + cx, cy, drag, long (true = it ends a drag / a long press)
//   ctx { cx?, cy?, src }           right click; touch long press (0.5 s, < 8 px); ContextMenu key, Shift+F10,
//                                   M; pad X — menu mode only
//   wheel { dy, cx, cy }            menu mode (dy in px; line mode ×16, page mode ×360; consecutive wheels add
//                                   up); play keeps zoomIn / zoomOut, and ctrl+wheel (pinch) is zoom everywhere
//   info                            I, F1, pad SELECT/BACK (menus)
//   pageUp / pageDown / home / end  PageUp / PageDown / Home / End keys; pad LT / RT (menus)
//   tabPrev                         + Shift+Tab
//   inp.setCursor(kind)             'arrow' | 'hand' | 'grab' | 'none' | null (null = the page default, legacy):
//                                   CSS cursor on the canvas, a PNG data URL of the pixel shape at the UI scale;
//                                   'none' while keys / pad were used last (back on mouse move)
//   inp.setCursorShapes(shapes, k)  shapes = { arrow: { rows, hot }, ... } (game/ui/icons.js CURSORS); k = CSS px
//                                   per shape px (UI scale / dpr, ≥ 1). Re-builds the cached URLs on change.
//   createInput({ now, cursorTarget })   clock override (tests); the element whose style.cursor is set

import { createKeyboard } from './keyboard.js';
import { createGamepads } from './gamepad.js';
import { createTouch } from './touch.js';

export const DEFAULT_BINDINGS = Object.freeze([
  { up: ['ArrowUp'], down: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'], fire: ['Space'], fire2: ['KeyZ'], shoot: ['KeyX'], thru: ['KeyC'], sprint: ['ShiftLeft'], keeper: ['KeyV'], look: ['KeyB'], guard: ['KeyE'], askRun: ['KeyR'], askNear: ['KeyQ'] },
  { up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'], fire: ['KeyF'], fire2: ['KeyG'], shoot: ['KeyH'], thru: ['KeyT'], sprint: ['KeyJ'], keeper: ['KeyK'], look: ['KeyU'], guard: ['KeyL'], askRun: ['KeyO'], askNear: ['KeyI'] },
]);

// ---- U8 (owner: "remappable buttons, keyboard at least"): saved bindings + key names ----
/** The remappable actions, in the CONTROLS table order. */
export const KEY_ACTIONS = Object.freeze(['up', 'down', 'left', 'right', 'fire', 'shoot', 'fire2', 'thru', 'sprint', 'keeper', 'look', 'guard', 'askRun', 'askNear']);   // U10: + sprint; U11: + keeper; U17 J2: + look
/** Keys that can never be bound (pause / menu / browser keys; modifiers never reach the game). */
export const RESERVED_KEYS = new Set(['Escape', 'KeyP', 'Enter', 'NumpadEnter', 'Backspace', 'Tab', 'F5', 'F11', 'F12',
  'Minus', 'Equal', 'NumpadAdd', 'NumpadSubtract',   // zoom keys in play
  'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'MetaLeft', 'MetaRight', 'OSLeft', 'OSRight', 'ContextMenu']);
const KEY_NAMES = { ArrowUp: '▲', ArrowDown: '▼', ArrowLeft: '◀', ArrowRight: '▶', Space: 'SPACE', ShiftLeft: 'L SHIFT', ShiftRight: 'R SHIFT',
  CapsLock: 'CAPS', Backquote: 'BACKQ', Minus: '-', Equal: '=', BracketLeft: 'L BRKT', BracketRight: 'R BRKT', Backslash: 'BSLASH', Semicolon: 'SEMICOL',
  Quote: "'", Comma: ',', Period: '.', Slash: '/', IntlBackslash: '<', Insert: 'INS', Delete: 'DEL', Home: 'HOME', End: 'END',
  PageUp: 'PG UP', PageDown: 'PG DN', NumpadDecimal: 'NUM .', NumpadMultiply: 'NUM *', NumpadDivide: 'NUM /',
  NumpadAdd: 'NUM +', NumpadSubtract: 'NUM -' };
/** KeyboardEvent.code → a short label for the CONTROLS screen ('KeyX' → 'X', 'ArrowUp' → '▲'). */
export function keyLabel(code) {
  if (!code) return '-';
  if (KEY_NAMES[code]) return KEY_NAMES[code];
  let m = /^Key([A-Z])$/.exec(code); if (m) return m[1];
  m = /^Digit(\d)$/.exec(code); if (m) return m[1];
  m = /^Numpad(\d)$/.exec(code); if (m) return `NUM ${m[1]}`;
  return code.toUpperCase().slice(0, 8);
}
/** A deep copy of a bindings array. */
export const copyBindings = (b) => b.map((p) => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v.slice()])));
/** Saved keyboard bindings ('su.keys'), checked: unknown / malformed entries fall back to the defaults. */
export function loadBindings(storage = globalThis.localStorage) {
  const out = copyBindings(DEFAULT_BINDINGS);
  try {
    const s = JSON.parse(storage?.getItem('su.keys') || 'null');
    if (Array.isArray(s)) {
      for (let p = 0; p < 2; p++) for (const a of KEY_ACTIONS) {
        const c = s[p]?.[a];
        if (typeof c === 'string' && /^[A-Za-z0-9]{2,20}$/.test(c) && !RESERVED_KEYS.has(c)) out[p][a] = [c];
      }
      // U10: an action the save predates (SPRINT; U11: KEEPER) keeps its default key only if no saved action took it
      for (let p = 0; p < 2; p++) for (const a of KEY_ACTIONS) {
        if (typeof s[p]?.[a] === 'string') continue;
        const d = out[p][a][0];
        for (let q = 0; q < 2; q++) for (const k of KEY_ACTIONS) if ((q !== p || k !== a) && out[q][k].includes(d)) out[p][a] = [];
      }
    }
  } catch { /* corrupt or unavailable storage: defaults */ }
  return out;
}
/** Save the first key of every action (the remapped table). */
export function saveBindings(b, storage = globalThis.localStorage) {
  try { storage?.setItem('su.keys', JSON.stringify(b.map((p) => Object.fromEntries(KEY_ACTIONS.map((a) => [a, p[a]?.[0] ?? null]))))); } catch { /* private mode */ }
}
/**
 * Bind `code` to action a of player p (returns a new bindings array). A key already used by
 * another action (either player) is swapped: that action gets the key this one had, so no key
 * ever drives two actions and nothing is left unbound.
 */
export function rebind(b, p, a, code) {
  const out = copyBindings(b), old = out[p][a][0];
  for (let q = 0; q < 2; q++) for (const k of KEY_ACTIONS) {
    if ((q !== p || k !== a) && out[q][k].includes(code)) out[q][k] = old ? [old] : [];
  }
  out[p][a] = [code];
  return out;
}

const NAV_KEYS = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  Enter: 'fire', NumpadEnter: 'fire', Space: 'fire', KeyX: 'fire', KeyF: 'fire',
  Escape: 'back', Backspace: 'back', KeyZ: 'back', KeyG: 'back',
  // U2 zoom (play only; the scene ignores them in menus): + / − on the main row and the keypad
  Equal: 'zoomIn', NumpadAdd: 'zoomIn', Minus: 'zoomOut', NumpadSubtract: 'zoomOut',
  // U5 SQUAD / TACTIC screen (tactics.md §7.2): Q/E/Tab change tab, Y = AUTO line-up
  // (A is WASD-left in the menus, D-U5-front-3); other screens ignore these
  KeyQ: 'tabPrev', KeyE: 'tabNext', Tab: 'tabNext', KeyY: 'auto',
  // U21: the new UI (legacy screens never see these: the scene filters them)
  PageUp: 'pageUp', PageDown: 'pageDown', Home: 'home', End: 'end', KeyI: 'info', F1: 'info', ContextMenu: 'ctx',
};
/** U21: nav events that exist only in menu mode (pad X = SHOOT, RT = SPRINT in play). */
const MENU_ONLY = new Set(['ctx', 'info', 'pageUp', 'pageDown', 'home', 'end', 'hover', 'wheel']);

/**
 * U21: a cursor shape { rows: ['..##', ...], hot: [x, y] } → PNG data URL at k CSS px per shape px
 * (hard pixels). Row chars (game/ui/icons.js CURSORS): '.', ' ', '_' transparent; 'K', '#', 'X', 'B' black;
 * 'W', 'o', '+' white; 'Y' yellow; anything else black. Needs a DOM canvas (null without one).
 */
export const CURSOR_INK = Object.freeze({ '#': [0, 0, 0], X: [0, 0, 0], B: [0, 0, 0], K: [0, 0, 0], o: [240, 240, 240], W: [240, 240, 240], '+': [240, 240, 240], Y: [240, 224, 64] });
export function cursorCss(shape, k = 1, doc = globalThis.document) {
  if (!shape?.rows?.length || !doc?.createElement) return null;
  const h = shape.rows.length, w = Math.max(...shape.rows.map((r) => r.length));
  k = Math.max(1, Math.min(8, k | 0));
  const cv = doc.createElement('canvas');
  cv.width = w * k; cv.height = h * k;
  const g = cv.getContext?.('2d');
  if (!g) return null;
  for (let y = 0; y < h; y++) {
    const row = shape.rows[y];
    for (let x = 0; x < row.length; x++) {
      const c = row[x];
      if (c === ' ' || c === '_' || c === '.') continue;
      const rgb = CURSOR_INK[c] || CURSOR_INK['#'];
      g.fillStyle = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
      g.fillRect(x * k, y * k, k, k);
    }
  }
  const url = cv.toDataURL?.('image/png');
  if (!url) return null;
  const hot = shape.hot || [0, 0];
  return `url("${url}") ${hot[0] * k} ${hot[1] * k}, default`;
}
const CSS_FALLBACK = { arrow: 'default', hand: 'pointer', grab: 'grab', none: 'none' };
const NAV_WASD = { KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right' };

export function createInput({ getFrameRect, bindings = DEFAULT_BINDINGS, padMap = null, leftHanded = () => false, now = () => performance.now(), cursorTarget = null } = {}) {
  const kb = createKeyboard(window, now);
  const pads = createGamepads(undefined, now);
  if (padMap) pads.setMap(padMap);   // U24 (D-U24-6): the saved pad remap ('su.pad')
  const queue = [];
  const push = (ev) => { if (queue.length < 64) queue.push(ev); };
  const touch = createTouch({
    getFrameRect, leftHanded, now,
    onTap: (x, y, kind, cx, cy, f) => push({ type: 'tap', x, y, kind, cx, cy, drag: !!f?.drag, long: !!f?.long }),
    // U21: hover (coalesced) and context menu, menu mode only
    onHover: (cx, cy, kind) => {
      if (mode !== 'menu') return;
      const last = queue[queue.length - 1];
      if (last && last.type === 'hover') { last.cx = cx; last.cy = cy; return; }
      push({ type: 'hover', cx, cy, kind });
    },
    onCtx: (cx, cy, kind) => { if (mode === 'menu') push({ type: 'ctx', cx, cy, kind, src: kind === 'touch' ? 'long' : 'mouse' }); },
    onPause: () => push({ type: 'pause' }),
    onZoom: (d) => push({ type: d > 0 ? 'zoomIn' : 'zoomOut', src: 'pinch' }),
    // U6-front (D-U6-front-3): pointer press / move / release in frame px (menus: drag & drop).
    // Moves are coalesced (the last queued move is updated) so a drag never floods the queue.
    onPointer: (type, x, y, kind, cx, cy, button) => {
      if (mode !== 'menu') return;
      const last = queue[queue.length - 1];
      if (type === 'pmove' && last && last.type === 'pmove') { last.x = x; last.y = y; last.cx = cx; last.cy = cy; return; }
      push({ type, x, y, kind, cx, cy, button: button | 0 });
    },
  });
  // U2: mouse wheel / trackpad pinch (ctrl+wheel) → zoom steps (one step per ~100 px of wheel)
  let wheelAcc = 0, wheelT = 0;
  const onWheel = (e) => {
    if (e.ctrlKey) e.preventDefault?.();          // trackpad pinch: never the browser page zoom
    // U21: in menus the wheel scrolls (wheel { dy } in px); ctrl+wheel stays a pinch zoom
    if (mode === 'menu' && !e.ctrlKey) {
      touch.mouseUse = now();
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 360 : e.deltaY;
      const last = queue[queue.length - 1];
      if (last && last.type === 'wheel') { last.dy += dy; last.cx = e.clientX; last.cy = e.clientY; return; }
      push({ type: 'wheel', dy, cx: e.clientX, cy: e.clientY });
      return;
    }
    const t = now();
    if (t - wheelT > 400) wheelAcc = 0;
    wheelT = t;
    wheelAcc += e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY * (e.ctrlKey ? 8 : 1);
    if (wheelAcc <= -100) { wheelAcc = 0; push({ type: 'zoomIn', src: 'wheel' }); }
    else if (wheelAcc >= 100) { wheelAcc = 0; push({ type: 'zoomOut', src: 'wheel' }); }
  };
  window.addEventListener('wheel', onWheel, { passive: false });
  let mode = 'menu', textMode = false, wasdNav = true, capture = false;
  // U21: CSS cursor (null = untouched page default)
  const cur = { kind: null, applied: undefined, shapes: null, k: 1, css: {} };
  function applyCursor() {
    const el = cursorTarget;
    if (!el?.style) return;
    let want = cur.kind;
    if (want && want !== 'none') {
      const d = inp.lastDevice();
      if (d === 'key' || d === 'pad') want = 'none';   // hidden while keys / pad drive the UI
    }
    if (want === cur.applied) return;
    cur.applied = want;
    if (!want) { el.style.cursor = ''; return; }
    if (!(want in cur.css)) cur.css[want] = (cur.shapes?.[want] ? cursorCss(cur.shapes[want], cur.k) : null) || CSS_FALLBACK[want] || 'default';
    el.style.cursor = cur.css[want];
  }
  let hidden = null;

  const onPaste = (e) => {
    const t = e.clipboardData?.getData('text') || '';
    if (t) push({ type: 'paste', text: t });
  };
  window.addEventListener('paste', onPaste);

  // event handlers hoisted (poll() runs every tick: no per-call closures)
  const onPadNav = (type, pad, btn) => { if (mode !== 'menu' && MENU_ONLY.has(type)) return; push(btn != null ? { type, pad, btn } : { type, pad }); };   // U24: padcap carries the button
  function onKey(e) {
    // U8: CONTROLS remap — the next key press is reported raw ({ type: 'keycap', code })
    if (capture) { if (!e.repeat) push({ type: 'keycap', code: e.code }); return; }
    if (e.code === 'Escape' || e.code === 'KeyP') {
      if (mode !== 'menu') { if (!e.repeat) push({ type: 'pause' }); return; }
      // menus: P toggles back out of the pause screen (menus.handle resumes on 'pause');
      // not while typing a room code (P is a code symbol)
      if (e.code === 'KeyP' && !textMode) { if (!e.repeat) push({ type: 'pause', code: e.code }); return; }
    }
    if (textMode === 'full' && e.key && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { push({ type: 'char', ch: e.key }); return; }
    if (textMode && e.key && e.key.length === 1 && /[a-z0-9]/i.test(e.key)) { push({ type: 'char', ch: e.key.toUpperCase() }); return; }
    let t = NAV_KEYS[e.code] || (wasdNav && !textMode ? NAV_WASD[e.code] : undefined);
    // U21: Shift+Tab = previous tab, Shift+F10 / M = context menu (menus)
    if (e.shift && e.code === 'Tab') t = 'tabPrev';
    else if (e.code === 'F10') t = e.shift ? 'ctx' : undefined;
    else if (e.code === 'KeyM' && !textMode) t = 'ctx';
    if (t && mode !== 'menu' && MENU_ONLY.has(t)) return;
    if (textMode && (e.code === 'Space' || e.code === 'KeyX' || e.code === 'KeyF' || e.code === 'KeyZ' || e.code === 'KeyG' || e.code === 'KeyH')) t = undefined;
    if (!t) return;
    if (e.repeat && (t === 'fire' || t === 'back')) return;
    push({ type: t, code: e.code });
  }
  const anyDown = (list) => { for (let i = 0; i < list.length; i++) if (kb.isDown(list[i])) return true; return false; };

  const inp = {
    keyboard: kb, pads, touch,
    get touchOnly() { return touch.active && kb.lastUse === 0 && pads.lastUse === 0; },
    secondDevice: () => pads.count >= 2,
    /** The device used last: 'key' | 'pad' | 'touch' | null (none yet). Footer hints follow it. */
    lastDevice(withMouse = true) {
      const k = kb.lastUse, p = pads.lastUse, t = touch.lastUse, m = withMouse ? touch.mouseUse : 0;
      if (!k && !p && !t && !m) return null;
      if (m > k && m > p && m > t) return 'mouse';
      if (!k && !p && !t) return null;
      return p >= k && p >= t ? 'pad' : t >= k ? 'touch' : 'key';
    },
    setMode(m) { mode = m; touch.setMode(m); },
    /** U21: the CSS cursor over the canvas ('arrow' | 'hand' | 'grab' | 'none'; null = page default). */
    setCursor(kind) { cur.kind = kind || null; applyCursor(); },
    get cursor() { return cur.applied ?? null; },
    /** U21: pixel cursor shapes (game/ui/icons.js CURSORS) and their size in CSS px per shape px. */
    setCursorShapes(shapes, k = 1) {
      k = Math.max(1, k | 0);
      if (shapes === cur.shapes && k === cur.k) return;
      cur.shapes = shapes || null; cur.k = k; cur.css = {}; cur.applied = undefined;
      applyCursor();
    },
    /** WASD as menu arrows (off while typing a room code: those letters are code symbols). */
    set wasdNav(v) { wasdNav = !!v; },
    textEntry(on, o = undefined) {
      textMode = on ? (o?.full ? 'full' : true) : false;
      if (on && touch.active) {
        if (!hidden) {
          hidden = document.createElement('input');
          Object.assign(hidden, { type: 'text', autocapitalize: 'characters', autocomplete: 'off', spellcheck: false });
          Object.assign(hidden.style, { position: 'fixed', left: '-100px', top: '0', width: '10px', opacity: '0' });
          hidden.addEventListener('input', () => {
            const v = hidden.value; hidden.value = '';
            if (v.length > 1) push({ type: 'paste', text: v });
            else for (const ch of v) push({ type: 'char', ch });
          });
          hidden.addEventListener('keydown', (e) => { if (e.key === 'Backspace') push({ type: 'back', code: 'Backspace' }); if (e.key === 'Enter') push({ type: 'fire' }); });
          document.body.appendChild(hidden);
        }
        hidden.focus();
      } else if (!on && hidden) { hidden.blur(); }
    },
    poll() {
      pads.poll(onPadNav);
      if (kb.lastUse > touch.lastUse || pads.lastUse > touch.lastUse) touch.hide();
      kb.drain(onKey);
      touch.update();
      if (cur.kind) applyCursor();
    },
    drainNav(fn) { for (let i = 0; i < queue.length; i++) fn(queue[i]); queue.length = 0; },
    clearNav() { queue.length = 0; },
    /** Per-player controls: keyboard binding + pad + (P1) touch. */
    /** U8: the keyboard bindings in use / replace them (CONTROLS remap; the scene saves them). */
    get bindings() { return bindings; },
    setBindings(b) { bindings = b; },
    /** U8: report the next key presses raw as { type: 'keycap', code } (no nav events meanwhile). */
    captureKey(on) { capture = !!on; },
    /** U24 (D-U24-6): the pad's in-match button map / replace it; capture the next button as { type: 'padcap', pad, btn }. */
    get padMap() { return pads.map; },
    setPadMap(m) { pads.setMap(m); },
    get rstick() { return pads.rstick; },          // U56: right-stick dribble gestures on / off
    setRstick(on) { pads.setRstick(on); },
    capturePad(on) { pads.capture(on); },
    player(slot, out, alone = false) {   // alone: the only human at this screen (U93: any pad is his)
      const B = bindings[slot];
      let dx = (anyDown(B.right) ? 1 : 0) - (anyDown(B.left) ? 1 : 0), dy = (anyDown(B.down) ? 1 : 0) - (anyDown(B.up) ? 1 : 0);
      let fire = anyDown(B.fire), fire2 = anyDown(B.fire2), shoot = B.shoot ? anyDown(B.shoot) : false, thru = B.thru ? anyDown(B.thru) : false, sprint = B.sprint ? anyDown(B.sprint) : false;
      let keeper = B.keeper ? anyDown(B.keeper) : false;   // U11
      let look = B.look ? anyDown(B.look) : false;         // U17 J2
      let skReq = 0;                                       // U56
      let guard = B.guard ? anyDown(B.guard) : false, askRun = B.askRun ? anyDown(B.askRun) : false, askNear = B.askNear ? anyDown(B.askNear) : false;   // U92
      const p = pads.forSlot(slot, alone);
      if (p.connected) {
        if (p.dx || p.dy) { dx = p.dx; dy = p.dy; }
        fire = fire || p.fire; fire2 = fire2 || p.fire2 || p.sw; shoot = shoot || p.shoot; thru = thru || p.thru || p.sw;   // U9: LB/RB = FIRE2 + THRU (switch)
        sprint = sprint || p.sprint;   // U10: RT
        keeper = keeper || p.keeper;   // U11: LT + RT
        look = look || p.look;         // U17 J2: L3
        skReq = p.skReq;               // U56: right-stick dribble gesture
        guard = guard || p.guard; askRun = askRun || p.askRun; askNear = askNear || p.askNear;   // U92: LT, LB, RB
      }
      if (slot === 0 && touch.active) {
        if (touch.stick.mag > 0) { dx = touch.stick.dx; dy = touch.stick.dy; }
        fire = fire || touch.fire; fire2 = fire2 || touch.fire2; shoot = shoot || touch.shoot; thru = thru || touch.thru;   // U9: touch X / Y
        sprint = sprint || touch.sprint;   // U10: touch S
        if (touch.dribActive) sprint = touch.dribSpr;   // U17/R2: the D button plays a SPRINT double tap (overrides S for 3 ticks)
        keeper = keeper || touch.keeper;   // U11: touch GK
        guard = guard || touch.guard; askRun = askRun || touch.askRun; askNear = askNear || touch.askNear;   // U92: D held / swiped
      }
      if (!skReq && (guard || askRun || askNear)) skReq = 56 | (guard ? 1 : 0) | (askRun ? 2 : 0) | (askNear ? 4 : 0);   // game/state.js SKREQ.BITS
      out.dx = dx; out.dy = dy; out.fire = fire; out.fire2 = fire2; out.shoot = shoot; out.thru = thru; out.sprint = sprint; out.keeper = keeper; out.look = look; out.skReq = skReq;
      return out;
    },
    dispose() {
      kb.dispose(); touch.dispose();
      window.removeEventListener('paste', onPaste);
      window.removeEventListener('wheel', onWheel);
      hidden?.remove();
    },
  };
  return inp;
}
